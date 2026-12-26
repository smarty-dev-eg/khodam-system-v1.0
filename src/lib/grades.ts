/**
 * التقديرات والترتيب (§11.5).
 * التقديرات الخمسة + «تحت الحساب» من النص، لكن الحدود وطريقة الترتيب إعدادات
 * اللائحة مش أرقام في الكود. القيم هنا مبدئية وواضح إنها كده.
 * الترتيب بيتعرض رقم داخل الدفعة، وبيتحسب من النسبة المعتمدة بس.
 */

export type GradeKey = 'excellent' | 'veryGood' | 'good' | 'pass' | 'fail';

export interface GradeBand {
  key: GradeKey;
  label: string;
  minPercent: number;
}

export const DEFAULT_GRADE_BANDS: GradeBand[] = [
  { key: 'excellent', label: 'ممتاز', minPercent: 85 },
  { key: 'veryGood', label: 'جيد جدًا', minPercent: 75 },
  { key: 'good', label: 'جيد', minPercent: 65 },
  { key: 'pass', label: 'مقبول', minPercent: 50 },
  { key: 'fail', label: 'راسب', minPercent: 0 },
];

export const PENDING_GRADE_LABEL = 'تحت الحساب';

export interface GradeSettings {
  bands: GradeBand[];
  provisional: boolean;
  showRank: boolean;
}

export const DEFAULT_GRADE_SETTINGS: GradeSettings = {
  bands: DEFAULT_GRADE_BANDS,
  provisional: true,
  showRank: true,
};

/** تحقق الشرائح: تنازلية، بين ٠ و١٠٠، ومفيش تكرار — برسالة عربية واضحة. */
export function validateGradeBands(bands: GradeBand[]): string | null {
  if (!bands.length) return 'لازم شريحة واحدة على الأقل.';
  const seen = new Set<number>();
  let prev = 101;
  for (const b of bands) {
    if (!b.label.trim()) return 'كل شريحة لازم يكون لها اسم.';
    if (Number.isNaN(b.minPercent) || b.minPercent < 0 || b.minPercent > 100) {
      return `نسبة «${b.label}» لازم تكون بين ٠ و١٠٠.`;
    }
    if (seen.has(b.minPercent)) return 'فيه شريحتين بنفس النسبة.';
    if (b.minPercent >= prev) return 'الشرائح لازم تكون من الأعلى للأقل.';
    seen.add(b.minPercent);
    prev = b.minPercent;
  }
  return null;
}

/** التقدير من النسبة. null = تحت الحساب. */
export function gradeFor(percent: number | null, settings: GradeSettings): GradeBand | null {
  if (percent === null || Number.isNaN(percent)) return null;
  const sorted = [...settings.bands].sort((a, b) => b.minPercent - a.minPercent);
  return sorted.find((b) => percent >= b.minPercent) ?? sorted[sorted.length - 1] ?? null;
}

/** الترتيب داخل الدفعة: رقم من ١، وبيتحسب من النسبة المعتمدة. */
export function rankWithin(
  rows: { studentId: string; percent: number | null }[],
  studentId: string,
): number | null {
  const scored = rows.filter((r) => r.percent !== null) as { studentId: string; percent: number }[];
  const mine = scored.find((r) => r.studentId === studentId);
  if (!mine) return null;
  return scored.filter((r) => r.percent > mine.percent).length + 1;
}
