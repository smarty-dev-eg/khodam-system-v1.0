import { doc, serverTimestamp, updateDoc } from 'firebase/firestore';
import { db } from './firebase';
import type { Batch, Student } from './types';

/**
 * الأرشيف التاريخي (§15.1) والأرشفة (§15.4).
 *
 * القاعدة الحاكمة: السجلات الرسمية المعتمدة ما بتتحذفش. الأرشفة بتعلّم الدفعة
 * إنها مقفولة، وبتسيب كل حاجة تحتها (دارسين، حضور، نتايج، نوتة) زي ما هي.
 * مفيش دالة هنا بتحذف أي حاجة.
 */

/** الحالات اللي ملفها في الأرشيف: خريج أو خارج الخدمة. */
export const ARCHIVED_STATUSES = ['graduated', 'withdrawn', 'interrupted', 'postponed'] as const;

export const ARCHIVE_STATUS_LABEL: Record<string, string> = {
  graduated: 'خريج',
  withdrawn: 'منسحب',
  interrupted: 'منقطع',
  postponed: 'مؤجل',
  active: 'منتظم',
  listener: 'مستمع',
};

export function isArchivedStatus(status: string): boolean {
  return (ARCHIVED_STATUSES as readonly string[]).includes(status);
}

/** بحث بالاسم أو الكود — اللي §17.4 طالبه لكل التقارير. */
export function matchesQuery(row: { name?: string; code?: string }, query: string): boolean {
  const q = query.trim().toLowerCase();
  if (!q) return true;
  return `${row.name ?? ''} ${row.code ?? ''}`.toLowerCase().includes(q);
}

/** ملفات الدارسين المؤرشفة (خريج/منسحب/منقطع/مؤجل). */
export function archivedStudents(students: Student[], query = ''): Student[] {
  return students
    .filter((s) => isArchivedStatus(s.status) && matchesQuery(s, query))
    .sort((a, b) => a.name.localeCompare(b.name, 'ar'));
}

export interface BatchArchiveRow {
  id: string;
  name: string;
  archived: boolean;
  total: number;
  active: number;
  graduated: number;
  out: number;
}

/**
 * صف الدفعة في الأرشيف: العدد الكلي، والمنتظم، والخريج، والخارج من الخدمة.
 * الدفعة «مقفولة» لو معلّمة archived، أو لو كل دارسينها مش منتظمين.
 */
export function batchArchiveRows(
  batches: Batch[],
  students: Student[],
  query = '',
): BatchArchiveRow[] {
  return batches
    .map((b) => {
      const own = students.filter((s) => s.batchId === b.id);
      const active = own.filter((s) => s.status === 'active' || s.status === 'listener').length;
      const graduated = own.filter((s) => s.status === 'graduated').length;
      const out = own.filter((s) => s.status === 'withdrawn' || s.status === 'interrupted' || s.status === 'postponed').length;
      const archived = Boolean(b.archived) || (own.length > 0 && active === 0);
      return { id: b.id, name: b.name, archived, total: own.length, active, graduated, out };
    })
    .filter((r) => matchesQuery({ name: r.name }, query))
    .sort((a, b) => Number(b.archived) - Number(a.archived) || a.name.localeCompare(b.name, 'ar'));
}

/** أرشفة/إرجاع دفعة — بيعلّم الدفعة بس، ومفيش أي حذف أو تغيير لملفات الدارسين. */
export async function setBatchArchived(
  batchId: string,
  archived: boolean,
  actor: { uid: string; name: string },
): Promise<void> {
  await updateDoc(doc(db, 'batches', batchId), {
    archived,
    ...(archived
      ? { archivedAt: serverTimestamp(), archivedBy: actor.uid, archivedByName: actor.name }
      : { restoredAt: serverTimestamp(), restoredBy: actor.uid }),
  });
}

export interface ArchiveTotals {
  students: number;
  graduated: number;
  out: number;
  batches: number;
  closedBatches: number;
}

export function archiveTotals(students: Student[], rows: BatchArchiveRow[]): ArchiveTotals {
  return {
    students: students.filter((s) => isArchivedStatus(s.status)).length,
    graduated: students.filter((s) => s.status === 'graduated').length,
    out: students.filter((s) => s.status === 'withdrawn' || s.status === 'interrupted' || s.status === 'postponed').length,
    batches: rows.length,
    closedBatches: rows.filter((r) => r.archived).length,
  };
}
