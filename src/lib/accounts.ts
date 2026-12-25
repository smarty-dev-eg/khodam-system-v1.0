import { createUserWithEmailAndPassword, getAuth, sendPasswordResetEmail, signOut } from 'firebase/auth';
import { deleteApp, initializeApp } from 'firebase/app';
import {
  collection,
  doc,
  getDocs,
  orderBy,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
} from 'firebase/firestore';
import { auth, db, firebaseConfig } from './firebase';
import type { Role } from './types';

/**
 * إدارة الحسابات: قراءة مستندات users، إنشاء حساب دخول، تغيير دور،
 * إيقاف/تنشيط، وإرسال رابط إعادة تعيين كلمة السر.
 *
 * الإنشاء بيحصل على نسخة Firebase تانية (app منفصل) عشان
 * createUserWithEmailAndPassword ميعملش خروج للأدمن من جلسته.
 */

export interface AccountRow {
  uid: string;
  name: string;
  email: string;
  role: Role;
  status: 'active' | 'suspended';
  linkedId?: string;
  batchId?: string;
}

export const ROLE_ORDER: Role[] = ['student', 'servant', 'amin', 'assistant', 'priest', 'developer'];

export async function listAccounts(): Promise<AccountRow[]> {
  const snap = await getDocs(query(collection(db, 'users'), orderBy('name')));
  return snap.docs.map((d) => {
    const data = d.data() as Partial<AccountRow>;
    return {
      uid: d.id,
      name: data.name ?? '',
      email: data.email ?? '',
      role: (data.role ?? 'student') as Role,
      status: data.status === 'suspended' ? 'suspended' : 'active',
      linkedId: data.linkedId,
      batchId: data.batchId,
    };
  });
}

export interface NewAccountInput {
  name: string;
  email: string;
  password: string;
  role: Role;
  linkedId?: string;
  batchId?: string;
}

/** إنشاء حساب دخول + مستند users، من غير ما الأدمن يخرج من جلسته. */
export async function createAccount(input: NewAccountInput, actorUid: string): Promise<string> {
  const secondary = initializeApp(firebaseConfig, `accounts-${Date.now()}`);
  try {
    const secondaryAuth = getAuth(secondary);
    const cred = await createUserWithEmailAndPassword(
      secondaryAuth,
      input.email.trim(),
      input.password,
    );
    await signOut(secondaryAuth);
    await setDoc(doc(db, 'users', cred.user.uid), {
      email: input.email.trim(),
      name: input.name.trim(),
      role: input.role,
      status: 'active',
      ...(input.linkedId ? { linkedId: input.linkedId } : {}),
      ...(input.batchId ? { batchId: input.batchId } : {}),
      createdAt: serverTimestamp(),
      createdBy: actorUid,
    });
    return cred.user.uid;
  } finally {
    await deleteApp(secondary);
  }
}

export async function setAccountRole(uid: string, role: Role, actorUid: string): Promise<void> {
  await updateDoc(doc(db, 'users', uid), { role, updatedAt: serverTimestamp(), updatedBy: actorUid });
}

export async function setAccountStatus(
  uid: string,
  status: 'active' | 'suspended',
  actorUid: string,
): Promise<void> {
  await updateDoc(doc(db, 'users', uid), { status, updatedAt: serverTimestamp(), updatedBy: actorUid });
}

export async function linkStudent(uid: string, linkedId: string, actorUid: string): Promise<void> {
  await updateDoc(doc(db, 'users', uid), { linkedId, updatedAt: serverTimestamp(), updatedBy: actorUid });
}

/** رابط إعادة تعيين كلمة السر على بريد الحساب. مش محتاج جلسة. */
export async function sendPasswordReset(email: string): Promise<void> {
  await sendPasswordResetEmail(auth, email.trim());
}
