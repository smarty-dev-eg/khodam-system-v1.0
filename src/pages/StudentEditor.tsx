import { useEffect, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { useAuth } from '../lib/auth';
import {
  createStudent,
  getStudent,
  listAllAttendance,
  listBatches,
  listServants,
  listStudents,
  updateStudent,
} from '../lib/data';
import { previewStudentCode } from '../lib/codes';
import { bookOptionsFor, listBooks } from '../lib/examSchedule';
import { createEnrollment, updateEnrollment, EnrollmentExistsError } from '../lib/enrollments';
import { listTerms } from '../lib/data';
import { withdrawAttemptsForStudent } from '../lib/attempts';
import { useSettings } from '../lib/settings';
import { todayISO } from '../lib/dates';
import { summarizeAttendance } from '../lib/attendance';
import { standingFor, STANDING_CLASS, STANDING_LABEL } from '../lib/absence';
import { useToast } from '../components/Toast';
import Icon from '../components/Icon';
import StudentStatusCard from '../components/StudentStatusCard';
import StudentLeavesCard from '../components/StudentLeavesCard';
import {
  STUDENT_STATES,
  statusFromState,
  type AttendanceRecord,
  type Batch,
  type Student,
  type StudentDoc,
} from '../lib/types';
import {
  moveStudentState,
  nextStates,
  stateFromLegacy,
  STUDENT_STATE_LABEL,
  type StudentState,
} from '../lib/studentState';

const GENDERS = [
  { value: 'male', label: 'ذكر' },
  { value: 'female', label: 'أنثى' },
];

const SCHOOL_YEARS = [
  'الصف الأول الثانوي',
  'الصف الثاني الثانوي',
  'الصف الثالث الثانوي',
  'شباب',
  'خريجين',
  'أولياء أمور',
];

const ENROLLMENT_YEARS = Array.from({ length: 11 }, (_, i) => String(2017 + i));

const KHODAM_YEARS = ['السنة الأولى', 'السنة الثانية'];
// الكتب بتيجي من مجموعة books في Firestore — مفيش أسماء كتب مكتوبة في الكود.
const DEACON_RANKS = ['أبصالطس', 'أغنسطس', 'لم يتم الرسامة'];
const REGISTRATION_SYSTEMS = ['نظام جديد', 'نظام قديم'];

const DOCUMENTS: { key: string; label: string; pdf?: boolean }[] = [
  { key: 'photo', label: 'الصورة الشخصية' },
  { key: 'form', label: 'صورة الاستمارة' },
  { key: 'birth', label: 'شهادة الميلاد', pdf: true },
  { key: 'idFront', label: 'البطاقة (وجه)' },
  { key: 'idBack', label: 'البطاقة (ظهر)' },
];


type FormState = Record<string, string | boolean | undefined>;

export default function StudentEditor() {
  const { id } = useParams();
  const isNew = !id;
  const navigate = useNavigate();
  const { profile } = useAuth();
  const { settings, error: settingsError } = useSettings();
  const toast = useToast();

  const [batches, setBatches] = useState<Batch[]>([]);
  // تسجيل الترم (RF-STU-02/03): الكتاب بيتحفظ على التسجيل مش على ملف الدارس.
  const [activeTermId, setActiveTermId] = useState('');
  const [bookRows, setBookRows] = useState<{ id: string; title: string }[]>([]);
  const [servants, setServants] = useState<{ uid: string; name: string; email: string }[]>([]);
  const [servantIds, setServantIds] = useState<string[]>([]);
  const [attendance, setAttendance] = useState<AttendanceRecord[]>([]);
  const [docs, setDocs] = useState<Record<string, StudentDoc>>({});
  const [student, setStudent] = useState<Student | null>(null);
  const [groupOptions, setGroupOptions] = useState<string[]>([]);
  const [bookOptions, setBookOptions] = useState<string[]>([]);
  const [code, setCode] = useState('');
  const [savedCode, setSavedCode] = useState('');
  const [form, setForm] = useState<FormState>({ studentState: 'متقدم' });
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState<string | null>(null);
  /** حالة الدارس التفصيلية (RF-STU-07) — بتقرا من الملف وبتتغير بالانتقالات المسموحة بس */
  const [stateKey, setStateKey] = useState<StudentState | null>(null);
  const [nextState, setNextState] = useState<StudentState | ''>('');
  const [stateReason, setStateReason] = useState('');
  const [stateBusy, setStateBusy] = useState(false);
  const [copied, setCopied] = useState(false);

  const set = (key: string, value: string | boolean) => {
    setForm((prev) => ({ ...prev, [key]: value }));
    setErrors((prev) => {
      if (!prev[key]) return prev;
      const next = { ...prev };
      delete next[key];
      return next;
    });
  };
  const v = (key: string) => String(form[key] ?? '');

  /**
   * تسجيل الترم: واحد لكل دارس في الترم (RF-STU-02)، والكتاب من التسجيل
   * مش من الدفعة (RF-STU-03). لو التسجيل موجود بيتحدّث، ما بيتكررش.
   */
  const syncEnrollment = async (
    student: { id: string; name: string; batchId: string; group?: string },
    bookTitle: string,
  ) => {
    if (!profile || !activeTermId || !bookTitle) return;
    const book = bookRows.find((b) => b.title === bookTitle) ?? bookRows[0];
    if (!book) return;
    const actor = { uid: profile.uid, name: profile.name };
    try {
      await createEnrollment(
        {
          student: { id: student.id, name: student.name, batchId: student.batchId, group: student.group },
          termId: activeTermId,
          bookId: book.id,
          bookTitle: book.title,
          startDate: todayISO(),
        },
        actor,
      );
    } catch (e) {
      if (!(e instanceof EnrollmentExistsError)) throw e;
      await updateEnrollment(student.id, activeTermId, {
        bookId: book.id,
        bookTitle: book.title,
        batchId: student.batchId,
        ...(student.group ? { group: student.group } : {}),
      });
    }
  };

  useEffect(() => {
    listServants().then(setServants).catch(() => undefined);
    listBatches().then(setBatches).catch(() => undefined);
    listBooks()
      .then((rows) => {
        setBookOptions(rows.map((b) => b.title).filter(Boolean));
        setBookRows(rows.map((b) => ({ id: b.id, title: b.title })).filter((b) => b.title));
      })
      .catch(() => undefined);
    listTerms()
      .then((terms) => {
        const today = new Date().toISOString().slice(0, 10);
        const active =
          terms.find((t) => t.startDate <= today && today <= t.endDate) ??
          terms.slice().sort((a, b) => b.startDate.localeCompare(a.startDate))[0];
        setActiveTermId(active?.id ?? '');
      })
      .catch(() => undefined);
    // المجموعات مش معرّفة في الإعدادات لسه، فالاقتراحات بتيجي من المجموعات المستخدمة فعلًا
    listStudents()
      .then((rows) =>
        setGroupOptions(
          Array.from(new Set(rows.map((r) => (r.group ?? '').trim()).filter(Boolean))).sort(),
        ),
      )
      .catch(() => undefined);
    if (id) {
      listAllAttendance()
        .then((rows) => setAttendance(rows.filter((r) => r.studentId === id) as unknown as AttendanceRecord[]))
        .catch(() => undefined);
    }
  }, [id]);

  // كود مقترح للاستمارة الجديدة
  useEffect(() => {
    if (isNew && settings && !code) setCode(previewStudentCode(settings));
  }, [isNew, settings, code]);

  useEffect(() => {
    if (isNew || !id) return;
    getStudent(id)
      .then((s) => {
        if (!s) return setError('الدارس مش موجود.');
        setStudent(s);
        setStateKey((s.state as StudentState) ?? stateFromLegacy(s.status));
        setCode(s.code);
        setSavedCode(s.code);
        setServantIds(s.servantIds ?? []);
        setDocs(s.documents ?? {});
        setForm({
          name: s.name ?? '',
          email: s.email ?? '',
          phone: s.phone ?? '',
          gender: s.gender ?? 'male',
          birthDate: s.birthDate ?? '',
          nationalId: s.nationalId ?? '',
          schoolOrJob: s.schoolOrJob ?? '',
          schoolYear: s.schoolYear ?? '',
          enrollmentYear: s.enrollmentYear ?? '',
          khodamYear: s.khodamYear ?? '',
          khodamBook: s.khodamBook ?? '',
          group: s.group ?? '',
          confessionFather: s.confessionFather ?? '',
          deaconRank: s.deaconRank ?? s.deaconry ?? '',
          studentState: s.studentState ?? 'دارس حالي',
          registrationSystem: s.registrationSystem ?? 'نظام جديد',
          guardianPhone: s.guardianPhone ?? '',
          extraPhone: s.extraPhone ?? '',
          address: s.address ?? '',
          fatherName: s.fatherName ?? '',
          motherName: s.motherName ?? '',
          fatherPhone: s.fatherPhone ?? '',
          motherPhone: s.motherPhone ?? '',
          sistersCount: s.sistersCount ?? '',
          studentOrder: s.studentOrder ?? '',
          church: s.church ?? '',
          priestName: s.priestName ?? '',
          churchArea: s.churchArea ?? '',
          formReceived: Boolean(s.formReceived),
          feePaid: Boolean(s.feePaid),
          feeAmount: s.feeAmount ?? '',
          feeDate: s.feeDate ?? '',
          notes: s.notes ?? '',
        });
      })
      .catch((e: Error) => setError(e.message));
  }, [id, isNew]);

  const summary =
    !isNew && settings && attendance.length > 0
      ? summarizeAttendance(attendance, settings, attendance.length)
      : null;

  const copyCode = async () => {
    try {
      await navigator.clipboard.writeText(code);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1600);
    } catch {
      setError('المتصفح منع النسخ — انسخ الكود بإيدك.');
    }
  };

  const regenerate = () => {
    if (!settings) return;
    if (!isNew) {
      setError('الكود ثابت بعد إنشاء الملف — مش بيتغير.');
      return;
    }
    setCode(previewStudentCode(settings));
    setCopied(false);
  };

  const validate = () => {
    const e: Record<string, string> = {};
    if (!v('name').trim()) e.name = 'الاسم مطلوب';
    if (!v('email').trim()) e.email = 'البريد الإلكتروني مطلوب';
    else if (!/^\S+@\S+\.\S+$/.test(v('email'))) e.email = 'البريد مش مكتوب صح';
    if (!v('phone').trim()) e.phone = 'هاتف الدارس مطلوب';
    if (!v('gender')) e.gender = 'اختار النوع';
    if (!v('schoolYear')) e.schoolYear = 'السنة الدراسية مطلوبة';
    if (!v('enrollmentYear')) e.enrollmentYear = 'دفعة التسجيل مطلوبة';
    if (!v('khodamYear')) e.khodamYear = 'السنة الدراسية في إعداد الخدام مطلوبة';
    if (!v('khodamBook')) e.khodamBook = 'الكتاب الدراسي مطلوب';
    setErrors(e);
    return Object.keys(e).length === 0;
  };

  const submit = async (ev: React.FormEvent) => {
    ev.preventDefault();
    if (!profile) return;
    setError(null);
    setSaved(null);
    if (!validate()) {
      setError('في حقول مطلوبة ناقصة — شوف العلامات الحمرا تحت الحقول.');
      return;
    }
    if (isNew && !settings) {
      setError(settingsError ?? 'الإعدادات لسه بتتحمل.');
      return;
    }
    setBusy(true);
    try {
      const extra: Partial<Student> = {
        gender: v('gender') === 'female' ? 'female' : 'male',
        birthDate: v('birthDate'),
        nationalId: v('nationalId'),
        schoolOrJob: v('schoolOrJob'),
        schoolYear: v('schoolYear'),
        enrollmentYear: v('enrollmentYear'),
        khodamYear: v('khodamYear'),
        khodamBook: v('khodamBook'),
        group: v('group').trim(),
        confessionFather: v('confessionFather'),
        deaconRank: v('deaconRank'),
        deaconry: v('deaconRank'),
        studentState: v('studentState'),
        registrationSystem: v('registrationSystem'),
        guardianPhone: v('guardianPhone'),
        extraPhone: v('extraPhone'),
        address: v('address'),
        fatherName: v('fatherName'),
        motherName: v('motherName'),
        fatherPhone: v('fatherPhone'),
        motherPhone: v('motherPhone'),
        sistersCount: v('sistersCount'),
        studentOrder: v('studentOrder'),
        church: v('church'),
        priestName: v('priestName'),
        churchArea: v('churchArea'),
        documents: docs,
        formReceived: Boolean(form.formReceived),
        feePaid: Boolean(form.feePaid),
        feeAmount: v('feeAmount'),
        feeDate: v('feeDate'),
        notes: v('notes'),
        status: statusFromState(v('studentState')),
      };

      if (isNew) {
        if (!settings) throw new Error('الإعدادات لسه بتتحمل.');
        const created = await createStudent(
          {
            name: v('name'),
            email: v('email'),
            phone: v('phone'),
            batchId: batches[0]?.id ?? '',
            password: code,
            code,
            servantIds,
            extra,
          },
          settings,
          { uid: profile.uid, name: profile.name },
        );
        setSavedCode(created.code);
        // تسجيل الترم: بيتعمل مع إنشاء الملف، والكتاب بيتحفظ على التسجيل
        await syncEnrollment(
          { id: created.id, name: created.name, batchId: created.batchId, group: created.group },
          created.khodamBook ?? v('khodamBook'),
        ).catch(() => undefined);
        setSaved(
          `اتضاف ${created.name} بكود ${created.code} — والكود ده هو كلمة السر الأولية للدارس. سلّمهوله.`,
        );
        toast.push('اتحفظ ملف الدارس.');
        navigate(`/app/students/${created.id}`, { replace: true });
      } else if (id) {
        await updateStudent(id, { ...extra, name: v('name').trim(), email: v('email').trim(), phone: v('phone').trim(), servantIds }, profile.uid);
        // الكتاب/المجموعة على التسجيل يتزامنوا مع الملف في التعديل
        await syncEnrollment(
          { id, name: v('name').trim(), batchId: v('batchId'), group: v('group') },
          v('khodamBook'),
        ).catch(() => undefined);
        // لو الدارس بقى «منسحب»، محاولاته المفتوحة بتنسحب معاه.
        if (extra.status === 'withdrawn') {
          await withdrawAttemptsForStudent(id).catch(() => undefined);
        }
        toast.push('اتحفظت التعديلات.');
      }
    } catch (err) {
      const msg = (err as Error).message;
      setError(msg.includes('email-already-in-use') ? 'البريد ده معمول بيه حساب قبل كده.' : msg);
    } finally {
      setBusy(false);
    }
  };

  /**
   * نقل حالة الدارس: الشاشة بتعرض الانتقالات المرسومة بس،
   * والدالة نفسها بترفض أي انتقال تاني برمز STATE_TRANSITION_NOT_ALLOWED.
   */
  const changeState = async () => {
    if (!id || !nextState || !profile) return;
    setStateBusy(true);
    setError(null);
    try {
      await moveStudentState(id, nextState as StudentState, { uid: profile.uid, name: profile.name }, stateReason);
      const fresh = await getStudent(id);
      setStudent(fresh);
      setStateKey((fresh?.state as StudentState) ?? stateFromLegacy(fresh?.status));
      setForm((prev) => ({ ...prev, studentState: STUDENT_STATE_LABEL[nextState as StudentState] }));
      setNextState('');
      setStateReason('');
      toast.push(`اتنقلت الحالة لـ«${STUDENT_STATE_LABEL[nextState as StudentState]}».`);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setStateBusy(false);
    }
  };

  const Field = ({
    k,
    label,
    required,
    type = 'text',
    options,
    hint,
    dir,
    full,
  }: {
    k: string;
    label: string;
    required?: boolean;
    type?: string;
    options?: readonly string[] | { value: string; label: string }[];
    hint?: string;
    dir?: 'ltr' | 'rtl';
    full?: boolean;
  }) => (
    <div className="form-group" style={full ? { gridColumn: '1 / -1' } : undefined}>
      <label htmlFor={k}>
        {label} {required && <span style={{ color: 'var(--bad)' }}>*</span>}
      </label>
      {options ? (
        <select
          id={k}
          value={v(k)}
          onChange={(e) => set(k, e.target.value)}
          className={errors[k] ? 'is-invalid' : undefined}
        >
          <option value="">اختار</option>
          {options.map((o) =>
            typeof o === 'string' ? (
              <option key={o} value={o}>
                {o}
              </option>
            ) : (
              <option key={o.value} value={o.value}>
                {o.label}
              </option>
            ),
          )}
        </select>
      ) : (
        <input
          id={k}
          type={type}
          dir={dir}
          value={v(k)}
          onChange={(e) => set(k, e.target.value)}
          className={errors[k] ? 'is-invalid' : undefined}
        />
      )}
      {hint && <div className="footnote">{hint}</div>}
      {errors[k] && <span className="field-error-msg">{errors[k]}</span>}
    </div>
  );

  return (
    <>
      <div className="page-head">
        <div>
          <h1>{isNew ? 'إضافة دارس جديد' : 'ملف الدارس'}</h1>
          <p className="sub">
            <Link to="/app/students">← الدارسين</Link>
            {profile ? ' · بيتسجل بواسطة المسؤول اللي داخل دلوقتي' : ''}
          </p>
        </div>
        <div className="acts">
          <Link className="btn btn-outline" to="/app/students">
            إلغاء
          </Link>
        </div>
      </div>

      <div className="code-display">
        <div className="code-label">كود الدارس (تلقائي)</div>
        <div className="code-value" dir="ltr">
          {code || '—'}
        </div>
        <div className="code-actions">
          <button type="button" className="btn btn-gold btn-sm" onClick={copyCode}>
            <Icon name="clipboard" size={16} /> {copied ? 'اتنسخ' : 'نسخ'}
          </button>
          <button type="button" className="btn btn-outline btn-sm" onClick={regenerate}>
            <Icon name="refresh" size={16} /> تغيير
          </button>
        </div>
        <p className="footnote" style={{ color: 'var(--on-navy-muted)', marginTop: 10 }}>
          الكود ده هو كلمة السر الأولية للدارس — يتسلّم له مع أول دخول.
          {!isNew && savedCode ? ' الكود ثابت ومش بيتغير بعد إنشاء الملف.' : ''}
        </p>
      </div>

      {!isNew && student && <StudentStatusCard student={student} />}

      {summary && (
        <div className="stats">
          <div className="stat">
            <div className="n">{summary.percent}%</div>
            <div className="l">نسبة الحضور</div>
          </div>
          <div className="stat">
            <div className="n">{attendance.length}</div>
            <div className="l">سبت متسجل</div>
          </div>
          <div className="stat">
            <div className="n">{summary.absentUnits}</div>
            <div className="l">وحدة غياب</div>
          </div>
          <div className="stat">
            <div className="n">{summary.fullAbsences}</div>
            <div className="l">سبت غياب كامل</div>
          </div>
          {settings && (
            <div className="stat">
              {(() => {
                const st = standingFor(attendance, settings, attendance.length, id ?? '');
                return (
                  <>
                    <div className="n phrase" style={{ fontSize: '1.1rem' }}>
                      <span className={`badge ${STANDING_CLASS[st.status]}`}>{STANDING_LABEL[st.status]}</span>
                    </div>
                    <div className="l">
                      حد الغياب {st.absentUnits} / {st.scatteredLimit} وحدة · متواصل {st.consecutive} /{' '}
                      {st.consecutiveLimit}
                    </div>
                  </>
                );
              })()}
            </div>
          )}
        </div>
      )}

      <form className="card" onSubmit={submit}>
        <div className="form-section">
          <div className="section-header">
            <Icon name="user" size={16} /> البيانات الشخصية
          </div>
          <div className="form-grid">
            <Field k="name" label="الاسم الكامل" required />
            <Field k="email" label="البريد الإلكتروني" required type="email" dir="ltr" />
            <Field k="phone" label="هاتف الدارس" required type="tel" dir="ltr" />
            <Field k="gender" label="النوع" required options={GENDERS} />
            <Field k="birthDate" label="تاريخ الميلاد" type="date" />
            <Field k="nationalId" label="الرقم القومي" dir="ltr" />
            <Field k="schoolOrJob" label="المدرسة / الوظيفة" />
          </div>
        </div>

        <div className="form-section">
          <div className="section-header">
            <Icon name="book" size={16} /> البيانات الدراسية
          </div>
          <div className="form-grid">
            <Field k="schoolYear" label="السنة الدراسية" required options={SCHOOL_YEARS} />
            <Field k="enrollmentYear" label="دفعة التسجيل" required options={ENROLLMENT_YEARS} />
            <Field k="khodamYear" label="السنة الدراسية في إعداد الخدام" required options={KHODAM_YEARS} />
            <Field
              k="khodamBook"
              label="الكتاب الدراسي في إعداد الخدام"
              required
              options={bookOptionsFor(v('khodamBook'), bookOptions)}
            />
            <div className="form-group">
              <label htmlFor="group">المجموعة</label>
              <input
                id="group"
                list="student-group-options"
                value={v('group')}
                onChange={(e) => set('group', e.target.value)}
                placeholder="اسم المجموعة"
              />
              <datalist id="student-group-options">
                {groupOptions.map((g) => (
                  <option key={g} value={g} />
                ))}
              </datalist>
              {groupOptions.length === 0 && (
                <div className="footnote">مفيش مجموعات مستخدمة قبل كده — اكتب اسم المجموعة.</div>
              )}
            </div>
            <Field k="deaconRank" label="رتبة الشماسية" options={DEACON_RANKS} />
            <Field k="studentState" label="حالة الدارس" options={STUDENT_STATES} />
            {!isNew && stateKey && (
              <div className="field" style={{ gridColumn: '1 / -1' }}>
                <label>حالة الدارس في آلة الحالة</label>
                <div className="footnote" style={{ marginBottom: 6 }}>
                  الحالة الحالية: <strong>{STUDENT_STATE_LABEL[stateKey]}</strong> — الانتقالات المسموحة منها بس
                  هي اللي بتظهر هنا.
                </div>
                {nextStates(stateKey).length === 0 ? (
                  <div className="footnote">مفيش انتقال من الحالة دي — حالة نهائية.</div>
                ) : (
                  <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
                    <select
                      className="quick-eval-input"
                      aria-label="الحالة الجديدة"
                      style={{ minWidth: 190 }}
                      value={nextState}
                      onChange={(e) => setNextState(e.target.value as StudentState | '')}
                    >
                      <option value="">اختار الحالة الجديدة…</option>
                      {nextStates(stateKey).map((st) => (
                        <option key={st} value={st}>
                          {STUDENT_STATE_LABEL[st]}
                        </option>
                      ))}
                    </select>
                    <input
                      className="quick-eval-input"
                      placeholder={nextState === 'WITHDRAWN' ? 'سبب الانسحاب (مطلوب)' : 'سبب الانتقال (اختياري)'}
                      value={stateReason}
                      onChange={(e) => setStateReason(e.target.value)}
                      style={{ minWidth: 220 }}
                    />
                    <button
                      type="button"
                      className="btn btn-secondary"
                      disabled={!nextState || stateBusy}
                      onClick={changeState}
                    >
                      {stateBusy ? 'جاري النقل…' : 'نقل الحالة'}
                    </button>
                  </div>
                )}
              </div>
            )}
            <Field k="registrationSystem" label="نظام التسجيل" options={REGISTRATION_SYSTEMS} />
          </div>
        </div>

        <div className="form-section">
          <div className="section-header">
            <Icon name="tag" size={16} /> بيانات الاتصال
          </div>
          <div className="form-grid">
            <Field k="guardianPhone" label="هاتف ولي الأمر" type="tel" dir="ltr" />
            <Field k="extraPhone" label="هاتف إضافي" type="tel" dir="ltr" />
            <Field k="address" label="العنوان بالتفصيل" full />
          </div>
        </div>

        <div className="form-section">
          <div className="section-header">
            <Icon name="users" size={16} /> بيانات الأسرة
          </div>
          <div className="form-grid">
            <Field k="fatherName" label="اسم الأب" />
            <Field k="motherName" label="اسم الأم" />
            <Field k="fatherPhone" label="هاتف الأب" type="tel" dir="ltr" />
            <Field k="motherPhone" label="هاتف الأم" type="tel" dir="ltr" />
            <Field k="sistersCount" label="عدد الأخوات" type="number" />
            <Field k="studentOrder" label="ترتيب الدارس" type="number" />
          </div>
        </div>

        <div className="form-section">
          <div className="section-header">
            <Icon name="cross" size={16} /> البيانات الكنسية
          </div>
          <div className="form-grid">
            <Field k="church" label="الكنيسة التابع لها" />
            <Field k="confessionFather" label="أب الاعتراف" />
            <Field k="priestName" label="الأب الكاهن المسؤول" />
            <Field k="churchArea" label="المنطقة الكنسية" />
          </div>
        </div>

        <div className="form-section">
          <div className="section-header">
            <Icon name="folder" size={16} /> المستندات
          </div>
          <p className="footnote" style={{ marginBottom: 12 }}>
            رفع المستندات لسه مش مفعّل — الحقول محفوظة للتطوير بعدين، ومفيش ملفات بتتخزن دلوقتي.
          </p>
          <div className="form-grid">
            {DOCUMENTS.map((d) => (
              <div className="form-group" key={d.key}>
                <label>{d.label}</label>
                <div className="doc-slot">
                  <span>{docs[d.key]?.name ?? 'لم يُرفع'}</span>
                  <span className="chip">مش مفعّل</span>
                </div>
              </div>
            ))}
          </div>
        </div>

        <div className="form-section">
          <div className="section-header">
            <Icon name="chart" size={16} /> حالة الاستمارة والدفع
          </div>
          <label className="security-toggle">
            <input
              type="checkbox"
              checked={Boolean(form.formReceived)}
              onChange={(e) => set('formReceived', e.target.checked)}
            />
            تم استلام الاستمارة الورقية
          </label>
          <label className="security-toggle" style={{ marginInlineStart: 18 }}>
            <input
              type="checkbox"
              checked={Boolean(form.feePaid)}
              onChange={(e) => set('feePaid', e.target.checked)}
            />
            تم دفع رسوم الاشتراك
          </label>
          <div className="form-grid" style={{ marginTop: 8 }}>
            <Field k="feeAmount" label="المبلغ المدفوع" type="number" />
            <Field k="feeDate" label="تاريخ الدفع" type="date" />
          </div>
        </div>

        <div className="form-section">
          <div className="section-header">
            <Icon name="clipboard" size={16} /> ملاحظات إضافية
          </div>
          <div className="form-group">
            <textarea
              id="notes"
              rows={3}
              value={v('notes')}
              onChange={(e) => set('notes', e.target.value)}
              placeholder="أي ملاحظة على الملف"
            />
          </div>
        </div>

        {servants.length > 0 && (
          <div className="form-section">
            <div className="section-header">
              <Icon name="users" size={16} /> الخدام المسؤولين عن الدارس
            </div>
            <div className="roles-grid">
              {servants.map((sv) => (
                <label key={sv.uid} className="role-option">
                  <input
                    type="checkbox"
                    checked={servantIds.includes(sv.uid)}
                    onChange={(e) =>
                      setServantIds((prev) =>
                        e.target.checked ? [...prev, sv.uid] : prev.filter((x) => x !== sv.uid),
                      )
                    }
                  />
                  <span>
                    <span className="role-title">{sv.name || sv.email}</span>
                    <span className="role-desc">الخادم المسؤول</span>
                  </span>
                </label>
              ))}
            </div>
            <div className="footnote">القواعد بتسمح للخادم يقرا حضور ونوتة الدارسين المسندين له بس.</div>
          </div>
        )}

        {error && <div className="danger-msg">{error}</div>}
        {saved && <div className="success-msg">{saved}</div>}

        <div className="btn-row" style={{ marginTop: 8 }}>
          <button className="btn btn-primary" type="submit" disabled={busy}>
            {busy ? 'جاري الحفظ…' : isNew ? 'حفظ الدارس' : 'حفظ التعديلات'}
          </button>
          <Link className="btn btn-outline" to="/app/students">
            إلغاء
          </Link>
        </div>
      </form>

      {!isNew && student && <StudentLeavesCard student={student} />}
    </>
  );
}
