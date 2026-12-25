import { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { useAuth } from '../lib/auth';
import { useSettings } from '../lib/settings';
import { listAllAttendance, listBatches, listSessions, listStudents, listTerms } from '../lib/data';
import { listCourseworkForTerm } from '../lib/coursework';
import { listExamResultsForTerm, resolveExamSettings, type ExamResult } from '../lib/exams';
import { evaluateTerm, type StudentTermState } from '../lib/eligibility';
import { keepLatestAttemptRows, loadAttemptIndex } from '../lib/attempts';
import type { CourseworkScore } from '../lib/coursework';
import Icon from '../components/Icon';
import type { AttendanceRecord, Batch, Student, Term } from '../lib/types';

/**
 * النتيجة والأهلية — شاشة بتقرا وبتجمع، ومفيش فيها خانة كتابة واحدة.
 */
export default function TermResult() {
  const { profile } = useAuth();
  const { settings } = useSettings();

  const [terms, setTerms] = useState<Term[]>([]);
  const [termId, setTermId] = useState('');
  const [batches, setBatches] = useState<Batch[]>([]);
  const [batchId, setBatchId] = useState('');
  const [students, setStudents] = useState<Student[]>([]);
  const [attendance, setAttendance] = useState<AttendanceRecord[]>([]);
  const [coursework, setCoursework] = useState<CourseworkScore[]>([]);
  const [examResults, setExamResults] = useState<ExamResult[]>([]);
  const [sessionsPlanned, setSessionsPlanned] = useState(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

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
    ])
      .then(([all, att, work, exams, sessions, index]) => {
        setStudents(all);
        setAttendance(att as unknown as AttendanceRecord[]);
        setCoursework(keepLatestAttemptRows(work, termId, index as Map<string, string>));
        setExamResults(keepLatestAttemptRows(exams, termId, index as Map<string, string>));
        setSessionsPlanned(sessions.length);
      })
      .catch((e: Error) => setError(e.message))
      .finally(() => setLoading(false));
  }, [settings, termId]);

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
    }).sort((a, b) => a.student.name.localeCompare(b.student.name, 'ar'));
  }, [settings, students, attendance, sessionsPlanned, coursework, examResults, exam, batchId, isStudent, profile?.linkedId]);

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
                <col style={{ width: '22%' }} />
                <col style={{ width: '13%' }} />
                <col style={{ width: '13%' }} />
                <col style={{ width: '13%' }} />
                <col style={{ width: '14%' }} />
                <col style={{ width: '13%' }} />
                <col style={{ width: '12%' }} />
              </colgroup>
              <thead>
                <tr>
                  <th>الدارس</th>
                  <th>الحضور</th>
                  <th>أعمال السنة</th>
                  <th>الامتحان</th>
                  <th>الأهلية</th>
                  <th>النتيجة</th>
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
                    <td data-label="السبب" className="reason-line">
                      {s.reasons.length ? s.reasons.join(' · ') : 'مستوفي الشروط'}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <p className="footnote">
            الأهلية = الحضور وأعمال السنة في حدود الإعدادات. النتيجة = درجة الامتحان مقابل نسبة النجاح،
            والأهلية شرط قبلها. الأرقام دي محسوبة، مش مكتوبة.
          </p>
        </div>
      )}
    </>
  );
}
