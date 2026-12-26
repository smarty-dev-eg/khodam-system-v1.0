import { useEffect, useState } from 'react';
import Icon from '../components/Icon';
import { useAuth } from '../lib/auth';
import { getStudent, listBatches, listTerms } from '../lib/data';
import { listBooks, type BookOption } from '../lib/examSchedule';
import { listAttemptsForStudent, type Attempt } from '../lib/attempts';
import type { Batch, Student, Term } from '../lib/types';

/**
 * المسار الدراسي (§18.2): الدارس بيشوف كتابه وترمه ومحاولاته كلها —
 * أول مرة وإعادة وهكذا — من سجلات المحاولات نفسها، للقراءة بس.
 */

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

const STUDENT_STATE_LABEL: Record<string, string> = {
  active: 'منتظم',
  listener: 'مستمع',
  graduated: 'خريج',
  withdrawn: 'منسحب',
  interrupted: 'منقطع',
  postponed: 'مؤجل',
};

export default function StudentPath() {
  const { profile } = useAuth();

  const [student, setStudent] = useState<Student | null>(null);
  const [attempts, setAttempts] = useState<Attempt[]>([]);
  const [books, setBooks] = useState<BookOption[]>([]);
  const [terms, setTerms] = useState<Term[]>([]);
  const [batches, setBatches] = useState<Batch[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const linkedId = profile?.linkedId;
    if (!linkedId) {
      setLoading(false);
      return;
    }
    let alive = true;
    (async () => {
      try {
        const [s, a, b, t, bt] = await Promise.all([
          getStudent(linkedId),
          listAttemptsForStudent(linkedId),
          listBooks(),
          listTerms(),
          listBatches(),
        ]);
        if (!alive) return;
        setStudent(s);
        setAttempts(a);
        setBooks(b);
        setTerms(t);
        setBatches(bt);
      } catch (e) {
        if (alive) setError((e as Error).message);
      } finally {
        if (alive) setLoading(false);
      }
    })();
    return () => {
      alive = false;
    };
  }, [profile?.linkedId]);

  if (loading) {
    return (
      <div className="loading-state-box">
        <div className="state-box-icon"><Icon name="clock" size={30} /></div>
        <p>جاري التحميل…</p>
      </div>
    );
  }

  if (!student) {
    return (
      <div className="empty-state-box">
        <div className="state-box-icon"><Icon name="chart" size={30} /></div>
        <p>{error || 'مفيش ملف دارس مربوط بالحساب ده.'}</p>
      </div>
    );
  }

  const batchName = batches.find((b) => b.id === student.batchId)?.name ?? '—';
  const bookName = (id?: string) => books.find((b) => b.id === id)?.title ?? '—';
  const termName = (id?: string) => terms.find((t) => t.id === id)?.name ?? '—';
  const last = attempts[attempts.length - 1];

  return (
    <>
      <div className="page-head">
        <div>
          <h1>المسار الدراسي</h1>
          <p className="sub">كتابك وترمك ومحاولاتك — من أول محاولة لآخرها.</p>
        </div>
      </div>

      {error && <div className="danger-msg">{error}</div>}

      <div className="card">
        <div className="card-title"><Icon name="layers" size={18} /> المسار الحالي</div>
        <div className="gold-line" />
        <div className="lines">
          <div className="line"><span>الدفعة</span><b>{batchName}</b></div>
          <div className="line"><span>المجموعة</span><b>{student.group || '—'}</b></div>
          <div className="line"><span>الكتاب</span><b>{student.khodamBook || (last ? bookName(last.bookId) : '—')}</b></div>
          <div className="line"><span>حالتك</span><b>{STUDENT_STATE_LABEL[student.status] ?? student.status}</b></div>
          <div className="line"><span>الكود</span><b className="cw-code">{student.code}</b></div>
        </div>
      </div>

      <div className="card" style={{ marginTop: 16 }}>
        <div className="card-title"><Icon name="clipboard" size={18} /> المحاولات</div>
        <div className="gold-line" />
        <p className="card-note">
          كل محاولة بكتابها وترمها. لو أعدت السنة أو رجعت بعد انقطاع، المحاولة القديمة بتفضل زي ما هي.
        </p>
        <div className="table-wrap">
          <table>
            <thead>
              <tr><th>المحاولة</th><th>الكتاب</th><th>الترم</th><th>الحالة</th></tr>
            </thead>
            <tbody>
              {attempts.map((a) => (
                <tr key={a.id}>
                  <td data-label="المحاولة">{a.sequence}</td>
                  <td data-label="الكتاب">{a.bookTitle || bookName(a.bookId)}</td>
                  <td data-label="الترم">{termName(a.termId)}</td>
                  <td data-label="الحالة">
                    <span className={`badge ${STATUS_CLASS[a.status] ?? 'badge-info'}`}>
                      {STATUS_LABEL[a.status] ?? a.status}
                    </span>
                  </td>
                </tr>
              ))}
              {!attempts.length && (
                <tr><td colSpan={4}>مفيش محاولات مسجلة لسه.</td></tr>
              )}
            </tbody>
          </table>
        </div>
      </div>
    </>
  );
}
