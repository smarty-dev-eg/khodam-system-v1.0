import { doc, runTransaction } from 'firebase/firestore';
import { db } from './firebase';
import { notifyRole, notifyUser } from './notifications';
import type { AttendanceRecord, Student } from './types';
import type { Settings } from './settings';

/**
 * حدود الغياب: الحدود موجودة في الإعدادات (متقطع / متواصل) ومحدش كان بيقراها.
 * هنا بنحسب موقف كل دارس منها: تمام، قرب من الحد، أو عدّاه.
 */

export type StandingStatus = 'ok' | 'warning' | 'over';

export interface Standing {
  studentId: string;
  absentUnits: number;
  consecutive: number;
  attendancePercent: number;
  scatteredLimit: number;
  consecutiveLimit: number;
  status: StandingStatus;
}

export function standingFor(
  records: AttendanceRecord[],
  settings: Settings,
  sessionsPlanned: number,
  studentId: string,
): Standing {
  const own = records.filter((r) => r.studentId === studentId).sort((a, b) => a.date.localeCompare(b.date));
  let absentUnits = 0;
  for (const r of own) for (const l of r.lectures) absentUnits += l.absenceUnits;

  let run = 0;
  let consecutive = 0;
  for (const r of own) {
    run = r.fullAbsence ? run + 1 : 0;
    if (run > consecutive) consecutive = run;
  }

  const availableUnits = Math.max(sessionsPlanned * settings.lecturesPerSession, 1);
  const attendancePercent = Math.max(0, Math.round(((availableUnits - absentUnits) / availableUnits) * 10000) / 100);

  const scatteredLimit = settings.absenceLimits.scattered;
  const consecutiveLimit = settings.absenceLimits.consecutive;

  const over = absentUnits > scatteredLimit || consecutive >= consecutiveLimit;
  const warning = !over && (absentUnits >= scatteredLimit * 0.75 || consecutive === consecutiveLimit - 1);

  return {
    studentId,
    absentUnits: Math.round(absentUnits * 100) / 100,
    consecutive,
    attendancePercent,
    scatteredLimit,
    consecutiveLimit,
    status: over ? 'over' : warning ? 'warning' : 'ok',
  };
}

export function standingsFor(
  students: Student[],
  records: AttendanceRecord[],
  settings: Settings,
  sessionsPlanned: number,
): Standing[] {
  return students.map((s) => standingFor(records, settings, sessionsPlanned, s.id));
}

export const STANDING_LABEL: Record<StandingStatus, string> = {
  ok: 'داخل الحد',
  warning: 'قرب من الحد',
  over: 'عدّى الحد',
};

export const STANDING_CLASS: Record<StandingStatus, string> = {
  ok: 'badge-success',
  warning: 'badge-warning',
  over: 'badge-danger',
};


const RANK: Record<StandingStatus, number> = { ok: 0, warning: 1, over: 2 };

/**
 * تنبيه الغياب: بيتكتب مرة عند الوصول لحد التحذير، ومرة تانية عند تعدّيه.
 * بيروح للخادم المسؤول عن الدارس ولأمين الخدمة، والمستوى بيتسجل على ملف الدارس
 * عشان الحضور اللي بعده ما يبعتش نفس التنبيه تاني.
 */
export async function maybeRaiseAbsenceAlert(
  student: Student,
  standing: Standing,
  actor: { uid: string; name: string },
): Promise<boolean> {
  if (RANK[standing.status] <= RANK[student.absenceAlertLevel ?? 'ok']) return false;

  // القرار بيتاخد من الداتابيز نفسها مش من نسخة الشاشة: لو الشاشة قديمة،
  // أو الدالة اتنادت مرتين على نفس الحفظ، الإشعار ما يتكررش.
  const raised = await runTransaction(db, async (tx) => {
    const ref = doc(db, 'students', student.id);
    const snap = await tx.get(ref);
    const previous = ((snap.data()?.absenceAlertLevel as string | undefined) ?? 'ok') as StandingStatus;
    if (RANK[standing.status] <= RANK[previous]) return false;
    tx.update(ref, { absenceAlertLevel: standing.status });
    return true;
  });
  if (!raised) return false;

  const title =
    standing.status === 'over' ? 'دارس عدّى حد الغياب' : 'دارس قرب من حد الغياب';
  const body =
    `${student.name}: غياب ${standing.absentUnits} وحدة (الحد ${standing.scatteredLimit}) · ` +
    `متواصل ${standing.consecutive} (الحد ${standing.consecutiveLimit}) · حضور ${standing.attendancePercent}٪.`;

  for (const servantId of student.servantIds ?? []) {
    await notifyUser(
      { toUserId: servantId, title, body, kind: 'absence', link: '/app/students' },
      actor,
    ).catch(() => undefined);
  }
  await notifyRole(
    { toRole: 'amin', title, body, kind: 'absence', link: '/app/students' },
    actor,
  ).catch(() => undefined);

  return true;
}
