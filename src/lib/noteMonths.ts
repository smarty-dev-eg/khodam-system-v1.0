import { collection, doc, getDoc, getDocs, query, serverTimestamp, setDoc, where } from 'firebase/firestore';
import { db } from './firebase';
import { monthOf } from './reports';
import type { SpiritualNote } from './types';

/**
 * اعتماد الشهر للنوتة (RF-SPN-08).
 *
 * اعتماد الشهر بيقفل أرقامه على سياسة الترم: بعد الاعتماد، أي تعديل في نوتة
 * الشهر محتاج إعادة اعتماد مسجّلة باسم صاحبه وسببه. الاعتماد بيتحفظ في
 * `noteMonths/{studentId}_{month}` ومعاه صورة من الأرقام وقت الاعتماد —
 * فلو حد عدّل بعد كده، الفرق بيبان مش بيضيع.
 *
 * اليوم غير المسجّل مش إنجاز (RF-SPN-04): النسبة بتتحسب من الأيام المسجّلة
 * على أيام الشهر، والناقص بيظهر ناقص.
 */

export type NoteMonthStatus = 'open' | 'approved' | 'reopened';

export const NOTE_MONTH_STATUS_LABEL: Record<NoteMonthStatus, string> = {
  open: 'مفتوح',
  approved: 'معتمد',
  reopened: 'اتفتح لإعادة اعتماد',
};

export interface NoteMonthSnapshot {
  recordedDays: number;
  reviewedDays: number;
  /** الأيام المسجّلة على أيام الشهر */
  monthDays: number;
  percent: number;
  /** مجموع كل بند: كام يوم اتسجّل فيه */
  itemCounts: Record<string, number>;
}

export interface NoteMonthHistoryEntry {
  action: 'approved' | 'reopened';
  by: string;
  byName?: string;
  reason?: string;
  at?: string;
}

export interface NoteMonthDoc {
  id: string;
  studentId: string;
  month: string;
  status: NoteMonthStatus;
  snapshot?: NoteMonthSnapshot;
  approvedBy?: string;
  approvedByName?: string;
  approvedAt?: unknown;
  reopenedBy?: string;
  reopenReason?: string;
  history: NoteMonthHistoryEntry[];
  updatedAt?: unknown;
}

export class NoteMonthError extends Error {
  constructor(public code: string, message: string) {
    super(message);
    this.name = 'NoteMonthError';
  }
}

const monthKey = (studentId: string, month: string) => `${studentId}_${month}`;

export function daysInMonth(month: string): number {
  const [y, m] = month.split('-').map(Number);
  if (!y || !m) return 0;
  return new Date(y, m, 0).getDate();
}

/** صورة أرقام الشهر من النوتات نفسها — المصدر الوحيد للحساب. */
export function snapshotMonth(notes: SpiritualNote[], month: string): NoteMonthSnapshot {
  const own = notes.filter((n) => n.date && monthOf(n.date) === month && n.status !== 'draft');
  const itemCounts: Record<string, number> = {};
  for (const n of own) {
    for (const [key, done] of Object.entries(n.items ?? {})) {
      if (done) itemCounts[key] = (itemCounts[key] ?? 0) + 1;
    }
  }
  const monthDays = daysInMonth(month);
  const recordedDays = own.length;
  const reviewedDays = own.filter((n) => n.status === 'reviewed').length;
  return {
    recordedDays,
    reviewedDays,
    monthDays,
    percent: monthDays > 0 ? Math.round((recordedDays / monthDays) * 1000) / 10 : 0,
    itemCounts,
  };
}

export async function getNoteMonth(studentId: string, month: string): Promise<NoteMonthDoc | null> {
  const snap = await getDoc(doc(db, 'noteMonths', monthKey(studentId, month)));
  if (!snap.exists()) return null;
  return { id: snap.id, ...(snap.data() as Omit<NoteMonthDoc, 'id'>) };
}

export async function listNoteMonthsForStudent(studentId: string): Promise<NoteMonthDoc[]> {
  const snap = await getDocs(query(collection(db, 'noteMonths'), where('studentId', '==', studentId)));
  return snap.docs
    .map((d) => ({ id: d.id, ...(d.data() as Omit<NoteMonthDoc, 'id'>) }))
    .sort((a, b) => a.month.localeCompare(b.month));
}

export async function listApprovedNoteMonths(month: string): Promise<NoteMonthDoc[]> {
  const snap = await getDocs(
    query(collection(db, 'noteMonths'), where('month', '==', month), where('status', '==', 'approved')),
  );
  return snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<NoteMonthDoc, 'id'>) }));
}

/**
 * اعتماد الشهر. الاعتماد التاني مسموح بس بعد إعادة فتح مسجّلة بسبب —
 * وإلا بيترفض، لأن الاعتماد الصامت بيخلّي الأرقام تتغير من غير أثر.
 */
export async function approveNoteMonth(input: {
  studentId: string;
  month: string;
  notes: SpiritualNote[];
  actor: { uid: string; name?: string };
}): Promise<NoteMonthDoc> {
  const { studentId, month, notes, actor } = input;
  const current = await getNoteMonth(studentId, month);
  if (current?.status === 'approved') {
    throw new NoteMonthError(
      'ALREADY_APPROVED',
      'الشهر ده معتمد خلاص. لو محتاج تعدّل فيه، افتحه لإعادة اعتماد بسبب مكتوب الأول.',
    );
  }
  const snapshot = snapshotMonth(notes, month);
  if (snapshot.recordedDays === 0) {
    throw new NoteMonthError('NO_NOTES', 'مفيش نوتة مسجّلة في الشهر ده — مفيش حاجة تتعتمد.');
  }
  const entry: NoteMonthHistoryEntry = {
    action: 'approved',
    by: actor.uid,
    ...(actor.name ? { byName: actor.name } : {}),
    at: new Date().toISOString(),
  };
  await setDoc(
    doc(db, 'noteMonths', monthKey(studentId, month)),
    {
      studentId,
      month,
      status: 'approved',
      snapshot,
      approvedBy: actor.uid,
      ...(actor.name ? { approvedByName: actor.name } : {}),
      approvedAt: serverTimestamp(),
      history: [...(current?.history ?? []), entry],
      updatedAt: serverTimestamp(),
    },
    { merge: true },
  );
  return {
    id: monthKey(studentId, month),
    studentId,
    month,
    status: 'approved',
    snapshot,
    history: [...(current?.history ?? []), entry],
  };
}

/** إعادة فتح شهر معتمد بسبب مكتوب — الخطوة اللي لازم تسبق أي تعديل بعده. */
export async function reopenNoteMonth(input: {
  studentId: string;
  month: string;
  reason: string;
  actor: { uid: string; name?: string };
}): Promise<void> {
  const { studentId, month, reason, actor } = input;
  if (!reason.trim()) {
    throw new NoteMonthError('REASON_REQUIRED', 'إعادة فتح شهر معتمد لازم تكون بسبب مكتوب.');
  }
  const current = await getNoteMonth(studentId, month);
  if (!current || current.status !== 'approved') {
    throw new NoteMonthError('NOT_APPROVED', 'الشهر ده مش معتمد أصلًا — مفيش حاجة تتفتح.');
  }
  const entry: NoteMonthHistoryEntry = {
    action: 'reopened',
    by: actor.uid,
    ...(actor.name ? { byName: actor.name } : {}),
    reason: reason.trim(),
    at: new Date().toISOString(),
  };
  await setDoc(
    doc(db, 'noteMonths', monthKey(studentId, month)),
    {
      status: 'reopened',
      reopenedBy: actor.uid,
      reopenReason: reason.trim(),
      history: [...(current.history ?? []), entry],
      updatedAt: serverTimestamp(),
    },
    { merge: true },
  );
}

/** هل الكتابة في نوتة اليوم ده مسموحة؟ الشهر المعتمد مقفول لحد ما يتفتح. */
export async function assertNoteDayEditable(studentId: string, date: string): Promise<void> {
  const month = monthOf(date);
  const current = await getNoteMonth(studentId, month);
  if (current?.status === 'approved') {
    throw new NoteMonthError(
      'MONTH_LOCKED',
      `نوتة شهر ${month} معتمدة ومقفولة. التعديل محتاج إعادة فتح الشهر بسبب مكتوب، وبعدها اعتماد تاني.`,
    );
  }
}
