import { collection, doc, getDocs, query, serverTimestamp, setDoc, where } from 'firebase/firestore';
import { db } from './firebase';
import { notifyRole, notifyUser } from './notifications';
import { completeAttemptsForTerm } from './attempts';
import type { StudentTermState, TermResult } from './eligibility';

/**
 * دورة اعتماد النتائج: مسودة → اعتماد.
 *
 * أمين الخدمة بيبعت نتائج الترم لدفعة معيّنة كمسودة (صورة من الأرقام المحسوبة
 * وقت الإرسال)، والأب الكاهن بيعتمدها. بعد الاعتماد النسخة مقفولة: أي تعديل
 * في الدرجات بعد كده ما بيمسّش النسخة المعتمدة، ولازم تتبعت نسخة جديدة برقم
 * أكبر — فالمعتمد بيفضل شاهد على اللي اتسلّم فعلاً.
 *
 * الجدول نفسه (النتيجة والأهلية) بيفضل بيحسب ومش بيكتب؛ الشاشة دي بتسجّل
 * صورة من الحساب، مش بتسمح بكتابة درجة.
 */

export interface ResultRow {
  studentId: string;
  studentName: string;
  studentCode: string;
  attendancePercent: number;
  courseworkTotal: number | null;
  examPercent: number | null;
  eligible: boolean;
  result: TermResult;
  reasons: string[];
}

export interface ResultCounts {
  total: number;
  pass: number;
  fail: number;
  pending: number;
  eligible: number;
}

export interface ResultCycleDoc {
  id: string;
  termId: string;
  termName?: string;
  batchId: string;
  batchName?: string;
  version: number;
  status: 'draft' | 'approved';
  rows: ResultRow[];
  counts: ResultCounts;
  note?: string;
  submittedBy: string;
  submittedByName?: string;
  submittedAt?: unknown;
  approvedBy?: string;
  approvedByName?: string;
  approvedAt?: unknown;
  updatedAt?: unknown;
}

export const resultCycleId = (termId: string, batchId: string, version: number) =>
  `${termId}_${batchId}_v${version}`;

export function snapshotRows(states: StudentTermState[]): ResultRow[] {
  return states.map((s) => ({
    studentId: s.student.id,
    studentName: s.student.name,
    studentCode: s.student.code,
    attendancePercent: s.attendancePercent,
    courseworkTotal: s.courseworkTotal,
    examPercent: s.examPercent,
    eligible: s.eligible,
    result: s.result,
    reasons: s.reasons,
  }));
}

export function countRows(rows: ResultRow[]): ResultCounts {
  return {
    total: rows.length,
    pass: rows.filter((r) => r.result === 'pass').length,
    fail: rows.filter((r) => r.result === 'fail').length,
    pending: rows.filter((r) => r.result === 'pending').length,
    eligible: rows.filter((r) => r.eligible).length,
  };
}

/** عدد الدارسين اللي نتيجتهم أو أرقامهم اتغيرت بين نسختين — بيتعرض قبل الإرسال. */
export function changedRows(prev: ResultRow[] | null, next: ResultRow[]): number {
  if (!prev) return next.length;
  const before = new Map(prev.map((r) => [r.studentId, r]));
  return next.filter((r) => {
    const old = before.get(r.studentId);
    if (!old) return true;
    return (
      old.result !== r.result ||
      old.eligible !== r.eligible ||
      old.attendancePercent !== r.attendancePercent ||
      old.courseworkTotal !== r.courseworkTotal ||
      old.examPercent !== r.examPercent
    );
  }).length;
}

export async function listResultCyclesForTerm(termId: string): Promise<ResultCycleDoc[]> {
  const snap = await getDocs(query(collection(db, 'termResults'), where('termId', '==', termId)));
  return snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<ResultCycleDoc, 'id'>) }));
}

/** كل المسودات المنتظرة اعتماد، في أي ترم أو دفعة. */
export async function listPendingResultDrafts(): Promise<ResultCycleDoc[]> {
  const snap = await getDocs(query(collection(db, 'termResults'), where('status', '==', 'draft')));
  return snap.docs
    .map((d) => ({ id: d.id, ...(d.data() as Omit<ResultCycleDoc, 'id'>) }))
    .sort((a, b) => `${a.termId}${a.batchId}${a.version}`.localeCompare(`${b.termId}${b.batchId}${b.version}`));
}

/** كل دورات النتائج المعتمدة — لسجل القرارات (§18.5). */
export async function listApprovedResultCycles(): Promise<ResultCycleDoc[]> {
  const snap = await getDocs(query(collection(db, 'termResults'), where('status', '==', 'approved')));
  return snap.docs
    .map((d) => ({ id: d.id, ...(d.data() as Omit<ResultCycleDoc, 'id'>) }))
    .sort((a, b) => `${a.termId}${a.batchId}${a.version}`.localeCompare(`${b.termId}${b.batchId}${b.version}`));
}

export function latestCycle(
  rows: ResultCycleDoc[],
  batchId: string,
  status: 'draft' | 'approved',
): ResultCycleDoc | null {
  const list = rows.filter((r) => r.batchId === batchId && r.status === status);
  return list.length ? list.sort((a, b) => b.version - a.version)[0] : null;
}

export function nextVersion(rows: ResultCycleDoc[], batchId: string): number {
  const list = rows.filter((r) => r.batchId === batchId);
  return list.length ? Math.max(...list.map((r) => r.version)) + 1 : 1;
}

export interface SubmitInput {
  termId: string;
  termName?: string;
  batchId: string;
  batchName?: string;
  version: number;
  rows: ResultRow[];
  note?: string;
  actor: { uid: string; name: string };
}

/** إرسال النتائج للاعتماد كمسودة — بيستبدل مسودة نفس الرقم لو موجودة. */
export async function submitResults(input: SubmitInput): Promise<string> {
  const { termId, batchId, version, rows, actor } = input;
  const id = resultCycleId(termId, batchId, version);
  const counts = countRows(rows);
  await setDoc(
    doc(db, 'termResults', id),
    {
      termId,
      termName: input.termName ?? '',
      batchId,
      batchName: input.batchName ?? '',
      version,
      status: 'draft',
      rows,
      counts,
      note: input.note ?? '',
      submittedBy: actor.uid,
      submittedByName: actor.name,
      submittedAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    },
    { merge: true },
  );

  await notifyRole(
    {
      toRole: 'priest',
      title: 'نتائج الترم مستنية اعتمادك',
      body: `مسودة نتائج ${input.termName ?? termId} — ${input.batchName ?? batchId} (النسخة ${version}) فيها ${counts.total} دارس، منهم ${counts.pass} ناجح و${counts.fail} راسب.`,
      kind: 'result',
      link: '/app/result',
    },
    actor,
  );

  return id;
}

/** اعتماد النتائج — بيقفل النسخة وبيبلّغ اللي أرسلها. */
export async function approveResults(
  row: ResultCycleDoc,
  actor: { uid: string; name: string },
): Promise<void> {
  await setDoc(
    doc(db, 'termResults', row.id),
    {
      status: 'approved',
      approvedBy: actor.uid,
      approvedByName: actor.name,
      approvedAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    },
    { merge: true },
  );

  // المحاولة بتخلص بس لما النتائج تتعمد — مش أول ما الدرجات تتكتب.
  await completeAttemptsForTerm(
    row.termId,
    row.rows.map((r) => r.studentId),
  ).catch(() => undefined);

  await notifyUser(
    {
      toUserId: row.submittedBy,
      title: 'اتعمدت نتائج الترم',
      body: `النسخة ${row.version} من نتائج ${row.termName || row.termId} — ${row.batchName || row.batchId} اتعمدت وبقت مقفولة.`,
      kind: 'result',
      link: '/app/result',
    },
    actor,
  );
}
