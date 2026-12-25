import { addDoc, collection, doc, getDocs, query, serverTimestamp, setDoc, where } from 'firebase/firestore';
import { db } from './firebase';
import { resolveAttemptId } from './attempts';
import type { ExamResult, ExamSettings } from './exams';

/**
 * امتحانات التخلفات (§10.4).
 *
 * بتُدار منفصلة عن جدول الامتحانات الأساسي: موعد خاص، والدارس المستحق بيتحدد
 * من درجاته الفعلية (غايب أو أقل من نسبة النجاح)، والمواد اللي اتخلف فيها
 * بتتحدد من نفس الدرجات.
 *
 * الدرجة الأصلية **مش** بتتكتب فوقها: نتيجة التخلف بتتسجل في مستند مستقل
 * وبتتربط بالمحاولة، والنتيجة النهائية بتقرا درجة التخلف لو موجودة،
 * والأصل بيفضل محفوظ في examResults زي ما هو.
 */

export interface MakeupSitting {
  id: string;
  termId: string;
  date: string;
  time?: string;
  note?: string;
  createdAt?: unknown;
  createdBy?: string;
  createdByName?: string;
}

export interface MakeupResult {
  id: string;
  sittingId: string;
  studentId: string;
  studentName: string;
  termId: string;
  attemptId?: string;
  subjectKey: string;
  subjectLabel: string;
  /** الدرجة الأصلية اللي الدارس دخل بيها التخلف (أو null لو كان غايب) */
  originalMark: number | null;
  mark: number;
  maxScore: number;
  recordedBy: string;
  recordedByName?: string;
  recordedAt?: unknown;
}

export const makeupResultId = (sittingId: string, studentId: string, subjectKey: string) =>
  `${sittingId}_${studentId}_${subjectKey}`;

export async function listMakeupSittings(termId?: string): Promise<MakeupSitting[]> {
  const base = collection(db, 'makeupSittings');
  const snap = await getDocs(termId ? query(base, where('termId', '==', termId)) : base);
  return snap.docs
    .map((d) => ({ id: d.id, ...(d.data() as Omit<MakeupSitting, 'id'>) }))
    .sort((a, b) => String(b.date ?? '').localeCompare(String(a.date ?? '')));
}

export async function createMakeupSitting(
  input: { termId: string; date: string; time?: string; note?: string },
  actor: { uid: string; name: string },
): Promise<string> {
  const ref = await addDoc(collection(db, 'makeupSittings'), {
    termId: input.termId,
    date: input.date,
    time: input.time ?? '',
    note: (input.note ?? '').trim(),
    createdBy: actor.uid,
    createdByName: actor.name,
    createdAt: serverTimestamp(),
  });
  return ref.id;
}

export async function listMakeupResults(sittingId?: string, termId?: string): Promise<MakeupResult[]> {
  const base = collection(db, 'makeupResults');
  const clauses = sittingId
    ? [where('sittingId', '==', sittingId)]
    : termId
      ? [where('termId', '==', termId)]
      : [];
  const snap = await getDocs(clauses.length ? query(base, ...clauses) : base);
  return snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<MakeupResult, 'id'>) }));
}

/** تسجيل درجة التخلف — بتربط نفسها بالمحاولة اللي الدرجة الأصلية عليها. */
export async function saveMakeupResult(
  input: {
    sitting: MakeupSitting;
    student: { id: string; name: string };
    subject: { key: string; label: string; maxScore: number };
    originalMark: number | null;
    mark: number;
  },
  actor: { uid: string; name: string },
): Promise<void> {
  const attemptId = await resolveAttemptId(input.student.id, input.sitting.termId).catch(() => null);
  await setDoc(
    doc(db, 'makeupResults', makeupResultId(input.sitting.id, input.student.id, input.subject.key)),
    {
      sittingId: input.sitting.id,
      studentId: input.student.id,
      studentName: input.student.name,
      termId: input.sitting.termId,
      attemptId: attemptId ?? '',
      subjectKey: input.subject.key,
      subjectLabel: input.subject.label,
      originalMark: input.originalMark,
      mark: input.mark,
      maxScore: input.subject.maxScore,
      recordedBy: actor.uid,
      recordedByName: actor.name,
      recordedAt: serverTimestamp(),
    },
    { merge: true },
  );
}

export interface MakeupNeed {
  studentId: string;
  studentName: string;
  subjectKey: string;
  subjectLabel: string;
  originalMark: number | null;
  /** غايب (مفيش درجة) أو أقل من نسبة النجاح */
  reason: 'absent' | 'belowPass';
}

/**
 * مين محتاج تخلف وفي أنهي مواد — بيتحسب من الدرجات الفعلية ونسبة النجاح
 * في الإعدادات، مش من قايمة مكتوبة.
 */
export function makeupNeeds(
  students: { id: string; name: string }[],
  examResults: ExamResult[],
  exam: ExamSettings,
): MakeupNeed[] {
  const out: MakeupNeed[] = [];
  for (const student of students) {
    const own = examResults.filter((r) => r.studentId === student.id);
    for (const subject of exam.subjects) {
      if (!subject.countInTotal) continue;
      const row = own.find((r) => r.subjectKey === subject.key);
      if (!row) {
        out.push({
          studentId: student.id,
          studentName: student.name,
          subjectKey: subject.key,
          subjectLabel: subject.label,
          originalMark: null,
          reason: 'absent',
        });
        continue;
      }
      const percent = subject.maxScore > 0 ? (row.mark / subject.maxScore) * 100 : 0;
      if (percent < exam.passPercent) {
        out.push({
          studentId: student.id,
          studentName: student.name,
          subjectKey: subject.key,
          subjectLabel: subject.label,
          originalMark: row.mark,
          reason: 'belowPass',
        });
      }
    }
  }
  return out;
}

/** أثر التخلف على النتيجة: studentId|subjectKey → الدرجة النافذة. */
export function makeupOverlay(results: MakeupResult[]): Map<string, MakeupResult> {
  const map = new Map<string, MakeupResult>();
  for (const r of results) map.set(`${r.studentId}|${r.subjectKey}`, r);
  return map;
}

/** بيطبّق درجات التخلف على صفوف الامتحانات للعرض والحساب، مع الاحتفاظ بالأصل. */
export function applyMakeupOverlay<T extends { studentId: string; subjectKey: string; mark: number }>(
  rows: T[],
  overlay: Map<string, MakeupResult>,
): (T & { originalMark?: number; viaMakeup?: boolean })[] {
  if (!overlay.size) return rows;
  return rows.map((row) => {
    const hit = overlay.get(`${row.studentId}|${row.subjectKey}`);
    if (!hit) return row;
    return { ...row, mark: hit.mark, originalMark: row.mark, viaMakeup: true };
  });
}
