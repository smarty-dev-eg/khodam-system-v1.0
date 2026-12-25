import { addDoc, collection, doc, getDocs, serverTimestamp, updateDoc } from 'firebase/firestore';
import { db } from './firebase';
import type { Attempt } from './attempts';
import type { Student } from './types';

/**
 * التخرج (§5.4).
 *
 * الدارس بيتسجل خريج بعد أربع حاجات: استكمال الكتب المطلوبة، واجتياز
 * المتطلبات الأكاديمية، واعتماد النتائج النهائية، وقرار إتمام الدراسة.
 *
 * الجهاز بيحسب الأول تلاتة من البيانات الفعلية (محاولات الدارس + نتائج
 * الترمات المعتمدة + الكتب في النظام)، والقرار الرابع بيد الأب الكاهن.
 * ملف الخريج بيفضل في الأرشيف، وبيرجع دارس نشط بقرار جديد بس.
 */

export interface GraduationReadiness {
  studentId: string;
  booksRequired: number;
  booksPassed: number;
  missingBooks: string[];
  /** أسباب عدم الاستكمال — فاضية معناها جاهز */
  reasons: string[];
  ready: boolean;
}

export interface ApprovedResultRow {
  studentId: string;
  termId: string;
  result: 'pass' | 'fail' | 'pending';
}

/**
 * الجاهزية للتخرج: كل كتاب في النظام لازم يكون للدارس محاولة فيه، والترم
 * اللي فيه المحاولة لازم يكون نتيجته معتمدة وناجحة. مفيش رقم مخترع:
 * عدد الكتب ونتائجها من البيانات.
 */
export function graduationReadiness(
  student: Student,
  attempts: Attempt[],
  approvedRows: ApprovedResultRow[],
  books: { id: string; title: string }[],
): GraduationReadiness {
  const own = attempts.filter((a) => a.studentId === student.id);
  const passedTerms = new Set(
    approvedRows.filter((r) => r.studentId === student.id && r.result === 'pass').map((r) => r.termId),
  );
  const missingBooks: string[] = [];
  let booksPassed = 0;
  for (const book of books) {
    const bookAttempts = own.filter((a) => a.bookId === book.id);
    if (!bookAttempts.length) {
      missingBooks.push(book.title);
      continue;
    }
    const passed = bookAttempts.some((a) => passedTerms.has(a.termId));
    if (passed) booksPassed += 1;
    else missingBooks.push(book.title);
  }
  const reasons: string[] = [];
  if (!books.length) reasons.push('مفيش كتب معرّفة في النظام.');
  if (missingBooks.length) reasons.push(`كتب لسه ما اتعتمدتش بنجاح: ${missingBooks.join('، ')}`);
  if (student.status === 'withdrawn' || student.status === 'interrupted') {
    reasons.push('الدارس مش نشط حاليًا — لازم قرار إعادة قيد قبل التخرج.');
  }
  return {
    studentId: student.id,
    booksRequired: books.length,
    booksPassed,
    missingBooks,
    reasons,
    ready: reasons.length === 0 && books.length > 0,
  };
}

export interface GraduationRecord {
  id: string;
  studentId: string;
  studentName: string;
  studentCode: string;
  booksPassed: number;
  booksRequired: number;
  note: string;
  approvedBy: string;
  approvedByName: string;
  approvedAt?: unknown;
}

/** قرار إتمام الدراسة: بيسجل القرار ويحوّل حالة الدارس لخريج. */
export async function graduateStudent(
  student: Student,
  readiness: GraduationReadiness,
  note: string,
  actor: { uid: string; name: string },
): Promise<void> {
  await addDoc(collection(db, 'graduations'), {
    studentId: student.id,
    studentName: student.name,
    studentCode: student.code,
    booksPassed: readiness.booksPassed,
    booksRequired: readiness.booksRequired,
    note: note.trim(),
    approvedBy: actor.uid,
    approvedByName: actor.name,
    approvedAt: serverTimestamp(),
  });

  await updateDoc(doc(db, 'students', student.id), {
    studentState: 'متخرج',
    status: 'graduated',
    graduatedAt: new Date().toISOString(),
    graduatedBy: actor.uid,
    updatedAt: serverTimestamp(),
    updatedBy: actor.uid,
  });
}

export async function listGraduations(): Promise<GraduationRecord[]> {
  const snap = await getDocs(collection(db, 'graduations'));
  return snap.docs
    .map((d) => ({ id: d.id, ...(d.data() as Omit<GraduationRecord, 'id'>) }))
    .sort((a, b) => a.studentName.localeCompare(b.studentName, 'ar'));
}
