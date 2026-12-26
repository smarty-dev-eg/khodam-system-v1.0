import { useEffect, useMemo, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import Icon from '../components/Icon';
import { useToast } from '../components/Toast';
import { useAuth } from '../lib/auth';
import { listServants, listStudents, listTerms } from '../lib/data';
import { resolveExamSettings } from '../lib/exams';
import { writeExamMark } from '../lib/markRequests';
import { writeCourseworkMark } from '../lib/coursework';
import { useSettings } from '../lib/settings';
import type { Term } from '../lib/types';
import {
  CORRECTION_STATE_CLASS,
  CORRECTION_STATE_LABEL,
  CORRECTION_STATE_ORDER,
  CORRECTION_TYPES,
  CORRECTION_TYPE_LABEL,
  CORRECTION_TYPE_LINK,
  CORRECTION_TYPE_TARGET,
  closeCorrection,
  assignCorrection,
  countByState,
  createCorrection,
  decideCorrection,
  executeCorrection,
  listCorrections,
  listMyCorrections,
  moveCorrection,
  tsMillis,
  type CorrectionRequest,
  type CorrectionState,
  type CorrectionType,
} from '../lib/correctionRequests';
import type { Role, Student } from '../lib/types';

/**
 * مركز الطلبات الموحّد (§12): التصحيح والتظلمات والمراجعة.
 * الدارس بيقدّم ويشوف طلباته، والمسؤولون بيراجعوا ويقرروا ويسجلوا التنفيذ.
 * التعديل نفسه بيتم من شاشة السجل اللي بتملكه — المركز بيسجله ومش بيكتب مكانه.
 */

const CAN_REVIEW: Role[] = ['amin', 'priest', 'developer'];

function formatDate(value: unknown): string {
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

export default function CorrectionCenter() {
  const { profile } = useAuth();
  const toast = useToast();
  const isStudent = profile?.role === 'student';
  const canReview = Boolean(profile && CAN_REVIEW.includes(profile.role));

  const { settings } = useSettings();
  const exam = useMemo(() => resolveExamSettings(settings), [settings]);
  const [terms, setTerms] = useState<Term[]>([]);
  const [rows, setRows] = useState<CorrectionRequest[]>([]);
  const [students, setStudents] = useState<Student[]>([]);
  const [servants, setServants] = useState<{ uid: string; name: string; email: string }[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [ok, setOk] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [filter, setFilter] = useState<CorrectionState | 'all'>('all');
  // ?open=cr3 بيفتح طلب معيّن — مفيد للينك المباشر من التنبيهات
  const [params] = useSearchParams();
  const [selected, setSelected] = useState<string | null>(params.get('open'));

  const [type, setType] = useState<CorrectionType>('personalData');
  const [studentId, setStudentId] = useState('');
  const [target, setTarget] = useState('');
  const [currentValue, setCurrentValue] = useState('');
  const [requestedValue, setRequestedValue] = useState('');
  const [reason, setReason] = useState('');
  const [evidence, setEvidence] = useState('');

  const [note, setNote] = useState('');
  // حقول منظمة لطلب مراجعة درجة امتحان — عشان التنفيذ يكتب درجة مش نص
  const [markTerm, setMarkTerm] = useState('');
  const [markSubject, setMarkSubject] = useState('');
  const [markValue, setMarkValue] = useState('');
  const [cwTerm, setCwTerm] = useState('');
  const [cwComponent, setCwComponent] = useState('');
  const [cwScore, setCwScore] = useState('');

  const load = () => {
    if (!profile) return Promise.resolve();
    const fetchRows = isStudent ? listMyCorrections(profile.uid) : listCorrections();
    return fetchRows
      .then((list) =>
        setRows(list.sort((a, b) => tsMillis(b.createdAt) - tsMillis(a.createdAt))),
      )
      .catch((e: Error) => setError(e.message))
      .finally(() => setLoading(false));
  };

  useEffect(() => {
    load();
    if (!isStudent) {
      listStudents().then(setStudents).catch(() => undefined);
      listServants().then(setServants).catch(() => undefined);
    }
    listTerms()
      .then((t) => {
        setTerms(t);
        if (t[0]) setMarkTerm(t[0].id);
      })
      .catch(() => undefined);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [profile?.uid]);

  const counts = useMemo(() => countByState(rows), [rows]);
  const visible = useMemo(
    () => rows.filter((r) => filter === 'all' || r.state === filter),
    [rows, filter],
  );
  const current = rows.find((r) => r.id === selected) ?? null;

  const submit = async () => {
    setError(null);
    setOk(null);
    if (!profile) return;
    if (!isStudent && !studentId) {
      setError('اختار الدارس اللي الطلب بيخصه.');
      return;
    }
    if (target.trim().length < 3) {
      setError('اكتب السجل أو العنصر المطلوب مراجعته (مثال: درجة مادة علم النفس).');
      return;
    }
    if (!currentValue.trim()) {
      setError('اكتب القيمة الحالية — من غيرها المراجع مش هيعرف إيه اللي متسجل.');
      return;
    }
    if (!requestedValue.trim()) {
      setError('اكتب التعديل المطلوب بالظبط.');
      return;
    }
    if (reason.trim().length < 6) {
      setError('اكتب سبب الطلب — الطلب من غير سبب واضح بيرجع.');
      return;
    }
    const subject = exam.subjects.find((x) => x.key === markSubject);
    if (type === 'examMark') {
      if (!markTerm) {
        setError('اختار الترم اللي الدرجة فيه.');
        return;
      }
      if (!subject) {
        setError('اختار المادة من مواد الامتحانات.');
        return;
      }
      const markNum = Number(markValue);
      if (markValue === '' || Number.isNaN(markNum)) {
        setError('اكتب الدرجة المطلوبة.');
        return;
      }
      if (markNum < 0 || markNum > subject.maxScore) {
        setError(`درجة ${subject.label} لازم تكون بين ٠ و${subject.maxScore}.`);
        return;
      }
    }
    const component = (settings?.work.components ?? []).find((c) => c.key === cwComponent);
    if (type === 'coursework') {
      if (!cwTerm) { setError('اختار الترم اللي الدرجة فيه.'); return; }
      if (!component) { setError('اختار بند أعمال السنة من بنود الإعدادات.'); return; }
      const scoreNum = Number(cwScore);
      if (cwScore === '' || Number.isNaN(scoreNum)) { setError('اكتب الدرجة المطلوبة.'); return; }
      if (scoreNum < 0 || scoreNum > component.maxScore) {
        setError(`درجة ${component.label} لازم تكون بين ٠ و${component.maxScore}.`);
        return;
      }
    }
    const student = students.find((s) => s.id === studentId);
    setBusy(true);
    try {
      await createCorrection(
        {
          type,
          studentId: isStudent ? profile.linkedId : studentId,
          studentName: isStudent ? profile.name : student?.name,
          target,
          currentValue,
          requestedValue,
          reason,
          evidence,
          payload:
            type === 'examMark' && subject
              ? {
                  termId: markTerm,
                  subjectKey: subject.key,
                  subjectLabel: subject.label,
                  newMark: Number(markValue),
                }
              : type === 'coursework' && component
                ? {
                    termId: cwTerm,
                    componentKey: component.key,
                    componentLabel: component.label,
                    newScore: Number(cwScore),
                  }
                : undefined,
        },
        { uid: profile.uid, name: profile.name || profile.email, role: profile.role },
      );
      setTarget('');
      setCurrentValue('');
      setRequestedValue('');
      setReason('');
      setEvidence('');
      toast.push('اتقدّم الطلب.');
      setOk('اتسجل الطلب — هيتشاف من المسؤولين، وهتوصلك حالة كل خطوة.');
      await load();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const act = async (label: string, work: () => Promise<void>) => {
    setError(null);
    setOk(null);
    setBusy(true);
    try {
      await work();
      await load();
      setOk(label);
      toast.push(label);
      setNote('');
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const actor = profile ? { uid: profile.uid, name: profile.name || profile.email } : null;

  return (
    <>
      <div className="page-head">
        <div>
          <h1>مركز الطلبات</h1>
          <p className="sub">
            {rows.length} طلب · {counts.new} جديد · {counts.reviewing + counts.needsInfo} تحت المراجعة
          </p>
        </div>
        <div className="acts">
          {canReview && (
            <Link className="btn btn-outline" to="/app/requests">
              <Icon name="clipboard" size={16} /> طلبات تعديل درجات الامتحانات
            </Link>
          )}
        </div>
      </div>

      {error && <div className="danger-msg">{error}</div>}
      {ok && <div className="success-msg">{ok}</div>}

      <div className="card">
        <div className="card-title"><Icon name="plus" size={18} /> طلب جديد</div>
        <div className="gold-line" />
        <p className="card-note">
          عشرة أنواع: من تصحيح البيانات الشخصية لمراجعة قرار أكاديمي. الطلب بيوصلكم بالحالة والقرار
          والسبب، والسجل الأصلي بيفضل زي ما هو.
        </p>
        <div className="form-grid">
          <div className="form-group">
            <label htmlFor="ctype">نوع الطلب</label>
            <select id="ctype" value={type} onChange={(e) => setType(e.target.value as CorrectionType)}>
              {CORRECTION_TYPES.map((t) => (
                <option key={t} value={t}>{CORRECTION_TYPE_LABEL[t]}</option>
              ))}
            </select>
            <div className="footnote">السجل: {CORRECTION_TYPE_TARGET[type]}</div>
          </div>
          {!isStudent && (
            <div className="form-group">
              <label htmlFor="cstudent">الدارس</label>
              <select id="cstudent" value={studentId} onChange={(e) => setStudentId(e.target.value)}>
                <option value="">اختار</option>
                {students.map((s) => (
                  <option key={s.id} value={s.id}>{s.name} — {s.code}</option>
                ))}
              </select>
            </div>
          )}
          {type === 'examMark' && (
            <>
              <div className="form-group">
                <label htmlFor="mterm2">الترم</label>
                <select id="mterm2" value={markTerm} onChange={(e) => setMarkTerm(e.target.value)}>
                  {terms.map((t) => (
                    <option key={t.id} value={t.id}>{t.name}</option>
                  ))}
                </select>
              </div>
              <div className="form-group">
                <label htmlFor="msubject">المادة</label>
                <select id="msubject" value={markSubject} onChange={(e) => setMarkSubject(e.target.value)}>
                  <option value="">اختار</option>
                  {exam.subjects.map((x) => (
                    <option key={x.key} value={x.key}>{x.label} (من {x.maxScore})</option>
                  ))}
                </select>
              </div>
              <div className="form-group">
                <label htmlFor="mmark">الدرجة المطلوبة</label>
                <input
                  id="mmark"
                  type="number"
                  inputMode="numeric"
                  value={markValue}
                  onChange={(e) => setMarkValue(e.target.value)}
                />
              </div>
            </>
          )}
          {type === 'coursework' && (
            <>
              <div className="form-group">
                <label htmlFor="cwterm">الترم</label>
                <select id="cwterm" value={cwTerm} onChange={(e) => setCwTerm(e.target.value)}>
                  <option value="">اختار</option>
                  {terms.map((t) => (
                    <option key={t.id} value={t.id}>{t.name}</option>
                  ))}
                </select>
              </div>
              <div className="form-group">
                <label htmlFor="cwcomp">بند أعمال السنة</label>
                <select id="cwcomp" value={cwComponent} onChange={(e) => setCwComponent(e.target.value)}>
                  <option value="">اختار</option>
                  {(settings?.work.components ?? []).map((c) => (
                    <option key={c.key} value={c.key}>{c.label} (من {c.maxScore} · {c.weightPercent}٪)</option>
                  ))}
                </select>
              </div>
              <div className="form-group">
                <label htmlFor="cwscore">الدرجة المطلوبة</label>
                <input id="cwscore" type="number" inputMode="numeric" value={cwScore} onChange={(e) => setCwScore(e.target.value)} />
              </div>
            </>
          )}
          <div className="form-group form-span">
            <label htmlFor="ctarget">السجل أو العنصر المطلوب مراجعته</label>
            <input id="ctarget" value={target} onChange={(e) => setTarget(e.target.value)} />
          </div>
          <div className="form-group">
            <label htmlFor="ccurrent">القيمة الحالية</label>
            <input id="ccurrent" value={currentValue} onChange={(e) => setCurrentValue(e.target.value)} />
          </div>
          <div className="form-group">
            <label htmlFor="cnew">التعديل المطلوب</label>
            <input id="cnew" value={requestedValue} onChange={(e) => setRequestedValue(e.target.value)} />
          </div>
          <div className="form-group form-span">
            <label htmlFor="creason">سبب الطلب</label>
            <textarea id="creason" rows={2} value={reason} onChange={(e) => setReason(e.target.value)} />
          </div>
          <div className="form-group form-span">
            <label htmlFor="cevidence">المرفقات أو الأدلة (وصف)</label>
            <input
              id="cevidence"
              value={evidence}
              onChange={(e) => setEvidence(e.target.value)}
              placeholder="مثال: صورة كشف الدرجات — رفع الملفات لسه مش مفعّل"
            />
          </div>
        </div>
        <button className="btn btn-primary" disabled={busy} onClick={submit}>
          <Icon name="check" size={16} /> قدّم الطلب
        </button>
      </div>

      <div className="card">
        <div className="card-title"><Icon name="inbox" size={18} /> الطلبات</div>
        <div className="gold-line" />
        <div className="btn-row" style={{ marginBottom: 14 }}>
          <button
            type="button"
            className={`btn btn-sm ${filter === 'all' ? 'btn-primary' : 'btn-outline'}`}
            onClick={() => setFilter('all')}
          >
            الكل ({rows.length})
          </button>
          {CORRECTION_STATE_ORDER.map((s) => (
            <button
              key={s}
              type="button"
              className={`btn btn-sm ${filter === s ? 'btn-primary' : 'btn-outline'}`}
              onClick={() => setFilter(s)}
            >
              {CORRECTION_STATE_LABEL[s]} ({counts[s]})
            </button>
          ))}
        </div>

        {loading && <p className="footnote">جاري التحميل…</p>}
        {!loading && visible.length === 0 && (
          <div className="empty-state-box">
            <div className="state-box-icon"><Icon name="inbox" size={30} /></div>
            <h4>مفيش طلبات في الحالة دي</h4>
            <p>أول طلب بيتقدم من الفورم فوق.</p>
          </div>
        )}

        {visible.map((r) => (
          <div
            key={r.id}
            className="card"
            style={{ padding: '16px 18px', marginBottom: 12, boxShadow: 'none' }}
          >
            <div
              style={{ display: 'flex', gap: 12, flexWrap: 'wrap', justifyContent: 'space-between', alignItems: 'center' }}
            >
              <div style={{ minWidth: 0 }}>
                <div style={{ fontWeight: 800, color: 'var(--navy)' }}>{CORRECTION_TYPE_LABEL[r.type]}</div>
                <div className="footnote">
                  {r.studentName ? `${r.studentName} · ` : ''}
                  {r.requesterName} · {formatDate(r.createdAt)}
                </div>
                <div className="footnote">السجل: {r.target}</div>
              </div>
              <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                <span className={`badge ${CORRECTION_STATE_CLASS[r.state]}`}>
                  {CORRECTION_STATE_LABEL[r.state]}
                </span>
                <button
                  type="button"
                  className="btn btn-outline btn-sm"
                  onClick={() => setSelected(selected === r.id ? null : r.id)}
                >
                  {selected === r.id ? 'اقفل' : 'افتح'}
                </button>
              </div>
            </div>
          </div>
        ))}
      </div>

      {current && (
        <div className="card">
          <div className="card-title">
            <Icon name="clipboard" size={18} /> {CORRECTION_TYPE_LABEL[current.type]}
          </div>
          <div className="gold-line" />
          <div className="form-grid">
            <div><div className="footnote">صاحب الطلب</div><div>{current.requesterName}</div></div>
            <div><div className="footnote">الدارس</div><div>{current.studentName || '—'}</div></div>
            <div><div className="footnote">السجل</div><div>{current.target}</div></div>
            <div><div className="footnote">القيمة الحالية</div><div>{current.currentValue}</div></div>
            <div><div className="footnote">التعديل المطلوب</div><div>{current.requestedValue}</div></div>
            <div><div className="footnote">السبب</div><div>{current.reason}</div></div>
            <div><div className="footnote">الأدلة</div><div>{current.evidence || '—'}</div></div>
            <div><div className="footnote">مسؤول المراجعة</div><div>{current.assigneeName || '—'}</div></div>
            <div><div className="footnote">القرار</div><div>{current.decision?.reason || '—'}</div></div>
            <div><div className="footnote">تاريخ الإغلاق</div><div>{current.closedAt ? formatDate(current.closedAt) : '—'}</div></div>
          </div>

          {canReview && (
            <>
              <div className="form-group" style={{ marginTop: 12 }}>
                <label htmlFor="cnote">ملاحظة القرار / التنفيذ</label>
                <input id="cnote" value={note} onChange={(e) => setNote(e.target.value)} />
              </div>

              {servants.length > 0 && current.state === 'new' && (
                <div className="form-group">
                  <label htmlFor="cassign">إسناد المراجعة لخادم</label>
                  <select
                    id="cassign"
                    value=""
                    onChange={(e) => {
                      const sv = servants.find((s) => s.uid === e.target.value);
                      if (!sv || !actor) return;
                      act(`اتسند الطلب لـ${sv.name || sv.email}.`, () =>
                        assignCorrection(current, { uid: sv.uid, name: sv.name || sv.email }, actor),
                      );
                    }}
                  >
                    <option value="">اختار خادم</option>
                    {servants.map((s) => (
                      <option key={s.uid} value={s.uid}>{s.name || s.email}</option>
                    ))}
                  </select>
                </div>
              )}

              <div className="btn-row" style={{ marginTop: 8 }}>
                {current.state === 'new' && (
                  <button
                    className="btn btn-outline btn-sm"
                    disabled={busy}
                    onClick={() =>
                      actor &&
                      act('الطلب بقى قيد المراجعة.', () =>
                        moveCorrection(current, 'reviewing', 'بدء المراجعة', note, actor),
                      )
                    }
                  >
                    بدء المراجعة
                  </button>
                )}
                {(current.state === 'reviewing' || current.state === 'new') && (
                  <button
                    className="btn btn-outline btn-sm"
                    disabled={busy}
                    onClick={() => {
                      if (note.trim().length < 4) {
                        setError('اكتب المطلوب استكماله قبل ما تبعت الطلب لصاحبه.');
                        return;
                      }
                      if (!actor) return;
                      act('الطلب محتاج استكمالًا.', () =>
                        moveCorrection(current, 'needsInfo', 'طلب استكمال', note, actor),
                      );
                    }}
                  >
                    يحتاج استكمالًا
                  </button>
                )}
                {['reviewing', 'needsInfo', 'new'].includes(current.state) && (
                  <>
                    <button
                      className="btn btn-primary btn-sm"
                      disabled={busy}
                      onClick={() => {
                        if (note.trim().length < 4) {
                          setError('قرار القبول محتاج سبب مكتوب — ده اللي هيتقال لصاحب الطلب.');
                          return;
                        }
                        if (!actor) return;
                        act('اتقبل الطلب.', () => decideCorrection(current, 'accepted', note, actor));
                      }}
                    >
                      قبول
                    </button>
                    <button
                      className="btn btn-outline btn-sm"
                      disabled={busy}
                      onClick={() => {
                        if (note.trim().length < 4) {
                          setError('قرار الرفض محتاج سبب مكتوب.');
                          return;
                        }
                        if (!actor) return;
                        act('اترفض الطلب.', () => decideCorrection(current, 'rejected', note, actor));
                      }}
                    >
                      رفض
                    </button>
                  </>
                )}
                {current.state === 'accepted' && current.type === 'examMark' && (
                  <button
                    className="btn btn-primary btn-sm"
                    disabled={busy || !(profile && ['priest', 'developer'].includes(profile.role))}
                    onClick={() => {
                      const subject = exam.subjects.find((x) => x.key === current.payload?.subjectKey);
                      if (!current.payload?.termId || !subject || typeof current.payload.newMark !== 'number') {
                        setError('الطلب مش فيه درجة منظمة — ارجع لصاحب الطلب يكتب الترم والمادة والدرجة.');
                        return;
                      }
                      if (!actor) return;
                      if (!(profile && ['priest', 'developer'].includes(profile.role))) {
                        setError('كتابة درجة الامتحان من صلاحية الأب الكاهن بس.');
                        return;
                      }
                      act('اتكتبت الدرجة واتسجل التنفيذ.', async () => {
                        await writeExamMark(
                          {
                            studentId: current.studentId ?? '',
                            termId: current.payload!.termId!,
                            subjectKey: subject.key,
                            mark: current.payload!.newMark!,
                            maxScore: subject.maxScore,
                            requestId: current.id,
                            requestedByName: current.requesterName,
                          },
                          actor,
                        );
                        await executeCorrection(
                          current,
                          note || `درجة ${subject.label} بقت ${current.payload!.newMark}`,
                          actor,
                        );
                      });
                    }}
                  >
                    اكتب الدرجة ونفّذ
                  </button>
                )}
                {current.state === 'accepted' && current.type === 'coursework' && (
                  <button
                    className="btn btn-primary btn-sm"
                    disabled={busy || !(profile && ['priest', 'developer', 'amin'].includes(profile.role))}
                    onClick={() => {
                      const component = (settings?.work.components ?? []).find(
                        (c) => c.key === current.payload?.componentKey,
                      );
                      if (!current.payload?.termId || !component || typeof current.payload.newScore !== 'number') {
                        setError('الطلب مش فيه درجة منظمة — ارجع لصاحب الطلب يكتب الترم والبند والدرجة.');
                        return;
                      }
                      if (!actor) return;
                      if (!(profile && ['priest', 'developer', 'amin'].includes(profile.role))) {
                        setError('كتابة درجة أعمال السنة من صلاحية الأب الكاهن أو أمين الخدمة.');
                        return;
                      }
                      act('اتكتبت درجة أعمال السنة واتسجل التنفيذ.', async () => {
                        await writeCourseworkMark(
                          {
                            studentId: current.studentId ?? '',
                            termId: current.payload!.termId!,
                            componentKey: component.key,
                            componentLabel: component.label,
                            score: current.payload!.newScore!,
                            maxScore: component.maxScore,
                            requestId: current.id,
                            requestedByName: current.requesterName,
                          },
                          { ...actor, role: profile!.role },
                        );
                        await executeCorrection(
                          current,
                          note || `درجة ${component.label} بقت ${current.payload!.newScore}`,
                          actor,
                        );
                      });
                    }}
                  >
                    اكتب درجة أعمال السنة ونفّذ
                  </button>
                )}
                {current.state === 'accepted' && !['examMark', 'coursework'].includes(current.type) && (
                  <button
                    className="btn btn-primary btn-sm"
                    disabled={busy}
                    onClick={() =>
                      actor &&
                      act('اتسجل تنفيذ التصحيح.', () => executeCorrection(current, note, actor))
                    }
                  >
                    تسجيل التنفيذ
                  </button>
                )}
                {['accepted', 'rejected', 'executed'].includes(current.state) && (
                  <button
                    className="btn btn-outline btn-sm"
                    disabled={busy}
                    onClick={() => actor && act('اتقفل الطلب.', () => closeCorrection(current, note, actor))}
                  >
                    إغلاق الطلب
                  </button>
                )}
                <Link className="btn btn-outline btn-sm" to={CORRECTION_TYPE_LINK[current.type]}>
                  افتح شاشة السجل
                </Link>
              </div>
              <p className="footnote" style={{ marginTop: 10 }}>
                {current.type === 'examMark'
                  ? 'درجة الامتحان بتتكتب من هنا بيد الأب الكاهن، والكتابة بتتسجل في سجل التعديلات بنفس اللحظة — مش محتاج تروح لشاشة تانية.'
                  : current.type === 'coursework'
                    ? 'درجة أعمال السنة بتتكتب من هنا بيد الأب الكاهن أو أمين الخدمة بعد الاعتماد، والبونص والخصم ما بيتلمسوش.'
                    : 'التعديل نفسه بيتم من شاشة السجل، والمركز بيسجل إنه اتنفذ بمين وامتى — عشان السجل الأصلي يفضل محفوظ وما يتكتبش فوقه.'}
              </p>
            </>
          )}

          <div className="form-section" style={{ marginTop: 14 }}>
            <div className="section-header">سجل الطلب</div>
            <ol className="apply-steps">
              {(current.history ?? []).map((h, i) => (
                <li key={i}>
                  <b>{CORRECTION_STATE_LABEL[h.state]}</b> — {h.action}
                  <span className="footnote">
                    {' '}· {formatDate(h.at)}
                    {h.byName ? ` · ${h.byName}` : ''}
                    {h.note ? ` · ${h.note}` : ''}
                  </span>
                </li>
              ))}
            </ol>
          </div>
        </div>
      )}
    </>
  );
}
