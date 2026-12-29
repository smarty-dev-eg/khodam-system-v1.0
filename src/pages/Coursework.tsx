import { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { useAuth } from '../lib/auth';
import { useSettings } from '../lib/settings';
import { listBatches, listStudents, listTerms } from '../lib/data';
import {
  computeCoursework,
  listCourseworkForStudent,
  listCourseworkForTerm,
  saveCourseworkScore,
  type CourseworkScore,
} from '../lib/coursework';
import { useToast } from '../components/Toast';
import { keepLatestAttemptRows, loadAttemptIndex } from '../lib/attempts';
import Icon from '../components/Icon';
import type { Batch, Student, Term } from '../lib/types';

type Draft = Record<string, string>;

export default function Coursework() {
  const { profile } = useAuth();
  const { settings } = useSettings();
  const toast = useToast();

  const [terms, setTerms] = useState<Term[]>([]);
  const [termId, setTermId] = useState('');
  const [batches, setBatches] = useState<Batch[]>([]);
  const [batchId, setBatchId] = useState('');
  const [students, setStudents] = useState<Student[]>([]);
  const [scores, setScores] = useState<CourseworkScore[]>([]);
  const [draft, setDraft] = useState<Draft>({});
  const [bonus, setBonus] = useState('');
  const [deduction, setDeduction] = useState('');
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const isStudent = profile?.role === 'student';
  const canWrite = profile
    ? ['servant', 'amin', 'assistant', 'priest'].includes(profile.role)
    : false;

  useEffect(() => {
    listTerms().then((t) => {
      setTerms(t);
      setTermId((prev) => prev || t[0]?.id || '');
    }).catch(() => undefined);
    listBatches().then((b) => {
      setBatches(b);
      setBatchId((prev) => prev || b[0]?.id || '');
    }).catch(() => undefined);
  }, []);

  // الدارس بيقرا ملفه هو بس
  useEffect(() => {
    if (!settings) return;
    setLoading(true);
    setError(null);
    if (isStudent) {
      if (!profile?.linkedId) {
        setLoading(false);
        return;
      }
      listCourseworkForStudent(profile.linkedId, termId || undefined)
        .then((rows) => {
          setScores(rows);
          const d: Draft = {};
          for (const r of rows) d[`${r.studentId}_${r.componentKey}`] = String(r.score);
          setDraft(d);
          setBonus(rows[0] ? String(rows[0].bonus) : '');
          setDeduction(rows[0] ? String(rows[0].deduction) : '');
        })
        .catch((e: Error) => setError(e.message))
        .finally(() => setLoading(false));
      return;
    }
    if (!termId) {
      setLoading(false);
      return;
    }
    Promise.all([listCourseworkForTerm(termId), loadAttemptIndex(termId)])
      .then(([raw, index]) => {
        const rows = keepLatestAttemptRows(raw, termId, index);
        setScores(rows);
        const d: Draft = {};
        for (const r of rows) d[`${r.studentId}_${r.componentKey}`] = String(r.score);
        setDraft(d);
      })
      .catch((e: Error) => setError(e.message))
      .finally(() => setLoading(false));
  }, [settings, termId, isStudent, profile?.linkedId]);

  useEffect(() => {
    listStudents()
      .then((all) => setStudents(isStudent ? all : batchId ? all.filter((s) => s.batchId === batchId) : all))
      .catch(() => undefined);
  }, [batchId, isStudent]);

  const rows = useMemo(
    () => (isStudent ? students.filter((s) => s.id === profile?.linkedId) : students),
    [students, isStudent, profile?.linkedId],
  );

  const components = settings?.work.components ?? [];
  const adjustment = settings?.work.adjustment;

  /** البونص/الخصم: اللي في الخانة لو مكتوب، وإلا اللي محفوظ للدارس، وإلا الافتراضي من الإعدادات. */
  const adjustmentFor = (studentId: string) => {
    const own = scores.filter((x) => x.studentId === studentId);
    const storedBonus = own[0]?.bonus;
    const storedDeduction = own[0]?.deduction;
    return {
      bonus: bonus !== '' ? Number(bonus) : storedBonus ?? adjustment?.defaultBonusPercent ?? 0,
      deduction:
        deduction !== '' ? Number(deduction) : storedDeduction ?? adjustment?.defaultDeductionPercent ?? 0,
    };
  };

  const resultFor = (studentId: string) => {
    if (!settings) return null;
    const own = scores.filter((x) => x.studentId === studentId);
    const adj = adjustmentFor(studentId);
    const list: CourseworkScore[] = [];
    for (const c of components) {
      const existing = own.find((x) => x.componentKey === c.key);
      const raw = draft[`${studentId}_${c.key}`];
      const typed = raw !== undefined && raw !== '' ? Number(raw) : null;
      const score = typed !== null && !Number.isNaN(typed) ? typed : existing ? existing.score : null;
      if (score === null) continue;
      list.push({
        id: `${studentId}_${termId}_${c.key}`,
        studentId,
        termId,
        componentKey: c.key,
        score,
        maxScore: existing?.maxScore ?? c.maxScore,
        weightPercent: existing?.weightPercent ?? c.weightPercent,
        bonus: adj.bonus,
        deduction: adj.deduction,
        recordedBy: existing?.recordedBy ?? '',
      });
    }
    return computeCoursework(settings, list, adj);
  };

  const saveRow = async (studentId: string) => {
    if (!profile || !settings) return;
    setBusy(true);
    setError(null);
    try {
      const adj = adjustmentFor(studentId);
      for (const c of components) {
        const raw = draft[`${studentId}_${c.key}`];
        if (raw === undefined || raw === '') continue;
        const value = Math.min(Math.max(Number(raw) || 0, 0), c.maxScore);
        await saveCourseworkScore(
          {
            studentId,
            termId,
            component: c,
            score: value,
            bonus: adj.bonus,
            deduction: adj.deduction,
          },
          { uid: profile.uid, name: profile.name },
        );
      }
      const fresh = await listCourseworkForTerm(termId);
      setScores(fresh);
      toast.push('اتحفظت درجات الدارس.');
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  if (!settings) {
    return (
      <div className="loading-state-box">
        <div className="state-box-icon">
          <Icon name="clock" size={28} />
        </div>
        <p>جاري تحميل الإعدادات…</p>
      </div>
    );
  }

  const termName = terms.find((t) => t.id === termId)?.name ?? '—';

  return (
    <>
      <div className="page-head">
        <div>
          <h1>أعمال السنة</h1>
          <p className="sub">
            {termName} · {components.length} بنود · {components.reduce((s, c) => s + c.weightPercent, 0)}٪
            {' '}والحساب من الأوزان، مش بكتابة يد
          </p>
        </div>
        <div className="acts">
          <Link className="btn btn-outline" to="/app/students">
            <Icon name="users" size={16} /> الدارسين
          </Link>
        </div>
      </div>

      {!isStudent && (
        <div className="toolbar">
          <div className="toolbar-filters">
            <select
              className="filter-select"
              value={termId}
              onChange={(e) => setTermId(e.target.value)}
              aria-label="الترم"
            >
              {terms.map((t) => (
                <option key={t.id} value={t.id}>
                  {t.name}
                </option>
              ))}
            </select>
            <select
              className="filter-select"
              value={batchId}
              onChange={(e) => setBatchId(e.target.value)}
              aria-label="الدفعة"
            >
              {batches.map((b) => (
                <option key={b.id} value={b.id}>
                  {b.name}
                </option>
              ))}
            </select>
          </div>
          <span className="spacer" />
          <div className="toolbar-filters">
            <label className="lbl" htmlFor="bonus">
              بونص ٪
            </label>
            <input
              id="bonus"
              className="quick-eval-input"
              type="number"
              value={bonus}
              onChange={(e) => setBonus(e.target.value)}
            />
            <label className="lbl" htmlFor="deduction">
              خصم ٪
            </label>
            <input
              id="deduction"
              className="quick-eval-input"
              type="number"
              value={deduction}
              onChange={(e) => setDeduction(e.target.value)}
            />
          </div>
        </div>
      )}

      {error && <div className="danger-msg">{error}</div>}
      {loading && (
        <div className="loading-state-box">
          <div className="state-box-icon">
            <Icon name="clock" size={28} />
          </div>
          <p>جاري التحميل…</p>
        </div>
      )}

      {!loading && rows.length === 0 && (
        <div className="empty-state-box">
          <div className="state-box-icon">
            <Icon name="clipboard" size={30} />
          </div>
          <h4>مفيش دارسين في الدفعة دي</h4>
          <p>اختار دفعة فيها دارسين، أو أضف دارس من شاشة الدارسين.</p>
        </div>
      )}

      {!loading && rows.length > 0 && (
        <div className="card">
          <div className="table-wrap">
            <table className="cw-table">
              <colgroup>
                <col style={{ width: canWrite ? '15%' : '20%' }} />
                {components.map((c) => (
                  <col key={c.key} style={{ width: '12%' }} />
                ))}
                <col style={{ width: '10%' }} />
                <col style={{ width: '11%' }} />
                {canWrite && <col style={{ width: '4%' }} />}
              </colgroup>
              <thead>
                <tr>
                  <th>الدارس</th>
                  {components.map((c) => (
                    <th key={c.key}>
                      {c.label}
                      <span className="cw-cap">
                        {c.weightPercent}٪ · من {c.maxScore}
                      </span>
                    </th>
                  ))}
                  <th>البونص / الخصم</th>
                  <th>المجموع</th>
                  {canWrite && <th style={{ width: '1%', whiteSpace: 'nowrap' }}> </th>}
                </tr>
              </thead>
              <tbody>
                {rows.map((s) => {
                  const res = resultFor(s.id);
                  const own = scores.filter((x) => x.studentId === s.id);
                  const last = own.sort((a, b) => String(b.updatedAt ?? '').localeCompare(String(a.updatedAt ?? '')))[0];
                  return (
                    <tr key={s.id}>
                      <td data-label="الدارس">
                        <div className="staff-name">{s.name}</div>
                        <div className="staff-sub cw-code">{s.code}</div>
                        {last && (
                          <div className="cw-last">
                            آخر رصد: {last.recordedByName || '—'}
                          </div>
                        )}
                      </td>
                      {components.map((c) => (
                        <td key={c.key} data-label={c.label}>
                          {canWrite ? (
                            <input
                              className={`quick-eval-input${draft[`${s.id}_${c.key}`] ? ' filled' : ''}`}
                              type="number"
                              min={0}
                              max={c.maxScore}
                              dir="ltr"
                              value={draft[`${s.id}_${c.key}`] ?? ''}
                              onChange={(e) => setDraft((p) => ({ ...p, [`${s.id}_${c.key}`]: e.target.value }))}
                              aria-label={`${c.label} — ${s.name}`}
                            />
                          ) : (
                            <span>{res?.components.find((x) => x.key === c.key)?.score ?? '—'}</span>
                          )}
                        </td>
                      ))}
                      <td data-label="البونص / الخصم">
                        {res && res.entered > 0 ? (
                          <span className="chip gold cw-adj" title="بونص / خصم">
                            {`+${res.bonus} / −${res.deduction}`}
                          </span>
                        ) : (
                          <span>—</span>
                        )}
                      </td>
                      <td data-label="المجموع">
                        <div className="cw-total-val">
                          {res && res.entered > 0 ? `${res.final}٪` : '—'}
                        </div>
                        <div className="bar" aria-hidden="true">
                          <i style={{ width: `${Math.min(Math.max(res?.final ?? 0, 0), 100)}%` }} />
                        </div>
                        {res && res.entered > 0 && res.capped && (
                          <span className="cw-last" title="التفصيل الخام بيتعرض لحد ١٢٠٪، والمعتمد سقفه ١٠٠٪">
                            خام {res.raw}٪ ← سقف ١٠٠٪
                          </span>
                        )}
                        {res && res.entered > 0 && res.missing > 0 && (
                          <span className="cw-last">
                            {res.entered} من {components.length}
                          </span>
                        )}
                      </td>
                      {canWrite && (
                        <td>
                          <button
                            className="btn-icon ok"
                            title="حفظ درجات الدارس"
                            aria-label={`حفظ درجات ${s.name}`}
                            disabled={busy}
                            onClick={() => saveRow(s.id)}
                          >
                            <Icon name="check" size={18} />
                          </button>
                        </td>
                      )}
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          <p className="footnote">
            البونص/الخصم سطر منفصل مش بند سادس — بيتضاف أو بيتخصم بعد مجموع البنود.
            {!canWrite && ' العرض للقراءة فقط.'}
          </p>
        </div>
      )}
    </>
  );
}
