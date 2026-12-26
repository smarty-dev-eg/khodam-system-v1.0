import { standingFor, type Standing } from './absence';
import type { Assignment, Submission } from './assignments';
import type { AttendanceRecord, SpiritualNote, Student } from './types';
import type { Settings } from './settings';

/**
 * شاشة «المتابعة» (§18.3): حالات الغياب والنواقص والمتأخرين.
 * كل الحدود من إعدادات الأب — مفيش رقم ثابت هنا.
 *
 * قاعدة مهمة: العدّ بيبدأ من max(أول الشهر، وجود الدارس في النظام) — يعني دارس
 * انضم النهارده (استيراد أول يوم) مايتعلّمش «ناقص» على شهور أو سبتات قبل وجوده،
 * ومايتقارنش بحد الغياب على جلسات مش موجود فيها. وإلا الشاشة بتفتح على كل الدارسين
 * وتبقى ضجيج بدل ما تكون وقفة.
 */

export type FlagKind = 'absenceOver' | 'absenceNear' | 'noteMissing' | 'assignmentMissing';

export interface FollowupFlag {
  kind: FlagKind;
  text: string;
}

export interface FollowupRow {
  studentId: string;
  name: string;
  batchId?: string;
  group?: string;
  servantIds: string[];
  attendancePercent: number;
  absentUnits: number;
  consecutive: number;
  /** بداية العدّ ليه (YYYY-MM-DD) — بتظهر في الملف لو حد سأل */
  countedFrom: string;
  flags: FollowupFlag[];
  score: number;
}

export interface FollowupInput {
  students: Student[];
  records: AttendanceRecord[];
  /** تواريخ كل الجلسات المخططة (YYYY-MM-DD) */
  sessionDates: string[];
  settings: Settings;
  notes: Pick<SpiritualNote, 'studentId' | 'date'>[];
  monthStart: string; // YYYY-MM-01
  today: string; // YYYY-MM-DD
  assignments: Pick<Assignment, 'id' | 'dueDate'>[];
  submissions: Pick<Submission, 'assignmentId' | 'studentId'>[];
}

const WEIGHT: Record<FlagKind, number> = {
  absenceOver: 5,
  assignmentMissing: 3,
  absenceNear: 2,
  noteMissing: 2,
};

const later = (a: string, b: string) => (a > b ? a : b);

/** تاريخ من قيمة ممكن تكون Timestamp أو نص أو كائن فيه seconds */
export function toISODate(value: unknown): string | null {
  if (!value) return null;
  if (typeof value === 'string') return value.slice(0, 10);
  const v = value as { toDate?: () => Date; seconds?: number; _seconds?: number };
  if (typeof v.toDate === 'function') {
    try {
      const d = v.toDate();
      return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
    } catch {
      return null;
    }
  }
  const secs = v.seconds ?? v._seconds;
  if (typeof secs === 'number') {
    const d = new Date(secs * 1000);
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  }
  return null;
}

export function followupRows(input: FollowupInput): FollowupRow[] {
  const { students, records, sessionDates, settings, notes, monthStart, today } = input;

  const dueAssignments = input.assignments.filter((a) => a.dueDate && a.dueDate < today);
  const submitted = new Set(input.submissions.map((s) => `${s.assignmentId}_${s.studentId}`));
  const sessions = sessionDates.slice().sort();

  const rows = students.map((s) => {
    const own = records.filter((r) => r.studentId === s.id);

    // أول دليل على وجود الدارس: تاريخ إنشاء الملف أو أول سبت مسجل ليه
    const anchors = [toISODate((s as { createdAt?: unknown }).createdAt), own.map((r) => r.date).sort()[0]]
      .filter((d): d is string => Boolean(d));
    const joinAnchor = anchors.length ? anchors.sort()[0] : null;
    const countedFrom = joinAnchor ? later(monthStart, joinAnchor) : monthStart;

    // الجلسات اللي الدارس كان موجود فيها فعلًا
    const hisSessions = sessions.filter((d) => d >= countedFrom);
    const standing: Standing = standingFor(
      own.filter((r) => r.date >= countedFrom) as never,
      settings,
      hisSessions.length,
      s.id,
    );

    const flags: FollowupFlag[] = [];

    if (standing.status === 'over') {
      flags.push({
        kind: 'absenceOver',
        text: `عدّى حد الغياب: ${standing.absentUnits} وحدة غياب (الحد ${standing.scatteredLimit})`,
      });
    } else if (standing.status === 'warning') {
      flags.push({
        kind: 'absenceNear',
        text:
          standing.consecutive >= standing.consecutiveLimit - 1 && standing.consecutive > 0
            ? `قرب من حد الغياب المتواصل: ${standing.consecutive} سبت ورا بعض`
            : `قرب من حد الغياب: ${standing.absentUnits} من ${standing.scatteredLimit} وحدة`,
      });
    }

    // النوتة: مايتعلّمش إلا لو عدّى عليه سبت واحد على الأقل من بداية العدّ
    const passedSession = hisSessions.some((d) => d < today);
    const hasNote = notes.some((n) => n.studentId === s.id && n.date >= countedFrom && n.date <= today);
    if (passedSession && !hasNote) {
      flags.push({ kind: 'noteMissing', text: 'نوتة الشهر لسه مفيش' });
    }

    // التكليفات: اللي ميعاده بعد بداية العدّ بس
    const missing = dueAssignments.filter(
      (a) => a.dueDate >= countedFrom && !submitted.has(`${a.id}_${s.id}`),
    ).length;
    if (missing > 0) {
      flags.push({
        kind: 'assignmentMissing',
        text: missing === 1 ? 'تكليف مستحق مش متسلّم' : `${missing} تكليفات مستحقة مش متسلّمة`,
      });
    }

    const score = flags.reduce((sum, f) => sum + WEIGHT[f.kind], 0);
    return {
      studentId: s.id,
      name: s.name,
      batchId: s.batchId,
      group: s.group,
      servantIds: s.servantIds ?? [],
      attendancePercent: standing.attendancePercent,
      absentUnits: standing.absentUnits,
      consecutive: standing.consecutive,
      countedFrom,
      flags,
      score,
    };
  });

  return rows
    .filter((r) => r.flags.length > 0)
    .sort((a, b) => b.score - a.score || a.name.localeCompare(b.name, 'ar'));
}

export function followupSummary(rows: FollowupRow[]) {
  return {
    total: rows.length,
    absence: rows.filter((r) => r.flags.some((f) => f.kind === 'absenceOver' || f.kind === 'absenceNear')).length,
    notes: rows.filter((r) => r.flags.some((f) => f.kind === 'noteMissing')).length,
    assignments: rows.filter((r) => r.flags.some((f) => f.kind === 'assignmentMissing')).length,
  };
}

export const FLAG_LABEL: Record<FlagKind, string> = {
  absenceOver: 'غياب',
  absenceNear: 'قرب من الحد',
  noteMissing: 'نوتة',
  assignmentMissing: 'تكليفات',
};

export const FLAG_CLASS: Record<FlagKind, string> = {
  absenceOver: 'chip bad',
  absenceNear: 'chip warn',
  noteMissing: 'chip warn',
  assignmentMissing: 'chip',
};
