import type { AttendanceRecord } from './types';
import { timeToMinutes, type SessionPeriod, type Settings } from './settings';

/**
 * حالات الحضور السبع (RF-ATT-03 / RF-ATT-08) ورصيد التأخير بالأرباع.
 *
 * الحالة مش نص على الشاشة: لكل حالة أثر معلوم في الحساب مكتوب هنا مرة واحدة،
 * والحساب بيقراه من هنا بدل ما كل شاشة تفترض افتراضها.
 * مفيش أوقات ولا أسماء فترات في الكود — دي بتتقرا من إعدادات الأب الكاهن
 * (`settings.sessionPeriods`)، ولو مش متظبطة الشاشة بتقول كده بدل ما تخترع.
 */

export type AttendanceState =
  | 'present'
  | 'absent'
  | 'late'
  | 'partial'
  | 'excused'
  | 'exceptional'
  | 'cancelled';

export const ATTENDANCE_STATE_LABEL: Record<AttendanceState, string> = {
  present: 'حاضر',
  absent: 'غائب',
  late: 'متأخر',
  partial: 'غياب جزئي',
  excused: 'غياب بعذر',
  exceptional: 'استثنائي',
  cancelled: 'ملغى',
};

export interface AttendanceStateEffect {
  /** بيدخل في مقام النسبة؟ (البعذر والملغي بيخرجوا منه) */
  inDenominator: boolean;
  /** بيتحسب حاضر؟ */
  countsPresent: boolean;
  /** شرح الأثر زي ما يظهر في الشاشة */
  note: string;
}

export const ATTENDANCE_STATE_EFFECT: Record<AttendanceState, AttendanceStateEffect> = {
  present: { inDenominator: true, countsPresent: true, note: 'حضور كامل: صفر غياب ونسبة كاملة.' },
  absent: { inDenominator: true, countsPresent: false, note: 'غياب كامل: كل محاضرات اليوم بتتحسب غياب.' },
  late: { inDenominator: true, countsPresent: false, note: 'متأخر: بيتحسب بالربع حسب قاعدة التأخير، والربع بيتجمع في رصيده.' },
  partial: { inDenominator: true, countsPresent: false, note: 'غياب جزئي: محاضرة من المحاضرتين.' },
  excused: { inDenominator: false, countsPresent: false, note: 'بعذر: مش غياب، وبيخرج من المقام — النسبة على الحضور الفعلي.' },
  exceptional: { inDenominator: true, countsPresent: true, note: 'استثنائي: بيتحسب حاضر بقرار مسجّل.' },
  cancelled: { inDenominator: false, countsPresent: false, note: 'ملغى: أثر صفري — لا غياب ولا تغيير في أي نسبة سابقة (RF-ATT-06).' },
};

export const ATTENDANCE_STATES: AttendanceState[] = [
  'present',
  'absent',
  'late',
  'partial',
  'excused',
  'exceptional',
  'cancelled',
];

/** مجموع وحدات الغياب في السجل (٠ = حاضر). */
export function recordUnits(settings: Settings, record: AttendanceRecord): number {
  if (record.state === 'excused' || record.state === 'cancelled') return 0;
  if (record.state === 'present' || record.state === 'exceptional') return 0;
  if (record.fullAbsence) return settings.lecturesPerSession;
  return record.lectures.reduce((sum, l) => sum + (l.absenceUnits || 0), 0);
}

/**
 * حالة السجل: لو محفوظة بنصها بترجع زي ما هي، وإلا بتتشتق من وحدات الغياب
 * (٠ = حاضر، أقل من محاضرة = متأخر/جزئي، كل المحاضرات = غائب).
 */
export function stateOfRecord(settings: Settings, record: AttendanceRecord): AttendanceState {
  if (record.state && ATTENDANCE_STATE_EFFECT[record.state]) return record.state;
  if (record.fullAbsence) return 'absent';
  const units = recordUnits(settings, record);
  if (units <= 0) return 'present';
  if (units < 1) return 'late';
  if (units < settings.lecturesPerSession) return 'partial';
  return 'absent';
}

export interface LatenessBalance {
  /** رصيد التأخير بالأرباع (٠٫٢٥ محاضرة = ربع) */
  quarters: number;
  /** الأرباع اللي بقت محاضرات غياب كاملة */
  wholeLectures: number;
  /** الأرباع الباقية بعد التحويل */
  remainingQuarters: number;
  /** وحدات الغياب الناتجة عن التأخير وحده */
  units: number;
}

/**
 * رصيد التأخير بالأرباع (RF-ATT-08): كل ٤ أرباع = محاضرة غياب واحدة.
 * أرباع المحاضرة بتتجمع على مدار الترم، والباقي بيفضل معروض كأرباع.
 */
export function latenessBalance(settings: Settings, records: AttendanceRecord[]): LatenessBalance {
  let quarters = 0;
  for (const rec of records) {
    if (stateOfRecord(settings, rec) !== 'late') continue;
    quarters += Math.round(recordUnits(settings, rec) * 4 * 100) / 100;
  }
  const wholeLectures = Math.floor(quarters / 4);
  const remainingQuarters = Math.round((quarters - wholeLectures * 4) * 100) / 100;
  return { quarters, wholeLectures, remainingQuarters, units: Math.round((quarters / 4) * 100) / 100 };
}

export interface AttendanceStateCounts {
  counts: Record<AttendanceState, number>;
  /** المحاضرات اللي بتدخل في المقام */
  countedSessions: number;
  /** المتاح بوحدات الغياب بعد استبعاد البعذر والملغي */
  availableUnits: number;
  absentUnits: number;
}

/** عدّ الحالات ووحدات الغياب مع احترام أثر كل حالة (RF-ATT-06 / RF-ATT-08). */
export function stateCounts(settings: Settings, records: AttendanceRecord[]): AttendanceStateCounts {
  const counts = Object.fromEntries(ATTENDANCE_STATES.map((s) => [s, 0])) as Record<AttendanceState, number>;
  let countedSessions = 0;
  let availableUnits = 0;
  let absentUnits = 0;
  for (const rec of records) {
    const state = stateOfRecord(settings, rec);
    counts[state] += 1;
    const effect = ATTENDANCE_STATE_EFFECT[state];
    if (!effect.inDenominator) continue;
    countedSessions += 1;
    availableUnits += settings.lecturesPerSession;
    absentUnits += recordUnits(settings, rec);
  }
  return {
    counts,
    countedSessions,
    availableUnits: Math.round(availableUnits * 100) / 100,
    absentUnits: Math.round(absentUnits * 100) / 100,
  };
}

/**
 * الفترة اللي وقع فيها وقت الوصول — من `settings.sessionPeriods`.
 * بترجع null لو الأب ما ظبطش أوقات الفترات، والشاشة بتقول كده.
 */
export function periodAt(settings: Settings, arrivedAt: string): SessionPeriod | null {
  const periods = settings.sessionPeriods ?? [];
  if (!periods.length || !arrivedAt) return null;
  const at = timeToMinutes(arrivedAt);
  for (const p of periods) {
    if (!p.from || !p.to) continue;
    const from = timeToMinutes(p.from);
    const to = timeToMinutes(p.to);
    if (at >= from && at < to) return p;
  }
  return null;
}

/** الفترات ظبطت ولا لسه؟ الشاشة بتعرض تنبيه بدل ما تخترع أوقات. */
export function periodsConfigured(settings: Settings): boolean {
  const periods = settings.sessionPeriods ?? [];
  return periods.length > 0 && periods.every((p) => !!p.from && !!p.to);
}

/** الحالة المتوقعة من وقت الوصول حسب أثر الفترة اللي الأب حددها. */
export function expectedStateAt(settings: Settings, arrivedAt: string): AttendanceState | null {
  const period = periodAt(settings, arrivedAt);
  if (!period) return null;
  switch (period.effect) {
    case 'none':
      return 'present';
    case 'quarter':
      return 'late';
    case 'partial':
      return 'partial';
    case 'absent':
      return 'absent';
    default:
      return null;
  }
}
