import { useEffect, useMemo, useState } from 'react';
import { useAuth } from '../lib/auth';
import { useSettings } from '../lib/settings';
import { serviceInfo } from '../lib/service';
import { listBatches, listStudents } from '../lib/data';
import { listBooks } from '../lib/examSchedule';
import { listTerms } from '../lib/data';
import {
  LEAVE_DECISION_CLASS,
  LEAVE_DECISION_LABEL,
  LEAVE_KIND_LABEL,
  LEAVE_KINDS,
  decideLeave,
  listAllLeaves,
  requestLeave,
  type LeaveKind,
  type StudentLeave,
} from '../lib/studentLeaves';
import { useToast } from '../components/Toast';
import Icon from '../components/Icon';
import type { Batch, Student, Term } from '../lib/types';

/**
 * التأجيل والانقطاع والعودة (§4.5).
 * كل طلب بيتسجل بسببه وتواريخه وقراره، ومفيش حذف لأي سجل قديم:
 * الموافقة هي اللي بتغيّر الحالة الإدارية للدارس، والرفض ما بيغيّرش حاجة.
 */

const STATUS_LABEL: Record<string, string> = {
  active: 'منتظم',
  listener: 'مستمع',
  postponed: 'مؤجل',
  interrupted: 'منقطع',
  withdrawn: 'منسحب',
  graduated: 'خريج',
};

export default function Leaves() {
  const { profile } = useAuth();
  const { settings } = useSettings();
  const toast = useToast();
  const churchName = serviceInfo(settings).name;

  const [leaves, setLeaves] = useState<StudentLeave[]>([]);
  const [students, setStudents] = useState<Student[]>([]);
  const [batches, setBatches] = useState<Batch[]>([]);
  const [books, setBooks] = useState<{ id: string; title: string }[]>([]);
  const [terms, setTerms] = useState<Term[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [showForm, setShowForm] = useState(false);
  const [busy, setBusy] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [studentId, setStudentId] = useState('');
  const [kind, setKind] = useState<LeaveKind>('postpone');
  const [reason, setReason] = useState('');
  const [startDate, setStartDate] = useState('');
  const [endDate, setEndDate] = useState('');
  const [returnBatchId, setReturnBatchId] = useState('');
  const [returnGroup, setReturnGroup] = useState('');
  const [returnBookTitle, setReturnBookTitle] = useState('');
  const [returnTermId, setReturnTermId] = useState('');
  // ملاحظة القرار بتتكتب جوّه صف الطلب نفسه، مش في خانة واحدة للكل
  const [decidingId, setDecidingId] = useState('');
  const [decisionNote, setDecisionNote] = useState('');

  const [q, setQ] = useState('');
  const [decisionFilter, setDecisionFilter] = useState<'all' | 'pending' | 'approved' | 'rejected'>('all');

  const load = () => {
    setLoading(true);
    setError(null);
    Promise.all([
      listAllLeaves().catch(() => []),
      listStudents().catch(() => []),
      listBatches().catch(() => []),
      listBooks().catch(() => []),
      listTerms().catch(() => []),
    ])
      .then(([lv, st, bt, bk, tr]) => {
        setLeaves(
          (lv as StudentLeave[]).sort((a, b) =>
            String(b.startDate ?? '').localeCompare(String(a.startDate ?? '')),
          ),
        );
        setStudents(st as Student[]);
        setBatches(bt as Batch[]);
        setBooks(bk as { id: string; title: string }[]);
        setTerms(tr as Term[]);
      })
      .catch((e: Error) => setError(e.message))
      .finally(() => setLoading(false));
  };

  useEffect(load, []);

  const rows = useMemo(() => {
    const qq = q.trim().toLowerCase();
    return leaves
      .filter((l) => (decisionFilter === 'all' ? true : l.decision === decisionFilter))
      .filter((l) => (qq ? `${l.studentName} ${l.reason}`.toLowerCase().includes(qq) : true));
  }, [leaves, q, decisionFilter]);

  const selected = students.find((s) => s.id === studentId) ?? null;
  const pendingCount = leaves.filter((l) => l.decision === 'pending').length;

  const submit = async () => {
    if (!profile || !selected) {
      setFormError('اختار الدارس الأول.');
      return;
    }
    if (reason.trim().length < 4) {
      setFormError('اكتب سبب الطلب (٤ حروف على الأقل) — مطلوب في القاعدة والسجل.');
      return;
    }
    if (kind !== 'return' && !startDate) {
      setFormError('اكتب تاريخ بداية التأجيل أو الانقطاع.');
      return;
    }
    if (kind === 'return' && !returnBatchId) {
      setFormError('حدد الدفعة اللي الدارس هيرجع لها.');
      return;
    }
    setBusy(true);
    setFormError(null);
    try {
      await requestLeave(
        {
          student: selected,
          kind,
          reason,
          startDate,
          endDate,
          returnBatchId: kind === 'return' ? returnBatchId : '',
          returnGroup,
          returnBookTitle,
          returnTermId,
        },
        { uid: profile.uid, name: profile.name || profile.email },
      );
      toast.push('اتسجل الطلب — مستني قرار.');
      setReason('');
      setStartDate('');
      setEndDate('');
      setShowForm(false);
      load();
    } catch (e) {
      setFormError((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const decide = async (leave: StudentLeave, decision: 'approved' | 'rejected') => {
    if (!profile) return;
    if (decidingId !== leave.id) {
      // أول ضغطة بتفتح خانة الملاحظة جوه الصف
      setDecidingId(leave.id);
      setDecisionNote('');
      return;
    }
    if (decision === 'rejected' && decisionNote.trim().length < 3) {
      toast.push('اكتب سبب الرفض الأول — مطلوب في السجل.');
      return;
    }
    setBusy(true);
    try {
      await decideLeave(leave, decision, decisionNote, {
        uid: profile.uid,
        name: profile.name || profile.email,
      });
      toast.push(decision === 'approved' ? 'اتوافق على الطلب واتحدثت حالة الدارس.' : 'الطلب اترفض.');
      setDecisionNote('');
      setDecidingId('');
      load();
    } catch (e) {
      toast.push((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <>
      <div className="page-head">
        <div>
          <h1>التأجيل والانقطاع والعودة</h1>
          <p className="sub">
            كل قرار بيتسجل بسببه وتاريخه وصاحبه، وتاريخ الدارس ما بيتمسحش — الحالة بس هي اللي بتتغير.
          </p>
        </div>
        <div className="acts print-actions">
          <button className="btn btn-primary" onClick={() => setShowForm((v) => !v)}>
            <Icon name="plus" size={16} /> طلب جديد
          </button>
          <button className="btn btn-outline" onClick={() => window.print()}>
            <Icon name="folder" size={16} /> طباعة
          </button>
        </div>
      </div>

      {error && <div className="danger-msg">{error}</div>}

      {showForm && (
        <div className="card print-actions">
          <div className="card-title">
            <Icon name="calendar" /> طلب تأجيل أو انقطاع أو عودة
          </div>
          <div className="gold-line" />
          <div className="form-grid">
            <div className="form-group">
              <label>الدارس</label>
              <select value={studentId} onChange={(e) => setStudentId(e.target.value)}>
                <option value="">اختار الدارس</option>
                {students.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.name} — {s.code} ({STATUS_LABEL[s.status] ?? s.status})
                  </option>
                ))}
              </select>
            </div>
            <div className="form-group">
              <label>نوع الطلب</label>
              <select value={kind} onChange={(e) => setKind(e.target.value as LeaveKind)}>
                {LEAVE_KINDS.map((k) => (
                  <option key={k} value={k}>{LEAVE_KIND_LABEL[k]}</option>
                ))}
              </select>
            </div>
            <div className="form-group">
              <label>{kind === 'return' ? 'تاريخ العودة' : 'من تاريخ'}</label>
              <input type="date" value={startDate} onChange={(e) => setStartDate(e.target.value)} />
            </div>
            <div className="form-group">
              <label>إلى تاريخ (اختياري)</label>
              <input type="date" value={endDate} onChange={(e) => setEndDate(e.target.value)} />
            </div>
          </div>

          {kind === 'return' && (
            <div className="form-grid">
              <div className="form-group">
                <label>الدفعة اللي هيرجع لها</label>
                <select value={returnBatchId} onChange={(e) => setReturnBatchId(e.target.value)}>
                  <option value="">اختار الدفعة</option>
                  {batches.map((b) => (
                    <option key={b.id} value={b.id}>{b.name}</option>
                  ))}
                </select>
              </div>
              <div className="form-group">
                <label>المجموعة</label>
                <input type="text" value={returnGroup} onChange={(e) => setReturnGroup(e.target.value)} />
              </div>
              <div className="form-group">
                <label>الكتاب</label>
                <select value={returnBookTitle} onChange={(e) => setReturnBookTitle(e.target.value)}>
                  <option value="">اختار الكتاب</option>
                  {books.map((b) => (
                    <option key={b.id} value={b.title}>{b.title}</option>
                  ))}
                </select>
              </div>
              <div className="form-group">
                <label>الترم</label>
                <select value={returnTermId} onChange={(e) => setReturnTermId(e.target.value)}>
                  <option value="">اختار الترم</option>
                  {terms.map((t) => (
                    <option key={t.id} value={t.id}>{t.name}</option>
                  ))}
                </select>
              </div>
            </div>
          )}

          <div className="form-group">
            <label>سبب الطلب</label>
            <textarea rows={3} value={reason} onChange={(e) => setReason(e.target.value)} />
          </div>

          {formError && <div className="danger-msg">{formError}</div>}

          <div className="btn-row">
            <button className="btn btn-primary" onClick={submit} disabled={busy}>
              {busy ? 'جاري التسجيل…' : 'تسجيل الطلب'}
            </button>
            <button className="btn btn-outline" onClick={() => setShowForm(false)} disabled={busy}>
              إلغاء
            </button>
          </div>
        </div>
      )}

      <div className="toolbar print-actions">
        <div className="toolbar-filters">
          <input
            className="filter-select"
            type="search"
            placeholder="بحث بالاسم أو السبب"
            value={q}
            onChange={(e) => setQ(e.target.value)}
            aria-label="بحث"
          />
          <select
            className="filter-select"
            value={decisionFilter}
            onChange={(e) => setDecisionFilter(e.target.value as typeof decisionFilter)}
            aria-label="القرار"
          >
            <option value="all">كل الطلبات</option>
            <option value="pending">مستني قرار</option>
            <option value="approved">تمت الموافقة</option>
            <option value="rejected">مرفوض</option>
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
            <div className="print-title">سجل التأجيل والانقطاع والعودة</div>
          </div>
          <div className="card-title">
            <Icon name="calendar" /> الطلبات — {rows.length} · مستني قرار {pendingCount}
          </div>
          <div className="gold-line" />
          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>الدارس</th><th>النوع</th><th>السبب</th><th>من</th><th>إلى</th>
                  <th>القرار</th><th>صاحب القرار</th><th className="print-actions">إجراء</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((l) => (
                  <tr key={l.id}>
                    <td data-label="الدارس">{l.studentName}</td>
                    <td data-label="النوع">{LEAVE_KIND_LABEL[l.kind]}</td>
                    <td data-label="السبب">{l.reason}</td>
                    <td data-label="من">{l.startDate || '—'}</td>
                    <td data-label="إلى">{l.endDate || '—'}</td>
                    <td data-label="القرار">
                      <span className={`badge ${LEAVE_DECISION_CLASS[l.decision]}`}>
                        {LEAVE_DECISION_LABEL[l.decision]}
                      </span>
                      {l.decisionNote ? <div className="footnote">{l.decisionNote}</div> : null}
                    </td>
                    <td data-label="صاحب القرار">{l.decidedByName ?? '—'}</td>
                    <td data-label="إجراء" className="print-actions">
                      {l.decision === 'pending' ? (
                        <div>
                          {decidingId === l.id && (
                            <input
                              type="text"
                              placeholder="ملاحظة القرار (مطلوبة عند الرفض)"
                              value={decisionNote}
                              onChange={(e) => setDecisionNote(e.target.value)}
                              aria-label={`ملاحظة قرار ${l.studentName}`}
                              style={{ marginBottom: 6, minWidth: 190, width: '100%' }}
                            />
                          )}
                          <div className="btn-row">
                            <button className="btn btn-primary" disabled={busy} onClick={() => decide(l, 'approved')}>
                              {decidingId === l.id ? 'تأكيد الموافقة' : 'موافقة'}
                            </button>
                            <button className="btn btn-outline" disabled={busy} onClick={() => decide(l, 'rejected')}>
                              {decidingId === l.id ? 'تأكيد الرفض' : 'رفض'}
                            </button>
                            {decidingId === l.id && (
                              <button
                                className="btn btn-outline"
                                disabled={busy}
                                onClick={() => {
                                  setDecidingId('');
                                  setDecisionNote('');
                                }}
                              >
                                إلغاء
                              </button>
                            )}
                          </div>
                        </div>
                      ) : (
                        '—'
                      )}
                    </td>
                  </tr>
                ))}
                {!rows.length && <tr><td colSpan={8}>مفيش طلبات مسجلة.</td></tr>}
              </tbody>
            </table>
          </div>
          <div className="print-sign">
            <span>التاريخ: {new Date().toLocaleDateString('ar-EG')}</span>
            <span>أعدّه: {profile?.name || profile?.email || '—'}</span>
          </div>
        </div>
      )}
    </>
  );
}
