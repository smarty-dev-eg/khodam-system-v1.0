import { addDoc, collection, doc, getDocs, query, serverTimestamp, setDoc, updateDoc, where } from 'firebase/firestore';
import { db } from './firebase';
import { scopeFields } from './scope';
import { examResultId, type ExamSubject } from './exams';
import { notifyRole, notifyUser } from './notifications';

/**
 * طلبات تعديل درجات الامتحانات.
 *
 * الأب الكاهن هو الوحيد اللي بيكتب درجة امتحان. أي حد تاني (خادم، أمين، أمين مساعد)
 * بيبعت طلب: الدارس + المادة + الدرجة الجديدة + سبب مختصر. مفيش حاجة بتتغير
 * غير لما الأب الكاهن يعتمد، والاعتماد بيكتب الدرجة ويسجل مين طلب ومين اعتمد وامتى.
 */

export type RequestStatus = 'pending' | 'approved' | 'rejected';

export interface MarkRequest {
  id: string;
  studentId: string;
  studentName: string;
  termId: string;
  subjectKey: string;
  subjectLabel: string;
  oldMark: number | null;
  newMark: number;
  reason: string;
  status: RequestStatus;
  requestedBy: string;
  requestedByName: string;
  requestedAt?: unknown;
  decidedBy?: string;
  decidedByName?: string;
  decidedAt?: unknown;
  decisionNote?: string;
}

export async function listMyRequests(uid: string): Promise<MarkRequest[]> {
  const snap = await getDocs(query(collection(db, 'examMarkRequests'), where('requestedBy', '==', uid)));
  return snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<MarkRequest, 'id'>) }));
}

export async function listPendingRequests(): Promise<MarkRequest[]> {
  const snap = await getDocs(query(collection(db, 'examMarkRequests'), where('status', '==', 'pending')));
  return snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<MarkRequest, 'id'>) }));
}

export interface AuditEntry {
  id: string;
  action: string;
  studentId?: string;
  subjectKey?: string;
  oldMark?: number | null;
  newMark?: number;
  currentMarkAtDecision?: number | null;
  requestedByName?: string;
  decidedByName?: string;
  note?: string;
  at?: unknown;
}

/** آخر القرارات المسجلة في سجل الأحداث. */
export async function listRecentAudit(limitCount = 20): Promise<AuditEntry[]> {
  const snap = await getDocs(collection(db, 'auditLog'));
  return snap.docs
    .map((d) => ({ id: d.id, ...(d.data() as Omit<AuditEntry, 'id'>) }))
    .sort((a, b) => String(b.at ?? '').localeCompare(String(a.at ?? '')))
    .slice(0, limitCount);
}

export async function submitMarkRequest(
  input: {
    studentId: string;
    studentName: string;
    termId: string;
    subject: ExamSubject;
    oldMark: number | null;
    newMark: number;
    reason: string;
  },
  actor: { uid: string; name: string },
): Promise<void> {
  await addDoc(collection(db, 'examMarkRequests'), {
    studentId: input.studentId,
    studentName: input.studentName,
    termId: input.termId,
    subjectKey: input.subject.key,
    subjectLabel: input.subject.label,
    oldMark: input.oldMark,
    newMark: input.newMark,
    reason: input.reason.trim(),
    status: 'pending',
    requestedBy: actor.uid,
    requestedByName: actor.name,
    requestedAt: serverTimestamp(),
  });

  // الأب الكاهن بيوصله تنبيه إن فيه طلب جديد مستني
  await notifyRole(
    {
      toRole: 'priest',
      title: 'طلب تعديل درجة جديد',
      body: `${actor.name} طلب تعديل درجة ${input.subject.label} للدارس ${input.studentName} إلى ${input.newMark}.`,
      kind: 'markRequest',
      link: '/app/requests',
    },
    actor,
  );
}

/**
 * كتابة درجة الامتحان من مركز الطلبات لما الطلب يتقبل.
 * نفس المسار اللي بيكتب بيه الأب الكاهن من شاشة الدرجات — نفس الشكل ونفس
 * السجل — عشان ما يبقاش فيه مسارين كتابة مختلفين.
 */
export async function writeExamMark(
  input: {
    studentId: string;
    termId: string;
    subjectKey: string;
    mark: number;
    maxScore: number;
    requestId?: string;
    requestedByName?: string;
  },
  actor: { uid: string; name: string },
): Promise<void> {
  await setDoc(
    doc(db, 'examResults', examResultId(input.studentId, input.termId, input.subjectKey)),
    {
      studentId: input.studentId,
      termId: input.termId,
      subjectKey: input.subjectKey,
      mark: input.mark,
      maxMark: input.maxScore,
      ...(await scopeFields(input.studentId)),
      recordedBy: actor.uid,
      recordedByName: actor.name,
      recordedAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
      ...(input.requestId ? { viaRequest: input.requestId } : {}),
      ...(input.requestedByName ? { requestedByName: input.requestedByName } : {}),
    },
    { merge: true },
  );
  await addDoc(collection(db, 'auditLog'), {
    action: 'examMark.write',
    target: `examResults/${examResultId(input.studentId, input.termId, input.subjectKey)}`,
    studentId: input.studentId,
    subjectKey: input.subjectKey,
    newMark: input.mark,
    // الحقل الاختياري ميتكتبش فاضي: Firestore بيرفض undefined
    ...(input.requestId ? { requestId: input.requestId } : {}),
    decidedBy: actor.uid,
    decidedByName: actor.name,
    at: serverTimestamp(),
  });
}

/**
 * قرار الأب الكاهن: الاعتماد بيكتب الدرجة الجديدة في examResults ويسجل
 * العملية في auditLog. الرفض بيسيب الدرجة زي ما هي وبيحفظ السبب.
 */
export async function decideMarkRequest(
  req: MarkRequest,
  decision: 'approved' | 'rejected',
  note: string,
  actor: { uid: string; name: string },
  subject: ExamSubject | null,
  /** الدرجة اللي كانت على السجل وقت القرار — لو اتغيرت عن وقت الطلب بتتسجل في الأثر */
  currentMark: number | null = null,
): Promise<void> {
  if (decision === 'approved' && subject) {
    await setDoc(
      doc(db, 'examResults', examResultId(req.studentId, req.termId, req.subjectKey)),
      {
        studentId: req.studentId,
        termId: req.termId,
        subjectKey: req.subjectKey,
        mark: req.newMark,
        maxMark: subject.maxScore,
        ...(await scopeFields(req.studentId)),
        recordedBy: actor.uid,
        recordedByName: actor.name,
        recordedAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
        viaRequest: req.id,
        requestedBy: req.requestedBy,
        requestedByName: req.requestedByName,
      },
      { merge: true },
    );
  }

  await updateDoc(doc(db, 'examMarkRequests', req.id), {
    status: decision,
    decidedBy: actor.uid,
    decidedByName: actor.name,
    decidedAt: serverTimestamp(),
    decisionNote: note.trim(),
  });

  // صاحب الطلب بيوصله قرار الأب الكاهن
  await notifyUser(
    {
      toUserId: req.requestedBy,
      title: decision === 'approved' ? 'اتعمد طلب تعديل الدرجة' : 'اترفض طلب تعديل الدرجة',
      body:
        decision === 'approved'
          ? `درجة ${req.subjectLabel} للدارس ${req.studentName} بقت ${req.newMark}.`
          : `طلب تعديل درجة ${req.subjectLabel} للدارس ${req.studentName} اترفض${note.trim() ? `: ${note.trim()}` : ''}.`,
      kind: 'markDecision',
      link: '/app/requests',
    },
    actor,
  );

  await addDoc(collection(db, 'auditLog'), {
    action: decision === 'approved' ? 'examMark.approve' : 'examMark.reject',
    target: `examResults/${examResultId(req.studentId, req.termId, req.subjectKey)}`,
    studentId: req.studentId,
    subjectKey: req.subjectKey,
    oldMark: req.oldMark,
    currentMarkAtDecision: currentMark,
    markChangedSinceRequest: currentMark !== req.oldMark,
    newMark: req.newMark,
    requestId: req.id,
    requestedBy: req.requestedBy,
    requestedByName: req.requestedByName,
    decidedBy: actor.uid,
    decidedByName: actor.name,
    note: note.trim(),
    at: serverTimestamp(),
  });
}
