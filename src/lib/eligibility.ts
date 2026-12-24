import { summarizeAttendance } from './attendance';
import { computeCoursework, type CourseworkScore } from './coursework';
import { computeExamSummary, type ExamResult, type ExamSettings } from './exams';
import type { Settings } from './settings';
import type { AttendanceRecord, Student } from './types';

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

    const reasons: string[] = [];
    if (records.length === 0) reasons.push('مفيش حضور مسجّل');
    else if (attendancePercent < attendanceFloor) reasons.push(`الحضور ${attendancePercent}٪ أقل من ${attendanceFloor}٪`);

    if (courseworkTotal === null) reasons.push('أعمال السنة لسه ما اترصدتش');
    else if (courseworkTotal < workFloor) reasons.push(`أعمال السنة ${courseworkTotal}٪ أقل من ${workFloor}٪`);

    const eligible = reasons.length === 0;

    let result: TermResult = 'pending';
    if (examPercent === null) result = 'pending';
    else if (!eligible) result = 'fail';
    else result = examPercent >= exam.passPercent ? 'pass' : 'fail';

    return {
      student,
      attendancePercent,
      courseworkTotal,
      courseworkEntered: work.entered,
      examPercent,
      examEntered: examSummary.entered,
      eligible,
      reasons,
      result,
    };
  });
}
