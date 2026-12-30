import { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { useAuth } from '../lib/auth';
import { useSettings } from '../lib/settings';
import { listAllAttendance, listAllNotes, listBatches, listSessions, listStudents, listTerms } from '../lib/data';
import { listCourseworkForTerm } from '../lib/coursework';
import { listExamResultsForTerm, resolveExamSettings, type ExamResult } from '../lib/exams';
import { applyMakeupOverlay, listMakeupResults, makeupOverlay } from '../lib/makeupExams';
import { evaluateTerm, type StudentTermState } from '../lib/eligibility';
import { todayISO } from '../lib/dates';
import { keepLatestAttemptRows, loadAttemptIndex } from '../lib/attempts';
import type { CourseworkScore } from '../lib/coursework';
import {
  approveResults,
  computeResults,
  reviewResults,
  publishResults,
  RESULT_STATUS_LABEL,
  type ResultStatus,
  changedRows,
  latestCycle,
  listResultCyclesForTerm,
  nextVersion,
  snapshotRows,
  submitResults,
  type ResultCycleDoc,
} from '../lib/resultCycle';
import { useToast } from '../components/Toast';
import Icon from '../components/Icon';
import { DEFAULT_GRADE_SETTINGS, PENDING_GRADE_LABEL, gradeFor, rankWithin } from '../lib/grades';
import type { AttendanceRecord, Batch, Student, Term } from '../lib/types';

/**
 * النتيجة والأهلية — شاشة بتقرا وبتجمع، ومفيش فيها خانة كتابة واحدة.
 */
export default function TermResult() {
  const { profile } = useAuth();
  const { settings } = useSettings();
  const gradeSettings = settings?.grades ?? DEFAULT_GRADE_SETTINGS;
  const toast = useToast();

  const [terms, setTerms] = useState<Term[]>([]);
  const [termId, setTermId] = useState('');
  const [batches, setBatches] = useState<Batch[]>([]);
  const [batchId, setBatchId] = useState('');
  const [students, setStudents] = useState<Student[]>([]);
  const [attendance, setAttendance] = useState<AttendanceRecord[]>([]);
  const [coursework, setCoursework] = useState<CourseworkScore[]>([]);
  const [examResults, setExamResults] = useState<ExamResult[]>([]);
  /** الطلبة اللي عندهم درجة تخلف في الترم — عشان أثرها يبان مش يتخبى */
  const [makeupStudentIds, setMakeupStudentIds] = useState<string[]>([]);
  const [sessionsPlanned, setSessionsPlanned] = useState(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [cycles, setCycles] = useState<ResultCycleDoc[]>([]);
  const [notes, setNotes] = useState<{ studentId: string; date: string }[]>([]);
  const [busy, setBusy] = useState(false);

  const isStudent = profile?.role === 'student';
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
    if (!settings || !termId) return;
    setLoading(true);
    setError(null);
    Promise.all([
      listStudents(),
      listAllAttendance(),
      listCourseworkForTerm(termId),
      listExamResultsForTerm(termId),
      listSessions(),
      loadAttemptIndex(termId).catch(() => new Map<string, string>()),
      listMakeupResults(undefined, termId).catch(() => []),
      listAllNotes().catch(() => []),
    ])
      .then(([all, att, work, exams, sessions, index, makeup, allNotes]) => {
        setStudents(all);
        setAttendance(att as unknown as AttendanceRecord[]);
        setCoursework(keepLatestAttemptRows(work, termId, index as Map<string, string>));
        // درجة التخلف بتحل محل الأصل في الحساب، والأصل بيفضل في سجل الامتحانات
        setMakeupStudentIds(
          Array.from(new Set((makeup as { studentId: string }[]).map((m) => m.studentId))),
        );
        setExamResults(
          applyMakeupOverlay(
            keepLatestAttemptRows(exams, termId, index as Map<string, string>),
            makeupOverlay(makeup as never),
          ) as ExamResult[],
        );
        setSessionsPlanned(sessions.length);
        setNotes((allNotes as { studentId: string; date: string }[]) ?? []);
      })
      .catch((e: Error) => setError(e.message))
      .finally(() => setLoading(false));
  }, [settings, termId]);

  const loadCycles = () => {
    if (!termId) return;
    listResultCyclesForTerm(termId)
      .then(setCycles)
      .catch(() => setCycles([]));
  };

  useEffect(() => {
    loadCycles();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [termId]);

  const states = useMemo<StudentTermState[]>(() => {
    if (!settings) return [];
    const pool = isStudent
      ? students.filter((s) => s.id === profile?.linkedId)
      : batchId
        ? students.filter((s) => s.batchId === batchId)
        : students;
    return evaluateTerm({
      settings,
      students: pool,
      attendance,
      sessionsPlanned,
      coursework,
      examResults,
      exam,
      // قاعدة الحرمان من غير نوتة: الشهور من إعدادات الأب
      notes,
      termStart: terms.find((t) => t.id === termId)?.startDate,
      today: todayISO(),
    }).sort((a, b) => a.student.name.localeCompare(b.student.name, 'ar'));
  }, [settings, students, attendance, sessionsPlanned, coursework, examResults, exam, batchId, isStudent, profile?.linkedId, notes, terms, termId]);

  const canSubmit = profile?.role === 'amin';
  const canApprove = profile?.role === 'priest';
  // آلة الحالة (RF-RES-04): الحساب للأمين، المراجعة للكنترول/المساعد، الاعتماد للأب، النشر للأمين أو الأب
  const canReview = ['assistant', 'amin', 'priest'].includes(profile?.role ?? '');
  const canPublish = ['amin', 'priest'].includes(profile?.role ?? '');
  const termNameOf = (id: string) => terms.find((t) => t.id === id)?.name ?? id;
  const batchNameOf = (id: string) => batches.find((b) => b.id === id)?.name ?? id;

  const draft = batchId ? latestCycle(cycles, batchId, 'draft') : null;
  const approved = batchId ? latestCycle(cycles, batchId, 'approved') : null;
  const currentRows = snapshotRows(states);
  const changedSinceApproved = approved ? changedRows(approved.rows, currentRows) : 0;
  const draftDiff = draft ? changedRows(draft.rows, currentRows) : 0;

  const stamp = (v: unknown) => {
    const d =
      (v as { toDate?: () => Date })?.toDate?.() ??
      (typeof v === 'string' || typeof v === 'number' ? new Date(v) : null);
    if (!d || Number.isNaN(d.getTime())) return '';
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  };

  const sendForApproval = async () => {
    if (!profile || !termId || !batchId || states.length === 0) return;
    setBusy(true);
    setError(null);
    try {
      const version = nextVersion(cycles, batchId);
      await submitResults({
        termId,
        termName: termNameOf(termId),
        batchId,
        batchName: batchNameOf(batchId),
        version,
        rows: currentRows,
        actor: { uid: profile.uid, name: profile.name },
      });
      toast.push('اتبعتت النتائج للاعتماد.');
      loadCycles();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  // النسخة اللي عليها الدور دلوقتي: أحدث نسخة مش منشورة
  const activeCycle =
    batchId && cycles.length
      ? cycles
          .filter((c) => c.batchId === batchId && c.status !== 'published')
          .sort((a, b) => b.version - a.version)[0] ?? null
      : null;

  const advance = async () => {
    if (!profile || !activeCycle) return;
    setBusy(true);
    setError(null);
    const actor = { uid: profile.uid, name: profile.name };
    try {
      if (activeCycle.status === 'draft') {
        await computeResults(activeCycle, actor);
        toast.push('اتحسبت النسخة — دور المراجعة.');
      } else if (activeCycle.status === 'computed' || activeCycle.status === 'recomputed') {
        await reviewResults(activeCycle, actor);
        toast.push('اتسجلت المراجعة — دور الأب الكاهن في الاعتماد.');
      } else if (activeCycle.status === 'reviewed') {
        await approveResults(activeCycle, actor);
        toast.push('اتعمدت النتائج.');
      } else if (activeCycle.status === 'approved') {
        await publishResults(activeCycle, actor);
        toast.push('اتنشرت النتائج.');
      }
      loadCycles();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const canAdvanceNow = (status: ResultStatus): boolean => {
    if (status === 'draft') return canSubmit;
    if (status === 'computed' || status === 'recomputed') return canReview;
    if (status === 'reviewed') return canApprove;
    if (status === 'approved') return canPublish;
    return false;
  };

  const advanceLabel = (status: ResultStatus): string => {
    if (status === 'draft') return 'حساب النسخة';
    if (status === 'computed' || status === 'recomputed') return 'تسجيل المراجعة';
    if (status === 'reviewed') return 'اعتماد النتائج';
    if (status === 'approved') return 'نشر النتائج للدارس';
    return '';
  };

  if (!settings) {
    return (
      <div className="loading-state-box">
        <div className="state-box-icon"><Icon name="clock" size={28} /></div>
        <p>جاري تحميل الإعدادات…</p>
      </div>
    );
  }

  const eligible = states.filter((s) => s.eligible).length;
  const passed = states.filter((s) => s.result === 'pass').length;
  const termName = terms.find((t) => t.id === termId)?.name ?? '—';

  return (
    <>
      <div className="page-head">
        <div>
          <h1>النتيجة والأهلية</h1>
          <p className="sub">
            {termName} · حد الحضور {settings.thresholds.attendancePercent}٪ · حد أعمال السنة{' '}
            {settings.thresholds.workPercent}٪ · نسبة النجاح {exam.passPercent}٪
          </p>
        </div>
        <div className="acts">
          <Link className="btn btn-outline" to="/app/exams">
            <Icon name="clipboard" size={16} /> درجات الامتحانات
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
          <p className="footnote">الشاشة دي بتحسب ومش بتكتب: مفيش حد يقدر يغيّر نتيجة من هنا.</p>
        </div>
      )}

      {!isStudent && (
        <div className="stats-grid">
          <div className="stat-card">
            <div className="num">{eligible} من {states.length}</div>
            <div className="lbl">مؤهلين للامتحان</div>
          </div>
          <div className="stat-card">
            <div className="num">{passed}</div>
            <div className="lbl">ناجحين</div>
          </div>
          <div className="stat-card">
            <div className="num">{states.filter((s) => s.result === 'pending').length}</div>
            <div className="lbl">لسه من غير نتيجة</div>
          </div>
          <div className="stat-card">
            <div className="num">{sessionsPlanned}</div>
            <div className="lbl">مواعيد الدراسة</div>
          </div>
        </div>
      )}

      {error && <div className="danger-msg">{error}</div>}
      {loading && (
        <div className="loading-state-box">
          <div className="state-box-icon"><Icon name="clock" size={28} /></div>
          <p>جاري الحساب…</p>
        </div>
      )}

      {!loading && states.length === 0 && (
        <div className="empty-state-box">
          <div className="state-box-icon"><Icon name="clipboard" size={30} /></div>
          <h4>مفيش دارسين في الدفعة دي</h4>
          <p>اختار دفعة فيها دارسين.</p>
        </div>
      )}

      {!loading && states.length > 0 && (
        <div className="card">
          <div className="table-wrap">
            <table className="cw-table res-table">
              <colgroup>
                <col style={{ width: '19%' }} />
                <col style={{ width: '10%' }} />
                <col style={{ width: '10%' }} />
                <col style={{ width: '10%' }} />
                <col style={{ width: '11%' }} />
                <col style={{ width: '10%' }} />
                <col style={{ width: '12%' }} />
                <col style={{ width: '18%' }} />
              </colgroup>
              <thead>
                <tr>
                  <th>الدارس</th>
                  <th>الحضور</th>
                  <th>أعمال السنة</th>
                  <th>الامتحان</th>
                  <th>الأهلية</th>
                  <th>النتيجة</th>
                  <th>التقدير</th>
                  <th>السبب</th>
                </tr>
              </thead>
              <tbody>
                {states.map((s) => (
                  <tr key={s.student.id}>
                    <td data-label="الدارس">
                      <div className="staff-name">{s.student.name}</div>
                      <div className="staff-sub cw-code">{s.student.code}</div>
                    </td>
                    <td data-label="الحضور">{s.attendancePercent}٪</td>
                    <td data-label="أعمال السنة">
                      {s.courseworkTotal === null ? '—' : `${s.courseworkTotal}٪`}
                    </td>
                    <td data-label="الامتحان">
                      {s.examPercent === null ? '—' : `${s.examPercent}٪`}
                      {s.examMissingCounted > 0 && (
                        <>
                          {' '}
                          <span
                            className="badge badge-warning"
                            title="المادة الناقصة ما بتدخلش المتوسط بصفر (INV-05) — النتيجة بتفضل مسودة"
                          >
                            ناقص {s.examMissingCounted}
                          </span>
                        </>
                      )}
                      {makeupStudentIds.includes(s.student.id) && (
                        <>
                          {' '}
                          <span className="badge badge-info">بتخلف</span>
                        </>
                      )}
                    </td>
                    <td data-label="الأهلية">
                      <span className={`badge ${s.eligible ? 'badge-success' : 'badge-danger'}`}>
                        {s.eligible ? 'مؤهل' : 'غير مؤهل'}
                      </span>
                    </td>
                    <td data-label="النتيجة">
                      <span className={`badge ${s.result === 'pass' ? 'badge-success' : s.result === 'fail' ? 'badge-danger' : 'badge-warning'}`}>
                        {s.result === 'pass' ? 'ناجح' : s.result === 'fail' ? 'راسب' : 'لسه'}
                      </span>
                    </td>
                    <td data-label="التقدير">
                      {(() => {
                        const band = gradeFor(s.examPercent, gradeSettings);
                        const rank = gradeSettings.showRank
                          ? rankWithin(
                              states.map((x) => ({ studentId: x.student.id, percent: x.examPercent })),
                              s.student.id,
                            )
                          : null;
                        return (
                          <>
                            <span className="badge badge-info">{band ? band.label : PENDING_GRADE_LABEL}</span>
                            {rank ? <div className="footnote">ترتيب {rank}</div> : null}
                          </>
                        );
                      })()}
                    </td>
                    <td data-label="السبب" className="reason-line">
                      {s.reasons.length ? s.reasons.join(' · ') : 'مستوفي الشروط'}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <p className="footnote">
            التقدير محسوب من نسبة الامتحان. شرائح التقدير {gradeSettings.provisional ? 'مبدئية' : 'معتمدة'} في
            الإعدادات (§11.5)، والترتيب رقم داخل الدفعة{gradeSettings.showRank ? '' : ' — الترتيب مخفي حاليًا'}.
          </p>
          <p className="footnote">
            الأهلية = الحضور وأعمال السنة في حدود الإعدادات. النتيجة = درجة الامتحان مقابل نسبة النجاح،
            والأهلية شرط قبلها. الأرقام دي محسوبة، مش مكتوبة.
          </p>
        </div>
      )}

      {!isStudent && (
        <div className="card">
          <div className="card-title">
            <Icon name="check" />
            اعتماد نتائج الترم
          </div>
          <div className="gold-line" />
          <div className="cycle-head">
            <span className={`badge ${draft ? 'badge-warning' : approved ? 'badge-success' : 'badge-muted'}`}>
              {draft ? 'مسودة مستنية الاعتماد' : approved ? 'معتمدة ومقفولة' : 'لسه ما اتبعتتش'}
            </span>
            <span className="cycle-line">
              {draft
                ? `النسخة ${draft.version} · بعتها ${draft.submittedByName || 'أمين الخدمة'}${stamp(draft.submittedAt) ? ` في ${stamp(draft.submittedAt)}` : ''} · ${draft.counts.total} دارس (${draft.counts.pass} ناجح · ${draft.counts.fail} راسب · ${draft.counts.pending} لسه)`
                : approved
                  ? `النسخة ${approved.version} · اعتمدها ${approved.approvedByName || 'الأب الكاهن'}${stamp(approved.approvedAt) ? ` في ${stamp(approved.approvedAt)}` : ''} · ${approved.counts.total} دارس (${approved.counts.pass} ناجح · ${approved.counts.fail} راسب · ${approved.counts.pending} لسه)`
                  : `${batchNameOf(batchId) || 'الدفعة'} لسه ما اتبعتتش للاعتماد في الترم ده.`}
            </span>
          </div>

          {draft && draftDiff > 0 && (
            <p className="footnote warn-line">
              فيه {draftDiff} دارس اتغيرت أرقامهم بعد ما المسودة اتبعتت. لو اعتمدت دلوقتي، اللي هيتقفل هو المسودة زي ما اتبعتت.
            </p>
          )}
          {approved && changedSinceApproved > 0 && (
            <p className="footnote warn-line">
              النسخة {approved.version} معتمدة ومقفولة، لكن {changedSinceApproved} دارس اتغيرت نتيجتهم بعدها.
              التعديل ما بيمسّش المعتمد — ابعت نسخة جديدة لو الأرقام الجديدة هي الصح.
            </p>
          )}
          {approved && changedSinceApproved === 0 && (
            <p className="footnote">الأرقام المعتمدة مطابقة للحساب الحالي.</p>
          )}

          <div className="cycle-acts">
            {canSubmit && !activeCycle && (
              <button className="btn btn-primary" onClick={sendForApproval} disabled={busy || states.length === 0}>
                <Icon name="check" size={16} />
                {approved ? `إرسال نسخة جديدة (${nextVersion(cycles, batchId)})` : 'إرسال النتائج'}
              </button>
            )}
            {activeCycle && canAdvanceNow(activeCycle.status) && (
              <button className="btn btn-primary" onClick={advance} disabled={busy}>
                <Icon name="check" size={16} /> {advanceLabel(activeCycle.status)} (نسخة {activeCycle.version})
              </button>
            )}
            {activeCycle && !canAdvanceNow(activeCycle.status) && (
              <p className="card-note">
                النسخة {activeCycle.version} في حالة «{RESULT_STATUS_LABEL[activeCycle.status]}» — الدور مش دورك دلوقتي.
              </p>
            )}
            {canApprove && draft && draft.status === 'draft' && (
              <p className="card-note">الاعتماد محتاج مراجعة الأول: احسب النسخة، بعدها سجّل المراجعة، وبعدها اعتمد.</p>
            )}
            {!canSubmit && !canApprove && (
              <p className="card-note">الإرسال لأمين الخدمة، والمراجعة للكنترول، والاعتماد للأب الكاهن.</p>
            )}
          </div>
          <p className="footnote">
            الشاشة بتحسب، والاعتماد بيسجّل صورة من الحساب. بعد الاعتماد النسخة بتتقفل، وأي تعديل بعدها بيبقى نسخة جديدة برقم أكبر.
          </p>
        </div>
      )}
    </>
  );
}
