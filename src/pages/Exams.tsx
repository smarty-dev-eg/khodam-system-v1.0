import { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { useAuth } from '../lib/auth';
import { useSettings } from '../lib/settings';
import { listBatches, listStudents, listTerms } from '../lib/data';
import {
  computeExamSummary,
  listExamResultsForStudent,
  listExamResultsForTerm,
  resolveExamSettings,
  saveExamResult,
  type ExamResult,
} from '../lib/exams';
import { useToast } from '../components/Toast';
import { keepLatestAttemptRows, loadAttemptIndex } from '../lib/attempts';
import Icon from '../components/Icon';
import type { Batch, Student, Term } from '../lib/types';

type Draft = Record<string, string>;

export default function Exams() {
  const { profile } = useAuth();
  const { settings } = useSettings();
  const toast = useToast();

  const [terms, setTerms] = useState<Term[]>([]);
  const [termId, setTermId] = useState('');
  const [batches, setBatches] = useState<Batch[]>([]);
  const [batchId, setBatchId] = useState('');
  const [students, setStudents] = useState<Student[]>([]);
  const [results, setResults] = useState<ExamResult[]>([]);
  const [draft, setDraft] = useState<Draft>({});
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const isStudent = profile?.role === 'student';
  // الدرجة بيكتبها الأب الكاهن بس. أي حد تاني بيبعت طلب تعديل.
  const canWrite = profile ? ['priest', 'developer'].includes(profile.role) : false;

  const exam = resolveExamSettings(settings);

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

  useEffect(() => {
    if (!settings) return;
    setLoading(true);
    setError(null);
    const load = isStudent
      ? profile?.linkedId
        ? listExamResultsForStudent(profile.linkedId, termId || undefined)
        : Promise.resolve([])
      : termId
        ? listExamResultsForTerm(termId)
        : Promise.resolve([]);
    load
      .then(async (rows) => {
        if (!isStudent && termId) {
          const index = await loadAttemptIndex(termId).catch(() => new Map<string, string>());
          rows = keepLatestAttemptRows(rows, termId, index);
        }
        setResults(rows);
        const d: Draft = {};
        for (const r of rows) d[`${r.studentId}_${r.subjectKey}`] = String(r.mark);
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

  const summaryFor = (studentId: string) => {
    const own = results.filter((r) => r.studentId === studentId);
    const merged: ExamResult[] = [];
    for (const s of exam.subjects) {
      const existing = own.find((r) => r.subjectKey === s.key);
      const raw = draft[`${studentId}_${s.key}`];
      const typed = raw !== undefined && raw !== '' ? Number(raw) : null;
      const mark = typed !== null && !Number.isNaN(typed) ? typed : existing ? existing.mark : null;
      if (mark === null) continue;
      merged.push({
        id: `${studentId}_${s.key}`,
        studentId,
        termId,
        subjectKey: s.key,
        mark,
        maxMark: existing?.maxMark ?? s.maxScore,
        recordedBy: existing?.recordedBy ?? '',
      });
    }
    return computeExamSummary(exam, merged);
  };

  const saveRow = async (studentId: string) => {
    if (!profile) return;
    setBusy(true);
    setError(null);
    try {
      for (const s of exam.subjects) {
        const raw = draft[`${studentId}_${s.key}`];
        if (raw === undefined || raw === '') continue;
        const value = Math.min(Math.max(Number(raw) || 0, 0), s.maxScore);
        await saveExamResult(
          { studentId, termId, subject: s, mark: value },
          { uid: profile.uid, name: profile.name },
        );
      }
      setResults(await listExamResultsForTerm(termId));
      toast.push('اتحفظت درجات الامتحان.');
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  if (!settings) {
    return (
      <div className="loading-state-box">
        <div className="state-box-icon"><Icon name="clock" size={28} /></div>
        <p>جاري تحميل الإعدادات…</p>
      </div>
    );
  }

  const termName = terms.find((t) => t.id === termId)?.name ?? '—';
  const totalMax = exam.subjects.filter((s) => s.countInTotal).reduce((sum, s) => sum + s.maxScore, 0);

  return (
    <>
      <div className="page-head">
        <div>
          <h1>درجات الامتحانات</h1>
          <p className="sub">
            {termName} · {exam.subjects.length} مادة · المجموع من {totalMax} · النسبة من الدرجة العظمى في الإعدادات
          </p>
        </div>
        <div className="acts">
          {!canWrite && !isStudent && (
            <Link className="btn btn-primary" to="/app/corrections?type=examMark">
              <Icon name="pencil" size={16} /> طلب تعديل درجة
            </Link>
          )}
          <Link className="btn btn-outline" to="/app/result">
            <Icon name="chart" size={16} /> النتيجة والأهلية
          </Link>
        </div>
      </div>

      {!isStudent && (
        <div className="toolbar">
          <div className="toolbar-filters">
            <select className="filter-select" value={termId} onChange={(e) => setTermId(e.target.value)} aria-label="الترم">
              {terms.map((t) => (
                <option key={t.id} value={t.id}>{t.name}</option>
              ))}
            </select>
            <select className="filter-select" value={batchId} onChange={(e) => setBatchId(e.target.value)} aria-label="الدفعة">
              {batches.map((b) => (
                <option key={b.id} value={b.id}>{b.name}</option>
              ))}
            </select>
          </div>
          <span className="spacer" />
          <p className="footnote">
            درجة المادة هي درجة الامتحان بس — الحضور وأعمال السنة ليهم شاشاتهم.
            {!canWrite && ' التعديل هنا بيتبعت طلب للأب الكاهن.'}
          </p>
        </div>
      )}

      {error && <div className="danger-msg">{error}</div>}
      {loading && (
        <div className="loading-state-box">
          <div className="state-box-icon"><Icon name="clock" size={28} /></div>
          <p>جاري التحميل…</p>
        </div>
      )}

      {!loading && rows.length === 0 && (
        <div className="empty-state-box">
          <div className="state-box-icon"><Icon name="clipboard" size={30} /></div>
          <h4>مفيش دارسين في الدفعة دي</h4>
          <p>اختار دفعة فيها دارسين، أو أضف دارس من شاشة الدارسين.</p>
        </div>
      )}

      {!loading && rows.length > 0 && (
        <div className="card">
          <div className="table-wrap">
            <table className="cw-table ex-table">
              <colgroup>
                <col style={{ width: '13%' }} />
                {exam.subjects.map((s) => (
                  <col key={s.key} style={{ width: '8.5%' }} />
                ))}
                <col style={{ width: '12%' }} />
                {canWrite && <col style={{ width: '5%' }} />}
              </colgroup>
              <thead>
                <tr>
                  <th>الدارس</th>
                  {exam.subjects.map((s) => (
                    <th key={s.key}>
                      {s.label}
                      <span className="cw-cap">من {s.maxScore}</span>
                    </th>
                  ))}
                  <th>مجموع الامتحان</th>
                  {canWrite && <th> </th>}
                </tr>
              </thead>
              <tbody>
                {rows.map((st) => {
                  const sum = summaryFor(st.id);
                  const own = results.filter((r) => r.studentId === st.id);
                  const last = own.sort((a, b) => String(b.updatedAt ?? '').localeCompare(String(a.updatedAt ?? '')))[0];
                  return (
                    <tr key={st.id}>
                      <td data-label="الدارس">
                        <div className="staff-name">{st.name}</div>
                        <div className="staff-sub cw-code">{st.code}</div>
                        {last && <div className="cw-last">آخر رصد: {last.recordedByName || '—'}</div>}
                      </td>
                      {exam.subjects.map((s) => (
                        <td key={s.key} data-label={s.label}>
                          {canWrite ? (
                            <input
                              className={`quick-eval-input${draft[`${st.id}_${s.key}`] ? ' filled' : ''}`}
                              type="number"
                              min={0}
                              max={s.maxScore}
                              dir="ltr"
                              value={draft[`${st.id}_${s.key}`] ?? ''}
                              onChange={(e) => setDraft((p) => ({ ...p, [`${st.id}_${s.key}`]: e.target.value }))}
                              aria-label={`${s.label} — ${st.name}`}
                            />
                          ) : (
                            <span>{sum.rows.find((r) => r.key === s.key)?.mark ?? '—'}</span>
                          )}
                        </td>
                      ))}
                      <td data-label="مجموع الامتحان">
                        <div className="cw-total-val">
                          {sum.entered > 0 ? `${sum.obtained} / ${sum.available}` : '—'}
                        </div>
                        <div className="bar" aria-hidden="true">
                          <i style={{ width: `${Math.min(Math.max(sum.percent, 0), 100)}%` }} />
                        </div>
                        {sum.entered > 0 && <span className="cw-last">{sum.percent}٪</span>}
                      </td>
                      {canWrite && (
                        <td>
                          <button
                            className="btn-icon ok"
                            title="حفظ درجات الامتحان"
                            aria-label={`حفظ درجات ${st.name}`}
                            disabled={busy}
                            onClick={() => saveRow(st.id)}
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
            النسبة بتتحسب من مجموع الدرجات العظمى للمواد اللي بتدخل في المجموع.
            {!canWrite && ' العرض للقراءة فقط.'}
          </p>
        </div>
      )}
    </>
  );
}
