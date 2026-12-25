import { useState } from 'react';
import { Link } from 'react-router-dom';
import PublicShell from '../components/PublicShell';
import Icon from '../components/Icon';
import { useToast } from '../components/Toast';
import {
  APPLICATION_STATE_CLASS,
  APPLICATION_STATE_LABEL,
  normalizeCode,
  submitApplication,
  trackApplication,
  type Application,
  type Applicant,
} from '../lib/applications';

/**
 * طلب الالتحاق من برّه: الخطوات ١-٣ (إنشاء الطلب، تسجيل بيانات المتقدم،
 * رمز المتابعة) + متابعة الطلب بالرمز من غير حساب.
 * المراجعة والمقابلة والقرار (٤-٩) شغل الخدام من جوّه النظام.
 */

const EMPTY: Applicant = { name: '', phone: '' };

export default function Apply() {
  const toast = useToast();
  const [form, setForm] = useState<Applicant>(EMPTY);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [issued, setIssued] = useState<string | null>(null);

  const [code, setCode] = useState('');
  const [tracking, setTracking] = useState<Application | null>(null);
  const [trackError, setTrackError] = useState<string | null>(null);
  const [trackBusy, setTrackBusy] = useState(false);

  const set = (k: keyof Applicant, v: string) => setForm((f) => ({ ...f, [k]: v }));

  const submit = async () => {
    setError(null);
    if (form.name.trim().length < 6) return setError('اكتب اسم المتقدم بالكامل (ثلاثي).');
    if (form.phone.replace(/\D/g, '').length < 8) return setError('اكتب رقم تليفون صحيح للمتابعة.');
    setBusy(true);
    try {
      const res = await submitApplication({
        ...form,
        name: form.name.trim(),
        phone: form.phone.trim(),
      });
      setIssued(res.code);
      setForm(EMPTY);
      toast.push('اتسجل طلبك.');
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const track = async () => {
    setTrackError(null);
    setTracking(null);
    setTrackBusy(true);
    try {
      const found = await trackApplication(code);
      if (!found) setTrackError('مفيش طلب بالرمز ده. راجع الرمز أو كلّم خادم الخدمة.');
      else setTracking(found);
    } catch (e) {
      setTrackError((e as Error).message);
    } finally {
      setTrackBusy(false);
    }
  };

  return (
    <PublicShell
      nav={
        <Link className="btn btn-outline btn-sm" to="/">
          ← الرئيسية
        </Link>
      }
    >
      <div className="card apply-card">
        <h1>طلب الالتحاق</h1>
        <div className="gold-line" />
        <p className="card-note">
          املا البيانات دي، وهتاخد رمز متابعة على طول. الرمز ده هو اللي تتابع بيه حالة طلبك من غير
          حساب — احتفظ بيه.
        </p>

        {issued && (
          <div className="apply-code">
            <div className="apply-code-label">رمز متابعة طلبك</div>
            <div className="apply-code-value">{issued}</div>
            <p className="footnote">
              اكتبه أو صوّره دلوقتي. بيه تعرف حالة طلبك، وبيطلبه منك خادم الخدمة لو احتجت مساعدة.
            </p>
            <button className="btn btn-outline" onClick={() => { setCode(issued); setIssued(null); }}>
              متابعة الطلب بالرمز
            </button>
          </div>
        )}

        {!issued && (
          <>
            <div className="form-grid">
              <div className="form-group">
                <label>اسم المتقدم بالكامل *</label>
                <input value={form.name} onChange={(e) => set('name', e.target.value)} />
              </div>
              <div className="form-group">
                <label>النوع</label>
                <select
                  value={form.gender ?? ''}
                  onChange={(e) => set('gender', e.target.value)}
                >
                  <option value="">—</option>
                  <option value="male">ذكر</option>
                  <option value="female">أنثى</option>
                </select>
              </div>
              <div className="form-group">
                <label>تاريخ الميلاد</label>
                <input
                  value={form.birthDate ?? ''}
                  onChange={(e) => set('birthDate', e.target.value)}
                  placeholder="YYYY-MM-DD"
                  inputMode="numeric"
                />
              </div>
              <div className="form-group">
                <label>الرقم القومي</label>
                <input
                  value={form.nationalId ?? ''}
                  onChange={(e) => set('nationalId', e.target.value)}
                  inputMode="numeric"
                />
              </div>
              <div className="form-group">
                <label>تليفون المتقدم *</label>
                <input value={form.phone} onChange={(e) => set('phone', e.target.value)} inputMode="tel" />
              </div>
              <div className="form-group">
                <label>تليفون ولي الأمر</label>
                <input
                  value={form.guardianPhone ?? ''}
                  onChange={(e) => set('guardianPhone', e.target.value)}
                  inputMode="tel"
                />
              </div>
              <div className="form-group">
                <label>الإيميل</label>
                <input value={form.email ?? ''} onChange={(e) => set('email', e.target.value)} inputMode="email" />
              </div>
              <div className="form-group">
                <label>العنوان</label>
                <input value={form.address ?? ''} onChange={(e) => set('address', e.target.value)} />
              </div>
              <div className="form-group">
                <label>الدراسة أو العمل</label>
                <input value={form.schoolOrJob ?? ''} onChange={(e) => set('schoolOrJob', e.target.value)} />
              </div>
              <div className="form-group">
                <label>السنة الدراسية</label>
                <input value={form.schoolYear ?? ''} onChange={(e) => set('schoolYear', e.target.value)} />
              </div>
              <div className="form-group">
                <label>أب الاعتراف</label>
                <input
                  value={form.confessionFather ?? ''}
                  onChange={(e) => set('confessionFather', e.target.value)}
                />
              </div>
              <div className="form-group form-span">
                <label>ملاحظات</label>
                <textarea
                  rows={2}
                  value={form.notes ?? ''}
                  onChange={(e) => set('notes', e.target.value)}
                />
              </div>
            </div>
            {error && <div className="danger-msg">{error}</div>}
            <div className="btn-row" style={{ marginTop: 14 }}>
              <button className="btn btn-primary" onClick={submit} disabled={busy}>
                <Icon name="check" size={16} /> إرسال الطلب
              </button>
            </div>
            <p className="footnote">
              بياناتك بتوصل لخدام الخدمة بس، ومش بتظهر لأي حد تاني. الرمز اللي هتاخده هو مفتاح طلبك.
            </p>
          </>
        )}
      </div>

      <div className="card apply-card">
        <h2>متابعة طلب</h2>
        <div className="gold-line" />
        <div className="apply-track-row">
          <input
            value={code}
            onChange={(e) => setCode(e.target.value)}
            placeholder="APL-XXXXXXXX"
            aria-label="رمز المتابعة"
          />
          <button className="btn btn-outline" onClick={track} disabled={trackBusy || !normalizeCode(code)}>
            <Icon name="search" size={16} /> اعرض الحالة
          </button>
        </div>
        {trackError && <div className="danger-msg">{trackError}</div>}
        {tracking && (
          <div className="apply-state">
            <div className="apply-state-head">
              <span className={`badge ${APPLICATION_STATE_CLASS[tracking.state]}`}>
                {APPLICATION_STATE_LABEL[tracking.state]}
              </span>
              <span className="apply-state-name">{tracking.applicant.name}</span>
            </div>
            {tracking.state === 'needsInfo' && tracking.needsInfoNote && (
              <p className="warn-line">المطلوب استكماله: {tracking.needsInfoNote}</p>
            )}
            {tracking.state === 'interview' && tracking.interview?.when && (
              <p className="footnote">ميعاد المقابلة: {tracking.interview.when}</p>
            )}
            {tracking.notice?.text && (
              <p className="footnote">
                <b>رسالة من خدمة إعداد الخدام:</b> {tracking.notice.text}
              </p>
            )}
            {tracking.studentCode && (
              <div className="apply-code">
                <div className="apply-code-label">كودك الشخصي بعد القبول</div>
                <div className="apply-code-value" dir="ltr">{tracking.studentCode}</div>
                <p className="footnote">
                  ده كودك في النظام، وهو نفسه كلمة السر الأولى لحسابك لو عندك إيميل مسجل. غيّرها بعد
                  أول دخول.
                </p>
              </div>
            )}
            <ol className="apply-steps">
              {(tracking.history ?? []).map((h, i) => (
                <li key={i}>
                  <span>{h.action}</span>
                  {h.note ? <span className="footnote"> — {h.note}</span> : null}
                </li>
              ))}
            </ol>
          </div>
        )}
        <p className="footnote">
          الرمز بيتبعت لك من خادم الخدمة وقت التقديم. لو ضاع، كلّم الخدمة بالاسم والتليفون.
        </p>
      </div>
    </PublicShell>
  );
}
