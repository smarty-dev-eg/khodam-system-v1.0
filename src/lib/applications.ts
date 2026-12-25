import { collection, doc, getDoc, getDocs, query, serverTimestamp, setDoc, where } from 'firebase/firestore';
import { db } from './firebase';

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
  /** الخطوة ٩: ملف الدارس اللي اتحول له */
  studentId?: string;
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

/** الخطوات ١-٣: إنشاء الطلب وبيانات المتقدم وإصدار رمز المتابعة. */
export async function submitApplication(applicant: Applicant): Promise<{ id: string; code: string }> {
  const code = newTrackingCode();
  const history: ApplicationStep[] = [
    { step: 1, action: 'إنشاء طلب التحاق جديد', state: 'new', at: new Date().toISOString() },
    { step: 2, action: 'تسجيل بيانات المتقدم', state: 'new', at: new Date().toISOString() },
    { step: 3, action: 'إصدار رمز متابعة للطلب', state: 'new', at: new Date().toISOString() },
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
    .sort((a, b) => String(b.createdAt ?? '').localeCompare(String(a.createdAt ?? '')));
}

export async function listApplicationsByState(state: ApplicationState): Promise<Application[]> {
  const snap = await getDocs(query(collection(db, 'applications'), where('state', '==', state)));
  return snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<Application, 'id'>) }));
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
