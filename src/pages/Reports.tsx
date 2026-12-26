import { useEffect, useMemo, useState } from 'react';
import { useAuth } from '../lib/auth';
import { useSettings } from '../lib/settings';
import { serviceInfo } from '../lib/service';
import {
  listAllAttendance,
  listAllNotes,
  listBatches,
  listSessions,
  listServants,
  listStudents,
  listTerms,
} from '../lib/data';
import {
  countBy,
  currentMonth,
  noteMonths,
  notesOverview,
  recurringAbsence,
  servantDistribution,
  servantNames,
  STUDENT_STATUS_LABEL,
} from '../lib/reports';
import { dutyState, listDuties, type Duty } from '../lib/duties';
import {
  CORRECTION_STATE_LABEL,
  CORRECTION_TYPE_LABEL,
  listCorrections,
  type CorrectionRequest,
} from '../lib/correctionRequests';
import { listPendingRequests } from '../lib/markRequests';
import { listPendingDrafts } from '../lib/examSchedule';
import { listPendingResultDrafts } from '../lib/resultCycle';
import { listBooks, listSchedulesForTerm, type BookOption, type ExamScheduleDoc } from '../lib/examSchedule';
import { listMakeupResults, listMakeupSittings, makeupNeeds, type MakeupResult, type MakeupSitting } from '../lib/makeupExams';
import { listGraduations, type GraduationRecord } from '../lib/graduation';
import { gradeFor, PENDING_GRADE_LABEL, DEFAULT_GRADE_SETTINGS } from '../lib/grades';
import { keepLatestAttemptRows, listAttemptsForTerm, loadAttemptIndex, type Attempt } from '../lib/attempts';
import { computeCoursework, listCourseworkForTerm, type CourseworkScore } from '../lib/coursework';
import { computeExamSummary, listExamResultsForTerm, resolveExamSettings, type ExamResult } from '../lib/exams';
import { evaluateTerm, type StudentTermState } from '../lib/eligibility';
import Icon from '../components/Icon';
import { downloadCsv } from '../lib/csv';
import type { AttendanceRecord, Batch, SpiritualNote, Student, Term } from '../lib/types';

/**
 * التقارير: تقرير الترم للدفعة (طباعة أو CSV) وكشف دارس للطباعة.
 * الشاشة بتحسب من نفس المحرّكات ومفيش فيها أي كتابة.
 */
export default function Reports() {
  const { profile } = useAuth();
  const { settings } = useSettings();
  const churchName = serviceInfo(settings).name;

  const [tab, setTab] = useState<
    'term' | 'student' | 'students' | 'attendance' | 'notes' | 'exams' | 'results' | 'staff' | 'admin' | 'archive'
  >('term');
  // تقرير الدارسين (§17.4): بيانات / حالات / دفعات / كتب / مجموعات
  const [studentView, setStudentView] = useState<'data' | 'status' | 'batches' | 'books' | 'groups'>('data');
  const [q, setQ] = useState('');
  const [statusFilter, setStatusFilter] = useState('all');
  const [groupFilter, setGroupFilter] = useState('all');
  const [servantFilter, setServantFilter] = useState('all');
  const [terms, setTerms] = useState<Term[]>([]);
  const [termId, setTermId] = useState('');
  const [batches, setBatches] = useState<Batch[]>([]);
  const [batchId, setBatchId] = useState('');
  const [students, setStudents] = useState<Student[]>([]);
  const [studentId, setStudentId] = useState('');
  const [attendance, setAttendance] = useState<AttendanceRecord[]>([]);
  const [coursework, setCoursework] = useState<CourseworkScore[]>([]);
  const [examResults, setExamResults] = useState<ExamResult[]>([]);
  const [sessionsPlanned, setSessionsPlanned] = useState(0);
  const [books, setBooks] = useState<BookOption[]>([]);
  const [bookId, setBookId] = useState('all');
  const [sortBy, setSortBy] = useState<'name' | 'exam' | 'attendance'>('name');
  const [eligFilter, setEligFilter] = useState<'all' | 'eligible' | 'not'>('all');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  // مجموعات التقارير (§17.4): الخدام، الإدارة، الأرشيف
  const [staffRows, setStaffRows] = useState<{ uid: string; name: string; email: string }[]>([]);
  const [dutyRows, setDutyRows] = useState<Duty[]>([]);
  const [corrections, setCorrections] = useState<CorrectionRequest[]>([]);
  const [pendingMarks, setPendingMarks] = useState(0);
  const [pendingSchedules, setPendingSchedules] = useState(0);
  const [pendingResults, setPendingResults] = useState(0);
  const [notes, setNotes] = useState<SpiritualNote[]>([]);
  const [examView, setExamView] = useState<'schedule' | 'marks' | 'makeup'>('schedule');
  const [resultView, setResultView] = useState<'eligibility' | 'passFail' | 'grades' | 'graduation' | 'retake'>('eligibility');
  const [graduations, setGraduations] = useState<GraduationRecord[]>([]);
  const [attempts, setAttempts] = useState<Attempt[]>([]);
  const [schedules, setSchedules] = useState<ExamScheduleDoc[]>([]);
  const [sittings, setSittings] = useState<MakeupSitting[]>([]);
  const [makeupRows, setMakeupRows] = useState<MakeupResult[]>([]);
  const [notesMonth, setNotesMonth] = useState('');

  const exam = resolveExamSettings(settings);
  const gradeSettings = settings?.grades ?? DEFAULT_GRADE_SETTINGS;
  const isStudent = profile?.role === 'student';

  useEffect(() => {
    if (!profile || profile.role === 'student') return;
    Promise.all([
      listServants().catch(() => []),
      listDuties().catch(() => []),
      listCorrections().catch(() => []),
      listPendingRequests().catch(() => []),
      listPendingDrafts().catch(() => []),
      listPendingResultDrafts().catch(() => []),
      listAllNotes().catch(() => []),
    ]).then(([staff, duties, corrections, marks, schedules, results, noteRows]) => {
      setNotes(noteRows as SpiritualNote[]);
      setStaffRows(staff as { uid: string; name: string; email: string }[]);
      setDutyRows(duties as Duty[]);
      setCorrections(corrections as CorrectionRequest[]);
      setPendingMarks((marks as unknown[]).length);
      setPendingSchedules((schedules as unknown[]).length);
      setPendingResults((results as unknown[]).length);
    }).catch(() => undefined);
  }, [profile]);

  useEffect(() => {
    listTerms().then((t) => {
      setTerms(t);
      setTermId((prev) => prev || t[0]?.id || '');
    }).catch(() => undefined);
    listBooks().then(setBooks).catch(() => undefined);
    listBatches().then((b) => {
      setBatches(b);
      setBatchId((prev) => prev || b[0]?.id || '');
    }).catch(() => undefined);
  }, []);

  useEffect(() => {
    if (!termId) return;
    listSchedulesForTerm(termId).then(setSchedules).catch(() => undefined);
    listMakeupSittings(termId).then(setSittings).catch(() => undefined);
    listMakeupResults(undefined, termId).then(setMakeupRows).catch(() => undefined);
    listGraduations().then(setGraduations).catch(() => undefined);
    listAttemptsForTerm(termId).then(setAttempts).catch(() => undefined);
  }, [termId]);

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
    ])
      .then(([all, att, work, marks, sessions, index]) => {
        setStudents(all);
        setAttendance(att as unknown as AttendanceRecord[]);
        setCoursework(keepLatestAttemptRows(work, termId, index as Map<string, string>));
        setExamResults(keepLatestAttemptRows(marks, termId, index as Map<string, string>));
        setSessionsPlanned(sessions.length);
        setStudentId((prev) => prev || (isStudent ? profile?.linkedId ?? '' : all[0]?.id ?? ''));
      })
      .catch((e: Error) => setError(e.message))
      .finally(() => setLoading(false));
  }, [settings, termId, isStudent, profile?.linkedId]);

  const pool = useMemo(() => {
    if (isStudent) return students.filter((s) => s.id === profile?.linkedId);
    let list = batchId ? students.filter((s) => s.batchId === batchId) : students;
    if (bookId !== 'all') {
      const title = books.find((b) => b.id === bookId)?.title;
      if (title) list = list.filter((s) => s.khodamBook === title);
    }
    return list;
  }, [students, batchId, books, bookId, isStudent, profile?.linkedId]);

  const states = useMemo<StudentTermState[]>(() => {
    if (!settings) return [];
    const all = evaluateTerm({
      settings,
      students: pool,
      attendance,
      sessionsPlanned,
      coursework,
      examResults,
      exam,
    });
    const filtered = all.filter((s) =>
      eligFilter === 'all' ? true : eligFilter === 'eligible' ? s.eligible : !s.eligible,
    );
    const sorted = [...filtered];
    if (sortBy === 'name') sorted.sort((a, b) => a.student.name.localeCompare(b.student.name, 'ar'));
    if (sortBy === 'exam') sorted.sort((a, b) => (b.examPercent ?? -1) - (a.examPercent ?? -1));
    if (sortBy === 'attendance') sorted.sort((a, b) => b.attendancePercent - a.attendancePercent);
    return sorted;
  }, [settings, pool, attendance, sessionsPlanned, coursework, examResults, exam, sortBy, eligFilter]);

  const selected = states.find((s) => s.student.id === studentId) ?? states[0] ?? null;

  // ---------- مجموعات التقارير (§17.4) ----------
  const months = useMemo(() => noteMonths(notes), [notes]);
  const activeMonth = notesMonth || months[0] || currentMonth();

  // الغياب والنوتة بيتحسبوا على المنتظمين بس — الخريج والمنسحب والمنقطع والمؤجل
  // مالهمش نوتة الشهر ولا غياب بيتابع، ولو دخلوا الأرقام هتطلع نواقص وهمية.
  const activePool = useMemo(
    () => pool.filter((s) => !['graduated', 'withdrawn', 'interrupted', 'postponed'].includes(s.status)),
    [pool],
  );

  // الأهلية والنتائج والتقديرات على اللي لسه في الخدمة بس — نفس قاعدة النوتة والغياب.
  // الخريج والمنسحب والمنقطع والمؤجل مش بيتحسبوا مؤهلين ولا غير مؤهلين.
  const resultStates = useMemo(() => {
    const ids = new Set(activePool.map((s) => s.id));
    return states.filter((s) => ids.has(s.student.id));
  }, [states, activePool]);

  const absenceRows = useMemo(() => {
    if (!settings) return [];
    return recurringAbsence({
      students: activePool,
      attendance,
      settings,
      sessionsPlanned,
    });
  }, [settings, activePool, attendance, sessionsPlanned]);

  const notesReport = useMemo(
    () => notesOverview({ students: activePool, notes, month: activeMonth }),
    [activePool, notes, activeMonth],
  );

  // فلتر تقرير الدارسين: الحالة والخادم والمجموعة والبحث بالاسم أو الكود
  const studentPool = useMemo(() => {
    const qq = q.trim().toLowerCase();
    return students
      .filter((s) => (batchId ? s.batchId === batchId : true))
      .filter((s) => (bookId !== 'all' ? s.khodamBook === books.find((b) => b.id === bookId)?.title : true))
      .filter((s) => (statusFilter === 'all' ? true : s.status === statusFilter))
      .filter((s) => (groupFilter === 'all' ? true : (s.group ?? '') === groupFilter))
      .filter((s) => (servantFilter === 'all' ? true : (s.servantIds ?? []).includes(servantFilter)))
      .filter((s) => (qq ? `${s.name} ${s.code}`.toLowerCase().includes(qq) : true))
      .sort((a, b) => a.name.localeCompare(b.name, 'ar'));
  }, [students, batchId, bookId, books, statusFilter, groupFilter, servantFilter, q]);

  const groupOptions = useMemo(
    () => [...new Set(students.map((s) => (s.group ?? '').trim()).filter(Boolean))].sort(),
    [students],
  );

  const distribution = useMemo(
    () => servantDistribution({ students, servants: staffRows }),
    [students, staffRows],
  );

  const studentWork = useMemo(() => {
    if (!settings || !selected) return null;
    return computeCoursework(settings, coursework.filter((c) => c.studentId === selected.student.id));
  }, [settings, coursework, selected]);

  const studentExam = useMemo(() => {
    if (!selected) return null;
    return computeExamSummary(exam, examResults.filter((r) => r.studentId === selected.student.id));
  }, [exam, examResults, selected]);

  const exportCsv = () => {
    downloadCsv(
      `تقرير-الترم-${termId}.csv`,
      ['الدارس', 'الكود', 'الحضور %', 'أعمال السنة %', 'الامتحان %', 'الأهلية', 'النتيجة'],
      states.map((s) => [
        s.student.name,
        s.student.code,
        s.attendancePercent,
        s.courseworkTotal ?? '',
        s.examPercent ?? '',
        s.eligible ? 'مؤهل' : 'غير مؤهل',
        s.result === 'pass' ? 'ناجح' : s.result === 'fail' ? 'راسب' : 'لسه',
      ]),
    );
  };

  /** تصدير تقرير الدارسين (§17.4). */
  const exportStudentsCsv = (
    pool: Student[],
    batchRows: Batch[],
    servants: { uid: string; name: string }[],
  ) => {
    downloadCsv(
      'تقرير-الدارسين.csv',
      ['الدارس', 'الكود', 'الحالة', 'الدفعة', 'الكتاب', 'المجموعة', 'الخادم', 'الهاتف'],
      pool.map((s) => [
        s.name,
        s.code,
        STUDENT_STATUS_LABEL[s.status] ?? s.status,
        batchRows.find((b) => b.id === s.batchId)?.name ?? '',
        s.khodamBook ?? '',
        s.group ?? '',
        servantNames(s, servants),
        s.phone ?? '',
      ]),
    );
  };

  /** تصدير الغياب المتكرر. */
  const exportAbsenceCsv = () => {
    downloadCsv(
      `الغياب-المتكرر-${termId}.csv`,
      ['الدارس', 'الكود', 'غياب (وحدات)', 'غياب متواصل', 'الحضور %', 'الموقف'],
      absenceRows.map((r) => [
        r.name,
        r.code,
        r.absentUnits,
        r.consecutive,
        r.attendancePercent,
        r.status === 'over' ? 'عدّى الحد' : 'قرب من الحد',
      ]),
    );
  };

  /** تصدير تقرير النوتة للشهر المختار. */
  const exportNotesCsv = () => {
    downloadCsv(
      `النوتة-${activeMonth}.csv`,
      ['الدارس', 'الكود', 'نوتة الشهر', 'معتمد', 'مستني مراجعة', 'التراكمي', 'آخر نوتة', 'الموقف'],
      notesReport.rows.map((r) => [
        r.name,
        r.code,
        r.monthCount,
        r.approvedCount,
        r.pendingCount,
        r.cumulative,
        r.lastDate ?? '',
        r.missing ? 'ناقص' : r.pendingCount > 0 ? 'مستني مراجعة' : 'معتمد',
      ]),
    );
  };

  /** تصدير توزيع الخدام. */
  const exportStaffCsv = () => {
    downloadCsv(
      'الخدام-والتوزيعات.csv',
      ['الخادم', 'الإيميل', 'الدارسين المسندين', 'تكليفات سارية'],
      staffRows.map((x) => [
        x.name,
        x.email,
        students.filter((st) => (st.servantIds ?? []).includes(x.uid)).length,
        dutyRows.filter((d) => d.personUid === x.uid && dutyState(d) === 'active').length,
      ]),
    );
  };

  /** تصدير ملخص الإدارة والطلبات. */
  const exportAdminCsv = () => {
    downloadCsv(
      'الادارة-والطلبات.csv',
      ['البند', 'العدد'],
      [
        ['طلبات تعديل درجات مستنية', pendingMarks],
        ['جداول امتحانات مستنية اعتماد', pendingSchedules],
        ['نتائج ترم مستنية اعتماد', pendingResults],
        ['طلبات تصحيح مفتوحة', corrections.filter((c) => c.state !== 'closed').length],
      ],
    );
  };

  const termName = terms.find((t) => t.id === termId)?.name ?? '—';

  return (
    <>
      <div className="page-head">
        <div>
          <h1>التقارير</h1>
          <p className="sub">{termName} · الأرقام محسوبة من الحضور وأعمال السنة والامتحانات</p>
        </div>
        <div className="acts print-actions">
          <button className="btn btn-outline" onClick={() => window.print()}>
            <Icon name="folder" size={16} /> طباعة
          </button>
          {tab === 'term' && (
            <button className="btn btn-primary" onClick={exportCsv} disabled={states.length === 0}>
              تصدير CSV
            </button>
          )}
          {tab === 'attendance' && (
            <button className="btn btn-primary" onClick={exportAbsenceCsv} disabled={!absenceRows.length}>
              تصدير CSV
            </button>
          )}
          {tab === 'notes' && (
            <button className="btn btn-primary" onClick={exportNotesCsv} disabled={!notesReport.rows.length}>
              تصدير CSV
            </button>
          )}
          {tab === 'staff' && (
            <button className="btn btn-primary" onClick={exportStaffCsv} disabled={!staffRows.length}>
              تصدير CSV
            </button>
          )}
          {tab === 'admin' && (
            <button className="btn btn-primary" onClick={exportAdminCsv}>
              تصدير CSV
            </button>
          )}
          {tab === 'students' && studentView === 'data' && (
            <button
              className="btn btn-primary"
              onClick={() => exportStudentsCsv(studentPool, batches, staffRows)}
              disabled={!studentPool.length}
            >
              تصدير CSV
            </button>
          )}
        </div>
      </div>

      {!isStudent && (
        <div className="tabs print-actions" style={{ marginBottom: 12 }}>
          <button className={tab === 'term' ? 'active' : ''} onClick={() => setTab('term')}>
            تقرير الترم
          </button>
          <button className={tab === 'student' ? 'active' : ''} onClick={() => setTab('student')}>
            كشف دارس
          </button>
          <button className={tab === 'students' ? 'active' : ''} onClick={() => setTab('students')}>
            الدارسين
          </button>
          <button className={tab === 'attendance' ? 'active' : ''} onClick={() => setTab('attendance')}>
            الحضور والغياب
          </button>
          <button className={tab === 'notes' ? 'active' : ''} onClick={() => setTab('notes')}>
            النوتة الروحية
          </button>
          <button className={tab === 'exams' ? 'active' : ''} onClick={() => setTab('exams')}>
            الامتحانات
          </button>
          <button className={tab === 'results' ? 'active' : ''} onClick={() => setTab('results')}>
            النتائج
          </button>
          <button className={tab === 'staff' ? 'active' : ''} onClick={() => setTab('staff')}>
            الخدام والتكليفات
          </button>
          <button className={tab === 'admin' ? 'active' : ''} onClick={() => setTab('admin')}>
            الإدارة والطلبات
          </button>
          <button className={tab === 'archive' ? 'active' : ''} onClick={() => setTab('archive')}>
            الأرشيف
          </button>
        </div>
      )}

      {!isStudent && (tab === 'term' || tab === 'student' || tab === 'students') && (
        <div className="toolbar print-actions">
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
            <select className="filter-select" value={bookId} onChange={(e) => setBookId(e.target.value)} aria-label="الكتاب">
              <option value="all">كل الكتب</option>
              {books.map((b) => (
                <option key={b.id} value={b.id}>{b.title}</option>
              ))}
            </select>
            {tab === 'term' && (
              <>
                <select
                  className="filter-select"
                  value={sortBy}
                  onChange={(e) => setSortBy(e.target.value as 'name' | 'exam' | 'attendance')}
                  aria-label="الترتيب"
                >
                  <option value="name">ترتيب بالاسم</option>
                  <option value="exam">الأعلى مجموع امتحان</option>
                  <option value="attendance">الأعلى حضور</option>
                </select>
                <select
                  className="filter-select"
                  value={eligFilter}
                  onChange={(e) => setEligFilter(e.target.value as 'all' | 'eligible' | 'not')}
                  aria-label="الأهلية"
                >
                  <option value="all">كل الدارسين</option>
                  <option value="eligible">مؤهل بس</option>
                  <option value="not">غير مؤهل بس</option>
                </select>
              </>
            )}
          </div>
        </div>
      )}

      {error && <div className="danger-msg">{error}</div>}
      {loading && (
        <div className="loading-state-box">
          <div className="state-box-icon"><Icon name="clock" size={28} /></div>
          <p>جاري التجميع…</p>
        </div>
      )}

      {!loading && tab === 'term' && (
        <div className="card print-area">
          <div className="print-head">
            <div className="print-church">{churchName}</div>
            <div className="print-title">
              كشف الترم — {termName}
              {bookId !== 'all' ? ` — ${books.find((b) => b.id === bookId)?.title ?? ''}` : ''}
              {!isStudent ? ` — ${batches.find((b) => b.id === batchId)?.name ?? ''}` : ''}
            </div>
          </div>
          <div className="card-title">
            <Icon name="chart" />
            تقرير الترم — {pool.length} دارس
          </div>
          <div className="gold-line" />
          <div className="table-wrap">
            <table className="cw-table">
              <thead>
                <tr>
                  <th>الدارس</th>
                  <th>الحضور</th>
                  <th>أعمال السنة</th>
                  <th>الامتحان</th>
                  <th>الأهلية</th>
                  <th>النتيجة</th>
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
                    <td data-label="أعمال السنة">{s.courseworkTotal === null ? '—' : `${s.courseworkTotal}٪`}</td>
                    <td data-label="الامتحان">{s.examPercent === null ? '—' : `${s.examPercent}٪`}</td>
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
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <div className="print-sign">
            <span>التاريخ: {new Date().toLocaleDateString('ar-EG')}</span>
            <span>أعدّه: {profile?.name || profile?.email || '—'}</span>
            <span>توقيع أمين الخدمة: ....................</span>
            <span>توقيع الأب الكاهن: ....................</span>
          </div>
        </div>
      )}

      {!loading && tab === 'student' && (
        <>
          {!isStudent && (
            <div className="toolbar print-actions">
              <div className="toolbar-filters">
                <label className="lbl" htmlFor="student">الدارس</label>
                <select
                  id="student"
                  className="filter-select"
                  value={selected?.student.id ?? ''}
                  onChange={(e) => setStudentId(e.target.value)}
                >
                  {states.map((s) => (
                    <option key={s.student.id} value={s.student.id}>{s.student.name}</option>
                  ))}
                </select>
              </div>
            </div>
          )}

          {selected && (
            <div className="card print-area">
              <div className="print-head">
                <div className="print-church">{churchName}</div>
                <div className="print-title">كشف دارس — {selected.student.name} — {termName}</div>
              </div>
              <div className="card-title">
                <Icon name="user" />
                كشف دارس — {selected.student.name}
              </div>
              <div className="gold-line" />
              <div className="kv">
                <span className="k">الكود</span>
                <span className="v">{selected.student.code}</span>
                <span className="k">الترم</span>
                <span className="v">{termName}</span>
                <span className="k">الحضور</span>
                <span className="v">{selected.attendancePercent}٪</span>
                <span className="k">أعمال السنة</span>
                <span className="v">{selected.courseworkTotal === null ? '—' : `${selected.courseworkTotal}٪`}</span>
                <span className="k">الامتحان</span>
                <span className="v">{selected.examPercent === null ? '—' : `${selected.examPercent}٪`}</span>
                <span className="k">الأهلية</span>
                <span className="v">{selected.eligible ? 'مؤهل' : `غير مؤهل — ${selected.reasons.join(' · ')}`}</span>
                <span className="k">النتيجة</span>
                <span className="v">
                  {selected.result === 'pass' ? 'ناجح' : selected.result === 'fail' ? 'راسب' : 'لسه'}
                </span>
              </div>

              {studentWork && studentWork.entered > 0 && (
                <>
                  <div className="block-head"><h3>أعمال السنة</h3></div>
                  <div className="lines">
                    {studentWork.components.map((c) => (
                      <div className="line" key={c.key}>
                        <span>{c.label} ({c.weightPercent}٪)</span>
                        <b>{c.score === null ? '—' : `${c.score} من ${c.maxScore}`}</b>
                      </div>
                    ))}
                    <div className="line">
                      <span>المجموع بعد البونص/الخصم</span>
                      <b>{studentWork.final}٪</b>
                    </div>
                  </div>
                </>
              )}

              {studentExam && studentExam.entered > 0 && (
                <>
                  <div className="block-head"><h3>درجات الامتحانات</h3></div>
                  <div className="lines">
                    {studentExam.rows.map((r) => (
                      <div className="line" key={r.key}>
                        <span>{r.label}</span>
                        <b>{r.mark === null ? '—' : `${r.mark} من ${r.maxScore}`}</b>
                      </div>
                    ))}
                    <div className="line">
                      <span>مجموع الامتحان</span>
                      <b>{studentExam.obtained} من {studentExam.available} — {studentExam.percent}٪</b>
                    </div>
                  </div>
                </>
              )}

              <div className="print-sign">
                <span>التاريخ: {new Date().toLocaleDateString('ar-EG')}</span>
            <span>أعدّه: {profile?.name || profile?.email || '—'}</span>
                <span>توقيع أمين الخدمة: ....................</span>
                <span>توقيع الأب الكاهن: ....................</span>
              </div>
            </div>
          )}
        </>
      )}
      {!loading && tab === 'students' && (
        <>
          <div className="toolbar print-actions">
            <div className="toolbar-filters">
              <input
                className="filter-select"
                type="search"
                placeholder="بحث بالاسم أو الكود"
                value={q}
                onChange={(e) => setQ(e.target.value)}
                aria-label="بحث"
              />
              <select
                className="filter-select"
                value={statusFilter}
                onChange={(e) => setStatusFilter(e.target.value)}
                aria-label="الحالة"
              >
                <option value="all">كل الحالات</option>
                {Object.entries(STUDENT_STATUS_LABEL).map(([k, v]) => (
                  <option key={k} value={k}>{v}</option>
                ))}
              </select>
              <select
                className="filter-select"
                value={groupFilter}
                onChange={(e) => setGroupFilter(e.target.value)}
                aria-label="المجموعة"
              >
                <option value="all">كل المجموعات</option>
                {groupOptions.map((g) => (
                  <option key={g} value={g}>{g}</option>
                ))}
              </select>
              <select
                className="filter-select"
                value={servantFilter}
                onChange={(e) => setServantFilter(e.target.value)}
                aria-label="الخادم"
              >
                <option value="all">كل الخدام</option>
                {staffRows.map((x) => (
                  <option key={x.uid} value={x.uid}>{x.name}</option>
                ))}
              </select>
            </div>
          </div>

          <div className="tabs print-actions" style={{ marginBottom: 12 }}>
            {([
              ['data', 'بيانات الدارسين'],
              ['status', 'الحالات'],
              ['batches', 'الدفعات'],
              ['books', 'الكتب'],
              ['groups', 'المجموعات'],
            ] as const).map(([key, label]) => (
              <button
                key={key}
                className={studentView === key ? 'active' : ''}
                onClick={() => setStudentView(key)}
              >
                {label}
              </button>
            ))}
          </div>

          <div className="card print-area">
            <div className="print-head">
              <div className="print-church">{churchName}</div>
              <div className="print-title">تقرير الدارسين — {studentPool.length} دارس</div>
            </div>
            <div className="card-title">
              <Icon name="users" /> الدارسين — {studentPool.length}
            </div>
            <div className="gold-line" />
            <p className="card-note">
              الفلتر على الدفعة والكتاب من فوق، والحالة والخادم والمجموعة من الشريط ده. الأرقام كلها
              من ملفات الدارسين زي ما هي.
            </p>

            {studentView === 'data' && (
              <div className="table-wrap">
                <table>
                  <thead>
                    <tr>
                      <th>الدارس</th><th>الكود</th><th>الحالة</th><th>الدفعة</th>
                      <th>الكتاب</th><th>المجموعة</th><th>الخادم</th><th>الهاتف</th>
                    </tr>
                  </thead>
                  <tbody>
                    {studentPool.map((s) => (
                      <tr key={s.id}>
                        <td data-label="الدارس">{s.name}</td>
                        <td data-label="الكود" className="cw-code">{s.code}</td>
                        <td data-label="الحالة">{STUDENT_STATUS_LABEL[s.status] ?? s.status}</td>
                        <td data-label="الدفعة">{batches.find((b) => b.id === s.batchId)?.name ?? '—'}</td>
                        <td data-label="الكتاب">{s.khodamBook || '—'}</td>
                        <td data-label="المجموعة">{s.group || '—'}</td>
                        <td data-label="الخادم">{servantNames(s, staffRows)}</td>
                        <td data-label="الهاتف" dir="ltr">{s.phone || '—'}</td>
                      </tr>
                    ))}
                    {!studentPool.length && <tr><td colSpan={8}>مفيش دارسين مطابقين للفلتر.</td></tr>}
                  </tbody>
                </table>
              </div>
            )}

            {studentView !== 'data' && (
              <div className="table-wrap">
                <table>
                  <thead>
                    <tr>
                      <th>{studentView === 'status' ? 'الحالة' : studentView === 'batches' ? 'الدفعة' : studentView === 'books' ? 'الكتاب' : 'المجموعة'}</th>
                      <th>عدد الدارسين</th>
                      <th>النسبة</th>
                    </tr>
                  </thead>
                  <tbody>
                    {(studentView === 'status'
                      ? countBy(studentPool, (s) => STUDENT_STATUS_LABEL[s.status] ?? s.status)
                      : studentView === 'batches'
                        ? countBy(studentPool, (s) => batches.find((b) => b.id === s.batchId)?.name)
                        : studentView === 'books'
                          ? countBy(studentPool, (s) => s.khodamBook)
                          : countBy(studentPool, (s) => s.group)
                    ).map((row) => (
                      <tr key={row.label}>
                        <td data-label="التجميع">{row.label}</td>
                        <td data-label="عدد الدارسين">{row.count}</td>
                        <td data-label="النسبة">
                          {studentPool.length ? `${Math.round((row.count / studentPool.length) * 100)}٪` : '—'}
                        </td>
                      </tr>
                    ))}
                    {!studentPool.length && <tr><td colSpan={3}>مفيش دارسين مطابقين للفلتر.</td></tr>}
                  </tbody>
                </table>
              </div>
            )}

            <div className="print-sign">
              <span>التاريخ: {new Date().toLocaleDateString('ar-EG')}</span>
              <span>أعدّه: {profile?.name || profile?.email || '—'}</span>
            </div>
          </div>
        </>
      )}

      {!loading && tab === 'attendance' && (
        <div className="card print-area">
          <div className="print-head">
            <div className="print-church">{churchName}</div>
            <div className="print-title">الحضور والغياب — {termName}</div>
          </div>
          <div className="card-title">
            <Icon name="clock" /> الحضور والغياب — {pool.length} دارس
          </div>
          <div className="gold-line" />
          <p className="card-note">
            الحدود من الإعدادات: غياب متقطع {settings?.absenceLimits.scattered} وحدة، وغياب متواصل{' '}
            {settings?.absenceLimits.consecutive} محاضرات. اللي عدّى الحد أو قرّب منه بيتعرض هنا، الأخطر الأول.
          </p>
          <div className="lines">
            <div className="line">
              <span>عدّوا حد الغياب</span>
              <b>{absenceRows.filter((r) => r.status === 'over').length}</b>
            </div>
            <div className="line">
              <span>قربوا من الحد</span>
              <b>{absenceRows.filter((r) => r.status === 'warning').length}</b>
            </div>
          </div>
          <div className="table-wrap" style={{ marginTop: 12 }}>
            <table>
              <thead>
                <tr>
                  <th>الدارس</th>
                  <th>الكود</th>
                  <th>غياب (وحدات)</th>
                  <th>غياب متواصل</th>
                  <th>الحضور</th>
                  <th>الموقف</th>
                </tr>
              </thead>
              <tbody>
                {absenceRows.map((r) => (
                  <tr key={r.studentId}>
                    <td data-label="الدارس">{r.name}</td>
                    <td data-label="الكود" className="cw-code">{r.code}</td>
                    <td data-label="غياب (وحدات)">{r.absentUnits}</td>
                    <td data-label="غياب متواصل">{r.consecutive}</td>
                    <td data-label="الحضور">{r.attendancePercent}٪</td>
                    <td data-label="الموقف">
                      <span className={`badge ${r.status === 'over' ? 'badge-danger' : 'badge-warning'}`}>
                        {r.status === 'over' ? 'عدّى الحد' : 'قرب من الحد'}
                      </span>
                    </td>
                  </tr>
                ))}
                {!absenceRows.length && (
                  <tr><td colSpan={6}>مفيش حد عدّى الحد أو قرّب منه.</td></tr>
                )}
              </tbody>
            </table>
          </div>
          <div className="print-sign">
            <span>التاريخ: {new Date().toLocaleDateString('ar-EG')}</span>
            <span>أعدّه: {profile?.name || profile?.email || '—'}</span>
          </div>
        </div>
      )}

      {!loading && tab === 'notes' && (
        <>
          <div className="toolbar print-actions">
            <div className="toolbar-filters">
              <label className="lbl" htmlFor="note-month">الشهر</label>
              <select
                id="note-month"
                className="filter-select"
                value={activeMonth}
                onChange={(e) => setNotesMonth(e.target.value)}
              >
                {(months.includes(activeMonth) ? months : [activeMonth, ...months]).map((m) => (
                  <option key={m} value={m}>{m}</option>
                ))}
              </select>
            </div>
          </div>
          <div className="card print-area">
            <div className="print-head">
              <div className="print-church">{churchName}</div>
              <div className="print-title">النوتة الروحية — {activeMonth}</div>
            </div>
            <div className="card-title">
              <Icon name="book" /> النوتة الروحية — {activeMonth}
            </div>
            <div className="gold-line" />
            <p className="card-note">
              العدّادات والجدول اللي تحت على شهر واحد بس: <b>{activeMonth}</b>. الشهرية: نوتة الشهر
              المختار. التراكمية: كل نوتة الدارس المسجلة على كل الشهور. الناقص: دارس مفيهوش نوتة الشهر
              المختار (المسودة مش محسوبة). الحساب على المنتظمين والمستمعين بس ({activePool.length} دارس)،
              فالخريج والمنسحب والمنقطع مش في النواقص.
            </p>
            <div className="lines">
              <div className="line">
                <span>مستنية مراجعة — {activeMonth}</span><b>{notesReport.pendingReview}</b>
              </div>
              <div className="line">
                <span>اتعتمدت — {activeMonth}</span><b>{notesReport.approved}</b>
              </div>
              <div className="line">
                <span>دارسين نوتتهم ناقصة — {activeMonth}</span><b>{notesReport.missingCount}</b>
              </div>
            </div>
            <div className="table-wrap" style={{ marginTop: 12 }}>
              <table>
                <thead>
                  <tr>
                    <th>الدارس</th>
                    <th>الكود</th>
                    <th>نوتة الشهر</th>
                    <th>معتمد</th>
                    <th>مستني مراجعة</th>
                    <th>التراكمي</th>
                    <th>آخر نوتة</th>
                    <th>الموقف</th>
                  </tr>
                </thead>
                <tbody>
                  {notesReport.rows.map((r) => (
                    <tr key={r.studentId}>
                      <td data-label="الدارس">{r.name}</td>
                      <td data-label="الكود" className="cw-code">{r.code}</td>
                      <td data-label="نوتة الشهر">{r.monthCount}</td>
                      <td data-label="معتمد">{r.approvedCount}</td>
                      <td data-label="مستني مراجعة">{r.pendingCount}</td>
                      <td data-label="التراكمي">{r.cumulative}</td>
                      <td data-label="آخر نوتة">{r.lastDate ?? '—'}</td>
                      <td data-label="الموقف">
                        <span
                          className={`badge ${
                            r.missing ? 'badge-danger' : r.pendingCount > 0 ? 'badge-warning' : 'badge-success'
                          }`}
                        >
                          {r.missing ? 'ناقص' : r.pendingCount > 0 ? 'مستني مراجعة' : 'معتمد'}
                        </span>
                      </td>
                    </tr>
                  ))}
                  {!notesReport.rows.length && (
                    <tr><td colSpan={8}>مفيش دارسين في الفلتر الحالي.</td></tr>
                  )}
                </tbody>
              </table>
            </div>
            <div className="print-sign">
              <span>التاريخ: {new Date().toLocaleDateString('ar-EG')}</span>
              <span>أعدّه: {profile?.name || profile?.email || '—'}</span>
            </div>
          </div>
        </>
      )}

      {!loading && tab === 'exams' && (
        <>
          <div className="tabs print-actions" style={{ marginBottom: 12 }}>
            {([
              ['schedule', 'الجداول'],
              ['marks', 'درجات المواد'],
              ['makeup', 'التخلفات'],
            ] as const).map(([key, label]) => (
              <button
                key={key}
                className={examView === key ? 'active' : ''}
                onClick={() => setExamView(key)}
              >
                {label}
              </button>
            ))}
          </div>

          <div className="card print-area">
            <div className="print-head">
              <div className="print-church">{churchName}</div>
              <div className="print-title">
                الامتحانات — {termName} —{' '}
                {examView === 'schedule' ? 'الجداول' : examView === 'marks' ? 'درجات المواد' : 'التخلفات'}
              </div>
            </div>
            <div className="card-title">
              <Icon name="clipboard" />{' '}
              {examView === 'schedule'
                ? `الجداول — ${schedules.filter((x) => x.status === 'approved').length} معتمد`
                : examView === 'marks'
                  ? `درجات المواد — ${states.length} دارس`
                  : `التخلفات — ${sittings.length} جلسة`}
            </div>
            <div className="gold-line" />

            {examView === 'schedule' && (
              <>
                <p className="card-note">
                  الجداول المعتمدة بس هي اللي بتظهر للدارسين. أي تعديل بعد الاعتماد بيبقى نسخة جديدة باعتماد جديد.
                </p>
                {schedules.filter((x) => x.status === 'approved').map((doc) => (
                  <div key={doc.id} style={{ marginBottom: 14 }}>
                    <div className="block-head">
                      <h3>
                        {books.find((b) => b.id === doc.bookId)?.title ?? doc.bookId} — نسخة {doc.version}
                        {doc.approvedByName ? ` · اعتمدها ${doc.approvedByName}` : ''}
                      </h3>
                    </div>
                    <div className="table-wrap">
                      <table>
                        <thead>
                          <tr><th>اليوم</th><th>المادة</th><th>الوقت</th><th>ملاحظة</th></tr>
                        </thead>
                        <tbody>
                          {doc.days.flatMap((day) =>
                            day.sittings.map((sit, i) => (
                              <tr key={`${doc.id}_${day.date}_${sit.subjectKey}_${i}`}>
                                <td data-label="اليوم">{day.date}</td>
                                <td data-label="المادة">{sit.subjectLabel}</td>
                                <td data-label="الوقت">{sit.time}</td>
                                <td data-label="ملاحظة">{sit.note ?? '—'}</td>
                              </tr>
                            )),
                          )}
                        </tbody>
                      </table>
                    </div>
                  </div>
                ))}
                {!schedules.filter((x) => x.status === 'approved').length && (
                  <p className="card-note">مفيش جدول معتمد للترم ده لسه.</p>
                )}
              </>
            )}

            {examView === 'marks' && (
              <div className="table-wrap">
                <table>
                  <thead>
                    <tr>
                      <th>الدارس</th>
                      {(exam?.subjects ?? []).map((sub) => (
                        <th key={sub.key}>{sub.label}</th>
                      ))}
                      <th>المجموع</th>
                    </tr>
                  </thead>
                  <tbody>
                    {states.map((st) => (
                      <tr key={st.student.id}>
                        <td data-label="الدارس">{st.student.name}</td>
                        {(exam?.subjects ?? []).map((sub) => {
                          const row = examResults.find(
                            (r) => r.studentId === st.student.id && r.subjectKey === sub.key,
                          );
                          return (
                            <td key={sub.key} data-label={sub.label}>
                              {row ? `${row.mark} / ${sub.maxScore}` : '—'}
                            </td>
                          );
                        })}
                        <td data-label="المجموع">
                          {st.examPercent === null ? '—' : `${st.examPercent}٪`}
                        </td>
                      </tr>
                    ))}
                    {!states.length && <tr><td colSpan={(exam?.subjects.length ?? 0) + 2}>مفيش دارسين.</td></tr>}
                  </tbody>
                </table>
              </div>
            )}

            {examView === 'makeup' && (
              <div className="table-wrap">
                <table>
                  <thead>
                    <tr><th>الجلسة</th><th>الدارس</th><th>المادة</th><th>قبل</th><th>بعد</th><th>من</th></tr>
                  </thead>
                  <tbody>
                    {makeupRows.map((r) => (
                      <tr key={r.id}>
                        <td data-label="الجلسة">{sittings.find((x) => x.id === r.sittingId)?.date ?? r.sittingId}</td>
                        <td data-label="الدارس">{r.studentName}</td>
                        <td data-label="المادة">{r.subjectLabel}</td>
                        <td data-label="قبل">{r.originalMark === null ? 'غايب' : r.originalMark}</td>
                        <td data-label="بعد">{r.mark}</td>
                        <td data-label="من">{r.maxScore}</td>
                      </tr>
                    ))}
                    {!makeupRows.length && <tr><td colSpan={6}>مفيش امتحانات تخلفات مسجلة للترم ده.</td></tr>}
                  </tbody>
                </table>
              </div>
            )}

            <div className="print-sign">
              <span>التاريخ: {new Date().toLocaleDateString('ar-EG')}</span>
              <span>أعدّه: {profile?.name || profile?.email || '—'}</span>
            </div>
          </div>
        </>
      )}

      {!loading && tab === 'results' && (
        <>
          <div className="tabs print-actions" style={{ marginBottom: 12 }}>
            {([
              ['eligibility', 'الأهلية'],
              ['passFail', 'النجاح والرسوب'],
              ['grades', 'التقديرات'],
              ['graduation', 'التخرج'],
              ['retake', 'الإعادة والاستكمال'],
            ] as const).map(([key, label]) => (
              <button
                key={key}
                className={resultView === key ? 'active' : ''}
                onClick={() => setResultView(key)}
              >
                {label}
              </button>
            ))}
          </div>

          <div className="card print-area">
            <div className="print-head">
              <div className="print-church">{churchName}</div>
              <div className="print-title">النتائج — {termName}</div>
            </div>
            <div className="card-title">
              <Icon name="chart" />{' '}
              {resultView === 'eligibility'
                ? 'الأهلية'
                : resultView === 'passFail'
                  ? 'النجاح والرسوب'
                  : resultView === 'grades'
                    ? 'التقديرات'
                    : resultView === 'retake'
                      ? 'الإعادة والاستكمال'
                      : 'التخرج'}
            </div>
            <div className="gold-line" />
            <p className="card-note">
              الأرقام محسوبة من نفس محرّك الأهلية والنتيجة اللي الشاشات بتستخدمه — مش مدخلة يدوي.
              {resultView !== 'graduation' && (
                <>
                  {' '}الحساب على المنتظمين والمستمعين بس ({resultStates.length} دارس)؛ الخريج والمنسحب
                  والمنقطع والمؤجل مش محسوبين.
                </>
              )}
              {resultView === 'retake' && (
                <>
                  {' '}الإعادة: محاولة الدارس رقمها أكبر من ١ أو حالتها إعادة. الاستكمال: مواد لسه محتاجة
                  درجة تخلف عند دارس عنده درجة مرصودة على الأقل — اللي لسه ما اترصدلهوش حاجة مش محسوب.
                </>
              )}
            </p>

            {resultView === 'eligibility' && (
              <>
                <div className="lines">
                  <div className="line">
                    <span>مؤهلين</span><b>{resultStates.filter((x) => x.eligible).length}</b>
                  </div>
                  <div className="line">
                    <span>غير مؤهلين</span><b>{resultStates.filter((x) => !x.eligible).length}</b>
                  </div>
                </div>
                <div className="table-wrap" style={{ marginTop: 12 }}>
                  <table>
                    <thead><tr><th>الدارس</th><th>الحضور</th><th>أعمال السنة</th><th>الأهلية</th><th>الأسباب</th></tr></thead>
                    <tbody>
                      {resultStates.filter((x) => !x.eligible).map((x) => (
                        <tr key={x.student.id}>
                          <td data-label="الدارس">{x.student.name}</td>
                          <td data-label="الحضور">{x.attendancePercent}٪</td>
                          <td data-label="أعمال السنة">{x.courseworkTotal === null ? '—' : `${x.courseworkTotal}٪`}</td>
                          <td data-label="الأهلية"><span className="badge badge-danger">غير مؤهل</span></td>
                          <td data-label="الأسباب">{x.reasons.join(' · ') || '—'}</td>
                        </tr>
                      ))}
                      {!resultStates.filter((x) => !x.eligible).length && (
                        <tr><td colSpan={5}>كل الدارسين مؤهلين.</td></tr>
                      )}
                    </tbody>
                  </table>
                </div>
              </>
            )}

            {resultView === 'passFail' && (
              <>
                <div className="lines">
                  <div className="line"><span>ناجحين</span><b>{resultStates.filter((x) => x.result === 'pass').length}</b></div>
                  <div className="line"><span>راسبين</span><b>{resultStates.filter((x) => x.result === 'fail').length}</b></div>
                  <div className="line"><span>لسه</span><b>{resultStates.filter((x) => x.result === 'pending').length}</b></div>
                </div>
                <div className="table-wrap" style={{ marginTop: 12 }}>
                  <table>
                    <thead><tr><th>الدارس</th><th>الامتحان</th><th>النتيجة</th></tr></thead>
                    <tbody>
                      {resultStates.map((x) => (
                        <tr key={x.student.id}>
                          <td data-label="الدارس">{x.student.name}</td>
                          <td data-label="الامتحان">{x.examPercent === null ? '—' : `${x.examPercent}٪`}</td>
                          <td data-label="النتيجة">
                            <span
                              className={`badge ${
                                x.result === 'pass' ? 'badge-success' : x.result === 'fail' ? 'badge-danger' : 'badge-warning'
                              }`}
                            >
                              {x.result === 'pass' ? 'ناجح' : x.result === 'fail' ? 'راسب' : 'لسه'}
                            </span>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </>
            )}

            {resultView === 'grades' && (
              <div className="table-wrap">
                <table>
                  <thead><tr><th>الدارس</th><th>نسبة الامتحان</th><th>التقدير</th></tr></thead>
                  <tbody>
                    {resultStates.map((x) => {
                      const band = gradeFor(x.examPercent, gradeSettings);
                      return (
                        <tr key={x.student.id}>
                          <td data-label="الدارس">{x.student.name}</td>
                          <td data-label="نسبة الامتحان">{x.examPercent === null ? '—' : `${x.examPercent}٪`}</td>
                          <td data-label="التقدير">
                            <span className="badge badge-info">{band ? band.label : PENDING_GRADE_LABEL}</span>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}

            {resultView === 'graduation' && (
              <div className="table-wrap">
                <table>
                  <thead><tr><th>الدارس</th><th>الكود</th><th>الكتب</th><th>اعتمده</th></tr></thead>
                  <tbody>
                    {graduations.map((g) => (
                      <tr key={g.id}>
                        <td data-label="الدارس">{g.studentName}</td>
                        <td data-label="الكود" className="cw-code">{g.studentCode}</td>
                        <td data-label="الكتب">{g.booksPassed} من {g.booksRequired}</td>
                        <td data-label="اعتمده">{g.approvedByName}</td>
                      </tr>
                    ))}
                    {!graduations.length && <tr><td colSpan={4}>مفيش تخرج مسجل.</td></tr>}
                  </tbody>
                </table>
              </div>
            )}


            {resultView === 'retake' && (() => {
              // الاستكمال بيتحسب للدارس اللي عنده درجة مرصودة على الأقل؛
              // اللي لسه ما اترصدلهوش حاجة مش "محتاج تخلف"، ده لسه ما اتقيّمش.
              const graded = new Set(examResults.map((r) => r.studentId));
              const needs = makeupNeeds(
                resultStates.filter((x) => graded.has(x.student.id)).map((x) => ({ id: x.student.id, name: x.student.name })),
                examResults,
                exam,
              );
              const doneKeys = new Set(makeupRows.map((r) => `${r.studentId}|${r.subjectKey}`));
              const pendingNeeds = needs.filter((n) => !doneKeys.has(`${n.studentId}|${n.subjectKey}`));
              const attemptOf = (studentId: string) =>
                attempts.find((a) => a.studentId === studentId) ?? null;
              const rows = resultStates
                .map((x) => {
                  const att = attemptOf(x.student.id);
                  const myNeeds = needs.filter((n) => n.studentId === x.student.id);
                  const myPending = pendingNeeds.filter((n) => n.studentId === x.student.id);
                  return { st: x, att, needs: myNeeds, pending: myPending };
                })
                .filter((r) => (r.att && (r.att.sequence > 1 || r.att.status !== 'active')) || r.needs.length > 0);
              const repeating = rows.filter((r) => r.att?.status === 'repeating' || (r.att?.sequence ?? 1) > 1).length;
              return (
                <>
                  <div className="lines">
                    <div className="line"><span>دارسين في إعادة</span><b>{repeating}</b></div>
                    <div className="line"><span>مواد محتاجة تخلف</span><b>{pendingNeeds.length}</b></div>
                    <div className="line"><span>درجات تخلف اتسجلت</span><b>{makeupRows.length}</b></div>
                  </div>
                  <div className="table-wrap" style={{ marginTop: 12 }}>
                    <table>
                      <thead><tr><th>الدارس</th><th>المحاولة</th><th>حالة المحاولة</th><th>مواد محتاجة تخلف</th><th>تخلف اتسجل</th><th>الموقف</th></tr></thead>
                      <tbody>
                        {rows.map((r) => (
                          <tr key={r.st.student.id}>
                            <td data-label="الدارس">{r.st.student.name}</td>
                            <td data-label="المحاولة">{r.att ? r.att.sequence : '—'}</td>
                            <td data-label="حالة المحاولة">
                              {r.att
                                ? r.att.status === 'repeating'
                                  ? 'إعادة'
                                  : r.att.status === 'completed'
                                    ? 'خلص المحاولة'
                                    : r.att.status === 'withdrawn'
                                      ? 'منسحب'
                                      : 'جارٍ'
                                : '—'}
                            </td>
                            <td data-label="مواد محتاجة تخلف">
                              {r.pending.length ? r.pending.map((n) => n.subjectLabel).join(' · ') : '—'}
                            </td>
                            <td data-label="تخلف اتسجل">{r.needs.length - r.pending.length || 0}</td>
                            <td data-label="الموقف">
                              <span
                                className={`badge ${
                                  r.pending.length ? 'badge-danger' : r.att?.status === 'repeating' ? 'badge-warning' : 'badge-success'
                                }`}
                              >
                                {r.pending.length ? 'محتاج استكمال' : r.att?.status === 'repeating' ? 'بيعيد' : 'خلص'}
                              </span>
                            </td>
                          </tr>
                        ))}
                        {!rows.length && <tr><td colSpan={6}>مفيش إعادة ولا استكمال في الترم ده.</td></tr>}
                      </tbody>
                    </table>
                  </div>
                </>
              );
            })()}
            <div className="print-sign">
              <span>التاريخ: {new Date().toLocaleDateString('ar-EG')}</span>
              <span>أعدّه: {profile?.name || profile?.email || '—'}</span>
            </div>
          </div>
        </>
      )}

      {!loading && tab === 'staff' && (
        <div className="card">
          <div className="card-title">
            <Icon name="users" /> الخدام والتكليفات — {staffRows.length} خادم
          </div>
          <div className="gold-line" />
          <div className="lines">
            <div className="line">
              <span>دارسين مالهمش خادم مسند</span>
              <b>{distribution.unassigned.length}</b>
            </div>
            {distribution.rows.slice(0, 6).map((r) => (
              <div className="line" key={r.uid}>
                <span>{r.name}</span>
                <b>{r.count} دارس</b>
              </div>
            ))}
          </div>
          {distribution.unassigned.length > 0 && (
            <p className="card-note">
              بدون خادم: {distribution.unassigned.map((u) => u.name).join(' · ')}
            </p>
          )}
          <div className="table-wrap" style={{ marginTop: 12 }}>
            <table>
              <thead>
                <tr><th>الخادم</th><th>الإيميل</th><th>الدارسين المسندين</th><th>تكليفات سارية</th></tr>
              </thead>
              <tbody>
                {staffRows.map((x) => (
                  <tr key={x.uid}>
                    <td data-label="الخادم">{x.name}</td>
                    <td data-label="الإيميل">{x.email}</td>
                    <td data-label="الدارسين المسندين">
                      {students.filter((st) => (st.servantIds ?? []).includes(x.uid)).length}
                    </td>
                    <td data-label="تكليفات سارية">
                      {dutyRows.filter((d) => d.personUid === x.uid && dutyState(d) === 'active').length}
                    </td>
                  </tr>
                ))}
                {!staffRows.length && (
                  <tr><td colSpan={4}>مفيش خدام مسجلين.</td></tr>
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {!loading && tab === 'admin' && (
        <div className="card">
          <div className="card-title">
            <Icon name="clipboard" /> الإدارة والطلبات
          </div>
          <div className="gold-line" />
          <div className="lines">
            <div className="line"><span>طلبات تعديل درجات مستنية</span><b>{pendingMarks}</b></div>
            <div className="line"><span>جداول امتحانات مستنية اعتماد</span><b>{pendingSchedules}</b></div>
            <div className="line"><span>نتائج ترم مستنية اعتماد</span><b>{pendingResults}</b></div>
            <div className="line">
              <span>طلبات تصحيح مفتوحة</span>
              <b>{corrections.filter((c) => c.state !== 'closed').length}</b>
            </div>
          </div>
          <div className="table-wrap" style={{ marginTop: 12 }}>
            <table>
              <thead>
                <tr><th>الطلب</th><th>النوع</th><th>الدارس</th><th>الحالة</th></tr>
              </thead>
              <tbody>
                {corrections
                  .filter((c) => c.state !== 'closed')
                  .slice(0, 50)
                  .map((c) => (
                    <tr key={c.id}>
                      <td data-label="الطلب">{c.target}</td>
                      <td data-label="النوع">{CORRECTION_TYPE_LABEL[c.type] ?? c.type}</td>
                      <td data-label="الدارس">{c.studentName ?? '—'}</td>
                      <td data-label="الحالة">{CORRECTION_STATE_LABEL[c.state] ?? c.state}</td>
                    </tr>
                  ))}
                {!corrections.filter((c) => c.state !== 'closed').length && (
                  <tr><td colSpan={4}>مفيش طلبات مفتوحة.</td></tr>
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {!loading && tab === 'archive' && (
        <div className="card">
          <div className="card-title">
            <Icon name="folder" /> الأرشيف
          </div>
          <div className="gold-line" />
          <p className="card-note">الدارسين اللي ملفهم اتقفل أو اتخرج — السجلات بتفضل قابلة للرجوع.</p>
          <div className="table-wrap">
            <table>
              <thead>
                <tr><th>الدارس</th><th>الكود</th><th>الحالة</th><th>الدفعة</th></tr>
              </thead>
              <tbody>
                {students
                  .filter((st) => ['graduated', 'withdrawn', 'interrupted'].includes(st.status))
                  .map((st) => (
                    <tr key={st.id}>
                      <td data-label="الدارس">{st.name}</td>
                      <td data-label="الكود">{st.code}</td>
                      <td data-label="الحالة">{st.status}</td>
                      <td data-label="الدفعة">{batches.find((b) => b.id === st.batchId)?.name ?? '—'}</td>
                    </tr>
                  ))}
                {!students.filter((st) => ['graduated', 'withdrawn', 'interrupted'].includes(st.status)).length && (
                  <tr><td colSpan={4}>مفيش ملفات في الأرشيف.</td></tr>
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

    </>
  );
}
