import { addDoc, collection, doc, getDocs, query, serverTimestamp, updateDoc, where } from 'firebase/firestore';
import { db } from './firebase';
import { notifyUser } from './notifications';

/**
 * التكليفات والتفويضات (§13).
 *
 * التكليف (§13.1): مسؤولية عملية محددة لشخص داخل الخدمة، بنطاق وتاريخ.
 * ما ينشئش رتبة إدارية جديدة — الدور الأساسي بيفضل زي ما هو.
 *
 * التفويض (§13.2): صلاحيات إضافية محددة لمدة محددة، يدوي وصريح:
 * ما بيغيّرش الدور ولا طريقة الدخول، وبينتهي بانتهاء مدته أو بيتلغى قبله،
 * ومفيش حد بيفوّض نفسه، والاعتماد النهائي مش قابل للتفويض.
 *
 * الأنواع والأفعال هي اللي في §13.1 و§13.3 — مفيش حكم كنسي ولا مصفوفة
 * صلاحيات تفصيلية (دي لسه محتاجة اعتماد، §13.4).
 */

export type DutyState = 'active' | 'ended' | 'canceled';

export const DUTY_TYPES = [
  { key: 'groupServant', label: 'خادم مجموعة' },
  { key: 'attendanceOfficer', label: 'مسؤول حضور' },
  { key: 'noteOfficer', label: 'مسؤول نوتة' },
  { key: 'contestOfficer', label: 'مسؤول مسابقات' },
  { key: 'subjectOfficer', label: 'مسؤول مادة' },
  { key: 'reportsOfficer', label: 'مسؤول تقارير' },
  { key: 'homeworkOfficer', label: 'مسؤول متابعة واجبات' },
] as const;

export const SCOPE_KINDS = [
  { key: 'batch', label: 'دفعة' },
  { key: 'book', label: 'كتاب' },
  { key: 'term', label: 'ترم' },
  { key: 'group', label: 'مجموعة' },
  { key: 'subject', label: 'مادة' },
] as const;

/** الأفعال (§13.3) — «اعتماد» مش منها: الاعتماد بيفضل للدور (§13.4). */
export const DUTY_ACTIONS = [
  { key: 'view', label: 'عرض' },
  { key: 'add', label: 'إضافة' },
  { key: 'edit', label: 'تعديل' },
  { key: 'review', label: 'مراجعة' },
  { key: 'export', label: 'تصدير' },
  { key: 'manage', label: 'إدارة' },
] as const;

/** الصلاحيات القابلة للتفويض — أفعال موجودة في النظام فعلًا. */
export const DELEGABLE = [
  { key: 'recordAttendance', label: 'تسجيل الحضور' },
  { key: 'reviewNote', label: 'مراجعة النوتة' },
  { key: 'recordCoursework', label: 'رصد أعمال السنة' },
  { key: 'reviewCorrections', label: 'مراجعة طلبات التصحيح' },
  { key: 'viewReports', label: 'الاطلاع على التقارير' },
  { key: 'exportData', label: 'تصدير البيانات' },
] as const;

export interface Duty {
  id: string;
  personUid: string;
  personName: string;
  typeKey: string;
  typeLabel: string;
  scopeKind: string;
  scopeLabel: string;
  actions: string[];
  startDate: string;
  endDate: string;
  issuedBy: string;
  issuedByName: string;
  state: DutyState;
  note?: string;
  endedAt?: string;
  endedByName?: string;
  endReason?: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface Delegation {
  id: string;
  grantorUid: string;
  grantorName: string;
  delegateUid: string;
  delegateName: string;
  permissions: string[];
  scopeKind: string;
  scopeLabel: string;
  startDate: string;
  endDate: string;
  state: 'active' | 'revoked' | 'expired';
  note?: string;
  revokedAt?: string;
  revokedByName?: string;
  revokeReason?: string;
  decisions: { at: string; byUid: string; byName: string; action: string; note?: string }[];
  createdAt?: unknown;
  updatedAt?: unknown;
}

export const dutyLabel = (list: readonly { key: string; label: string }[], key: string) =>
  list.find((x) => x.key === key)?.label ?? key;

export const todayISO = () => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};

/** الحالة الفعلية: اللي تاريخه خلص بيبقى منتهي حتى لو محدش لمسه. */
export function dutyState(duty: Duty): DutyState {
  if (duty.state !== 'active') return duty.state;
  return duty.endDate && duty.endDate < todayISO() ? 'ended' : 'active';
}

export function delegationState(d: Delegation): Delegation['state'] {
  if (d.state !== 'active') return d.state;
  return d.endDate && d.endDate < todayISO() ? 'expired' : 'active';
}

export interface DutyInput {
  personUid: string;
  personName: string;
  typeKey: string;
  scopeKind: string;
  scopeLabel: string;
  actions: string[];
  startDate: string;
  endDate: string;
  note?: string;
}

/** تحقق التكليف — رسالة عربية واضحة لكل حالة، مش رفض صامت. */
export function validateDuty(input: DutyInput): string | null {
  if (!input.personUid) return 'اختار الشخص المكلف.';
  if (!input.typeKey) return 'اختار نوع المهمة.';
  if (!input.scopeLabel.trim()) return 'حدد النطاق (دفعة أو كتاب أو ترم أو مجموعة أو مادة).';
  if (!input.actions.length) return 'اختار مهمة واحدة على الأقل مسموح له بتنفيذها.';
  if (!input.startDate) return 'اكتب تاريخ البداية.';
  if (!input.endDate) return 'اكتب تاريخ النهاية.';
  if (input.endDate < input.startDate) return 'تاريخ النهاية قبل البداية.';
  return null;
}

export async function listDuties(): Promise<Duty[]> {
  const snap = await getDocs(collection(db, 'duties'));
  return snap.docs
    .map((d) => ({ id: d.id, ...(d.data() as Omit<Duty, 'id'>) }))
    .sort((a, b) => (b.startDate ?? '').localeCompare(a.startDate ?? ''));
}

export async function listDelegations(): Promise<Delegation[]> {
  const snap = await getDocs(collection(db, 'delegations'));
  return snap.docs
    .map((d) => ({
      ...(d.data() as Omit<Delegation, 'id'>),
      decisions: (d.data() as Omit<Delegation, 'id'>).decisions ?? [],
      id: d.id,
    }))
    .sort((a, b) => (b.startDate ?? '').localeCompare(a.startDate ?? ''));
}

export async function createDuty(input: DutyInput, actor: { uid: string; name: string }): Promise<void> {
  const problem = validateDuty(input);
  if (problem) throw new Error(problem);
  await addDoc(collection(db, 'duties'), {
    personUid: input.personUid,
    personName: input.personName,
    typeKey: input.typeKey,
    typeLabel: dutyLabel(DUTY_TYPES, input.typeKey),
    scopeKind: input.scopeKind,
    scopeLabel: input.scopeLabel.trim(),
    actions: input.actions,
    startDate: input.startDate,
    endDate: input.endDate,
    note: input.note?.trim() || '',
    issuedBy: actor.uid,
    issuedByName: actor.name,
    state: 'active' as DutyState,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  });

  // المكلف بيتنبه إن عليه مهمة جديدة (§16.2)
  await notifyUser(
    {
      toUserId: input.personUid,
      title: 'تكليف جديد',
      body: `${dutyLabel(DUTY_TYPES, input.typeKey)} — ${input.scopeLabel.trim()}`,
      kind: 'duty',
      link: '/app/duties',
    },
    actor,
  ).catch(() => undefined);
}

export async function endDuty(duty: Duty, reason: string, actor: { uid: string; name: string }): Promise<void> {
  if (reason.trim().length < 4) throw new Error('إنهاء التكليف محتاج سبب مكتوب.');
  await updateDoc(doc(db, 'duties', duty.id), {
    state: 'ended' as DutyState,
    endedAt: new Date().toISOString(),
    endedByName: actor.name,
    endReason: reason.trim(),
    updatedAt: serverTimestamp(),
  });
}

export interface DelegationInput {
  delegateUid: string;
  delegateName: string;
  permissions: string[];
  scopeKind: string;
  scopeLabel: string;
  startDate: string;
  endDate: string;
  note?: string;
}

export function validateDelegation(input: DelegationInput, grantorUid: string): string | null {
  if (!input.delegateUid) return 'اختار الشخص اللي هياخد التفويض.';
  if (input.delegateUid === grantorUid) return 'مينفعش تفوّض نفسك — التفويض لحد تاني.';
  if (!input.permissions.length) return 'اختار صلاحية واحدة على الأقل.';
  if (!input.scopeLabel.trim()) return 'حدد نطاق الصلاحية.';
  if (!input.startDate || !input.endDate) return 'اكتب تاريخ البداية والنهاية.';
  if (input.endDate < input.startDate) return 'تاريخ النهاية قبل البداية.';
  return null;
}

export async function createDelegation(
  input: DelegationInput,
  actor: { uid: string; name: string },
): Promise<void> {
  const problem = validateDelegation(input, actor.uid);
  if (problem) throw new Error(problem);
  await addDoc(collection(db, 'delegations'), {
    grantorUid: actor.uid,
    grantorName: actor.name,
    delegateUid: input.delegateUid,
    delegateName: input.delegateName,
    permissions: input.permissions,
    scopeKind: input.scopeKind,
    scopeLabel: input.scopeLabel.trim(),
    startDate: input.startDate,
    endDate: input.endDate,
    note: input.note?.trim() || '',
    state: 'active' as Delegation['state'],
    decisions: [],
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  });
}

export async function revokeDelegation(
  delegation: Delegation,
  reason: string,
  actor: { uid: string; name: string },
): Promise<void> {
  if (reason.trim().length < 4) throw new Error('إلغاء التفويض محتاج سبب مكتوب.');
  await updateDoc(doc(db, 'delegations', delegation.id), {
    state: 'revoked' as Delegation['state'],
    revokedAt: new Date().toISOString(),
    revokedByName: actor.name,
    revokeReason: reason.trim(),
    updatedAt: serverTimestamp(),
  });
}

/** سجل القرارات اللي اتعملت أثناء التفويض (§13.2). */
export async function logDelegationDecision(
  delegation: Delegation,
  action: string,
  note: string,
  actor: { uid: string; name: string },
): Promise<void> {
  await updateDoc(doc(db, 'delegations', delegation.id), {
    decisions: [
      ...(delegation.decisions ?? []),
      { at: new Date().toISOString(), byUid: actor.uid, byName: actor.name, action, note },
    ],
    updatedAt: serverTimestamp(),
  });
}

/** هل عنده تفويض ساري بالصلاحية دي النهاردة؟ */
export async function activeDelegationFor(uid: string, permission: string): Promise<Delegation | null> {
  const snap = await getDocs(query(collection(db, 'delegations'), where('delegateUid', '==', uid)));
  const rows = snap.docs.map((d) => ({
    ...(d.data() as Omit<Delegation, 'id'>),
    decisions: (d.data() as Omit<Delegation, 'id'>).decisions ?? [],
    id: d.id,
  }));
  const today = todayISO();
  return (
    rows.find(
      (d) =>
        delegationState(d) === 'active' &&
        d.startDate <= today &&
        (d.permissions ?? []).includes(permission),
    ) ?? null
  );
}
