import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { useAuth } from '../lib/auth';
import { listAllNotes, listStudents, listTerms } from '../lib/data';
import { listBooks, listPendingDrafts, approveSchedule, type BookOption, type ExamScheduleDoc } from '../lib/examSchedule';
import { listPendingRequests, listRecentAudit, type AuditEntry, type MarkRequest } from '../lib/markRequests';
import {
  approveResults,
  listResultCyclesInReview,
  readyForApproval,
  RESULT_STATUS_LABEL,
  type ResultCycleDoc,
} from '../lib/resultCycle';
import { currentMonth, monthOf, notesOverview } from '../lib/reports';
import { useToast } from '../components/Toast';
import Icon from '../components/Icon';
import type { SpiritualNote, Student, Term } from '../lib/types';

/**
 * مركز الاعتماد: كل اللي مستني قرار الأب الكاهن في شاشة واحدة —
 * مسودات جداول الامتحانات، وطلبات تعديل الدرجات، وآخر القرارات المسجلة.
 */
export default function ApprovalCenter() {
  const { profile } = useAuth();
  const toast = useToast();

  const [terms, setTerms] = useState<Term[]>([]);
  const [books, setBooks] = useState<BookOption[]>([]);
  const [drafts, setDrafts] = useState<ExamScheduleDoc[]>([]);
  const [requests, setRequests] = useState<MarkRequest[]>([]);
  const [resultDrafts, setResultDrafts] = useState<ResultCycleDoc[]>([]);
  const [notesAll, setNotesAll] = useState<SpiritualNote[]>([]);
  const [studentsAll, setStudentsAll] = useState<Student[]>([]);
  const [audit, setAudit] = useState<AuditEntry[]>([]);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const isPriest = profile?.role === 'priest';

  /**
   * الموقف الروحي للترم اللي بيتعتمد (§8.4): الاعتماد هنا معناه النتائج
   * والموقف الروحي مع بعض، فالملخص لازم يبقى قصاد عين الأب وقت القرار.
   * الشهر = آخر شهر ليه نوتة عند دارسين الدفعة، وإلا الشهر الحالي.
   */
  const noteSummaryFor = (draft: ResultCycleDoc) => {
    const inService = studentsAll.filter(
      (s) => s.batchId === draft.batchId && !['graduated', 'withdrawn', 'interrupted', 'postponed'].includes(s.status),
    );
    const months = notesAll
      .filter((n) => n.date && inService.some((s) => s.id === n.studentId))
      .map((n) => monthOf(n.date as string))
      .sort();
    const month = months[months.length - 1] ?? currentMonth();
    const rep = notesOverview({ students: inService, notes: notesAll, month });
    return { month, students: inService.length, pending: rep.pendingReview, approved: rep.approved, missing: rep.missingCount };
  };

  const load = async () => {
    setLoading(true);
    setError(null);
    try {
      const [d, r, a, res, notes, students] = await Promise.all([
        listPendingDrafts(),
        listPendingRequests(),
        isPriest ? listRecentAudit(15) : Promise.resolve([] as AuditEntry[]),
        listResultCyclesInReview(),
        listAllNotes(),
        listStudents(),
      ]);
      setDrafts(d);
      setRequests(r);
      setAudit(a);
      setResultDrafts(res);
      setNotesAll(notes);
      setStudentsAll(students);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    listTerms().then(setTerms).catch(() => undefined);
    listBooks().then(setBooks).catch(() => undefined);
    load().catch(() => undefined);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [profile?.uid]);

  const approveDraft = async (row: ExamScheduleDoc) => {
    if (!profile) return;
    setBusy(true);
    try {
      await approveSchedule(row, { uid: profile.uid, name: profile.name });
      toast.push('اتعتمد الجدول.');
      await load();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const approveResultDraft = async (row: ResultCycleDoc) => {
    if (!profile) return;
    setBusy(true);
    try {
      await approveResults(row, { uid: profile.uid, name: profile.name });
      toast.push('اتعمدت النتائج.');
      await load();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const termName = (id: string) => terms.find((t) => t.id === id)?.name ?? id;
  const bookName = (id: string) => books.find((b) => b.id === id)?.title ?? id;

  return (
    <>
      <div className="page-head">
        <div>
          <h1>مركز الاعتماد</h1>
          <p className="sub">
            {isPriest
              ? 'كل اللي مستني قرارك: جداول الامتحانات، ونتائج الترم، وطلبات تعديل الدرجات.'
              : 'حالة الاعتمادات في النظام — القرار للأب الكاهن.'}
          </p>
        </div>
        <div className="acts">
          <button className="btn btn-outline" onClick={() => load()} disabled={loading}>
            <Icon name="refresh" size={16} /> تحديث
          </button>
        </div>
      </div>

      {error && <div className="danger-msg">{error}</div>}

      <div className="stats-grid">
        <div className="stat-card">
          <div className="num">{drafts.length}</div>
          <div className="lbl">جداول مستنية اعتماد</div>
        </div>
        <div className="stat-card">
          <div className="num">{readyForApproval(resultDrafts).length}</div>
          <div className="lbl">نتائج مستنية قرارك</div>
        </div>
        <div className="stat-card">
          <div className="num">{requests.length}</div>
          <div className="lbl">طلبات درجات مستنية</div>
        </div>
        <div className="stat-card">
          <div className="num">{audit.length}</div>
          <div className="lbl">آخر قرارات مسجلة</div>
        </div>
        <div className="stat-card">
          <div className="num phrase">{isPriest ? 'الأب الكاهن' : 'للقراءة'}</div>
          <div className="lbl">مين بيعتمد</div>
        </div>
      </div>

      {loading && (
        <div className="loading-state-box">
          <div className="state-box-icon"><Icon name="clock" size={28} /></div>
          <p>جاري التحميل…</p>
        </div>
      )}

      {!loading && (
        <>
          <div className="card">
            <div className="card-title">
              <Icon name="calendar" />
              جداول امتحانات مستنية الاعتماد
            </div>
            <div className="gold-line" />
            {drafts.length === 0 ? (
              <p className="card-note">مفيش مسودات مستنية. أي جدول جديد بيظهر هنا أول ما أمين الخدمة يحفظه.</p>
            ) : (
              <div className="table-wrap">
                <table>
                  <thead>
                    <tr>
                      <th>الترم</th>
                      <th>الكتاب</th>
                      <th>النسخة</th>
                      <th>عدد الأيام</th>
                      <th>عملها</th>
                      <th> </th>
                    </tr>
                  </thead>
                  <tbody>
                    {drafts.map((d) => (
                      <tr key={d.id}>
                        <td data-label="الترم">{termName(d.termId)}</td>
                        <td data-label="الكتاب">{bookName(d.bookId)}</td>
                        <td data-label="النسخة">{d.version}</td>
                        <td data-label="عدد الأيام">{d.days.length}</td>
                        <td data-label="عملها">{d.createdByName || '—'}</td>
                        <td data-label="قرار">
                          <div className="table-actions row-acts">
                            <Link className="btn-icon" to="/app/schedule" title="افتح الجدول" aria-label="افتح الجدول">
                              <Icon name="search" size={16} />
                            </Link>
                            {isPriest && (
                              <button
                                className="btn-icon ok"
                                title="اعتماد"
                                aria-label={`اعتماد جدول ${bookName(d.bookId)}`}
                                disabled={busy}
                                onClick={() => approveDraft(d)}
                              >
                                <Icon name="check" size={18} />
                              </button>
                            )}
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>

          <div className="card">
            <div className="card-title">
              <Icon name="check" />
              نتائج ترم مستنية الاعتماد
            </div>
            <div className="gold-line" />
            <p className="card-note">
              الاعتماد هنا معناه اعتماد <b>النتائج والموقف الروحي مع بعض</b> — مش النتائج بس. عشان كده
              جنب كل ترم ملخص النوتة: كام دارس نوتته ناقصة، وكام نوتة مستنية مراجعة، وكام اتعتمدت.
            </p>
            {resultDrafts.length === 0 ? (
              <p className="card-note">
                مفيش نتائج في الطريق. أول ما أمين الخدمة يبعت نتائج ترم بتظهر هنا، وبتتحوّل لقرارك
                بعد ما الكنترول يراجعها.
              </p>
            ) : (
              <div className="table-wrap">
                <table>
                  <thead>
                    <tr>
                      <th>الترم</th>
                      <th>الدفعة</th>
                      <th>النسخة</th>
                      <th>الدارسين</th>
                      <th>ناجح / راسب / لسه</th>
                      <th>بعتها</th>
                      <th>حالة النسخة</th>
                      <th>الموقف الروحي</th>
                      <th> </th>
                    </tr>
                  </thead>
                  <tbody>
                    {resultDrafts.map((d) => (
                      <tr key={d.id}>
                        <td data-label="الترم">{d.termName || termName(d.termId)}</td>
                        <td data-label="الدفعة">{d.batchName || d.batchId}</td>
                        <td data-label="النسخة">{d.version}</td>
                        <td data-label="الدارسين">{d.counts.total}</td>
                        <td data-label="ناجح / راسب / لسه">
                          {d.counts.pass} / {d.counts.fail} / {d.counts.pending}
                        </td>
                        <td data-label="بعتها">{d.submittedByName || '—'}</td>
                        <td data-label="حالة النسخة">
                          <span
                            className={
                              d.status === 'reviewed' || d.status === 'recomputed'
                                ? 'badge badge-success'
                                : 'badge badge-muted'
                            }
                          >
                            {RESULT_STATUS_LABEL[d.status]}
                          </span>
                        </td>
                        <td data-label="الموقف الروحي">
                          {(() => {
                            const n = noteSummaryFor(d);
                            return (
                              <span className="mini-lines">
                                {n.month}: معتمد {n.approved} · مستني {n.pending} · ناقص {n.missing}
                              </span>
                            );
                          })()}
                        </td>
                        <td data-label="قرار">
                          <div className="table-actions row-acts">
                            <Link className="btn-icon" to="/app/result" title="افتح النتائج" aria-label="افتح النتائج">
                              <Icon name="search" size={16} />
                            </Link>
                            {isPriest && (d.status === 'reviewed' || d.status === 'recomputed') && (
                              <button
                                className="btn-icon ok"
                                title="اعتماد النتائج"
                                aria-label={`اعتماد نتائج ${d.batchName || d.batchId}`}
                                disabled={busy}
                                onClick={() => approveResultDraft(d)}
                              >
                                <Icon name="check" size={18} />
                              </button>
                            )}
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>

          <div className="card">
            <div className="card-title">
              <Icon name="inbox" />
              طلبات تعديل درجات مستنية
            </div>
            <div className="gold-line" />
            {requests.length === 0 ? (
              <p className="card-note">مفيش طلبات مستنية.</p>
            ) : (
              <div className="table-wrap">
                <table>
                  <thead>
                    <tr>
                      <th>الدارس</th>
                      <th>المادة</th>
                      <th>من</th>
                      <th>إلى</th>
                      <th>طلبها</th>
                      <th> </th>
                    </tr>
                  </thead>
                  <tbody>
                    {requests.map((r) => (
                      <tr key={r.id}>
                        <td data-label="الدارس">{r.studentName}</td>
                        <td data-label="المادة">{r.subjectLabel}</td>
                        <td data-label="من">{r.oldMark === null ? '—' : r.oldMark}</td>
                        <td data-label="إلى">{r.newMark}</td>
                        <td data-label="طلبها">{r.requestedByName}</td>
                        <td data-label="قرار">
                          <Link className="btn btn-outline" to="/app/corrections?type=examMark">
                            راجع الطلب
                          </Link>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>

          {isPriest && (
            <div className="card">
              <div className="card-title">
                <Icon name="clock" />
                آخر القرارات
              </div>
              <div className="gold-line" />
              {audit.length === 0 ? (
                <p className="card-note">مفيش قرارات مسجلة لسه.</p>
              ) : (
                <div className="table-wrap">
                  <table>
                    <thead>
                      <tr>
                        <th>القرار</th>
                        <th>المادة</th>
                        <th>من → إلى</th>
                        <th>طلبها</th>
                        <th>اعتمدها</th>
                        <th>ملاحظة</th>
                      </tr>
                    </thead>
                    <tbody>
                      {audit.map((a) => (
                        <tr key={a.id}>
                          <td data-label="القرار">
                            <span className={`badge ${a.action === 'examMark.approve' ? 'badge-success' : 'badge-danger'}`}>
                              {a.action === 'examMark.approve' ? 'اعتماد درجة' : 'رفض طلب'}
                            </span>
                          </td>
                          <td data-label="المادة">{a.subjectKey || '—'}</td>
                          <td data-label="من → إلى">
                            {a.oldMark === null || a.oldMark === undefined ? '—' : a.oldMark} → {a.newMark ?? '—'}
                          </td>
                          <td data-label="طلبها">{a.requestedByName || '—'}</td>
                          <td data-label="اعتمدها">{a.decidedByName || '—'}</td>
                          <td data-label="ملاحظة" className="reason-line">{a.note || '—'}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          )}
        </>
      )}
    </>
  );
}
