import { summarizeAttendance } from './attendance';
import { computeCoursework, type CourseworkScore } from './coursework';
import { computeExamSummary, type ExamResult, type ExamSettings } from './exams';
import type { Settings } from './settings';
import type { AttendanceRecord, SpiritualNote, Student } from './types';

/**
 * النتيجة والأهلية: شاشة بتحسب ومش بتكتب.
 *
 * الأهلية = نسبة الحضور >= حد الحضور في الإعدادات، ومجموع أعمال السنة >= حد الأعمال.
 * النتيجة = درجة الامتحان مقابل نسبة النجاح في الإعدادات، والأهلية شرط قبلها.
 * مفيش خانة في الشاشة دي حد يقدر يكتب فيها نتيجة.
 */

export type TermResult = 'pass' | 'fail' | 'pending';

export interface StudentTermState {
  student: Student;
  attendancePercent: number;
  courseworkTotal: number | null;
  courseworkEntered: number;
  examPercent: number | null;
  examEntered: number;
  /** عدد المواد اللي بتدخل في المجموع ولسه من غير درجة (ناقص، مش صفر) */
  examMissingCounted: number;
  eligible: boolean;
  reasons: string[];
  result: TermResult;
}

export interface EvaluateInput {
  settings: Settings;
  students: Student[];
  attendance: AttendanceRecord[];
  sessionsPlanned: number;
  coursework: CourseworkScore[];
  examResults: ExamResult[];
  exam: ExamSettings;
  /** نوتات الدارس — لو اتبعتت، قاعدة الحرمان من غير نوتة بتتطبق */
  notes?: Pick<SpiritualNote, 'studentId' | 'date'>[];
  /** بداية الترم (YYYY-MM-DD) — العدّ بيبدأ منها */
  termStart?: string;
  /** النهارده (YYYY-MM-DD) — الشهر الجاري مايتحسبش ناقص لأنه لسه ما خلصش */
  today?: string;
}

/**
 * شهور الترم اللي عدّت من غير نوتة خالص.
 * الشهر الجاري مايتحسبش (لسه ما خلصش)، والشهور اللي قبل بداية الترم مايتحسبوش.
 * القاعدة المتفرقة: أي شهر من غير نوتة بيتحسب، مش لازم يكونوا ورا بعض.
 */
/**
 * عدد الشهور **المتتالية** اللي فاتت من غير نوتة، آخرها الشهر اللي قبل الجاري.
 * RF-SPN-11: ثلاثة شهور متتالية بلا تسليم تمنع دخول الامتحان، والعدد من الإعدادات.
 * الشهر الجاري مايتحسبش (لسه ما خلصش)، والشهور قبل بداية الترم مايتحسبوش.
 */
export function consecutiveMissingNoteMonths(
  noteDates: string[],
  termStart: string,
  today: string,
): number {
  const start = new Date(`${termStart.slice(0, 10)}T00:00:00`);
  const now = new Date(`${today.slice(0, 10)}T00:00:00`);
  if (Number.isNaN(start.getTime()) || Number.isNaN(now.getTime())) return 0;
  const has = new Set(noteDates.map((d) => d.slice(0, 7)));
  const months: string[] = [];
  const cursor = new Date(start.getFullYear(), start.getMonth(), 1);
  const stop = new Date(now.getFullYear(), now.getMonth(), 1);
  while (cursor < stop) {
    months.push(`${cursor.getFullYear()}-${String(cursor.getMonth() + 1).padStart(2, '0')}`);
    cursor.setMonth(cursor.getMonth() + 1);
  }
  let run = 0;
  for (let i = months.length - 1; i >= 0; i--) {
    if (has.has(months[i])) break;
    run += 1;
  }
  return run;
}

/**
 * عدد الشهور الناقصة **كلها** (متفرقة أو متتالية) — للعرض والتقارير بس.
 * القاعدة الحاكمة للحرمان هي `consecutiveMissingNoteMonths`.
 */
export function missingNoteMonths(noteDates: string[], termStart: string, today: string): number {
  const start = new Date(`${termStart.slice(0, 10)}T00:00:00`);
  const now = new Date(`${today.slice(0, 10)}T00:00:00`);
  if (Number.isNaN(start.getTime()) || Number.isNaN(now.getTime())) return 0;
  const has = new Set(noteDates.map((d) => d.slice(0, 7)));
  let count = 0;
  const cursor = new Date(start.getFullYear(), start.getMonth(), 1);
  const stop = new Date(now.getFullYear(), now.getMonth(), 1);
  while (cursor < stop) {
    const key = `${cursor.getFullYear()}-${String(cursor.getMonth() + 1).padStart(2, '0')}`;
    if (!has.has(key)) count += 1;
    cursor.setMonth(cursor.getMonth() + 1);
  }
  return count;
}

export function evaluateTerm(input: EvaluateInput): StudentTermState[] {
  const { settings, students, attendance, sessionsPlanned, coursework, examResults, exam } = input;
  const attendanceFloor = settings.thresholds.attendancePercent;
  const workFloor = settings.thresholds.workPercent;

  return students.map((student) => {
    const records = attendance.filter((r) => r.studentId === student.id);
    const attendancePercent =
      records.length > 0
        ? Math.round(summarizeAttendance(records, settings, sessionsPlanned).percent * 100) / 100
        : 0;

    const ownWork = coursework.filter((r) => r.studentId === student.id);
    const work = computeCoursework(settings, ownWork);
    const courseworkTotal = work.entered > 0 ? work.final : null;

    const ownExam = examResults.filter((r) => r.studentId === student.id);
    const examSummary = computeExamSummary(exam, ownExam);
    const examPercent = examSummary.entered > 0 ? examSummary.percent : null;
    const examMissingCounted = examSummary.missingCounted;

    const reasons: string[] = [];

    // الحرمان من غير نوتة: ثلاثة شهور **متتالية** بلا نوتة (RF-SPN-11)،
    // والعدد من إعدادات الأب مش من الكود.
    if (input.notes && input.termStart && input.today) {
      const missing = consecutiveMissingNoteMonths(
        input.notes.filter((n) => n.studentId === student.id).map((n) => n.date),
        input.termStart,
        input.today,
      );
      const limit = settings.notes?.maxMissingNoteMonths ?? 0;
      if (limit > 0 && missing >= limit) {
        reasons.push(`من غير نوتة ${missing} شهور — حرمان من امتحان الترم`);
      }
    }

    if (records.length === 0) reasons.push('مفيش حضور مسجّل');
    else if (attendancePercent < attendanceFloor) reasons.push(`الحضور ${attendancePercent}٪ أقل من ${attendanceFloor}٪`);

    if (courseworkTotal === null) reasons.push('أعمال السنة لسه ما اترصدتش');
    else if (courseworkTotal < workFloor) reasons.push(`أعمال السنة ${courseworkTotal}٪ أقل من ${workFloor}٪`);

    const eligible = reasons.length === 0;

    // درجة ناقصة في مادة داخلة في المجموع: النتيجة تفضل مسودة،
    // ومش بتتحول لرسوب ولا لنجاح (INV-05 / RF-EXM-03).
    let result: TermResult = 'pending';
    if (examPercent === null) result = 'pending';
    else if (examMissingCounted > 0) result = 'pending';
    else if (!eligible) result = 'fail';
    else result = examPercent >= exam.passPercent ? 'pass' : 'fail';

    return {
      student,
      attendancePercent,
      courseworkTotal,
      courseworkEntered: work.entered,
      examPercent,
      examEntered: examSummary.entered,
      examMissingCounted,
      eligible,
      reasons,
      result,
    };
  });
}
