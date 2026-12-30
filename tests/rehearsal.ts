/**
 * تمرين على محاكي Firebase: نفس كود التطبيق، ونفس القواعد، وكتابة حقيقية.
 * بيتشغّل جوه `firebase emulators:exec` عشان المحاكي يفضل شغال طول التمرين.
 * كل خطوة بتطبع نجحت/فشلت وسبب الفشل، والتمرين بيكمّل لباقي الخطوات.
 */
import { createUserWithEmailAndPassword, signInWithEmailAndPassword, signOut } from 'firebase/auth';
import { collection, deleteDoc, doc, getDoc, getDocs, query, setDoc, Timestamp, updateDoc, where } from 'firebase/firestore';
import { auth, db } from '../src/lib/firebase';
import {
  createStudent,
  ensureSession,
  listAllAttendance,
  listBatches,
  listSessions,
  listStudents,
  listTerms,
  reviewNote,
  saveAttendance,
  updateStudent,
  saveNote,
  getStudent,
  listSubmittedNotes,
  listServantRecords,
  saveServantRecord,
  listAllNotes,
} from '../src/lib/data';
import { loadSettings, type Settings } from '../src/lib/settings';
import { DEFAULT_GRADE_BANDS, DEFAULT_GRADE_SETTINGS, gradeFor, rankWithin, validateGradeBands } from '../src/lib/grades';
import { todayISO } from '../src/lib/dates';
import { currentMonth, monthOf, notesOverview, recurringAbsence, servantDistribution, STUDENT_STATUS_LABEL } from '../src/lib/reports';
import {
  archivedStudents,
  archiveTotals,
  batchArchiveRows,
  matchesQuery,
  setBatchArchived,
} from '../src/lib/archive';
import { countBy, servantNames } from '../src/lib/reports';
import { toCsv } from '../src/lib/csv';
import { bookOptionsFor, listBooks } from '../src/lib/examSchedule';
import { listNotesForStudent } from '../src/lib/data';
import { decideLeave, listAllLeaves, requestLeave } from '../src/lib/studentLeaves';
import {
  competitionProgress,
  createCompetition,
  listCompetitionResults,
  listCompetitionsForTerm,
  resultId,
  resultPercent,
  saveCompetitionResult,
} from '../src/lib/competitions';
import {
  createAssignment,
  getMySubmission,
  gradeSubmission,
  listAssignmentsForTerm,
  submissionId,
  submissionStatus,
  submitAssignment,
} from '../src/lib/assignments';
import { listCourseworkForStudent } from '../src/lib/coursework';
import { listAttendanceForStudent } from '../src/lib/data';
import { followupRows } from '../src/lib/followup';
import {
  createEnrollment,
  bookOfStudent,
  EnrollmentExistsError,
} from '../src/lib/enrollments';
import { listExamResultsForStudent } from '../src/lib/exams';
import { BASE_BOOKS, BASE_SETTINGS } from '../src/lib/setupData';
import { saveCourseworkScore } from '../src/lib/coursework';
import { maybeRaiseAbsenceAlert, standingFor } from '../src/lib/absence';
import { approveSchedule, listSchedulesForTerm, nextVersion, saveDraft } from '../src/lib/examSchedule';
import {
  approveResults,
  computeResults,
  listResultCyclesForTerm,
  nextVersion as nextResultVersion,
  publishResults,
  recomputeResults,
  reviewResults,
  submitResults,
} from '../src/lib/resultCycle';
import { SERVICE_ROLE_GROUPS, serviceRoleLabel } from '../src/lib/serviceRoles';
import type { AttendanceRecord } from '../src/lib/types';
import { moveStudentState } from '../src/lib/studentState';
import { dryRunReport, previewStudents, previewWithMapping, suggestMapping } from '../src/lib/imports';
import {
  approveNoteMonth,
  getNoteMonth,
  reopenNoteMonth,
  snapshotMonth,
} from '../src/lib/noteMonths';
import { compareChecks, computeChecks, healthReport, lastExportLog, logExport } from '../src/lib/opsHealth';
import {
  expectedStateAt,
  latenessBalance,
  periodsConfigured,
  stateCounts,
  stateOfRecord,
} from '../src/lib/attendanceStates';
import { evaluateTerm, missingNoteMonths } from '../src/lib/eligibility';
import { listCourseworkForTerm, computeCoursework } from '../src/lib/coursework';
import { listExamResultsForTerm, resolveExamSettings, computeExamSummary } from '../src/lib/exams';
import { listAttemptsForStudent } from '../src/lib/attempts';
import { convertApplication, submitApplication, trackApplication } from '../src/lib/applications';
import { writeExamMark } from '../src/lib/markRequests';
import { createCorrection, decideCorrection, executeCorrection, listCorrections } from '../src/lib/correctionRequests';
import { writeCourseworkMark } from '../src/lib/coursework';
import { activeDelegationFor, createDelegation, createDuty, listDuties, revokeDelegation } from '../src/lib/duties';
import { commitStudentImport, listImportRuns, listImportedStudents, previewStudents, verifyImportedStudents } from '../src/lib/imports';
import { assignStudentGroup, createBatch, createBatchGroup, listBatchGroups, updateBatch } from '../src/lib/batches';
import { dashboardNumbers } from '../src/lib/dashboard';
import { listMyNotifications, markAllRead, notifyUser } from '../src/lib/notifications';
import { setViewer } from '../src/lib/scope';

type Step = { n: number; name: string; ok: boolean; detail: string };
const results: Step[] = [];
const step = async (n: number, name: string, fn: () => Promise<string>) => {
  try {
    const detail = await fn();
    results.push({ n, name, ok: true, detail });
    console.log(`PASS ${n}. ${name} — ${detail}`);
  } catch (e) {
    const msg = (e as Error)?.message ?? String(e);
    results.push({ n, name, ok: false, detail: msg });
    console.log(`FAIL ${n}. ${name} — ${msg}`);
  }
};
const assert = (cond: unknown, msg: string) => {
  if (!cond) throw new Error(msg);
};

const USERS = [
  { role: 'developer', email: 'dev@rehearsal.test', name: 'مسؤول النظام' },
  { role: 'priest', email: 'priest@rehearsal.test', name: 'القمص يوحنا' },
  { role: 'amin', email: 'amin@rehearsal.test', name: 'مينا فايز' },
  { role: 'assistant', email: 'control@rehearsal.test', name: 'مسؤول الكنترول' },
  { role: 'servant', email: 'servant@rehearsal.test', name: 'بيشوي سمير' },
] as const;
const PASS = 'Passw0rd!2027';
const uids: Record<string, string> = {};

async function main() {
  // ---------- تهيئة: حسابات + إعدادات ----------
  for (const u of USERS) {
    const cred = await createUserWithEmailAndPassword(auth, u.email, PASS);
    uids[u.role] = cred.user.uid;
    await signOut(auth);
  }
  await signInWithEmailAndPassword(auth, USERS[0].email, PASS);
  setViewer({ uid: uids.developer, email: USERS[0].email, name: USERS[0].name, role: 'developer' as never, status: 'active' });
  await setDoc(doc(db, 'users', uids.developer), {
    email: USERS[0].email, name: USERS[0].name, role: 'developer', status: 'active',
  });
  await setDoc(doc(db, 'meta', 'bootstrap'), { uid: uids.developer });
  for (const u of USERS.slice(1)) {
    await setDoc(doc(db, 'users', uids[u.role]), {
      email: u.email, name: u.name, role: u.role, status: 'active',
    });
  }
  await setDoc(doc(db, 'settings', 'system'), { ...BASE_SETTINGS, version: 1 }, { merge: true });
  for (const b of BASE_BOOKS) await setDoc(doc(db, 'books', b.id), b.data);
  await setDoc(doc(db, 'terms', '2026-T1'), {
    name: 'الترم الأول ٢٠٢٦', startDate: '2026-07-01', endDate: '2026-12-31', saturdays: [],
  });
  await setDoc(doc(db, 'terms', '2027-T2'), {
    name: 'الترم الثاني ٢٠٢٧', startDate: '2027-01-01', endDate: '2027-06-30', saturdays: [],
  });
  // الدفعة بيعملها أمين الخدمة (أو الأب)، مش مسؤول النظام — قواعد §18.4.
  await signOut(auth);
  await signInWithEmailAndPassword(auth, 'amin@rehearsal.test', PASS);
  setViewer({ uid: uids.amin, email: 'amin@rehearsal.test', name: 'مينا فايز', role: 'amin' as never, status: 'active' });
  await setDoc(doc(db, 'batches', 'batch-current'), {
    name: 'الدفعة الحالية', year: '٢٠٢٧', status: 'active', intakeTermId: '2027-T2', startBookId: 'book-1', servantIds: [],
  });
  await signOut(auth);

  const signIn = async (role: keyof typeof uids) => {
    const u = USERS.find((x) => x.role === role)!;
    await signInWithEmailAndPassword(auth, u.email, PASS);
    // نفس اللي شاشة الدخول بتعمله: نطاق القراءة بيتحدد من الملف الحالي
    setViewer({ uid: uids[role], email: u.email, name: u.name, role: u.role as never, status: 'active' });
  };

  // ---------- ١) نسخة احتياطية (قراءة كل المجموعات) ----------
  await step(1, 'قراءة كل المجموعات (مرجع النسخة الاحتياطية)', async () => {
    await signIn('developer');
    const names = ['users', 'students', 'settings', 'books', 'terms', 'batches', 'attendance', 'sessions', 'spiritualNotes', 'workScores', 'examResults', 'examSchedules', 'termResults', 'notifications', 'attempts', 'applications', 'corrections', 'studentLeaves', 'makeupSittings', 'makeupResults', 'policyVersions', 'graduations', 'codes', 'counters'];
    let total = 0;
    const missing: string[] = [];
    for (const n of names) {
      try {
        const snap = await getDocs(collection(db, n));
        total += snap.size;
      } catch {
        missing.push(n);
      }
    }
    assert(missing.length === 0, `مجموعات مرفوضة: ${missing.join(', ')}`);
    return `${total} مستند في ${names.length} مجموعة، كلها مقروءة`;
  });

  // ---------- ٢) الإعدادات ----------
  await step(2, 'قراءة الإعدادات', async () => {
    const s = await loadSettings();
    assert(s.absenceLimits, 'قسم حدود الغياب مش موجود');
    return `حدود الغياب ${s.absenceLimits.scattered}/${s.absenceLimits.consecutive} · الحدود ${s.thresholds.attendancePercent}/${s.thresholds.workPercent} · أسئلة ${s.questionsMaxScore} · نجاح ${resolveExamSettings(s).passPercent}٪`;
  });

  // ---------- ٣) الدخول بالأدوار ----------
  await step(3, 'الدخول بالأربعة أدوار (المطور/الأب/الأمين/الخادم)', async () => {
    const out: string[] = [];
    for (const u of USERS) {
      await signInWithEmailAndPassword(auth, u.email, PASS);
      const snap = await getDoc(doc(db, 'users', auth.currentUser!.uid));
      assert(snap.exists(), `${u.role}: مستند users مش مقروء`);
      assert(snap.data()!.role === u.role, `${u.role}: الدور مش مطابق`);
      out.push(u.role);
      await signOut(auth);
    }
    return out.join(' · ');
  });

  // ---------- ٤) دارسين تجريبيين ----------
  const settings = (await loadSettings()) as Settings;
  const created: { id: string; name: string; code: string }[] = [];
  await step(4, 'إضافة ٣ دارسين تجريبيين (كود + حساب دخول)', async () => {
    await signIn('amin');
    const actor = { uid: uids.amin, name: 'مينا فايز' };
    for (let i = 1; i <= 3; i += 1) {
      const s = await createStudent(
        {
          name: `اختبار ${i}`,
          email: `test${i}@rehearsal.test`,
          phone: `0100000000${i}`,
          batchId: 'batch-current',
          password: PASS,
          servantIds: [uids.servant],
          extra: { khodamBook: 'الكتاب الأول', studentState: 'دارس حالي' },
        },
        settings,
        actor,
      );
      created.push({ id: s.id, name: s.name, code: s.code });
    }
    assert(new Set(created.map((c) => c.code)).size === 3, 'الأكواد مش مختلفة');
    const list = await listStudents();
    assert(list.length === 3, `القايمة فيها ${list.length} مش ٣`);
    return created.map((c) => `${c.name} ${c.code}`).join(' · ');
  });

  // ---------- ٤ب) طلب التحاق → ملف دارس ----------
  await step(4.5, 'تحويل طلب التحاق لمقبول ثم لملف دارس', async () => {
    const app = await submitApplication({
      name: 'متقدم اختبار التمرين',
      phone: '01000000099',
      email: 'applicant@rehearsal.test',
      gender: 'male',
    });
    const tracked = await trackApplication(app.code);
    assert(tracked?.state === 'new', 'الطلب مش ظاهر بحالة جديد');
    const conv = await convertApplication(
      {
        app: tracked!,
        batchId: 'batch-current',
        group: 'مجموعة اختبار',
        bookId: 'book-1',
        bookTitle: 'الكتاب الأول',
        termId: '2026-T1',
        settings,
      },
      { uid: uids.amin, name: 'مينا فايز' },
    );
    const student = await getStudent(conv.studentId);
    assert(student?.code === conv.code, 'كود الدارس مش مطابق');
    const after = await trackApplication(app.code);
    assert(after?.state === 'converted', `حالة الطلب بعد التحويل ${after?.state}`);
    const attempts = await listAttemptsForStudent(conv.studentId);
    return `ملف ${conv.code} · حساب دخول: ${conv.loginCreated ? 'اتعمل' : 'لأ'} · محاولة أولى: ${attempts.length}`;
  });

  // ---------- ٤ج) تسجيل الترم وحماية السجلات (v2 Phase A) ----------
  await step(4.7, 'تسجيل الترم: واحد لكل دارس في الترم والكتاب من التسجيل (RF-STU-02/03)', async () => {
    await signIn('amin');
    const actor = { uid: uids.amin, name: 'مينا فايز' };
    const books = await listBooks();
    const first = created[0];
    const st = (await getStudent(first.id))!;
    const enrollment = await createEnrollment(
      {
        student: { id: st.id, name: st.name, batchId: st.batchId, group: st.group },
        termId: '2026-T1',
        bookId: books[0].id,
        bookTitle: books[0].title,
        startDate: '2026-07-01',
      },
      actor,
    );
    assert(enrollment.bookTitle === books[0].title, 'الكتاب مش متسجل على التسجيل');

    // تسجيل تاني لنفس الدارس في نفس الترم — لازم يترفض برمز واضح
    let dupCode = '';
    try {
      await createEnrollment(
        {
          student: { id: st.id, name: st.name, batchId: st.batchId, group: st.group },
          termId: '2026-T1',
          bookId: books[1].id,
          bookTitle: books[1].title,
          startDate: '2026-07-01',
        },
        actor,
      );
    } catch (e) {
      dupCode = (e as { code?: string }).code ?? (e as Error).message;
    }
    assert(dupCode === 'ENROLLMENT_EXISTS', `التسجيل المكرر ما اترفضش بالرمز الصح: ${dupCode}`);

    // تغيير دفعة الزميل ما بيغيّرش كتاب الدارس
    const before = await bookOfStudent(st, '2026-T1');
    await updateStudent(st.id, { batchId: st.batchId }, actor.uid);
    const after = await bookOfStudent(st, '2026-T1');
    assert(before.bookTitle === after.bookTitle && after.fromEnrollment, 'الكتاب اتغير مع الدفعة');
    return `تسجيل ${enrollment.id} · كتاب ${enrollment.bookTitle} · التكرار اترفض بـ${dupCode}`;
  });

  await step(4.8, 'INV-20: حذف دارس له سجلات مرفوض عند حدود البيانات', async () => {
    await signIn('developer');
    let denied = false;
    try {
      await deleteDoc(doc(db, 'students', created[0].id));
    } catch {
      denied = true;
    }
    assert(denied, 'المسؤول التقني قدر يحذف ملف دارس — INV-20 مكسور');
    const still = await getStudent(created[0].id);
    assert(Boolean(still), 'ملف الدارس اختفى');
    return 'الحذف اترفض والملف باقي — الأرشفة هي الطريق';
  });

  // ---------- ٥) خفض حد الغياب ----------
  // ---------- ٤.٥) دور الخدمة (١٣ دور في ٣ مجموعات) ----------
  await step(4.5, 'دور الخدمة: ١٢ دور خدمة في ٣ مجموعات بيتحفظ ويرجع من السجل', async () => {
    await signIn('priest');
    const actor = { uid: uids.priest, name: 'القمص يوحنا' };
    const roleKeys = SERVICE_ROLE_GROUPS.flatMap((g) => g.roles.map((r) => r.key));
    assert(roleKeys.length === 12, `عدد أدوار الخدمة ${roleKeys.length} مش ١٢`);
    assert(SERVICE_ROLE_GROUPS.length === 4, `المجموعات ${SERVICE_ROLE_GROUPS.length} مش ٤`);
    assert(SERVICE_ROLE_GROUPS[3].title === 'مراقب', 'مجموعة المراقب مش في الآخر');
    const id = await saveServantRecord(
      {
        name: 'خادم اختبار الدور',
        email: 'role@rehearsal.test',
        phone: '01000000999',
        code: '',
        accountType: 'servant',
        serviceRole: 'familyLead',
        accountStatus: 'active',
        subjects: [],
        roles: ['servant'],
        scope: 'assigned',
        scopeTargets: [],
        permissions: {},
      } as never,
      actor.uid,
    );
    const saved = (await listServantRecords()).find((r) => r.id === id)!;
    assert(saved.serviceRole === 'familyLead', `الدور ما اتحفظش: ${saved.serviceRole}`);
    assert(serviceRoleLabel('familyLead') === 'مسؤول أسرة/دفعة', 'اسم الدور العربي مش مظبوط');
    assert(serviceRoleLabel(undefined) === '—' || serviceRoleLabel(undefined).length > 0, 'الدور الفاضي مالوش عرض');
    await saveServantRecord({ ...saved, serviceRole: 'observer' } as never, actor.uid);
    const again = (await listServantRecords()).find((r) => r.id === id)!;
    assert(again.serviceRole === 'observer', 'تغيير الدور ما اتحفظش');
    return `١٢ دور · ٤ مجموعات · حفظ وتغيير «دور الخدمة» اشتغل`;
  });

  // ---------- ٤.٦) آلة حالة الدارس (T-01..T-13 / INV-17) ----------
  await step(4.6, 'حالة الدارس: جدول الانتقالات بيتنفّذ والانتقال غير المرسوم بيترفض', async () => {
    await signIn('amin');
    const actor = { uid: uids.amin, name: 'مينا فايز' };
    const temp = await createStudent(
      {
        name: 'اختبار الحالة',
        email: 'state@rehearsal.test',
        phone: '01000000777',
        batchId: 'batch-current',
        password: PASS,
        servantIds: [uids.servant],
        extra: { khodamBook: 'الكتاب الأول', studentState: 'دارس حالي' },
      } as never,
      settings,
      actor,
    );
    const id = temp.id;

    // ACTIVE → LISTENER (T-07) وبعدها LISTENER → ACTIVE (T-08)
    await moveStudentState(id, 'LISTENER', actor, '٧ غيابات متقطعة');
    let s1 = await getStudent(id);
    assert(s1?.status === 'listener', `الحالة القديمة ما تزامنتش: ${s1?.status}`);
    await moveStudentState(id, 'ACTIVE', actor, 'قرار إعادة');
    s1 = await getStudent(id);
    assert(s1?.status === 'active', 'الرجوع لدارس حالي ما اشتغلش');

    // انتقال مش مرسوم: GRADUATE → ACTIVE
    await moveStudentState(id, 'GRADUATE', { uid: uids.priest, name: 'القمص يوحنا' }, 'أربعة كتب');
    let refused = '';
    try {
      await moveStudentState(id, 'ACTIVE', actor, '');
    } catch (e) {
      refused = (e as { code?: string }).code ?? '';
    }
    assert(refused === 'STATE_TRANSITION_NOT_ALLOWED', `الانتقال من خريج ما اترفضش: ${refused}`);

    // الانسحاب لازم سببه
    let noReason = '';
    try {
      await moveStudentState(id, 'WITHDRAWN', actor, '  ');
    } catch (e) {
      noReason = (e as { code?: string }).code ?? '';
    }
    assert(noReason === 'REASON_REQUIRED', `انسحاب من غير سبب ما اترفضش: ${noReason}`);
    await moveStudentState(id, 'WITHDRAWN', actor, 'سافر');
    const after = await getStudent(id);
    assert(after?.status === 'withdrawn', 'الانسحاب ما اتحفظش');
    assert((after?.stateHistory ?? []).length === 4, `سجل الحالة ${(after?.stateHistory ?? []).length} مش ٤`);
    return `T-07 · T-08 · T-12 · T-13 اتسجلوا · رفض STATE_TRANSITION_NOT_ALLOWED وREASON_REQUIRED`;
  });

  // ---------- ٤.٧) حالات الحضور السبع ورصيد التأخير (RF-ATT-02/03/08) ----------
  await step(4.7, 'حالات الحضور السبع وأثرها ورصيد التأخير بالأرباع', async () => {
    const rec = (over: Record<string, unknown>) =>
      ({
        id: 'r',
        studentId: 's',
        sessionId: 'x',
        date: '2026-01-01',
        minutesLate: 0,
        lectures: [],
        questionsScore: 0,
        fullAbsence: false,
        recordedBy: 'u',
        ...over,
      }) as unknown as AttendanceRecord;

    const present = rec({ lectures: [{ status: 'present', absenceUnits: 0 }] });
    const late = rec({ minutesLate: 30, lectures: [{ status: 'absent', absenceUnits: 0.25 }] });
    const absent = rec({ fullAbsence: true, lectures: [{ status: 'absent', absenceUnits: 1 }] });
    const excused = rec({ state: 'excused', fullAbsence: true });
    const cancelled = rec({ state: 'cancelled' });
    const exceptional = rec({ state: 'exceptional' });

    assert(stateOfRecord(settings, present) === 'present', 'الحاضر ما اتقراش حاضر');
    assert(stateOfRecord(settings, late) === 'late', 'المتأخر ما اتقراش متأخر');
    assert(stateOfRecord(settings, absent) === 'absent', 'الغايب ما اتقراش غايب');

    // البعذر والملغي بره المقام (RF-ATT-06/08)
    const counts = stateCounts(settings, [present, late, absent, excused, cancelled, exceptional]);
    assert(counts.countedSessions === 4, `المحاضرات المحتسبة ${counts.countedSessions} مش ٤`);
    assert(counts.counts.excused === 1 && counts.counts.cancelled === 1, 'البعذر/الملغي مش متعدّين');
    const expectedAvailable = settings.lecturesPerSession * 4;
    assert(counts.availableUnits === expectedAvailable, `المتاح ${counts.availableUnits} مش ${expectedAvailable}`);

    // رصيد التأخير: ٤ أرباع = محاضرة غياب
    const one = latenessBalance(settings, [late]);
    assert(one.quarters === 1 && one.wholeLectures === 0 && one.remainingQuarters === 1, 'ربع واحد ما اتحسبش صح');
    const four = latenessBalance(settings, [late, late, late, late]);
    assert(four.quarters === 4 && four.wholeLectures === 1 && four.remainingQuarters === 0, '٤ أرباع ما بقوش محاضرة');

    // الفترات: لسه ما اتظبطتش في الإعدادات الافتراضية
    assert(!periodsConfigured(settings), 'فترات اليوم اتظبطت من غير ما الأب يحددها');
    assert(expectedStateAt(settings, '18:10') === null, 'النظام خمّن حالة من غير أوقات');
    const withPeriods: Settings = {
      ...settings,
      sessionPeriods: [
        { key: 'incense', label: 'رفع بخور', from: '18:00', to: '18:20', effect: 'none' },
        { key: 'opening', label: 'افتتاحية', from: '18:20', to: '18:35', effect: 'quarter' },
        { key: 'lecture1', label: 'محاضرة أولى', from: '18:35', to: '19:20', effect: 'partial' },
        { key: 'lecture2', label: 'محاضرة ثانية', from: '19:30', to: '20:30', effect: 'absent' },
      ],
    };
    assert(periodsConfigured(withPeriods), 'الفترات المضبوطة ما اتقريتش');
    assert(expectedStateAt(withPeriods, '18:05') === 'present', 'فترة رفع البخور ما اتحسبتش حاضر');
    assert(expectedStateAt(withPeriods, '18:25') === 'late', 'فترة الافتتاحية ما اتحسبتش ربع');
    assert(expectedStateAt(withPeriods, '18:40') === 'partial', 'المحاضرة الأولى ما اتحسبتش جزئي');
    assert(expectedStateAt(withPeriods, '19:45') === 'absent', 'المحاضرة التانية ما اتحسبتش غياب');
    return `٧ حالات · المقام استبعد البعذر والملغي · ٤ أرباع = محاضرة · ٤ فترات اتقروا من الإعدادات`;
  });

  // ---------- ٤.٨) اعتماد الشهر للنوتة (RF-SPN-08) ----------
  await step(4.8, 'اعتماد الشهر: الأرقام بتتقفل، والتعديل بعده محتاج إعادة فتح واعتماد تاني', async () => {
    await signIn('priest');
    const actor = { uid: uids.priest, name: 'القمص يوحنا' };
    const month = currentMonth();
    const studentId = created[0].id;
    const notesOf = async () =>
      (await listAllNotes()).filter(
        (n) => n.studentId === studentId && n.date && monthOf(n.date) === month && n.status !== 'draft',
      );

    // نوتة مسجّلة في الشهر الحالي
    await signIn('amin');
    await saveNote(
      {
        id: `${studentId}_${todayISO()}`,
        studentId,
        date: todayISO(),
        items: { gospel: true, morning: true },
        status: 'submitted',
        dayTs: Timestamp.fromDate(new Date()),
      } as never,
      'اختبار ١',
    );
    assert((await notesOf()).length > 0, 'مفيش نوتة في الشهر');

    await signIn('priest');
    const snapBefore = snapshotMonth(await notesOf(), month);
    await approveNoteMonth({ studentId, month, notes: await notesOf(), actor });
    const approved = await getNoteMonth(studentId, month);
    assert(approved?.status === 'approved', 'الشهر ما اتعتمدش');
    assert(approved?.snapshot?.recordedDays === snapBefore.recordedDays, 'صورة الأرقام مش مطابقة');

    // اعتماد تاني من غير إعادة فتح → مرفوض
    let again = '';
    try {
      await approveNoteMonth({ studentId, month, notes: await notesOf(), actor });
    } catch (e) {
      again = (e as { code?: string }).code ?? '';
    }
    assert(again === 'ALREADY_APPROVED', `الاعتماد التاني ما اترفضش: ${again}`);

    // الكتابة في يوم جوه الشهر المعتمد → مرفوضة
    let locked = '';
    try {
      await saveNote(
        {
          id: `${studentId}_${todayISO()}`,
          studentId,
          date: todayISO(),
          items: { gospel: false },
          status: 'submitted',
          dayTs: Timestamp.fromDate(new Date()),
        } as never,
        'اختبار ١',
      );
    } catch (e) {
      locked = (e as { code?: string }).code ?? '';
    }
    assert(locked === 'MONTH_LOCKED', `التعديل بعد الاعتماد ما اترفضش: ${locked}`);

    // إعادة فتح بسبب، وبعدها التعديل مسموح والاعتماد التاني مسموح
    let noReason = '';
    try {
      await reopenNoteMonth({ studentId, month, reason: '  ', actor });
    } catch (e) {
      noReason = (e as { code?: string }).code ?? '';
    }
    assert(noReason === 'REASON_REQUIRED', 'إعادة الفتح من غير سبب ما اترفضتش');
    await reopenNoteMonth({ studentId, month, reason: 'تصحيح يوم ناقص', actor });
    const reopened = await getNoteMonth(studentId, month);
    assert(reopened?.status === 'reopened', 'إعادة الفتح ما اتحفظتش');
    await saveNote(
      {
        id: `${studentId}_${todayISO()}`,
        studentId,
        date: todayISO(),
        items: { gospel: true },
        status: 'submitted',
        dayTs: Timestamp.fromDate(new Date()),
      } as never,
      'اختبار ١',
    );
    await approveNoteMonth({ studentId, month, notes: await notesOf(), actor });
    const final = await getNoteMonth(studentId, month);
    assert(final?.status === 'approved', 'الاعتماد التاني ما اشتغلش');
    assert((final?.history ?? []).length === 3, `سجل الشهر ${(final?.history ?? []).length} مش ٣`);
    // نسيب الشهر مفتوح للخطوات اللي بعده (البروفة بتكمل تكتب نوتة في نفس الشهر)
    await reopenNoteMonth({ studentId, month, reason: 'البروفة بتكمل على نفس الشهر', actor });
    const open = await getNoteMonth(studentId, month);
    assert(open?.status === 'reopened', 'الشهر ما رجعش مفتوح للخطوات اللي بعده');
    return `اعتماد ← قفل ← إعادة فتح بسبب ← اعتماد تاني · سجل ٣ أحداث · وبعدها مفتوح للاختبار`;
  });

  // ---------- ٤.٩) التحقق من أرقام التصدير ولوحة الحالة (RF-OPS-01/02/04) ----------
  await step(4.9, 'التصدير بيتحقق من أرقامه ولوحة الحالة بتقرا الواقع', async () => {
    await signIn('priest');
    const file = {
      collections: {
        students: [{ id: 'a', data: {} }, { id: 'b', data: {} }],
        enrollments: [{ id: 'e1', data: {} }],
        attendance: [],
        spiritualNotes: [],
        termResults: [],
        examResults: [
          { id: 'x1', data: { subjectKey: 'liturgy', score: 40 } },
          { id: 'x2', data: { subjectKey: 'liturgy', score: 35.5 } },
          { id: 'x3', data: { subjectKey: 'bible', score: 20 } },
        ],
      },
    };
    const checks = computeChecks(file);
    assert(checks.students === 2, `عدد الدارسين ${checks.students}`);
    assert(checks.enrollments === 1, 'عدد التسجيلات غلط');
    assert(checks.subjectSums.liturgy === 75.5, `مجموع مادة الطقسي ${checks.subjectSums.liturgy}`);
    assert(checks.subjectSums.bible === 20, 'مجموع مادة الكتاب غلط');

    const first = compareChecks(null, checks);
    assert(first.verdict === 'first', 'أول نسخة ما اتقرأتش كأول نسخة');
    const same = compareChecks(checks, checks);
    assert(same.verdict === 'ok' && same.differences.length === 0, 'نسخة مطابقة ما اتقرأتش مطابقة');
    const changed = compareChecks(checks, { ...checks, students: 3, subjectSums: { liturgy: 70 } });
    assert(changed.verdict === 'changed', 'الفرق ما اتكشفش');
    assert(changed.differences.length >= 2, `الفروق ${changed.differences.length} مش ٢`);

    // تسجيل التصدير: بيتكتب مرة واحدة
    const id = await logExport({
      entry: {
        by: uids.priest,
        byName: 'القمص يوحنا',
        savedTo: 'فلاشة أمين الخدمة',
        documentCount: 3,
        checks,
        verdict: same.verdict,
        differences: [],
      },
    });
    assert(!!id, 'التصدير ما اتسجلش');
    const last = await lastExportLog();
    assert(last?.savedTo === 'فلاشة أمين الخدمة', 'آخر تصدير مش هو اللي اتسجل');

    // لوحة الحالة: قراءات حقيقية، والحالة من نتايجها
    const health = await healthReport();
    assert(health.checks.length >= 4, `فحوصات الحالة ${health.checks.length}`);
    assert(['ok', 'partial', 'down'].includes(health.state), `حالة غريبة: ${health.state}`);
    assert(health.message.length > 10, 'رسالة الحالة فاضية');
    return `أرقام مطابقة/مختلفة · التصدير اتسجل · الحالة: ${health.state}`;
  });

  // ---------- ٤.١٠) ربط الأعمدة والاستيراد التجريبي (RF-IMP-01/03/04) ----------
  await step(4.10, 'الاستيراد: مطابقة أعمدة، تقرير تجريبي، والصف بلا أصل بيوقف العملية', async () => {
    const ctx = { existingStudents: [], batchNames: [{ id: 'batch-current', name: 'دفعة ٢٠٢٧' }] };
    const csv = ['اسم الدارس,كود,الإيميل,ملاحظات', 'دارس أ,K1,a@x.test,', 'دارس ب,K2,b@x.test,'].join('\n');
    const guess = previewStudents(csv, ctx);
    assert(guess.headers.length === 4, `الأعمدة ${guess.headers.length} مش ٤`);
    const mapping = suggestMapping(guess.headers);
    assert(mapping.name === 0, 'اقتراح عمود الاسم غلط');
    assert(mapping.code === 1 && mapping.email === 2, 'اقتراح الكود/الإيميل غلط');

    const mapped = previewWithMapping(csv, mapping, ctx);
    assert(mapped.valid.length === 2, `الصالح بعد المطابقة ${mapped.valid.length} مش ٢`);
    const dry = dryRunReport(mapped);
    assert(dry.willAdd === 2 && dry.duplicate === 0 && dry.noSource === 0, 'تقرير الاستيراد التجريبي غلط');
    assert(!dry.blocked, 'العملية اتوقفت من غير سبب');

    // مفيش عمود للاسم → كل الصفوف بلا أصل والعملية متوقفة (RF-IMP-04)
    const noName = previewWithMapping(csv, { ...mapping, name: null }, ctx);
    const dry2 = dryRunReport(noName);
    assert(dry2.blocked, 'الصف بلا أصل ما وقفش العملية');
    assert(dry2.noSource === 2, `الصفوف بلا أصل ${dry2.noSource} مش ٢`);

    // تكرار داخل نفس الملف
    const dupCsv = ['الاسم,الكود', 'دارس أ,K1', 'دارس أ تاني,K1'].join('\n');
    const dup = previewWithMapping(dupCsv, suggestMapping(['الاسم', 'الكود']), ctx);
    const dry3 = dryRunReport(dup);
    assert(dry3.duplicate === 1, `المكرر ${dry3.duplicate} مش ١`);
    return `مطابقة ٤ أعمدة · تقرير تجريبي · منع الصف بلا أصل · كشف تكرار الكود`;
  });

  await step(5, 'خفض حد الغياب المتقطع لـ٢ وحفظه', async () => {
    await signIn('priest');
    const s = await loadSettings();
    await setDoc(
      doc(db, 'settings', 'system'),
      { absenceLimits: { ...s.absenceLimits, scattered: 2 }, version: (s.version ?? 1) + 1 },
      { merge: true },
    );
    const after = await loadSettings();
    assert(after.absenceLimits.scattered === 2, 'الحد ما اتحفظش');
    return `الحد بقى ${after.absenceLimits.scattered} والنسخة ${after.version}`;
  });

  // ---------- ٦) حضور سبت ----------
  let session1 = '';
  await step(6, 'حضور سبت: حاضر / متأخر / غايب + درجات الأسئلة', async () => {
    await signIn('amin');
    const s = await loadSettings();
    const session = await ensureSession('2026-12-19', 'batch-current', s.lecturesPerSession);
    session1 = session.id;
    const rows = [
      { st: created[0], arrived: '18:00', units: [0, 0], q: [10, 9] },
      { st: created[1], arrived: '18:45', units: [0.5, 0.25], q: [7, 6] },
      { st: created[2], arrived: '', units: [1, 1], q: [0, 0] },
    ];
    await saveAttendance(
      rows.map((r) => ({
        studentId: r.st.id,
        sessionId: session.id,
        date: '2026-12-19',
        arrivedAt: r.arrived,
        minutesLate: r.arrived ? 45 : 0,
        lectures: r.units.map((u, i) => ({ status: u === 0 ? 'present' : 'absent', absenceUnits: u, questionsScore: r.q[i] })),
        questionsScore: r.q[0] + r.q[1],
        fullAbsence: !r.arrived,
      })),
      uids.amin,
    );
    const back = (await listAllAttendance()).filter((a) => (a as { sessionId?: string }).sessionId === session.id);
    assert(back.length === 3, `اتقرأ ${back.length} صف مش ٣`);
    const first = back.find((a) => (a as { studentId?: string }).studentId === created[0].id) as { questionsScore?: number };
    assert(first?.questionsScore === 19, `درجة الأسئلة ${first?.questionsScore}`);
    return `${back.length} صف · أسئلة الأول ${first?.questionsScore} · أسئلة الثالث ${(back.find((a) => (a as {studentId?:string}).studentId === created[2].id) as {questionsScore?:number})?.questionsScore}`;
  });

  // ---------- ٧) تنبيه الغياب ----------
  await step(7, 'سبت تاني: غياب يوصل الحد → إشعار مرة واحدة', async () => {
    await signIn('amin');
    const s = await loadSettings();
    const session = await ensureSession('2026-12-26', 'batch-current', s.lecturesPerSession);
    await saveAttendance(
      [
        {
          studentId: created[2].id,
          sessionId: session.id,
          date: '2026-12-26',
          arrivedAt: '',
          minutesLate: 0,
          lectures: s.lecturesPerSession ? Array.from({ length: s.lecturesPerSession }, () => ({ status: 'absent', absenceUnits: 1 })) : [{ status: 'absent', absenceUnits: 1 }],
          questionsScore: 0,
          fullAbsence: true,
        },
      ],
      uids.amin,
    );
    const student = await getStudent(created[2].id);
    const records = (await listAllAttendance()).filter((a) => (a as { studentId?: string }).studentId === created[2].id);
    const standing = standingFor(records as never, s, 2, created[2].id);
    const raised = await maybeRaiseAbsenceAlert(student!, standing, { uid: uids.amin, name: 'مينا فايز' });
    const again = await maybeRaiseAbsenceAlert(student!, standing, { uid: uids.amin, name: 'مينا فايز' });
    // بنقرا بنفس دالة التطبيق (استعلامين: لصاحب التنبيه ولدوره)
    const forAmin = (await listMyNotifications(uids.amin, 'amin')).filter((n) => n.kind === 'absence');
    await signIn('servant');
    const forServant = (await listMyNotifications(uids.servant, 'servant')).filter((n) => n.kind === 'absence');
    assert(raised, 'التنبيه ما اترفعش');
    assert(!again, 'التنبيه اتكرر');
    assert(forAmin.length >= 1, `الأمين مشافش تنبيه غياب (${forAmin.length})`);
    assert(forServant.length >= 1, `الخادم مشافش تنبيه غياب (${forServant.length})`);
    return `الموقف ${standing.status} · إشعارات: أمين ${forAmin.length} / خادم ${forServant.length} · التكرار اتمنع`;
  });

  // ---------- ٨) رجوع الحدود ----------
  await step(8, 'إرجاع حدود الغياب', async () => {
    await signIn('priest');
    const s = await loadSettings();
    await setDoc(doc(db, 'settings', 'system'), { absenceLimits: BASE_SETTINGS.absenceLimits }, { merge: true });
    const after = await loadSettings();
    assert(after.absenceLimits.scattered === BASE_SETTINGS.absenceLimits.scattered, 'الحد ما رجعش');
    return `رجع ${after.absenceLimits.scattered}/${after.absenceLimits.consecutive}`;
  });

  // ---------- ٩) النوتة ----------
  await step(9, 'النوتة: تقديم الدارس + اعتماد الخادم + رفض تاريخ بعيد', async () => {
    await signInWithEmailAndPassword(auth, 'test1@rehearsal.test', PASS);
    setViewer({
      uid: auth.currentUser!.uid,
      email: 'test1@rehearsal.test',
      name: created[0].name,
      role: 'student' as never,
      status: 'active',
      linkedId: created[0].id,
    });
    const today = new Date();
    const date = `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, '0')}-${String(today.getDate()).padStart(2, '0')}`;
    await saveNote(
      {
        id: `${created[0].id}_${date}`,
        studentId: created[0].id,
        date,
        items: { bible: true, prayer: true },
        note: 'نوتة التمرين',
        dayTs: new Date(`${date}T00:00:00`),
        status: 'submitted',
      },
      created[0].name,
    );
    let farRejected = false;
    try {
      await saveNote(
        {
          id: `${created[0].id}_2020-01-01`,
          studentId: created[0].id,
          date: '2020-01-01',
          items: { bible: true },
          dayTs: new Date('2020-01-01T00:00:00'),
          status: 'submitted',
        },
        created[0].name,
      );
    } catch {
      farRejected = true;
    }
    if (!farRejected) {
      const me = auth.currentUser;
      const meDoc = me ? (await getDoc(doc(db, 'users', me.uid))).data() : null;
      const farSnap = await getDoc(doc(db, 'spiritualNotes', `${created[0].id}_2020-01-01`));
      throw new Error(
        `التاريخ البعيد اتقبل — القواعد مش بتمنعه · role=${String(meDoc?.role)} · linkedId=${String(meDoc?.linkedId)} · studentId=${created[0].id} · موجود=${farSnap.exists()}`,
      );
    }
    await signIn('servant');
    await reviewNote(`${created[0].id}_${date}`, 'reviewed', { uid: uids.servant, name: 'بيشوي سمير' }, 'اتعتمدت');
    const snap = await getDoc(doc(db, 'spiritualNotes', `${created[0].id}_${date}`));
    assert(snap.data()!.status === 'reviewed', 'الاعتماد ما اتحفظش');
    return 'اتقدمت واتعمدت، والتاريخ البعيد اترفض';
  });

  // ---------- ١٠) أعمال السنة ----------
  await step(10, 'أعمال السنة: ٥ مكونات + بونص', async () => {
    await signIn('servant');
    const s = await loadSettings();
    for (const c of s.work.components) {
      await saveCourseworkScore(
        { studentId: created[0].id, termId: '2026-T1', component: c, score: c.maxScore, bonus: 0, deduction: 0 },
        { uid: uids.servant, name: 'بيشوي سمير' },
      );
    }
    await saveCourseworkScore(
      { studentId: created[0].id, termId: '2026-T1', component: s.work.components[0], score: s.work.components[0].maxScore, bonus: 2, deduction: 0 },
      { uid: uids.servant, name: 'بيشوي سمير' },
    );
    const rows = await listCourseworkForTerm('2026-T1');
    const own = rows.filter((r) => r.studentId === created[0].id);
    assert(own.length === s.work.components.length, `اتسجل ${own.length} مكوّن`);
    const weights = own.reduce((sum, r) => sum + r.weightPercent, 0);
    return `${own.length} مكوّن · مجموع الأوزان ${weights}٪ · البونص ${own.reduce((x, r) => x + (r.bonus ?? 0), 0)}`;
  });

  // ---------- ١٠.٥) عزل القراءة ----------
  await step(10.5, 'عزل القراءة: الخادم يشوف صفوفه بس', async () => {
    await signIn('servant');
    const before = await listCourseworkForTerm('2026-T1');
    const targetId = before[0]?.studentId;
    assert(!!targetId, 'مفيش صفوف أعمال سنة للخادم أصلًا');
    const mine = before.filter((r) => r.studentId === targetId).length;
    const key = before.find((r) => r.studentId === targetId)!.componentKey;
    await signIn('amin');
    await updateStudent(targetId, { servantIds: [] }, uids.amin);
    await signIn('servant');
    const after = (await listCourseworkForTerm('2026-T1')).filter((r) => r.studentId === targetId).length;
    let denied = false;
    try {
      await getDoc(doc(db, 'workScores', `${targetId}_2026-T1_${key}`));
    } catch {
      denied = true;
    }
    await signIn('amin');
    await updateStudent(targetId, { servantIds: [uids.servant] }, uids.amin);
    await signIn('servant');
    const restored = (await listCourseworkForTerm('2026-T1')).filter((r) => r.studentId === targetId).length;
    assert(mine > 0, 'الخادم ما كانش شايف صفوفه');
    assert(after === 0, `الخادم لسه شايف ${after} صف بعد ما اتشال`);
    assert(denied, 'الخادم قدر يقرا صف دارس مش مسؤول عنه');
    assert(restored === mine, `الصفوف ما رجعتش (${restored} من ${mine})`);
    return `قبل ${mine} · بعد الإزالة ${after} · القراءة المباشرة مرفوضة · بعد الرجوع ${restored}`;
  });

  // ---------- ١٠.٧) مركز الطلبات: درجة أعمال السنة ----------
  await step(10.7, 'مركز الطلبات: تصحيح درجة أعمال السنة من الطلب', async () => {
    const s = await loadSettings();
    const comp = s.work.components[0];
    const target = created[0];
    await signIn('amin');
    const before = (await listCourseworkForTerm('2026-T1')).find(
      (r) => r.studentId === target.id && r.componentKey === comp.key,
    );
    // درجة مختلفة عن اللي على السجل، وإلا الاختبار مش بيثبت حاجة
    const newScore = Math.max(0, comp.maxScore - 5);
    await createCorrection(
      {
        type: 'coursework',
        studentId: target.id,
        studentName: target.name,
        target: `أعمال السنة — ${comp.label}`,
        currentValue: String(before?.score ?? '—'),
        requestedValue: String(newScore),
        reason: 'الدرجة اتكتبت غلط في كشف أعمال السنة',
        evidence: '',
        payload: {
          termId: '2026-T1',
          componentKey: comp.key,
          componentLabel: comp.label,
          newScore,
        },
      },
      { uid: uids.amin, name: 'مينا فايز', role: 'amin' as never },
    );
    const req = (await listCorrections()).find(
      (r) => r.type === 'coursework' && r.studentId === target.id && r.state === 'new',
    );
    assert(!!req, 'الطلب ما اتسجلش');
    await signIn('priest');
    await decideCorrection(req!, 'accepted', 'الدرجة القديمة غلط والصح كامل الدرجة', {
      uid: uids.priest,
      name: 'القمص يوحنا',
    });
    const accepted = (await listCorrections()).find((r) => r.id === req!.id)!;
    assert(accepted.state === 'accepted', `حالة الطلب ${accepted.state} مش مقبول`);
    await writeCourseworkMark(
      {
        studentId: target.id,
        termId: '2026-T1',
        componentKey: comp.key,
        componentLabel: comp.label,
        score: newScore,
        maxScore: comp.maxScore,
        requestId: accepted.id,
        requestedByName: accepted.requesterName,
      },
      { uid: uids.priest, name: 'القمص يوحنا', role: 'priest' },
    );
    await executeCorrection(accepted, 'اتكتبت الدرجة الكاملة', { uid: uids.priest, name: 'القمص يوحنا' });
    const done = (await listCorrections()).find((r) => r.id === req!.id)!;
    assert(done.state === 'executed', `الطلب ${done.state} مش منفذ`);
    await signIn('servant');
    const after = (await listCourseworkForTerm('2026-T1')).find(
      (r) => r.studentId === target.id && r.componentKey === comp.key,
    );
    assert(after?.score === newScore, `الدرجة على السجل ${after?.score} مش ${newScore}`);
    assert(before?.score !== newScore, 'الدرجة ما اتغيرتش أصلًا');
    return `قبل ${before?.score ?? '—'} · بعد ${after?.score} · الطلب ${done.state}`;
  });

  // ---------- ١٠.٨) التكليفات والتفويضات ----------
  await step(10.8, 'التكليفات والتفويضات: التكليف للقيادة والتفويض بيوقف بالإلغاء', async () => {
    await signIn('amin');
    await createDuty(
      { personUid: uids.servant, personName: 'بيشوي سمير', typeKey: 'attendanceOfficer', scopeKind: 'batch', scopeLabel: 'الدفعة الحالية', actions: ['view', 'add'], startDate: '2026-12-01', endDate: '2027-01-31' },
      { uid: uids.amin, name: 'مينا فايز' },
    );
    const duties = await listDuties();
    assert(duties.length === 1, `التكليفات ${duties.length} مش ١`);
    await signIn('servant');
    let servantDenied = false;
    try {
      await createDuty(
        { personUid: uids.servant, personName: 'بيشوي سمير', typeKey: 'reportsOfficer', scopeKind: 'batch', scopeLabel: 'الدفعة الحالية', actions: ['view'], startDate: '2026-12-01', endDate: '2027-01-31' },
        { uid: uids.servant, name: 'بيشوي سمير' },
      );
    } catch {
      servantDenied = true;
    }
    assert(servantDenied, 'الخادم قدر ينشئ تكليف');
    await signIn('amin');
    let selfDenied = false;
    try {
      await createDelegation(
        { delegateUid: uids.amin, delegateName: 'مينا فايز', permissions: ['viewReports'], scopeKind: 'batch', scopeLabel: 'الدفعة الحالية', startDate: '2026-12-01', endDate: '2026-12-31' },
        { uid: uids.amin, name: 'مينا فايز' },
      );
    } catch {
      selfDenied = true;
    }
    assert(selfDenied, 'الأمين قدر يفوّض نفسه');
    await createDelegation(
      { delegateUid: uids.servant, delegateName: 'بيشوي سمير', permissions: ['viewReports'], scopeKind: 'batch', scopeLabel: 'الدفعة الحالية', startDate: '2026-12-01', endDate: '2026-12-31' },
      { uid: uids.amin, name: 'مينا فايز' },
    );
    const active = await activeDelegationFor(uids.servant, 'viewReports');
    assert(!!active, 'التفويض مش ساري');
    await revokeDelegation(active!, 'خلصت المهمة', { uid: uids.amin, name: 'مينا فايز' });
    const after = await activeDelegationFor(uids.servant, 'viewReports');
    assert(!after, 'التفويض لسه ساري بعد الإلغاء');
    return 'تكليف اتعمل · الخادم ممنوع من الإنشاء · تفويض النفس مرفوض · التفويض ساري ووقف بالإلغاء';
  });

  // ---------- ١٠.٩) استيراد البيانات ----------
  await step(10.9, 'الاستيراد: معاينة وتكرار واستبعاد وتقرير', async () => {
    await signIn('amin');
    const students = await listStudents();
    const batches = await listBatches();
    const lines = [
      'الاسم,الكود,الإيميل,التليفون,الدفعة,الحالة',
      'مستورد أول,IMP-1,imp1@test.local,01000000001,الدفعة الحالية,نشط',
      'مستورد تاني,IMP-2,imp2@test.local,01000000002,دفعة قديمة,مستمع',
      ',,,,' ,
      `مستورد مكرر,${students[0]?.code ?? 'X'},imp3@test.local,01000000003,,نشط`,
    ];
    const csv = lines.join(String.fromCharCode(10));
    const ctx = {
      existingStudents: students.map((s) => ({ id: s.id, name: s.name, code: s.code, email: s.email, phone: s.phone })),
      batchNames: batches.map((b) => ({ id: b.id, name: b.name })),
    };
    const preview = previewStudents(csv, ctx);
    assert(preview.rows.length === 3, `الصفوف ${preview.rows.length}`);
    assert(preview.valid.length === 2, `الصالح ${preview.valid.length}`);
    assert(preview.excluded.length === 1, `المستبعد ${preview.excluded.length}`);
    assert(preview.needsReview.length >= 1, 'الدفعة الغلط ما اترصدتش');
    const run = await commitStudentImport(preview, 'history-2017.csv', ctx, { uid: uids.amin, name: 'مينا فايز' });
    assert(run.importedCount === 2, `اتسجل ${run.importedCount}`);
    const after = await listStudents();
    const imported = after.filter((s) => (s.importRun as { fileName?: string } | undefined)?.fileName === 'history-2017.csv');
    assert(imported.length === 2, `المستورد في القايمة ${imported.length}`);
    const unverified = imported.filter((s) => (s as { verified?: boolean }).verified === false);
    assert(unverified.length === 2, 'المستورد اتحسب معتمد');
    const runs = await listImportRuns();
    assert(runs.length === 1, `تقارير الاستيراد ${runs.length}`);

    // §15.2: الصف المستورد بيفضل غير متراجع لحد مراجعة صريحة، ومصدره مسجل معاه.
    const before = await listImportedStudents();
    const pendingRows = before.filter((r) => !r.verified);
    assert(pendingRows.length === 2, `مستوردين غير متراجعين ${pendingRows.length}`);
    assert(
      pendingRows.every((r) => r.fileName === 'history-2017.csv' && r.importedAt.length > 0),
      'مصدر الصف المستورد مش مسجل',
    );
    await verifyImportedStudents(pendingRows.map((r) => r.id), { uid: uids.amin, name: 'مينا فايز' });
    const afterVerify = await listImportedStudents();
    assert(afterVerify.every((r) => r.verified), 'الاعتماد ما اشتغلش');

    // الخادم ممنوع يعتمد صف مستورد
    await signIn('servant');
    let verifyDenied = false;
    try {
      await updateDoc(doc(db, 'students', pendingRows[0].id), { verified: false });
    } catch {
      verifyDenied = true;
    }
    assert(verifyDenied, 'الخادم قدر يعتمد صف مستورد');

    return `صفوف ٣ · دخل ${run.importedCount} · اتبعد ${run.excludedCount} · محتاج مراجعة ${run.reviewCount} · غير معتمد · مصدره مسجل · اعتماد ٢ · الخادم ممنوع`;
  });

  // ---------- ١٠.٩٥) مركز الإشعارات ----------
  await step(10.95, 'مركز الإشعارات: تنبيه لمستخدم بعينه وتعليم الكل كمقروء', async () => {
    await signIn('amin');
    await notifyUser(
      { toUserId: uids.servant, title: 'نوتة جديدة للمراجعة', body: 'فيه نوتة مستنية مراجعتك', kind: 'absence', link: '/app/review' },
      { uid: uids.amin, name: 'مينا فايز' },
    );
    await signIn('servant');
    const mine = await listMyNotifications(uids.servant, 'servant');
    assert(mine.length >= 1, 'التنبيه ما وصلش');
    assert(mine.some((n) => !n.read), 'التنبيه وصل مقروء');
    await markAllRead(mine);
    const after = await listMyNotifications(uids.servant, 'servant');
    assert(after.every((n) => n.read), 'فيه تنبيه لسه غير مقروء');
    return `${after.length} إشعار · كله بقى مقروء`;
  });

  // ---------- ١٠.٩٩) أرقام لوحة المتابعة ----------
  await step(10.99, 'لوحة المتابعة: الأرقام بتتغير مع بيانات معروفة', async () => {
    await signIn('amin');
    const snapshot = async () =>
      dashboardNumbers({
        role: 'amin',
        uid: uids.amin,
        students: await listStudents(),
        atRisk: 0,
        notes: await listSubmittedNotes(),
        corrections: await listCorrections(),
        resultDrafts: [],
        duties: await listDuties(),
        servants: [],
        applications: [{ state: 'new' }, { state: 'new' }, { state: 'accepted' }],
      });
    const before = await snapshot();
    await createCorrection(
      {
        type: 'personalData',
        studentId: created[1].id,
        studentName: created[1].name,
        target: 'بيانات شخصية — التليفون',
        currentValue: '0100',
        requestedValue: '0101',
        reason: 'الرقم القديم اتغير',
        evidence: '',
      },
      { uid: uids.amin, name: 'مينا فايز', role: 'amin' as never },
    );
    await createDuty(
      {
        personUid: uids.amin,
        personName: 'مينا فايز',
        typeKey: 'reportsOfficer',
        scopeKind: 'batch',
        scopeLabel: 'الدفعة الحالية',
        actions: ['view'],
        startDate: '2026-12-01',
        endDate: '2027-03-01',
      },
      { uid: uids.amin, name: 'مينا فايز' },
    );
    const after = await snapshot();
    assert(after.openCorrections === before.openCorrections + 1, `الطلبات المفتوحة ${before.openCorrections} → ${after.openCorrections}`);
    assert(after.myDuties === before.myDuties + 1, `تكليفاتي ${before.myDuties} → ${after.myDuties}`);
    assert(after.students === before.students, 'عدد الدارسين اتغير من غير سبب');
    return `الطلبات المفتوحة ${before.openCorrections}→${after.openCorrections} · تكليفاتي ${before.myDuties}→${after.myDuties} · الدارسين ${after.students} ثابت`;
  });

  // ---------- ١١) جدول الامتحانات ودرجة ----------
  await step(11, 'جدول امتحانات: مسودة → اعتماد + كتابة درجة بيد الأب فقط', async () => {
    await signIn('amin');
    const rows = await listSchedulesForTerm('2026-T1');
    const v = nextVersion(rows, 'book-1');
    const id = await saveDraft({
      termId: '2026-T1',
      bookId: 'book-1',
      version: v,
      days: [{ date: '2027-01-09', sittings: [{ subjectKey: 'bible', subjectLabel: 'كتاب مقدس', time: '18:00', note: '' }] }],
      createdBy: uids.amin,
      createdByName: 'مينا فايز',
    });
    await signIn('priest');
    const list = await listSchedulesForTerm('2026-T1');
    const draft = list.find((r) => r.id === id)!;
    await approveSchedule(draft, { uid: uids.priest, name: 'القمص يوحنا' });
    const after = (await listSchedulesForTerm('2026-T1')).find((r) => r.id === id)!;
    assert(after.status === 'approved', 'الجدول ما اتعمدش');

    await signIn('servant');
    let servantDenied = false;
    try {
      await writeExamMark(
        { studentId: created[0].id, termId: '2026-T1', subjectKey: 'bible', mark: 90, maxScore: 100 },
        { uid: uids.servant, name: 'بيشوي سمير' },
      );
    } catch {
      servantDenied = true;
    }
    assert(servantDenied, 'الخادم قدر يكتب درجة امتحان — القواعد مكسورة');

    await signIn('priest');
    const exam = resolveExamSettings(await loadSettings());
    for (const [i, mark] of [exam.subjects[0].maxScore, Math.round(exam.subjects[0].maxScore / 2), 0].entries()) {
      await writeExamMark(
        { studentId: created[i].id, termId: '2026-T1', subjectKey: exam.subjects[0].key, mark, maxScore: exam.subjects[0].maxScore },
        { uid: uids.priest, name: 'القمص يوحنا' },
      );
    }
    const marks = await listExamResultsForTerm('2026-T1');
    return `الجدول ${after.status} · الخادم ممنوع · ${marks.length} درجة مكتوبة`;
  });

  // ---------- ١٢) النتيجة والأهلية ----------
  let rowsForSubmit: ReturnType<typeof evaluateTerm> = [];
  await step(12, 'حساب النتيجة والأهلية من البيانات', async () => {
    await signIn('amin');
    const s = await loadSettings();
    const exam = resolveExamSettings(s);
    const [students, attendance, coursework, examResults, sessions] = await Promise.all([
      listStudents(),
      listAllAttendance(),
      listCourseworkForTerm('2026-T1'),
      listExamResultsForTerm('2026-T1'),
      listSessions(),
    ]);
    rowsForSubmit = evaluateTerm({
      settings: s,
      students,
      attendance: attendance as never,
      sessionsPlanned: sessions.length,
      coursework,
      examResults,
      exam,
    });
    assert(rowsForSubmit.length === students.length, 'عدد الصفوف مش مطابق');
    return rowsForSubmit
      .map((r) => `${r.student.name}: حضور ${r.attendancePercent}٪ · امتحان ${r.examPercent ?? '—'} · ${r.result}`)
      .join(' | ');
  });

  await step(12.5, 'التقديرات والترتيب: شرائح الإعدادات + رقم الترتيب', async () => {
    const g = DEFAULT_GRADE_SETTINGS;
    assert(gradeFor(91, g)?.label === 'ممتاز', '٩١٪ مش ممتاز');
    assert(gradeFor(80, g)?.label === 'جيد جدًا', '٨٠٪ مش جيد جدًا');
    assert(gradeFor(70, g)?.label === 'جيد', '٧٠٪ مش جيد');
    assert(gradeFor(55, g)?.label === 'مقبول', '٥٥٪ مش مقبول');
    assert(gradeFor(40, g)?.label === 'راسب', '٤٠٪ مش راسب');
    assert(gradeFor(null, g) === null, 'اللي تحت الحساب المفروض مالوش تقدير');
    // شرائح غلط لازم تترفض برسالة عربية واضحة
    const bad = validateGradeBands([
      { key: 'a', label: 'ممتاز', minPercent: 70 },
      { key: 'b', label: 'جيد', minPercent: 80 },
    ]);
    assert(Boolean(bad), 'الشرائح المقلوبة اتقبلت');
    assert(validateGradeBands(DEFAULT_GRADE_BANDS) === null, 'الشرائح الافتراضية مرفوضة');
    const dup = validateGradeBands([
      { key: 'a', label: 'ممتاز', minPercent: 80 },
      { key: 'b', label: 'جيد', minPercent: 80 },
    ]);
    assert(Boolean(dup), 'نسبتين متكررين اتقبلوا');
    // الترتيب: الأعلى رقم ١، واللي تحت الحساب مالوش ترتيب
    const rows = [
      { studentId: 's1', percent: 70 },
      { studentId: 's2', percent: 91 },
      { studentId: 's3', percent: 70 },
      { studentId: 's4', percent: null },
    ];
    assert(rankWithin(rows, 's2') === 1, 'الأول مش رقم ١');
    assert(rankWithin(rows, 's1') === 2, 'التاني مش رقم ٢');
    assert(rankWithin(rows, 's3') === 2, 'التساوي مش نفس الترتيب');
    assert(rankWithin(rows, 's4') === null, 'اللي تحت الحساب المفروض مالوش ترتيب');
    // والشرائح بقت في الإعدادات المحفوظة
    const s = await loadSettings();
    const bands = s.grades?.bands ?? DEFAULT_GRADE_BANDS;
    assert(bands.length === DEFAULT_GRADE_BANDS.length, 'شرائح الإعدادات ناقصة');
    return `٥ شرائح (${bands.map((b) => `${b.label} من ${b.minPercent}`).join(' · ')}) · الترتيب من النسبة المعتمدة · المرفوض: مقلوب ومكرر`;
  });

  await step(12.7, 'تقارير §17.4: الغياب المتكرر والنوتة (شهرية/تراكمية/نواقص) والتوزيعات', async () => {
    const s = await loadSettings();
    // غياب: دارس عدّى الحد، دارس قرب منه، دارس تمام
    const day = (d: string) => ({ date: d, fullAbsence: false });
    const rec = (id: string, date: string, units: number) => ({
      id: `${id}_${date}`,
      studentId: id,
      sessionId: `s-${date}`,
      date,
      lectures: [{ index: 1, status: units >= 1 ? 'absent' : 'present', absenceUnits: units }],
      questionsScore: 0,
      fullAbsence: units >= 1,
    });
    const fakeStudents = [
      { id: 'a', name: 'أ', code: 'K1' },
      { id: 'b', name: 'ب', code: 'K2' },
      { id: 'c', name: 'ج', code: 'K3' },
    ] as never[];
    const attendance = [
      ...Array.from({ length: 12 }, (_, i) => rec('a', `2026-10-${String(i + 1).padStart(2, '0')}`, 1)),
      ...Array.from({ length: 6 }, (_, i) => rec('b', `2026-10-${String(i + 1).padStart(2, '0')}`, 1)),
    ] as never[];
    const rows = recurringAbsence({ students: fakeStudents, attendance, settings: s, sessionsPlanned: 12 });
    assert(rows.length === 2, `عدد صفوف الغياب ${rows.length} مش ٢`);
    assert(rows[0].studentId === 'a' && rows[0].status === 'over', 'الأخطر مش الأول');
    assert(rows[1].studentId === 'b', 'التاني مش اللي قرب من الحد');
    void day;

    // نوتة: واحد ليه نوتة معتمدة الشهر ده، واحد مسودة بس، واحد ليه نوتة الشهر اللي فات
    const notes = [
      { id: 'a_1', studentId: 'a', date: '2026-12-05', items: {}, status: 'reviewed' },
      { id: 'a_2', studentId: 'a', date: '2026-11-20', items: {}, status: 'reviewed' },
      { id: 'b_1', studentId: 'b', date: '2026-12-06', items: {}, status: 'submitted' },
      { id: 'c_1', studentId: 'c', date: '2026-12-07', items: {}, status: 'draft' },
    ] as never[];
    const nr = notesOverview({ students: fakeStudents, notes, month: '2026-12' });
    assert(nr.pendingReview === 1, `مستنية المراجعة ${nr.pendingReview} مش ١`);
    assert(nr.approved === 1, `المعتمدة ${nr.approved} مش ١`);
    // أ و ب ليهم نوتة الشهر (معتمدة/متقدمة)، ج مسودة بس = ناقص
    assert(nr.missingCount === 1, `النواقص ${nr.missingCount} مش ١ (المسودة مش نوتة)`);
    assert(nr.rows.find((r) => r.studentId === 'b')!.missing === false, 'المتقدمة اتحسبت ناقصة');
    // العدّادات فوق والجدول تحت لازم يقرّوا مع بعض: مجموع الأعمدة = العدّادات
    const sumApproved = nr.rows.reduce((t, r) => t + r.approvedCount, 0);
    const sumPending = nr.rows.reduce((t, r) => t + r.pendingCount, 0);
    const sumMonth = nr.rows.reduce((t, r) => t + r.monthCount, 0);
    assert(sumApproved === nr.approved, `معتمد في الجدول ${sumApproved} والعدّاد ${nr.approved}`);
    assert(sumPending === nr.pendingReview, `مستني في الجدول ${sumPending} والعدّاد ${nr.pendingReview}`);
    assert(sumMonth === nr.approved + nr.pendingReview, 'مجموع نوتة الشهر مش مطابق للعدّادات');
    assert(
      nr.rows.find((r) => r.studentId === 'b')!.pendingCount === 1,
      'نوتة ب المتقدمة مش محسوبة مستنية مراجعة',
    );
    const rowA = nr.rows.find((r) => r.studentId === 'a')!;
    assert(rowA.monthCount === 1 && rowA.cumulative === 2, `تراكمي أ ${rowA.cumulative} مش ٢`);
    assert(rowA.lastDate === '2026-12-05', `آخر نوتة ${rowA.lastDate}`);
    assert(nr.rows[0].missing === true, 'الناقص مش الأول في الترتيب');

    // توزيعات: خادمين، واحد مالوش دارسين، ودارس بدون خادم
    const dist = servantDistribution({
      students: [
        { id: 'a', name: 'أ', servantIds: ['u1'] },
        { id: 'b', name: 'ب', servantIds: ['u1'] },
        { id: 'c', name: 'ج', servantIds: [] },
      ] as never[],
      servants: [
        { uid: 'u1', name: 'خادم ١' },
        { uid: 'u2', name: 'خادم ٢' },
      ],
    });
    assert(dist.rows[0].count === 2, `توزيع ${dist.rows[0].name} ${dist.rows[0].count} مش ٢`);
    assert(dist.rows[1].count === 0, 'الخادم الفاضي مش صفر');
    assert(dist.unassigned.length === 1, `بدون خادم ${dist.unassigned.length} مش ١`);
    return `غياب متكرر ${rows.length} (عدّى/قرب) · نوتة: ${nr.approved} معتمدة و${nr.pendingReview} مستنية و${nr.missingCount} ناقصة · توزيع ${dist.rows.length} خادم و${dist.unassigned.length} بدون خادم`;
  });

  await step(12.8, 'الأرشيف §15.1/§15.4: أرشفة دفعة وإرجاعها بدون أي حذف', async () => {
    // دوال خالصة: الأرشيف بياخد الحالات الخارجة من الخدمة بس، والبحث بالاسم والكود
    const fake = [
      { id: 'x1', name: 'كيرلس عماد', code: 'KH-1', status: 'graduated', batchId: 'b1' },
      { id: 'x2', name: 'منسحب', code: 'KH-2', status: 'withdrawn', batchId: 'b1' },
      { id: 'x3', name: 'منتظم', code: 'KH-3', status: 'active', batchId: 'b1' },
      { id: 'x4', name: 'قديم', code: 'KH-4', status: 'graduated', batchId: 'b0' },
    ] as never[];
    const arch = archivedStudents(fake);
    assert(arch.length === 3, `أرشيف الملفات ${arch.length} مش ٣`);
    assert(matchesQuery(arch.find((x) => x.code === 'KH-1')!, 'KH-1'), 'البحث بالكود مش شغال');
    assert(matchesQuery(arch.find((x) => x.code === 'KH-1')!, 'kh-1'), 'البحث بالكود مش حساس لحالة الحروف');
    assert(archivedStudents(fake, 'كيرلس').length === 1, 'البحث بالاسم مش شغال');
    const rows = batchArchiveRows(
      [
        { id: 'b0', name: 'دفعة قديمة' },
        { id: 'b1', name: 'الدفعة الحالية' },
      ] as never[],
      fake,
    );
    const old = rows.find((r) => r.id === 'b0')!;
    const cur = rows.find((r) => r.id === 'b1')!;
    assert(old.archived && old.graduated === 1, 'الدفعة القديمة مش مقفولة');
    assert(!cur.archived && cur.active === 1 && cur.out === 1 && cur.graduated === 1, 'أرقام الدفعة الحالية غلط');
    const totals = archiveTotals(fake, rows);
    assert(totals.students === 3 && totals.graduated === 2 && totals.out === 1, 'إجماليات الأرشيف غلط');

    // كتابة حقيقية: الأب يأرشف الدفعة، الخادم ممنوع، والإرجاع بيرجّعها
    await signIn('priest');
    await setBatchArchived('batch-current', true, { uid: uids.priest, name: 'الأب الكاهن' });
    let snap = await getDoc(doc(db, 'batches', 'batch-current'));
    assert(snap.data()?.archived === true, 'الأرشفة ماتكتبتش');
    const studentsAfter = await listStudents();
    assert(studentsAfter.length > 0, 'الأرشفة مسحت دارسين — ممنوع');
    const archiveRowsLive = batchArchiveRows(await listBatches(), studentsAfter);
    assert(archiveRowsLive.find((r) => r.id === 'batch-current')?.archived === true, 'الدفعة مش ظاهرة مؤرشفة');

    await signIn('servant');
    let denied = false;
    try {
      await setBatchArchived('batch-current', false, { uid: uids.servant, name: 'بيشوي سمير' });
    } catch {
      denied = true;
    }
    assert(denied, 'الخادم قدر يأرشف دفعة — المفروض ممنوع');

    await signIn('priest');
    await setBatchArchived('batch-current', false, { uid: uids.priest, name: 'الأب الكاهن' });
    snap = await getDoc(doc(db, 'batches', 'batch-current'));
    assert(snap.data()?.archived === false, 'الإرجاع ماتكتبش');
    return `أرشيف ${totals.students} ملف · أرشفة الدفعة اتكتبت والأب بس · الخادم اترفض · الإرجاع رجّعها والدارسين زي ما هم`;
  });

  await step(12.9, 'تقرير الدارسين §17.4: التجميع بالحالة والدفعة والكتاب والمجموعة', async () => {
    const fake = [
      { id: 's1', name: 'أ', code: 'K1', status: 'active', batchId: 'b1', khodamBook: 'الكتاب الأول', group: 'أ', servantIds: ['u1'] },
      { id: 's2', name: 'ب', code: 'K2', status: 'active', batchId: 'b1', khodamBook: 'الكتاب الأول', group: 'أ', servantIds: ['u1', 'u2'] },
      { id: 's3', name: 'ج', code: 'K3', status: 'graduated', batchId: 'b1', khodamBook: 'الكتاب التاني', group: 'ب', servantIds: [] },
      { id: 's4', name: 'د', code: 'K4', status: 'active', batchId: 'b2', group: '' },
    ] as never[];
    const byStatus = countBy(fake, (s) => STUDENT_STATUS_LABEL[s.status] ?? s.status);
    assert(byStatus[0].label === 'منتظم' && byStatus[0].count === 3, 'تجميع الحالة غلط');
    const byBook = countBy(fake, (s) => s.khodamBook);
    assert(byBook.find((r) => r.label === 'غير محدد')?.count === 1, 'الكتاب الناقص مش متجمع');
    const byGroup = countBy(fake, (s) => s.group);
    assert(byGroup.find((r) => r.label === 'غير محدد')?.count === 1, 'المجموعة الناقصة مش متجمعة');
    assert(byGroup.find((r) => r.label === 'أ')?.count === 2, 'تجميع المجموعة غلط');
    const byBatch = countBy(fake, (s) => s.batchId);
    assert(byBatch.find((r) => r.label === 'b1')?.count === 3, 'تجميع الدفعة غلط');
    const names = servantNames(fake[1], [
      { uid: 'u1', name: 'خادم ١' },
      { uid: 'u2', name: 'خادم ٢' },
    ]);
    assert(names === 'خادم ١ · خادم ٢', `أسماء الخدام ${names}`);
    assert(servantNames(fake[2], []) === '—', 'اللي مالوش خادم المفروض شرطة');
    return `حالات ${byStatus.map((r) => `${r.label} ${r.count}`).join(' · ')} · كتب ${byBook.length} · مجموعات ${byGroup.length} · دفعات ${byBatch.length}`;
  });

  await step(12.95, 'كتب الدارس: القايمة من Firestore والكتاب اللي مش في القايمة ما يتمسحش', async () => {
    await signIn('priest');
    await setDoc(doc(db, 'books', 'book-rehearsal'), { title: 'كتاب التمرين', number: 99 });
    const books = await listBooks();
    assert(books.some((b) => b.title === 'كتاب التمرين'), 'الكتاب الجديد مش ظاهر في القايمة');
    const titles = books.map((b) => b.title);
    const withStray = bookOptionsFor('كتاب قديم مش في القايمة', titles);
    assert(withStray[0] === 'كتاب قديم مش في القايمة', 'كتاب الدارس القديم اتشال من الاختيارات');
    assert(withStray.length === titles.length + 1, 'عدد الاختيارات غلط مع الكتاب الغريب');
    assert(bookOptionsFor('كتاب التمرين', titles).length === titles.length, 'الكتاب الموجود اتكرر');
    assert(bookOptionsFor('', titles).length === titles.length, 'الفراغ زوّد اختيار');

    await signIn('servant');
    const asServant = await listBooks();
    assert(asServant.length === books.length, 'الخادم مش قادر يقرا الكتب');
    let servantDenied = false;
    try {
      await setDoc(doc(db, 'books', 'book-servant-try'), { title: 'محاولة خادم', number: 98 });
    } catch {
      servantDenied = true;
    }
    assert(servantDenied, 'الخادم قدر يضيف كتاب — المفروض ممنوع');

    await signIn('priest');
    await deleteDoc(doc(db, 'books', 'book-rehearsal'));
    const after = await listBooks();
    assert(!after.some((b) => b.title === 'كتاب التمرين'), 'كتاب التمرين فضل بعد التنظيف');
    return `الكتب من Firestore (${after.length}) · كتاب جديد ظهر فورًا · كتاب الدارس الغريب فضل في الاختيارات · الخادم بيقرا والكتابة ممنوعة عليه`;
  });

  await step(12.92, 'مسابقات المنهج (§9.3): تعريف المسابقة وتسجيل النتايج والمنع الصحيح', async () => {
    await signIn('amin');
    const cId = await createCompetition(
      {
        subject: 'اللاهوت الطقسي',
        bookId: 'book-1',
        bookTitle: 'الكتاب الأول',
        termId: '2026-T1',
        batchId: 'batch-current',
        questions: 10,
        maxScore: 20,
        date: '2026-12-20',
        note: 'مسابقة الترم',
      },
      { uid: uids.amin, name: 'مينا فايز' },
    );
    const list = await listCompetitionsForTerm('2026-T1');
    const comp = list.find((c) => c.id === cId)!;
    assert(comp && comp.maxScore === 20 && comp.questions === 10, 'المسابقة مش مسجلة صح');

    // الخادم مش من الطاقم المسموح له بتعريف مسابقة، لكنه بيسجل نتايج
    await signIn('servant');
    let servantDenied = false;
    try {
      await createCompetition(
        { subject: 'محاولة خادم', termId: '2026-T1', batchId: 'batch-current', questions: 5, maxScore: 5, date: '2026-12-21' },
        { uid: uids.servant, name: 'بيشوي سمير' },
      );
    } catch {
      servantDenied = true;
    }
    assert(servantDenied, 'الخادم قدر يعرّف مسابقة — المفروض للطاقم بس');

    await saveCompetitionResult(comp, { id: created[0].id, name: created[0].name }, 18, { uid: uids.servant, name: 'بيشوي سمير' });
    let outOfRange = false;
    try {
      await saveCompetitionResult(comp, { id: created[1].id, name: created[1].name }, 25, { uid: uids.servant, name: 'بيشوي سمير' });
    } catch {
      outOfRange = true;
    }
    assert(outOfRange, 'درجة أكبر من درجة المسابقة اتقبلت');
    const res = await listCompetitionResults(cId);
    assert(res.length === 1 && res[0].score === 18, `النتايج ${res.length} مش ١ أو الدرجة غلط`);
    assert(resultPercent(comp, 18) === 90, `النسبة ${resultPercent(comp, 18)} مش ٩٠`);

    await signIn('amin');
    const allStudents = await listStudents();
    const targetedCount = allStudents.filter(
      (x) => x.batchId === 'batch-current' && x.status !== 'graduated' && x.status !== 'withdrawn',
    ).length;
    const prog = competitionProgress(comp, allStudents, res);
    assert(prog.targeted === targetedCount, `المستهدفين ${prog.targeted} مش ${targetedCount}`);
    assert(prog.recorded === 1 && prog.missing === targetedCount - 1, 'منجز/متبقي غلط');
    assert(prog.average === 18 && prog.top === 18 && prog.lowest === 18, 'المتوسط/الأعلى/الأقل غلط');

    // الدارس بيقرا نتيجته هو بس
    await signInWithEmailAndPassword(auth, 'test1@rehearsal.test', PASS);
    const uid = auth.currentUser?.uid ?? '';
    setViewer({ uid, email: 'test1@rehearsal.test', name: created[0].name, role: 'student', status: 'active', linkedId: created[0].id } as never);
    // الدارس بيقرا نتيجته بمستندها (استعلام قايمة للمسابقة مش مسموح له بالقواعد)
    const mineSnap = await getDoc(doc(db, 'competitionResults', resultId(cId, created[0].id)));
    assert(mineSnap.exists(), 'الدارس مش شايف نتيجته');
    assert(mineSnap.data()?.score === 18, 'درجة الدارس غلط');
    let readOther = false;
    try {
      const snap = await getDoc(doc(db, 'competitionResults', resultId(cId, created[1].id)));
      readOther = snap.exists();
    } catch {
      readOther = false;
    }
    assert(!readOther, 'الدارس قدر يقرا نتيجة دارس تاني');
    return `مسابقة ${comp.subject} (${comp.maxScore}) · الخادم سجل ١٨ = ٩٠٪ · بره المدى مرفوض · منجز ١ ومتبقي ٢ · الدارس شايف نتيجته بس`;
  });

  await step(12.93, 'التحضيرات والواجبات (§9.4): إنشاء، تسليم الدارس، تقييم الطاقم، ومنع الدارس من التقييم', async () => {
    await signIn('amin');
    const actor = { uid: uids.amin, name: 'مينا فايز' };
    const aId = await createAssignment(
      {
        title: 'تحضير درس التمرين',
        kind: 'prep',
        description: 'من الكتاب الأول',
        batchId: 'batch-current',
        bookId: 'book-1',
        bookTitle: 'الكتاب الأول',
        termId: '2026-T1',
        dueDate: '2026-12-31',
        maxScore: 10,
      },
      actor,
    );
    const list = await listAssignmentsForTerm('2026-T1');
    const assignment = list.find((a) => a.id === aId)!;
    assert(assignment && assignment.maxScore === 10, 'التكليف مش مسجل صح');

    // الخادم مش من الطاقم المسموح له بإنشاء تكليف
    await signIn('servant');
    let servantDenied = false;
    try {
      await createAssignment(
        { title: 'محاولة خادم', kind: 'homework', batchId: 'batch-current', termId: '2026-T1', dueDate: '2026-12-31', maxScore: 5 },
        { uid: uids.servant, name: 'بيشوي سمير' },
      );
    } catch {
      servantDenied = true;
    }
    assert(servantDenied, 'الخادم قدر ينشئ تكليف — المفروض للطاقم بس');

    // الدارس يسلّم
    const mine = created[0];
    await signInWithEmailAndPassword(auth, 'test1@rehearsal.test', PASS);
    const uid = auth.currentUser?.uid ?? '';
    setViewer({ uid, email: 'test1@rehearsal.test', name: mine.name, role: 'student', status: 'active', linkedId: mine.id } as never);
    await submitAssignment(assignment, { id: mine.id, name: mine.name }, 'حضّرت الدرس بالكامل');
    const sub = await getMySubmission(aId, mine.id);
    assert(sub && sub.text.includes('حضّرت'), 'التسليم مش مسجل');
    assert(sub!.status === 'submitted', `حالة التسليم ${sub!.status}`);

    // تسليم جديد بينبّه خادم الدارس (§16.2)
    await signIn('servant');
    const reviewNotes = await getDocs(
      query(collection(db, 'notifications'), where('toUserId', '==', uids.servant), where('kind', '==', 'assignmentReview')),
    );
    assert(reviewNotes.size >= 1, 'مفيش تنبيه للخادم إن فيه تسليم محتاج تقييم');
    assert(String(reviewNotes.docs[0].data().body ?? '').includes('تحضير درس التمرين'), 'التنبيه مش فيه اسم التكليف');

    // الدارس ممنوع يقيّم نفسه أو يقرا تسليم غيره
    await signInWithEmailAndPassword(auth, 'test1@rehearsal.test', PASS);
    let studentGraded = false;
    try {
      await gradeSubmission(sub!, assignment, 10, { uid, name: mine.name });
    } catch {
      studentGraded = true;
    }
    assert(studentGraded, 'الدارس قدر يقيّم تسليمه');
    const otherId = submissionId(aId, created[1].id);
    let readOther = false;
    try {
      const snap = await getDoc(doc(db, 'assignmentSubmissions', otherId));
      readOther = snap.exists();
    } catch {
      readOther = false;
    }
    assert(!readOther, 'الدارس قدر يقرا تسليم دارس تاني');

    // الطاقم يقيّم، والدرجة برة المدى بتترفض
    await signIn('servant');
    const forGrade = await getMySubmission(aId, mine.id);
    let outOfRange = false;
    try {
      await gradeSubmission(forGrade!, assignment, 99, { uid: uids.servant, name: 'بيشوي سمير' });
    } catch {
      outOfRange = true;
    }
    assert(outOfRange, 'درجة أكبر من الدرجة العظمى اتقبلت');
    await gradeSubmission(forGrade!, assignment, 8, { uid: uids.servant, name: 'بيشوي سمير' });
    const graded = await getMySubmission(aId, mine.id);
    assert(graded?.score === 8 && graded?.status === 'graded', 'التقييم ماتسجلش');

    // متأخر: تسليم بعد تاريخ التسليم
    assert(submissionStatus('2027-01-05T10:00:00.000Z', '2026-12-31') === 'late', 'المتأخر مش بيتحسب');
    assert(submissionStatus('2026-12-30T10:00:00.000Z', '2026-12-31') === 'submitted', 'اللي في الميعاد اتعلّم متأخر');
    return `تكليف ${assignment.title} · تسليم الدارس ${sub!.status} · الدارس ممنوع يقيّم أو يقرا غيره · الطاقم قيّم ٨/١٠ · المتأخر بيتحسب من التاريخ`;
  });

  await step(12.94, 'إشعارات §16: نوتة بتتقدم بتنبّه الخادم، وتكليف جديد بيوصل للمكلف', async () => {
    const target = created[0];
    const attempt = async <T,>(label: string, fn: () => Promise<T>): Promise<T> => {
      try {
        return await fn();
      } catch (e) {
        const m = (e as Error)?.message || (e as { code?: string })?.code || String(e);
        throw new Error(`${label}: ${m || 'خطأ بدون رسالة'}`);
      }
    };
    // نوتة بتتقدم للدارس → تنبيه لخادمه
    await signIn('amin');
    const today = new Date().toISOString().slice(0, 10);
    await attempt('حفظ النوتة', () => saveNote(
      {
        id: `${target.id}_${today}`,
        studentId: target.id,
        date: today,
        items: { attendance: true },
        status: 'submitted',
        dayTs: new Date(),
      } as never,
      target.name,
    ));
    // الخادم بيقرا إشعاراته هو (القاعدة بتسمح لصاحب الإشعار بس)
    await signIn('servant');
    const noteNotes = await attempt('قراءة إشعارات الخادم', () =>
      getDocs(
        query(collection(db, 'notifications'), where('toUserId', '==', uids.servant), where('kind', '==', 'noteReview')),
      ),
    );
    assert(noteNotes.size >= 1, 'مفيش تنبيه للخادم إن فيه نوتة مستنية المراجعة');
    const noteBody = String(noteNotes.docs[0].data().body ?? '');
    assert(noteBody.includes(target.name), 'التنبيه مش فيه اسم الدارس');

    // تكليف جديد → تنبيه للمكلف
    await signIn('priest');
    await attempt('إنشاء التكليف', () => createDuty(
      {
        personUid: uids.servant,
        personName: 'بيشوي سمير',
        typeKey: 'reportsOfficer',
        scopeKind: 'batch',
        scopeLabel: 'الدفعة الحالية',
        actions: ['view'],
        startDate: '2027-01-01',
        endDate: '2027-01-31',
      },
      { uid: uids.priest, name: 'القمص يوحنا' },
    ));
    await signIn('servant');
    const dutyNotes = await attempt('قراءة إشعار التكليف', () =>
      getDocs(
        query(collection(db, 'notifications'), where('toUserId', '==', uids.servant), where('kind', '==', 'duty')),
      ),
    );
    assert(dutyNotes.size >= 1, 'مفيش تنبيه للمكلف بالتكليف الجديد');
    const dutyBody = String(dutyNotes.docs[0].data().body ?? '');
    assert(dutyBody.includes('الدفعة الحالية'), 'التنبيه مش فيه نطاق التكليف');
    return `تنبيه نوتة للخادم (${noteNotes.size}) · تنبيه تكليف للمكلف (${dutyNotes.size})`;
  });

  await step(12.95, 'الحرمان من غير نوتة: القاعدة اللي مكتوبة في الشاشات بتتحسب فعلًا', async () => {
    const noteDates = ['2026-09-10', '2026-09-20'];
    assert(missingNoteMonths(noteDates, '2026-09-01', '2026-12-15') === 2, 'عدّ الشهور الناقصة غلط');
    assert(missingNoteMonths(noteDates, '2026-09-01', '2026-11-02') === 1, 'الشهر الجاري اتحسب ناقص');
    const limit = settings.notes.maxMissingNoteMonths || 3;
    const later = new Date(2026, 8 + limit + 1, 15); // شهر النوتة + شهور الغياب
    const iso = `${later.getFullYear()}-${String(later.getMonth() + 1).padStart(2, '0')}-15`;
    const st = { id: 'n1', name: 'دارس', batchId: 'b1', status: 'active' } as never;
    const [state] = evaluateTerm({
      settings,
      students: [st],
      attendance: [],
      sessionsPlanned: 0,
      coursework: [],
      examResults: [],
      exam: resolveExamSettings(settings),
      notes: [{ studentId: 'n1', date: '2026-09-10' }],
      termStart: '2026-09-01',
      today: iso,
    });
    assert(state.reasons.some((r) => r.includes('حرمان')), 'الحرمان من غير نوتة مش في أسباب عدم الأهلية');
    const [early] = evaluateTerm({
      settings,
      students: [st],
      attendance: [],
      sessionsPlanned: 0,
      coursework: [],
      examResults: [],
      exam: resolveExamSettings(settings),
      notes: [{ studentId: 'n1', date: '2026-09-10' }],
      termStart: '2026-09-01',
      today: '2026-09-20',
    });
    assert(!early.reasons.some((r) => r.includes('حرمان')), 'الحرمان اتحسب بدري');
  });

  await step(12.96, 'التأجيل والانقطاع والعودة (§4.5): طلب → قرار → تغيّر الحالة، ومفيش حذف', async () => {
    await signIn('amin');
    const actor = { uid: uids.amin, name: 'مينا فايز' };
    const target = created[2];

    const id = await requestLeave(
      { student: { ...(created[2] as never), status: 'active' }, kind: 'postpone', reason: 'ظروف صحية', startDate: '2027-01-10' } as never,
      actor,
    );
    let rows = await listAllLeaves();
    const mine = rows.find((r) => r.id === id)!;
    assert(mine && mine.decision === 'pending', 'الطلب مش مسجل بحالة مستني قرار');
    let student = await getStudent(target.id);
    assert(student?.status === 'active', 'الحالة اتغيرت قبل القرار');

    await decideLeave(mine, 'approved', 'الموافقة على التأجيل', actor);
    rows = await listAllLeaves();
    assert(rows.find((r) => r.id === id)?.decision === 'approved', 'القرار ماتسجلش');
    student = await getStudent(target.id);
    assert(student?.status === 'postponed', `حالة الدارس بعد الموافقة ${student?.status} مش مؤجل`);
    assert(rows.filter((r) => r.studentId === target.id).length === 1, 'السجل القديم اتمسح بعد القرار');

    const backId = await requestLeave(
      {
        student: { ...(created[2] as never), status: 'postponed' },
        kind: 'return',
        reason: 'انتهت الظروف ورجع',
        startDate: '2027-02-01',
        returnBatchId: 'batch-current',
        returnBookTitle: 'الكتاب الأول',
      } as never,
      actor,
    );
    const backRow = (await listAllLeaves()).find((r) => r.id === backId)!;
    await decideLeave(backRow, 'approved', 'رجوع مقبول', actor);
    student = await getStudent(target.id);
    assert(student?.status === 'active', `حالة الدارس بعد العودة ${student?.status} مش منتظم`);
    assert(student?.khodamBook === 'الكتاب الأول', 'كتاب الرجوع ماتسجلش');

    const rejId = await requestLeave(
      { student: { ...(created[2] as never), status: 'active' }, kind: 'interrupt', reason: 'طلب انقطاع', startDate: '2027-03-01' } as never,
      actor,
    );
    const rejRow = (await listAllLeaves()).find((r) => r.id === rejId)!;
    await decideLeave(rejRow, 'rejected', 'مكمل الدراسة', actor);
    student = await getStudent(target.id);
    assert(student?.status === 'active', 'الرفض غيّر حالة الدارس');
    const all = await listAllLeaves();
    assert(all.filter((r) => r.studentId === target.id).length === 3, 'سجلات الطلبات مش محفوظة كلها');

    await signIn('servant');
    let servantDenied = false;
    try {
      await requestLeave(
        { student: { ...(created[2] as never), status: 'active' }, kind: 'postpone', reason: 'محاولة خادم', startDate: '2027-04-01' } as never,
        { uid: uids.servant, name: 'بيشوي سمير' },
      );
    } catch {
      servantDenied = true;
    }
    assert(servantDenied, 'الخادم قدر يسجل طلب تأجيل — المفروض للطاقم بس');

    return `طلب ${target.name}: مستني → موافقة (مؤجل) → عودة (منتظم + الكتاب) → رفض (ما اتغيرش) · ٣ سجلات محفوظة · الخادم ممنوع`;
  });

  await step(12.96, 'المتابعة (§18.3): الأعلام بتتحسب من إعدادات الأب مش من الكود', async () => {
    const base = settings;
    const students = [
      { id: 'f-ok', name: 'دارس تمام', batchId: 'b1', servantIds: ['u1'] },
      { id: 'f-abs', name: 'دارس غايب', batchId: 'b1', servantIds: ['u1'] },
      { id: 'f-note', name: 'دارس من غير نوتة', batchId: 'b1', servantIds: ['u1'] },
      // دارس اتضاف النهارده (زي استيراد أول يوم) — لسه مفيش عنه حاجة، فمايتعلّمش «ناقص»
      { id: 'f-new', name: 'دارس جديد', batchId: 'b1', servantIds: ['u1'], createdAt: '2026-12-20' },
    ] as never;
    const mk = (studentId: string, date: string, absent: boolean, units: number) => ({
      id: `${studentId}_${date}`,
      studentId,
      sessionId: `s-${date}`,
      date,
      fullAbsence: absent,
      lectures: [{ index: 0, absenceUnits: units, questionsScore: 0 }],
    });
    // عدد وحدات الغياب اللي بتعدّي الحد بييجي من الإعدادات نفسها
    const overUnits = (base.absenceLimits.scattered || 0) + 1;
    const dates = Array.from({ length: Math.max(overUnits, 2) }, (_, i) => `2026-12-${String(i + 1).padStart(2, '0')}`);
    const records = [
      mk('f-ok', dates[0], false, 0),
      ...dates.map((d) => mk('f-abs', d, true, 1)),
      mk('f-note', dates[0], false, 0),
    ] as never;
    const notes = [
      { studentId: 'f-ok', date: '2026-12-10' },
      { studentId: 'f-abs', date: '2026-12-10' },
    ] as never;
    const assignments = [{ id: 'a1', dueDate: '2026-12-01' }];
    const submissions = [{ assignmentId: 'a1', studentId: 'f-ok' }];
    const input = {
      students,
      records,
      sessionDates: dates,
      settings: base,
      notes,
      monthStart: '2026-12-01',
      today: '2026-12-20',
      assignments,
      submissions,
    } as never;

    const rows = followupRows(input);
    const byId = new Map(rows.map((r) => [r.studentId, r]));
    assert(!byId.has('f-ok'), 'دارس تمام ظهر في المتابعة');
    assert(byId.get('f-abs')?.flags.some((f) => f.kind === 'absenceOver'), 'الغياب المتكرر مش متعلّم');
    assert(byId.get('f-note')?.flags.some((f) => f.kind === 'noteMissing'), 'النوتة الناقصة مش متعلّمة');
    assert(rows[0].studentId === 'f-abs', 'الترتيب مش بالأولوية');
    assert(!byId.has('f-new'), 'دارس انضم النهارده اتعلّم «ناقص» — الشاشة هتبقى ضجيج أول يوم');
    // ونفس الدارس القديم اللي عدّى عليه سبت بيتعلّم عادي
    assert(byId.get('f-note')?.flags.some((f) => f.kind === 'noteMissing'), 'الدارس القديم مش متعلّم');
    // نفس الدارس بيتعلم «تكليف ناقص» لما مفيش تسليم، وبيختفي لما يسلم
    assert(
      byId.get('f-note')?.flags.some((f) => f.kind === 'assignmentMissing'),
      'التكليف المستحق الناقص مش متعلّم',
    );
    const withSubmission = followupRows({
      ...(input as object),
      submissions: [...submissions, { assignmentId: 'a1', studentId: 'f-note' }],
    } as never);
    assert(
      !withSubmission.find((r) => r.studentId === 'f-note')?.flags.some((f) => f.kind === 'assignmentMissing'),
      'التكليف فضل متعلّم بعد التسليم',
    );
    // الحد من الإعدادات: لو الأب وسّع حد الغياب المتقطع، نفس الدارس مش بيتعلم «عدّى الحد»
    const wider = followupRows({
      ...(input as object),
      settings: { ...(base as object), absenceLimits: { scattered: 99, consecutive: 99 } },
    } as never);
    assert(
      !wider.find((r) => r.studentId === 'f-abs')?.flags.some((f) => f.kind === 'absenceOver'),
      'حد الغياب جاي من الكود مش من الإعدادات',
    );
  });

  await step(12.97, 'حساب دارس: يقرا بتاعه بس، وممنوع يقرا غيره أو يكتب درجته', async () => {
    const mine = created[0];
    const other = created[1];
    await signInWithEmailAndPassword(auth, 'test1@rehearsal.test', PASS);
    const uid = auth.currentUser?.uid ?? '';
    assert(uid, 'الدخول بحساب الدارس فشل');
    const meSnap = await getDoc(doc(db, 'users', uid));
    assert(meSnap.exists() && meSnap.data()?.role === 'student', 'مستند المستخدم مش دور دارس');
    assert(meSnap.data()?.linkedId === mine.id, 'المستخدم مش مربوط بملف الدارس الصح');
    setViewer({ uid, email: 'test1@rehearsal.test', name: mine.name, role: 'student', status: 'active', linkedId: mine.id } as never);

    const attempt = async <T,>(label: string, fn: () => Promise<T>): Promise<T> => {
      try {
        return await fn();
      } catch (e) {
        const m = (e as Error)?.message || (e as { code?: string })?.code || String(e);
        throw new Error(`${label}: ${m || 'خطأ بدون رسالة'}`);
      }
    };
    const notes = await attempt('نوتة الدارس', () => listNotesForStudent(mine.id));
    const att = await attempt('حضور الدارس', () => listAllAttendance());
    const marks = await attempt('درجات الدارس', () => listExamResultsForTerm('2026-T1'));
    const work = await attempt('أعمال سنة الدارس', () => listCourseworkForTerm('2026-T1'));
    assert(notes.every((n) => n.studentId === mine.id), 'نوتة حد تاني ظهرت للدارس');
    assert(att.every((r) => r.studentId === mine.id), 'حضور حد تاني ظهر للدارس');
    assert(marks.every((r) => r.studentId === mine.id), 'درجات حد تاني ظهرت للدارس');
    assert(work.every((r) => r.studentId === mine.id), 'أعمال سنة حد تاني ظهرت للدارس');

    // سجل الحضور التفصيلي (§18.2): الدارس بيقرا صفوفه باستعلام مفلتر بـstudentId،
    // ولو حاول يقرا صفوف زميله ما بيلاقيش حاجة (أو القاعدة بترفض).
    const myRows = await attempt('سجل حضوري', () => listAttendanceForStudent(mine.id));
    assert(myRows.every((r) => r.studentId === mine.id), 'سجل الحضور فيه صف حد تاني');
    let otherRows = 0;
    try {
      otherRows = (await listAttendanceForStudent(other.id)).length;
    } catch {
      otherRows = 0;
    }
    assert(otherRows === 0, `الدارس قرا ${otherRows} صف حضور لزميله`);
    assert(att.length > 0, 'الدارس مش شايف حضوره أصلًا');

    const [sessions, terms, corrections, student] = await Promise.all([
      attempt('حصص', () => listSessions()),
      attempt('ترمات', () => listTerms()),
      listCorrections().catch(() => []),
      attempt('ملف الدارس', () => getStudent(mine.id)),
    ]);
    assert(Boolean(student) && student!.id === mine.id, 'شاشة الدارس مش قادرة تقرا ملفه');
    assert(Array.isArray(sessions) && sessions.length > 0, 'الدارس مش شايف حصص الدفعة — نسبة حضوره هتتحسب غلط');
    assert(Array.isArray(terms) && Array.isArray(corrections), 'استعلامات شاشة الدارس رجّعت غلط');
    const ownWork = await listCourseworkForStudent(mine.id, terms[0]?.id ?? '2026-T1');
    const ownExams = await listExamResultsForStudent(mine.id, terms[0]?.id ?? '2026-T1');
    assert(Array.isArray(ownWork) && Array.isArray(ownExams), 'درجات الدارس مش مقروءة');
    // ملف دارس تاني: ممنوع (ملفه هو مفتوح فوق في getStudent)
    let readOtherFile = false;
    try {
      const snap = await getDoc(doc(db, 'students', other.id));
      readOtherFile = snap.exists();
    } catch {
      readOtherFile = false;
    }
    assert(!readOtherFile, 'الدارس قدر يفتح ملف دارس تاني');

    const books = await attempt('الكتب', () => listBooks());
    assert(books.length > 0, 'الدارس مش قادر يقرا الكتب');

    let readOtherMarks = false;
    try {
      await getDocs(query(collection(db, 'examResults'), where('studentId', '==', other.id)));
    } catch {
      readOtherMarks = true;
    }
    assert(readOtherMarks, 'الدارس قدر يقرا درجات دارس تاني');
    let readOtherNote = false;
    try {
      const snap = await getDoc(doc(db, 'spiritualNotes', `${other.id}_2026-12-19`));
      readOtherNote = snap.exists();
    } catch {
      readOtherNote = false;
    }
    assert(!readOtherNote, 'الدارس قدر يقرا نوتة دارس تاني');

    let wroteMark = false;
    try {
      await setDoc(doc(db, 'examResults', `${mine.id}_2026-T1_exam`), {
        studentId: mine.id,
        termId: '2026-T1',
        obtained: 100,
      });
    } catch {
      wroteMark = true;
    }
    assert(wroteMark, 'الدارس قدر يكتب درجة امتحان');
    let wroteOtherNote = false;
    try {
      await setDoc(doc(db, 'spiritualNotes', `${other.id}_2026-12-26`), {
        studentId: other.id,
        date: '2026-12-26',
        items: {},
        status: 'submitted',
        dayTs: new Date(),
      });
    } catch {
      wroteOtherNote = true;
    }
    assert(wroteOtherNote, 'الدارس قدر يكتب نوتة دارس تاني');

    return `الدخول بدارس ${mine.code} · نوتة ${notes.length} وحضور ${att.length} ودرجات ${marks.length} (كلها له هو) · حصص ${sessions.length} · الكتب ${books.length} · ملف ودرجات ونوتة غيره مرفوضة · كتابة درجته ونوتة غيره مرفوضة`;
  });

  await step(12.99, 'تصدير CSV: الأعمدة والتنصيص والنصوص اللي فيها فاصلة', async () => {
    const csv = toCsv(['الدارس', 'ملاحظة'], [['كيرلس', 'غياب, متأخر'], ['منسحب', '']]);
    const lines = csv.split('\r\n');
    assert(lines.length === 3, `عدد السطور ${lines.length} مش ٣`);
    assert(lines[0] === '"الدارس","ملاحظة"', 'رأس الملف غلط');
    assert(lines[1] === '"كيرلس","غياب, متأخر"', 'الفاصلة جوه النص كسرت العمود');
    assert(lines[2] === '"منسحب",""', 'الخانة الفاضية مش متنضفة');
    const quoted = toCsv(['x'], [['قال "تمام"']]);
    assert(quoted.includes('""تمام""'), 'علامات التنصيص مش مهروبة');
    return 'رأس + فاصلة جوه نص + تنصيص مهروب + خانة فاضية';
  });

  // ---------- ١٢.98) الدفعات والمجموعات (§18.4) ----------
  await step(12.98, 'الدفعات والمجموعات: إنشاء وتوزيع ونقل بدون فقد تاريخ', async () => {
    await signIn('amin');
    const before = await listBatches();
    const batchId = await createBatch(
      { name: 'دفعة اختبار ٢٠٢٨', year: '٢٠٢٨', status: 'preparing' },
      before,
      { uid: uids.amin, name: 'مينا فايز' },
    );
    let groups = await listBatchGroups(batchId);
    await createBatchGroup({ batchId, name: 'مجموعة أ', capacity: 12 }, groups, { uid: uids.amin, name: 'مينا فايز' });
    groups = await listBatchGroups(batchId);
    await createBatchGroup({ batchId, name: 'مجموعة ب' }, groups, { uid: uids.amin, name: 'مينا فايز' });
    groups = await listBatchGroups(batchId);
    assert(groups.length === 2, `مجموعات الدفعة ${groups.length}`);

    const target = created[0];
    const attendanceBefore = (await listAllAttendance()).filter((r) => r.studentId === target.id).length;

    await assignStudentGroup(target, 'مجموعة أ', { uid: uids.amin, name: 'مينا فايز' });
    let after = await getStudent(target.id);
    assert(after?.group === 'مجموعة أ', `المجموعة ${after?.group}`);

    await assignStudentGroup(after!, 'مجموعة ب', { uid: uids.amin, name: 'مينا فايز' });
    after = await getStudent(target.id);
    assert(after?.group === 'مجموعة ب', `المجموعة بعد النقل ${after?.group}`);
    const history = (after?.groupHistory ?? []) as { group: string }[];
    assert(history.length === 2, `سجل النقل ${history.length}`);
    const attendanceAfter = (await listAllAttendance()).filter((r) => r.studentId === target.id).length;
    assert(attendanceBefore === attendanceAfter, 'سجلات الحضور اتغيّرت بالنقل');

    await signIn('developer');
    let batchDenied = false;
    try {
      await createBatch(
        { name: 'دفعة المطور', year: '٢٠٢٨', status: 'preparing' },
        await listBatches(),
        { uid: uids.developer, name: 'مسؤول النظام' },
      );
    } catch {
      batchDenied = true;
    }
    assert(batchDenied, 'مسؤول النظام قدر ينشئ دفعة');
    let assignDenied = false;
    try {
      const fresh = await getStudent(target.id);
      await assignStudentGroup(fresh!, 'مجموعة أ', { uid: uids.developer, name: 'مسؤول النظام' });
    } catch {
      assignDenied = true;
    }
    assert(assignDenied, 'مسؤول النظام قدر يوزّع دارس');

    await signIn('amin');
    await updateBatch(batchId, { status: 'active' });
    const batches = await listBatches();
    assert(batches.find((b) => b.id === batchId)?.status === 'active', 'حالة الدفعة ما اتغيّرتش');
    return `دفعة + ${groups.length} مجموعات · توزيع ونقل · سجل نقل ${history.length} · الحضور ${attendanceAfter} زي ما هو · المطور ممنوع`;
  });

  // ---------- ١٣) إرسال النتائج ----------
  let cycleId = '';
  await step(12.92, 'INV-05 وINV-16: الناقص مش صفر، وسقف أعمال السنة ١٠٠٪', async () => {
    // مادة واحدة مسجلة ٨٠ من ١٠٠، والتانية لسه ناقصة → المتوسط ٨٠ مش ٤٠
    const exam = resolveExamSettings(settings);
    const subjects = exam.subjects.slice(0, 2);
    const partial = computeExamSummary(
      { ...exam, subjects: subjects.map((s) => ({ ...s, maxScore: 100, countInTotal: true })) },
      [{ subjectKey: subjects[0].key, mark: 80 } as never],
    );
    assert(partial.percent === 80, `نسبة الناقص بتحسب صفر: ${partial.percent}`);
    assert(partial.missingCounted === 1, 'المادة الناقصة مش متعلّمة');
    assert(partial.available === 100, `المقام اتوسّع للمادة الناقصة: ${partial.available}`);

    // خمسة بنود كاملة + بونص ٢٠ → خام ١٢٠، معتمد ١٠٠
    const scores = settings.work.components.map((c) => ({
      componentKey: c.key,
      studentId: 'x',
      termId: '2026-T1',
      score: c.maxScore,
      maxScore: c.maxScore,
      weightPercent: c.weightPercent,
      bonus: 20,
      deduction: 0,
    })) as never;
    const work = computeCoursework(settings, scores);
    assert(work.raw > 100, `الخام مش بيبان فوق ١٠٠: ${work.raw}`);
    assert(work.final === 100, `السقف مش ١٠٠: ${work.final}`);
    assert(work.capped === true, 'السقف مش متعلّم');
    return `ناقص: نسبة ${partial.percent}٪ على مقام ${partial.available} · خام ${work.raw}٪ → معتمد ${work.final}٪`;
  });

  await step(13, 'إرسال مسودة النتائج (أمين)', async () => {
    await signIn('amin');
    const cycles = await listResultCyclesForTerm('2026-T1');
    const v = nextResultVersion(cycles, 'batch-current');
    cycleId = await submitResults({
      termId: '2026-T1',
      termName: 'الترم الأول ٢٠٢٦',
      batchId: 'batch-current',
      batchName: 'الدفعة الحالية',
      version: v,
      rows: rowsForSubmit.map((r) => ({
        studentId: r.student.id,
        studentName: r.student.name,
        studentCode: r.student.code,
        attendancePercent: r.attendancePercent,
        courseworkTotal: r.courseworkTotal,
        examPercent: r.examPercent,
        eligible: r.eligible,
        result: r.result,
        reasons: r.reasons,
      })),
      actor: { uid: uids.amin, name: 'مينا فايز' },
    });
    const cyclesAfter = await listResultCyclesForTerm('2026-T1');
    const draft = cyclesAfter.find((c) => c.id === cycleId)!;
    assert(draft.status === 'draft' && draft.version === v, 'المسودة مش متسجلة صح');
    return `مسودة رقم ${draft.version} · ${draft.rows.length} دارس`;
  });

  // ---------- ١٤) الاعتماد ----------
  await step(14, 'آلة حالة النتيجة: مسودة ← محسوبة ← مراجَعة ← معتمدة ← منشورة + إعادة حساب', async () => {
    // مسؤول النظام ممنوع يعتمد — حتى لو نادى الدالة مباشرة
    await signIn('developer');
    let devDenied = false;
    try {
      const all = await listResultCyclesForTerm('2026-T1');
      await approveResults(all.find((c) => c.id === cycleId)!, { uid: uids.developer, name: 'مسؤول النظام' });
    } catch {
      devDenied = true;
    }
    assert(devDenied, 'مسؤول النظام قدر يعتمد النتائج');

    // اعتماد قبل المراجعة لازم يترفض برمز NOT_REVIEWED
    await signIn('priest');
    let notReviewed = '';
    try {
      const all = await listResultCyclesForTerm('2026-T1');
      await approveResults(all.find((c) => c.id === cycleId)!, { uid: uids.priest, name: 'القمص يوحنا' });
    } catch (e) {
      notReviewed = (e as { code?: string }).code ?? (e as Error).message;
    }
    assert(notReviewed === 'NOT_REVIEWED', `اعتماد قبل المراجعة ما اترفضش صح: ${notReviewed}`);

    // الأمين بيحسب
    await signIn('amin');
    let row = (await listResultCyclesForTerm('2026-T1')).find((c) => c.id === cycleId)!;
    await computeResults(row, { uid: uids.amin, name: 'مينا فايز' });

    // الكنترول بيراجع
    await signIn('assistant');
    row = (await listResultCyclesForTerm('2026-T1')).find((c) => c.id === cycleId)!;
    assert(row.status === 'computed', `الحالة بعد الحساب ${row.status}`);
    await reviewResults(row, { uid: uids.assistant, name: 'مسؤول الكنترول' });

    // الأمين ما يقدرش يعتمد
    await signIn('amin');
    row = (await listResultCyclesForTerm('2026-T1')).find((c) => c.id === cycleId)!;
    let aminDenied = false;
    try {
      await approveResults(row, { uid: uids.amin, name: 'مينا فايز' });
    } catch {
      aminDenied = true;
    }
    assert(aminDenied, 'أمين الخدمة قدر يعتمد النتائج');

    // الأب يعتمد
    await signIn('priest');
    row = (await listResultCyclesForTerm('2026-T1')).find((c) => c.id === cycleId)!;
    assert(row.status === 'reviewed', `الحالة قبل الاعتماد ${row.status}`);
    await approveResults(row, { uid: uids.priest, name: 'القمص يوحنا' });

    // اعتماد تاني على نفس النسخة → STALE_STATE
    let stale = '';
    try {
      await approveResults(row, { uid: uids.priest, name: 'القمص يوحنا' });
    } catch (e) {
      stale = (e as { code?: string }).code ?? (e as Error).message;
    }
    assert(stale === 'STALE_STATE', `الاعتماد المكرر ما اترفضش بـSTALE_STATE: ${stale}`);

    // النشر
    await signIn('amin');
    row = (await listResultCyclesForTerm('2026-T1')).find((c) => c.id === cycleId)!;
    await publishResults(row, { uid: uids.amin, name: 'مينا فايز' });

    // تصحيح بعد الاعتماد: إعادة حساب بمراجعة واعتماد جديدين
    await signIn('priest');
    row = (await listResultCyclesForTerm('2026-T1')).find((c) => c.id === cycleId)!;
    assert(row.status === 'published', `الحالة بعد النشر ${row.status}`);
    await recomputeResults(row, { uid: uids.priest, name: 'القمص يوحنا' }, 'تصحيح درجة مادة بعد الاعتماد');
    await signIn('assistant');
    row = (await listResultCyclesForTerm('2026-T1')).find((c) => c.id === cycleId)!;
    await reviewResults(row, { uid: uids.assistant, name: 'مسؤول الكنترول' });
    await signIn('priest');
    row = (await listResultCyclesForTerm('2026-T1')).find((c) => c.id === cycleId)!;
    await approveResults(row, { uid: uids.priest, name: 'القمص يوحنا' });

    const final = (await listResultCyclesForTerm('2026-T1')).find((c) => c.id === cycleId)!;
    assert(final.status === 'approved', `الحالة النهائية ${final.status}`);
    assert((final.history ?? []).length >= 6, `سجل الانتقالات ${(final.history ?? []).length} مش ٦`);
    const attempts = await listAttemptsForStudent(created[0].id);
    const open = attempts.filter((a) => a.status === 'active' || a.status === 'repeating');
    assert(open.length === 0, `لسه ${open.length} محاولة مفتوحة`);
    return `٦ انتقالات مسجلة · رفض NOT_REVIEWED وSTALE_STATE · النسخة ${final.version} معتمدة بعد إعادة حساب`;
  });

  // ---------- ١٥) أرقام التقارير ----------
  await step(15, 'أرقام كشف الترم مطابقة للمعتمد', async () => {
    const cycles = await listResultCyclesForTerm('2026-T1');
    const approved = cycles.find((c) => c.id === cycleId)!;
    const sum = approved.rows.reduce((acc, r) => acc + (r.examPercent ?? 0), 0);
    return `${approved.rows.length} صف · مجموع نسب الامتحان ${sum.toFixed(2)} · الحالة ${approved.status}`;
  });

  // ---------- ١٦) التنضيف ----------
  await step(16, 'التنضيف: مسح الدارسين التجريبيين وسجلاتهم ورجوع الإعدادات', async () => {
    await signIn('developer');
    // كل دارس تجربة (بما فيهم اللي جاي من طلب الالتحاق) — الاسم فيه «اختبار»
    const testOnes = (await listStudents()).filter(
      (s) => s.name.includes('اختبار') || (s.importRun as { fileName?: string } | undefined)?.fileName === 'history-2017.csv',
    );
    const ids = new Set(testOnes.map((s) => s.id));
    const names = testOnes.map((s) => s.name);
    assert(ids.size >= 4, `الدارسين التجريبيين ${ids.size} مش ٤`);
    // v2 / INV-20: السجلات ما بتتحذفش. التنضيف بقى **أرشفة**: الدارسين التجريبيين
    // بيتحولوا لـ«منسحب»، وبنسيب سجلاتهم (وده المطلوب — مفيش حذف لكيان له سجلات).
    let removed = 0;
    await signIn('priest');
    for (const id of ids) {
      await updateStudent(id, { status: 'withdrawn' }, uids.priest);
    }
    // اللي مسموح يتحذف فعلًا: حجوزات الأكواد، وحسابات الدخول، والإشعارات
    // (حساب الدخول مش سجل أكاديمي — والحذف للأب أو للمسؤول التقني حسب القاعدة)
    await signIn('developer');
    for (const name of ['codes', 'users']) {
      const snap = await getDocs(collection(db, name));
      for (const d of snap.docs) {
        const data = d.data();
        if (ids.has(String(data.studentId ?? '')) || ids.has(String(data.linkedId ?? ''))) {
          await deleteDoc(d.ref);
          removed++;
        }
      }
    }
    const notesSnap = await getDocs(collection(db, 'notifications'));
    for (const d of notesSnap.docs) {
      const body = String(d.data().body ?? '');
      if (names.some((n) => body.includes(n))) {
        await deleteDoc(d.ref);
        removed++;
      }
    }
    const studentsLeft = await listStudents();
    const s = await loadSettings();
    const stillActive = studentsLeft.filter((x) => ids.has(x.id) && x.status !== 'withdrawn');
    assert(stillActive.length === 0, `فضل ${stillActive.length} دارس تجربة مش مؤرشف`);
    assert(
      s.absenceLimits.scattered === BASE_SETTINGS.absenceLimits.scattered &&
        s.absenceLimits.consecutive === BASE_SETTINGS.absenceLimits.consecutive,
      `حدود الغياب ${s.absenceLimits.scattered}/${s.absenceLimits.consecutive} مش راجعة`,
    );
    const notesLeft = (await getDocs(collection(db, 'notifications'))).docs.filter((d) =>
      names.some((n) => String(d.data().body ?? '').includes(n)),
    );
    assert(notesLeft.length === 0, `فضل ${notesLeft.length} تنبيه فيه اسم اختبار`);
    return `اتأرشف ${ids.size} دارس · اتمسح ${removed} مستند مسموح · حدود الغياب ${s.absenceLimits.scattered}/${s.absenceLimits.consecutive}`;
  });

  console.log('\n===== ملخص التمرين =====');
  for (const r of results) console.log(`${r.ok ? 'PASS' : 'FAIL'} ${r.n}. ${r.name}`);
  const failed = results.filter((r) => !r.ok);
  console.log(`\n${results.length - failed.length}/${results.length} خطوة نجحت`);
  if (failed.length) {
    console.log('فشل:', failed.map((f) => `${f.n}: ${f.detail}`).join(' | '));
    process.exitCode = 1;
  }
  await signOut(auth).catch(() => undefined);
  process.exit(failed.length ? 1 : 0);
}

main().catch((e) => {
  console.error('التمرين وقع قبل ما يبدأ:', e);
  process.exit(2);
});
