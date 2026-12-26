import { standingFor, type StandingStatus } from './absence';
import type { AttendanceRecord, SpiritualNote, Student } from './types';
import type { Settings } from './settings';

/**
 * تقارير المجموعات (§17.4): الغياب المتكرر، النوتة الشهرية والتراكمية والنواقص،
 * وتوزيع الدارسين على الخدام. كل الحساب هنا دوال خالصة بتاخد البيانات جاهزة،
 * عشان تتختبر من غير شبكة، والشاشة تعرض بس.
 */

export interface AbsenceRow {
  studentId: string;
  name: string;
  code: string;
  absentUnits: number;
  consecutive: number;
  attendancePercent: number;
  status: StandingStatus;
}

/** الغياب المتكرر: اللي عدّى الحد أو قرّب منه، الأخطر الأول. */
export function recurringAbsence(input: {
  students: Student[];
  attendance: AttendanceRecord[];
  settings: Settings;
  sessionsPlanned: number;
}): AbsenceRow[] {
  const weight: Record<StandingStatus, number> = { over: 0, warning: 1, ok: 2 };
  return input.students
    .map((s) => {
      const st = standingFor(input.attendance, input.settings, input.sessionsPlanned, s.id);
      return {
        studentId: s.id,
        name: s.name,
        code: s.code,
        absentUnits: st.absentUnits,
        consecutive: st.consecutive,
        attendancePercent: st.attendancePercent,
        status: st.status,
      };
    })
    .filter((r) => r.status !== 'ok')
    .sort(
      (a, b) =>
        weight[a.status] - weight[b.status] ||
        b.absentUnits - a.absentUnits ||
        a.name.localeCompare(b.name, 'ar'),
    );
}

export interface NoteRow {
  studentId: string;
  name: string;
  code: string;
  /** نوتة الشهر المختار */
  monthCount: number;
  /** منها معتمدة */
  approvedCount: number;
  /** منها مستنية مراجعة */
  pendingCount: number;
  /** كل النوتة المسجلة للدارس */
  cumulative: number;
  lastDate: string | null;
  /** نوتة الشهر المختار ناقصة */
  missing: boolean;
}

export interface NotesReport {
  month: string;
  rows: NoteRow[];
  /** اتقدمت ومستنية مراجعة (في الشهر المختار) */
  pendingReview: number;
  /** اتعتمدت (في الشهر المختار) */
  approved: number;
  /** دارسين ليهم نوتة الشهر ناقصة */
  missingCount: number;
}

/** YYYY-MM من تاريخ النوتة. */
export function monthOf(date: string): string {
  return date.slice(0, 7);
}

/** الشهور اللي فيها نوتة، الأحدث الأول — عشان الاختيار ما يكونش من فراغ. */
export function noteMonths(notes: SpiritualNote[]): string[] {
  const set = new Set<string>();
  for (const n of notes) if (n.date) set.add(monthOf(n.date));
  return [...set].sort((a, b) => b.localeCompare(a));
}

/** الشهر الحالي بصيغة YYYY-MM. */
export function currentMonth(now: Date = new Date()): string {
  const m = String(now.getMonth() + 1).padStart(2, '0');
  return `${now.getFullYear()}-${m}`;
}

/**
 * النوتة: الشهرية والتراكمية والنواقص والمراجعات.
 * النواقص = دارس مفيهوش نوتة في الشهر المختار (مسودة مش محسوبة نوتة).
 */
export function notesOverview(input: {
  students: Student[];
  notes: SpiritualNote[];
  month: string;
}): NotesReport {
  const rows: NoteRow[] = [];
  let pendingReview = 0;
  let approved = 0;
  let missingCount = 0;

  for (const s of input.students) {
    const own = input.notes.filter((n) => n.studentId === s.id);
    const inMonth = own.filter((n) => n.date && monthOf(n.date) === input.month);
    const submitted = inMonth.filter((n) => n.status !== 'draft');
    const pendingCount = submitted.filter((n) => n.status === 'submitted').length;
    const approvedCount = submitted.filter((n) => n.status === 'reviewed').length;
    pendingReview += pendingCount;
    approved += approvedCount;
    const lastDate = own.reduce<string | null>(
      (acc, n) => (n.date && (!acc || n.date > acc) ? n.date : acc),
      null,
    );
    const missing = submitted.length === 0;
    if (missing) missingCount++;
    rows.push({
      studentId: s.id,
      name: s.name,
      code: s.code,
      monthCount: submitted.length,
      approvedCount,
      pendingCount,
      cumulative: own.filter((n) => n.status !== 'draft').length,
      lastDate,
      missing,
    });
  }

  // النواقص الأول، وبعدهم اللي مستني مراجعة، وبعدهم الأقل نوتة، وبعدهم بالاسم
  rows.sort(
    (a, b) =>
      Number(b.missing) - Number(a.missing) ||
      b.pendingCount - a.pendingCount ||
      a.monthCount - b.monthCount ||
      a.name.localeCompare(b.name, 'ar'),
  );

  return { month: input.month, rows, pendingReview, approved, missingCount };
}

export interface DistributionRow {
  uid: string;
  name: string;
  count: number;
}

/** توزيع الدارسين على الخدام + اللي مالوش خادم. */
export function servantDistribution(input: {
  students: Student[];
  servants: { uid: string; name: string }[];
}): { rows: DistributionRow[]; unassigned: { id: string; name: string }[] } {
  const rows = input.servants.map((x) => ({
    uid: x.uid,
    name: x.name,
    count: input.students.filter((s) => (s.servantIds ?? []).includes(x.uid)).length,
  }));
  rows.sort((a, b) => b.count - a.count || a.name.localeCompare(b.name, 'ar'));
  const unassigned = input.students
    .filter((s) => !(s.servantIds ?? []).length)
    .map((s) => ({ id: s.id, name: s.name }));
  return { rows, unassigned };
}

// ---------- مجموعة تقارير الدارسين (§17.4) ----------

export const STUDENT_STATUS_LABEL: Record<string, string> = {
  active: 'منتظم',
  listener: 'مستمع',
  postponed: 'مؤجل',
  interrupted: 'منقطع',
  withdrawn: 'منسحب',
  graduated: 'خريج',
};

export interface GroupCount {
  label: string;
  count: number;
}

/** عدّ حسب حقل، والناقص بيتجمع تحت «غير محدد» بدل ما يختفي. */
export function countBy(
  students: Student[],
  pick: (s: Student) => string | undefined,
  emptyLabel = 'غير محدد',
): GroupCount[] {
  const map = new Map<string, number>();
  for (const s of students) {
    const raw = pick(s);
    const label = raw && raw.trim() ? raw : emptyLabel;
    map.set(label, (map.get(label) ?? 0) + 1);
  }
  return [...map.entries()]
    .map(([label, count]) => ({ label, count }))
    .sort((a, b) => b.count - a.count || a.label.localeCompare(b.label, 'ar'));
}

/** أسماء الخدام المسندين لدارس (للعرض في تقرير البيانات). */
export function servantNames(student: Student, servants: { uid: string; name: string }[]): string {
  const ids = student.servantIds ?? [];
  if (!ids.length) return '—';
  return ids.map((id) => servants.find((x) => x.uid === id)?.name ?? id).join(' · ');
}
