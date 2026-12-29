import { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { useAuth } from '../lib/auth';
import { useSettings } from '../lib/settings';
import { getStudent, listAllAttendance, listNotesForStudent, listSessions, listTerms } from '../lib/data';
import { computeCoursework, listCourseworkForStudent, type CourseworkScore } from '../lib/coursework';
import { computeExamSummary, listExamResultsForStudent, resolveExamSettings, type ExamResult } from '../lib/exams';
import { evaluateTerm } from '../lib/eligibility';
import { bookOfStudent } from '../lib/enrollments';
import { todayISO } from '../lib/dates';
import { listBooks, listSchedulesForTerm, latestByStatus, sortDays, type ExamScheduleDoc } from '../lib/examSchedule';
import { keepLatestAttemptRows, loadAttemptIndex } from '../lib/attempts';
import Icon from '../components/Icon';
import type { AttendanceRecord, Student, Term } from '../lib/types';

/**
 * ملفي الدراسي — كل اللي الدارس ليه حق يشوفه في مكان واحد:
 * حضوره، أعمال سنته، درجات امتحاناته، نتيجته، وجدول امتحاناته المعتمد.
 * الشاشة للقراءة بس؛ مفيش فيها أي كتابة.
 */
export default function MyRecord() {
  const { profile } = useAuth();
  const { settings } = useSettings();

  const [student, setStudent] = useState<Student | null>(null);
  const [terms, setTerms] = useState<Term[]>([]);
  const [termId, setTermId] = useState('');
  const [coursework, setCoursework] = useState<CourseworkScore[]>([]);
  const [examResults, setExamResults] = useState<ExamResult[]>([]);
  const [attendance, setAttendance] = useState<AttendanceRecord[]>([]);
  const [sessionsPlanned, setSessionsPlanned] = useState(0);
  const [schedule, setSchedule] = useState<ExamScheduleDoc | null>(null);
  const [notes, setNotes] = useState<{ studentId: string; date: string }[]>([]);
  const [loading, setLoading] = useState(true);

  const exam = resolveExamSettings(settings);

  useEffect(() => {
    if (!profile?.linkedId) return;
    getStudent(profile.linkedId).then(setStudent).catch(() => undefined);
    listTerms().then((t) => {
      setTerms(t);
      setTermId((prev) => prev || t[0]?.id || '');
    }).catch(() => undefined);
    listSessions().then((s) => setSessionsPlanned(s.length)).catch(() => undefined);
    listAllAttendance()
      .then((all) => setAttendance(all as unknown as AttendanceRecord[]))
      .catch(() => undefined);
    listNotesForStudent(profile.linkedId)
      .then((n) => setNotes(n as unknown as { studentId: string; date: string }[]))
      .catch(() => undefined);
  }, [profile?.linkedId]);

  useEffect(() => {
    if (!profile?.linkedId || !termId) return;
    setLoading(true);
    Promise.all([
      listCourseworkForStudent(profile.linkedId, termId),
      listExamResultsForStudent(profile.linkedId, termId),
      loadAttemptIndex(termId).catch(() => new Map<string, string>()),
    ])
      .then(([work, marks, index]) => {
        setCoursework(keepLatestAttemptRows(work, termId, index as Map<string, string>));
        setExamResults(keepLatestAttemptRows(marks, termId, index as Map<string, string>));
      })
      .catch(() => undefined)
      .finally(() => setLoading(false));
  }, [profile?.linkedId, termId]);

  // جدول امتحاناته: النسخة المعتمدة لترمه وكتابه — والكتاب من تسجيله (RF-STU-03)
  useEffect(() => {
    if (!student || !termId) return;
    Promise.all([listBooks(), listSchedulesForTerm(termId)])
      .then(async ([books, rows]) => {
        const enrollmentBook = await bookOfStudent(student, termId).catch(() => null);
        const title = enrollmentBook?.bookTitle || student.khodamBook;
        const book = books.find((b) => b.title === title) ?? books[0];
        setSchedule(book ? latestByStatus(rows, book.id, 'approved') : null);
      })
      .catch(() => undefined);
  }, [student, termId]);

  const work = useMemo(() => (settings ? computeCoursework(settings, coursework) : null), [settings, coursework]);
  const examSummary = useMemo(() => computeExamSummary(exam, examResults), [exam, examResults]);

  const state = useMemo(() => {
    if (!settings || !student) return null;
    return evaluateTerm({
      settings,
      students: [student],
      attendance: attendance.filter((a) => a.studentId === student.id),
      sessionsPlanned,
      coursework,
      examResults,
      exam,
      notes,
      termStart: terms.find((t) => t.id === termId)?.startDate,
      today: todayISO(),
    })[0];
  }, [settings, student, attendance, sessionsPlanned, coursework, examResults, exam, notes, terms, termId]);

  if (!profile?.linkedId) {
    return (
      <div className="empty-state-box">
        <div className="state-box-icon"><Icon name="alert" size={30} /></div>
        <h4>الحساب مش مربوط بملف دارس</h4>
        <p>كلّم أمين الخدمة يربط حسابك بملفك.</p>
      </div>
    );
  }

  return (
    <>
      <div className="page-head">
        <div>
          <h1>ملفي الدراسي</h1>
          <p className="sub">
            {student?.name ?? profile.name} · {student?.code ?? ''} ·{' '}
            {terms.find((t) => t.id === termId)?.name ?? '—'}
          </p>
        </div>
        <div className="acts">
          <Link className="btn btn-outline" to="/app/schedule">
            <Icon name="calendar" size={16} /> جدول امتحاناتي
          </Link>
        </div>
      </div>

      {loading && (
        <div className="loading-state-box">
          <div className="state-box-icon"><Icon name="clock" size={28} /></div>
          <p>جاري التحميل…</p>
        </div>
      )}

      {!loading && state && (
        <>
          <div className="stats-grid">
            <div className="stat-card">
              <div className="num">{state.attendancePercent}٪</div>
              <div className="lbl">نسبة الحضور</div>
            </div>
            <div className="stat-card">
              <div className="num">{state.courseworkTotal === null ? '—' : `${state.courseworkTotal}٪`}</div>
              <div className="lbl">أعمال السنة</div>
            </div>
            <div className="stat-card">
              <div className="num">{state.examPercent === null ? '—' : `${state.examPercent}٪`}</div>
              <div className="lbl">الامتحان</div>
            </div>
            <div className="stat-card">
              <div className="num" style={{ fontSize: '1.3rem' }}>
                {state.eligible ? 'مؤهل' : 'غير مؤهل'}
              </div>
              <div className="lbl">الأهلية للامتحان</div>
            </div>
          </div>

          <div className="card">
            <div className="card-title">
              <Icon name="chart" />
              أعمال السنة
            </div>
            <div className="gold-line" />
            {work && work.entered > 0 ? (
              <div className="table-wrap">
                <table>
                  <thead>
                    <tr>
                      <th>البند</th>
                      <th>الوزن</th>
                      <th>درجتك</th>
                      <th>الدرجة العظمى</th>
                      <th>المساهمة</th>
                    </tr>
                  </thead>
                  <tbody>
                    {work.components.map((c) => (
                      <tr key={c.key}>
                        <td data-label="البند">{c.label}</td>
                        <td data-label="الوزن">{c.weightPercent}٪</td>
                        <td data-label="درجتك">{c.score === null ? '—' : c.score}</td>
                        <td data-label="الدرجة العظمى">{c.maxScore}</td>
                        <td data-label="المساهمة">
                          {c.contribution === null ? '—' : `${Math.round(c.contribution * 100) / 100}`}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ) : (
              <p className="card-note">لسه مفيش درجات أعمال سنة مرصودة للترم ده.</p>
            )}
            {work && work.entered > 0 && (
              <div className="lines" style={{ marginTop: 12 }}>
                <div className="line">
                  <span>مجموع البنود</span>
                  <b>{work.total} من {work.enteredWeight}</b>
                </div>
                <div className="line">
                  <span>{settings?.work.adjustment?.label ?? 'البونص / الخصم'}</span>
                  <b dir="ltr">{`+${work.bonus} / -${work.deduction}`}</b>
                </div>
                <div className="line">
                  <span>المجموع النهائي</span>
                  <b>{work.final}٪</b>
                </div>
              </div>
            )}
          </div>

          <div className="card">
            <div className="card-title">
              <Icon name="clipboard" />
              درجات الامتحانات
            </div>
            <div className="gold-line" />
            {examSummary.entered > 0 ? (
              <div className="table-wrap">
                <table>
                  <thead>
                    <tr>
                      <th>المادة</th>
                      <th>الدرجة</th>
                      <th>من</th>
                      <th>النسبة</th>
                    </tr>
                  </thead>
                  <tbody>
                    {examSummary.rows.map((r) => (
                      <tr key={r.key}>
                        <td data-label="المادة">{r.label}</td>
                        <td data-label="الدرجة">{r.mark === null ? '—' : r.mark}</td>
                        <td data-label="من">{r.maxScore}</td>
                        <td data-label="النسبة">
                          {r.percent === null ? '—' : `${Math.round(r.percent * 10000) / 100}٪`}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ) : (
              <p className="card-note">لسه مفيش درجات امتحانات مرصودة للترم ده.</p>
            )}
            {examSummary.entered > 0 && (
              <div className="lines" style={{ marginTop: 12 }}>
                <div className="line">
                  <span>المجموع</span>
                  <b>{examSummary.obtained} من {examSummary.available}</b>
                </div>
                <div className="line">
                  <span>النسبة</span>
                  <b>{examSummary.percent}٪</b>
                </div>
                <div className="line">
                  <span>النتيجة</span>
                  <b>
                    {state.result === 'pass' ? 'ناجح' : state.result === 'fail' ? 'راسب' : 'لسه'}
                  </b>
                </div>
              </div>
            )}
          </div>

          <div className="card">
            <div className="card-title">
              <Icon name="calendar" />
              جدول امتحاناتي
            </div>
            <div className="gold-line" />
            {schedule ? (
              sortDays(schedule.days).map((day) => (
                <div key={day.date} style={{ marginBottom: 10 }}>
                  <b dir="ltr">{day.date}</b>
                  <div className="lines">
                    {day.sittings.map((sit, i) => (
                      <div className="line" key={`${day.date}-${i}`}>
                        <span>{sit.subjectLabel}</span>
                        <b dir="ltr">{sit.time}</b>
                      </div>
                    ))}
                  </div>
                </div>
              ))
            ) : (
              <p className="card-note">الجدول بيتعرض بعد ما الأب الكاهن يعتمده.</p>
            )}
          </div>

          <p className="footnote">
            الأهلية = الحضور {settings?.thresholds.attendancePercent}٪ وأعمال السنة{' '}
            {settings?.thresholds.workPercent}٪ على الأقل. النتيجة = درجة الامتحان مقابل نسبة النجاح{' '}
            {exam.passPercent}٪. الأرقام دي محسوبة من سجلك، والشاشة للقراءة فقط.
          </p>
        </>
      )}
    </>
  );
}
