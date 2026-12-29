import { collection, doc, getDocs, query, serverTimestamp, setDoc, where, type Query } from 'firebase/firestore';
import { db } from './firebase';
import { currentScope, scopeFields } from './scope';
import type { Settings } from './settings';
import { BOOK_SUBJECTS } from './setupData';
import { resolveAttemptId } from './attempts';

/**
 * درجات الامتحانات: علامة واحدة لكل دارس في كل مادة في الترم.
 *
 * قاعدة سامي اللي الشاشة كلها مبنية عليها: درجة المادة هي درجة الامتحان بس.
 * الحضور وأعمال السنة بيتعرضوا جنبها للسياق، وعمرهم ما بيتجمعوا فيها.
 * النسبة المئوية بتتحسب من الدرجة العظمى اللي في الإعدادات، ومفيش مجموع بيتكتب بالإيد.
 */

export interface ExamSubject {
  key: string;
  label: string;
  maxScore: number;
  /** بيدخل في مجموع الترم ولا مادة استكمال بس */
  countInTotal: boolean;
}

export interface ExamSettings {
  subjects: ExamSubject[];
  /** نسبة النجاح في امتحان المادة */
  passPercent: number;
}

const SUBJECT_KEYS = [
  'ritual',
  'doctrinal',
  'churchHistory',
  'humanDevelopment',
  'psychology',
  'bible',
  'pastoral',
  'comparative',
];

/** لو الإعدادات لسه ما فيهاش قسم exams، دي القايمة الافتراضية (٨ مواد المنهج). */
export const DEFAULT_EXAM_SETTINGS: ExamSettings = {
  subjects: BOOK_SUBJECTS.map((label, i) => ({
    key: SUBJECT_KEYS[i] ?? `subject-${i + 1}`,
    label,
    maxScore: 30,
    countInTotal: true,
  })),
  passPercent: 50,
};

export function resolveExamSettings(settings: Settings | null): ExamSettings {
  const raw = (settings as (Settings & { exams?: Partial<ExamSettings> }) | null)?.exams;
  const subjects = Array.isArray(raw?.subjects) && raw!.subjects!.length
    ? raw!.subjects!.map((s, i) => ({
        key: s.key || `subject-${i + 1}`,
        label: s.label,
        maxScore: Number(s.maxScore) > 0 ? Number(s.maxScore) : 30,
        countInTotal: s.countInTotal !== false,
      }))
    : DEFAULT_EXAM_SETTINGS.subjects;
  return {
    subjects,
    passPercent: Number(raw?.passPercent) > 0 ? Number(raw!.passPercent) : DEFAULT_EXAM_SETTINGS.passPercent,
  };
}

export interface ExamResult {
  id: string;
  studentId: string;
  termId: string;
  subjectKey: string;
  mark: number;
  maxMark: number;
  /** المحاولة اللي الدرجة بتتعلّق بيها (اختياري للصفوف القديمة) */
  attemptId?: string;
  recordedBy: string;
  recordedByName?: string;
  recordedAt?: unknown;
  updatedAt?: unknown;
}

export const examResultId = (studentId: string, termId: string, subjectKey: string) =>
  `${studentId}_${termId}_${subjectKey}`;

function scopedQuery(base: Query): Query {
  const scope = currentScope();
  if (!scope) return base;
  return query(base, where(scope.field, scope.op, scope.value));
}

export async function listExamResultsForTerm(termId: string): Promise<ExamResult[]> {
  const snap = await getDocs(
    scopedQuery(query(collection(db, 'examResults'), where('termId', '==', termId))),
  );
  return snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<ExamResult, 'id'>) }));
}

export async function listExamResultsForStudent(
  studentId: string,
  termId?: string,
): Promise<ExamResult[]> {
  const snap = await getDocs(
    scopedQuery(query(collection(db, 'examResults'), where('studentId', '==', studentId))),
  );
  const rows = snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<ExamResult, 'id'>) }));
  return termId ? rows.filter((r) => r.termId === termId) : rows;
}

export async function saveExamResult(
  draft: { studentId: string; termId: string; subject: ExamSubject; mark: number },
  actor: { uid: string; name: string },
): Promise<void> {
  const attempt = await resolveAttemptId(draft.studentId, draft.termId).catch(() => null);
  await setDoc(
    doc(db, 'examResults', examResultId(draft.studentId, draft.termId, draft.subject.key)),
    {
      studentId: draft.studentId,
      termId: draft.termId,
      subjectKey: draft.subject.key,
      mark: draft.mark,
      ...(await scopeFields(draft.studentId)),
      maxMark: draft.subject.maxScore,
      ...(attempt ? { attemptId: attempt } : {}),
      recordedBy: actor.uid,
      recordedByName: actor.name,
      recordedAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    },
    { merge: true },
  );
}

export interface SubjectMark {
  key: string;
  label: string;
  maxScore: number;
  countInTotal: boolean;
  mark: number | null;
  percent: number | null;
}

export interface ExamSummary {
  rows: SubjectMark[];
  /**
   * المجموع بيتحسب على المواد اللي **اتسجلت** بس.
   * «الناقص» مايدخلش المتوسط بصفر (INV-05 / RF-EXM-03): المادة اللي ملهاش درجة
   * بتتشال من البسط والمقام مع بعض، وبتتعلّم `missingCounted` عشان الشاشة تقول
   * «ناقص» والنتيجة تفضل مسودة.
   */
  obtained: number;
  /** مجموع الدرجات العظمى للمواد اللي اتسجلت بس */
  available: number;
  percent: number;
  /** عدد المواد اللي ليها درجة (كل المواد، داخلة في المجموع أو لأ) */
  entered: number;
  missing: number;
  /** عدد المواد اللي بتدخل في المجموع ولسه من غير درجة */
  missingCounted: number;
  /** عدد المواد اللي بتدخل في المجموع ولها درجة */
  countedEntered: number;
}

export function computeExamSummary(exam: ExamSettings, results: ExamResult[]): ExamSummary {
  const byKey = new Map<string, ExamResult>();
  for (const r of results) byKey.set(r.subjectKey, r);

  const rows: SubjectMark[] = exam.subjects.map((s) => {
    const row = byKey.get(s.key);
    const maxScore = row?.maxMark ?? s.maxScore;
    const mark = row ? row.mark : null;
    return {
      key: s.key,
      label: s.label,
      maxScore,
      countInTotal: s.countInTotal,
      mark,
      percent: mark != null && maxScore > 0 ? Math.min(Math.max(mark / maxScore, 0), 1) : null,
    };
  });

  const counted = rows.filter((r) => r.countInTotal);
  const countedEntered = counted.filter((r) => r.mark != null);
  const obtained = countedEntered.reduce((sum, r) => sum + (r.mark as number), 0);
  const available = countedEntered.reduce((sum, r) => sum + r.maxScore, 0);
  const entered = rows.filter((r) => r.mark != null).length;

  return {
    rows,
    obtained: Math.round(obtained * 100) / 100,
    available,
    percent: available > 0 ? Math.round((obtained / available) * 10000) / 100 : 0,
    entered,
    missing: rows.length - entered,
    missingCounted: counted.length - countedEntered.length,
    countedEntered: countedEntered.length,
  };
}
