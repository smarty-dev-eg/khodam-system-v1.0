import { doc, getDoc, updateDoc, serverTimestamp } from 'firebase/firestore';
import { db } from './firebase';
import type { StudentStatus } from './types';

/**
 * آلة حالة الدارس (RF-STU-07 / §6.1 / INV-17).
 *
 * الحالة مش كلمة في خانة: هي مجموعة انتقالات مسموحة، وأي انتقال مش مرسوم
 * بيترفض برمز STATE_TRANSITION_NOT_ALLOWED. الجدول هنا هو المصدر الوحيد —
 * الشاشات بتسأل الدالة، مش بتكتب حالة على طول.
 *
 * الحالة التفصيلية بتتخزن في `students.state`، وبيفضل معاها الحقل القديم
 * `status` متزامن عشان الشاشات والتقارير القديمة تفضل شغالة.
 */

export type StudentState =
  | 'APPLICANT'
  | 'INTERVIEW'
  | 'ACCEPTED'
  | 'ENROLLED'
  | 'ACTIVE'
  | 'LISTENER'
  | 'INTERRUPTED'
  | 'REPEATER'
  | 'GRADUATE'
  | 'WITHDRAWN';

export const STUDENT_STATE_LABEL: Record<StudentState, string> = {
  APPLICANT: 'قدّم ولم يُقبل',
  INTERVIEW: 'في المقابلة',
  ACCEPTED: 'مقبول ولم يبدأ',
  ENROLLED: 'مسجَّل في ترم',
  ACTIVE: 'دارس حالي',
  LISTENER: 'مستمع',
  INTERRUPTED: 'منقطع',
  REPEATER: 'معيد كتابًا',
  GRADUATE: 'خريج',
  WITHDRAWN: 'منسحب',
};

/** الانتقالات المرسومة في §6.1 — كل اللي مش هنا مرفوض. */
export const ALLOWED_TRANSITIONS: Record<StudentState, StudentState[]> = {
  APPLICANT: ['INTERVIEW', 'WITHDRAWN'], // T-01 · T-13
  INTERVIEW: ['ACCEPTED', 'WITHDRAWN'], // T-02 · T-03
  ACCEPTED: ['ENROLLED', 'WITHDRAWN'], // T-04 · T-13
  ENROLLED: ['ACTIVE', 'WITHDRAWN'], // T-05 · T-13
  ACTIVE: ['REPEATER', 'LISTENER', 'INTERRUPTED', 'GRADUATE', 'WITHDRAWN'], // T-06 · T-07 · T-11 · T-12 · T-13
  LISTENER: ['ACTIVE', 'WITHDRAWN'], // T-08 · T-13
  REPEATER: ['ACTIVE', 'WITHDRAWN'], // T-09 · T-13
  INTERRUPTED: ['ACTIVE', 'WITHDRAWN'], // T-10 · T-13
  GRADUATE: ['WITHDRAWN'], // T-13 بس — مفيش رجوع من التخرج
  WITHDRAWN: [], // حالة نهائية
};

/** رقم البند في الجدول — بيتسجل مع كل انتقال عشان التدقيق يشاور على السبب. */
export const TRANSITION_CODE: Record<string, string> = {
  'APPLICANT>INTERVIEW': 'T-01',
  'INTERVIEW>ACCEPTED': 'T-02',
  'INTERVIEW>WITHDRAWN': 'T-03',
  'ACCEPTED>ENROLLED': 'T-04',
  'ENROLLED>ACTIVE': 'T-05',
  'ACTIVE>REPEATER': 'T-06',
  'ACTIVE>LISTENER': 'T-07',
  'LISTENER>ACTIVE': 'T-08',
  'REPEATER>ACTIVE': 'T-09',
  'INTERRUPTED>ACTIVE': 'T-10',
  'ACTIVE>INTERRUPTED': 'T-11',
  'ACTIVE>GRADUATE': 'T-12',
};

export class StateTransitionError extends Error {
  constructor(public code: string, message: string) {
    super(message);
    this.name = 'StateTransitionError';
  }
}

export function transitionAllowed(from: StudentState, to: StudentState): boolean {
  return (ALLOWED_TRANSITIONS[from] ?? []).includes(to);
}

/** بنود الانتقال الممكنة من حالة معيّنة — الشاشة بتعرض دي بس. */
export function nextStates(from: StudentState): StudentState[] {
  return ALLOWED_TRANSITIONS[from] ?? [];
}

/** الحقل القديم `status` بيتحدّث مع الحالة التفصيلية. */
export function legacyStatusOf(state: StudentState): StudentStatus {
  switch (state) {
    case 'LISTENER':
      return 'listener';
    case 'INTERRUPTED':
      return 'interrupted';
    case 'GRADUATE':
      return 'graduated';
    case 'WITHDRAWN':
      return 'withdrawn';
    default:
      return 'active';
  }
}

/** الحالة التفصيلية من الحقل القديم — للدارسين القدامى اللي لسه من غير `state`. */
export function stateFromLegacy(status?: StudentStatus): StudentState {
  switch (status) {
    case 'listener':
      return 'LISTENER';
    case 'interrupted':
      return 'INTERRUPTED';
    case 'graduated':
      return 'GRADUATE';
    case 'withdrawn':
      return 'WITHDRAWN';
    default:
      return 'ACTIVE';
  }
}

export interface StateHistoryEntry {
  from: StudentState;
  to: StudentState;
  code?: string;
  by: string;
  byName?: string;
  reason?: string;
  at?: unknown;
}

export function assertTransition(from: StudentState, to: StudentState): void {
  if (!transitionAllowed(from, to)) {
    throw new StateTransitionError(
      'STATE_TRANSITION_NOT_ALLOWED',
      `مينفعش الدارس ينتقل من «${STUDENT_STATE_LABEL[from]}» لـ«${STUDENT_STATE_LABEL[to]}». ` +
        'الانتقالات المسموحة من الحالة دي: ' +
        (nextStates(from).map((s) => STUDENT_STATE_LABEL[s]).join(' · ') || 'مفيش — حالة نهائية'),
    );
  }
}

/**
 * تنفيذ انتقال حالة دارس. بيرفض الانتقال غير المرسوم قبل أي كتابة،
 * وبيسجّل الانتقال في `stateHistory` باسم صاحبه وسببه.
 */
export async function moveStudentState(
  studentId: string,
  to: StudentState,
  actor: { uid: string; name?: string },
  reason?: string,
): Promise<StudentState> {
  const ref = doc(db, 'students', studentId);
  const snap = await getDoc(ref);
  if (!snap.exists()) {
    throw new StateTransitionError('STUDENT_NOT_FOUND', 'ملف الدارس مش موجود.');
  }
  const data = snap.data() as { state?: StudentState; status?: StudentStatus; stateHistory?: StateHistoryEntry[] };
  const from: StudentState = data.state ?? stateFromLegacy(data.status);
  assertTransition(from, to);
  if (to === 'WITHDRAWN' && !reason?.trim()) {
    throw new StateTransitionError('REASON_REQUIRED', 'الانسحاب لازم يتكتب سببه.');
  }
  const entry: StateHistoryEntry = {
    from,
    to,
    ...(TRANSITION_CODE[`${from}>${to}`] ? { code: TRANSITION_CODE[`${from}>${to}`] } : {}),
    by: actor.uid,
    ...(actor.name ? { byName: actor.name } : {}),
    ...(reason ? { reason } : {}),
    at: new Date().toISOString(),
  };
  await updateDoc(ref, {
    state: to,
    status: legacyStatusOf(to),
    stateHistory: [...(data.stateHistory ?? []), entry],
    updatedAt: serverTimestamp(),
    updatedBy: actor.uid,
  });
  return to;
}
