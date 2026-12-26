import {
  addDoc,
  collection,
  doc,
  getDoc,
  getDocs,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
} from 'firebase/firestore';
import { auth, db } from './firebase';
import { scopeFields } from './scope';
import { notifyUser } from './notifications';
import type { Student } from './types';

/**
 * التحضيرات والواجبات والأبحاث (§9.4).
 *
 * التكليف بيتحدد بكتاب ودفعة وترم وتاريخ تسليم ودرجة عظمى، والدارس بيقدم
 * تسليم واحد لكل تكليف (مستند id = assignmentId_studentId)، والخادم بيقيّمه.
 * المتأخر بيتحدد من تاريخ التسليم نفسه — مفيش رقم ثابت في الكود.
 */

export type AssignmentKind = 'prep' | 'homework' | 'research';

export const ASSIGNMENT_KIND_LABEL: Record<AssignmentKind, string> = {
  prep: 'تحضير',
  homework: 'واجب',
  research: 'بحث',
};

export const ASSIGNMENT_KINDS: AssignmentKind[] = ['prep', 'homework', 'research'];

export interface Assignment {
  id: string;
  title: string;
  kind: AssignmentKind;
  description?: string;
  batchId: string;
  bookId?: string;
  bookTitle?: string;
  termId: string;
  /** تاريخ التسليم YYYY-MM-DD */
  dueDate: string;
  maxScore: number;
  createdBy: string;
  createdByName?: string;
  createdAt?: unknown;
}

export type SubmissionStatus = 'submitted' | 'late' | 'graded';

export interface Submission {
  id: string;
  assignmentId: string;
  studentId: string;
  studentName: string;
  text: string;
  submittedAt: string;
  status: SubmissionStatus;
  score: number | null;
  gradedBy?: string;
  gradedByName?: string;
  gradedAt?: string;
  batchId?: string;
  servantIds?: string[];
}

export const submissionId = (assignmentId: string, studentId: string) => `${assignmentId}_${studentId}`;

/** تحقق التكليف — رسالة عربية واضحة لكل حالة. */
export function validateAssignment(input: {
  title: string;
  batchId: string;
  termId: string;
  dueDate: string;
  maxScore: number;
}): string | null {
  if (!input.title.trim()) return 'اكتب عنوان التكليف.';
  if (!input.batchId) return 'اختار الدفعة.';
  if (!input.termId) return 'اختار الترم.';
  if (!input.dueDate) return 'حدد تاريخ التسليم.';
  if (!(Number(input.maxScore) > 0)) return 'الدرجة العظمى لازم تكون أكبر من صفر.';
  return null;
}

/** متأخر ولا في الميعاد — بيتقارن بتاريخ التسليم الفعلي. */
export function submissionStatus(submittedAt: string, dueDate: string): SubmissionStatus {
  const day = submittedAt.slice(0, 10);
  return day > dueDate ? 'late' : 'submitted';
}

export async function createAssignment(
  input: Omit<Assignment, 'id' | 'createdBy' | 'createdAt'>,
  actor: { uid: string; name: string },
): Promise<string> {
  const problem = validateAssignment(input);
  if (problem) throw new Error(problem);
  const ref = await addDoc(collection(db, 'assignments'), {
    ...input,
    createdBy: actor.uid,
    createdByName: actor.name,
    createdAt: serverTimestamp(),
  });
  return ref.id;
}

export async function listAssignmentsForTerm(termId: string): Promise<Assignment[]> {
  const snap = await getDocs(query(collection(db, 'assignments'), where('termId', '==', termId)));
  return snap.docs
    .map((d) => ({ id: d.id, ...(d.data() as Omit<Assignment, 'id'>) }))
    .sort((a, b) => a.dueDate.localeCompare(b.dueDate));
}

export async function listSubmissions(assignmentId: string): Promise<Submission[]> {
  const snap = await getDocs(
    query(collection(db, 'assignmentSubmissions'), where('assignmentId', '==', assignmentId)),
  );
  return snap.docs
    .map((d) => ({ id: d.id, ...(d.data() as Omit<Submission, 'id'>) }))
    .sort((a, b) => a.studentName.localeCompare(b.studentName, 'ar'));
}

/** تسليم الدارس — مستند واحد لكل تكليف، والتعديل مسموح قبل التقييم. */
export async function submitAssignment(
  assignment: Assignment,
  student: Pick<Student, 'id' | 'name'>,
  text: string,
): Promise<void> {
  const trimmed = text.trim();
  if (trimmed.length < 3) throw new Error('اكتب نص التسليم (٣ حروف على الأقل).');
  const submittedAt = new Date().toISOString();
  const scope = await scopeFields(student.id);
  await setDoc(
    doc(db, 'assignmentSubmissions', submissionId(assignment.id, student.id)),
    {
      assignmentId: assignment.id,
      studentId: student.id,
      studentName: student.name,
      text: trimmed,
      submittedAt,
      status: submissionStatus(submittedAt, assignment.dueDate),
      score: null,
      ...scope,
    },
    { merge: true },
  );
  // تسليم جديد = واجب محتاج تقييم، فخادم الدارس بياخد تنبيه (§16.2)
  if (scope.servantIds.length) {
    const actor = { uid: auth.currentUser?.uid ?? student.id, name: student.name };
    await Promise.all(
      scope.servantIds.map((uid) =>
        notifyUser(
          {
            toUserId: uid,
            title: 'تسليم يحتاج تقييم',
            body: `${student.name} سلّم «${assignment.title}»`,
            kind: 'assignmentReview',
            link: '/app/assignments',
          },
          actor,
        ).catch(() => undefined),
      ),
    );
  }
}

/** تقييم الخادم — الدرجة بين صفر والدرجة العظمى، والرسالة بتقول الحد. */
export async function gradeSubmission(
  submission: Submission,
  assignment: Assignment,
  score: number,
  actor: { uid: string; name: string },
): Promise<void> {
  if (!(score >= 0 && score <= assignment.maxScore)) {
    throw new Error(`الدرجة لازم تكون بين ٠ و${assignment.maxScore}.`);
  }
  await updateDoc(doc(db, 'assignmentSubmissions', submission.id), {
    score,
    status: 'graded',
    gradedBy: actor.uid,
    gradedByName: actor.name,
    gradedAt: new Date().toISOString(),
  });
}

export async function getMySubmission(assignmentId: string, studentId: string): Promise<Submission | null> {
  const snap = await getDoc(doc(db, 'assignmentSubmissions', submissionId(assignmentId, studentId)));
  return snap.exists() ? ({ id: snap.id, ...(snap.data() as Omit<Submission, 'id'>) }) : null;
}

export interface AssignmentProgress {
  total: number;
  submitted: number;
  graded: number;
  late: number;
  missing: number;
}

/** موقف التكليف: مين سلّم، مين اتقيّم، مين متأخر، ومين ناقص. */
export function assignmentProgress(assignment: Assignment, students: Student[], submissions: Submission[]): AssignmentProgress {
  const own = students.filter((s) => s.batchId === assignment.batchId && s.status !== 'graduated' && s.status !== 'withdrawn');
  const ids = new Set(submissions.map((s) => s.studentId));
  return {
    total: own.length,
    submitted: submissions.length,
    graded: submissions.filter((s) => s.status === 'graded').length,
    late: submissions.filter((s) => s.status === 'late').length,
    missing: own.filter((s) => !ids.has(s.id)).length,
  };
}

/** المستخدم الحالي — عشان fromUserId في الإشعارات يساوي اللي داخل. */
export function currentActorName(fallback: string): string {
  return auth.currentUser?.displayName || fallback;
}
