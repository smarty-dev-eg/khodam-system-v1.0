import { useEffect, useMemo, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import Icon from '../components/Icon';
import { useToast } from '../components/Toast';
import { can, useAuth } from '../lib/auth';
import { useSettings } from '../lib/settings';
import { listBatches, listStudents, listTerms } from '../lib/data';
import { listBooks } from '../lib/examSchedule';
import {
  APPLICATION_STATE_CLASS,
  APPLICATION_STATE_LABEL,
  convertApplication,
  getApplication,
  moveApplication,
  notifyApplicant,
  tsMillis,
  type Application,
  type ApplicationState,
} from '../lib/applications';
import type { Batch, Student, Term } from '../lib/types';

/**
 * ملف طلب الالتحاق: الخطوات ٤-٩.
 * ٤ مراجعة المسؤولين · ٥ استكمال أو مقابلة · ٦ نتيجة المقابلة ·
 * ٧ القرار · ٨ الإخطار · ٩ التحويل لملف دارس.
 * كل خطوة بتتسجل في سجل الطلب باسم صاحبها ووقتها.
 */

const STEP_LABEL: Record<number, string> = {
  1: 'إنشاء الطلب',
  2: 'تسجيل البيانات',
  3: 'رمز المتابعة',
  4: 'مراجعة المسؤولين',
  5: 'استكمال أو مقابلة',
  6: 'نتيجة المقابلة',
  7: 'القرار',
  8: 'الإخطار',
  9: 'ملف الدارس',
};

function formatDateTime(value: unknown): string {
  const ms = tsMillis(value);
  if (!ms) return '—';
  return new Date(ms).toLocaleString('ar-EG', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

export default function ApplicationDetail() {
  const { code = '' } = useParams();
  const { profile } = useAuth();
  const { settings } = useSettings();
  const toast = useToast();

  const [app, setApp] = useState<Application | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [ok, setOk] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const [batches, setBatches] = useState<Batch[]>([]);
  const [books, setBooks] = useState<{ id: string; title: string }[]>([]);
  const [terms, setTerms] = useState<Term[]>([]);
  const [students, setStudents] = useState<Student[]>([]);

  const [infoNote, setInfoNote] = useState('');
  const [interviewWhen, setInterviewWhen] = useState('');
  const [interviewResult, setInterviewResult] = useState<'pass' | 'fail'>('pass');
  const [interviewNote, setInterviewNote] = useState('');
  const [decisionReason, setDecisionReason] = useState('');
  const [noticeText, setNoticeText] = useState('');

  const [batchId, setBatchId] = useState('');
  const [group, setGroup] = useState('');
  const [bookId, setBookId] = useState('');
  const [termId, setTermId] = useState('');

  const allowed = can.reviewApplications(profile?.role);

  const load = () =>
    getApplication(code)
      .then((found) => {
        if (!found) setError('مفيش طلب بالرمز ده.');
        else setApp(found);
      })
      .catch((e: Error) => setError(e.message));

  useEffect(() => {
    if (!allowed) {
      setLoading(false);
      return;
    }
    load().finally(() => setLoading(false));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [code, allowed]);

  useEffect(() => {
    if (!allowed) return;
    Promise.all([listBatches(), listBooks(), listTerms(), listStudents()])
      .then(([b, bk, t, st]) => {
        setBatches(b);
        setBooks(bk.map((x) => ({ id: x.id, title: x.title })));
        setTerms(t);
        setStudents(st);
        if (b[0]) setBatchId(b[0].id);
        if (bk[0]) setBookId(bk[0].id);
        const today = new Date().toISOString().slice(0, 10);
        const current = t.find((x) => x.startDate <= today && x.endDate >= today) ?? t[0];
        if (current) setTermId(current.id);
      })
      .catch(() => undefined);
  }, [allowed]);

  const groupOptions = useMemo(
    () => Array.from(new Set(students.map((s) => (s.group ?? '').trim()).filter(Boolean))).sort(),
    [students],
  );

  const actor = profile ? { uid: profile.uid, name: profile.name || profile.email } : null;

  const run = async (message: string, work: () => Promise<void>) => {
    setError(null);
    setOk(null);
    setBusy(true);
    try {
      await work();
      await load();
      setOk(message);
      toast.push(message);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const move = (next: ApplicationState, step: number, action: string, note: string, extra?: Partial<Application>) =>
    run(`${action} — اتسجلت في الطلب.`, async () => {
      if (!app || !actor) throw new Error('الجلسة مش جاهزة.');
      await moveApplication(app, next, actor, { step, action, note, extra });
    });

  if (!allowed) {
    return (
      <div className="container">
        <div className="empty-state-box">
          <div className="state-box-icon"><Icon name="lock" size={30} /></div>
          <h4>مراجعة الطلبات مش من صلاحيتك</h4>
        </div>
      </div>
    );
  }

  if (loading) return <p className="footnote">جاري التحميل…</p>;
  if (!app) {
    return (
      <div className="container">
        <div className="empty-state-box">
          <div className="state-box-icon"><Icon name="alert" size={30} /></div>
          <h4>{error ?? 'الطلب مش موجود'}</h4>
          <Link className="btn btn-outline" to="/app/applications">رجوع للطلبات</Link>
        </div>
      </div>
    );
  }

  const a = app.applicant;
  const state = app.state;
  const canDecide = ['reviewing', 'needsInfo', 'interview'].includes(state);
  const interview = app.interview;

  const submitInfoRequest = () => {
    if (infoNote.trim().length < 4) {
      setError('اكتب المطلوب استكماله بالتفصيل — الرسالة دي اللي المتقدم هيقراها.');
      return;
    }
    move('needsInfo', 5, 'طلب استكمال بيانات', infoNote.trim(), { needsInfoNote: infoNote.trim() });
  };

  const submitInterview = () => {
    if (!interviewWhen.trim()) {
      setError('اكتب ميعاد المقابلة (تاريخ ووقت) قبل الحفظ.');
      return;
    }
    move('interview', 5, 'تحديد موعد مقابلة', interviewWhen.trim(), {
      interview: { when: interviewWhen.trim() },
    });
  };

  const saveInterviewResult = () => {
    if (!actor) return;
    move('interview', 6, 'تسجيل نتيجة المقابلة', interviewNote.trim(), {
      interview: { ...(interview ?? {}), doneAt: new Date().toISOString(), result: interviewResult, note: interviewNote.trim() },
    });
  };

  const decide = (next: 'accepted' | 'rejected') => {
    if (next === 'rejected' && decisionReason.trim().length < 4) {
      setError('قرار الرفض لازم يبقى مكتوب فيه السبب — ده اللي هيتقال للمتقدم.');
      return;
    }
    if (!actor) return;
    move(next, 7, next === 'accepted' ? 'قرار القبول' : 'قرار الرفض', decisionReason.trim(), {
      decision: { at: new Date().toISOString(), byUid: actor.uid, byName: actor.name, reason: decisionReason.trim() },
    });
  };

  const sendNotice = () => {
    if (noticeText.trim().length < 4) {
      setError('اكتب نص الإخطار اللي المتقدم هيقراه على صفحة المتابعة.');
      return;
    }
    if (!actor) return;
    run('اتسجل الإخطار — المتقدم هيقراه برمز المتابعة.', () => notifyApplicant(app, noticeText.trim(), actor));
  };

  const convert = () => {
    if (!settings) {
      setError('الإعدادات لسه بتتحمل — الكود الشخصي بيتولّد منها.');
      return;
    }
    if (!batchId) {
      setError('اختار الدفعة اللي الدارس هيتسجل فيها — مفيش دفعات معرّفة في النظام.');
      return;
    }
    if (!actor) return;
    const book = books.find((b) => b.id === bookId);
    run('اتعمل ملف الدارس — الكود الشخصي ظاهر تحت.', async () => {
      await convertApplication(
        {
          app,
          batchId,
          group,
          bookId: bookId || undefined,
          bookTitle: book?.title,
          termId: termId || undefined,
          settings,
        },
        actor,
      );
    });
  };

  return (
    <>
      <div className="page-head">
        <div>
          <h1>{a.name}</h1>
          <p className="sub">
            <Link to="/app/applications">← طلبات الالتحاق</Link> · رمز الطلب {app.code} ·{' '}
            <span className={`badge ${APPLICATION_STATE_CLASS[state]}`}>{APPLICATION_STATE_LABEL[state]}</span>
          </p>
        </div>
        <div className="acts">
          {app.studentId && (
            <Link className="btn btn-outline" to={`/app/students/${app.studentId}`}>
              <Icon name="user" size={16} /> ملف الدارس
            </Link>
          )}
        </div>
      </div>

      {error && <div className="danger-msg">{error}</div>}
      {ok && <div className="success-msg">{ok}</div>}

      <div className="card">
        <div className="card-title"><Icon name="user" size={18} /> بيانات المتقدم</div>
        <div className="gold-line" />
        <div className="form-grid">
          <div><div className="footnote">الاسم</div><div>{a.name}</div></div>
          <div><div className="footnote">النوع</div><div>{a.gender === 'female' ? 'أنثى' : a.gender === 'male' ? 'ذكر' : '—'}</div></div>
          <div><div className="footnote">تاريخ الميلاد</div><div>{a.birthDate || '—'}</div></div>
          <div><div className="footnote">الرقم القومي</div><div><span dir="ltr">{a.nationalId || '—'}</span></div></div>
          <div><div className="footnote">تليفون المتقدم</div><div><span dir="ltr">{a.phone}</span></div></div>
          <div><div className="footnote">تليفون ولي الأمر</div><div><span dir="ltr">{a.guardianPhone || '—'}</span></div></div>
          <div><div className="footnote">الإيميل</div><div><span dir="ltr">{a.email || '—'}</span></div></div>
          <div><div className="footnote">العنوان</div><div>{a.address || '—'}</div></div>
          <div><div className="footnote">الدراسة أو العمل</div><div>{a.schoolOrJob || '—'}</div></div>
          <div><div className="footnote">السنة الدراسية</div><div>{a.schoolYear || '—'}</div></div>
          <div><div className="footnote">أب الاعتراف</div><div>{a.confessionFather || '—'}</div></div>
          <div><div className="footnote">تاريخ التقديم</div><div>{formatDateTime(app.createdAt)}</div></div>
        </div>
        {a.notes && <p className="footnote" style={{ marginTop: 10 }}>ملاحظات المتقدم: {a.notes}</p>}
      </div>

      {(state === 'needsInfo' || state === 'interview' || state === 'accepted' || state === 'rejected') && (
        <div className="card">
          <div className="card-title"><Icon name="megaphone" size={18} /> اللي المتقدم شايفه</div>
          <div className="gold-line" />
          {state === 'needsInfo' && (
            <p className="warn-line">المطلوب استكماله: {app.needsInfoNote || '—'}</p>
          )}
          {interview?.when && <p className="footnote">ميعاد المقابلة: {interview.when}</p>}
          {interview?.result && (
            <p className="footnote">
              نتيجة المقابلة: {interview.result === 'pass' ? 'نجح' : 'لم ينجح'}
              {interview.note ? ` — ${interview.note}` : ''}
            </p>
          )}
          {app.decision?.reason && <p className="footnote">سبب القرار: {app.decision.reason}</p>}
          {app.notice ? (
            <p className="footnote">
              آخر إخطار ({formatDateTime(app.notice.at)} — {app.notice.byName}): {app.notice.text}
            </p>
          ) : (
            <p className="footnote">لسه مفيش إخطار متسجل للمتقدم.</p>
          )}
          {app.studentCode && (
            <p className="footnote">
              الكود الشخصي اللي المتقدم بيشوفه: <b dir="ltr">{app.studentCode}</b>
            </p>
          )}
        </div>
      )}

      <div className="card">
        <div className="card-title"><Icon name="check" size={18} /> إجراءات الطلب</div>
        <div className="gold-line" />

        {state === 'new' && (
          <>
            <p className="footnote">الطلب جديد ولسه ما اتراجعش. بدء المراجعة بيسجله باسمك في سجل الطلب.</p>
            <button
              className="btn btn-primary"
              disabled={busy}
              onClick={() => move('reviewing', 4, 'بدء مراجعة الطلب', '')}
            >
              بدء المراجعة
            </button>
          </>
        )}

        {state === 'needsInfo' && (
          <div className="btn-row" style={{ marginBottom: 12 }}>
            <button
              className="btn btn-outline"
              disabled={busy}
              onClick={() => move('reviewing', 5, 'تم الاستكمال — رجع للمراجعة', '')}
            >
              تم الاستكمال — رجّع للمراجعة
            </button>
          </div>
        )}

        {(state === 'reviewing' || state === 'needsInfo') && (
          <div className="form-section">
            <div className="section-header">٥ · استكمال أو مقابلة</div>
            <div className="form-grid">
              <div className="form-group">
                <label htmlFor="infoNote">المطلوب استكماله</label>
                <textarea
                  id="infoNote"
                  rows={2}
                  value={infoNote}
                  onChange={(e) => setInfoNote(e.target.value)}
                  placeholder="مثال: صورة شهادة الميلاد ورقم تليفون ولي الأمر"
                />
                <button className="btn btn-outline btn-sm" disabled={busy} onClick={submitInfoRequest}>
                  اطلب استكمال
                </button>
              </div>
              <div className="form-group">
                <label htmlFor="interviewWhen">ميعاد المقابلة</label>
                <input
                  id="interviewWhen"
                  value={interviewWhen}
                  onChange={(e) => setInterviewWhen(e.target.value)}
                  placeholder="مثال: السبت ١٠ يناير ٦ مساءً"
                />
                <button className="btn btn-outline btn-sm" disabled={busy} onClick={submitInterview}>
                  حدد مقابلة
                </button>
              </div>
            </div>
          </div>
        )}

        {state === 'interview' && (
          <div className="form-section">
            <div className="section-header">٦ · نتيجة المقابلة</div>
            {interview?.when && <p className="footnote">الميعاد: {interview.when}</p>}
            <div className="form-grid">
              <div className="form-group">
                <label htmlFor="interviewResult">النتيجة</label>
                <select
                  id="interviewResult"
                  style={{ width: '100%' }}
                  value={interviewResult}
                  onChange={(e) => setInterviewResult(e.target.value as 'pass' | 'fail')}
                >
                  <option value="pass">نجح</option>
                  <option value="fail">لم ينجح</option>
                </select>
              </div>
              <div className="form-group">
                <label htmlFor="interviewNote">ملاحظة المقابلة</label>
                <input
                  id="interviewNote"
                  value={interviewNote}
                  onChange={(e) => setInterviewNote(e.target.value)}
                />
              </div>
            </div>
            <button className="btn btn-outline btn-sm" disabled={busy} onClick={saveInterviewResult}>
              سجّل نتيجة المقابلة
            </button>
          </div>
        )}

        {canDecide && (
          <div className="form-section">
            <div className="section-header">٧ · القرار</div>
            <div className="form-group">
              <label htmlFor="decisionReason">سبب القرار (مطلوب في الرفض)</label>
              <textarea
                id="decisionReason"
                rows={2}
                value={decisionReason}
                onChange={(e) => setDecisionReason(e.target.value)}
              />
            </div>
            <div className="btn-row">
              <button className="btn btn-primary" disabled={busy} onClick={() => decide('accepted')}>
                <Icon name="check" size={16} /> قبول
              </button>
              <button className="btn btn-outline" disabled={busy} onClick={() => decide('rejected')}>
                رفض
              </button>
            </div>
          </div>
        )}

        {(state === 'accepted' || state === 'rejected') && (
          <div className="form-section">
            <div className="section-header">٨ · إخطار المتقدم</div>
            <p className="footnote">
              الإخطار بيتكتب على الطلب، والمتقدم بيقراه على صفحة المتابعة برمز المتابعة. مفيش رسالة
              بتتبعت تلقائيًا — لو عايز توصله على التليفون، الإخطار ده هو نص الكلام اللي تقولهوله.
            </p>
            <div className="form-group">
              <label htmlFor="noticeText">نص الإخطار</label>
              <textarea
                id="noticeText"
                rows={2}
                value={noticeText}
                onChange={(e) => setNoticeText(e.target.value)}
                placeholder={
                  state === 'accepted'
                    ? 'مثال: طلبك اتقبل. خادم الخدمة هيكلمك بخطوات التسجيل.'
                    : 'مثال: شكرًا لتقديمك. الطلب ما اتقبلش في الدفعة دي.'
                }
              />
            </div>
            <button className="btn btn-outline btn-sm" disabled={busy} onClick={sendNotice}>
              سجّل الإخطار
            </button>
          </div>
        )}

        {state === 'accepted' && (
          <div className="form-section">
            <div className="section-header">٩ · تحويل الطلب لملف دارس</div>
            {!a.email && (
              <p className="warn-line">
                الطلب مفيهوش إيميل، فملف الدارس هيتعمل من غير حساب دخول. ضيف الإيميل من ملف الدارس
                بعدين وأنشئ الحساب من إدارة الحسابات.
              </p>
            )}
            <div className="form-grid">
              <div className="form-group">
                <label htmlFor="batchId">الدفعة</label>
                <select id="batchId" value={batchId} onChange={(e) => setBatchId(e.target.value)}>
                  <option value="">اختار</option>
                  {batches.map((b) => (
                    <option key={b.id} value={b.id}>{b.name}</option>
                  ))}
                </select>
              </div>
              <div className="form-group">
                <label htmlFor="group">المجموعة</label>
                <input
                  id="group"
                  list="group-options"
                  value={group}
                  onChange={(e) => setGroup(e.target.value)}
                  placeholder="اسم المجموعة"
                />
                <datalist id="group-options">
                  {groupOptions.map((g) => (
                    <option key={g} value={g} />
                  ))}
                </datalist>
              </div>
              <div className="form-group">
                <label htmlFor="bookId">الكتاب</label>
                <select id="bookId" value={bookId} onChange={(e) => setBookId(e.target.value)}>
                  <option value="">بدون</option>
                  {books.map((b) => (
                    <option key={b.id} value={b.id}>{b.title}</option>
                  ))}
                </select>
              </div>
              <div className="form-group">
                <label htmlFor="termId">الترم</label>
                <select id="termId" value={termId} onChange={(e) => setTermId(e.target.value)}>
                  <option value="">بدون</option>
                  {terms.map((t) => (
                    <option key={t.id} value={t.id}>{t.name}</option>
                  ))}
                </select>
              </div>
            </div>
            <button className="btn btn-primary" disabled={busy} onClick={convert}>
              <Icon name="user" size={16} /> حوّل لملف دارس
            </button>
          </div>
        )}

        {state === 'converted' && (
          <p className="footnote">
            الطلب اتحول لملف دارس {app.studentCode ? <b dir="ltr">{app.studentCode}</b> : null}. أي تعديل
            بعد كده بيتم من ملف الدارس نفسه.
          </p>
        )}
      </div>

      <div className="card">
        <div className="card-title"><Icon name="clipboard" size={18} /> سجل الطلب</div>
        <div className="gold-line" />
        <ol className="apply-steps">
          {(app.history ?? []).map((h, i) => (
            <li key={i}>
              <b>{STEP_LABEL[h.step] ?? `خطوة ${h.step}`}</b> — {h.action}
              <span className="footnote">
                {' '}· {formatDateTime(h.at)}
                {h.byName ? ` · ${h.byName}` : ''}
                {h.note ? ` · ${h.note}` : ''}
              </span>
            </li>
          ))}
        </ol>
      </div>
    </>
  );
}
