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
