import { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { useAuth } from '../lib/auth';
import { useSettings } from '../lib/settings';
import { listBatches, listStudents, listTerms } from '../lib/data';
import { listExamResultsForTerm, resolveExamSettings } from '../lib/exams';
import {
  decideMarkRequest,
  listMyRequests,
  listPendingRequests,
  submitMarkRequest,
  type MarkRequest,
} from '../lib/markRequests';
import { useToast } from '../components/Toast';
import Icon from '../components/Icon';
import type { Batch, Student, Term } from '../lib/types';

const statusLabel: Record<string, string> = {
  pending: 'منتظر الاعتماد',
  approved: 'اتعمد',
  rejected: 'مرفوض',
};

const statusClass: Record<string, string> = {
  pending: 'badge-warning',
  approved: 'badge-success',
  rejected: 'badge-danger',
};

export default function MarkRequests() {
  const { profile } = useAuth();
  const { settings } = useSettings();
  const toast = useToast();

  const [terms, setTerms] = useState<Term[]>([]);
  const [termId, setTermId] = useState('');
  const [batches, setBatches] = useState<Batch[]>([]);
  const [batchId, setBatchId] = useState('');
  const [students, setStudents] = useState<Student[]>([]);
  const [marks, setMarks] = useState<{ studentId: string; subjectKey: string; mark: number }[]>([]);
  const [rows, setRows] = useState<MarkRequest[]>([]);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // نموذج الطلب
  const [studentId, setStudentId] = useState('');
  const [subjectKey, setSubjectKey] = useState('');
  const [newMark, setNewMark] = useState('');
  const [reason, setReason] = useState('');
  const [notes, setNotes] = useState<Record<string, string>>({});
  /** تأكيد الأب الكاهن إنه شاف الدرجة الحالية لما تكون اتغيرت من وقت الطلب */
  const [reviewed, setReviewed] = useState<Record<string, boolean>>({});
  /** الدرجات الحالية لكل طلب، بالترم بتاعه */
  const [currentByRequest, setCurrentByRequest] = useState<Record<string, number | null>>({});

  const exam = resolveExamSettings(settings);
  const isPriest = profile?.role === 'priest' || profile?.role === 'developer';
  const canRequest = profile
    ? ['servant', 'amin', 'assistant'].includes(profile.role)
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

  useEffect(() => {
    if (settings && exam.subjects.length && !subjectKey) setSubjectKey(exam.subjects[0].key);
  }, [settings, exam.subjects, subjectKey]);

  useEffect(() => {
    listStudents()
      .then((all) => {
        const pool = batchId ? all.filter((s) => s.batchId === batchId) : all;
        setStudents(pool);
        setStudentId((prev) => prev || pool[0]?.id || '');
      })
      .catch(() => undefined);
  }, [batchId]);

  useEffect(() => {
    if (!termId) return;
    setLoading(true);
    listExamResultsForTerm(termId)
      .then((all) => setMarks(all.map((r) => ({ studentId: r.studentId, subjectKey: r.subjectKey, mark: r.mark }))))
      .catch(() => undefined)
      .finally(() => setLoading(false));
  }, [termId]);

  const loadRequests = async () => {
    if (!profile) return;
    try {
      const list = isPriest ? await listPendingRequests() : await listMyRequests(profile.uid);
      setRows(list);
      if (isPriest) await loadCurrentMarks(list);
    } catch (e) {
      setError((e as Error).message);
    }
  };

  /** مقارنة الدرجة المحفوظة في الطلب بالدرجة اللي على السجل دلوقتي. */
  const loadCurrentMarks = async (list: MarkRequest[]) => {
    const terms = [...new Set(list.map((r) => r.termId))];
    const map: Record<string, number | null> = {};
    for (const t of terms) {
      const results = await listExamResultsForTerm(t);
      for (const r of list.filter((x) => x.termId === t)) {
        const found = results.find((x) => x.studentId === r.studentId && x.subjectKey === r.subjectKey);
        map[r.id] = found ? found.mark : null;
      }
    }
    setCurrentByRequest(map);
  };

  useEffect(() => {
    loadRequests().catch(() => undefined);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [profile?.uid, isPriest]);

  const currentMark = useMemo(() => {
    const row = marks.find((m) => m.studentId === studentId && m.subjectKey === subjectKey);
    return row ? row.mark : null;
  }, [marks, studentId, subjectKey]);

  const subject = exam.subjects.find((s) => s.key === subjectKey) ?? null;

  const submit = async () => {
    if (!profile || !subject) return;
    const value = Number(newMark);
    if (newMark === '' || Number.isNaN(value) || value < 0 || value > subject.maxScore) {
      setError(`الدرجة الجديدة لازم تكون بين ٠ و${subject.maxScore}.`);
      return;
    }
    if (!reason.trim()) {
      setError('اكتب سبب مختصر للتعديل.');
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const student = students.find((s) => s.id === studentId);
      await submitMarkRequest(
        {
          studentId,
          studentName: student?.name ?? '',
          termId,
          subject,
          oldMark: currentMark,
          newMark: value,
          reason,
        },
        { uid: profile.uid, name: profile.name },
      );
      setNewMark('');
      setReason('');
      toast.push('الطلب اتبعت للأب الكاهن.');
      await loadRequests();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const decide = async (req: MarkRequest, decision: 'approved' | 'rejected') => {
    if (!profile) return;
    setBusy(true);
    setError(null);
    try {
      const subj = exam.subjects.find((s) => s.key === req.subjectKey) ?? null;
      await decideMarkRequest(
        req,
        decision,
        notes[req.id] ?? '',
        { uid: profile.uid, name: profile.name },
        subj,
        currentByRequest[req.id] ?? null,
      );
      toast.push(decision === 'approved' ? 'اتعمد الطلب واتكتبت الدرجة.' : 'اترفض الطلب والدرجة زي ما هي.');
      setNotes((p) => ({ ...p, [req.id]: '' }));
      await loadRequests();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <>
      <div className="page-head">
        <div>
          <h1>طلبات تعديل الدرجات</h1>
          <p className="sub">
            {isPriest
              ? 'طلبات الخدام والأمناء على درجات الامتحانات — الاعتماد بيكتب الدرجة، والرفض بيسيبها زي ما هي.'
              : 'أي تعديل على درجة امتحان بيتبعت طلب للأب الكاهن، والدرجة ما بتتغيرش غير لما يعتمد.'}
          </p>
        </div>
        <div className="acts">
          <Link className="btn btn-outline" to="/app/exams">
            <Icon name="clipboard" size={16} /> درجات الامتحانات
          </Link>
        </div>
      </div>

      {error && <div className="danger-msg">{error}</div>}

      {canRequest && (
        <div className="card">
          <div className="card-title">
            <Icon name="pencil" />
            طلب تعديل جديد
          </div>
          <div className="gold-line" />
          <div className="form-grid">
            <div className="form-group">
              <label>الدفعة</label>
              <select className="filter-select" value={batchId} onChange={(e) => setBatchId(e.target.value)}>
                {batches.map((b) => (
                  <option key={b.id} value={b.id}>{b.name}</option>
                ))}
              </select>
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
              <label>الدارس</label>
              <select className="filter-select" value={studentId} onChange={(e) => setStudentId(e.target.value)}>
                {students.map((s) => (
                  <option key={s.id} value={s.id}>{s.name}</option>
                ))}
              </select>
            </div>
            <div className="form-group">
              <label>المادة</label>
              <select className="filter-select" value={subjectKey} onChange={(e) => setSubjectKey(e.target.value)}>
                {exam.subjects.map((s) => (
                  <option key={s.key} value={s.key}>{s.label}</option>
                ))}
              </select>
            </div>
            <div className="form-group">
              <label>الدرجة الحالية</label>
              <input type="text" value={currentMark === null ? 'لسه مفيش درجة' : String(currentMark)} readOnly />
            </div>
            <div className="form-group">
              <label>الدرجة الجديدة (من {subject?.maxScore ?? 100})</label>
              <input
                type="number"
                min={0}
                max={subject?.maxScore ?? 100}
                dir="ltr"
                value={newMark}
                onChange={(e) => setNewMark(e.target.value)}
              />
            </div>
          </div>
          <div className="form-group">
            <label>سبب التعديل</label>
            <input
              type="text"
              value={reason}
              placeholder="مثال: الدرجة اتكتبت غلط في الكشكول"
              onChange={(e) => setReason(e.target.value)}
            />
          </div>
          <button className="btn btn-primary" onClick={submit} disabled={busy || loading}>
            {busy ? 'جاري الإرسال…' : 'إرسال الطلب للأب الكاهن'}
          </button>
        </div>
      )}

      <div className="card">
        <div className="card-title">
          <Icon name="inbox" />
          {isPriest ? 'طلبات منتظرة' : 'طلباتي'}
        </div>
        <div className="gold-line" />
        {rows.length === 0 ? (
          <div className="empty-state-box">
            <div className="state-box-icon"><Icon name="inbox" size={28} /></div>
            <h4>{isPriest ? 'مفيش طلبات منتظرة' : 'لسه مبعتش أي طلب'}</h4>
            <p>{isPriest ? 'كل الطلبات اتعمدت أو اترفضت.' : 'أي تعديل على درجة بيتبعت من هنا.'}</p>
          </div>
        ) : (
          <div className="table-wrap">
            <table className="cw-table req-table">
              <colgroup>
                <col style={{ width: '15%' }} />
                <col style={{ width: '12%' }} />
                <col style={{ width: '8%' }} />
                <col style={{ width: '8%' }} />
                <col style={{ width: '18%' }} />
                <col style={{ width: '21%' }} />
                {isPriest && <col style={{ width: '18%' }} />}
              </colgroup>
              <thead>
                <tr>
                  <th>الدارس</th>
                  <th>المادة</th>
                  <th>الدرجة القديمة</th>
                  <th>الجديدة</th>
                  <th>السبب</th>
                  <th>الحالة</th>
                  {isPriest && <th>القرار</th>}
                </tr>
              </thead>
              <tbody>
                {rows.map((r) => (
                  <tr key={r.id}>
                    <td data-label="الدارس">
                      <div className="staff-name">{r.studentName}</div>
                      <div className="cw-last">طلبها {r.requestedByName}</div>
                    </td>
                    <td data-label="المادة">{r.subjectLabel}</td>
                    <td data-label="الدرجة القديمة">{r.oldMark === null ? '—' : r.oldMark}</td>
                    <td data-label="الجديدة"><b>{r.newMark}</b></td>
                    <td data-label="السبب" className="reason-line">{r.reason}</td>
                    <td data-label="الحالة">
                      <span className={`badge ${statusClass[r.status]}`}>{statusLabel[r.status]}</span>
                      {r.decisionNote && <div className="cw-last">ملاحظة: {r.decisionNote}</div>}
                      {isPriest && r.status === 'pending' && currentByRequest[r.id] !== undefined &&
                        currentByRequest[r.id] !== r.oldMark && (
                          <div className="stale-warn">
                            <span className="badge badge-warning">الدرجة اتغيرت من وقت الطلب</span>
                            <div className="cw-last">
                              على السجل دلوقتي: {currentByRequest[r.id] === null ? 'مفيش درجة' : currentByRequest[r.id]}
                              {' '}· الطلب اتبنى على: {r.oldMark === null ? 'مفيش درجة' : r.oldMark}
                            </div>
                            <label className="stale-check">
                              <input
                                type="checkbox"
                                checked={Boolean(reviewed[r.id])}
                                onChange={(e) => setReviewed((p) => ({ ...p, [r.id]: e.target.checked }))}
                              />
                              راجعت الدرجة الحالية
                            </label>
                          </div>
                        )}
                    </td>
                    {isPriest && (
                      <td data-label="القرار">
                        <input
                          type="text"
                          placeholder="ملاحظة القرار (اختياري)"
                          value={notes[r.id] ?? ''}
                          onChange={(e) => setNotes((p) => ({ ...p, [r.id]: e.target.value }))}
                          style={{ marginBottom: 6 }}
                        />
                        <div className="table-actions row-acts">
                          <button
                            className="btn-icon ok"
                            title={
                              currentByRequest[r.id] !== undefined && currentByRequest[r.id] !== r.oldMark
                                ? 'راجع الدرجة الحالية الأول'
                                : 'اعتماد وتطبيق الدرجة'
                            }
                            aria-label={`اعتماد طلب ${r.studentName}`}
                            disabled={
                              busy ||
                              (currentByRequest[r.id] !== undefined &&
                                currentByRequest[r.id] !== r.oldMark &&
                                !reviewed[r.id])
                            }
                            onClick={() => decide(r, 'approved')}
                          >
                            <Icon name="check" size={18} />
                          </button>
                          <button
                            className="btn-icon danger"
                            title="رفض الطلب"
                            aria-label={`رفض طلب ${r.studentName}`}
                            disabled={busy}
                            onClick={() => decide(r, 'rejected')}
                          >
                            <Icon name="cross" size={18} />
                          </button>
                        </div>
                      </td>
                    )}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      <p className="footnote">
        الاعتماد بيكتب الدرجة في سجل الامتحانات ويسجل العملية في سجل الأحداث (مين طلب، مين اعتمد، وامتى).
        الرفض بيسيب الدرجة الأصلية زي ما هي وبيحفظ السبب.
      </p>
    </>
  );
}
