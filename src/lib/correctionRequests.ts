import { addDoc, collection, doc, getDocs, query, serverTimestamp, updateDoc, where } from 'firebase/firestore';
import { db } from './firebase';
import { notifyRole, notifyUser } from './notifications';
import type { Role } from './types';

/**
 * مركز الطلبات الموحّد (§12): التصحيح والتظلمات والمراجعة.
 *
 * عشرة أنواع طلبات، وسبع حالات، وكل طلب بيمشي على نفس المسار:
 * جديد ← قيد المراجعة ← (يحتاج استكمالًا) ← مقبول/مرفوض ← تم التنفيذ ← مغلق.
 *
 * قواعد التصحيح (§12.4) متطبقة هنا بالتصميم:
 * - الدارس بيطلب بس، ومش بيعدّل سجله الرسمي.
 * - الخادم والأمين مش بيعدّلوا سجل معتمد من الشاشة دي — الطلب بيتسجل، والتعديل
 *   نفسه بيتم من شاشة السجل اللي بتملكه، والمركز بيسجل إنه اتنفذ بمين وامتى.
 * - السجل الأصلي بيفضل محفوظ، وكل خطوة في الطلب بتتكتب باسم صاحبها ووقتها.
 */

export type CorrectionType =
  | 'personalData'
  | 'attendance'
  | 'coursework'
  | 'examMark'
  | 'note'
  | 'eligibility'
  | 'reEnroll'
  | 'postpone'
  | 'academicDecision'
  | 'assignment';

export const CORRECTION_TYPES: CorrectionType[] = [
  'personalData',
  'attendance',
  'coursework',
  'examMark',
  'note',
  'eligibility',
  'reEnroll',
  'postpone',
  'academicDecision',
  'assignment',
];

export const CORRECTION_TYPE_LABEL: Record<CorrectionType, string> = {
  personalData: 'تصحيح البيانات الشخصية',
  attendance: 'تصحيح الحضور أو الغياب',
  coursework: 'مراجعة درجة أعمال السنة',
  examMark: 'مراجعة درجة امتحان',
  note: 'تصحيح سجل النوتة الروحية',
  eligibility: 'طلب مراجعة أهلية الامتحان',
  reEnroll: 'طلب إعادة قيد بعد انقطاع',
  postpone: 'طلب تأجيل أو استكمال',
  academicDecision: 'طلب مراجعة قرار أكاديمي',
  assignment: 'طلب مراجعة تكليف أو تقييم',
};

/** السجل اللي الطلب بيتعلق بيه — بيظهر كتلميح في الفورم. */
export const CORRECTION_TYPE_TARGET: Record<CorrectionType, string> = {
  personalData: 'الاسم، الميلاد، التليفون، العنوان…',
  attendance: 'السبت أو المحاضرة اللي فيها الغياب',
  coursework: 'المكوّن والدرجة المسجلة',
  examMark: 'المادة والدرجة المسجلة',
  note: 'اليوم اللي في النوتة',
  eligibility: 'الشرط اللي اتعتمد عليه القرار',
  reEnroll: 'تاريخ الانقطاع والدفعة المطلوب الرجوع لها',
  postpone: 'الفترة المطلوبة',
  academicDecision: 'القرار وتاريخه',
  assignment: 'التكليف والتقييم',
};

/** شاشة السجل اللي التعديل بيتم منها — المركز بيسجل، مش بيعدّل. */
export const CORRECTION_TYPE_LINK: Record<CorrectionType, string> = {
  personalData: '/app/students',
  attendance: '/app/attendance',
  coursework: '/app/coursework',
  examMark: '/app/exams',
  note: '/app/review',
  eligibility: '/app/result',
  reEnroll: '/app/students',
  postpone: '/app/students',
  academicDecision: '/app/result',
  assignment: '/app/coursework',
};

export type CorrectionState =
  | 'new'
  | 'reviewing'
  | 'needsInfo'
  | 'accepted'
  | 'rejected'
  | 'executed'
  | 'closed';

export const CORRECTION_STATE_ORDER: CorrectionState[] = [
  'new',
  'reviewing',
  'needsInfo',
  'accepted',
  'rejected',
  'executed',
  'closed',
];

export const CORRECTION_STATE_LABEL: Record<CorrectionState, string> = {
  new: 'جديد',
  reviewing: 'قيد المراجعة',
  needsInfo: 'يحتاج استكمالًا',
  accepted: 'مقبول',
  rejected: 'مرفوض',
  executed: 'تم التنفيذ',
  closed: 'مغلق',
};

export const CORRECTION_STATE_CLASS: Record<CorrectionState, string> = {
  new: 'badge-muted',
  reviewing: 'badge-warning',
  needsInfo: 'badge-warning',
  accepted: 'badge-success',
  rejected: 'badge-danger',
  executed: 'badge-info',
  closed: 'badge-muted',
};

export interface CorrectionStep {
  at: string;
  state: CorrectionState;
  action: string;
  byUid?: string;
  byName?: string;
  note?: string;
}

export interface CorrectionRequest {
  id: string;
  type: CorrectionType;
  /** صاحب السجل اللي الطلب بيتعلق بيه */
  studentId?: string;
  studentName?: string;
  requesterUid: string;
  requesterName: string;
  requesterRole: Role;
  /** السجل أو العنصر المطلوب مراجعته */
  target: string;
  currentValue: string;
  requestedValue: string;
  reason: string;
  /** المرفقات أو الأدلة — نص، لأن رفع الملفات لسه مش مفعّل */
  evidence: string;
  /** للتعديلات اللي بتتكتب في سجل (درجة امتحان): القيمة المنظمة */
  payload?: {
    termId?: string;
    subjectKey?: string;
    subjectLabel?: string;
    newMark?: number;
    componentKey?: string;
    componentLabel?: string;
    newScore?: number;
  };
  assigneeUid?: string;
  assigneeName?: string;
  state: CorrectionState;
  decision?: { at?: string; byUid?: string; byName?: string; reason?: string };
  executedAt?: string;
  executedBy?: string;
  executedByName?: string;
  closedAt?: string;
  closedByName?: string;
  history: CorrectionStep[];
  createdAt?: unknown;
  updatedAt?: unknown;
}

export function tsMillis(value: unknown): number {
  if (!value) return 0;
  if (typeof value === 'string') {
    const t = Date.parse(value);
    return Number.isNaN(t) ? 0 : t;
  }
  if (typeof value === 'object') {
    const v = value as { seconds?: number; toMillis?: () => number; toDate?: () => Date };
    if (typeof v.toMillis === 'function') return v.toMillis();
    if (typeof v.seconds === 'number') return v.seconds * 1000;
    if (typeof v.toDate === 'function') return v.toDate().getTime();
  }
  return 0;
}

export async function listCorrections(): Promise<CorrectionRequest[]> {
  const snap = await getDocs(collection(db, 'corrections'));
  return snap.docs
    .map((d) => ({ id: d.id, ...(d.data() as Omit<CorrectionRequest, 'id'>) }))
    .sort((a, b) => tsMillis(b.createdAt) - tsMillis(a.createdAt));
}

export async function listMyCorrections(uid: string): Promise<CorrectionRequest[]> {
  const snap = await getDocs(query(collection(db, 'corrections'), where('requesterUid', '==', uid)));
  return snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<CorrectionRequest, 'id'>) }));
}

export interface NewCorrectionInput {
  type: CorrectionType;
  studentId?: string;
  studentName?: string;
  target: string;
  currentValue: string;
  requestedValue: string;
  reason: string;
  evidence?: string;
  payload?: {
    termId?: string;
    subjectKey?: string;
    subjectLabel?: string;
    newMark?: number;
    componentKey?: string;
    componentLabel?: string;
    newScore?: number;
  };
}

/** تقديم طلب: بيتسجل بحالة «جديد» وبخطوة أولى في سجله. */
export async function createCorrection(
  input: NewCorrectionInput,
  actor: { uid: string; name: string; role: Role },
): Promise<string> {
  const history: CorrectionStep[] = [
    {
      at: new Date().toISOString(),
      state: 'new',
      action: 'تقديم الطلب',
      byUid: actor.uid,
      byName: actor.name,
    },
  ];
  const ref = await addDoc(collection(db, 'corrections'), {
    type: input.type,
    studentId: input.studentId ?? '',
    studentName: input.studentName ?? '',
    requesterUid: actor.uid,
    requesterName: actor.name,
    requesterRole: actor.role,
    target: input.target.trim(),
    currentValue: input.currentValue.trim(),
    requestedValue: input.requestedValue.trim(),
    reason: input.reason.trim(),
    evidence: (input.evidence ?? '').trim(),
    payload: input.payload ?? {},
    state: 'new',
    history,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  });

  await notifyRole(
    {
      toRole: 'amin',
      title: `طلب ${CORRECTION_TYPE_LABEL[input.type]}`,
      body: `${actor.name} قدّم طلب ${CORRECTION_TYPE_LABEL[input.type]}${input.studentName ? ` للدارس ${input.studentName}` : ''}.`,
      kind: 'markRequest',
      link: '/app/corrections',
    },
    actor,
  );

  return ref.id;
}

/** نقل الطلب لحالة جديدة وتسجيل الخطوة في سجله. */
export async function moveCorrection(
  req: CorrectionRequest,
  next: CorrectionState,
  action: string,
  note: string,
  actor: { uid: string; name: string },
  extra?: Partial<CorrectionRequest>,
): Promise<void> {
  const history: CorrectionStep[] = [
    ...(req.history ?? []),
    {
      at: new Date().toISOString(),
      state: next,
      action,
      byUid: actor.uid,
      byName: actor.name,
      note: note.trim(),
    },
  ];
  await updateDoc(doc(db, 'corrections', req.id), {
    ...(extra ?? {}),
    state: next,
    history,
    updatedAt: serverTimestamp(),
  });

  // صاحب الطلب بيتابع الرد
  await notifyUser(
    {
      toUserId: req.requesterUid,
      title: `طلب ${CORRECTION_TYPE_LABEL[req.type]}: ${CORRECTION_STATE_LABEL[next]}`,
      body: `${action}${note.trim() ? ` — ${note.trim()}` : ''}`,
      kind: 'markDecision',
      link: '/app/corrections',
    },
    actor,
  );
}

/** القرار: مقبول أو مرفوض — بسبب مكتوب إجباري في الحالتين. */
export async function decideCorrection(
  req: CorrectionRequest,
  decision: 'accepted' | 'rejected',
  reason: string,
  actor: { uid: string; name: string },
): Promise<void> {
  await moveCorrection(
    req,
    decision,
    decision === 'accepted' ? 'قرار بالقبول' : 'قرار بالرفض',
    reason,
    actor,
    {
      decision: {
        at: new Date().toISOString(),
        byUid: actor.uid,
        byName: actor.name,
        reason: reason.trim(),
      },
    },
  );
}

/** تسجيل إن التعديل اتنفذ في شاشة السجل — المركز مش بيكتب في السجل الرسمي. */
export async function executeCorrection(
  req: CorrectionRequest,
  note: string,
  actor: { uid: string; name: string },
): Promise<void> {
  await moveCorrection(req, 'executed', 'تسجيل تنفيذ التصحيح', note, actor, {
    executedAt: new Date().toISOString(),
    executedBy: actor.uid,
    executedByName: actor.name,
  });
}

/** إغلاق الطلب بعد التنفيذ (أو إغلاق طلب مرفوض). */
export async function closeCorrection(
  req: CorrectionRequest,
  note: string,
  actor: { uid: string; name: string },
): Promise<void> {
  await moveCorrection(req, 'closed', 'إغلاق الطلب', note, actor, {
    closedAt: new Date().toISOString(),
    closedByName: actor.name,
  });
}

/** إسناد مسؤول المراجعة. */
export async function assignCorrection(
  req: CorrectionRequest,
  assignee: { uid: string; name: string },
  actor: { uid: string; name: string },
): Promise<void> {
  await moveCorrection(req, req.state === 'new' ? 'reviewing' : req.state, 'إسناد المراجعة', assignee.name, actor, {
    assigneeUid: assignee.uid,
    assigneeName: assignee.name,
  });
}

/** عدّادات الحالات — بتستخدمها الشاشة. */
export function countByState(list: CorrectionRequest[]): Record<CorrectionState, number> {
  const out = {
    new: 0,
    reviewing: 0,
    needsInfo: 0,
    accepted: 0,
    rejected: 0,
    executed: 0,
    closed: 0,
  } as Record<CorrectionState, number>;
  for (const r of list) if (out[r.state] !== undefined) out[r.state] += 1;
  return out;
}
