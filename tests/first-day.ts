/**
 * تمرين «أول يوم» — من محاكي فاضي تمامًا، بنفس دوال الشاشات وبنفس القواعد.
 *
 * ده مش اختبار وحدات: كل خطوة بتستخدم نفس الدالة اللي الزرار بيناديها، بالترتيب
 * اللي في دليل أول يوم: تهيئة → دفعة ومجموعات → دارسين → توزيع → حسابات الخدام
 * وربطهم → أول سبت حضور → نوتة ومراجعة → مسودة نتائج واعتماد.
 *
 * الهدف: نعرف إن النظام بيقوم من الصفر، مش بيشتغل على بيانات قديمة مزروعة.
 * التشغيل: نفس أمر التمرين الكبير، بمحاكي نضيف (كل تشغيل بيبدأ فاضي).
 */
import { createUserWithEmailAndPassword, signInWithEmailAndPassword, signOut } from 'firebase/auth';
import { doc, getDocs, collection, setDoc, query, where } from 'firebase/firestore';
import { auth, db } from '../src/lib/firebase';
import { BASE_BOOKS, BASE_SETTINGS, BASE_TERMS } from '../src/lib/setupData';
import {
  createStudent,
  ensureSession,
  listAllAttendance,
  listNotesForStudent,
  listStudents,
  saveAttendance,
  saveNote,
  updateStudent,
  reviewNote,
} from '../src/lib/data';
import { loadSettings, type Settings } from '../src/lib/settings';
import { setViewer } from '../src/lib/scope';
import { createBatch, createBatchGroup, listBatchGroups, assignStudentGroup } from '../src/lib/batches';
import { saveServantRecord, listBatches } from '../src/lib/data';
import { evaluateTerm } from '../src/lib/eligibility';
import { resolveExamSettings } from '../src/lib/exams';
import {
  snapshotRows,
  submitResults,
  approveResults,
  computeResults,
  reviewResults,
  listPendingResultDrafts,
  listResultCyclesInReview,
} from '../src/lib/resultCycle';
import type { AppUser, SpiritualNote } from '../src/lib/types';

const PASS = 'Passw0rd!2027';
const results: { name: string; ok: boolean; error?: string }[] = [];

function assert(cond: unknown, msg: string): void {
  if (!cond) throw new Error(msg);
}

async function step(name: string, fn: () => Promise<void>): Promise<void> {
  try {
    await fn();
    results.push({ name, ok: true });
    console.log(`PASS ${name}`);
  } catch (e) {
    const error = (e as Error)?.message || String(e);
    results.push({ name, ok: false, error });
    console.log(`FAIL ${name} — ${error}`);
  }
}

const users: Record<string, { email: string; name: string; uid: string }> = {};
const today = new Date();
const iso = (d: Date) =>
  `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
const TODAY = iso(today);

async function signIn(role: string): Promise<void> {
  const u = users[role];
  await signInWithEmailAndPassword(auth, u.email, PASS);
  setViewer({
    uid: u.uid,
    email: u.email,
    name: u.name,
    role: role as AppUser['role'],
    status: 'active',
  } as AppUser);
}

async function main() {
  // ---------- ٠. حسابات الطاقم (زي شاشة الدخول) ----------
  for (const [role, name] of [
    ['developer', 'مسؤول النظام'],
    ['priest', 'القمص يوحنا'],
    ['amin', 'مينا فايز'],
    ['assistant', 'مسؤول الكنترول'],
    ['servant', 'بيشوي سمير'],
  ] as const) {
    const email = `${role}@first-day.test`;
    const cred = await createUserWithEmailAndPassword(auth, email, PASS);
    users[role] = { email, name, uid: cred.user.uid };
    await signOut(auth);
  }

  await signIn('developer');
  // ترتيب مهم: ملف أول مطور الأول (باب أول تشغيل)، وبعده مستند meta/bootstrap
  // اللي بيقفل الباب. لو اتعملوا بالعكس، القاعدة بترفض إنشاء الملف نفسه.
  await setDoc(doc(db, 'users', users.developer.uid), {
    email: users.developer.email,
    name: users.developer.name,
    role: 'developer',
    status: 'active',
  });
  await setDoc(doc(db, 'meta', 'bootstrap'), { uid: users.developer.uid });
  for (const [role, u] of Object.entries(users)) {
    if (role === 'developer') continue;
    await setDoc(doc(db, 'users', u.uid), {
      email: u.email,
      name: u.name,
      role,
      status: 'active',
    });
  }

  // ---------- ١. التهيئة (نفس اللي شاشة «تهيئة النظام» بتكتبه) ----------
  await step('١. تهيئة الأساس: إعدادات + كتب + ترمات', async () => {
    await setDoc(doc(db, 'settings', 'system'), { ...BASE_SETTINGS, version: 1 }, { merge: true });
    for (const b of BASE_BOOKS) await setDoc(doc(db, 'books', b.id), b.data);
    for (const t of BASE_TERMS) await setDoc(doc(db, 'terms', t.id), t.data);
    const loaded = (await loadSettings()) as Settings;
    assert(loaded.thresholds?.attendancePercent > 0, 'حد الحضور مش مقروء من الإعدادات');
    assert(loaded.lateRules?.length > 0, 'قواعد التأخير مش في الإعدادات');
    assert(loaded.notes?.items?.length > 0, 'بنود النوتة مش في الإعدادات');
  });

  // ---------- ٢. الدفعة والمجموعات (أمين الخدمة) ----------
  let batchId = '';
  const groups: { id: string; name: string }[] = [];
  await step('٢. الدفعة والمجموعات: إنشاء من الصفر + منع التكرار', async () => {
    await signIn('amin');
    const actor = { uid: users.amin.uid, name: users.amin.name };
    batchId = await createBatch({ name: 'دفعة ٢٠٢٧', year: '٢٠٢٧', status: 'active' }, [], actor);
    assert(batchId, 'الدفعة مااتعملتش');
    let dup = '';
    const afterFirst = await listBatches();
    try {
      // الشاشة بتبعت الدفعات الموجودة، فالفحص بيشتغل على الداتا الحقيقية
      await createBatch({ name: 'دفعة ٢٠٢٧', year: '٢٠٢٧', status: 'active' }, afterFirst, actor);
    } catch (e) {
      dup = (e as Error).message;
    }
    assert(dup.includes('نفس الاسم'), 'الدفعة المكررة اتقبلت');
    const existing = await listBatchGroups();
    groups.push({ id: await createBatchGroup({ batchId, name: 'مجموعة أ', capacity: 2 }, existing, actor), name: 'مجموعة أ' });
    groups.push({ id: await createBatchGroup({ batchId, name: 'مجموعة ب' }, existing, actor), name: 'مجموعة ب' });
    assert(groups.every((g) => g.id), 'المجموعات مااتعملتش');
  });

  // ---------- ٣. الدارسين ----------
  const students: { id: string; name: string; code: string }[] = [];
  await step('٣. الدارسين: كود تلقائي وحساب دخول لكل دارس', async () => {
    const settings = (await loadSettings()) as Settings;
    const actor = { uid: users.amin.uid, name: users.amin.name };
    for (const name of ['بيشوي رأفت', 'سامح نبيل', 'كيرلس عماد']) {
      const s = await createStudent(
        { name, email: `${students.length + 1}@first-day.test`, batchId, password: PASS },
        settings,
        actor,
      );
      assert(s.code, `كود الدارس (${name}) مش متولد`);
      students.push({ id: s.id, name: s.name, code: s.code });
    }
    const all = await listStudents();
    assert(all.filter((s) => s.batchId === batchId).length === 3, 'عدد دارسي الدفعة غلط');
  });

  // ---------- ٤. التوزيع ----------
  await step('٤. التوزيع: كل دارس في مجموعة، والتاريخ بيتسجل', async () => {
    const actor = { uid: users.amin.uid, name: users.amin.name };
    const all = await listStudents();
    for (let i = 0; i < students.length; i++) {
      const s = all.find((x) => x.id === students[i].id)!;
      await assignStudentGroup(s, i === 0 ? groups[0].name : groups[1].name, actor);
    }
    const after = await listStudents();
    const inGroups = after.filter((s) => students.some((x) => x.id === s.id) && s.group);
    assert(inGroups.length === 3, 'فيه دارس لسه بدون مجموعة');
    assert(
      inGroups.every((s) => (s.groupHistory ?? []).length >= 1),
      'تاريخ التوزيع مش متسجل',
    );
  });

  // ---------- ٥. حسابات الخدام وربطهم ----------
  await step('٥. سجل الخادم وربطه بدارسيه', async () => {
    await saveServantRecord(
      {
        name: users.servant.name,
        email: users.servant.email,
        phone: '',
        role: 'servant',
        accountType: 'servant',
        accountStatus: 'active',
        scope: 'assigned',
        permissions: {},
        code: '',
      } as never,
      users.amin.uid,
    );
    const all = await listStudents();
    for (const s of students) {
      await updateStudent(s.id, { servantIds: [users.servant.uid] }, users.amin.uid);
    }
    const after = await listStudents();
    assert(
      after.filter((s) => students.some((x) => x.id === s.id)).every((s) => (s.servantIds ?? []).includes(users.servant.uid)),
      'الربط بالخادم مااتعملش',
    );
  });

  // ---------- ٦. أول سبت ----------
  let sessionId = '';
  await step('٦. أول سبت: جلسة + تسجيل حضور بيد الخادم', async () => {
    await signIn('servant');
    sessionId = (await ensureSession(TODAY, batchId, 2)).id;
    assert(sessionId, 'الجلسة مااتعملتش');
    const drafts = students.map((s, i) => ({
      studentId: s.id,
      sessionId,
      date: TODAY,
      arrivedAt: i === 2 ? '19:15' : '18:00',
      minutesLate: i === 2 ? 75 : 0,
      lectures: i === 2
        ? [{ status: 'absent', absenceUnits: 1 }, { status: 'present', absenceUnits: 0 }]
        : [{ status: 'present', absenceUnits: 0 }, { status: 'present', absenceUnits: 0 }],
      questionsScore: 20,
      fullAbsence: false,
    }));
    await saveAttendance(drafts, users.servant.uid);
    const rows = await listAllAttendance();
    assert(rows.filter((r) => r.sessionId === sessionId).length === 3, 'صفوف الحضور مش ٣');
  });

  // ---------- ٧. النوتة ----------
  await step('٧. النوتة: الدارس يقدمها والخادم يراجعها', async () => {
    const first = students[0];
    await signIn('amin');
    const settings = (await loadSettings()) as Settings;
    // النوتة بتتكتب بحساب الدارس؛ الخادم بيراجعها
    await signIn('servant');
    const note: SpiritualNote = {
      id: `${first.id}_${TODAY}`,
      studentId: first.id,
      date: TODAY,
      items: Object.fromEntries((settings.notes.items ?? []).map((i) => [i.key, true])),
      status: 'submitted',
    } as SpiritualNote;
    await saveNote(note, first.name);
    await reviewNote(note.id, 'reviewed', { uid: users.servant.uid, name: users.servant.name }, '');
    const mine = await listNotesForStudent(first.id);
    assert(mine.some((n) => n.status === 'reviewed'), 'النوتة مااتراجعتش');
  });

  // ---------- ٨. مسودة النتائج واعتمادها ----------
  await step('٨. النتائج: مسودة من الأمين واعتماد من الأب', async () => {
    // الأمين هو اللي بيجهّز المسودة، فبيقرا الدارسين والحضور بنطاقه الكامل
    await signIn('amin');
    const settings = (await loadSettings()) as Settings;
    const all = await listStudents();
    const att = await listAllAttendance();
    const states = evaluateTerm({
      settings,
      students: all.filter((s) => s.batchId === batchId),
      attendance: att as never,
      sessionsPlanned: 1,
      coursework: [],
      examResults: [],
      exam: resolveExamSettings(settings),
    });
    const rows = snapshotRows(states);
    assert(rows.length === 3, 'صفوف النتيجة مش ٣');

    const termId = BASE_TERMS[0].id;
    await submitResults({
      termId,
      termName: BASE_TERMS[0].data.name,
      batchId,
      batchName: 'دفعة ٢٠٢٧',
      version: 1,
      rows,
      actor: { uid: users.amin.uid, name: users.amin.name },
    });

    // المسودة مش جاهزة للاعتماد قبل المراجعة (RF-RES-04)
    await signIn('priest');
    const pending = await listPendingResultDrafts();
    assert(pending.length === 1, 'المسودة مش مستنية اعتماد الأب');
    let refused = '';
    try {
      await approveResults(pending[0], { uid: users.priest.uid, name: users.priest.name });
    } catch (e) {
      refused = (e as { code?: string }).code ?? '';
    }
    assert(refused === 'NOT_REVIEWED', `اعتماد المسودة قبل المراجعة ما اترفضش: ${refused}`);
    await signIn('amin');
    const draft = (await listPendingResultDrafts())[0];
    await computeResults(draft, { uid: users.amin.uid, name: users.amin.name });
    await signIn('assistant');
    const computed = (await listPendingResultDrafts())[0];
    await reviewResults(computed, { uid: users.assistant.uid, name: users.assistant.name });
    await signIn('priest');
    const reviewed = (await listResultCyclesInReview()).find((c) => c.status === 'reviewed')!;
    await approveResults(reviewed, { uid: users.priest.uid, name: users.priest.name });
    const approved = await getDocs(
      query(collection(db, 'termResults'), where('status', '==', 'approved')),
    );
    assert(approved.size === 1, 'الاعتماد مااتسجلش');
  });

  // ---------- النتيجة ----------
  const passed = results.filter((r) => r.ok).length;
  console.log(`\n${passed}/${results.length} خطوة نجحت`);
  if (passed !== results.length) {
    for (const r of results.filter((x) => !x.ok)) console.log(`  ✗ ${r.name}: ${r.error}`);
    process.exitCode = 1;
  }
}

main().catch((e) => {
  console.error('وقع قبل الخطوات:', (e as Error)?.message || e);
  process.exitCode = 1;
});
