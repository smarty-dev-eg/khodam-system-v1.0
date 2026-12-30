/** فئات الحسابات الستة زي جدول الصلاحيات في الخطة. */
export type Role = 'student' | 'servant' | 'amin' | 'assistant' | 'priest' | 'developer';

export const ROLE_LABELS: Record<Role, string> = {
  student: 'دارس',
  servant: 'خادم',
  amin: 'أمين خدمة',
  assistant: 'أمين مساعد',
  priest: 'أب كاهن',
  developer: 'مسؤول النظام',
};

/** تبويبات صفحة الدخول: تبويب الأب الكاهن بيقبل أعلى صلاحية كمان. */
export type LoginTab = 'student' | 'servant' | 'amin' | 'assistant' | 'priest';

export const LOGIN_TABS: { id: LoginTab; label: string; hint: string }[] = [
  { id: 'student', label: 'الدارس', hint: 'بكودك الشخصي وبريدك المسجل' },
  { id: 'servant', label: 'الخادم', hint: 'بالبريد وكلمة السر' },
  { id: 'amin', label: 'أمين الخدمة', hint: 'بالبريد وكلمة السر' },
  { id: 'assistant', label: 'أمين مساعد', hint: 'بالبريد وكلمة السر' },
  { id: 'priest', label: 'الأب الكاهن', hint: 'كل الصلاحيات والاعتماد النهائي والإعدادات' },
];

export interface AppUser {
  uid: string;
  email: string;
  name: string;
  role: Role;
  status: 'active' | 'suspended';
  linkedId?: string; // studentId أو servantId
  batchId?: string;
}

export type StudentStatus =
  | 'active'
  | 'listener'
  | 'postponed'
  | 'interrupted'
  | 'withdrawn'
  | 'graduated';

export interface StudentDoc {
  /** اسم الملف والمقاس والنوع — الملف نفسه مش بيتخزن في Firestore */
  name: string;
  type: string;
  size: number;
  uploadedAt?: string;
}

export interface Student {
  id: string;
  code: string;
  name: string;
  email: string;
  phone?: string;
  /** الرقم التسلسلي في سجلات الخدمة (اختياري) */
  serialNumber?: string;
  /** الدياكونية (اختياري) */
  deaconry?: string;
  batchId: string;
  /** المجموعة جوه الدفعة (§4.3) — نص حر بيقترحه النظام من المجموعات المستخدمة */
  group?: string;
  /** سجل نقل الدارس بين المجموعات — السجلات القديمة بتفضل مربوطة بالدارس نفسه */
  groupHistory?: { group: string; at: string; by: string }[];
  status: StudentStatus;
  /**
   * الحالة التفصيلية (RF-STU-07 / §6.1) — آلة الحالة في `src/lib/studentState.ts`.
   * السجلات القديمة ممكن تكون من غيرها، فبتتقرا من `status`.
   */
  state?: string;
  /** سجل انتقالات الحالة — مين نقلها، امتى، وليه */
  stateHistory?: {
    from: string;
    to: string;
    code?: string;
    by: string;
    byName?: string;
    reason?: string;
    at?: unknown;
  }[];
  joinedTermId?: string;
  /** الخدام المسؤولين عن الدارس ده (uid) — القواعد بتعتمد عليهم في القراءة */
  servantIds?: string[];
  /** آخر مستوى تنبيه غياب اتبعت للدارس — عشان التنبيه ما يتكررش على نفس المستوى */
  absenceAlertLevel?: 'ok' | 'warning' | 'over';
  // ---------- استمارة الدارس ----------
  gender?: 'male' | 'female';
  birthDate?: string;
  nationalId?: string;
  schoolOrJob?: string;
  schoolYear?: string;
  enrollmentYear?: string;
  khodamYear?: string;
  khodamBook?: string;
  deaconRank?: string;
  /** حالة الدارس التفصيلية (القيمة اللي بتتحفظ من الاستمارة) */
  studentState?: string;
  registrationSystem?: string;
  guardianPhone?: string;
  extraPhone?: string;
  address?: string;
  fatherName?: string;
  motherName?: string;
  fatherPhone?: string;
  motherPhone?: string;
  sistersCount?: string;
  studentOrder?: string;
  church?: string;
  /** أب الاعتراف (§4.3) */
  confessionFather?: string;
  priestName?: string;
  churchArea?: string;
  documents?: Record<string, StudentDoc>;
  formReceived?: boolean;
  feePaid?: boolean;
  feeAmount?: string;
  feeDate?: string;
  notes?: string;
  /** استيراد تاريخي (§15.2): مصدر الصف وتاريخ إدخاله */
  importRun?: { fileName: string; importedAt: string; importedBy: string; importedByName: string };
  /** المستورد مش معتمد تلقائيًا — بيتحول true لما حد يراجعه */
  verified?: boolean;
  verifiedBy?: string;
  verifiedByName?: string;
  verifiedAt?: unknown;
  createdAt?: unknown;
  createdBy?: string;
  updatedAt?: unknown;
  updatedBy?: string;
}

/** قيم «حالة الدارس» زي ما سامي عدّدها. */
export const STUDENT_STATES = [
  'متقدم',
  'في انتظار المقابلة',
  'مقبول',
  'دارس حالي',
  'مستمر',
  'مؤجل',
  'مستمع',
  'منقطع',
  'عائد للدراسة',
  'معيد',
  'راسب',
  'مستكمل لمتطلبات البرنامج',
  'متخرج',
  'منسحب',
  'غير نشط',
  'نشط',
  'ناجح',
  'عائد',
  'مستكمل',
  'خريج',
] as const;

/** حالة الدارس التفصيلية -> الحالة المختصرة اللي الشاشات القديمة بتقراها. */
export function statusFromState(state?: string): StudentStatus {
  switch (state) {
    case 'مستمع':
      return 'listener';
    case 'مؤجل':
      return 'postponed';
    case 'منقطع':
      return 'interrupted';
    case 'منسحب':
    case 'غير نشط':
      return 'withdrawn';
    case 'خريج':
    case 'متخرج':
      return 'graduated';
    default:
      return 'active';
  }
}

// ---------- الخادم واستمارته ----------
export const SERVANT_SUBJECTS = [
  'اللاهوت الطقسي',
  'اللاهوت العقيدي',
  'تاريخ الكنيسة',
  'التنمية البشرية',
  'علم النفس',
  'الكتاب المقدس',
  'اللاهوت الرعوي',
  'اللاهوت المقارن',
] as const;

export const SERVANT_ROLES: { key: string; label: string; desc: string }[] = [
  { key: 'priest', label: 'الأب الكاهن', desc: 'السلطة النهائية في القرارات الأكاديمية والإدارية والروحية' },
  { key: 'amin', label: 'أمين خدمة إعداد الخدام', desc: 'إدارة الخدمة كاملة وفق التكليف المعتمد' },
  { key: 'assistant', label: 'أمين مساعد إعداد الخدام', desc: 'تكليف مستقل بصلاحيات محددة عن أمين الخدمة' },
  { key: 'service_lead', label: 'مسؤول خدمة', desc: 'مسؤول تشغيلي عن خدمة محددة وتوزيع مهامها' },
  { key: 'class_lead', label: 'مسؤول أسرة/فصل', desc: 'يسجل غياب فصله + يرى الدرجات + يسجل النوتة الروحية' },
  { key: 'attendance_lead', label: 'مسؤول الحضور والافتقاد', desc: 'متابعة الحضور والافتقاد' },
  { key: 'notes_lead', label: 'مسؤول النوتة الروحية', desc: 'متابعة النوتة الروحية واعتمادها' },
  { key: 'contests_lead', label: 'مسؤول المسابقات والمنهج', desc: 'المسابقات والمنهج الدراسي' },
  { key: 'control_lead', label: 'مسؤول الكنترول والامتحانات', desc: 'الكنترول والامتحانات' },
  { key: 'subject_lead', label: 'مسؤول مادة', desc: 'يرى ويعدل درجات مادته فقط' },
  { key: 'admin_control', label: 'خادم إداري كنترولي', desc: 'يختار الفصول المسؤولة + يضيف دارسين' },
  { key: 'observer', label: 'مراقب', desc: 'عرض فقط ضمن نطاق البيانات المحدد' },
  { key: 'student', label: 'طالب', desc: 'ملفه وبياناته الأكاديمية فقط' },
];

export const PERMISSION_RESOURCES = [
  'الطلاب والملفات الأكاديمية',
  'الخدام والمسؤولون',
  'الحضور والغياب',
  'الدرجات والامتحانات',
  'النوتة الروحية',
  'الكتب والمناهج والدفعات',
  'التقارير',
  'إعدادات النظام',
  'سجل التدقيق',
] as const;

export const PERMISSION_ACTIONS = [
  'عرض',
  'إنشاء',
  'تعديل',
  'أرشفة',
  'اعتماد',
  'تصدير',
  'إدارة مستخدمين',
  'إدارة إعدادات',
  'إدارة صلاحيات',
  'سجل التدقيق',
] as const;

export type PermissionMatrix = Record<string, Record<string, boolean>>;

export interface Servant {
  id: string;
  code: string;
  name: string;
  phone: string;
  email: string;
  /** نوع الحساب زي ما الاستمارة بتسميه */
  accountType: string;
  /**
   * دور الخدمة من تصنيف صاحب الخدمة (١٢ دور في ٣ مجموعات) — تكليف مش فئة،
   * فأي خادم ممكن يتكلف أي دور، والصلاحية الفعلية من `roles` و`permissions`.
   */
  serviceRole?: string;
  accountStatus: 'active' | 'pending' | 'suspended';
  mfa: boolean;
  subjects: string[];
  roles: string[];
  scope: 'assigned' | 'classes' | 'all';
  scopeTargets: string[];
  permissions: PermissionMatrix;
  createdAt?: unknown;
  createdBy?: string;
  updatedAt?: unknown;
  updatedBy?: string;
}

/** مصفوفة فاضية (كل الصلاحيات مقفولة). */
export function emptyMatrix(): PermissionMatrix {
  const m: PermissionMatrix = {};
  for (const r of PERMISSION_RESOURCES) {
    m[r] = {};
    for (const a of PERMISSION_ACTIONS) m[r][a] = false;
  }
  return m;
}

export type BatchStatus = 'preparing' | 'active' | 'archived';

export interface Batch {
  id: string;
  name: string;
  /** سنة الدفعة كما كتبها أمين الخدمة (نص حر) */
  year?: string;
  /** مرحلة الدفعة: تحت التجهيز / شغالة / مقفولة */
  status?: BatchStatus;
  intakeTermId?: string;
  startBookId?: string;
  servantIds?: string[];
  studentCount?: number;
  /** الدفعة مقفولة في الأرشيف — مفيش حذف، السجلات تحتها زي ما هي (§15.4) */
  archived?: boolean;
  archivedAt?: unknown;
  archivedBy?: string;
  archivedByName?: string;
  restoredAt?: unknown;
  restoredBy?: string;
}

/** مجموعة جوه دفعة: اسم وسعة اختيارية. الدارس بيتسجل باسم المجموعة. */
export interface BatchGroup {
  id: string;
  batchId: string;
  name: string;
  capacity?: number;
  order?: number;
  createdAt?: unknown;
  createdBy?: string;
  createdByName?: string;
}

export interface Term {
  id: string;
  name: string;
  startDate: string;
  endDate: string;
  saturdays?: string[];
}

export interface Session {
  id: string;
  offeringId: string;
  date: string; // YYYY-MM-DD
  status: 'scheduled' | 'held' | 'cancelled';
  lectures?: { no: number; title?: string; servantId?: string }[];
}

export interface LectureAbsence {
  status: 'present' | 'absent';
  absenceUnits: number;
  /** درجة أسئلة المحاضرة دي (من questionsMaxScore في الإعدادات) */
  questionsScore?: number;
}

export interface AttendanceRecord {
  id: string;
  /** حالة الحضور السبعة (RF-ATT-03) — لو مش محفوظة بتتشتق من وحدات الغياب */
  state?: 'present' | 'absent' | 'late' | 'partial' | 'excused' | 'exceptional' | 'cancelled';
  enrollmentId?: string;
  studentId: string;
  sessionId: string;
  date: string;
  arrivedAt?: string; // HH:mm
  minutesLate: number;
  lectures: LectureAbsence[];
  /** مجموع أسئلة المحاضرتين — محفوظ للتقارير السريعة */
  questionsScore: number;
  fullAbsence: boolean;
  recordedBy: string;
  recordedAt?: unknown;
}

export type NoteStatus = 'draft' | 'submitted' | 'reviewed';

export interface SpiritualNote {
  id: string; // studentId_date
  studentId: string;
  date: string; // YYYY-MM-DD
  items: Record<string, boolean>;
  note?: string;
  /** بداية اليوم كـ Timestamp — قواعد الأمان بتقارن بيه عشان تقفل الأيام القديمة. */
  dayTs?: unknown;
  status: NoteStatus;
  reviewedBy?: string;
  reviewedAt?: unknown;
  reviewNote?: string;
  updatedAt?: unknown;
}
