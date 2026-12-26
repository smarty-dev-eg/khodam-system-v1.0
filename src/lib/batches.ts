import { collection, doc, getDocs, query, setDoc, updateDoc, where } from 'firebase/firestore';
import { db } from './firebase';
import type { Batch, BatchGroup, BatchStatus, Student } from './types';

/**
 * الدفعات والمجموعات (§18.4).
 *
 * - الدفعة والكتب والترمات إعداد، مش قرار أكاديمي: أمين الخدمة بيعملها،
 *   والأب الكاهن بيراجع ويعدّل، ومسؤول النظام بيقرا بس.
 * - المجموعة بتتسجل في مجموعة `batchGroups` باسمها وسعتها، والدارس بيشيل
 *   اسم المجموعة في حقل `group` زي ما كان. عشان كده كل السجلات القديمة
 *   (حضور، نوتة، درجات) مربوطة بالدارس مش بالمجموعة، فنقل الدارس بين
 *   مجموعتين مش بيضيّع أي تاريخ — وبنحتفظ بسجل النقل في `groupHistory`.
 * - مفيش حذف لدفعة أو مجموعة فيها دارسين.
 */

export const BATCH_STATUS_LABEL: Record<BatchStatus, string> = {
  preparing: 'تحت التجهيز',
  active: 'شغالة',
  archived: 'مقفولة',
};

export const BATCH_STATUS_ORDER: BatchStatus[] = ['preparing', 'active', 'archived'];

export async function listBatchGroups(batchId?: string): Promise<BatchGroup[]> {
  const base = collection(db, 'batchGroups');
  const snap = batchId
    ? await getDocs(query(base, where('batchId', '==', batchId)))
    : await getDocs(base);
  return snap.docs
    .map((d) => ({ id: d.id, ...(d.data() as Omit<BatchGroup, 'id'>) }))
    .sort((a, b) => (a.order ?? 0) - (b.order ?? 0) || a.name.localeCompare(b.name, 'ar'));
}

export interface CreateBatchInput {
  name: string;
  year: string;
  status: BatchStatus;
  intakeTermId?: string;
  startBookId?: string;
}

/** دفعة جديدة. الاسم مطلوب، ومفيش دفعتين بنفس الاسم. */
export async function createBatch(
  input: CreateBatchInput,
  existing: Batch[],
  actor: { uid: string; name: string },
): Promise<string> {
  const name = input.name.trim();
  if (name.length < 3) throw new Error('اسم الدفعة لازم ٣ حروف على الأقل.');
  if (existing.some((b) => b.name.trim() === name)) throw new Error('فيه دفعة بنفس الاسم.');
  const ref = doc(collection(db, 'batches'));
  await setDoc(ref, {
    name,
    year: input.year.trim(),
    status: input.status,
    ...(input.intakeTermId ? { intakeTermId: input.intakeTermId } : {}),
    ...(input.startBookId ? { startBookId: input.startBookId } : {}),
    servantIds: [],
    createdBy: actor.uid,
    createdByName: actor.name,
    createdAt: new Date().toISOString(),
  });
  return ref.id;
}

export async function updateBatch(
  id: string,
  patch: { name?: string; year?: string; status?: BatchStatus },
): Promise<void> {
  const data: Record<string, unknown> = {};
  if (patch.name !== undefined) {
    const name = patch.name.trim();
    if (name.length < 3) throw new Error('اسم الدفعة لازم ٣ حروف على الأقل.');
    data.name = name;
  }
  if (patch.year !== undefined) data.year = patch.year.trim();
  if (patch.status !== undefined) data.status = patch.status;
  if (!Object.keys(data).length) return;
  await updateDoc(doc(db, 'batches', id), data);
}

export interface CreateGroupInput {
  batchId: string;
  name: string;
  capacity?: number;
  order?: number;
}

/** مجموعة جديدة جوه دفعة. الاسم مطلوب ومش مكرر جوه نفس الدفعة. */
export async function createBatchGroup(
  input: CreateGroupInput,
  existing: BatchGroup[],
  actor: { uid: string; name: string },
): Promise<string> {
  const name = input.name.trim();
  if (name.length < 1) throw new Error('اسم المجموعة مطلوب.');
  if (existing.some((g) => g.batchId === input.batchId && g.name.trim() === name)) {
    throw new Error('فيه مجموعة بنفس الاسم في الدفعة دي.');
  }
  if (input.capacity !== undefined && input.capacity <= 0) {
    throw new Error('السعة لازم تكون أكبر من صفر.');
  }
  const ref = doc(collection(db, 'batchGroups'));
  await setDoc(ref, {
    batchId: input.batchId,
    name,
    ...(input.capacity !== undefined ? { capacity: input.capacity } : {}),
    order: input.order ?? existing.filter((g) => g.batchId === input.batchId).length + 1,
    createdAt: new Date().toISOString(),
    createdBy: actor.uid,
    createdByName: actor.name,
  });
  return ref.id;
}

export async function updateBatchGroup(
  id: string,
  patch: { name?: string; capacity?: number | null },
): Promise<void> {
  const data: Record<string, unknown> = {};
  if (patch.name !== undefined) {
    const name = patch.name.trim();
    if (!name) throw new Error('اسم المجموعة مطلوب.');
    data.name = name;
  }
  if (patch.capacity !== undefined) {
    if (patch.capacity === null) data.capacity = null;
    else {
      if (patch.capacity <= 0) throw new Error('السعة لازم تكون أكبر من صفر.');
      data.capacity = patch.capacity;
    }
  }
  if (!Object.keys(data).length) return;
  await updateDoc(doc(db, 'batchGroups', id), data);
}

/**
 * توزيع الدارس على مجموعة (أو شيله منها بتمرير نص فاضي).
 * بيغيّر اسم المجموعة على الدارس ويسجل النقل، ومش بيلمس أي سجل تاني.
 */
export async function assignStudentGroup(
  student: Student,
  groupName: string,
  actor: { uid: string; name: string },
): Promise<void> {
  const next = groupName.trim();
  const current = (student.group ?? '').trim();
  if (next === current) return;
  const history = Array.isArray(student.groupHistory) ? student.groupHistory : [];
  await updateDoc(doc(db, 'students', student.id), {
    group: next,
    groupHistory: [...history, { group: next, at: new Date().toISOString(), by: actor.name }],
    updatedAt: new Date().toISOString(),
    updatedBy: actor.uid,
  });
}
