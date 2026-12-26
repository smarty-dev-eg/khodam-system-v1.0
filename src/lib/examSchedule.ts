import { collection, doc, getDocs, query, serverTimestamp, setDoc, where } from 'firebase/firestore';
import { db } from './firebase';
import { BASE_BOOKS } from './setupData';
import { notifyUser } from './notifications';

/**
 * جدول الامتحانات: نسخة لكل ترم وكتاب، بدورة اعتماد.
 *
 * أمين الخدمة بيبني مسودة، والأب الكاهن بيعتمدها، وبعد الاعتماد النسخة مقفولة:
 * أي تعديل بيبقى نسخة جديدة برقم أكبر، والنسخ القديمة بتفضل موجودة.
 * الدارس بيشوف النسخة المعتمدة لترمه وكتابه بس.
 */

export interface ScheduleSitting {
  subjectKey: string;
  subjectLabel: string;
  time: string;
  note?: string;
}

export interface ScheduleDay {
  date: string; // YYYY-MM-DD
  sittings: ScheduleSitting[];
}

export interface ExamScheduleDoc {
  id: string;
  termId: string;
  bookId: string;
  version: number;
  status: 'draft' | 'approved';
  days: ScheduleDay[];
  createdBy: string;
  createdByName?: string;
  createdAt?: unknown;
  approvedBy?: string;
  approvedByName?: string;
  approvedAt?: unknown;
  updatedAt?: unknown;
}

export const scheduleId = (termId: string, bookId: string, version: number) =>
  `${termId}_${bookId}_v${version}`;

export interface BookOption {
  id: string;
  title: string;
}

export async function listBooks(): Promise<BookOption[]> {
  const snap = await getDocs(collection(db, 'books'));
  const rows = snap.docs.map((d) => {
    const data = d.data() as { title?: string; number?: number };
    return { id: d.id, title: data.title ?? `الكتاب ${data.number ?? ''}` };
  });
  if (rows.length) return rows.sort((a, b) => a.title.localeCompare(b.title, 'ar'));
  return BASE_BOOKS.map((b) => ({ id: b.id, title: b.data.title }));
}

/**
 * اختيارات الكتاب في محرر الدارس: الكتب اللي في Firestore، ولو الدارس له كتاب
 * مش موجود فيها بيفضل ظاهر في الأول — عشان الحفظ ما يمسحش كتابه بالغلط.
 */
export function bookOptionsFor(current: string, titles: string[]): string[] {
  const clean = titles.map((t) => t.trim()).filter(Boolean);
  const cur = current.trim();
  if (!cur || clean.includes(cur)) return clean;
  return [cur, ...clean];
}

export async function listSchedulesForTerm(termId: string): Promise<ExamScheduleDoc[]> {
  const snap = await getDocs(query(collection(db, 'examSchedules'), where('termId', '==', termId)));
  return snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<ExamScheduleDoc, 'id'>) }));
}

export async function listApprovedSchedules(): Promise<ExamScheduleDoc[]> {
  const snap = await getDocs(query(collection(db, 'examSchedules'), where('status', '==', 'approved')));
  return snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<ExamScheduleDoc, 'id'>) }));
}

/** كل المسودات المنتظرة اعتماد، في أي ترم أو كتاب. */
export async function listPendingDrafts(): Promise<ExamScheduleDoc[]> {
  const snap = await getDocs(query(collection(db, 'examSchedules'), where('status', '==', 'draft')));
  return snap.docs
    .map((d) => ({ id: d.id, ...(d.data() as Omit<ExamScheduleDoc, 'id'>) }))
    .sort((a, b) => `${a.termId}${a.bookId}${a.version}`.localeCompare(`${b.termId}${b.bookId}${b.version}`));
}

export function latestByStatus(
  rows: ExamScheduleDoc[],
  bookId: string,
  status: 'draft' | 'approved',
): ExamScheduleDoc | null {
  const list = rows.filter((r) => r.bookId === bookId && r.status === status);
  return list.length ? list.sort((a, b) => b.version - a.version)[0] : null;
}

export function nextVersion(rows: ExamScheduleDoc[], bookId: string): number {
  const list = rows.filter((r) => r.bookId === bookId);
  return list.length ? Math.max(...list.map((r) => r.version)) + 1 : 1;
}

export async function saveDraft(
  draft: { termId: string; bookId: string; version: number; days: ScheduleDay[]; createdBy: string; createdByName?: string },
): Promise<string> {
  const id = scheduleId(draft.termId, draft.bookId, draft.version);
  await setDoc(
    doc(db, 'examSchedules', id),
    {
      termId: draft.termId,
      bookId: draft.bookId,
      version: draft.version,
      status: 'draft',
      days: draft.days,
      createdBy: draft.createdBy,
      createdByName: draft.createdByName ?? '',
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    },
    { merge: true },
  );
  return id;
}

export async function approveSchedule(
  row: ExamScheduleDoc,
  actor: { uid: string; name: string },
): Promise<void> {
  await setDoc(
    doc(db, 'examSchedules', row.id),
    {
      status: 'approved',
      approvedBy: actor.uid,
      approvedByName: actor.name,
      approvedAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    },
    { merge: true },
  );

  await notifyUser(
    {
      toUserId: row.createdBy,
      title: 'اتعمد جدول الامتحانات',
      body: `النسخة ${row.version} من جدول الامتحانات اتعمدت وبقت مقفولة.`,
      kind: 'schedule',
      link: '/app/schedule',
    },
    actor,
  );
}

/** ترتيب أيام الجدول بالتاريخ والوقت. */
export function sortDays(days: ScheduleDay[]): ScheduleDay[] {
  return [...days]
    .filter((d) => d.date && d.sittings.length)
    .map((d) => ({
      ...d,
      sittings: [...d.sittings].sort((a, b) => a.time.localeCompare(b.time)),
    }))
    .sort((a, b) => a.date.localeCompare(b.date));
}
