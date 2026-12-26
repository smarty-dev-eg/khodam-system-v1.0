import { standingFor, type Standing } from './absence';
import type { Assignment, Submission } from './assignments';
import type { AttendanceRecord, Student } from './types';
import type { Settings } from './settings';
import type { SpiritualNote } from './types';

/**
 * شاشة «المتابعة» (§18.3): حالات الغياب والنواقص والمتأخرين.
 * كل الحدود من إعدادات الأب — مفيش رقم ثابت هنا.
 * الدالة دي نقيّة عشان التمرين يختبرها والشاشة تعرض نفس اللي اتختبر.
 */

export type FlagKind = 'absenceOver' | 'absenceNear' | 'noteMissing' | 'assignmentMissing';

export interface FollowupFlag {
  kind: FlagKind;
  /** نص قصير يظهر جنب اسم الدارس */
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
  flags: FollowupFlag[];
  /** الأولوية: عدد الأعلام + وزن النوع */
  score: number;
}

export interface FollowupInput {
  students: Student[];
  records: AttendanceRecord[];
  sessionsPlanned: number;
  settings: Settings;
  /** نوتات الشهر الحالي (أي حالة) */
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

const formatPercent = (n: number) => `${Math.round(n * 10) / 10}%`;

export function followupRows(input: FollowupInput): FollowupRow[] {
  const { students, records, sessionsPlanned, settings, notes, monthStart, today } = input;

  // التكليفات اللي فات ميعادها ولسه محتاجة تسليم
  const dueAssignments = input.assignments.filter((a) => a.dueDate && a.dueDate < today);
  const submitted = new Set(input.submissions.map((s) => `${s.assignmentId}_${s.studentId}`));

  const rows = students.map((s) => {
    const standing: Standing = standingFor(records, settings, sessionsPlanned, s.id);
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

    const hasNote = notes.some(
      (n) => n.studentId === s.id && n.date >= monthStart && n.date <= today,
    );
    if (!hasNote) flags.push({ kind: 'noteMissing', text: 'نوتة الشهر لسه مفيش' });

    const missing = dueAssignments.filter((a) => !submitted.has(`${a.id}_${s.id}`)).length;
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
      flags,
      score,
    };
  });

  return rows
    .filter((r) => r.flags.length > 0)
    .sort((a, b) => b.score - a.score || a.name.localeCompare(b.name, 'ar'));
}

/** ملخص عددي فوق الجدول */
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

export { formatPercent };
