import { collection, doc, getDoc, getDocs, query, serverTimestamp, setDoc, where } from 'firebase/firestore';
import { db } from './firebase';
import type { Student, Term } from './types';

/**
 * المحاولات: ربط الدارس بكتاب وترم في محاولة واحدة.
 *
 * المحاولة هي العمود اللي بيتعلّق عليه كل حاجة: أعمال السنة، درجات الامتحانات،
 * النتيجة والأهلية. الدارس اللي بيعيد بيعمل محاولة جديدة برقم أعلى بدل ما يكتب
 * فوق محاولته القديمة، فالقديمة بتفضل زي ما هي.
 *
 * المحاولة = {studentId}_{sequence} — الرقم بيبدأ من ١ وبيزيد مع كل إعادة.
 * الحقول القديمة على مستند الدارس (batchId, khodamBook) لسه موجودة وبتُقرأ،
 * والترحيل بيعمل محاولة أولى لكل دارس من غير ما يغيّر ملفه.
 */

export type AttemptStatus = 'active' | 'repeating' | 'completed' | 'withdrawn';

export interface Attempt {
  id: string;
  studentId: string;
  studentName: string;
  /** ترم بداية المحاولة */
  termId: string;
  bookId: string;
  bookTitle?: string;
  batchId?: string;
  /** رقم المحاولة للدارس: ١ أول مرة، ٢ إعادة، وهكذا */
  sequence: number;
  status: AttemptStatus;
  createdAt?: unknown;
  createdBy?: string;
}

export const attemptId = (studentId: string, sequence: number) => `${studentId}_a${sequence}`;

export async function getAttempt(studentId: string, sequence: number): Promise<Attempt | null> {
  const snap = await getDoc(doc(db, 'attempts', attemptId(studentId, sequence)));
  return snap.exists() ? ({ id: snap.id, ...(snap.data() as Omit<Attempt, 'id'>) } as Attempt) : null;
}

export async function listAttemptsForStudent(studentId: string): Promise<Attempt[]> {
  const snap = await getDocs(query(collection(db, 'attempts'), where('studentId', '==', studentId)));
  return snap.docs
    .map((d) => ({ id: d.id, ...(d.data() as Omit<Attempt, 'id'>) }))
    .sort((a, b) => a.sequence - b.sequence);
}

export async function listAttemptsForTerm(termId: string): Promise<Attempt[]> {
  const snap = await getDocs(query(collection(db, 'attempts'), where('termId', '==', termId)));
  return snap.docs
    .map((d) => ({ id: d.id, ...(d.data() as Omit<Attempt, 'id'>) }))
    .sort((a, b) => a.studentName.localeCompare(b.studentName, 'ar'));
}

/** محاولة الدارس في ترم معيّن — اللي الشاشات بتكتب عليها. */
export async function resolveAttemptId(studentId: string, termId: string): Promise<string | null> {
  const rows = await listAttemptsForStudent(studentId);
  const hit = rows.filter((r) => r.termId === termId).sort((a, b) => b.sequence - a.sequence)[0];
  return hit ? hit.id : null;
}

/** فتح محاولة جديدة (إعادة) للدارس في ترم تاني بكتاب تاني. */
export async function startAttempt(
  input: {
    student: Student;
    termId: string;
    bookId: string;
    bookTitle?: string;
    status?: AttemptStatus;
  },
  actor?: { uid: string },
): Promise<Attempt> {
  const existing = await listAttemptsForStudent(input.student.id);
  const sequence = existing.length ? Math.max(...existing.map((a) => a.sequence)) + 1 : 1;
  const id = attemptId(input.student.id, sequence);
  const row: Omit<Attempt, 'id'> = {
    studentId: input.student.id,
    studentName: input.student.name,
    termId: input.termId,
    bookId: input.bookId,
    bookTitle: input.bookTitle,
    batchId: input.student.batchId,
    sequence,
    status: input.status ?? (sequence > 1 ? 'repeating' : 'active'),
    createdBy: actor?.uid,
  };
  await setDoc(doc(db, 'attempts', id), { ...row, createdAt: serverTimestamp() }, { merge: true });
  return { id, ...row };
}

export async function listAllAttempts(): Promise<Attempt[]> {
  const snap = await getDocs(collection(db, 'attempts'));
  return snap.docs
    .map((d) => ({ id: d.id, ...(d.data() as Omit<Attempt, 'id'>) }))
    .sort((a, b) => a.studentName.localeCompare(b.studentName, 'ar') || a.sequence - b.sequence);
}

/** خريطة studentId → معرّف المحاولة الحالية في الترم. */
export async function loadAttemptIndex(termId: string): Promise<Map<string, string>> {
  const rows = await listAttemptsForTerm(termId);
  const index = new Map<string, string>();
  for (const r of rows) {
    const current = index.get(r.studentId);
    if (!current) index.set(r.studentId, r.id);
    else {
      const prev = rows.find((x) => x.id === current);
      if (!prev || r.sequence > prev.sequence) index.set(r.studentId, r.id);
    }
  }
  return index;
}

/**
 * القراءة بقت على المحاولة: بنسيب صفوف المحاولة الحالية بس،
 * والصفوف القديمة اللي مالهاش attemptId بتفضل مقروءة زي ما هي.
 */
export function keepLatestAttemptRows<T extends { studentId: string; termId?: string; attemptId?: string }>(
  rows: T[],
  termId: string,
  index: Map<string, string>,
): T[] {
  return rows.filter((r) => {
    if (r.termId && r.termId !== termId) return true;
    if (!r.attemptId) return true;
    const current = index.get(r.studentId);
    return !current || r.attemptId === current;
  });
}

export interface MigrationResult {
  scanned: number;
  created: number;
  skipped: number;
  errors: string[];
}

/**
 * الترحيل: محاولة أولى لكل دارس لسه ماعندهوش محاولات.
 * بيمشي على كل الدارسية، وبيربط كتاب الدارس (بالاسم) بأول ترم في النظام.
 * مش بيعدّل مستند الدارس نفسه ولا أي درجة قديمة.
 */
export async function migrateStudentsToFirstAttempts(
  students: Student[],
  terms: Term[],
  books: { id: string; title: string }[],
  actor?: { uid: string },
): Promise<MigrationResult> {
  const result: MigrationResult = { scanned: students.length, created: 0, skipped: 0, errors: [] };
  const term = [...terms].sort((a, b) => (a.startDate ?? '').localeCompare(b.startDate ?? ''))[0];
  if (!term) {
    result.errors.push('مفيش ترمات في النظام — الترحيل محتاج ترم واحد على الأقل.');
    return result;
  }
  for (const s of students) {
    try {
      const existing = await listAttemptsForStudent(s.id);
      if (existing.length) {
        result.skipped += 1;
        continue;
      }
      const book = books.find((b) => b.title === s.khodamBook) ?? books[0];
      if (!book) {
        result.errors.push(`${s.name}: مفيش كتب في النظام.`);
        continue;
      }
      await startAttempt(
        { student: s, termId: term.id, bookId: book.id, bookTitle: book.title, status: 'active' },
        actor,
      );
      result.created += 1;
    } catch (e) {
      result.errors.push(`${s.name}: ${(e as Error).message}`);
    }
  }
  return result;
}

/**
 * تقدّم حالة المحاولة من غير ما حد يكتبها بإيده.
 *
 * - المحاولة بتخلص لما نتائج ترمها تتعمد (مش أول ما الدرجات تتكتب).
 * - المحاولة بتنسحب مع الدارس لو حالته بقت «منسحب».
 * الحالتين دول بس هما اللي بيتحسبوا آليًا؛ «إعادة» بتتفتح بمحاولة جديدة،
 * ومفيش حالة تترجع لورا لوحدها.
 */
export async function completeAttemptsForTerm(
  termId: string,
  studentIds: string[],
): Promise<number> {
  if (!studentIds.length) return 0;
  const wanted = new Set(studentIds);
  const rows = await listAttemptsForTerm(termId);
  const open = rows.filter((a) => wanted.has(a.studentId) && (a.status === 'active' || a.status === 'repeating'));
  await Promise.all(
    open.map((a) =>
      setDoc(doc(db, 'attempts', a.id), { status: 'completed', updatedAt: serverTimestamp() }, { merge: true }),
    ),
  );
  return open.length;
}

/** سحب الدارس بيسحب محاولاته المفتوحة (المتكررة كمان). */
export async function withdrawAttemptsForStudent(studentId: string): Promise<number> {
  const rows = await listAttemptsForStudent(studentId);
  const open = rows.filter((a) => a.status === 'active' || a.status === 'repeating');
  await Promise.all(
    open.map((a) =>
      setDoc(doc(db, 'attempts', a.id), { status: 'withdrawn', updatedAt: serverTimestamp() }, { merge: true }),
    ),
  );
  return open.length;
}
