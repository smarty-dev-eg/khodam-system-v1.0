import { addDoc, collection, doc, getDocs, query, serverTimestamp, setDoc, updateDoc, where } from 'firebase/firestore';
import { db } from './firebase';
import { updateStudent } from './data';
import type { Student } from './types';

/**
 * سجل التأجيل والانقطاع والعودة (المستند الوظيفي §4.5).
 *
 * كل طلب بيتسجل بسببه وتواريخه وقراره، ومفيش حذف لأي سجل قديم:
 * التأجيل أو الانقطاع مش بيمسح تاريخ الدارس، ولا بيعيد بناءه من الأول.
 * الموافقة على الطلب هي اللي بتغيّر حالة الدارس الإدارية، مش الطلب نفسه.
 */

export type LeaveKind = 'postpone' | 'interrupt' | 'return';
export type LeaveDecision = 'pending' | 'approved' | 'rejected';

export const LEAVE_KIND_LABEL: Record<LeaveKind, string> = {
  postpone: 'تأجيل',
  interrupt: 'انقطاع',
  return: 'عودة',
};

export const LEAVE_DECISION_LABEL: Record<LeaveDecision, string> = {
  pending: 'مستني قرار',
  approved: 'تمت الموافقة',
  rejected: 'مرفوض',
};

export const LEAVE_DECISION_CLASS: Record<LeaveDecision, string> = {
  pending: 'badge-warning',
  approved: 'badge-success',
  rejected: 'badge-danger',
};

export interface StudentLeave {
  id: string;
  studentId: string;
  studentName: string;
  kind: LeaveKind;
  /** سبب الطلب — مطلوب في الثلاثة */
  reason: string;
  /** بداية التأجيل أو تاريخ الانقطاع */
  startDate?: string;
  /** نهاية التأجيل إن كانت محددة */
  endDate?: string;
  decision: LeaveDecision;
  decidedAt?: string;
  decidedBy?: string;
  decidedByName?: string;
  decisionNote?: string;
  /** العودة: الدفعة والمجموعة اللي بيرجع لهم */
  returnBatchId?: string;
  returnGroup?: string;
  returnBookId?: string;
  returnBookTitle?: string;
  returnTermId?: string;
  createdAt?: unknown;
  createdBy?: string;
  createdByName?: string;
}

export const LEAVE_KINDS: LeaveKind[] = ['postpone', 'interrupt', 'return'];

export async function listLeaves(studentId: string): Promise<StudentLeave[]> {
  const snap = await getDocs(query(collection(db, 'studentLeaves'), where('studentId', '==', studentId)));
  return snap.docs
    .map((d) => ({ id: d.id, ...(d.data() as Omit<StudentLeave, 'id'>) }))
    .sort((a, b) => String(b.startDate ?? '').localeCompare(String(a.startDate ?? '')));
}

export async function listAllLeaves(): Promise<StudentLeave[]> {
  const snap = await getDocs(collection(db, 'studentLeaves'));
  return snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<StudentLeave, 'id'>) }));
}

export interface NewLeaveInput {
  student: Student;
  kind: LeaveKind;
  reason: string;
  startDate?: string;
  endDate?: string;
  returnBatchId?: string;
  returnGroup?: string;
  returnBookId?: string;
  returnBookTitle?: string;
  returnTermId?: string;
}

/** تسجيل طلب تأجيل/انقطاع/عودة — بيدخل بحالة «مستني قرار». */
export async function requestLeave(
  input: NewLeaveInput,
  actor: { uid: string; name: string },
): Promise<string> {
  const row: Omit<StudentLeave, 'id'> = {
    studentId: input.student.id,
    studentName: input.student.name,
    kind: input.kind,
    reason: input.reason.trim(),
    startDate: input.startDate || '',
    endDate: input.endDate || '',
    decision: 'pending',
    returnBatchId: input.returnBatchId || '',
    returnGroup: input.returnGroup?.trim() || '',
    returnBookId: input.returnBookId || '',
    returnBookTitle: input.returnBookTitle || '',
    returnTermId: input.returnTermId || '',
    createdBy: actor.uid,
    createdByName: actor.name,
  };
  const ref = await addDoc(collection(db, 'studentLeaves'), {
    ...row,
    createdAt: serverTimestamp(),
  });
  return ref.id;
}

const STATE_BY_KIND: Record<LeaveKind, { state: string; status: Student['status'] }> = {
  postpone: { state: 'مؤجل', status: 'postponed' },
  interrupt: { state: 'منقطع', status: 'interrupted' },
  return: { state: 'عائد للدراسة', status: 'active' },
};

/**
 * قرار الطلب. الموافقة على التأجيل أو الانقطاع بتنقل الحالة الإدارية للدارس،
 * والموافقة على العودة بترجّعه نشط وبتحدّث الدفعة/المجموعة اللي رجع لها.
 * الرفض مش بيغيّر حالة الدارس.
 */
export async function decideLeave(
  leave: StudentLeave,
  decision: Exclude<LeaveDecision, 'pending'>,
  note: string,
  actor: { uid: string; name: string },
): Promise<void> {
  await updateDoc(doc(db, 'studentLeaves', leave.id), {
    decision,
    decidedAt: new Date().toISOString(),
    decidedBy: actor.uid,
    decidedByName: actor.name,
    decisionNote: note.trim(),
  });

  if (decision !== 'approved') return;

  const target = STATE_BY_KIND[leave.kind];
  const patch: Partial<Omit<Student, 'id' | 'code' | 'createdAt' | 'createdBy'>> = {
    studentState: target.state,
    status: target.status,
  };
  if (leave.kind === 'return') {
    if (leave.returnBatchId) patch.batchId = leave.returnBatchId;
    if (leave.returnGroup) patch.group = leave.returnGroup;
    if (leave.returnBookTitle) patch.khodamBook = leave.returnBookTitle;
    if (leave.returnTermId) patch.joinedTermId = leave.returnTermId;
  }
  await updateStudent(leave.studentId, patch, actor.uid);
}

/** تحديث سجل قديم لسه مستني قرار (تعديل ملاحظة القرار مثلًا) — للأمين والأب. */
export async function setLeaveDecisionNote(
  leaveId: string,
  note: string,
  actor: { uid: string; name: string },
): Promise<void> {
  await setDoc(
    doc(db, 'studentLeaves', leaveId),
    { decisionNote: note.trim(), decidedByName: actor.name, decidedBy: actor.uid },
    { merge: true },
  );
}
