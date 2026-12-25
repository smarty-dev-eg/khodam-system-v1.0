import { useEffect, useMemo, useState } from 'react';
import { useAuth } from '../lib/auth';
import { listStudents, listTerms } from '../lib/data';
import { listBooks, type BookOption } from '../lib/examSchedule';
import { listAllAttempts, startAttempt, type Attempt } from '../lib/attempts';
import { useToast } from '../components/Toast';
import Icon from '../components/Icon';
import type { Student, Term } from '../lib/types';

const STATUS_LABEL: Record<string, string> = {
  active: 'جارية',
  repeating: 'إعادة',
  completed: 'خلصت',
  withdrawn: 'منسحب',
};

const STATUS_CLASS: Record<string, string> = {
  active: 'badge-success',
  repeating: 'badge-warning',
  completed: 'badge-info',
  withdrawn: 'badge-danger',
};

/**
 * المحاولات: كل دارس ومحاولاته — كتاب وترم ورقم محاولة وحالة.
 * «محاولة جديدة» بتفتح محاولة لإعادة الدارس أو لعودته بعد انقطاع،
 * والقديمة بتفضل زي ما هي.
 */
export default function Attempts() {
  const { profile } = useAuth();
  const toast = useToast();

  const [students, setStudents] = useState<Student[]>([]);
  const [terms, setTerms] = useState<Term[]>([]);
  const [books, setBooks] = useState<BookOption[]>([]);
  const [attempts, setAttempts] = useState<Attempt[]>([]);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [search, setSearch] = useState('');

  // نموذج المحاولة الجديدة
  const [open, setOpen] = useState(false);
  const [studentId, setStudentId] = useState('');
  const [termId, setTermId] = useState('');
  const [bookId, setBookId] = useState('');
  const [status, setStatus] = useState<'repeating' | 'active'>('repeating');

  const canWrite = profile ? ['amin', 'priest', 'developer'].includes(profile.role) : false;

  const load = async () => {
    setLoading(true);
    setError(null);
    try {
      const [st, tm, bk, at] = await Promise.all([
        listStudents(),
        listTerms(),
        listBooks(),
        listAllAttempts(),
      ]);
      setStudents(st);
      setTerms(tm);
      setBooks(bk);
      setAttempts(at);
      setStudentId((prev) => prev || st[0]?.id || '');
      setTermId((prev) => prev || tm[0]?.id || '');
      setBookId((prev) => prev || bk[0]?.id || '');
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    load().catch(() => undefined);
  }, []);

  const rows = useMemo(() => {
    const q = search.trim();
    const list = q
      ? attempts.filter((a) => a.studentName.includes(q) || a.studentId.includes(q))
      : attempts;
    return list;
  }, [attempts, search]);

  const nextSequence = (id: string) => {
    const own = attempts.filter((a) => a.studentId === id);
    return own.length ? Math.max(...own.map((a) => a.sequence)) + 1 : 1;
  };

  const create = async () => {
    if (!profile) return;
    const student = students.find((s) => s.id === studentId);
    const book = books.find((b) => b.id === bookId);
    if (!student || !book || !termId) {
      setError('اختار الدارس والترم والكتاب.');
      return;
    }
    setBusy(true);
    setError(null);
    try {
      await startAttempt(
        { student, termId, bookId: book.id, bookTitle: book.title, status },
        { uid: profile.uid },
      );
      toast.push(`اتفتحت محاولة جديدة (${nextSequence(student.id)}).`);
      setOpen(false);
      await load();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const termName = (id: string) => terms.find((t) => t.id === id)?.name ?? id;

  return (
    <>
      <div className="page-head">
        <div>
          <h1>المحاولات</h1>
          <p className="sub">
            كل دارس ومحاولاته: كتاب وترم ورقم محاولة. الإعادة أو العودة بتفتح محاولة جديدة،
            والقديمة بتفضل بسجلها.
          </p>
        </div>
        <div className="acts">
          {canWrite && (
            <button className="btn btn-primary" onClick={() => setOpen((v) => !v)}>
              <Icon name="plus" size={16} /> محاولة جديدة
            </button>
          )}
        </div>
      </div>

      {error && <div className="danger-msg">{error}</div>}

      {open && canWrite && (
        <div className="card">
          <div className="card-title">
            <Icon name="plus" />
            محاولة جديدة
          </div>
          <div className="gold-line" />
          <div className="form-grid">
            <div className="form-group">
              <label>الدارس</label>
              <select className="filter-select" value={studentId} onChange={(e) => setStudentId(e.target.value)}>
                {students.map((s) => (
                  <option key={s.id} value={s.id}>{s.name}</option>
                ))}
              </select>
              <div className="footnote">هتكون المحاولة رقم {nextSequence(studentId)}.</div>
            </div>
            <div className="form-group">
              <label>الترم</label>
              <select className="filter-select" value={termId} onChange={(e) => setTermId(e.target.value)}>
                {terms.map((t) => (
                  <option key={t.id} value={t.id}>{t.name}</option>
                ))}
              </select>
            </div>
            <div className="form-group">
              <label>الكتاب</label>
              <select className="filter-select" value={bookId} onChange={(e) => setBookId(e.target.value)}>
                {books.map((b) => (
                  <option key={b.id} value={b.id}>{b.title}</option>
                ))}
              </select>
            </div>
            <div className="form-group">
              <label>نوع المحاولة</label>
              <select
                className="filter-select"
                value={status}
                onChange={(e) => setStatus(e.target.value as 'repeating' | 'active')}
              >
                <option value="repeating">إعادة</option>
                <option value="active">عودة بعد انقطاع</option>
              </select>
            </div>
          </div>
          <div className="btn-row" style={{ marginTop: 12 }}>
            <button className="btn btn-primary" onClick={create} disabled={busy}>
              {busy ? 'جاري الفتح…' : 'افتح المحاولة'}
            </button>
            <button className="btn btn-outline" onClick={() => setOpen(false)} disabled={busy}>
              إلغاء
            </button>
          </div>
        </div>
      )}

      <div className="toolbar">
        <div className="toolbar-filters">
          <input
            className="filter-select"
            type="text"
            placeholder="ابحث باسم الدارس…"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
        </div>
        <span className="spacer" />
        <p className="footnote">{rows.length} محاولة</p>
      </div>

      {loading && (
        <div className="loading-state-box">
          <div className="state-box-icon"><Icon name="clock" size={28} /></div>
          <p>جاري التحميل…</p>
        </div>
      )}

      {!loading && rows.length === 0 && (
        <div className="empty-state-box">
          <div className="state-box-icon"><Icon name="users" size={30} /></div>
          <h4>مفيش محاولات</h4>
          <p>افتح محاولة للدارس، أو رحّل الدارسين من تهيئة النظام لعمل محاولة أولى للكل.</p>
        </div>
      )}

      {!loading && rows.length > 0 && (
        <div className="card">
          <div className="table-wrap">
            <table className="cw-table">
              <colgroup>
                <col style={{ width: '30%' }} />
                <col style={{ width: '10%' }} />
                <col style={{ width: '18%' }} />
                <col style={{ width: '22%' }} />
                <col style={{ width: '20%' }} />
              </colgroup>
              <thead>
                <tr>
                  <th>الدارس</th>
                  <th>المحاولة</th>
                  <th>الكتاب</th>
                  <th>الترم</th>
                  <th>الحالة</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((a) => (
                  <tr key={a.id}>
                    <td data-label="الدارس">{a.studentName}</td>
                    <td data-label="المحاولة">{a.sequence}</td>
                    <td data-label="الكتاب">{a.bookTitle ?? a.bookId}</td>
                    <td data-label="الترم">{termName(a.termId)}</td>
                    <td data-label="الحالة">
                      <span className={`badge ${STATUS_CLASS[a.status] ?? 'badge-info'}`}>
                        {STATUS_LABEL[a.status] ?? a.status}
                      </span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </>
  );
}
