import { useEffect, useState } from 'react';
import { doc, serverTimestamp, setDoc } from 'firebase/firestore';
import { db } from '../lib/firebase';
import { useAuth } from '../lib/auth';
import { timeToMinutes, useSettings, type PublicPage, type ServiceInfo, type SessionPeriod, type Settings } from '../lib/settings';
import { BASE_SETTINGS } from '../lib/setupData';
import { resolveExamSettings as resolveExamForPolicy } from '../lib/exams';
import {
  diffPolicies,
  listPolicyVersions,
  recordPolicyChanges,
  type PolicyVersion,
} from '../lib/policies';
import { primeServiceInfo, SERVICE_FALLBACK, serviceInfo } from '../lib/service';
import { DEFAULT_GRADE_SETTINGS, validateGradeBands, type GradeSettings } from '../lib/grades';
import { resolveExamSettings } from '../lib/exams';
import { useToast } from '../components/Toast';
import { Link } from 'react-router-dom';
import Icon from '../components/Icon';

function Num({
  label,
  value,
  onChange,
  step = '1',
  hint,
}: {
  label: string;
  value: number;
  onChange: (v: number) => void;
  step?: string;
  hint?: string;
}) {
  return (
    <div className="form-group">
      <label>{label}</label>
      <input
        type="number"
        step={step}
        min={0}
        value={Number.isFinite(value) ? value : 0}
        onChange={(e) => onChange(Number(e.target.value))}
      />
      {hint && <div className="footnote">{hint}</div>}
    </div>
  );
}

/** صورة اللوجو بتتصغّر لـ٢٥٦ بكسل وبتتحفظ كـdata URL، عشان مستند الإعدادات يفضل صغير. */
function readLogo(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    if (!file.type.startsWith('image/')) return reject(new Error('الملف لازم يكون صورة.'));
    if (file.size > 2 * 1024 * 1024) return reject(new Error('الصورة كبيرة — خلّيها أقل من ٢ ميجا.'));
    const reader = new FileReader();
    reader.onload = () => {
      const img = new Image();
      img.onload = () => {
        const scale = Math.min(1, 256 / Math.max(img.width, img.height));
        const w = Math.max(1, Math.round(img.width * scale));
        const h = Math.max(1, Math.round(img.height * scale));
        const canvas = document.createElement('canvas');
        canvas.width = w;
        canvas.height = h;
        const ctx = canvas.getContext('2d');
        if (!ctx) return reject(new Error('مش قادر أقرا الصورة.'));
        ctx.drawImage(img, 0, 0, w, h);
        resolve(canvas.toDataURL('image/png'));
      };
      img.onerror = () => reject(new Error('الملف مش صورة صالحة.'));
      img.src = String(reader.result);
    };
    reader.onerror = () => reject(new Error('مش قادر أقرا الملف.'));
    reader.readAsDataURL(file);
  });
}

export default function SettingsView() {
  const { profile } = useAuth();
  const { settings, error } = useSettings();
  const toast = useToast();
  const [draft, setDraft] = useState<Settings | null>(null);
  const [busy, setBusy] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [policyReason, setPolicyReason] = useState('');
  const [effectiveFrom, setEffectiveFrom] = useState(new Date().toISOString().slice(0, 10));
  const [versions, setVersions] = useState<PolicyVersion[]>([]);

  useEffect(() => {
    listPolicyVersions().then(setVersions).catch(() => undefined);
  }, []);

  useEffect(() => {
    if (!settings) return;
    const clone = structuredClone(settings);
    // الإعدادات المحفوظة قبل ما قسم الامتحانات يتولد بترجع للقايمة الافتراضية
    clone.exams = resolveExamSettings(settings);
    clone.service = serviceInfo(settings);
    // شرائح التقدير: القيم المبدئية لحد ما اللائحة تحدد الحدود
    clone.grades = { ...DEFAULT_GRADE_SETTINGS, ...(settings.grades ?? {}) };
    // نفس اللي بيظهر في الصفحة التعريفية: القيم المزروعة لحد ما تتحفظ من هنا
    clone.publicPage = { ...(BASE_SETTINGS.publicPage ?? {}), ...(settings.publicPage ?? {}) } as PublicPage;
    setDraft(clone);
  }, [settings]);

  if (!draft) {
    return (
      <>
        <div className="page-head">
          <div>
            <h1>إعدادات النظام</h1>
            <p className="sub">النظام محتاج تهيئة أولى</p>
          </div>
        </div>
        <div className="empty-state-box">
          <div className="state-box-icon"><Icon name="settings" size={30} /></div>
          <h4>الإعدادات لسه مش متظبطة</h4>
          <p>
            النظام محتاج تهيئة أولى: الإعدادات والكتب والترمات والدفعة. ده بيحصل من شاشة واحدة، من
            غير أي سكربت.
          </p>
          <Link className="btn btn-primary" to="/app/setup">
            افتح تهيئة النظام
          </Link>
          {error && <div className="error-state-detail">{error}</div>}
        </div>
      </>
    );
  }

  const patch = (fn: (d: Settings) => void) => {
    const next = structuredClone(draft);
    fn(next);
    setDraft(next);
  };

  const patchService = (fn: (v: ServiceInfo) => void) =>
    patch((d) => {
      d.service = { ...SERVICE_FALLBACK, ...(d.service ?? {}) };
      fn(d.service);
    });

  const patchPublic = (fn: (v: PublicPage) => void) =>
    patch((d) => {
      d.publicPage = {
        motto: '',
        intro: '',
        vision: '',
        message: '',
        goal: '',
        studySummary: '',
        studyEndTime: '',
        schedule: [],
        admissionTarget: '',
        admissionNote: '',
        announcements: [],
        ...(d.publicPage ?? {}),
      };
      fn(d.publicPage);
    });

  const workWeightsTotal = draft.work.components.reduce((sum, c) => sum + Number(c.weightPercent || 0), 0);
  const examSubjects = draft.exams?.subjects ?? [];
  const examAvailable = examSubjects.filter((x) => x.countInTotal).reduce((sum, x) => sum + Number(x.maxScore || 0), 0);

  const attendanceWeightsTotal =
    Number(draft.attendanceWeights.attendancePercent || 0) + Number(draft.attendanceWeights.questionsPercent || 0);
  const lectureWeightsTotal =
    Number(draft.lectureWeights?.attendancePercent || 0) + Number(draft.lectureWeights?.questionsPercent || 0);

  const problems: string[] = [];
  // أوزان الحضور والأسئلة لازم تساوي ١٠٠٪، وإلا كل نسبة حضور في النظام بتتحسب غلط
  if (attendanceWeightsTotal !== 100) {
    problems.push(`مجموع أوزان الحضور والأسئلة ${attendanceWeightsTotal}٪ — لازم يساوي ١٠٠٪.`);
  }
  // المحاضرة الواحدة بتاخد نصيبها من الـ١٠٠: ١٠٠ ÷ عدد المحاضرات (٢ محاضرة = ٥٠ لكل واحدة)
  const lectureShare = Math.round(100 / Math.max(1, Number(draft.lecturesPerSession) || 1));
  if (lectureWeightsTotal !== lectureShare) {
    problems.push(
      `مجموع أوزان المحاضرة الواحدة ${lectureWeightsTotal}٪ — لازم يساوي ${lectureShare}٪ (حضور + أسئلة) على ${draft.lecturesPerSession} محاضرات.`,
    );
  }
  if (workWeightsTotal !== 100) {
    problems.push(`مجموع أوزان أعمال السنة ${workWeightsTotal}٪ — لازم يساوي ١٠٠٪.`);
  }
  if (draft.work.components.some((c) => !(Number(c.maxScore) > 0))) {
    problems.push('كل مكوّن من مكوّنات أعمال السنة لازم درجة عظمى أكبر من صفر.');
  }
  if (draft.work.components.some((c) => !c.label.trim())) {
    problems.push('اسم المكوّن مش ممكن يكون فاضي.');
  }
  if (!examSubjects.length) {
    problems.push('قايمة مواد الامتحان مش ممكن تكون فاضية.');
  }
  if (examSubjects.some((x) => !x.label.trim() || !(Number(x.maxScore) > 0))) {
    problems.push('كل مادة امتحان لازم اسم ودرجة عظمى أكبر من صفر.');
  }
  if (!(Number(draft.exams?.passPercent) > 0 && Number(draft.exams?.passPercent) <= 100)) {
    problems.push('نسبة النجاح لازم تكون بين ١ و١٠٠٪.');
  }
  // فترات يوم المحاضرة (RF-ATT-02): أي فترة ليها وقت لازم يكون «إلى» بعد «من»،
  // والفترات ما تتراكبش — وإلا الحضور بيتحسب مرتين أو ما بيتحسبش خالص.
  const periods = [...(draft.sessionPeriods ?? [])].sort((a, b) => timeToMinutes(a.from || '00:00') - timeToMinutes(b.from || '00:00'));
  const timed = periods.filter((p) => p.from && p.to);
  for (const p of timed) {
    if (timeToMinutes(p.to) <= timeToMinutes(p.from)) {
      problems.push(`فترة «${p.label || 'من غير اسم'}»: وقت النهاية لازم يكون بعد البداية.`);
    }
  }
  for (let i = 1; i < timed.length; i += 1) {
    if (timeToMinutes(timed[i].from) < timeToMinutes(timed[i - 1].to)) {
      problems.push(`فترة «${timed[i].label}» بتبدأ قبل ما «${timed[i - 1].label}» تخلص — الفترات ما تتراكبش.`);
    }
  }
  if (periods.some((p) => !p.label.trim())) {
    problems.push('كل فترة لازم يكون ليها اسم.');
  }
  const gradeProblem = validateGradeBands(draft.grades?.bands ?? []);
  if (gradeProblem) problems.push(gradeProblem);
  if (!(draft.thresholds.attendancePercent >= 0 && draft.thresholds.attendancePercent <= 100)) {
    problems.push('حد الحضور لازم يكون بين ٠ و١٠٠٪.');
  }
  if (!(draft.thresholds.workPercent >= 0 && draft.thresholds.workPercent <= 100)) {
    problems.push('حد أعمال السنة لازم يكون بين ٠ و١٠٠٪.');
  }

  const pub = draft.publicPage;
  if (pub?.studyEndTime && timeToMinutes(pub.studyEndTime) <= timeToMinutes(draft.sessionStartTime)) {
    problems.push('وقت نهاية اليوم الدراسي لازم يكون بعد وقت بدايته.');
  }
  (pub?.schedule ?? []).forEach((row, i) => {
    const touched = Boolean(row.time.trim() || row.title.trim() || row.note.trim());
    if (touched && (!row.time.trim() || !row.title.trim())) {
      problems.push(`سطر ${i + 1} في جدول اليوم محتاج وقت وعنوان.`);
    }
  });
  (pub?.announcements ?? []).forEach((a, i) => {
    if (!a.title.trim() || !a.body.trim()) {
      problems.push(`الإعلان ${i + 1} محتاج عنوان ونص.`);
    }
  });

  // السياسات اللي اتغيرت في الشاشة دي — بتتسجل في سجل السريان وقت الحفظ
  const policyChanges = settings
    ? diffPolicies({ ...settings, exams: resolveExamForPolicy(settings) }, draft)
    : [];
  if (policyChanges.length && policyReason.trim().length < 6) {
    problems.push('في سياسة اتغيرت — اكتب سبب التغيير (٦ حروف على الأقل) قبل الحفظ، ده اللي هيتسجل في سجل السريان.');
  }
  if (policyChanges.length && !effectiveFrom) {
    problems.push('حدد تاريخ سريان التغيير.');
  }

  const save = async () => {
    if (!profile) return;
    if (problems.length) {
      setSaveError(problems.join(' '));
      return;
    }
    setBusy(true);
    setSaveError(null);
    try {
      await setDoc(
        doc(db, 'settings', 'system'),
        { ...draft, updatedAt: serverTimestamp(), updatedBy: profile.uid },
        { merge: true },
      );
      if (draft.service) primeServiceInfo(serviceInfo(draft));
      if (policyChanges.length) {
        await recordPolicyChanges(
          policyChanges,
          { effectiveFrom, reason: policyReason },
          { uid: profile.uid, name: profile.name || profile.email },
        );
        setPolicyReason('');
        setVersions(await listPolicyVersions());
      }
      toast.push('اتحفظت الإعدادات.');
    } catch (e) {
      setSaveError((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <>
      <div className="page-head">
        <div>
          <h1>إعدادات النظام</h1>
          <p className="sub">
            كل رقم هنا بيتقرأ منه في شاشات الحضور والنوتة وأعمال السنة. مفيش رقم ثابت في الكود.
          </p>
        </div>
        <div className="acts">
          <button className="btn btn-primary" onClick={save} disabled={busy || problems.length > 0}>
            {busy ? 'جاري الحفظ…' : 'حفظ الإعدادات'}
          </button>
          <button
            className="btn btn-outline"
            onClick={() => setDraft(structuredClone(draft))}
            disabled={busy}
          >
            تجاهل التغييرات
          </button>
        </div>
      </div>

      <div className="warning-msg">
        الأرقام دي هي اللي شاشات أعمال السنة والامتحانات والنتيجة والأهلية بتقرا منها. أي تعديل هنا
        بيسري على الرصد الجديد، والدرجات المرصودة قبل كده بتحتفظ بالوزن والدرجة العظمى اللي اتحسبت بيهم.
      </div>

      <div className="card">
        <div className="card-title">
          <Icon name="clipboard" />
          سريان السياسات
        </div>
        <div className="gold-line" />
        <p className="card-note">
          أي تغيير في سياسة (أوزان، حدود، أهلية، نوتة، أعمال سنة، امتحانات) بيتسجل هنا بتاريخ سريانه
          وصاحب قراره وسببه والقيمة القديمة والجديدة. نتائج الترمات المعتمدة قبل التغيير ما بتتغيرش.
        </p>
        {policyChanges.length > 0 ? (
          <>
            <div className="warn-line">
              هيتسجل {policyChanges.length} تغيير في السياسات:
              <ul>
                {policyChanges.map((c) => (
                  <li key={c.key}>
                    {c.label}: من «{c.previousValue}» إلى «{c.newValue}»
                  </li>
                ))}
              </ul>
            </div>
            <div className="form-grid">
              <div className="form-group">
                <label htmlFor="policyReason">سبب التغيير</label>
                <input
                  id="policyReason"
                  value={policyReason}
                  onChange={(e) => setPolicyReason(e.target.value)}
                  placeholder="مثال: قرار مجلس الخدمة بزيادة وزن الأسئلة"
                />
              </div>
              <div className="form-group">
                <label htmlFor="effectiveFrom">تاريخ السريان</label>
                <input
                  id="effectiveFrom"
                  type="date"
                  value={effectiveFrom}
                  onChange={(e) => setEffectiveFrom(e.target.value)}
                />
              </div>
            </div>
          </>
        ) : (
          <p className="footnote">مفيش تغيير في السياسات في الشاشة دي دلوقتي.</p>
        )}
        {versions.length > 0 && (
          <div className="form-section">
            <div className="section-header">آخر التغييرات المسجلة</div>
            {versions.slice(0, 6).map((v) => (
              <div key={v.id} className="footnote">
                <b>{v.label}</b> — من «{v.previousValue}» إلى «{v.newValue}» · ساري من {v.effectiveFrom} ·{' '}
                {v.approvedByName} · {v.reason}
              </div>
            ))}
          </div>
        )}
      </div>

      <div className="card">
        <div className="card-title">
          <Icon name="settings" />
          الإعدادات العامة
        </div>
        <div className="gold-line" />
        <p className="card-note">
          الاسم واللوجو وسطر الأخبار اللي بيظهروا للناس في الشريط والصفحة التعريفية ورأس التقارير.
          التعديل هنا بيسري على طول من غير ما نعيد بناء النظام.
        </p>
        <div className="form-grid">
          <div className="form-group">
            <label>اسم الخدمة</label>
            <input
              value={draft.service?.name ?? ''}
              onChange={(e) => patchService((v) => (v.name = e.target.value))}
              placeholder="مثال: كنيسة …"
            />
            <div className="footnote">بيظهر تحت اسم النظام في الشريط، وفي رأس التقارير المطبوعة.</div>
          </div>
          <div className="form-group">
            <label>اسم النظام</label>
            <input
              value={draft.service?.systemName ?? ''}
              onChange={(e) => patchService((v) => (v.systemName = e.target.value))}
            />
            <div className="footnote">السطر الكبير في الشريط العلوي.</div>
          </div>
          <div className="form-group form-span">
            <label>سطر الأخبار</label>
            <textarea
              rows={2}
              value={draft.service?.news ?? ''}
              onChange={(e) => patchService((v) => (v.news = e.target.value))}
              placeholder="إعلان قصير بيظهر في الرئيسية والصفحة التعريفية — سيبه فاضي لو مفيش."
            />
          </div>
        </div>
        <div className="logo-row">
          <div className="logo-preview">
            {draft.service?.logo ? (
              <img src={draft.service.logo} alt="لوجو الخدمة" />
            ) : (
              <span className="logo-empty">مفيش لوجو — بيظهر الصليب</span>
            )}
          </div>
          <div className="logo-acts">
            <label className="btn btn-outline logo-pick">
              <Icon name="folder" size={16} /> اختار صورة
              <input
                type="file"
                accept="image/*"
                onChange={async (e) => {
                  const file = e.target.files?.[0];
                  if (!file) return;
                  try {
                    const data = await readLogo(file);
                    patchService((v) => (v.logo = data));
                  } catch (err) {
                    setSaveError((err as Error).message);
                  }
                  e.target.value = '';
                }}
              />
            </label>
            {draft.service?.logo && (
              <button className="btn btn-outline" onClick={() => patchService((v) => (v.logo = ''))}>
                شيل اللوجو
              </button>
            )}
            <p className="footnote">بيتصغّر لـ٢٥٦ بكسل وبيتحفظ مع الإعدادات. لو مفيش لوجو، الشريط بيظهر الصليب.</p>
          </div>
        </div>
      </div>


      <div className="card">
        <div className="card-title">
          <Icon name="megaphone" />
          الصفحة العامة
        </div>
        <div className="gold-line" />
        <p className="card-note">
          كل النصوص اللي بيقراها الزائر في الصفحة التعريفية. أي خانة تسيبها فاضية بتختفي من الصفحة —
          مفيش نص افتراضي بيتكتب مكانها.
        </p>
        <div className="form-grid">
          <div className="form-group">
            <label>سطر تحت اسم الخدمة</label>
            <input
              value={pub?.motto ?? ''}
              onChange={(e) => patchPublic((v) => (v.motto = e.target.value))}
              placeholder="مثال: سنتان · أربعة كتب"
            />
          </div>
          <div className="form-group">
            <label>وقت نهاية اليوم الدراسي</label>
            <input
              type="time"
              value={pub?.studyEndTime ?? ''}
              onChange={(e) => patchPublic((v) => (v.studyEndTime = e.target.value))}
            />
            <div className="footnote">البداية من «موعد بداية اليوم» في إعدادات الحضور.</div>
          </div>
          <div className="form-group form-span">
            <label>مقدمة الصفحة</label>
            <textarea
              rows={2}
              value={pub?.intro ?? ''}
              onChange={(e) => patchPublic((v) => (v.intro = e.target.value))}
            />
          </div>
          <div className="form-group">
            <label>رؤية الاجتماع</label>
            <textarea
              rows={2}
              value={pub?.vision ?? ''}
              onChange={(e) => patchPublic((v) => (v.vision = e.target.value))}
            />
          </div>
          <div className="form-group">
            <label>رسالة التأسيس</label>
            <textarea
              rows={2}
              value={pub?.message ?? ''}
              onChange={(e) => patchPublic((v) => (v.message = e.target.value))}
            />
          </div>
          <div className="form-group form-span">
            <label>رؤية الخادم الخريج</label>
            <textarea
              rows={2}
              value={pub?.goal ?? ''}
              onChange={(e) => patchPublic((v) => (v.goal = e.target.value))}
            />
          </div>
          <div className="form-group form-span">
            <label>نص نظام الدراسة</label>
            <textarea
              rows={2}
              value={pub?.studySummary ?? ''}
              onChange={(e) => patchPublic((v) => (v.studySummary = e.target.value))}
            />
          </div>
          <div className="form-group">
            <label>الفئة المستهدفة</label>
            <textarea
              rows={2}
              value={pub?.admissionTarget ?? ''}
              onChange={(e) => patchPublic((v) => (v.admissionTarget = e.target.value))}
            />
          </div>
          <div className="form-group">
            <label>استقبال الدفعات الجديدة</label>
            <textarea
              rows={2}
              value={pub?.admissionNote ?? ''}
              onChange={(e) => patchPublic((v) => (v.admissionNote = e.target.value))}
              placeholder="سيبه فاضي لو مفيش موعد متقرر."
            />
          </div>
        </div>

        <div className="form-section">
          <div className="section-header">جدول اليوم الدراسي</div>
          {(pub?.schedule ?? []).map((row, i) => (
            <div className="form-grid" key={`sched-${i}`}>
              <div className="form-group">
                <label>الوقت</label>
                <input
                  value={row.time}
                  onChange={(e) => patchPublic((v) => (v.schedule[i].time = e.target.value))}
                />
              </div>
              <div className="form-group">
                <label>الفقرة</label>
                <input
                  value={row.title}
                  onChange={(e) => patchPublic((v) => (v.schedule[i].title = e.target.value))}
                />
              </div>
              <div className="form-group form-span">
                <label>تفصيل</label>
                <input
                  value={row.note}
                  onChange={(e) => patchPublic((v) => (v.schedule[i].note = e.target.value))}
                />
              </div>
              <div className="form-group">
                <button
                  type="button"
                  className="btn btn-outline btn-sm"
                  onClick={() => patchPublic((v) => v.schedule.splice(i, 1))}
                >
                  شيل السطر
                </button>
              </div>
            </div>
          ))}
          <button
            type="button"
            className="btn btn-outline btn-sm"
            onClick={() => patchPublic((v) => v.schedule.push({ time: '', title: '', note: '' }))}
          >
            + سطر
          </button>
        </div>

        <div className="form-section">
          <div className="section-header">الإعلانات</div>
          {(pub?.announcements ?? []).map((a, i) => (
            <div className="form-grid" key={`ann-${i}`}>
              <div className="form-group">
                <label>العنوان</label>
                <input
                  value={a.title}
                  onChange={(e) => patchPublic((v) => (v.announcements[i].title = e.target.value))}
                />
              </div>
              <div className="form-group">
                <label>النص</label>
                <input
                  value={a.body}
                  onChange={(e) => patchPublic((v) => (v.announcements[i].body = e.target.value))}
                />
              </div>
              <div className="form-group">
                <button
                  type="button"
                  className="btn btn-outline btn-sm"
                  onClick={() => patchPublic((v) => v.announcements.splice(i, 1))}
                >
                  شيل الإعلان
                </button>
              </div>
            </div>
          ))}
          <button
            type="button"
            className="btn btn-outline btn-sm"
            onClick={() => patchPublic((v) => v.announcements.push({ title: '', body: '' }))}
          >
            + إعلان
          </button>
        </div>
      </div>
      <div className="card">
        <div className="card-title">
          <Icon name="check" />
          الحضور
        </div>
        <div className="gold-line" />
        <div className="form-grid">
          <Num
            label="وزن الحضور %"
            value={draft.attendanceWeights.attendancePercent}
            onChange={(v) => patch((d) => (d.attendanceWeights.attendancePercent = v))}
          />
          <Num
            label="وزن الأسئلة %"
            value={draft.attendanceWeights.questionsPercent}
            onChange={(v) => patch((d) => (d.attendanceWeights.questionsPercent = v))}
          />
          <Num
            label="حضور المحاضرة الواحدة %"
            value={draft.lectureWeights?.attendancePercent ?? 0}
            onChange={(v) => patch((d) => (d.lectureWeights.attendancePercent = v))}
            hint="٥٠/٥٠ على المحاضرتين: كل محاضرة ٢٥ حضور + ٢٥ أسئلة"
          />
          <Num
            label="أسئلة المحاضرة الواحدة %"
            value={draft.lectureWeights?.questionsPercent ?? 0}
            onChange={(v) => patch((d) => (d.lectureWeights.questionsPercent = v))}
          />
          <Num
            label="درجة أسئلة المحاضرة الواحدة"
            value={draft.questionsMaxScore}
            onChange={(v) => patch((d) => (d.questionsMaxScore = v))}
          />
          <Num
            label="بداية اليوم الدراسي (دقيقة من منتصف الليل)"
            value={draft.sessionStartTime
              .split(':')
              .reduce((acc, part, i) => acc + Number(part) * (i === 0 ? 60 : 1), 0)}
            onChange={(v) =>
              patch(
                (d) =>
                  (d.sessionStartTime = `${String(Math.floor(v / 60)).padStart(2, '0')}:${String(
                    v % 60,
                  ).padStart(2, '0')}`),
              )
            }
            hint={`الحالي ${draft.sessionStartTime}`}
          />
        </div>

        <div className="block-head">
          <h3>قواعد التأخير (وحدات غياب)</h3>
        </div>
        <div className="table-wrap">
          <table>
            <thead>
              <tr>
                <th>من دقيقة</th>
                <th>المحاضرة الأولى</th>
                <th>المحاضرة التانية</th>
              </tr>
            </thead>
            <tbody>
              {draft.lateRules.map((r, i) => (
                <tr key={i}>
                  <td data-label="من دقيقة">
                    <input
                      className="quick-eval-input"
                      type="number"
                      value={r.fromMinutes}
                      onChange={(e) =>
                        patch((d) => (d.lateRules[i].fromMinutes = Number(e.target.value)))
                      }
                    />
                  </td>
                  <td data-label="المحاضرة الأولى">
                    <input
                      className="quick-eval-input"
                      type="number"
                      step="0.25"
                      value={r.firstLectureUnits}
                      onChange={(e) =>
                        patch((d) => (d.lateRules[i].firstLectureUnits = Number(e.target.value)))
                      }
                    />
                  </td>
                  <td data-label="المحاضرة التانية">
                    <input
                      className="quick-eval-input"
                      type="number"
                      step="0.25"
                      value={r.secondLectureUnits}
                      onChange={(e) =>
                        patch((d) => (d.lateRules[i].secondLectureUnits = Number(e.target.value)))
                      }
                    />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <p className="footnote">
          الدقايق محسوبة من بداية اليوم الدراسي. ٠ = حاضر، ٠٫٢٥ = ربع محاضرة، ١ = غياب كامل.
        </p>

        <div className="block-head">
          <h3>فترات يوم المحاضرة (RF-ATT-02)</h3>
        </div>
        <div className="table-wrap">
          <table>
            <thead>
              <tr>
                <th>الفترة</th>
                <th>من</th>
                <th>إلى</th>
                <th>أثر الحضور فيها</th>
              </tr>
            </thead>
            <tbody>
              {(draft.sessionPeriods ?? []).map((p: SessionPeriod, i: number) => (
                <tr key={p.key}>
                  <td data-label="الفترة">
                    <input
                      className="quick-eval-input"
                      value={p.label}
                      onChange={(e) => patch((d) => (d.sessionPeriods![i].label = e.target.value))}
                    />
                  </td>
                  <td data-label="من">
                    <input
                      className="quick-eval-input"
                      type="time"
                      value={p.from}
                      onChange={(e) => patch((d) => (d.sessionPeriods![i].from = e.target.value))}
                    />
                  </td>
                  <td data-label="إلى">
                    <input
                      className="quick-eval-input"
                      type="time"
                      value={p.to}
                      onChange={(e) => patch((d) => (d.sessionPeriods![i].to = e.target.value))}
                    />
                  </td>
                  <td data-label="أثر الحضور فيها">
                    <select
                      className="quick-eval-input"
                      value={p.effect}
                      onChange={(e) =>
                        patch((d) => (d.sessionPeriods![i].effect = e.target.value as SessionPeriod['effect']))
                      }
                    >
                      <option value="none">من غير غياب</option>
                      <option value="quarter">ربع محاضرة</option>
                      <option value="partial">غياب جزئي</option>
                      <option value="absent">غياب كامل</option>
                    </select>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <p className="footnote">
          أوقات الفترات بيحددها الأب الكاهن. أي فترة من غير وقت بتظهر في الشاشات على إنها
          «لسه ما اتظبطتش»، ومفيش وقت افتراضي في الكود.
        </p>

        <div className="form-grid" style={{ marginTop: 12 }}>
          <Num
            label="حد الغياب المتقطع"
            value={draft.absenceLimits.scattered}
            onChange={(v) => patch((d) => (d.absenceLimits.scattered = v))}
          />
          <Num
            label="حد الغياب المتواصل"
            value={draft.absenceLimits.consecutive}
            onChange={(v) => patch((d) => (d.absenceLimits.consecutive = v))}
          />
          <Num
            label="أقل نسبة حضور لدخول الامتحان %"
            value={draft.thresholds.attendancePercent}
            onChange={(v) => patch((d) => (d.thresholds.attendancePercent = v))}
          />
          <Num
            label="أقل نسبة أعمال سنة %"
            value={draft.thresholds.workPercent}
            onChange={(v) => patch((d) => (d.thresholds.workPercent = v))}
          />
        </div>
      </div>

      <div className="card">
        <div className="card-title">
          <Icon name="book" />
          النوتة الروحية
        </div>
        <div className="gold-line" />
        <div className="form-grid">
          <Num
            label="أقل نسبة إنجيل وصلاة %"
            value={draft.notes.minBiblePrayerPercent}
            onChange={(v) => patch((d) => (d.notes.minBiblePrayerPercent = v))}
          />
          <Num
            label="أقل عدد أيام في الشهر"
            value={draft.notes.minBiblePrayerDays}
            onChange={(v) => patch((d) => (d.notes.minBiblePrayerDays = v))}
          />
          <Num
            label="عدد مرات الاعتراف في الترم"
            value={draft.notes.minConfessionPerTerm}
            onChange={(v) => patch((d) => (d.notes.minConfessionPerTerm = v))}
          />
          <Num
            label="عدد مرات التناول في الشهر"
            value={draft.notes.minCommunionPerMonth}
            onChange={(v) => patch((d) => (d.notes.minCommunionPerMonth = v))}
          />
          <Num
            label="عدد شهور من غير نوتة قبل الحرمان"
            value={draft.notes.maxMissingNoteMonths ?? 3}
            onChange={(v) => patch((d) => (d.notes.maxMissingNoteMonths = v))}
            hint="النوتة شهرية: الحرمان بعد ٣ شهور متتابعة من غير تسليم"
          />
          <Num
            label="أيام الرجوع للتسجيل"
            value={draft.notes.entryDaysBack}
            onChange={(v) => patch((d) => (d.notes.entryDaysBack = v))}
            hint="١ = النهارده وأمس"
          />
        </div>
      </div>

      <div className="card">
        <div className="card-title">
          <Icon name="chart" />
          أعمال السنة
        </div>
        <div className="gold-line" />
        <div className="table-wrap">
          <table>
            <thead>
              <tr>
                <th>المكوّن</th>
                <th>الوزن %</th>
                <th>الدرجة العظمى</th>
              </tr>
            </thead>
            <tbody>
              {draft.work.components.map((c, i) => (
                <tr key={c.key}>
                  <td data-label="المكوّن">
                    <span className="staff-name">{c.label}</span>
                  </td>
                  <td data-label="الوزن %">
                    <input
                      className="quick-eval-input"
                      type="number"
                      value={c.weightPercent}
                      onChange={(e) =>
                        patch((d) => (d.work.components[i].weightPercent = Number(e.target.value)))
                      }
                    />
                  </td>
                  <td data-label="الدرجة العظمى">
                    <input
                      className="quick-eval-input"
                      type="number"
                      value={c.maxScore}
                      onChange={(e) =>
                        patch((d) => (d.work.components[i].maxScore = Number(e.target.value)))
                      }
                    />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <p className="footnote">
          إجمالي الأوزان الحالي: {draft.work.components.reduce((s, c) => s + c.weightPercent, 0)}%
        </p>

        <div className="form-grid" style={{ marginTop: 12 }}>
          <div className="form-group">
            <label>اسم سطر البونص/الخصم</label>
            <input
              type="text"
              value={draft.work.adjustment?.label ?? ''}
              onChange={(e) => patch((d) => (d.work.adjustment.label = e.target.value))}
            />
            <div className="footnote">
              سطر منفصل مش مكوّن: بيتضاف أو بيتخصم بعد مجموع مكوّنات أعمال السنة.
            </div>
          </div>
        </div>
        <div className="form-grid" style={{ marginTop: 12 }}>
          <Num
            label="بونص افتراضي %"
            value={draft.work.adjustment?.defaultBonusPercent ?? 0}
            onChange={(v) => patch((d) => (d.work.adjustment.defaultBonusPercent = v))}
          />
          <Num
            label="خصم افتراضي %"
            value={draft.work.adjustment?.defaultDeductionPercent ?? 0}
            onChange={(v) => patch((d) => (d.work.adjustment.defaultDeductionPercent = v))}
          />
        </div>
      </div>

      <div className="card">
        <div className="card-title">
          <Icon name="clipboard" />
          درجات الامتحانات
        </div>
        <div className="gold-line" />
        <div className="form-grid">
          <Num
            label="نسبة النجاح في المادة %"
            value={draft.exams?.passPercent ?? 50}
            onChange={(v) =>
              patch((d) => {
                d.exams = d.exams ?? resolveExamSettings(d);
                d.exams.passPercent = v;
              })
            }
            hint="درجة الامتحان بتتقارن بالنسبة دي بعد الأهلية"
          />
          <div className="form-group">
            <label>مجموع درجات المواد الداخلة في المجموع</label>
            <input type="text" value={examAvailable} readOnly dir="ltr" />
            <div className="footnote">محسوب من الدرجات العظمى تحت، مش بيتكتب.</div>
          </div>
        </div>

        <div className="table-wrap">
          <table className="set-table">
            <thead>
              <tr>
                <th>المادة</th>
                <th>الدرجة العظمى</th>
                <th>تدخل في المجموع</th>
                <th> </th>
              </tr>
            </thead>
            <tbody>
              {examSubjects.map((sub, i) => (
                <tr key={sub.key}>
                  <td data-label="المادة">
                    <input
                      type="text"
                      value={sub.label}
                      onChange={(e) =>
                        patch((d) => {
                          d.exams = d.exams ?? resolveExamSettings(d);
                          d.exams.subjects[i].label = e.target.value;
                        })
                      }
                    />
                  </td>
                  <td data-label="الدرجة العظمى">
                    <input
                      className="quick-eval-input"
                      type="number"
                      min={1}
                      value={sub.maxScore}
                      onChange={(e) =>
                        patch((d) => {
                          d.exams = d.exams ?? resolveExamSettings(d);
                          d.exams.subjects[i].maxScore = Number(e.target.value);
                        })
                      }
                    />
                  </td>
                  <td data-label="تدخل في المجموع">
                    <input
                      type="checkbox"
                      checked={sub.countInTotal}
                      onChange={(e) =>
                        patch((d) => {
                          d.exams = d.exams ?? resolveExamSettings(d);
                          d.exams.subjects[i].countInTotal = e.target.checked;
                        })
                      }
                    />
                  </td>
                  <td data-label="حذف">
                    <button
                      className="btn-icon"
                      title="حذف المادة"
                      aria-label={`حذف ${sub.label}`}
                      onClick={() =>
                        patch((d) => {
                          d.exams = d.exams ?? resolveExamSettings(d);
                          d.exams.subjects = d.exams.subjects.filter((x) => x.key !== sub.key);
                        })
                      }
                    >
                      <Icon name="cross" size={16} />
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <button
          className="btn btn-outline"
          style={{ marginTop: 12 }}
          onClick={() =>
            patch((d) => {
              d.exams = d.exams ?? resolveExamSettings(d);
              d.exams.subjects.push({
                key: `subject-${Date.now()}`,
                label: 'مادة جديدة',
                maxScore: 30,
                countInTotal: true,
              });
            })
          }
        >
          <Icon name="plus" size={16} /> إضافة مادة
        </button>
      </div>

      <div className="card">
        <div className="card-title">
          <Icon name="clipboard" />
          التقديرات والترتيب
        </div>
        <div className="gold-line" />
        <p className="card-note">
          التقدير بيتحدد من النسبة المعتمدة في النتيجة. الحدود دي مبدئية ومش من اللائحة — ظبطها على
          حدود اللائحة، والشرائح لازم تكون من الأعلى للأقل. الترتيب بيتعرض رقم داخل الدفعة.
        </p>
        {draft.grades?.provisional && (
          <div className="warning-msg" style={{ marginBottom: 12 }}>
            الحدود الحالية مبدئية، وده مكتوب في شاشة النتيجة لحد ما تتأكد من اللائحة.
          </div>
        )}
        <div className="table-wrap">
          <table className="set-table">
            <thead>
              <tr>
                <th>التقدير</th>
                <th>من نسبة %</th>
                <th> </th>
              </tr>
            </thead>
            <tbody>
              {(draft.grades?.bands ?? []).map((band, i) => (
                <tr key={band.key}>
                  <td data-label="التقدير">
                    <input
                      type="text"
                      value={band.label}
                      onChange={(e) =>
                        patch((d) => {
                          const g: GradeSettings = d.grades ?? structuredClone(DEFAULT_GRADE_SETTINGS);
                          g.bands[i].label = e.target.value;
                          d.grades = g;
                        })
                      }
                    />
                  </td>
                  <td data-label="من نسبة %">
                    <input
                      className="quick-eval-input"
                      type="number"
                      min={0}
                      max={100}
                      value={band.minPercent}
                      onChange={(e) =>
                        patch((d) => {
                          const g: GradeSettings = d.grades ?? structuredClone(DEFAULT_GRADE_SETTINGS);
                          g.bands[i].minPercent = Number(e.target.value);
                          d.grades = g;
                        })
                      }
                    />
                  </td>
                  <td data-label="حذف">
                    <button
                      className="btn-icon"
                      title="حذف الشريحة"
                      aria-label={`حذف ${band.label}`}
                      onClick={() =>
                        patch((d) => {
                          const g: GradeSettings = d.grades ?? structuredClone(DEFAULT_GRADE_SETTINGS);
                          g.bands = g.bands.filter((x) => x.key !== band.key);
                          d.grades = g;
                        })
                      }
                    >
                      <Icon name="cross" size={16} />
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <div className="form-grid" style={{ marginTop: 12 }}>
          <div className="form-group">
            <label>إظهار الترتيب</label>
            <label className="subject-checkbox">
              <input
                type="checkbox"
                checked={Boolean(draft.grades?.showRank)}
                onChange={(e) =>
                  patch((d) => {
                    const g: GradeSettings = d.grades ?? structuredClone(DEFAULT_GRADE_SETTINGS);
                    g.showRank = e.target.checked;
                    d.grades = g;
                  })
                }
              />
              <span>الترتيب بيتعرض في النتيجة</span>
            </label>
          </div>
          <div className="form-group">
            <label>حالة الحدود</label>
            <label className="subject-checkbox">
              <input
                type="checkbox"
                checked={Boolean(draft.grades?.provisional)}
                onChange={(e) =>
                  patch((d) => {
                    const g: GradeSettings = d.grades ?? structuredClone(DEFAULT_GRADE_SETTINGS);
                    g.provisional = e.target.checked;
                    d.grades = g;
                  })
                }
              />
              <span>مبدئية (بتظهر ملحوظة في النتيجة)</span>
            </label>
          </div>
        </div>
        <button
          className="btn btn-outline"
          style={{ marginTop: 12 }}
          onClick={() =>
            patch((d) => {
              const g: GradeSettings = d.grades ?? structuredClone(DEFAULT_GRADE_SETTINGS);
              g.bands = [
                ...g.bands,
                { key: `grade-${Date.now()}`, label: 'تقدير جديد', minPercent: 0 },
              ];
              d.grades = g;
            })
          }
        >
          <Icon name="plus" size={16} /> إضافة تقدير
        </button>
      </div>

      {problems.length > 0 && (
        <div className="danger-msg">
          {problems.map((p) => (
            <div key={p}>{p}</div>
          ))}
        </div>
      )}

      {saveError && <div className="danger-msg">{saveError}</div>}

      <div className="btn-row" style={{ marginBottom: 24 }}>
        <button className="btn btn-primary" onClick={save} disabled={busy}>
          {busy ? 'جاري الحفظ…' : 'حفظ الإعدادات'}
        </button>
        <button
          className="btn btn-outline"
          onClick={() => setDraft(structuredClone(draft))}
          disabled={busy}
        >
          تجاهل التغييرات
        </button>
      </div>
    </>
  );
}
