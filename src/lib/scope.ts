import { collection, doc, getDoc, getDocs, query, where, writeBatch } from 'firebase/firestore';
import { db } from './firebase';
import type { AppUser } from './types';

/**
 * نطاق القراءة على مستوى القواعد.
 *
 * صفوف الحضور وأعمال السنة والنوتة ودرجات الامتحان بتشيل `batchId` و`servantIds`
 * وقت الكتابة (نسخة من ملف الدارس). القواعد بتسمح للخادم يقرا صفوفه هو بس،
 * والمساعد دفعة، والدارس صفه، والقيادة الكل. عشان القواعد تقدر تثبت ده،
 * كل استعلام لازم يفلتر بنفس الحقل اللي القاعدة بتقارن بيه — وإلا القاعدة بترفض
 * الاستعلام كله (مش بترشّح النتائج).
 */

let viewer: AppUser | null = null;

export function setViewer(next: AppUser | null): void {
  viewer = next;
}

export interface RowScope {
  field: 'servantIds' | 'batchId' | 'studentId';
  op: 'array-contains' | '==';
  value: string;
}

export function currentScope(): RowScope | null {
  if (!viewer) return null;
  if (viewer.role === 'servant') {
    return { field: 'servantIds', op: 'array-contains', value: viewer.uid };
  }
  if (viewer.role === 'assistant' && viewer.batchId) {
    return { field: 'batchId', op: '==', value: viewer.batchId };
  }
  if (viewer.role === 'student' && viewer.linkedId) {
    return { field: 'studentId', op: '==', value: viewer.linkedId };
  }
  return null;
}

/** الحقول اللي بتتحفظ مع كل صف عشان القواعد تفلتر عليها. */
export async function scopeFields(
  studentId: string,
): Promise<{ batchId?: string; servantIds: string[] }> {
  const snap = await getDoc(doc(db, 'students', studentId));
  if (!snap.exists()) return { servantIds: [] };
  const data = snap.data() as { batchId?: string; servantIds?: string[] };
  return {
    ...(data.batchId ? { batchId: data.batchId } : {}),
    servantIds: Array.isArray(data.servantIds) ? data.servantIds : [],
  };
}

/**
 * لو إسناد الخادم لدارس اتغير، صفوفه القديمة لازم تتحدّث: القواعد بتقرا نسخة
 * الإسناد اللي على الصف نفسه. من غير كده خادم اتشال يفضل شايف تاريخ الدارس،
 * وخادم اتضاف ما يشوفش غير الجديد.
 */
export async function resyncStudentRows(studentId: string): Promise<number> {
  const fresh = await scopeFields(studentId);
  let changed = 0;
  for (const name of ['attendance', 'workScores', 'spiritualNotes', 'examResults']) {
    let snap;
    try {
      snap = await getDocs(query(collection(db, name), where('studentId', '==', studentId)));
    } catch {
      continue; // مش مسموح يقرا المجموعة دي — مش هنكسر الحفظ عشانها
    }
    let batch = writeBatch(db);
    let pending = 0;
    for (const d of snap.docs) {
      batch.set(d.ref, fresh, { merge: true });
      pending++;
      changed++;
      if (pending >= 400) {
        await batch.commit();
        batch = writeBatch(db);
        pending = 0;
      }
    }
    if (pending) await batch.commit();
  }
  return changed;
}
