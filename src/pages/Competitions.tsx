import { useEffect, useMemo, useState } from 'react';
import { useAuth } from '../lib/auth';
import { useSettings } from '../lib/settings';
import { serviceInfo } from '../lib/service';
import { listBatches, listStudents, listTerms } from '../lib/data';
import { listBooks } from '../lib/examSchedule';
import {
  competitionProgress,
  createCompetition,
  listCompetitionResults,
  listCompetitionsForTerm,
  resultPercent,
  saveCompetitionResult,
  subjectSuggestions,
  type Competition,
  type CompetitionResult,
} from '../lib/competitions';
import { useToast } from '../components/Toast';
import Icon from '../components/Icon';
import type { Batch, Student, Term } from '../lib/types';

/**
 * مسابقات المنهج (§9.3): تعريف المسابقة (مادة + كتاب + ترم + عدد أسئلة + درجة
 * + تاريخ)، تسجيل نتيجة كل دارس، ومتابعة المنجز والمتبقي وتفاصيل الأداء.
 */

export default function Competitions() {
  const { profile } = useAuth();
  const { settings } = useSettings();
  const toast = useToast();
  const churchName = serviceInfo(settings).name;

  const [terms, setTerms] = useState<Term[]>([]);
  const [termId, setTermId] = useState('');
  const [batches, setBatches] = useState<Batch[]>([]);
  const [books, setBooks] = useState<{ id: string; title: string }[]>([]);
  const [students, setStudents] = useState<Student[]>([]);
  const [rows, setRows] = useState<Competition[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [showForm, setShowForm] = useState(false);
  const [busy, setBusy] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [subject, setSubject] = useState('');
  const [bookTitle, setBookTitle] = useState('');
  const [batchId, setBatchId] = useState('');
  const [questions, setQuestions] = useState(10);
  const [maxScore, setMaxScore] = useState(10);
  const [date, setDate] = useState('');
  const [note, setNote] = useState('');

  const [openId, setOpenId] = useState('');
  const [results, setResults] = useState<CompetitionResult[]>([]);
  const [counts, setCounts] = useState<Record<string, number>>({});
  const [draft, setDraft] = useState<Record<string, string>>({});

  useEffect(() => {
    listTerms().then((t) => {
      setTerms(t);
      setTermId((prev) => prev || t[0]?.id || '');
    }).catch(() => undefined);
    listBatches().then((b) => {
      setBatches(b);
      setBatchId((prev) => prev || b[0]?.id || '');
    }).catch(() => undefined);
    listBooks().then(setBooks).catch(() => undefined);
    listStudents().then(setStudents).catch(() => undefined);
  }, []);

  const load = () => {
    if (!termId) return;
    setLoading(true);
    setError(null);
    listCompetitionsForTerm(termId)
      .then(async (list) => {
        setRows(list);
        // عدد المسجلين لكل مسابقة من غير ما تفتحها
        const pairs = await Promise.all(
          list.map((c) =>
            listCompetitionResults(c.id)
              .then((r) => [c.id, r.length] as const)
              .catch(() => [c.id, 0] as const),
          ),
        );
        setCounts(Object.fromEntries(pairs));
      })
      .catch((e: Error) => setError(e.message))
      .finally(() => setLoading(false));
  };

  useEffect(load, [termId]);

  const suggestions = useMemo(() => subjectSuggestions(rows), [rows]);
  const open = rows.find((c) => c.id === openId) ?? null;
  const progress = open ? competitionProgress(open, students, results) : null;
  const targeted = open
    ? students.filter(
        (s) => s.batchId === open.batchId && s.status !== 'graduated' && s.status !== 'withdrawn',
      )
    : [];

  const create = async () => {
    if (!profile) return;
    setBusy(true);
    setFormError(null);
    try {
      const book = books.find((b) => b.title === bookTitle);
      await createCompetition(
        {
          subject,
          bookId: book?.id,
          bookTitle: bookTitle || undefined,
          termId,
          batchId,
          questions: Number(questions),
          maxScore: Number(maxScore),
          date,
          note,
        },
        { uid: profile.uid, name: profile.name || profile.email },
      );
      toast.push('اتسجلت المسابقة.');
      setSubject('');
      setNote('');
      setShowForm(false);
      load();
    } catch (e) {
      setFormError((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const openCompetition = async (c: Competition) => {
    setOpenId(c.id);
    const list = await listCompetitionResults(c.id).catch(() => []);
    setResults(list);
    setDraft(Object.fromEntries(list.map((r) => [r.studentId, String(r.score)])));
  };

  const saveResult = async (student: Student) => {
    if (!profile || !open) return;
    setBusy(true);
    try {
      await saveCompetitionResult(
        open,
        { id: student.id, name: student.name },
        Number(draft[student.id] ?? ''),
        { uid: profile.uid, name: profile.name || profile.email },
      );
      const list = await listCompetitionResults(open.id);
      setResults(list);
      setDraft(Object.fromEntries(list.map((r) => [r.studentId, String(r.score)])));
      toast.push(`اتسجلت درجة ${student.name}.`);
    } catch (e) {
      toast.push((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const exportCsv = () => {
    if (!open) return;
    const header = ['الدارس', 'الدرجة', 'من', 'النسبة %'];
    const body = results.map((r) => [r.studentName, r.score, open.maxScore, resultPercent(open, r.score)]);
    const csv = [header, ...body]
      .map((row) => row.map((c) => `"${String(c).replace(/"/g, '""')}"`).join(','))
      .join('\r\n');
    const blob = new Blob(['\uFEFF' + csv], { type: 'text/csv;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `مسابقة-${open.subject}.csv`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
  };

  return (
    <>
      <div className="page-head">
        <div>
          <h1>مسابقات المنهج</h1>
          <p className="sub">
            كل مسابقة بمادتها وكتابها وعدد أسئلتها ودرجتها وتاريخها، ونتيجة كل دارس على حدة.
          </p>
        </div>
        <div className="acts print-actions">
          <button className="btn btn-primary" onClick={() => setShowForm((v) => !v)}>
            <Icon name="plus" size={16} /> مسابقة جديدة
          </button>
          <button className="btn btn-outline" onClick={() => window.print()}>
            <Icon name="folder" size={16} /> طباعة
          </button>
        </div>
      </div>

      {error && <div className="danger-msg">{error}</div>}

      {showForm && (
        <div className="card print-actions">
          <div className="card-title"><Icon name="target" /> مسابقة جديدة</div>
          <div className="gold-line" />
          <div className="form-grid">
            <div className="form-group">
              <label>مادة المسابقة</label>
              <input
                type="text"
                list="subject-suggestions"
                value={subject}
                onChange={(e) => setSubject(e.target.value)}
                placeholder="اكتب المادة"
              />
              <datalist id="subject-suggestions">
                {suggestions.map((s) => (
                  <option key={s} value={s} />
                ))}
              </datalist>
              <div className="footnote">الاقتراحات من المسابقات اللي اتسجلت قبل كده.</div>
            </div>
            <div className="form-group">
              <label>الكتاب</label>
              <select value={bookTitle} onChange={(e) => setBookTitle(e.target.value)}>
                <option value="">بدون كتاب</option>
                {books.map((b) => (
                  <option key={b.id} value={b.title}>{b.title}</option>
                ))}
              </select>
            </div>
            <div className="form-group">
              <label>الدفعة</label>
              <select value={batchId} onChange={(e) => setBatchId(e.target.value)}>
                {batches.map((b) => (
                  <option key={b.id} value={b.id}>{b.name}</option>
                ))}
              </select>
            </div>
            <div className="form-group">
              <label>عدد الأسئلة</label>
              <input type="number" min={1} value={questions} onChange={(e) => setQuestions(Number(e.target.value))} />
            </div>
            <div className="form-group">
              <label>درجة المسابقة</label>
              <input type="number" min={1} value={maxScore} onChange={(e) => setMaxScore(Number(e.target.value))} />
            </div>
            <div className="form-group">
              <label>تاريخ الإجراء</label>
              <input type="date" value={date} onChange={(e) => setDate(e.target.value)} />
            </div>
          </div>
          <div className="form-group">
            <label>ملاحظات (اختياري)</label>
            <input type="text" value={note} onChange={(e) => setNote(e.target.value)} />
          </div>
          {formError && <div className="danger-msg">{formError}</div>}
          <div className="btn-row">
            <button className="btn btn-primary" onClick={create} disabled={busy}>
              {busy ? 'جاري الحفظ…' : 'حفظ المسابقة'}
            </button>
            <button className="btn btn-outline" onClick={() => setShowForm(false)} disabled={busy}>إلغاء</button>
          </div>
        </div>
      )}

      <div className="toolbar print-actions">
        <div className="toolbar-filters">
          <select className="filter-select" value={termId} onChange={(e) => setTermId(e.target.value)} aria-label="الترم">
            {terms.map((t) => (
              <option key={t.id} value={t.id}>{t.name}</option>
            ))}
          </select>
        </div>
      </div>

      {loading && (
        <div className="loading-state-box">
          <div className="state-box-icon"><Icon name="clock" size={28} /></div>
          <p>جاري التحميل…</p>
        </div>
      )}

      {!loading && (
        <div className="card print-area">
          <div className="print-head">
            <div className="print-church">{churchName}</div>
            <div className="print-title">مسابقات المنهج — {terms.find((t) => t.id === termId)?.name ?? ''}</div>
          </div>
          <div className="card-title">
            <Icon name="target" /> المسابقات — {rows.length}
          </div>
          <div className="gold-line" />
          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>المادة</th><th>الكتاب</th><th>التاريخ</th><th>الأسئلة</th>
                  <th>الدرجة</th><th>المسجلين</th><th className="print-actions">تفاصيل</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((c) => (
                  <tr key={c.id}>
                    <td data-label="المادة">{c.subject}</td>
                    <td data-label="الكتاب">{c.bookTitle ?? '—'}</td>
                    <td data-label="التاريخ">{c.date}</td>
                    <td data-label="الأسئلة">{c.questions}</td>
                    <td data-label="الدرجة">{c.maxScore}</td>
                    <td data-label="المسجلين">{counts[c.id] ?? 0}</td>
                    <td data-label="تفاصيل" className="print-actions">
                      <button className="btn btn-outline" onClick={() => openCompetition(c)}>
                        {openId === c.id ? 'مفتوح' : 'فتح'}
                      </button>
                    </td>
                  </tr>
                ))}
                {!rows.length && <tr><td colSpan={7}>مفيش مسابقات في الترم ده.</td></tr>}
              </tbody>
            </table>
          </div>
          <div className="print-sign">
            <span>التاريخ: {new Date().toLocaleDateString('ar-EG')}</span>
            <span>أعدّه: {profile?.name || profile?.email || '—'}</span>
          </div>
        </div>
      )}

      {open && (
        <div className="card">
          <div className="card-title">
            <Icon name="users" /> أداء الدارسين — {open.subject} ({open.maxScore} درجة)
          </div>
          <div className="gold-line" />
          {progress && (
            <div className="lines">
              <div className="line"><span>الدارسين المستهدفين</span><b>{progress.targeted}</b></div>
              <div className="line"><span>اتسجلت درجاتهم</span><b>{progress.recorded}</b></div>
              <div className="line"><span>لسه ما اتسجلوش</span><b>{progress.missing}</b></div>
              <div className="line"><span>المتوسط</span><b>{progress.average === null ? '—' : progress.average}</b></div>
              <div className="line"><span>الأعلى / الأقل</span><b>{progress.top === null ? '—' : `${progress.top} / ${progress.lowest}`}</b></div>
            </div>
          )}
          <div className="btn-row print-actions" style={{ margin: '10px 0' }}>
            <button className="btn btn-outline" onClick={exportCsv} disabled={!results.length}>
              تصدير CSV
            </button>
          </div>
          <div className="table-wrap">
            <table>
              <thead>
                <tr><th>الدارس</th><th>الدرجة</th><th>النسبة</th><th className="print-actions">تسجيل</th></tr>
              </thead>
              <tbody>
                {targeted.map((s) => {
                  const row = results.find((r) => r.studentId === s.id);
                  return (
                    <tr key={s.id}>
                      <td data-label="الدارس">{s.name}</td>
                      <td data-label="الدرجة">{row ? `${row.score} / ${open.maxScore}` : '—'}</td>
                      <td data-label="النسبة">{row ? `${resultPercent(open, row.score)}٪` : '—'}</td>
                      <td data-label="تسجيل" className="print-actions">
                        <div className="btn-row">
                          <input
                            className="quick-eval-input"
                            type="number"
                            min={0}
                            max={open.maxScore}
                            value={draft[s.id] ?? ''}
                            onChange={(e) => setDraft((prev) => ({ ...prev, [s.id]: e.target.value }))}
                          />
                          <button className="btn btn-primary" disabled={busy} onClick={() => saveResult(s)}>
                            حفظ
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })}
                {!targeted.length && <tr><td colSpan={4}>مفيش دارسين في دفعة المسابقة.</td></tr>}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </>
  );
}
