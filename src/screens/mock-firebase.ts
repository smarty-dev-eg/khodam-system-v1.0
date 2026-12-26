/* eslint-disable */
/**
 * بديل Firebase لالتقاط الشاشات فقط (شاشات المراجعة البصرية).
 * بيُستعمل عبر vite.screens.config.ts عن طريق alias، وعمره ما بيدخل بناء التطبيق.
 */
import { BASE_SETTINGS } from '../lib/setupData';
import { PERMISSION_RESOURCES, emptyMatrix } from '../lib/types';
import { DEFAULT_ROLES } from '../lib/defaultRoles';

function matrix(rows: readonly string[], actions: readonly string[]) {
  const m = emptyMatrix();
  for (const r of rows) for (const a of actions) if (m[r]) m[r][a] = true;
  return m;
}
const ALL = PERMISSION_RESOURCES;
const ROLES = DEFAULT_ROLES.map((r, i) => ({ ...r, id: `role-${i + 1}` }));

const params = new URLSearchParams(window.location.search);
const ROLE = params.get('role') ?? 'developer';
const UID = `u-${ROLE}`;

const USERS: Record<string, any> = {
  developer: { uid: 'u-developer', email: 'dev@khodam.local', name: 'سامي', role: 'developer', status: 'active' },
  priest: { uid: 'u-priest', email: 'abona@khodam.local', name: 'القمص يوحنا', role: 'priest', status: 'active' },
  amin: { uid: 'u-amin', email: 'amin@khodam.local', name: 'مينا فايز', role: 'amin', status: 'active' },
  servant: { uid: 'u-servant', email: 'servant@khodam.local', name: 'بيشوي سمير', role: 'servant', status: 'active' },
  student: {
    uid: 'u-student',
    email: 'student@khodam.local',
    name: 'مارك رامي',
    role: 'student',
    status: 'active',
    linkedId: 's1',
    batchId: 'batch-current',
  },
};

const STUDENTS = [
  { id: 's1', code: 'KH-27-0001-AB12', name: 'مارك رامي', email: 'mark@example.com', phone: '0100 123 4567', batchId: 'batch-current', status: 'active', serialNumber: '441', deaconry: 'إبصالتوس', group: 'مجموعة ١', servantIds: ['u-servant'], khodamBook: 'الكتاب الأول' },
  { id: 's2', code: 'KH-27-0002-CD34', name: 'أندرو ميلاد', email: 'andrew@example.com', phone: '0111 222 3333', batchId: 'batch-current', status: 'active', serialNumber: '442', deaconry: 'أغنسطس', group: 'مجموعة ١', servantIds: ['u-servant'], khodamBook: 'الكتاب الأول' },
  { id: 's3', code: 'KH-27-0003-EF56', name: 'كيرلس عماد', email: 'kirollos@example.com', phone: '0122 333 4444', batchId: 'batch-current', status: 'listener', serialNumber: '443', group: 'مجموعة ٢', servantIds: [], khodamBook: 'الكتاب الأول' },
  { id: 's4', code: 'KH-27-0004-GH78', name: 'يوسف نبيل', email: 'youssef@example.com', phone: '0128 555 6666', batchId: 'batch-current', status: 'active', serialNumber: '444', deaconry: 'أناغنوستس', group: 'مجموعة ٢', servantIds: ['u-servant'], khodamBook: 'الكتاب الثالث' },
  { id: 's5', code: 'KH-22-0005-JK90', name: 'مينا صفوت', email: 'mina@example.com', phone: '0101 777 8888', batchId: 'batch-current', status: 'graduated', serialNumber: '301', group: 'مجموعة ١', servantIds: ['u-servant'], khodamBook: 'الكتاب الأول' },
  { id: 's6', code: 'KH-23-0006-LM12', name: 'بيشوي رائف', email: 'bishoy@example.com', phone: '0112 999 0000', batchId: 'batch-current', status: 'withdrawn', serialNumber: '302', group: 'مجموعة ٢', servantIds: [], khodamBook: 'الكتاب الأول' },
  { id: 's7', code: 'KH-23-0007-NP34', name: 'ديفيد سامح', email: 'david@example.com', phone: '0123 111 2222', batchId: 'batch-current', status: 'interrupted', serialNumber: '303', group: 'مجموعة ١', servantIds: [], khodamBook: 'الكتاب الأول' },
  { id: 's9', code: 'KH-19-0009-ST78', name: 'مينا عادل', email: '', phone: '', batchId: 'batch-current', status: 'active', group: 'مجموعة ٢', servantIds: [], khodamBook: 'الكتاب الأول', importRun: { fileName: 'سجلات-2019.csv', importedAt: '2026-12-26T10:00:00.000Z', importedBy: 'u-amin', importedByName: 'مينا فايز' }, verified: false },
  { id: 's8', code: 'KH-24-0008-QR56', name: 'ستيفن ماهر', email: 'steven@example.com', phone: '0129 333 4444', batchId: 'batch-current', status: 'postponed', serialNumber: '304', group: 'مجموعة ٢', servantIds: ['u-servant'], khodamBook: 'الكتاب الثالث' },
];

const BATCHES = [
  { id: 'batch-current', name: 'الدفعة الحالية', year: '٢٠٢٧', status: 'active', intakeTermId: '2027-T2', startBookId: 'book-1', servantIds: [] },
  { id: 'batch-summer', name: 'دفعة صيف ٢٠٢٧', year: '٢٠٢٧', status: 'preparing', intakeTermId: '2027-T2', startBookId: 'book-1', servantIds: [] },
];

const BATCH_GROUPS = [
  { id: 'bg-1', batchId: 'batch-current', name: 'مجموعة ١', capacity: 12, order: 1 },
  { id: 'bg-2', batchId: 'batch-current', name: 'مجموعة ٢', capacity: 12, order: 2 },
  { id: 'bg-3', batchId: 'batch-summer', name: 'مجموعة صيف ١', order: 1 },
];

const SESSIONS = [
  { id: 'sess-today', offeringId: 'batch-current', date: '2026-12-25', status: 'scheduled', lectures: [{ no: 1 }, { no: 2 }] },
  { id: 'sess-1', offeringId: 'batch-current', date: '2026-12-19', status: 'held', lectures: [{ no: 1 }, { no: 2 }] },
];

const ATTENDANCE = [
  { id: 'a1', studentId: 's1', sessionId: 'sess-1', date: '2026-12-19', arrivedAt: '18:00', lectures: [{ status: 'present', absenceUnits: 0, questionsScore: 10 }, { status: 'present', absenceUnits: 0, questionsScore: 9 }], questionsScore: 19, fullAbsence: false },
  { id: 'a2', studentId: 's2', sessionId: 'sess-1', date: '2026-12-19', arrivedAt: '18:35', lectures: [{ status: 'present', absenceUnits: 0.25, questionsScore: 8 }, { status: 'present', absenceUnits: 0, questionsScore: 7 }], questionsScore: 15, fullAbsence: false },
  { id: 'a3', studentId: 's4', sessionId: 'sess-1', date: '2026-12-19', arrivedAt: '', lectures: [{ status: 'absent', absenceUnits: 1, questionsScore: 0 }, { status: 'absent', absenceUnits: 1, questionsScore: 0 }], questionsScore: 0, fullAbsence: true },
  // متأخر ٣٥ دقيقة في سبت اليوم — عشان شاشة الحضور تتعرض بحالة «متأخر» في الصور
  { id: 'a4', studentId: 's2', sessionId: 'sess-today', date: '2026-12-25', arrivedAt: '18:35', lectures: [{ status: 'partial', absenceUnits: 0.25, questionsScore: 8 }, { status: 'present', absenceUnits: 0, questionsScore: 7 }], questionsScore: 15, fullAbsence: false },
];

const NOTE_ITEMS: Record<string, boolean> = {
  bible: true,
  prayer: true,
  confession: false,
  communion: true,
};

const NOTES = [
  { id: 's1_2026-12-23', studentId: 's1', studentName: 'مارك رامي', date: '2026-12-23', items: NOTE_ITEMS, note: 'قرأت إنجيل يوحنا الأصحاح ٣ و٤، وصليت باكر.', status: 'submitted' },
  { id: 's2_2026-12-22', studentId: 's2', studentName: 'أندرو ميلاد', date: '2026-12-22', items: { bible: true, prayer: false, confession: true, communion: true }, note: '', status: 'submitted' },
  { id: 's1_2026-12-20', studentId: 's1', studentName: 'مارك رامي', date: '2026-12-20', items: NOTE_ITEMS, status: 'reviewed' },
  { id: 's1_2026-12-18', studentId: 's1', studentName: 'مارك رامي', date: '2026-12-18', items: NOTE_ITEMS, status: 'submitted' },
];

const OFFERINGS = [{ id: 'batch-current', batchId: 'batch-current', termId: '2026-T1', bookId: 'book-1' }];

const ACCOUNTS = [
  { id: 'u-developer', name: 'سامي', email: 'smartydev.eg@gmail.com', role: 'developer', status: 'active' },
  { id: 'u-priest', name: 'القمص يوحنا', email: 'abona@khodam.local', role: 'priest', status: 'active' },
  { id: 'u-amin', name: 'مينا فايز', email: 'amin@khodam.local', role: 'amin', status: 'active' },
  { id: 'u-servant', name: 'بيشوي سمير', email: 'servant@khodam.local', role: 'servant', status: 'active' },
  { id: 'u-student', name: 'مارك رامي', email: 'student@khodam.local', role: 'student', status: 'active', linkedId: 's1' },
  { id: 'u-old', name: 'كيرلس عماد', email: 'kirollos@example.com', role: 'student', status: 'suspended', linkedId: 's3' },
];

const COURSEWORK = [
  { id: 's1_2026-T1_bible', studentId: 's1', termId: '2026-T1', componentKey: 'bible', score: 95, maxScore: 100, weightPercent: 20, bonus: 2, deduction: 0, recordedBy: 'u-servant', recordedByName: 'بيشوي سمير', updatedAt: '2026-12-21T18:40:00Z' },
  { id: 's1_2026-T1_curriculum', studentId: 's1', termId: '2026-T1', componentKey: 'curriculum', score: 88, maxScore: 100, weightPercent: 20, bonus: 2, deduction: 0, recordedBy: 'u-servant', recordedByName: 'بيشوي سمير', updatedAt: '2026-12-21T18:40:00Z' },
  { id: 's1_2026-T1_lessonPrep', studentId: 's1', termId: '2026-T1', componentKey: 'lessonPrep', score: 47, maxScore: 50, weightPercent: 20, bonus: 2, deduction: 0, recordedBy: 'u-servant', recordedByName: 'بيشوي سمير', updatedAt: '2026-12-21T18:40:00Z' },
  { id: 's1_2026-T1_psalms', studentId: 's1', termId: '2026-T1', componentKey: 'psalms', score: 80, maxScore: 100, weightPercent: 20, bonus: 2, deduction: 0, recordedBy: 'u-servant', recordedByName: 'بيشوي سمير', updatedAt: '2026-12-21T18:40:00Z' },
  { id: 's1_2026-T1_coptic', studentId: 's1', termId: '2026-T1', componentKey: 'coptic', score: 90, maxScore: 100, weightPercent: 20, bonus: 2, deduction: 0, recordedBy: 'u-amin', recordedByName: 'مينا فايز', updatedAt: '2026-12-22T19:05:00Z' },
  { id: 's2_2026-T1_bible', studentId: 's2', termId: '2026-T1', componentKey: 'bible', score: 72, maxScore: 100, weightPercent: 20, bonus: 0, deduction: 1, recordedBy: 'u-servant', recordedByName: 'بيشوي سمير', updatedAt: '2026-12-21T18:42:00Z' },
  { id: 's2_2026-T1_curriculum', studentId: 's2', termId: '2026-T1', componentKey: 'curriculum', score: 65, maxScore: 100, weightPercent: 20, bonus: 0, deduction: 1, recordedBy: 'u-servant', recordedByName: 'بيشوي سمير', updatedAt: '2026-12-21T18:42:00Z' },
  { id: 's2_2026-T1_lessonPrep', studentId: 's2', termId: '2026-T1', componentKey: 'lessonPrep', score: 38, maxScore: 50, weightPercent: 20, bonus: 0, deduction: 1, recordedBy: 'u-servant', recordedByName: 'بيشوي سمير', updatedAt: '2026-12-21T18:42:00Z' },
  { id: 's2_2026-T1_psalms', studentId: 's2', termId: '2026-T1', componentKey: 'psalms', score: 60, maxScore: 100, weightPercent: 20, bonus: 0, deduction: 1, recordedBy: 'u-servant', recordedByName: 'بيشوي سمير', updatedAt: '2026-12-21T18:42:00Z' },
  { id: 's4_2026-T1_bible', studentId: 's4', termId: '2026-T1', componentKey: 'bible', score: 98, maxScore: 100, weightPercent: 20, bonus: 1, deduction: 0, recordedBy: 'u-servant', recordedByName: 'بيشوي سمير', updatedAt: '2026-12-22T18:10:00Z' },
  { id: 's4_2026-T1_curriculum', studentId: 's4', termId: '2026-T1', componentKey: 'curriculum', score: 94, maxScore: 100, weightPercent: 20, bonus: 1, deduction: 0, recordedBy: 'u-servant', recordedByName: 'بيشوي سمير', updatedAt: '2026-12-22T18:10:00Z' },
  { id: 's4_2026-T1_lessonPrep', studentId: 's4', termId: '2026-T1', componentKey: 'lessonPrep', score: 44, maxScore: 50, weightPercent: 20, bonus: 1, deduction: 0, recordedBy: 'u-servant', recordedByName: 'بيشوي سمير', updatedAt: '2026-12-22T18:10:00Z' },
];

const EXAM_RESULTS = [
  { id: 's1_2026-T1_ritual', studentId: 's1', termId: '2026-T1', subjectKey: 'ritual', mark: 90, maxMark: 100, recordedBy: 'u-servant', recordedByName: 'بيشوي سمير', updatedAt: '2026-12-23T17:30:00Z' },
  { id: 's1_2026-T1_doctrinal', studentId: 's1', termId: '2026-T1', subjectKey: 'doctrinal', mark: 84, maxMark: 100, recordedBy: 'u-servant', recordedByName: 'بيشوي سمير', updatedAt: '2026-12-23T17:30:00Z' },
  { id: 's1_2026-T1_churchHistory', studentId: 's1', termId: '2026-T1', subjectKey: 'churchHistory', mark: 80, maxMark: 100, recordedBy: 'u-servant', recordedByName: 'بيشوي سمير', updatedAt: '2026-12-23T17:30:00Z' },
  { id: 's1_2026-T1_humanDevelopment', studentId: 's1', termId: '2026-T1', subjectKey: 'humanDevelopment', mark: 73, maxMark: 100, recordedBy: 'u-servant', recordedByName: 'بيشوي سمير', updatedAt: '2026-12-23T17:30:00Z' },
  { id: 's1_2026-T1_psychology', studentId: 's1', termId: '2026-T1', subjectKey: 'psychology', mark: 87, maxMark: 100, recordedBy: 'u-servant', recordedByName: 'بيشوي سمير', updatedAt: '2026-12-23T17:30:00Z' },
  { id: 's1_2026-T1_bible', studentId: 's1', termId: '2026-T1', subjectKey: 'bible', mark: 97, maxMark: 100, recordedBy: 'u-servant', recordedByName: 'بيشوي سمير', updatedAt: '2026-12-23T17:30:00Z' },
  { id: 's1_2026-T1_pastoral', studentId: 's1', termId: '2026-T1', subjectKey: 'pastoral', mark: 77, maxMark: 100, recordedBy: 'u-servant', recordedByName: 'بيشوي سمير', updatedAt: '2026-12-23T17:30:00Z' },
  { id: 's1_2026-T1_comparative', studentId: 's1', termId: '2026-T1', subjectKey: 'comparative', mark: 70, maxMark: 100, recordedBy: 'u-servant', recordedByName: 'بيشوي سمير', updatedAt: '2026-12-23T17:30:00Z' },
  { id: 's2_2026-T1_ritual', studentId: 's2', termId: '2026-T1', subjectKey: 'ritual', mark: 60, maxMark: 100, recordedBy: 'u-servant', recordedByName: 'بيشوي سمير', updatedAt: '2026-12-23T17:30:00Z' },
  { id: 's2_2026-T1_doctrinal', studentId: 's2', termId: '2026-T1', subjectKey: 'doctrinal', mark: 50, maxMark: 100, recordedBy: 'u-servant', recordedByName: 'بيشوي سمير', updatedAt: '2026-12-23T17:30:00Z' },
  { id: 's2_2026-T1_churchHistory', studentId: 's2', termId: '2026-T1', subjectKey: 'churchHistory', mark: 67, maxMark: 100, recordedBy: 'u-servant', recordedByName: 'بيشوي سمير', updatedAt: '2026-12-23T17:30:00Z' },
  { id: 's2_2026-T1_humanDevelopment', studentId: 's2', termId: '2026-T1', subjectKey: 'humanDevelopment', mark: 47, maxMark: 100, recordedBy: 'u-servant', recordedByName: 'بيشوي سمير', updatedAt: '2026-12-23T17:30:00Z' },
  { id: 's2_2026-T1_psychology', studentId: 's2', termId: '2026-T1', subjectKey: 'psychology', mark: 53, maxMark: 100, recordedBy: 'u-servant', recordedByName: 'بيشوي سمير', updatedAt: '2026-12-23T17:30:00Z' },
  { id: 's4_2026-T1_ritual', studentId: 's4', termId: '2026-T1', subjectKey: 'ritual', mark: 97, maxMark: 100, recordedBy: 'u-servant', recordedByName: 'بيشوي سمير', updatedAt: '2026-12-23T17:30:00Z' },
  { id: 's4_2026-T1_doctrinal', studentId: 's4', termId: '2026-T1', subjectKey: 'doctrinal', mark: 93, maxMark: 100, recordedBy: 'u-servant', recordedByName: 'بيشوي سمير', updatedAt: '2026-12-23T17:30:00Z' },
  { id: 's4_2026-T1_churchHistory', studentId: 's4', termId: '2026-T1', subjectKey: 'churchHistory', mark: 90, maxMark: 100, recordedBy: 'u-servant', recordedByName: 'بيشوي سمير', updatedAt: '2026-12-23T17:30:00Z' },
  { id: 's4_2026-T1_humanDevelopment', studentId: 's4', termId: '2026-T1', subjectKey: 'humanDevelopment', mark: 83, maxMark: 100, recordedBy: 'u-servant', recordedByName: 'بيشوي سمير', updatedAt: '2026-12-23T17:30:00Z' },
];

const EXAM_SCHEDULES = [
  {
    id: '2026-T1_book-1_v1', termId: '2026-T1', bookId: 'book-1', version: 1, status: 'approved',
    days: [
      { date: '2027-01-09', sittings: [
        { subjectKey: 'bible', subjectLabel: 'كتاب مقدس', time: '18:00', note: 'الكنيسة الكبيرة' },
        { subjectKey: 'curriculum', subjectLabel: 'لاهوت طقسي', time: '19:30', note: '' },
      ] },
      { date: '2027-01-16', sittings: [
        { subjectKey: 'doctrinal', subjectLabel: 'لاهوت عقيدي', time: '18:00', note: '' },
      ] },
    ],
    createdBy: 'u-amin', createdByName: 'مينا فايز', approvedBy: 'u-priest', approvedByName: 'القمص يوحنا',
  },
  {
    id: '2026-T1_book-1_v2', termId: '2026-T1', bookId: 'book-1', version: 2, status: 'draft',
    days: [
      { date: '2027-01-09', sittings: [
        { subjectKey: 'bible', subjectLabel: 'كتاب مقدس', time: '18:00', note: 'الكنيسة الكبيرة' },
        { subjectKey: 'curriculum', subjectLabel: 'لاهوت طقسي', time: '19:30', note: '' },
      ] },
      { date: '2027-01-16', sittings: [
        { subjectKey: 'doctrinal', subjectLabel: 'لاهوت عقيدي', time: '18:00', note: '' },
        { subjectKey: 'psalms', subjectLabel: 'لاهوت رعوي', time: '19:15', note: 'قاعة التسبيح' },
      ] },
    ],
    createdBy: 'u-amin', createdByName: 'مينا فايز',
  },
];

const MARK_REQUESTS = [
  { id: 'req-1', studentId: 's2', studentName: 'أندرو ميلاد', termId: '2026-T1', subjectKey: 'psychology', subjectLabel: 'علم نفس', oldMark: 45, newMark: 63, reason: 'الدرجة في الكشكول ٦٣ واتكتبت ٥٣', status: 'pending', requestedBy: 'u-servant', requestedByName: 'بيشوي سمير' },
  { id: 'req-2', studentId: 's1', studentName: 'مارك رامي', termId: '2026-T1', subjectKey: 'bible', subjectLabel: 'كتاب مقدس', oldMark: 90, newMark: 97, reason: 'سؤال إضافي مش بيتحسب', status: 'pending', requestedBy: 'u-amin', requestedByName: 'مينا فايز' },
  { id: 'req-3', studentId: 's4', studentName: 'يوسف نبيل', termId: '2026-T1', subjectKey: 'ritual', subjectLabel: 'لاهوت طقسي', oldMark: 90, newMark: 95, reason: 'تصحيح ورقة تانية', status: 'approved', requestedBy: 'u-servant', requestedByName: 'بيشوي سمير', decidedBy: 'u-priest', decidedByName: 'القمص يوحنا', decisionNote: 'اتأكدت من الورقة' },
  { id: 'req-4', studentId: 's2', studentName: 'أندرو ميلاد', termId: '2026-T1', subjectKey: 'doctrinal', subjectLabel: 'لاهوت عقيدي', oldMark: 50, newMark: 70, reason: 'الطالب بيقول إنه جاوب سؤالين زيادة', status: 'rejected', requestedBy: 'u-servant', requestedByName: 'بيشوي سمير', decidedBy: 'u-priest', decidedByName: 'القمص يوحنا', decisionNote: 'الورقة متصححة ومفيش سؤال زيادة' },
];

const NOTIFICATIONS = [
  { id: 'n1', title: 'طلب تعديل درجة جديد', body: 'بيشوي سمير طلب تعديل درجة علم نفس للدارس أندرو ميلاد إلى 63.', kind: 'markRequest', link: '/app/requests', toRole: 'priest', fromUserId: 'u-servant', fromName: 'بيشوي سمير', read: false, createdAt: '2026-12-24T19:10:00Z' },
  { id: 'n2', title: 'جدول امتحانات مستني اعتماد', body: 'مسودة جديدة (نسخة 2) من جدول الامتحانات مستنية اعتمادك.', kind: 'schedule', link: '/app/schedule', toRole: 'priest', fromUserId: 'u-amin', fromName: 'مينا فايز', read: false, createdAt: '2026-12-24T18:40:00Z' },
  { id: 'n3', title: 'اتعمد طلب تعديل الدرجة', body: 'درجة لاهوت طقسي للدارس يوسف نبيل بقت 95.', kind: 'markDecision', link: '/app/requests', toUserId: 'u-servant', fromUserId: 'u-priest', fromName: 'القمص يوحنا', read: true, createdAt: '2026-12-23T20:05:00Z' },
  { id: 'n4', title: 'اتعمد طلب تعديل الدرجة', body: 'درجة لاهوت طقسي للدارس يوسف نبيل بقت 95.', kind: 'markDecision', link: '/app/requests', toUserId: 'u-priest', fromUserId: 'u-priest', fromName: 'القمص يوحنا', read: true, createdAt: '2026-12-23T20:05:00Z' },
];

const ATTEMPTS = [
  { id: 's1_a1', studentId: 's1', studentName: 'مارك رامي', termId: '2026-T1', bookId: 'book-1', bookTitle: 'الكتاب الأول', batchId: 'batch-current', sequence: 1, status: 'active' },
  { id: 's2_a1', studentId: 's2', studentName: 'أندرو ميلاد', termId: '2026-T1', bookId: 'book-1', bookTitle: 'الكتاب الأول', batchId: 'batch-current', sequence: 1, status: 'active' },
  { id: 's4_a1', studentId: 's4', studentName: 'يوسف نبيل', termId: '2026-T1', bookId: 'book-1', bookTitle: 'الكتاب الأول', batchId: 'batch-current', sequence: 1, status: 'active' },
  { id: 's2_a2', studentId: 's2', studentName: 'أندرو ميلاد', termId: '2027-T2', bookId: 'book-2', bookTitle: 'الكتاب الثاني', batchId: 'batch-current', sequence: 2, status: 'repeating' },
];

const RESULT_ROWS_V1 = [
  { studentId: 's1', studentName: 'مارك رامي', studentCode: 'KH-27-0001-AB12', attendancePercent: 97.5, courseworkTotal: 91.4, examPercent: 82.25, eligible: true, result: 'pass', reasons: [] },
  { studentId: 's2', studentName: 'أندرو ميلاد', studentCode: 'KH-27-0002-CD34', attendancePercent: 81.25, courseworkTotal: 53.6, examPercent: 34.63, eligible: false, result: 'fail', reasons: ['أعمال السنة 53.6٪ أقل من 55٪'] },
  { studentId: 's3', studentName: 'كيرلس عماد', studentCode: 'KH-27-0003-EF56', attendancePercent: 0, courseworkTotal: null, examPercent: null, eligible: false, result: 'pending', reasons: ['مفيش حضور مسجّل', 'أعمال السنة لسه ما اترصدتش'] },
  { studentId: 's4', studentName: 'يوسف نبيل', studentCode: 'KH-27-0004-GH78', attendancePercent: 0, courseworkTotal: 57, examPercent: 45.38, eligible: false, result: 'fail', reasons: ['الحضور 0٪ أقل من 65٪'] },
];

const RESULT_COUNTS_V1 = { total: 4, pass: 1, fail: 2, pending: 1, eligible: 1 };

const TERM_RESULTS: any[] = [
  {
    id: '2026-T1_batch-current_v1',
    termId: '2026-T1',
    termName: 'الترم الأول ٢٠٢٦',
    batchId: 'batch-current',
    batchName: 'الدفعة الحالية',
    version: 1,
    status: 'approved',
    rows: RESULT_ROWS_V1,
    counts: RESULT_COUNTS_V1,
    submittedBy: 'u-amin',
    submittedByName: 'مينا فايز',
    submittedAt: '2026-12-21T10:15:00Z',
    approvedBy: 'u-priest',
    approvedByName: 'القمص يوحنا',
    approvedAt: '2026-12-22T09:40:00Z',
  },
  {
    id: '2026-T1_batch-current_v2',
    termId: '2026-T1',
    termName: 'الترم الأول ٢٠٢٦',
    batchId: 'batch-current',
    batchName: 'الدفعة الحالية',
    version: 2,
    status: 'draft',
    rows: RESULT_ROWS_V1.map((r) =>
      r.studentId === 's4' ? { ...r, examPercent: 52.5, result: 'fail' } : r,
    ),
    counts: RESULT_COUNTS_V1,
    submittedBy: 'u-amin',
    submittedByName: 'مينا فايز',
    submittedAt: '2026-12-24T18:05:00Z',
  },
];


const APPLICATIONS = [
  {
    id: 'APL-K7M2PQ9R', code: 'APL-K7M2PQ9R', state: 'new',
    applicant: { name: 'بيتر مجدي حنا', gender: 'male', birthDate: '2007-03-14', phone: '0100 555 1122', guardianPhone: '0111 555 3344', email: 'peter@example.com', address: 'فيصل — شارع الملك', schoolOrJob: 'طالب', schoolYear: 'الصف الثاني الثانوي', confessionFather: 'القمص يوحنا', notes: 'بيحب التسبيح' },
    history: [
      { step: 1, action: 'إنشاء طلب التحاق جديد', state: 'new', at: '2026-12-24T17:20:00Z' },
      { step: 2, action: 'تسجيل بيانات المتقدم', state: 'new', at: '2026-12-24T17:20:00Z' },
      { step: 3, action: 'إصدار رمز متابعة للطلب', state: 'new', at: '2026-12-24T17:20:00Z' },
    ],
    createdAt: '2026-12-24T17:20:00Z',
  },
  {
    id: 'APL-T4XN83VC', code: 'APL-T4XN83VC', state: 'reviewing',
    applicant: { name: 'مارينا عاطف سمير', gender: 'female', birthDate: '2006-08-02', phone: '0122 444 8899', guardianPhone: '0128 444 7766', email: 'marina@example.com', address: 'العمرانية', schoolOrJob: 'طالبة', schoolYear: 'الصف الثالث الثانوي', confessionFather: 'القمص يوحنا' },
    history: [
      { step: 1, action: 'إنشاء طلب التحاق جديد', state: 'new', at: '2026-12-23T18:05:00Z' },
      { step: 2, action: 'تسجيل بيانات المتقدم', state: 'new', at: '2026-12-23T18:05:00Z' },
      { step: 3, action: 'إصدار رمز متابعة للطلب', state: 'new', at: '2026-12-23T18:05:00Z' },
      { step: 4, action: 'بدء مراجعة الطلب', state: 'reviewing', at: '2026-12-24T09:30:00Z', byName: 'مينا فايز' },
    ],
    createdAt: '2026-12-23T18:05:00Z',
  },
  {
    id: 'APL-B9WQ26HJ', code: 'APL-B9WQ26HJ', state: 'needsInfo',
    applicant: { name: 'أنطوني رافت فؤاد', gender: 'male', birthDate: '2005-11-21', phone: '0111 222 9080', email: 'antony@example.com', address: 'الهرم', schoolOrJob: 'موظف', schoolYear: 'خريجين', confessionFather: 'القمص يوحنا' },
    needsInfoNote: 'صورة شهادة الميلاد ورقم تليفون ولي الأمر',
    history: [
      { step: 1, action: 'إنشاء طلب التحاق جديد', state: 'new', at: '2026-12-22T16:40:00Z' },
      { step: 2, action: 'تسجيل بيانات المتقدم', state: 'new', at: '2026-12-22T16:40:00Z' },
      { step: 3, action: 'إصدار رمز متابعة للطلب', state: 'new', at: '2026-12-22T16:40:00Z' },
      { step: 4, action: 'بدء مراجعة الطلب', state: 'reviewing', at: '2026-12-23T10:10:00Z', byName: 'مينا فايز' },
      { step: 5, action: 'طلب استكمال بيانات', state: 'needsInfo', at: '2026-12-23T10:25:00Z', byName: 'مينا فايز', note: 'صورة شهادة الميلاد ورقم تليفون ولي الأمر' },
    ],
    createdAt: '2026-12-22T16:40:00Z',
  },
  {
    id: 'APL-Y3ZD74LM', code: 'APL-Y3ZD74LM', state: 'interview',
    applicant: { name: 'كيرلس شريف عبدالله', gender: 'male', birthDate: '2006-01-09', phone: '0128 777 4411', guardianPhone: '0100 777 6622', email: 'kirollos.sh@example.com', address: 'فيصل — الترعة', schoolOrJob: 'طالب', schoolYear: 'الصف الثالث الثانوي', confessionFather: 'القمص يوحنا' },
    interview: { when: 'السبت ٢٧ ديسمبر ٦ مساءً' },
    history: [
      { step: 1, action: 'إنشاء طلب التحاق جديد', state: 'new', at: '2026-12-21T19:15:00Z' },
      { step: 2, action: 'تسجيل بيانات المتقدم', state: 'new', at: '2026-12-21T19:15:00Z' },
      { step: 3, action: 'إصدار رمز متابعة للطلب', state: 'new', at: '2026-12-21T19:15:00Z' },
      { step: 4, action: 'بدء مراجعة الطلب', state: 'reviewing', at: '2026-12-22T09:00:00Z', byName: 'مينا فايز' },
      { step: 5, action: 'تحديد موعد مقابلة', state: 'interview', at: '2026-12-22T09:20:00Z', byName: 'مينا فايز', note: 'السبت ٢٧ ديسمبر ٦ مساءً' },
    ],
    createdAt: '2026-12-21T19:15:00Z',
  },
  {
    id: 'APL-H6RF51KD', code: 'APL-H6RF51KD', state: 'accepted',
    applicant: { name: 'مريم هاني زكي', gender: 'female', birthDate: '2007-05-30', phone: '0100 333 2277', email: 'mariam.h@example.com', address: 'فيصل', schoolOrJob: 'طالبة', schoolYear: 'الصف الثاني الثانوي', confessionFather: 'القمص يوحنا' },
    interview: { when: 'السبت ٢٠ ديسمبر ٦ مساءً', doneAt: '2026-12-20T18:40:00Z', result: 'pass', note: 'متجاوبة' },
    decision: { at: '2026-12-20T19:00:00Z', byName: 'مينا فايز', reason: '' },
    history: [
      { step: 1, action: 'إنشاء طلب التحاق جديد', state: 'new', at: '2026-12-18T15:00:00Z' },
      { step: 2, action: 'تسجيل بيانات المتقدم', state: 'new', at: '2026-12-18T15:00:00Z' },
      { step: 3, action: 'إصدار رمز متابعة للطلب', state: 'new', at: '2026-12-18T15:00:00Z' },
      { step: 4, action: 'بدء مراجعة الطلب', state: 'reviewing', at: '2026-12-19T09:00:00Z', byName: 'مينا فايز' },
      { step: 5, action: 'تحديد موعد مقابلة', state: 'interview', at: '2026-12-19T09:15:00Z', byName: 'مينا فايز', note: 'السبت ٢٠ ديسمبر ٦ مساءً' },
      { step: 6, action: 'تسجيل نتيجة المقابلة', state: 'interview', at: '2026-12-20T18:40:00Z', byName: 'القمص يوحنا', note: 'متجاوبة' },
      { step: 7, action: 'قرار القبول', state: 'accepted', at: '2026-12-20T19:00:00Z', byName: 'مينا فايز' },
    ],
    createdAt: '2026-12-18T15:00:00Z',
  },
];

const COMPETITIONS = [
  { id: 'cp1', subject: 'اللاهوت الطقسي', bookId: 'book-1', bookTitle: 'الكتاب الأول', termId: '2026-T1', batchId: 'batch-current', questions: 10, maxScore: 20, date: '2026-12-13', createdBy: 'u-amin', createdByName: 'مينا فايز' },
  { id: 'cp2', subject: 'تاريخ الكنيسة', bookId: 'book-1', bookTitle: 'الكتاب الأول', termId: '2026-T1', batchId: 'batch-current', questions: 15, maxScore: 15, date: '2026-12-27', createdBy: 'u-amin', createdByName: 'مينا فايز' },
];

const COMPETITION_RESULTS = [
  { id: 'cp1_s1', competitionId: 'cp1', studentId: 's1', studentName: 'مارك رامي', score: 18, recordedByName: 'بيشوي سمير', batchId: 'batch-current', servantIds: ['u-servant'] },
  { id: 'cp1_s2', competitionId: 'cp1', studentId: 's2', studentName: 'أندرو ميلاد', score: 14, recordedByName: 'بيشوي سمير', batchId: 'batch-current', servantIds: ['u-servant'] },
  { id: 'cp1_s4', competitionId: 'cp1', studentId: 's4', studentName: 'يوسف نبيل', score: 11, recordedByName: 'بيشوي سمير', batchId: 'batch-current', servantIds: ['u-servant'] },
];

const ASSIGNMENTS = [
  { id: 'as1', title: 'تحضير درس الإيمان', kind: 'prep', description: 'التحضير من الكتاب الأول ص ١٢', batchId: 'batch-current', bookId: 'book-1', bookTitle: 'الكتاب الأول', termId: '2026-T1', dueDate: '2026-12-20', maxScore: 10, createdBy: 'u-amin', createdByName: 'مينا فايز' },
  { id: 'as2', title: 'واجب الأسرار السبعة', kind: 'homework', description: '', batchId: 'batch-current', bookId: 'book-1', bookTitle: 'الكتاب الأول', termId: '2026-T1', dueDate: '2026-12-27', maxScore: 15, createdBy: 'u-amin', createdByName: 'مينا فايز' },
];

const ASSIGNMENT_SUBMISSIONS = [
  { id: 'as1_s1', assignmentId: 'as1', studentId: 's1', studentName: 'مارك رامي', text: 'التحضير كامل مع المراجع', submittedAt: '2026-12-19T18:20:00.000Z', status: 'graded', score: 9, gradedByName: 'بيشوي سمير', servantIds: ['u-servant'], batchId: 'batch-current' },
  { id: 'as1_s2', assignmentId: 'as1', studentId: 's2', studentName: 'أندرو ميلاد', text: 'كتبت النقط الأساسية', submittedAt: '2026-12-22T19:00:00.000Z', status: 'late', score: null, servantIds: ['u-servant'], batchId: 'batch-current' },
];

const STUDENT_LEAVES = [
  { id: 'lv1', studentId: 's2', studentName: 'أندرو ميلاد', kind: 'postpone', reason: 'ظروف الدراسة في الثانوية العامة', startDate: '2026-12-01', endDate: '2027-02-01', decision: 'pending', createdByName: 'بيشوي سمير' },
  { id: 'lv2', studentId: 's3', studentName: 'كيرلس عماد', kind: 'interrupt', reason: 'انتقال الأسرة خارج المنطقة', startDate: '2026-11-15', decision: 'approved', decidedAt: '2026-12-20', decidedByName: 'مينا فايز', decisionNote: 'اتكلمت معاه وأكد الظرف' },
];


const CORRECTIONS = [
  {
    id: 'cr1', type: 'personalData', studentId: 's1', studentName: 'مارك رامي',
    requesterUid: 'u-student', requesterName: 'مارك رامي', requesterRole: 'student',
    target: 'رقم تليفون الدارس', currentValue: '0100 123 4567', requestedValue: '0100 765 4321',
    reason: 'الرقم القديم اتغير من سنة والرسائل بتوصل لغيره', evidence: 'صورة خط التليفون',
    state: 'reviewing', assigneeUid: 'u-amin', assigneeName: 'مينا فايز',
    history: [
      { at: '2026-12-23T18:10:00Z', state: 'new', action: 'تقديم الطلب', byName: 'مارك رامي' },
      { at: '2026-12-24T09:05:00Z', state: 'reviewing', action: 'بدء المراجعة', byName: 'مينا فايز' },
    ],
    createdAt: '2026-12-23T18:10:00Z',
  },
  {
    id: 'cr2', type: 'attendance', studentId: 's2', studentName: 'أندرو ميلاد',
    requesterUid: 'u-servant', requesterName: 'بيشوي سمير', requesterRole: 'servant',
    target: 'حضور السبت ١٩ ديسمبر', currentValue: 'غايب محاضرتين', requestedValue: 'حاضر متأخر ٣٥ دقيقة',
    reason: 'وصل ٦:٣٥ واتسجل غايب بالغلط', evidence: '',
    state: 'new',
    history: [{ at: '2026-12-24T19:20:00Z', state: 'new', action: 'تقديم الطلب', byName: 'بيشوي سمير' }],
    createdAt: '2026-12-24T19:20:00Z',
  },
  {
    id: 'cr3', type: 'examMark', studentId: 's2', studentName: 'أندرو ميلاد',
    requesterUid: 'u-servant', requesterName: 'بيشوي سمير', requesterRole: 'servant',
    target: 'درجة مادة علم النفس', currentValue: '٥٣', requestedValue: '٦٣',
    reason: 'الدرجة في الكشكول ٦٣ واتكتبت ٥٣', evidence: 'صورة ورقة الإجابة',
    state: 'accepted',
    decision: { at: '2026-12-24T20:00:00Z', byName: 'القمص يوحنا', reason: 'اتأكدت من ورقة الإجابة' },
    history: [
      { at: '2026-12-24T18:30:00Z', state: 'new', action: 'تقديم الطلب', byName: 'بيشوي سمير' },
      { at: '2026-12-24T19:00:00Z', state: 'reviewing', action: 'بدء المراجعة', byName: 'مينا فايز' },
      { at: '2026-12-24T20:00:00Z', state: 'accepted', action: 'قرار بالقبول', byName: 'القمص يوحنا', note: 'اتأكدت من ورقة الإجابة' },
    ],
    createdAt: '2026-12-24T18:30:00Z',
  },
  {
    id: 'cr4', type: 'note', studentId: 's4', studentName: 'يوسف نبيل',
    requesterUid: 'u-student', requesterName: 'يوسف نبيل', requesterRole: 'student',
    target: 'نوتة يوم ٢٠ ديسمبر', currentValue: 'مسجلة غلط على يوم ٢١', requestedValue: 'تتنقل ليوم ٢٠',
    reason: 'كتبتها بعد نص الليل فاتسجلت على اليوم اللي بعده', evidence: '',
    state: 'executed',
    executedAt: '2026-12-22T10:15:00Z', executedByName: 'مينا فايز',
    history: [
      { at: '2026-12-21T22:40:00Z', state: 'new', action: 'تقديم الطلب', byName: 'يوسف نبيل' },
      { at: '2026-12-22T09:30:00Z', state: 'accepted', action: 'قرار بالقبول', byName: 'مينا فايز', note: 'اليوم واضح من وقت الإرسال' },
      { at: '2026-12-22T10:15:00Z', state: 'executed', action: 'تسجيل تنفيذ التصحيح', byName: 'مينا فايز' },
    ],
    createdAt: '2026-12-21T22:40:00Z',
  },
  {
    id: 'cr5', type: 'eligibility', studentId: 's2', studentName: 'أندرو ميلاد',
    requesterUid: 'u-student', requesterName: 'أندرو ميلاد', requesterRole: 'student',
    target: 'أهلية دخول امتحان الترم', currentValue: 'غير مؤهل — أعمال السنة ٥٣.٦٪', requestedValue: 'مراجعة الحساب',
    reason: 'درجة التحضير محسوبة مرتين', evidence: '',
    state: 'rejected',
    decision: { at: '2026-12-23T12:00:00Z', byName: 'مينا فايز', reason: 'الحساب مطابق لكشف أعمال السنة ومفيش تكرار' },
    history: [
      { at: '2026-12-22T20:10:00Z', state: 'new', action: 'تقديم الطلب', byName: 'أندرو ميلاد' },
      { at: '2026-12-23T12:00:00Z', state: 'rejected', action: 'قرار بالرفض', byName: 'مينا فايز', note: 'الحساب مطابق لكشف أعمال السنة' },
    ],
    createdAt: '2026-12-22T20:10:00Z',
  },
];


const MAKEUP_SITTINGS = [
  { id: 'mk1', termId: '2026-T1', date: '2027-01-23', time: '18:00', note: 'لجنة التخلفات — قاعة التسبيح', createdByName: 'مينا فايز' },
];

const MAKEUP_RESULTS = [
  { id: 'mk1_s2_humanDevelopment', sittingId: 'mk1', studentId: 's2', studentName: 'أندرو ميلاد', termId: '2026-T1', attemptId: 's2_a1', subjectKey: 'humanDevelopment', subjectLabel: 'تنمية بشرية', originalMark: 47, mark: 64, maxScore: 100, recordedByName: 'مينا فايز' },
];


const POLICY_VERSIONS = [
  { id: 'pv1', key: 'notes', label: 'قواعد النوتة الروحية', previousValue: 'إنجيل وصلاة 60٪ · اعتراف 2 · تناول 1 · حرمان بعد 4 شهور', newValue: 'إنجيل وصلاة 65٪ · اعتراف 3 · تناول 2 · حرمان بعد 3 شهور', effectiveFrom: '2026-12-01', reason: 'قرار مجلس الخدمة بعد مراجعة الترم الأول', approvedByName: 'القمص يوحنا' },
  { id: 'pv2', key: 'attendanceWeights', label: 'أوزان الحضور والأسئلة', previousValue: 'حضور 60٪ + أسئلة 40٪', newValue: 'حضور 50٪ + أسئلة 50٪', effectiveFrom: '2026-11-15', reason: 'تسوية وزن الأسئلة مع الحضور', approvedByName: 'القمص يوحنا' },
];


const GRADUATIONS: any[] = [];

const COLLECTIONS: Record<string, any[]> = {
  users: ACCOUNTS,
  roles: ROLES,
  servants: [
    { id: 'sv1', code: 'SV-26-1042-KM7P', name: 'بيشوي سمير', phone: '01112223333', email: 'beshoy@example.com', accountType: 'أمين مساعد إعداد خدام', accountStatus: 'active', mfa: false, subjects: ['اللاهوت الطقسي', 'الكتاب المقدس'], roles: ['role-assistant'], scope: 'all', scopeTargets: ['الكل'], permissions: matrix(ALL, ['عرض', 'إنشاء', 'تعديل', 'اعتماد', 'تصدير']) },
  ],
  students: STUDENTS,
  batches: BATCHES,
  batchGroups: BATCH_GROUPS,
  attendance: ATTENDANCE,
  sessions: SESSIONS,
  offerings: OFFERINGS,
  spiritualNotes: NOTES,
  workScores: COURSEWORK,
  examResults: EXAM_RESULTS,
  examSchedules: EXAM_SCHEDULES,
  termResults: TERM_RESULTS,
  examMarkRequests: MARK_REQUESTS,
  notifications: NOTIFICATIONS,
  attempts: ATTEMPTS,
  applications: APPLICATIONS,
  corrections: CORRECTIONS,
  makeupSittings: MAKEUP_SITTINGS,
  makeupResults: MAKEUP_RESULTS,
  policyVersions: POLICY_VERSIONS,
  graduations: GRADUATIONS,
  studentLeaves: STUDENT_LEAVES,
  assignments: ASSIGNMENTS,
  competitions: COMPETITIONS,
  competitionResults: COMPETITION_RESULTS,
  assignmentSubmissions: ASSIGNMENT_SUBMISSIONS,
  terms: [{ id: '2026-T1', name: 'الترم الأول ٢٠٢٦', startDate: '2026-07-01', endDate: '2026-12-31' }],
  books: [{ id: 'book-1', number: 1, title: 'الكتاب الأول' }],
};

const DOCS: Record<string, any> = {
  ['users/' + UID]: USERS[ROLE] ?? USERS.developer,
  'settings/system': {
    ...BASE_SETTINGS,
    service: {
      ...(BASE_SETTINGS.service ?? { name: '', systemName: 'نظام إعداد خدام', news: '', logo: '' }),
      news: '',
    },
  },
  'meta/bootstrap': { uid: 'u-developer' },
  ...Object.fromEntries(STUDENTS.map((s) => [`students/${s.id}`, s])),
  ...Object.fromEntries(BATCHES.map((b) => [`batches/${b.id}`, b])),
  ...Object.fromEntries(SESSIONS.map((s) => [`sessions/${s.id}`, s])),
  ...Object.fromEntries(APPLICATIONS.map((a) => [`applications/${a.id}`, a])),
};

function docPath(segments: string[]) {
  return segments.join('/');
}

export function initializeApp() {
  return {};
}
export function deleteApp() {
  return Promise.resolve();
}
export function getAuth() {
  return { currentUser: USERS[ROLE] ?? null };
}
export function connectAuthEmulator() {}
export function connectFirestoreEmulator() {}
export function initializeFirestore() {
  return {};
}
export function persistentLocalCache() {
  return {};
}
export const browserLocalPersistence = {};
export function setPersistence() {
  return Promise.resolve();
}
export function onAuthStateChanged(_auth: unknown, cb: (u: any) => void) {
  const user = ROLE === 'anon' ? null : USERS[ROLE] ?? USERS.developer;
  setTimeout(() => cb(user), 30);
  return () => undefined;
}
export function signInWithEmailAndPassword() {
  return Promise.resolve({ user: USERS[ROLE] });
}
export function createUserWithEmailAndPassword() {
  return Promise.resolve({ user: USERS[ROLE] });
}
export function signOut() {
  return Promise.resolve();
}
export function sendPasswordResetEmail() {
  return Promise.resolve();
}

export function doc(_db: unknown, ...path: string[]) {
  return { __doc: docPath(path) };
}
export function collection(_db: unknown, name: string) {
  return { __col: name };
}
export function query(base: any, ...clauses: any[]) {
  return { ...base, __clauses: clauses };
}
export function where(field: string, op: string, value: any) {
  return { __where: { field, op, value } };
}
export function orderBy(field: string, dir: string) {
  return { __order: { field, dir } };
}
export function limit(n: number) {
  return { __limit: n };
}

function applyClauses(rows: any[], clauses: any[] = []) {
  let out = [...rows];
  for (const c of clauses) {
    if (c?.__where) {
      const { field, op, value } = c.__where;
      out = out.filter((r) => (op === '==' ? r[field] === value : true));
    }
  }
  for (const c of clauses) {
    if (c?.__order) {
      const { field, dir } = c.__order;
      out.sort((a, b) => (a[field] > b[field] ? 1 : a[field] < b[field] ? -1 : 0) * (dir === 'desc' ? -1 : 1));
    }
  }
  return out;
}

export async function getDocs(ref: any) {
  const name = ref?.__col ?? '';
  const rows = applyClauses(COLLECTIONS[name] ?? [], ref?.__clauses ?? []);
  return {
    empty: rows.length === 0,
    docs: rows.map((r) => ({ id: r.id, data: () => r })),
    forEach: (fn: any) => rows.forEach((r) => fn({ id: r.id, data: () => r })),
  };
}

export async function getDoc(ref: any) {
  const path = ref?.__doc ?? '';
  const found = params.has('bootstrap') && path === 'meta/bootstrap' ? undefined : DOCS[path];
  return {
    exists: () => Boolean(found),
    id: path.split('/').pop(),
    data: () => found,
  };
}

export async function setDoc() {}
export async function updateDoc() {}
export async function addDoc() {
  return { id: 'mock-id' };
}
export async function deleteDoc() {}
export function writeBatch() {
  return { set() {}, commit: () => Promise.resolve() };
}
export function runTransaction(_db: unknown, fn: any) {
  return fn({ get: async () => ({ exists: () => false, data: () => ({}) }), set() {} });
}
export function serverTimestamp() {
  return new Date();
}
export const Timestamp = {
  fromDate: (d: Date) => ({ toDate: () => d }),
  now: () => ({ toDate: () => new Date() }),
};
