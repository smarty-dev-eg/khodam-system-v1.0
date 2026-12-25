import { collection, doc, getDoc, getDocs, query, serverTimestamp, setDoc, where } from 'firebase/firestore';
import { db } from './firebase';
import { createLoginAccount } from './data';
import { reserveStudentCode } from './codes';
import { startAttempt } from './attempts';
import type { Settings } from './settings';
import type { Student } from './types';

/**
 * طلب الالتحاق: تسع خطوات وسبع حالات.
 *
 * الخطوات: ١ إنشاء الطلب ٢ تسجيل بيانات المتقدم ٣ إصدار رمز متابعة
 * ٤ مراجعة المسؤولين ٥ تحديد حاجة لمقابلة أو استكمال ٦ نتيجة المقابلة/المراجعة
 * ٧ قرار القبول أو الرفض أو الاستكمال ٨ إخطار المتقدم ٩ التحويل لملف دارس.
 *
 * الحالات السبع: جديد، قيد المراجعة، يحتاج استكمالًا، بانتظار المقابلة،
 * مقبول، مرفوض، محول إلى دارس. الأسماء دي مقترحة من المستند الوظيفي ومراجعة
 * إدارة الخدمة لفظيًا بعدين، فتغيير الصياغة إعادة تسمية بس.
 *
 * رمز المتابعة هو معرّف المستند نفسه: اللي معاه الرمز بيشوف طلبه من غير حساب،
 * واللي معاهوش ما بيشوفش حاجة.
 */

export type ApplicationState =
  | 'new'
  | 'reviewing'
  | 'needsInfo'
  | 'interview'
  | 'accepted'
  | 'rejected'
  | 'converted';

export const APPLICATION_STATE_LABEL: Record<ApplicationState, string> = {
  new: 'جديد',
  reviewing: 'قيد المراجعة',
  needsInfo: 'يحتاج استكمالًا',
  interview: 'بانتظار المقابلة',
  accepted: 'مقبول',
  rejected: 'مرفوض',
  converted: 'محول إلى دارس',
};

export const APPLICATION_STATE_CLASS: Record<ApplicationState, string> = {
  new: 'badge-muted',
  reviewing: 'badge-warning',
  needsInfo: 'badge-warning',
  interview: 'badge-warning',
  accepted: 'badge-success',
  rejected: 'badge-danger',
  converted: 'badge-success',
};

/** ترتيب الحالات في المسار — بتستخدمه شاشة المراجعة. */
export const APPLICATION_STATE_ORDER: ApplicationState[] = [
  'new',
  'reviewing',
  'needsInfo',
  'interview',
  'accepted',
  'rejected',
  'converted',
];

export const OPEN_STATES: ApplicationState[] = ['new', 'reviewing', 'needsInfo', 'interview'];

export interface Applicant {
  name: string;
  gender?: 'male' | 'female';
  birthDate?: string;
  nationalId?: string;
  phone: string;
  guardianPhone?: string;
  email?: string;
  address?: string;
  schoolOrJob?: string;
  schoolYear?: string;
  confessionFather?: string;
  notes?: string;
}

export interface ApplicationStep {
  step: number;
  action: string;
  state: ApplicationState;
  at?: unknown;
  byUid?: string;
  byName?: string;
  note?: string;
}

/** الخطوة ٨: الإخطار اللي المتقدم بيقراه على صفحة المتابعة برمزه. */
export interface ApplicationNotice {
  text: string;
  at?: unknown;
  byUid?: string;
  byName?: string;
}

export interface Application {
  id: string;
  code: string;
  applicant: Applicant;
  state: ApplicationState;
  history: ApplicationStep[];
  /** الخطوة ٥: المطلوب استكماله بالظبط */
  needsInfoNote?: string;
  interview?: { when?: string; doneAt?: string; result?: 'pass' | 'fail'; note?: string };
  decision?: { at?: unknown; byUid?: string; byName?: string; reason?: string };
  /** الخطوة ٨: آخر إخطار للمتقدم */
  notice?: ApplicationNotice;
  /** الخطوة ٩: ملف الدارس اللي اتحول له */
  studentId?: string;
  studentCode?: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

/** حروف من غير اللي بتتلخبط في القراءة (0/O، 1/I/L) — الرمز بيتقال في التليفون. */
const CODE_ALPHABET = '23456789ABCDEFGHJKMNPQRSTUVWXYZ';

export function newTrackingCode(): string {
  let out = '';
  const bytes = new Uint8Array(8);
  if (typeof crypto !== 'undefined' && crypto.getRandomValues) crypto.getRandomValues(bytes);
  else for (let i = 0; i < bytes.length; i += 1) bytes[i] = Math.floor(Math.random() * 256);
  for (let i = 0; i < bytes.length; i += 1) out += CODE_ALPHABET[bytes[i] % CODE_ALPHABET.length];
  return `APL-${out}`;
}

export function normalizeCode(input: string): string {
  return input.trim().toUpperCase().replace(/\s+/g, '');
}

/** وقت الترتيب: بيقبل Timestamp من Firestore أو نص ISO أو نص عادي. */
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

/** الخطوات ١-٣: إنشاء الطلب وبيانات المتقدم وإصدار رمز المتابعة. */
export async function submitApplication(applicant: Applicant): Promise<{ id: string; code: string }> {
  const code = newTrackingCode();
  const now = new Date().toISOString();
  const history: ApplicationStep[] = [
    { step: 1, action: 'إنشاء طلب التحاق جديد', state: 'new', at: now },
    { step: 2, action: 'تسجيل بيانات المتقدم', state: 'new', at: now },
    { step: 3, action: 'إصدار رمز متابعة للطلب', state: 'new', at: now },
  ];
  await setDoc(doc(db, 'applications', code), {
    code,
    applicant,
    state: 'new',
    history,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  });
  return { id: code, code };
}

/** متابعة الطلب بالرمز — من غير حساب. */
export async function trackApplication(rawCode: string): Promise<Application | null> {
  const code = normalizeCode(rawCode);
  if (!code) return null;
  const snap = await getDoc(doc(db, 'applications', code));
  if (!snap.exists()) return null;
  return { id: snap.id, ...(snap.data() as Omit<Application, 'id'>) };
}

export async function listApplications(): Promise<Application[]> {
  const snap = await getDocs(collection(db, 'applications'));
  return snap.docs
    .map((d) => ({ id: d.id, ...(d.data() as Omit<Application, 'id'>) }))
    .sort((a, b) => tsMillis(b.createdAt) - tsMillis(a.createdAt));
}

export async function listApplicationsByState(state: ApplicationState): Promise<Application[]> {
  const snap = await getDocs(query(collection(db, 'applications'), where('state', '==', state)));
  return snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<Application, 'id'>) }));
}

export async function getApplication(code: string): Promise<Application | null> {
  return trackApplication(code);
}

/** عدد الطلبات في كل حالة — للعدّادات فوق القايمة. */
export function countByState(list: Application[]): Record<ApplicationState, number> {
  const out = {
    new: 0,
    reviewing: 0,
    needsInfo: 0,
    interview: 0,
    accepted: 0,
    rejected: 0,
    converted: 0,
  } as Record<ApplicationState, number>;
  for (const a of list) if (out[a.state] !== undefined) out[a.state] += 1;
  return out;
}

/** آخر خطوة اتسجلت في الطلب — بتتعرض في القايمة عشان تعرف وقف فين. */
export function lastStep(app: Application): ApplicationStep | null {
  const rows = app.history ?? [];
  return rows.length ? rows[rows.length - 1] : null;
}

/**
 * نقل الطلب لحالة جديدة مع تسجيل الخطوة في سجل الطلب.
 * القرارات (٧) والمقابلة (٥-٦) والتحويل (٩) كلهم بيمروا من هنا،
 * فالسجل بيحكي اللي حصل بالترتيب ومين عمله.
 */
export async function moveApplication(
  app: Application,
  next: ApplicationState,
  actor: { uid: string; name: string },
  entry: { step: number; action: string; note?: string; extra?: Partial<Application> },
): Promise<void> {
  const history: ApplicationStep[] = [
    ...(app.history ?? []),
    {
      step: entry.step,
      action: entry.action,
      state: next,
      at: new Date().toISOString(),
      byUid: actor.uid,
      byName: actor.name,
      note: entry.note ?? '',
    },
  ];
  await setDoc(
    doc(db, 'applications', app.id),
    { ...(entry.extra ?? {}), state: next, history, updatedAt: serverTimestamp() },
    { merge: true },
  );
}

/**
 * الخطوة ٨: إخطار المتقدم. الإخطار بيتكتب على الطلب نفسه، والمتقدم بيقراه
 * على صفحة المتابعة برمزه — مفيش SMS ولا إيميل تلقائي، عشان مفيش قناة مراسلة
 * متصلة بالنظام لسه.
 */
export async function notifyApplicant(
  app: Application,
  text: string,
  actor: { uid: string; name: string },
): Promise<void> {
  const notice: ApplicationNotice = {
    text,
    at: new Date().toISOString(),
    byUid: actor.uid,
    byName: actor.name,
  };
  await moveApplication(app, app.state, actor, {
    step: 8,
    action: 'إخطار المتقدم بحالة الطلب',
    note: text,
    extra: { notice },
  });
}

export interface ConvertInput {
  app: Application;
  batchId: string;
  group?: string;
  bookId?: string;
  bookTitle?: string;
  termId?: string;
  servantIds?: string[];
  settings: Settings;
}

/**
 * الخطوة ٩: تحويل الطلب المقبول لملف دارس دائم.
 *
 * الكود الشخصي بيتولّد من إعدادات الخدمة، والملف بياخد بيانات المتقدم كلها.
 * حساب الدخول بيتعمل بس لو المتقدم سجّل إيميل — الكود هو كلمة السر الأولى.
 * ولو الخادم حدد كتاب وترم، بتتفتح محاولة أولى عشان الدارس يظهر في الشاشات.
 */
export async function convertApplication(
  input: ConvertInput,
  actor: { uid: string; name: string },
): Promise<{ studentId: string; code: string; loginCreated: boolean; attemptCreated: boolean }> {
  const { app, settings } = input;
  const code = await reserveStudentCode(settings);
  const studentRef = doc(collection(db, 'students'));
  const email = (app.applicant.email ?? '').trim();
  const student: Omit<Student, 'id'> = {
    code,
    name: app.applicant.name.trim(),
    email,
    phone: app.applicant.phone?.trim() ?? '',
    guardianPhone: app.applicant.guardianPhone?.trim() ?? '',
    extraPhone: '',
    gender: app.applicant.gender,
    birthDate: app.applicant.birthDate ?? '',
    nationalId: app.applicant.nationalId ?? '',
    address: app.applicant.address ?? '',
    schoolOrJob: app.applicant.schoolOrJob ?? '',
    schoolYear: app.applicant.schoolYear ?? '',
    confessionFather: app.applicant.confessionFather ?? '',
    batchId: input.batchId,
    group: (input.group ?? '').trim(),
    servantIds: input.servantIds ?? [],
    khodamBook: input.bookTitle ?? '',
    joinedTermId: input.termId,
    studentState: 'دارس حالي',
    status: 'active',
    notes: app.applicant.notes ?? '',
    createdAt: serverTimestamp(),
    createdBy: actor.uid,
  };
  await setDoc(studentRef, student);
  await setDoc(doc(db, 'codes', code), {
    studentId: studentRef.id,
    reservedAt: new Date().toISOString(),
  });

  let loginCreated = false;
  if (email) {
    const uid = await createLoginAccount(email, code);
    await setDoc(doc(db, 'users', uid), {
      email,
      name: student.name,
      role: 'student',
      status: 'active',
      linkedId: studentRef.id,
      batchId: input.batchId,
      createdAt: serverTimestamp(),
    });
    loginCreated = true;
  }

  let attemptCreated = false;
  if (input.bookId && input.termId) {
    await startAttempt(
      {
        student: { id: studentRef.id, ...student },
        termId: input.termId,
        bookId: input.bookId,
        bookTitle: input.bookTitle,
        status: 'active',
      },
      actor,
    );
    attemptCreated = true;
  }

  await moveApplication(app, 'converted', actor, {
    step: 9,
    action: 'تحويل الطلب إلى ملف دارس دائم',
    note: `ملف الدارس ${code}`,
    extra: { studentId: studentRef.id, studentCode: code },
  });

  return { studentId: studentRef.id, code, loginCreated, attemptCreated };
}
