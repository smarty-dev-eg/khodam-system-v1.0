import {
  addDoc,
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  orderBy,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
  writeBatch,
  type Query,
} from 'firebase/firestore';
import { connectAuthEmulator, createUserWithEmailAndPassword, getAuth, signOut } from 'firebase/auth';
import { deleteApp, initializeApp } from 'firebase/app';
import { auth, db, firebaseConfig, usingEmulators } from './firebase';
import { currentScope, resyncStudentRows, scopeFields } from './scope';
import { assertNoteDayEditable } from './noteMonths';
import { notifyUser } from './notifications';
import type { Batch, Role, Servant, Session, SpiritualNote, Student, Term } from './types';
import { reserveStudentCode } from './codes';
import type { Settings } from './settings';

/** إنشاء حساب دخول من غير ما نخرج من حساب الأدمن (تطبيق Firebase تاني مؤقت). */
export async function createLoginAccount(
  email: string,
  password: string,
): Promise<string> {
  const secondary = initializeApp(firebaseConfig, `creator-${Date.now()}`);
  try {
    const secondaryAuth = getAuth(secondary);
    // على المحاكي، التطبيق التاني لازم يتوصل بالمحاكي برضه — وإلا الحساب بيتعمل على الإنتاج
    if (usingEmulators) {
      const host = import.meta.env.VITE_EMULATOR_HOST || '127.0.0.1';
      const port = Number(import.meta.env.VITE_AUTH_EMULATOR_PORT || 9099);
      connectAuthEmulator(secondaryAuth, `http://${host}:${port}`, { disableWarnings: true });
    }
    const cred = await createUserWithEmailAndPassword(secondaryAuth, email.trim(), password);
    await signOut(secondaryAuth);
    return cred.user.uid;
  } finally {
    await deleteApp(secondary);
  }
}

export async function listStudents(): Promise<Student[]> {
  const snap = await getDocs(query(collection(db, 'students'), orderBy('name')));
  return snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<Student, 'id'>) }));
}

export async function getStudent(id: string): Promise<Student | null> {
  const snap = await getDoc(doc(db, 'students', id));
  return snap.exists() ? ({ id: snap.id, ...(snap.data() as Omit<Student, 'id'>) }) : null;
}

/** الخدام المسجلين، لعرضهم في إسناد الدارسين. */
export async function listServants(): Promise<{ uid: string; name: string; email: string }[]> {
  const snap = await getDocs(query(collection(db, 'users'), where('role', '==', 'servant')));
  return snap.docs.map((d) => {
    const data = d.data() as { name?: string; email?: string };
    return { uid: d.id, name: data.name ?? '', email: data.email ?? '' };
  });
}

/** كل سجلات الحضور — بتتحسب منها نسبة الحضور في قوايم الدارسين. */
/** استعلام على مجموعة مع فلتر النطاق (الخادم/المساعد/الدارس) — القواعد بتطلب الفلتر ده. */
function scopedQuery(base: Query): Query {
  const scope = currentScope();
  if (!scope) return base;
  return query(base, where(scope.field, scope.op, scope.value));
}

export async function listAllAttendance(): Promise<AttendanceRow[]> {
  const snap = await getDocs(scopedQuery(collection(db, 'attendance')));
  return snap.docs.map((d) => ({ ...(d.data() as Record<string, unknown>), id: d.id } as AttendanceRow));
}

export async function listBatches(): Promise<Batch[]> {
  const snap = await getDocs(query(collection(db, 'batches'), orderBy('name')));
  return snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<Batch, 'id'>) }));
}

export async function listTerms(): Promise<Term[]> {
  const snap = await getDocs(query(collection(db, 'terms'), orderBy('startDate', 'desc')));
  return snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<Term, 'id'>) }));
}

export interface NewStudentInput {
  name: string;
  email: string;
  phone?: string;
  serialNumber?: string;
  deaconry?: string;
  batchId: string;
  password: string; // كلمة سر مبدئية لحساب الدخول — هي نفسها كود الدارس
  servantIds?: string[];
  /** الكود المعروض في الاستمارة؛ لو اتحجز قبله بيتولّد كود تاني */
  code?: string;
  /** باقي حقول الاستمارة */
  extra?: Partial<Student>;
}

/** إضافة دارس: كود فريد + مستند دارس + حساب دخول + مستند users بدوره. */
export async function createStudent(
  input: NewStudentInput,
  settings: Settings,
  actor: { uid: string; name: string },
): Promise<Student> {
  const code = await reserveStudentCode(settings, input.code);
  const uid = await createLoginAccount(input.email, input.password);
  const studentRef = doc(collection(db, 'students'));
  const student: Omit<Student, 'id'> = {
    ...(input.extra ?? {}),
    code,
    name: input.name.trim(),
    email: input.email.trim(),
    phone: input.phone?.trim() || '',
    serialNumber: input.serialNumber?.trim() || '',
    deaconry: input.deaconry?.trim() || '',
    batchId: input.batchId,
    servantIds: input.servantIds ?? [],
    status: 'active',
    createdAt: serverTimestamp(),
    createdBy: actor.uid,
  };
  await setDoc(studentRef, student);
  await setDoc(doc(db, 'codes', code), { studentId: studentRef.id, reservedAt: new Date().toISOString() });
  await setDoc(doc(db, 'users', uid), {
    email: input.email.trim(),
    name: input.name.trim(),
    role: 'student' as Role,
    status: 'active',
    linkedId: studentRef.id,
    batchId: input.batchId,
    createdAt: serverTimestamp(),
  });
  return { id: studentRef.id, ...student };
}

export async function updateStudent(
  id: string,
  patch: Partial<Omit<Student, 'id' | 'code' | 'createdAt' | 'createdBy'>>,
  actorUid: string,
): Promise<void> {
  await updateDoc(doc(db, 'students', id), {
    ...patch,
    updatedAt: serverTimestamp(),
    updatedBy: actorUid,
  });
  // الإسناد أو الدفعة اتغيروا؟ صفوف الدارس بتشيل نسخة منهم للقواعد — تتحدّث معاهم
  if (patch.servantIds !== undefined || patch.batchId !== undefined) {
    await resyncStudentRows(id).catch(() => undefined);
  }
}

export async function listSessions(offeringId?: string): Promise<Session[]> {
  const base = collection(db, 'sessions');
  const q = offeringId
    ? query(base, where('offeringId', '==', offeringId), orderBy('date', 'desc'))
    : query(base, orderBy('date', 'desc'));
  const snap = await getDocs(q);
  return snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<Session, 'id'>) }));
}

/** بيفتح سبت جديد لو مش موجود، ويرجّع مستنده. */
export async function ensureSession(date: string, offeringId: string, lectures: number): Promise<Session> {
  const existing = await getDocs(
    query(collection(db, 'sessions'), where('offeringId', '==', offeringId), where('date', '==', date)),
  );
  if (!existing.empty) {
    const d = existing.docs[0];
    return { id: d.id, ...(d.data() as Omit<Session, 'id'>) };
  }
  const lecturesList = Array.from({ length: lectures }, (_, i) => ({ no: i + 1 }));
  const ref = await addDoc(collection(db, 'sessions'), {
    offeringId,
    date,
    status: 'scheduled',
    lectures: lecturesList,
    createdAt: serverTimestamp(),
  });
  return { id: ref.id, offeringId, date, status: 'scheduled', lectures: lecturesList };
}

export interface AttendanceRow extends Record<string, unknown> {
  id: string;
  studentId: string;
  sessionId?: string;
  date?: string;
  arrivedAt?: string;
  minutesLate?: number;
  questionsScore?: number;
  fullAbsence?: boolean;
}

/**
 * حضور دارس واحد (§18.2). لازم استعلام مفلتر بـstudentId عشان القاعدة
 * اللي بتسمح للدارس يقرا صفوفه هو بس تقبل الاستعلام.
 */
export async function listAttendanceForStudent(studentId: string): Promise<AttendanceRow[]> {
  const snap = await getDocs(
    query(collection(db, 'attendance'), where('studentId', '==', studentId)),
  );
  return snap.docs
    .map((d) => ({ ...(d.data() as Record<string, unknown>), id: d.id } as AttendanceRow))
    .sort((a, b) => String(b.date ?? '').localeCompare(String(a.date ?? '')));
}

export async function listAttendanceForSession(sessionId: string): Promise<AttendanceRow[]> {
  const snap = await getDocs(
    scopedQuery(query(collection(db, 'attendance'), where('sessionId', '==', sessionId))),
  );
  return snap.docs.map((d) => ({ ...(d.data() as Record<string, unknown>), id: d.id } as AttendanceRow));
}

export interface AttendanceDraft {
  studentId: string;
  sessionId: string;
  date: string;
  arrivedAt: string;
  minutesLate: number;
  lectures: { status: string; absenceUnits: number }[];
  questionsScore: number;
  fullAbsence: boolean;
}

export async function saveAttendance(rows: AttendanceDraft[], actorUid: string): Promise<void> {
  const batch = writeBatch(db);
  const scopes = new Map<string, { batchId?: string; servantIds: string[] }>();
  for (const row of rows) {
    if (!scopes.has(row.studentId)) scopes.set(row.studentId, await scopeFields(row.studentId));
    const ref = doc(db, 'attendance', `${row.sessionId}_${row.studentId}`);
    batch.set(
      ref,
      {
        ...row,
        ...scopes.get(row.studentId),
        recordedBy: actorUid,
        recordedAt: serverTimestamp(),
      },
      { merge: true },
    );
  }
  await batch.commit();
}

export async function markSessionHeld(sessionId: string): Promise<void> {
  await updateDoc(doc(db, 'sessions', sessionId), { status: 'held', heldAt: serverTimestamp() });
}

/** النوتة: مستند واحد لكل دارس في اليوم (id = studentId_date). */
export async function getNote(studentId: string, date: string): Promise<SpiritualNote | null> {
  const snap = await getDoc(doc(db, 'spiritualNotes', `${studentId}_${date}`));
  return snap.exists() ? ({ id: snap.id, ...(snap.data() as Omit<SpiritualNote, 'id'>) }) : null;
}

export async function saveNote(note: SpiritualNote, studentName: string): Promise<void> {
  // الشهر المعتمد مقفول (RF-SPN-08): التعديل محتاج إعادة فتح بسبب واعتماد تاني
  await assertNoteDayEditable(note.studentId, note.date);
  const scope = await scopeFields(note.studentId);
  await setDoc(
    doc(db, 'spiritualNotes', `${note.studentId}_${note.date}`),
    { ...note, ...scope, studentName, updatedAt: serverTimestamp() },
    { merge: true },
  );
  // النوتة اللي بتتقدم بتنبّه خادم الدارس إن فيه مراجعة مستنية (§16.2)
  if (note.status === 'submitted' && scope.servantIds.length) {
    // fromUserId لازم يساوي المستخدم اللي داخل، وإلا قاعدة الإشعارات بترفض الكتابة
    const actor = { uid: auth.currentUser?.uid ?? note.studentId, name: studentName };
    await Promise.all(
      scope.servantIds.map((uid) =>
        notifyUser(
          {
            toUserId: uid,
            title: 'نوتة تحتاج مراجعة',
            body: `${studentName} قدّم نوتة ${note.date}`,
            kind: 'noteReview',
            link: '/app/review',
          },
          actor,
        ).catch(() => undefined),
      ),
    );
  }
}

export async function listNotesForStudent(studentId: string): Promise<SpiritualNote[]> {
  const snap = await getDocs(
    scopedQuery(query(collection(db, 'spiritualNotes'), where('studentId', '==', studentId))),
  );
  return snap.docs
    .map((d) => ({ id: d.id, ...(d.data() as Omit<SpiritualNote, 'id'>) }))
    .sort((a, b) => b.date.localeCompare(a.date));
}

export async function listSubmittedNotes(): Promise<SpiritualNote[]> {
  const snap = await getDocs(
    scopedQuery(query(collection(db, 'spiritualNotes'), where('status', '==', 'submitted'))),
  );
  return snap.docs
    .map((d) => ({ id: d.id, ...(d.data() as Omit<SpiritualNote, 'id'>) }))
    .sort((a, b) => b.date.localeCompare(a.date));
}

/** كل النوتة — لتقارير النوتة (§17.4). القواعد بترشّح على نطاق القارئ. */
export async function listAllNotes(): Promise<SpiritualNote[]> {
  const snap = await getDocs(scopedQuery(collection(db, 'spiritualNotes')));
  return snap.docs
    .map((d) => ({ id: d.id, ...(d.data() as Omit<SpiritualNote, 'id'>) }))
    .sort((a, b) => b.date.localeCompare(a.date));
}

export async function reviewNote(
  id: string,
  decision: 'reviewed' | 'draft',
  actor: { uid: string; name: string },
  reviewNote: string,
): Promise<void> {
  await updateDoc(doc(db, 'spiritualNotes', id), {
    status: decision,
    reviewedBy: actor.uid,
    reviewerName: actor.name,
    reviewedAt: serverTimestamp(),
    reviewNote,
  });
}

export async function deleteCodeReservation(code: string): Promise<void> {
  await deleteDoc(doc(db, 'codes', code)).catch(() => undefined);
}


// ---------------- سجلات الخدام (استمارة الخادم) ----------------
/**
 * سجل الخادم مستند مستقل في مجموعة servants: بيانات الاستمارة والأدوار
 * ومصفوفة الصلاحيات. الحساب (users) بيفضل مستقل عشان الدخول.
 */
export async function listServantRecords(): Promise<Servant[]> {
  const snap = await getDocs(collection(db, 'servants'));
  return snap.docs
    .map((d) => ({ id: d.id, ...(d.data() as Omit<Servant, 'id'>) }))
    .sort((a, b) => (a.name ?? '').localeCompare(b.name ?? '', 'ar'));
}

export async function getServantRecord(id: string): Promise<Servant | null> {
  const snap = await getDoc(doc(db, 'servants', id));
  return snap.exists() ? ({ id: snap.id, ...(snap.data() as Omit<Servant, 'id'>) }) : null;
}

export async function saveServantRecord(
  record: Omit<Servant, 'id' | 'createdAt' | 'createdBy'> & { id?: string },
  actorUid: string,
): Promise<string> {
  const ref = record.id ? doc(db, 'servants', record.id) : doc(collection(db, 'servants'));
  const { id, ...data } = record;
  await setDoc(
    ref,
    { ...data, updatedAt: serverTimestamp(), updatedBy: actorUid, ...(id ? {} : { createdAt: serverTimestamp(), createdBy: actorUid }) },
    { merge: true },
  );
  return ref.id;
}
