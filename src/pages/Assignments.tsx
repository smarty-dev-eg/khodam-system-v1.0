import { useEffect, useMemo, useState } from 'react';
import { useAuth } from '../lib/auth';
import { useSettings } from '../lib/settings';
import { serviceInfo } from '../lib/service';
import { getStudent, listBatches, listStudents, listTerms } from '../lib/data';
import { listBooks } from '../lib/examSchedule';
import {
  ASSIGNMENT_KINDS,
  ASSIGNMENT_KIND_LABEL,
  assignmentProgress,
  createAssignment,
  getMySubmission,
  gradeSubmission,
  listAssignmentsForTerm,
  listSubmissions,
  submitAssignment,
  type Assignment,
  type AssignmentKind,
  type Submission,
} from '../lib/assignments';
import { useToast } from '../components/Toast';
import Icon from '../components/Icon';
import type { Batch, Student, Term } from '../lib/types';

/**
 * التحضيرات والواجبات والأبحاث (§9.4).
 * الخادم/الطاقم: ينشئ التكليف ويشوف التسليمات ويقيّمها.
 * الدارس: يشوف تكاليف دفعته، يسلّم، ويشوف درجته بعد التقييم.
 */

const STATUS_LABEL: Record<string, string> = {
  submitted: 'اتسلّم',
  late: 'متأخر',
  graded: 'اتقيّم',
};

export default function Assignments() {
  const { profile } = useAuth();
  const { settings } = useSettings();
  const toast = useToast();
  const churchName = serviceInfo(settings).name;

  const isStudent = profile?.role === 'student';
  const canCreate = ['amin', 'priest', 'developer', 'assistant'].includes(profile?.role ?? '');

  const [terms, setTerms] = useState<Term[]>([]);
  const [termId, setTermId] = useState('');
  const [batches, setBatches] = useState<Batch[]>([]);
  const [books, setBooks] = useState<{ id: string; title: string }[]>([]);
  const [students, setStudents] = useState<Student[]>([]);
  const [rows, setRows] = useState<Assignment[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [showForm, setShowForm] = useState(false);
  const [busy, setBusy] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [title, setTitle] = useState('');
  const [kind, setKind] = useState<AssignmentKind>('homework');
  const [description, setDescription] = useState('');
  const [batchId, setBatchId] = useState('');
  const [bookTitle, setBookTitle] = useState('');
  const [dueDate, setDueDate] = useState('');
  const [maxScore, setMaxScore] = useState(10);

  const [openId, setOpenId] = useState('');
  const [subs, setSubs] = useState<Submission[]>([]);
  const [counts, setCounts] = useState<Record<string, number>>({});
  const [scoreDraft, setScoreDraft] = useState<Record<string, string>>({});
  const [myText, setMyText] = useState('');
  const [mySub, setMySub] = useState<Submission | null>(null);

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
    if (isStudent && profile?.linkedId) {
      getStudent(profile.linkedId)
        .then((st) => setStudents(st ? [st] : []))
        .catch(() => undefined);
    } else {
      listStudents().then(setStudents).catch(() => undefined);
    }
  }, [isStudent, profile?.linkedId]);

  const load = () => {
    if (!termId) return;
    setLoading(true);
    setError(null);
    listAssignmentsForTerm(termId)
      .then(async (list) => {
        setRows(list);
        // عدد التسليمات لكل تكليف من غير ما تفتح كل واحد
        if (!isStudent) {
          const pairs = await Promise.all(
            list.map((a) =>
              listSubmissions(a.id)
                .then((rows) => [a.id, rows.length] as const)
                .catch(() => [a.id, 0] as const),
            ),
          );
          setCounts(Object.fromEntries(pairs));
        }
      })
      .catch((e: Error) => setError(e.message))
      .finally(() => setLoading(false));
  };

  useEffect(load, [termId, isStudent]);

  const myStudent = useMemo(
    () => (isStudent ? { id: profile?.linkedId ?? '', name: profile?.name ?? '' } : null),
    [isStudent, profile],
  );

  const visible = useMemo(() => {
    if (!isStudent || !myStudent) return rows;
    const mine = students.find((s) => s.id === myStudent.id);
    return rows.filter((a) => !mine || a.batchId === mine.batchId);
  }, [rows, isStudent, myStudent, students]);

  const openAssignment = async (a: Assignment) => {
    setOpenId(a.id);
    setSubs([]);
    setMySub(null);
    setMyText('');
    if (isStudent && myStudent) {
      const mine = await getMySubmission(a.id, myStudent.id).catch(() => null);
      setMySub(mine);
      setMyText(mine?.text ?? '');
      return;
    }
    const list = await listSubmissions(a.id).catch(() => []);
    setSubs(list);
    setScoreDraft(Object.fromEntries(list.map((s) => [s.id, s.score === null ? '' : String(s.score)])));
  };

  const create = async () => {
    if (!profile) return;
    setBusy(true);
    setFormError(null);
    try {
      const book = books.find((b) => b.title === bookTitle);
      await createAssignment(
        {
          title,
          kind,
          description,
          batchId,
          bookId: book?.id,
          bookTitle: bookTitle || undefined,
          termId,
          dueDate,
          maxScore: Number(maxScore),
        },
        { uid: profile.uid, name: profile.name || profile.email },
      );
      toast.push('اتضاف التكليف.');
      setTitle('');
      setDescription('');
      setShowForm(false);
      load();
    } catch (e) {
      setFormError((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const grade = async (sub: Submission, assignment: Assignment) => {
    if (!profile) return;
    setBusy(true);
    try {
      await gradeSubmission(sub, assignment, Number(scoreDraft[sub.id] ?? ''), {
        uid: profile.uid,
        name: profile.name || profile.email,
      });
      toast.push('اتسجلت الدرجة.');
      const list = await listSubmissions(assignment.id);
      setSubs(list);
      setScoreDraft(Object.fromEntries(list.map((s) => [s.id, s.score === null ? '' : String(s.score)])));
    } catch (e) {
      toast.push((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const submitMine = async (assignment: Assignment) => {
    if (!myStudent) return;
    setBusy(true);
    try {
      await submitAssignment(assignment, myStudent, myText);
      toast.push('اتسجل تسليمك.');
      const mine = await getMySubmission(assignment.id, myStudent.id);
      setMySub(mine);
      const list = await listSubmissions(assignment.id).catch(() => []);
      setSubs(list);
    } catch (e) {
      toast.push((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const open = rows.find((a) => a.id === openId) ?? null;
  const progress = open ? assignmentProgress(open, students, subs) : null;

  return (
    <>
      <div className="page-head">
        <div>
          <h1>التحضيرات والواجبات</h1>
          <p className="sub">
            {isStudent
              ? 'تكاليف دفعتك وتاريخ تسليمها ودرجتك بعد التقييم.'
              : 'كل تكليف بتاريخ تسليم ودرجة عظمى، والتسليمات بتتصحح هنا.'}
          </p>
        </div>
        <div className="acts print-actions">
          {canCreate && (
            <button className="btn btn-primary" onClick={() => setShowForm((v) => !v)}>
              <Icon name="plus" size={16} /> تكليف جديد
            </button>
          )}
          <button className="btn btn-outline" onClick={() => window.print()}>
            <Icon name="folder" size={16} /> طباعة
          </button>
        </div>
      </div>

      {error && <div className="danger-msg">{error}</div>}

      {canCreate && showForm && (
        <div className="card print-actions">
          <div className="card-title"><Icon name="clipboard" /> تكليف جديد</div>
          <div className="gold-line" />
          <div className="form-grid">
            <div className="form-group">
              <label>العنوان</label>
              <input type="text" value={title} onChange={(e) => setTitle(e.target.value)} />
            </div>
            <div className="form-group">
              <label>النوع</label>
              <select value={kind} onChange={(e) => setKind(e.target.value as AssignmentKind)}>
                {ASSIGNMENT_KINDS.map((k) => (
                  <option key={k} value={k}>{ASSIGNMENT_KIND_LABEL[k]}</option>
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
              <label>الكتاب (اختياري)</label>
              <select value={bookTitle} onChange={(e) => setBookTitle(e.target.value)}>
                <option value="">بدون كتاب</option>
                {books.map((b) => (
                  <option key={b.id} value={b.title}>{b.title}</option>
                ))}
              </select>
            </div>
            <div className="form-group">
              <label>تاريخ التسليم</label>
              <input type="date" value={dueDate} onChange={(e) => setDueDate(e.target.value)} />
            </div>
            <div className="form-group">
              <label>الدرجة العظمى</label>
              <input type="number" min={1} value={maxScore} onChange={(e) => setMaxScore(Number(e.target.value))} />
            </div>
          </div>
          <div className="form-group">
            <label>الوصف (اختياري)</label>
            <textarea rows={2} value={description} onChange={(e) => setDescription(e.target.value)} />
          </div>
          {formError && <div className="danger-msg">{formError}</div>}
          <div className="btn-row">
            <button className="btn btn-primary" onClick={create} disabled={busy}>
              {busy ? 'جاري الحفظ…' : 'حفظ التكليف'}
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
            <div className="print-title">التحضيرات والواجبات — {terms.find((t) => t.id === termId)?.name ?? ''}</div>
          </div>
          <div className="card-title">
            <Icon name="clipboard" /> التكاليف — {visible.length}
          </div>
          <div className="gold-line" />
          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>التكليف</th><th>النوع</th><th>الكتاب</th><th>التسليم</th><th>الدرجة العظمى</th>
                  {isStudent ? <th>حالتي</th> : <th>التسليمات</th>}
                  <th className="print-actions">تفاصيل</th>
                </tr>
              </thead>
              <tbody>
                {visible.map((a) => (
                  <tr key={a.id}>
                    <td data-label="التكليف">{a.title}</td>
                    <td data-label="النوع">{ASSIGNMENT_KIND_LABEL[a.kind]}</td>
                    <td data-label="الكتاب">{a.bookTitle ?? '—'}</td>
                    <td data-label="التسليم">{a.dueDate}</td>
                    <td data-label="الدرجة العظمى">{a.maxScore}</td>
                    <td data-label={isStudent ? 'حالتي' : 'التسليمات'}>
                      {isStudent
                        ? a.id === openId && mySub
                          ? `${STATUS_LABEL[mySub.status] ?? mySub.status}${mySub.score === null ? '' : ` — ${mySub.score}/${a.maxScore}`}`
                          : 'افتح التفاصيل'
                        : `${counts[a.id] ?? 0} تسليم`}
                    </td>
                    <td data-label="تفاصيل" className="print-actions">
                      <button className="btn btn-outline" onClick={() => openAssignment(a)}>
                        {openId === a.id ? 'مفتوح' : 'فتح'}
                      </button>
                    </td>
                  </tr>
                ))}
                {!visible.length && <tr><td colSpan={7}>مفيش تكاليف في الترم ده.</td></tr>}
              </tbody>
            </table>
          </div>
          <div className="print-sign">
            <span>التاريخ: {new Date().toLocaleDateString('ar-EG')}</span>
            <span>أعدّه: {profile?.name || profile?.email || '—'}</span>
          </div>
        </div>
      )}

      {open && !isStudent && (
        <div className="card">
          <div className="card-title"><Icon name="users" /> تسليمات — {open.title}</div>
          <div className="gold-line" />
          {progress && (
            <div className="lines">
              <div className="line"><span>الدارسين المستهدفين</span><b>{progress.total}</b></div>
              <div className="line"><span>سلّموا</span><b>{progress.submitted}</b></div>
              <div className="line"><span>اتقيّموا</span><b>{progress.graded}</b></div>
              <div className="line"><span>متأخرين</span><b>{progress.late}</b></div>
              <div className="line"><span>لسه ما سلّموش</span><b>{progress.missing}</b></div>
            </div>
          )}
          <div className="table-wrap" style={{ marginTop: 12 }}>
            <table>
              <thead>
                <tr><th>الدارس</th><th>التسليم</th><th>الحالة</th><th>الدرجة</th><th className="print-actions">تقييم</th></tr>
              </thead>
              <tbody>
                {subs.map((s) => (
                  <tr key={s.id}>
                    <td data-label="الدارس">{s.studentName}</td>
                    <td data-label="التسليم">{s.text}</td>
                    <td data-label="الحالة">{STATUS_LABEL[s.status] ?? s.status}</td>
                    <td data-label="الدرجة">{s.score === null ? '—' : `${s.score} / ${open.maxScore}`}</td>
                    <td data-label="تقييم" className="print-actions">
                      <div className="btn-row">
                        <input
                          className="quick-eval-input"
                          type="number"
                          min={0}
                          max={open.maxScore}
                          value={scoreDraft[s.id] ?? ''}
                          onChange={(e) => setScoreDraft((prev) => ({ ...prev, [s.id]: e.target.value }))}
                        />
                        <button className="btn btn-primary" disabled={busy} onClick={() => grade(s, open)}>
                          حفظ
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
                {!subs.length && <tr><td colSpan={5}>مفيش تسليمات لسه.</td></tr>}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {open && isStudent && (
        <div className="card">
          <div className="card-title"><Icon name="book" /> تسليمي — {open.title}</div>
          <div className="gold-line" />
          <p className="card-note">
            تاريخ التسليم {open.dueDate} · الدرجة العظمى {open.maxScore}
            {open.description ? ` · ${open.description}` : ''}
          </p>
          {mySub && (
            <div className="lines">
              <div className="line"><span>الحالة</span><b>{STATUS_LABEL[mySub.status] ?? mySub.status}</b></div>
              <div className="line"><span>تاريخ التسليم الفعلي</span><b>{mySub.submittedAt.slice(0, 10)}</b></div>
              <div className="line">
                <span>الدرجة</span>
                <b>{mySub.score === null ? 'لسه ما اتقيّمتش' : `${mySub.score} من ${open.maxScore}`}</b>
              </div>
            </div>
          )}
          <div className="form-group">
            <label>{mySub ? 'تعديل التسليم' : 'نص التسليم'}</label>
            <textarea rows={3} value={myText} onChange={(e) => setMyText(e.target.value)} />
          </div>
          <button className="btn btn-primary" onClick={() => submitMine(open)} disabled={busy}>
            {mySub ? 'تحديث التسليم' : 'تسليم'}
          </button>
        </div>
      )}
    </>
  );
}
