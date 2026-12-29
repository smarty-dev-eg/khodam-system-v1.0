import { collection, doc, getDoc, getDocs, query, serverTimestamp, setDoc, where } from 'firebase/firestore';
import { db } from './firebase';
import type { Student } from './types';

/**
 * تسجيل الترم (RF-STU-02 / RF-STU-03).
 *
 * القاعدة: **تسجيل واحد لكل دارس في الترم**، والكتاب بيتقرأ من التسجيل مش من
 * ملف الدارس ولا من دفعة زملائه. المعرّف نفسه هو اللي بيمنع التكرار
 * (`${studentId}_${termId}`) — فالتكرار مستحيل عند حدود البيانات، مش بقرار واجهة.
 *
 * انتقال مرحلي: البيانات القديمة عندها الكتاب على ملف الدارس (`khodamBook`).
 * القراءة بترجع للتسجيل أولًا، ولو مفيش تسجيل بترجع للحقل القديم لحد ما
 * `backfillEnrollments` يتشغل مرة واحدة على الترم الجاري.
 */

export type EnrollmentStatus = 'active' | 'completed' | 'withdrawn';

export interface Enrollment {
  id: string;
  studentId: string;
  studentName?: string;
  termId: string;
  batchId: string;
  /** الكتاب المدرّس في الترم ده لهذا الدارس */
  bookId: string;
  bookTitle: string;
  group?: string;
  /** تاريخ بداية الدراسة في الترم (YYYY-MM-DD) */
  startDate: string;
  status: EnrollmentStatus;
  /** رقم المحاولة اللي التسجيل ده بيمثلها (١ أول مرة) */
  attemptSequence?: number;
  createdAt?: unknown;
  createdBy?: string;
}

export const enrollmentId = (studentId: string, termId: string) => `${studentId}_${termId}`;

/** رمز الخطأ المطلوب في الوثيقة — عشان الاختبار والواجهة يتكلموا بنفس اللغة. */
export class EnrollmentExistsError extends Error {
  code = 'ENROLLMENT_EXISTS';
  constructor(public studentId: string, public termId: string) {
    super('الدارس ده مسجّل في الترم ده بالفعل — تسجيل واحد لكل دارس في الترم.');
    this.name = 'EnrollmentExistsError';
  }
}

export interface CreateEnrollmentInput {
  student: Pick<Student, 'id' | 'name' | 'batchId' | 'group'>;
  termId: string;
  bookId: string;
  bookTitle: string;
  startDate: string;
  attemptSequence?: number;
}

/**
 * إنشاء تسجيل. بيرفض التكرار برمز `ENROLLMENT_EXISTS` — والفحص عند حدود
 * البيانات (قراءة المستند قبل الكتابة + معرّف ثابت) مش في الواجهة.
 */
export async function createEnrollment(
  input: CreateEnrollmentInput,
  actor: { uid: string; name: string },
): Promise<Enrollment> {
  const id = enrollmentId(input.student.id, input.termId);
  const existing = await getDoc(doc(db, 'enrollments', id));
  if (existing.exists()) throw new EnrollmentExistsError(input.student.id, input.termId);

  const row: Omit<Enrollment, 'id' | 'createdAt'> = {
    studentId: input.student.id,
    studentName: input.student.name,
    termId: input.termId,
    batchId: input.student.batchId,
    bookId: input.bookId,
    bookTitle: input.bookTitle,
    ...(input.student.group ? { group: input.student.group } : {}),
    startDate: input.startDate,
    status: 'active',
    ...(input.attemptSequence ? { attemptSequence: input.attemptSequence } : {}),
    createdBy: actor.uid,
  };
  await setDoc(doc(db, 'enrollments', id), { ...row, createdAt: serverTimestamp() });
  return { id, ...row };
}

/** تحديث الكتاب/المجموعة/الحالة على تسجيل قائم — بيُستخدم عند إعادة الكتاب. */
export async function updateEnrollment(
  studentId: string,
  termId: string,
  patch: Partial<Pick<Enrollment, 'bookId' | 'bookTitle' | 'group' | 'status' | 'batchId'>>,
): Promise<void> {
  const id = enrollmentId(studentId, termId);
  const existing = await getDoc(doc(db, 'enrollments', id));
  if (!existing.exists()) throw new Error('مفيش تسجيل للدارس في الترم ده.');
  await setDoc(doc(db, 'enrollments', id), { ...patch, updatedAt: serverTimestamp() }, { merge: true });
}

export async function getEnrollment(studentId: string, termId: string): Promise<Enrollment | null> {
  const snap = await getDoc(doc(db, 'enrollments', enrollmentId(studentId, termId)));
  return snap.exists() ? ({ id: snap.id, ...(snap.data() as Omit<Enrollment, 'id'>) }) : null;
}

export async function listEnrollmentsForTerm(termId: string): Promise<Enrollment[]> {
  const snap = await getDocs(query(collection(db, 'enrollments'), where('termId', '==', termId)));
  return snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<Enrollment, 'id'>) }));
}

export async function listEnrollmentsForStudent(studentId: string): Promise<Enrollment[]> {
  const snap = await getDocs(query(collection(db, 'enrollments'), where('studentId', '==', studentId)));
  return snap.docs
    .map((d) => ({ id: d.id, ...(d.data() as Omit<Enrollment, 'id'>) }))
    .sort((a, b) => a.termId.localeCompare(b.termId));
}

/**
 * كتاب الدارس في ترم معيّن: من التسجيل أولًا، ولو مفيش تسجيل (بيانات قديمة)
 * بيرجع للحقل القديم على الملف. الاسم مقصود: كل قارئ للكتاب لازم يمر من هنا.
 */
export async function bookOfStudent(
  student: Pick<Student, 'id' | 'khodamBook'>,
  termId: string,
): Promise<{ bookId: string; bookTitle: string; fromEnrollment: boolean }> {
  const enrollment = await getEnrollment(student.id, termId);
  if (enrollment) {
    return { bookId: enrollment.bookId, bookTitle: enrollment.bookTitle, fromEnrollment: true };
  }
  return { bookId: '', bookTitle: student.khodamBook ?? '', fromEnrollment: false };
}

export interface BackfillResult {
  created: number;
  skipped: number;
}

/**
 * ترحيل مرة واحدة: كل دارس ملوش تسجيل في الترم الجاري بيتعمله تسجيل من
 * بياناته الحالية (الدفعة + الكتاب على الملف). آمن يتشغل أكتر من مرة:
 * اللي ليه تسجيل بيتخطى.
 */
export async function backfillEnrollments(
  termId: string,
  students: Pick<Student, 'id' | 'name' | 'batchId' | 'group' | 'khodamBook'>[],
  books: { id: string; title: string }[],
  startDate: string,
  actor: { uid: string; name: string },
): Promise<BackfillResult> {
  const existing = new Set((await listEnrollmentsForTerm(termId)).map((e) => e.studentId));
  let created = 0;
  let skipped = 0;
  for (const s of students) {
    if (existing.has(s.id)) {
      skipped += 1;
      continue;
    }
    const title = s.khodamBook ?? '';
    const book = books.find((b) => b.title === title) ?? books[0];
    if (!book) {
      skipped += 1;
      continue;
    }
    await createEnrollment(
      {
        student: { id: s.id, name: s.name, batchId: s.batchId, group: s.group },
        termId,
        bookId: book.id,
        bookTitle: book.title,
        startDate,
      },
      actor,
    );
    created += 1;
  }
  return { created, skipped };
}
