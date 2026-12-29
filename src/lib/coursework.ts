import { addDoc, collection, doc, getDocs, query, serverTimestamp, setDoc, where, type Query } from 'firebase/firestore';
import { db } from './firebase';
import { currentScope, scopeFields } from './scope';
import { resolveAttemptId } from './attempts';
import type { Settings, WorkComponent } from './settings';
import type { Role } from './types';

/**
 * أعمال السنة: درجة لكل دارس في كل بند من بنود الترم.
 *
 * القاعدة المتفق عليها: خمسة بنود × ٢٠٪ = ١٠٠٪، والبونص/الخصم سطر منفصل
 * بيتضاف أو بيتخصم بعد مجموع البنود — مش بند سادس.
 *
 * الأوزان والدرجات العظمى بتتقرا من الإعدادات لحظة العرض، وبتتحفظ نسخة
 * منها مع كل درجة (وزن البند والدرجة العظمى وقت الرصد) عشان تعديل
 * الإعدادات بعدين ما يغيّرش معنى درجة قديمة.
 */

/**
 * سقف أعمال السنة المعتمد: ١٠٠٪ (INV-16 / RF-AWK-01).
 * البونص بيتجمع فوق البنود فالخام ممكن يوصل ١٢٠، والمعتمد بيتقص عند السقف.
 */
export const COURSEWORK_CAP = 100;

export interface CourseworkScore {
  id: string;
  studentId: string;
  termId: string;
  componentKey: string;
  score: number;
  maxScore: number;
  weightPercent: number;
  /** المحاولة اللي الدرجة بتتعلّق بيها (اختياري للصفوف القديمة) */
  attemptId?: string;
  bonus: number;
  deduction: number;
  recordedBy: string;
  recordedByName?: string;
  recordedAt?: unknown;
  updatedAt?: unknown;
}

export const scoreId = (studentId: string, termId: string, componentKey: string) =>
  `${studentId}_${termId}_${componentKey}`;

function scopedQuery(base: Query): Query {
  const scope = currentScope();
  if (!scope) return base;
  return query(base, where(scope.field, scope.op, scope.value));
}

export async function listCourseworkForTerm(termId: string): Promise<CourseworkScore[]> {
  const snap = await getDocs(
    scopedQuery(query(collection(db, 'workScores'), where('termId', '==', termId))),
  );
  return snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<CourseworkScore, 'id'>) }));
}

export async function listCourseworkForStudent(
  studentId: string,
  termId?: string,
): Promise<CourseworkScore[]> {
  const snap = await getDocs(
    scopedQuery(query(collection(db, 'workScores'), where('studentId', '==', studentId))),
  );
  const rows = snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<CourseworkScore, 'id'>) }));
  return termId ? rows.filter((r) => r.termId === termId) : rows;
}

export interface ScoreDraft {
  studentId: string;
  termId: string;
  component: WorkComponent;
  score: number;
  bonus: number;
  deduction: number;
}

/** كتابة درجة بند واحد — السطر بيحمل مين رصدها وامتى. */
export async function saveCourseworkScore(
  draft: ScoreDraft,
  actor: { uid: string; name: string },
): Promise<void> {
  const id = scoreId(draft.studentId, draft.termId, draft.component.key);
  const attempt = await resolveAttemptId(draft.studentId, draft.termId).catch(() => null);
  await setDoc(
    doc(db, 'workScores', id),
    {
      studentId: draft.studentId,
      termId: draft.termId,
      componentKey: draft.component.key,
      score: draft.score,
      maxScore: draft.component.maxScore,
      weightPercent: draft.component.weightPercent,
      ...(attempt ? { attemptId: attempt } : {}),
      ...(await scopeFields(draft.studentId)),
      bonus: draft.bonus,
      deduction: draft.deduction,
      recordedBy: actor.uid,
      recordedByName: actor.name,
      recordedAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    },
    { merge: true },
  );
}

export interface ComponentResult {
  key: string;
  label: string;
  weightPercent: number;
  maxScore: number;
  score: number | null;
  percent: number | null;
  contribution: number | null;
}

export interface CourseworkResult {
  components: ComponentResult[];
  /** مجموع البنود المسجّلة (نسبة مئوية من وزنها) */
  total: number;
  /** وزن البنود المسجّلة — بيبقى ١٠٠ لما الخمسة يتسجلوا */
  enteredWeight: number;
  entered: number;
  missing: number;
  bonus: number;
  deduction: number;
  adjustment: number;
  /**
   * المجموع الخام بعد البونص/الخصم — ممكن يوصل ١٢٠ (RF-AWK-03).
   * ده اللي بيتعرض في التفصيل، عشان الفرق بين الخام والمعتمد يبان مش يتخفي.
   */
  raw: number;
  /** المعتمد: سقفه ١٠٠٪ (INV-16 / RF-AWK-01) — وهو اللي بيدخل الأهلية والنتيجة */
  final: number;
  /** هل السقف قص المجموع؟ (الفرق بين raw وfinal) */
  capped: boolean;
}

/**
 * بيحسب أعمال السنة من البنود المسجّلة. مفيش رقم بيتكتب بالإيد:
 * البند = الدرجة ÷ الدرجة العظمى × وزن البند، والمجموع = مجموع البنود.
 */
export function computeCoursework(
  settings: Settings,
  scores: CourseworkScore[],
  adjustmentDefaults?: { bonus: number; deduction: number },
): CourseworkResult {
  const byKey = new Map<string, CourseworkScore>();
  for (const s of scores) byKey.set(s.componentKey, s);

  const components: ComponentResult[] = settings.work.components.map((c) => {
    const row = byKey.get(c.key);
    const maxScore = row?.maxScore ?? c.maxScore;
    const weightPercent = row?.weightPercent ?? c.weightPercent;
    const score = row ? row.score : null;
    const percent = score != null && maxScore > 0 ? Math.min(Math.max(score / maxScore, 0), 1) : null;
    return {
      key: c.key,
      label: c.label,
      weightPercent,
      maxScore,
      score,
      percent,
      contribution: percent != null ? percent * weightPercent : null,
    };
  });

  const entered = components.filter((c) => c.score != null);
  const total = entered.reduce((sum, c) => sum + (c.contribution ?? 0), 0);
  const enteredWeight = entered.reduce((sum, c) => sum + c.weightPercent, 0);

  const first = scores[0];
  const bonus = first?.bonus ?? adjustmentDefaults?.bonus ?? 0;
  const deduction = first?.deduction ?? adjustmentDefaults?.deduction ?? 0;
  const adjustment = bonus - deduction;

  return {
    components,
    total: Math.round(total * 100) / 100,
    enteredWeight: Math.round(enteredWeight * 100) / 100,
    entered: entered.length,
    missing: components.length - entered.length,
    bonus,
    deduction,
    adjustment,
    raw: Math.round((total + adjustment) * 100) / 100,
    final: Math.round(Math.min(total + adjustment, COURSEWORK_CAP) * 100) / 100,
    capped: total + adjustment > COURSEWORK_CAP,
  };
}

/**
 * كتابة درجة أعمال السنة من مركز الطلبات بعد ما الأب الكاهن يعتمد الطلب.
 * البونص والخصم ما بيتلمسوش — التصحيح بيمس درجة البند بس.
 */
export async function writeCourseworkMark(
  input: {
    studentId: string;
    termId: string;
    componentKey: string;
    componentLabel: string;
    score: number;
    maxScore: number;
    requestId?: string;
    requestedByName?: string;
  },
  actor: { uid: string; name: string; role?: Role },
): Promise<void> {
  const id = scoreId(input.studentId, input.termId, input.componentKey);
  const attempt = await resolveAttemptId(input.studentId, input.termId).catch(() => null);
  await setDoc(
    doc(db, 'workScores', id),
    {
      studentId: input.studentId,
      termId: input.termId,
      componentKey: input.componentKey,
      score: input.score,
      maxScore: input.maxScore,
      ...(attempt ? { attemptId: attempt } : {}),
      ...(await scopeFields(input.studentId)),
      recordedBy: actor.uid,
      recordedByName: actor.name,
      recordedAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
      ...(input.requestId ? { viaRequest: input.requestId } : {}),
      ...(input.requestedByName ? { requestedByName: input.requestedByName } : {}),
    },
    { merge: true },
  );
  // سجل التعديلات بيتكتب من الأب/مسؤول النظام بس (القواعد بتمنع غيرهم)
  if (actor.role === 'priest') {
    await addDoc(collection(db, 'auditLog'), {
      action: 'courseworkMark.write',
      target: `workScores/${id}`,
      studentId: input.studentId,
      componentKey: input.componentKey,
      componentLabel: input.componentLabel,
      newScore: input.score,
      ...(input.requestId ? { requestId: input.requestId } : {}),
      decidedBy: actor.uid,
      decidedByName: actor.name,
      at: serverTimestamp(),
    }).catch(() => undefined);
  }
}
