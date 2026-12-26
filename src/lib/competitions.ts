import { addDoc, collection, doc, getDocs, query, serverTimestamp, setDoc, where } from 'firebase/firestore';
import { db } from './firebase';
import type { Student } from './types';

/**
 * مسابقات المنهج (§9.3).
 *
 * كل مسابقة مربوطة بكتاب وترم، وليها عدد أسئلة ودرجة، ونتيجة كل دارس بتتسجل
 * لوحدها بتاريخ المسابقة. المتابعة بتعرض المنجز والمتبقي وتفاصيل أداء كل دارس،
 * مش المجموع بس.
 */

export interface Competition {
  id: string;
  /** مادة المسابقة — نص حر، والاقتراحات بتيجي من اللي اتسجل قبل كده */
  subject: string;
  bookId?: string;
  bookTitle?: string;
  termId: string;
  batchId: string;
  questions: number;
  maxScore: number;
  /** تاريخ إجراء المسابقة YYYY-MM-DD */
  date: string;
  note?: string;
  createdBy: string;
  createdByName?: string;
  createdAt?: unknown;
}

export interface CompetitionResult {
  id: string;
  competitionId: string;
  studentId: string;
  studentName: string;
  score: number;
  note?: string;
  recordedBy?: string;
  recordedByName?: string;
  recordedAt?: string;
  batchId?: string;
  servantIds?: string[];
}

export const resultId = (competitionId: string, studentId: string) => `${competitionId}_${studentId}`;

export function validateCompetition(input: {
  subject: string;
  termId: string;
  batchId: string;
  questions: number;
  maxScore: number;
  date: string;
}): string | null {
  if (!input.subject.trim()) return 'اكتب مادة المسابقة.';
  if (!input.termId) return 'اختار الترم.';
  if (!input.batchId) return 'اختار الدفعة.';
  if (!(Number(input.questions) > 0)) return 'عدد الأسئلة لازم يكون أكبر من صفر.';
  if (!(Number(input.maxScore) > 0)) return 'درجة المسابقة لازم تكون أكبر من صفر.';
  if (!input.date) return 'اكتب تاريخ إجراء المسابقة.';
  return null;
}

export async function createCompetition(
  input: Omit<Competition, 'id' | 'createdBy' | 'createdAt'>,
  actor: { uid: string; name: string },
): Promise<string> {
  const problem = validateCompetition(input);
  if (problem) throw new Error(problem);
  const ref = await addDoc(collection(db, 'competitions'), {
    ...input,
    createdBy: actor.uid,
    createdByName: actor.name,
    createdAt: serverTimestamp(),
  });
  return ref.id;
}

export async function listCompetitionsForTerm(termId: string): Promise<Competition[]> {
  const snap = await getDocs(query(collection(db, 'competitions'), where('termId', '==', termId)));
  return snap.docs
    .map((d) => ({ id: d.id, ...(d.data() as Omit<Competition, 'id'>) }))
    .sort((a, b) => b.date.localeCompare(a.date));
}

export async function listCompetitionResults(competitionId: string): Promise<CompetitionResult[]> {
  const snap = await getDocs(
    query(collection(db, 'competitionResults'), where('competitionId', '==', competitionId)),
  );
  return snap.docs
    .map((d) => ({ id: d.id, ...(d.data() as Omit<CompetitionResult, 'id'>) }))
    .sort((a, b) => b.score - a.score);
}

/** تسجيل نتيجة دارس — الدرجة بين صفر ودرجة المسابقة. */
export async function saveCompetitionResult(
  competition: Competition,
  student: Pick<Student, 'id' | 'name'>,
  score: number,
  actor: { uid: string; name: string },
  note = '',
): Promise<void> {
  if (!(score >= 0 && score <= competition.maxScore)) {
    throw new Error(`الدرجة لازم تكون بين ٠ و${competition.maxScore}.`);
  }
  await setDoc(
    doc(db, 'competitionResults', resultId(competition.id, student.id)),
    {
      competitionId: competition.id,
      studentId: student.id,
      studentName: student.name,
      score,
      note: note.trim(),
      recordedBy: actor.uid,
      recordedByName: actor.name,
      recordedAt: new Date().toISOString(),
    },
    { merge: true },
  );
}

export interface CompetitionProgress {
  targeted: number;
  recorded: number;
  missing: number;
  average: number | null;
  top: number | null;
  lowest: number | null;
}

/** منجز/متبقي وتفاصيل الأداء: عدد المسجلين، الناقص، المتوسط، الأعلى، الأقل. */
export function competitionProgress(
  competition: Competition,
  students: Student[],
  results: CompetitionResult[],
): CompetitionProgress {
  const targeted = students.filter(
    (s) => s.batchId === competition.batchId && s.status !== 'graduated' && s.status !== 'withdrawn',
  );
  const ids = new Set(results.map((r) => r.studentId));
  const scores = results.map((r) => r.score);
  const sum = scores.reduce((a, b) => a + b, 0);
  return {
    targeted: targeted.length,
    recorded: results.length,
    missing: targeted.filter((s) => !ids.has(s.id)).length,
    average: scores.length ? Math.round((sum / scores.length) * 10) / 10 : null,
    top: scores.length ? Math.max(...scores) : null,
    lowest: scores.length ? Math.min(...scores) : null,
  };
}

/** نسبة الدارس في المسابقة — عشان العرض يبقى تفاصيل مش مجموع. */
export function resultPercent(competition: Competition, score: number): number {
  if (!(competition.maxScore > 0)) return 0;
  return Math.round((score / competition.maxScore) * 1000) / 10;
}

/** المواد المستخدمة قبل كده — اقتراحات للاختيار بدل قايمة ثابتة في الكود. */
export function subjectSuggestions(competitions: Competition[]): string[] {
  return [...new Set(competitions.map((c) => c.subject.trim()).filter(Boolean))].sort((a, b) =>
    a.localeCompare(b, 'ar'),
  );
}
