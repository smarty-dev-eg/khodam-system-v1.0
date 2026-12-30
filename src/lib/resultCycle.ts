import { collection, doc, getDoc, getDocs, query, serverTimestamp, setDoc, where } from 'firebase/firestore';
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

/**
 * آلة حالة النتيجة (RF-RES-04 / §6.3):
 * مسودة ← محسوبة ← مراجَعة ← معتمدة ← منشورة، والتعديل بعد الاعتماد بيرجّعها
 * «معاد حسابها» وتحتاج مراجعة واعتماد تاني. كل انتقال بيتسجل في `history`
 * باسم صاحبه ووقته — مفيش تعديل صامت على رقم معتمد (INV-03).
 */
export type ResultStatus = 'draft' | 'computed' | 'reviewed' | 'approved' | 'published' | 'recomputed';

export const RESULT_STATUS_LABEL: Record<ResultStatus, string> = {
  draft: 'مسودة',
  computed: 'محسوبة',
  reviewed: 'مراجَعة',
  approved: 'معتمدة',
  published: 'منشورة',
  recomputed: 'معاد حسابها',
};

export interface ResultHistoryEntry {
  from: ResultStatus;
  to: ResultStatus;
  by: string;
  byName?: string;
  at?: unknown;
  reason?: string;
}

/** رمز رفض مطلوب في الوثيقة (§6.3). */
export class ResultStateError extends Error {
  constructor(public code: string, message: string) {
    super(message);
    this.name = 'ResultStateError';
  }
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
  status: ResultStatus;
  rows: ResultRow[];
  counts: ResultCounts;
  note?: string;
  history?: ResultHistoryEntry[];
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
/**
 * كل النسخ اللي لسه في الطريق للاعتماد (مسودة/محسوبة/مراجَعة/معاد حسابها).
 * مركز الاعتماد بيعرضها كلها عشان الأب يشوف النسخة وصلت لفين،
 * بس زرار الاعتماد بيفتح على «مراجَعة» أو «معاد حسابها» بس (RF-RES-04).
 */
export async function listResultCyclesInReview(): Promise<ResultCycleDoc[]> {
  const snap = await getDocs(
    query(
      collection(db, 'termResults'),
      where('status', 'in', ['draft', 'computed', 'reviewed', 'recomputed']),
    ),
  );
  return snap.docs
    .map((d) => ({ id: d.id, ...(d.data() as Omit<ResultCycleDoc, 'id'>) }))
    .sort((a, b) => `${a.termId}${a.batchId}${a.version}`.localeCompare(`${b.termId}${b.batchId}${b.version}`));
}

/** النسخ الجاهزة لقرار الأب الكاهن بس. */
export function readyForApproval(rows: ResultCycleDoc[]): ResultCycleDoc[] {
  return rows.filter((r) => r.status === 'reviewed' || r.status === 'recomputed');
}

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

/**
 * انتقالات آلة الحالة — كل انتقال بيفحص الحالة اللي قبله ويضيف سطر في `history`.
 * الرفض برمز واضح: `NOT_REVIEWED` لما الاعتماد يجي قبل المراجعة،
 * و`STALE_STATE` للاعتماد المكرر، و`RESULT_STATE_INVALID` لأي انتقال مش مرسوم.
 */
function assertTransition(row: ResultCycleDoc, allowed: ResultStatus[], next: ResultStatus): void {
  if (row.status === next) {
    throw new ResultStateError('STALE_STATE', 'النسخة دي في الحالة دي خلاص — اقرا تاني قبل ما تكرر.');
  }
  if (!allowed.includes(row.status)) {
    const code = next === 'approved' ? 'NOT_REVIEWED' : 'RESULT_STATE_INVALID';
    throw new ResultStateError(
      code,
      `مش مسموح الانتقال من «${RESULT_STATUS_LABEL[row.status]}» لـ«${RESULT_STATUS_LABEL[next]}».`,
    );
  }
}

async function moveTo(
  row: ResultCycleDoc,
  next: ResultStatus,
  allowed: ResultStatus[],
  actor: { uid: string; name: string },
  extra: Record<string, unknown> = {},
  reason?: string,
): Promise<void> {
  assertTransition(row, allowed, next);
  // اقرا النسخة الطازجة الأول: لو حد سبقك في نفس الانتقال، ارفض برمز واضح
  // بدل ما قاعدة البيانات ترفض بصلاحية غامضة (RF-RES-04).
  const fresh = await getDoc(doc(db, 'termResults', row.id));
  if (fresh.exists() && (fresh.data() as { status?: ResultStatus }).status !== row.status) {
    throw new ResultStateError(
      'STALE_STATE',
      'حد تاني حرّك النسخة دي قبل كده. حدّث الصفحة وشوف حالتها الحالية.',
    );
  }
  const entry: ResultHistoryEntry = {
    from: row.status,
    to: next,
    by: actor.uid,
    byName: actor.name,
    at: new Date().toISOString(),
    ...(reason ? { reason } : {}),
  };
  await setDoc(
    doc(db, 'termResults', row.id),
    {
      status: next,
      history: [...(row.history ?? []), entry],
      updatedAt: serverTimestamp(),
      ...extra,
    },
    { merge: true },
  );
}

/** مسودة ← محسوبة: المحرك حسب الأرقام وسجلها. */
export async function computeResults(
  row: ResultCycleDoc,
  actor: { uid: string; name: string },
): Promise<void> {
  await moveTo(row, 'computed', ['draft', 'recomputed'], actor, {
    computedBy: actor.uid,
    computedByName: actor.name,
    computedAt: serverTimestamp(),
  });
}

/** محسوبة ← مراجَعة: الكنترول راجع الدرجات (مش اعتماد). */
export async function reviewResults(
  row: ResultCycleDoc,
  actor: { uid: string; name: string },
): Promise<void> {
  await moveTo(row, 'reviewed', ['computed', 'recomputed'], actor, {
    reviewedBy: actor.uid,
    reviewedByName: actor.name,
    reviewedAt: serverTimestamp(),
  });
}

/** معتمدة ← منشورة: بقت متاحة للدارس والطبع. */
export async function publishResults(
  row: ResultCycleDoc,
  actor: { uid: string; name: string },
): Promise<void> {
  await moveTo(row, 'published', ['approved'], actor, {
    publishedBy: actor.uid,
    publishedByName: actor.name,
    publishedAt: serverTimestamp(),
  });
}

/** معتمدة ← معاد حسابها: تصحيح بعد الاعتماد، ويحتاج مراجعة واعتماد تاني. */
export async function recomputeResults(
  row: ResultCycleDoc,
  actor: { uid: string; name: string },
  reason: string,
): Promise<void> {
  if (!reason.trim() || reason.trim().length < 6) {
    throw new ResultStateError('REASON_REQUIRED', 'اكتب سبب إعادة الحساب (٦ حروف على الأقل).');
  }
  await moveTo(row, 'recomputed', ['approved', 'published'], actor, {}, reason.trim());
}

/** اعتماد النتائج — لازم تكون مراجَعة، وبيفتح المحاولات المعلقة. */
export async function approveResults(
  row: ResultCycleDoc,
  actor: { uid: string; name: string },
): Promise<void> {
  await moveTo(row, 'approved', ['reviewed', 'recomputed'], actor, {
    approvedBy: actor.uid,
    approvedByName: actor.name,
    approvedAt: serverTimestamp(),
  });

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
