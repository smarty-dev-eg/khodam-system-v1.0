import { useEffect, useState } from 'react';
import Icon from './Icon';
import { useAuth } from '../lib/auth';
import { useToast } from './Toast';
import { listBatches, listTerms } from '../lib/data';
import { listBooks } from '../lib/examSchedule';
import {
  LEAVE_DECISION_CLASS,
  LEAVE_DECISION_LABEL,
  LEAVE_KIND_LABEL,
  LEAVE_KINDS,
  decideLeave,
  listLeaves,
  requestLeave,
  type LeaveKind,
  type StudentLeave,
} from '../lib/studentLeaves';
import type { Batch, Student, Term } from '../lib/types';

/**
 * سجل التأجيل والانقطاع والعودة (§4.5).
 * الطلب بيتسجل بسببه وتواريخه، والقرار بيتاخد هنا. الموافقة هي اللي بتنقل
 * الحالة الإدارية للدارس، ومفيش أي سجل قديم بيتحذف أو بيتكتب فوقه.
 */

export default function StudentLeavesCard({ student }: { student: Student }) {
  const { profile } = useAuth();
  const toast = useToast();
  const [leaves, setLeaves] = useState<StudentLeave[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const [kind, setKind] = useState<LeaveKind>('postpone');
  const [reason, setReason] = useState('');
  const [startDate, setStartDate] = useState('');
  const [endDate, setEndDate] = useState('');
  const [returnBatchId, setReturnBatchId] = useState('');
  const [returnGroup, setReturnGroup] = useState('');
  const [returnBookId, setReturnBookId] = useState('');
  const [returnTermId, setReturnTermId] = useState('');
  const [notes, setNotes] = useState<Record<string, string>>({});

  const [batches, setBatches] = useState<Batch[]>([]);
  const [books, setBooks] = useState<{ id: string; title: string }[]>([]);
  const [terms, setTerms] = useState<Term[]>([]);

  const load = () =>
    listLeaves(student.id)
      .then(setLeaves)
      .catch((e: Error) => setError(e.message))
      .finally(() => setLoading(false));

  useEffect(() => {
    load();
    Promise.all([listBatches(), listBooks(), listTerms()])
      .then(([b, bk, t]) => {
        setBatches(b);
        setBooks(bk.map((x) => ({ id: x.id, title: x.title })));
        setTerms(t);
      })
      .catch(() => undefined);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [student.id]);

  const submit = async () => {
    setError(null);
    if (!profile) return;
    if (reason.trim().length < 4) {
      setError('اكتب سبب الطلب — السجل لازم يوضح ليه الدارس طلب ده.');
      return;
    }
    if (kind !== 'return' && !startDate) {
      setError(kind === 'postpone' ? 'حدد تاريخ بداية التأجيل.' : 'حدد تاريخ الانقطاع.');
      return;
    }
    if (kind === 'return' && !returnBatchId) {
      setError('اختار الدفعة اللي الدارس هيرجع لها.');
      return;
    }
    setBusy(true);
    try {
      await requestLeave(
        {
          student,
          kind,
          reason,
          startDate,
          endDate,
          returnBatchId: kind === 'return' ? returnBatchId : '',
          returnGroup: kind === 'return' ? returnGroup : '',
          returnBookId: kind === 'return' ? returnBookId : '',
          returnBookTitle: kind === 'return' ? books.find((b) => b.id === returnBookId)?.title : '',
          returnTermId: kind === 'return' ? returnTermId : '',
        },
        { uid: profile.uid, name: profile.name || profile.email },
      );
      setReason('');
      setStartDate('');
      setEndDate('');
      toast.push('اتسجل الطلب — مستني قرار.');
      await load();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const decide = async (leave: StudentLeave, decision: 'approved' | 'rejected') => {
    if (!profile) return;
    const note = notes[leave.id] ?? '';
    if (decision === 'rejected' && note.trim().length < 4) {
      setError('اكتب سبب رفض الطلب.');
      return;
    }
    setError(null);
    setBusy(true);
    try {
      await decideLeave(leave, decision, note, { uid: profile.uid, name: profile.name || profile.email });
      toast.push(decision === 'approved' ? 'اتعمد الطلب.' : 'اترفض الطلب.');
      await load();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="card">
      <div className="card-title"><Icon name="calendar" size={18} /> التأجيل والانقطاع والعودة</div>
      <div className="gold-line" />

      {error && <div className="danger-msg">{error}</div>}
      {loading && <p className="footnote">جاري التحميل…</p>}
      {!loading && leaves.length === 0 && (
        <p className="footnote">مفيش طلبات تأجيل أو انقطاع أو عودة متسجلة للدارس.</p>
      )}

      {leaves.map((l) => (
        <div key={l.id} className="form-section">
          <div className="section-header">
            {LEAVE_KIND_LABEL[l.kind]} · <span className={`badge ${LEAVE_DECISION_CLASS[l.decision]}`}>{LEAVE_DECISION_LABEL[l.decision]}</span>
          </div>
          <div className="footnote">السبب: {l.reason}</div>
          <div className="footnote">
            {l.startDate ? `من ${l.startDate}` : ''}
            {l.endDate ? ` إلى ${l.endDate}` : ''}
            {l.kind === 'return' && l.returnGroup ? ` · الرجوع لمجموعة ${l.returnGroup}` : ''}
          </div>
          {l.decidedByName && (
            <div className="footnote">
              القرار: {LEAVE_DECISION_LABEL[l.decision]} — {l.decidedByName}
              {l.decisionNote ? ` · ${l.decisionNote}` : ''}
            </div>
          )}
          {l.decision === 'pending' && (
            <div className="form-grid" style={{ marginTop: 8 }}>
              <div className="form-group">
                <label htmlFor={`note-${l.id}`}>ملاحظة القرار</label>
                <input
                  id={`note-${l.id}`}
                  value={notes[l.id] ?? ''}
                  onChange={(e) => setNotes((prev) => ({ ...prev, [l.id]: e.target.value }))}
                />
              </div>
              <div className="form-group" style={{ alignSelf: 'end' }}>
                <div className="btn-row">
                  <button className="btn btn-primary btn-sm" disabled={busy} onClick={() => decide(l, 'approved')}>
                    موافقة
                  </button>
                  <button className="btn btn-outline btn-sm" disabled={busy} onClick={() => decide(l, 'rejected')}>
                    رفض
                  </button>
                </div>
              </div>
            </div>
          )}
        </div>
      ))}

      <div className="form-section">
        <div className="section-header">طلب جديد</div>
        <div className="form-grid">
          <div className="form-group">
            <label htmlFor="leaveKind">النوع</label>
            <select id="leaveKind" value={kind} onChange={(e) => setKind(e.target.value as LeaveKind)}>
              {LEAVE_KINDS.map((k) => (
                <option key={k} value={k}>{LEAVE_KIND_LABEL[k]}</option>
              ))}
            </select>
          </div>
          <div className="form-group">
            <label htmlFor="leaveReason">السبب</label>
            <input id="leaveReason" value={reason} onChange={(e) => setReason(e.target.value)} />
          </div>
          {kind !== 'return' && (
            <>
              <div className="form-group">
                <label htmlFor="leaveStart">{kind === 'postpone' ? 'بداية التأجيل' : 'تاريخ الانقطاع'}</label>
                <input id="leaveStart" type="date" value={startDate} onChange={(e) => setStartDate(e.target.value)} />
              </div>
              <div className="form-group">
                <label htmlFor="leaveEnd">نهاية التأجيل (لو محددة)</label>
                <input id="leaveEnd" type="date" value={endDate} onChange={(e) => setEndDate(e.target.value)} />
              </div>
            </>
          )}
          {kind === 'return' && (
            <>
              <div className="form-group">
                <label htmlFor="returnBatch">الدفعة اللي هيرجع لها</label>
                <select id="returnBatch" value={returnBatchId} onChange={(e) => setReturnBatchId(e.target.value)}>
                  <option value="">اختار</option>
                  {batches.map((b) => (
                    <option key={b.id} value={b.id}>{b.name}</option>
                  ))}
                </select>
              </div>
              <div className="form-group">
                <label htmlFor="returnGroup">المجموعة</label>
                <input id="returnGroup" value={returnGroup} onChange={(e) => setReturnGroup(e.target.value)} />
              </div>
              <div className="form-group">
                <label htmlFor="returnBook">الكتاب اللي هيستكمل منه</label>
                <select id="returnBook" value={returnBookId} onChange={(e) => setReturnBookId(e.target.value)}>
                  <option value="">بدون</option>
                  {books.map((b) => (
                    <option key={b.id} value={b.id}>{b.title}</option>
                  ))}
                </select>
              </div>
              <div className="form-group">
                <label htmlFor="returnTerm">الترم</label>
                <select id="returnTerm" value={returnTermId} onChange={(e) => setReturnTermId(e.target.value)}>
                  <option value="">بدون</option>
                  {terms.map((t) => (
                    <option key={t.id} value={t.id}>{t.name}</option>
                  ))}
                </select>
              </div>
            </>
          )}
        </div>
        <button className="btn btn-outline btn-sm" disabled={busy} onClick={submit}>
          سجّل الطلب
        </button>
      </div>
    </div>
  );
}
