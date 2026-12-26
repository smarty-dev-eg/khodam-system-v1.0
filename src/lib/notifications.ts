import { addDoc, collection, doc, getDocs, query, serverTimestamp, updateDoc, where } from 'firebase/firestore';
import { db } from './firebase';
import type { Role } from './types';

/**
 * تنبيهات داخل التطبيق بس — مفيش Push ولا FCM.
 * التنبيه بيتكتب لحظة الحدث (قرار طلب، اعتماد جدول، مسودة جديدة)،
 * وبيتقري من الجرس في الشريط العلوي.
 *
 * التنبيه إما لمستخدم بعينه (toUserId) أو لدور كامل (toRole) زي «الأب الكاهن».
 */

export interface AppNotification {
  id: string;
  title: string;
  body: string;
  kind:
    | 'markRequest'
    | 'markDecision'
    | 'schedule'
    | 'term'
    | 'absence'
    | 'result'
    | 'noteReview'
    | 'duty'
    | 'assignmentReview';
  link?: string;
  toUserId?: string;
  toRole?: Role;
  fromUserId: string;
  fromName?: string;
  read: boolean;
  createdAt?: unknown;
}

export async function listMyNotifications(uid: string, role: Role): Promise<AppNotification[]> {
  const [mine, byRole] = await Promise.all([
    getDocs(query(collection(db, 'notifications'), where('toUserId', '==', uid))),
    getDocs(query(collection(db, 'notifications'), where('toRole', '==', role))),
  ]);
  const rows = [...mine.docs, ...byRole.docs].map((d) => ({
    id: d.id,
    ...(d.data() as Omit<AppNotification, 'id'>),
  }));
  const seen = new Set<string>();
  return rows
    .filter((r) => (seen.has(r.id) ? false : (seen.add(r.id), true)))
    .sort((a, b) => String(b.createdAt ?? '').localeCompare(String(a.createdAt ?? '')));
}

export async function notifyUser(
  input: {
    toUserId: string;
    title: string;
    body: string;
    kind: AppNotification['kind'];
    link?: string;
  },
  actor: { uid: string; name: string },
): Promise<void> {
  await addDoc(collection(db, 'notifications'), {
    ...input,
    fromUserId: actor.uid,
    fromName: actor.name,
    read: false,
    createdAt: serverTimestamp(),
  });
}

export async function notifyRole(
  input: {
    toRole: Role;
    title: string;
    body: string;
    kind: AppNotification['kind'];
    link?: string;
  },
  actor: { uid: string; name: string },
): Promise<void> {
  await addDoc(collection(db, 'notifications'), {
    ...input,
    fromUserId: actor.uid,
    fromName: actor.name,
    read: false,
    createdAt: serverTimestamp(),
  });
}

export async function markNotificationRead(id: string): Promise<void> {
  await updateDoc(doc(db, 'notifications', id), { read: true });
}

export async function markAllRead(list: AppNotification[]): Promise<void> {
  await Promise.all(list.filter((n) => !n.read).map((n) => markNotificationRead(n.id)));
}
