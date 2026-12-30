import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { useAuth, can } from '../lib/auth';
import { ROLE_LABELS, type Student } from '../lib/types';
import { getStudent, listAllAttendance, listNotesForStudent, listSessions, listStudents, listServants } from '../lib/data';
import { standingsFor, STANDING_CLASS, STANDING_LABEL, type Standing } from '../lib/absence';
import { listPendingDrafts } from '../lib/examSchedule';
import { listPendingResultDrafts } from '../lib/resultCycle';
import { listSubmittedNotes } from '../lib/data';
import { listCorrections } from '../lib/correctionRequests';
import { listApplications } from '../lib/applications';
import { listDuties } from '../lib/duties';
import { computeCoursework, listCourseworkForStudent } from '../lib/coursework';
import { listExamResultsForStudent, resolveExamSettings } from '../lib/exams';
import { evaluateTerm } from '../lib/eligibility';
import { listTerms } from '../lib/data';
import { dashboardNumbers } from '../lib/dashboard';
import { healthReport, type HealthReport } from '../lib/opsHealth';
import { listPendingRequests } from '../lib/markRequests';
import { listAllAttempts } from '../lib/attempts';
import { useSettings } from '../lib/settings';
import { useServiceInfo } from '../lib/service';
import { arabicDate, isoDaysAgo, todayISO } from '../lib/dates';
import Icon from '../components/Icon';

const STATUS_LABEL: Record<Student['status'], string> = {
  active: 'منتظم',
  listener: 'مستمع',
  postponed: 'مؤجل',
  interrupted: 'منقطع',
  withdrawn: 'منسحب',
  graduated: 'خريج',
};

export default function Home() {
  const { profile } = useAuth();
  const { settings } = useSettings();
  const service = useServiceInfo();
  const [myNotes, setMyNotes] = useState<{ studentId: string; date: string }[]>([]);
  /** لوحة الحالة (RF-OPS-04) — للأب الكاهن ومسؤول النظام */
  const [health, setHealth] = useState<HealthReport | null>(null);
  const [student, setStudent] = useState<Student | null>(null);
  const [noteDays, setNoteDays] = useState<number | null>(null);
  const [students, setStudents] = useState<Student[]>([]);
  const [standings, setStandings] = useState<Standing[]>([]);
  const [sessionsCount, setSessionsCount] = useState(0);
  const [nextSession, setNextSession] = useState<string | null>(null);
  const [pendingRequests, setPendingRequests] = useState(0);
  const [pendingDrafts, setPendingDrafts] = useState(0);
  const [studentsWithoutAttempt, setStudentsWithoutAttempt] = useState(0);
  const [dashLoading, setDashLoading] = useState(true);
  const [notesToReview, setNotesToReview] = useState(0);
  const [openCorrections, setOpenCorrections] = useState(0);
  const [pendingResults, setPendingResults] = useState(0);
  const [myDuties, setMyDuties] = useState(0);
  const [servantsCount, setServantsCount] = useState(0);
  const [newApplications, setNewApplications] = useState(0);
  // أرقام لوحة الدارس (§17.1): حضور، أعمال سنة، أهلية، طلبات مفتوحة
  const [sNums, setSNums] = useState<{
    att: number | null;
    work: number | null;
    eligible: boolean | null;
    open: number;
  }>({ att: null, work: null, eligible: null, open: 0 });

  useEffect(() => {
    if (profile?.role !== 'student' || !profile.linkedId || !settings) return;
    const sid = profile.linkedId;
    let alive = true;
    Promise.all([
      listAllAttendance().catch(() => []),
      listSessions().catch(() => []),
      listTerms().catch(() => []),
      listCorrections().catch(() => []),
      getStudent(sid),
    ])
      .then(async ([att, sessions, terms, corr, st]) => {
        if (!alive || !st) return;
        const termId = terms[0]?.id ?? '';
        const [work, exams] = termId
          ? await Promise.all([
              listCourseworkForStudent(sid, termId).catch(() => []),
              listExamResultsForStudent(sid, termId).catch(() => []),
            ])
          : [[], []];
        const state = evaluateTerm({
          settings,
          students: [st],
          attendance: att as never,
          sessionsPlanned: sessions.length,
          coursework: work,
          examResults: exams,
          exam: resolveExamSettings(settings),
          notes: myNotes,
          termStart: terms[0]?.startDate,
          today: todayISO(),
        })[0];
        const workResult = computeCoursework(settings, work);
        if (!alive) return;
        setSNums({
          att: state ? Math.round(state.attendancePercent * 10) / 10 : null,
          work: workResult.entered ? Math.round(workResult.final * 10) / 10 : null,
          eligible: state ? state.eligible : null,
          open: (corr as { requestedBy?: string; state?: string }[]).filter(
            (c) => c.requestedBy === profile.uid && c.state !== 'closed',
          ).length,
        });
      })
      .catch(() => undefined);
    return () => {
      alive = false;
    };
  }, [profile, settings]);

  useEffect(() => {
    if (profile?.role !== 'student' || !profile.linkedId) return;
    getStudent(profile.linkedId).then(setStudent).catch(() => undefined);
    listNotesForStudent(profile.linkedId)
      .then((notes) => {
        const since = isoDaysAgo(30);
        setNoteDays(notes.filter((n) => n.date >= since && n.status !== 'draft').length);
        setMyNotes(notes as unknown as { studentId: string; date: string }[]);
      })
      .catch(() => undefined);
  }, [profile]);

  // لوحة الخادم/الإدارة: أرقام حقيقية من نفس المحرّكات
  useEffect(() => {
    if (!profile || profile.role === 'student' || !settings) return;
    let alive = true;
    setDashLoading(true);
    Promise.all([
      listStudents(),
      listAllAttendance(),
      listSessions(),
      listAllAttempts().catch(() => []),
      listPendingRequests().catch(() => []),
      profile.role === 'priest' || profile.role === 'amin'
        ? listPendingDrafts().catch(() => [])
        : Promise.resolve([]),
      listSubmittedNotes().catch(() => []),
      listCorrections().catch(() => []),
      ['priest', 'amin'].includes(profile.role)
        ? listPendingResultDrafts().catch(() => [])
        : Promise.resolve([]),
      listDuties().catch(() => []),
      ['priest', 'amin'].includes(profile.role)
        ? listServants().catch(() => [])
        : Promise.resolve([]),
      ['priest', 'amin'].includes(profile.role)
        ? listApplications().catch(() => [])
        : Promise.resolve([]),
    ])
      .then(([all, att, sessions, attempts, requests, drafts, submittedNotes, corrections, resultDrafts, duties, servants, applications]) => {
        if (!alive) return;
        // الخادم بيشوف دارسيه بس
        const mine =
          profile.role === 'servant'
            ? all.filter((s) => (s.servantIds ?? []).includes(profile.uid))
            : all;
        setStudents(mine);
        setStandings(standingsFor(mine, att as never, settings, sessions.length));
        setSessionsCount(sessions.length);
        const today = todayISO();
        const upcoming = sessions.map((x) => x.date).filter((d) => d >= today).sort()[0] ?? null;
        setNextSession(upcoming);
        // الخادم بيشوف طلباته هو، والقيادة بتشوف كل اللي مستني
        setPendingRequests(
          profile.role === 'servant'
            ? requests.filter((r) => r.requestedBy === profile.uid).length
            : requests.length,
        );
        setPendingDrafts(drafts.length);
        const withAttempt = new Set(attempts.map((a) => a.studentId));
        setStudentsWithoutAttempt(mine.filter((s) => !withAttempt.has(s.id)).length);
        const nums = dashboardNumbers({
          role: profile.role,
          uid: profile.uid,
          students: mine,
          atRisk: standingsFor(mine, att as never, settings, sessions.length).filter((x) => x.status !== 'ok').length,
          notes: submittedNotes as { studentId?: string }[],
          corrections: corrections as { state?: string; assigneeUid?: string }[],
          resultDrafts,
          duties: duties as never,
          servants,
          applications: (applications ?? []) as { state?: string }[],
        });
        setNotesToReview(nums.notesToReview);
        setOpenCorrections(nums.openCorrections);
        setPendingResults(nums.pendingResults);
        setMyDuties(nums.myDuties);
        setServantsCount(nums.servants);
        setNewApplications(nums.newApplications);
      })
      .catch(() => undefined)
      .finally(() => alive && setDashLoading(false));
    return () => {
      alive = false;
    };
  }, [profile, settings]);

  useEffect(() => {
    if (!profile) return;
    if (profile.role !== 'priest' && profile.role !== 'developer') return;
    healthReport().then(setHealth).catch(() => undefined);
  }, [profile]);

  if (!profile) return null;

  const isStudent = profile.role === 'student';

  return (
    <>
      <div className="dashboard-header">
        <div>
          <h2>
            <span aria-hidden="true"><Icon name="user" size={16} /></span> أهلاً {profile.name || ''}
          </h2>
          <p style={{ opacity: 0.85, marginTop: 4 }}>
            {ROLE_LABELS[profile.role]} · {arabicDate(todayISO())}
          </p>
        </div>
        <div className="info">
          {isStudent && student && (
            <span>
              الكود <b style={{ color: 'var(--gold-light)' }}>{student.code}</b>
            </span>
          )}
          {isStudent && student && (
            <span>
              الحالة <b style={{ color: 'var(--gold-light)' }}>{STATUS_LABEL[student.status]}</b>
            </span>
          )}
          {!isStudent && settings && (
            <span>
              بداية اليوم <b style={{ color: 'var(--gold-light)' }}>{settings.sessionStartTime}</b>
            </span>
          )}
        </div>
      </div>

      {service.news && (
        <p className="news-line">
          <Icon name="megaphone" size={18} /> {service.news}
        </p>
      )}

      {health && (profile.role === 'priest' || profile.role === 'developer') && (
        <div className="card" style={{ marginBottom: 14 }}>
          <div className="card-title">
            <Icon name="check" />
            حالة النظام (RF-OPS-04)
          </div>
          <div className="gold-line" />
          <div
            className={`badge ${health.state === 'ok' ? 'badge-success' : health.state === 'partial' ? 'badge-warning' : 'badge-danger'}`}
            style={{ marginBottom: 8 }}
          >
            {health.state === 'ok' ? 'النظام يعمل' : health.state === 'partial' ? 'يعمل جزئيًا' : 'لا يعمل'}
          </div>
          <p className="card-note">{health.message}</p>
          <ul className="footnote" style={{ marginTop: 8 }}>
            {health.checks.map((c) => (
              <li key={c.key}>
                {c.ok ? '✓' : '✕'} {c.label} — {c.detail}
              </li>
            ))}
          </ul>
        </div>
      )}

      {isStudent && (
        <>
          <div className="stats">
            <div className="stat">
              <div className="n">{noteDays === null ? '…' : noteDays}</div>
              <div className="l">يوم نوتة في آخر ٣٠ يوم</div>
            </div>
            <div className="stat">
              <div className="n phrase">{student?.code ?? '…'}</div>
              <div className="l">الكود الشخصي — ثابت</div>
            </div>
            <div className="stat">
              <div className="n phrase">{student ? STATUS_LABEL[student.status] : '…'}</div>
              <div className="l">حالة الملف</div>
            </div>
            <div className="stat">
              <div className="n phrase">{settings ? `${settings.notes.minBiblePrayerDays} يوم` : '…'}</div>
              <div className="l">الحد الأدنى للنوتة في الشهر</div>
            </div>
            <div className="stat">
              <div className="n phrase">{sNums.att === null ? '…' : `${sNums.att}٪`}</div>
              <div className="l">نسبة الحضور</div>
            </div>
            <div className="stat">
              <div className="n phrase">{sNums.work === null ? '—' : `${sNums.work}٪`}</div>
              <div className="l">أعمال السنة</div>
            </div>
            <div className="stat">
              <div className="n phrase">
                {sNums.eligible === null ? '…' : sNums.eligible ? 'مؤهل' : 'غير مؤهل'}
              </div>
              <div className="l">أهلية الامتحان</div>
            </div>
            <div className="stat">
              <div className="n">{sNums.open}</div>
              <div className="l">طلباتي المفتوحة</div>
            </div>
          </div>

          <div className="grid2">
            <div className="card">
              <div className="card-title">
                <Icon name="book" />
                ملفي
              </div>
              <div className="gold-line" />
              {student ? (
                <div className="kv">
                  <span className="k">الاسم</span>
                  <span className="v">{student.name}</span>
                  <span className="k">البريد</span>
                  <span className="v">{student.email}</span>
                  <span className="k">التليفون</span>
                  <span className="v">{student.phone || '—'}</span>
                  <span className="k">الرقم التسلسلي</span>
                  <span className="v">{student.serialNumber || '—'}</span>
                  <span className="k">الدياكونية</span>
                  <span className="v">{student.deaconry || '—'}</span>
                </div>
              ) : (
                <p className="sub-note">جاري تحميل بيانات الملف…</p>
              )}
            </div>

            <div className="card">
              <div className="card-title">
                <Icon name="check" />
                النوتة الروحية
              </div>
              <div className="gold-line" />
              <p className="card-note">
                {noteDays === null ? 'جاري الحساب…' : `${noteDays} يوم متسجل في آخر ٣٠ يوم.`}
              </p>
              {settings && (
                <div className="lines">
                  <div className="line">
                    <span>الإنجيل والصلاة</span>
                    <b>{settings.notes.minBiblePrayerPercent}% على الأقل</b>
                  </div>
                  <div className="line">
                    <span>أيام الشهر</span>
                    <b>{settings.notes.minBiblePrayerDays} يوم بحد أدنى</b>
                  </div>
                  <div className="line">
                    <span>من غير نوتة</span>
                    <b>{settings.notes.maxMissingNoteMonths} شهور ← حرمان</b>
                  </div>
                </div>
              )}
              <div className="btn-row" style={{ marginTop: 16 }}>
                <Link className="btn btn-primary" to="/app/note">
                  سجّل نوتة النهارده
                </Link>
              </div>
            </div>
          </div>
        </>
      )}

      {!isStudent && (
        <>
          <div className="stats-grid stats-grid-4">
            <div className="stat-card">
              <div className="num">{dashLoading ? '…' : students.length}</div>
              <div className="lbl">{profile.role === 'servant' ? 'دارسي' : 'الدارسين'}</div>
            </div>
            <div className="stat-card">
              <div className="num">{dashLoading ? '…' : standings.filter((s) => s.status !== 'ok').length}</div>
              <div className="lbl">قربوا من حد الغياب أو عدّوه</div>
            </div>
            <div className="stat-card">
              <div className="num">{dashLoading ? '…' : pendingRequests}</div>
              <div className="lbl">
                {profile.role === 'servant' ? 'طلباتي المستنية' : 'طلبات درجات مستنية'}
              </div>
            </div>
            <div className="stat-card">
              <div className="num phrase">
                {nextSession ? <span dir="ltr">{nextSession}</span> : '—'}
              </div>
              <div className="lbl">أقرب سبت ({sessionsCount} سبت مسجل)</div>
            </div>
            <div className="stat-card">
              <div className="num">{dashLoading ? '…' : notesToReview}</div>
              <div className="lbl">
                {profile.role === 'servant' ? 'نوتة مستنية مراجعتك' : 'نوتة مستنية الاعتماد'}
              </div>
            </div>
            <div className="stat-card">
              <div className="num">{dashLoading ? '…' : openCorrections}</div>
              <div className="lbl">
                {profile.role === 'servant' ? 'طلبات محتاجة إجراء منك' : 'طلبات تصحيح مفتوحة'}
              </div>
            </div>
            {profile.role === 'servant' ? (
              <div className="stat-card">
                <div className="num">{dashLoading ? '…' : myDuties}</div>
                <div className="lbl">تكليفات مسندة ليك</div>
              </div>
            ) : (
              <>
                <div className="stat-card">
                  <div className="num">{dashLoading ? '…' : pendingResults}</div>
                  <div className="lbl">نتائج مستنية الاعتماد</div>
                </div>
                <div className="stat-card">
                  <div className="num">{dashLoading ? '…' : servantsCount}</div>
                  <div className="lbl">الخدام المسجلين</div>
                </div>
              </>
            )}
          </div>

          <div className="card">
            <div className="card-head">
              <div>
                <div className="card-title">
                  <Icon name="alert" />
                  محتاج انتباهك
                </div>
                <p className="card-note">
                  كل رقم هنا محسوب من نفس البيانات اللي الشاشات بتقرا منها، ومحدش بيكتبه.
                </p>
              </div>
            </div>
            <div className="gold-line" />
            {dashLoading ? (
              <p className="card-note">جاري الحساب…</p>
            ) : (
              <div className="rows">
                {standings
                  .filter((s) => s.status !== 'ok')
                  .map((st) => {
                    const student = students.find((x) => x.id === st.studentId);
                    return (
                      <div className="row" key={st.studentId}>
                        <div className="dot" aria-hidden="true">
                          <Icon name="alert" size={18} />
                        </div>
                        <div>
                          <div className="t">{student?.name ?? st.studentId}</div>
                          <div className="d">
                            غياب {st.absentUnits} وحدة (الحد {st.scatteredLimit}) · متواصل{' '}
                            {st.consecutive} (الحد {st.consecutiveLimit}) · حضور {st.attendancePercent}٪
                          </div>
                        </div>
                        <div className="a">
                          <span className={`badge ${STANDING_CLASS[st.status]}`}>{STANDING_LABEL[st.status]}</span>
                        </div>
                      </div>
                    );
                  })}
                {newApplications > 0 && (
                  <div className="row">
                    <div className="dot" aria-hidden="true">
                      <Icon name="inbox" size={18} />
                    </div>
                    <div>
                      <div className="t">{newApplications} طلب التحاق مستني مراجعة</div>
                      <div className="d">الطلبات الجديدة بتيجي من صفحة التقديم العامة، والمراجعة من صفحة الطلبات.</div>
                    </div>
                    <div className="a">
                      <Link className="btn btn-outline" to="/app/applications">راجع الطلبات</Link>
                    </div>
                  </div>
                )}
                {pendingRequests > 0 && (
                  <div className="row">
                    <div className="dot" aria-hidden="true"><Icon name="inbox" size={18} /></div>
                    <div>
                      <div className="t">{pendingRequests} طلب تعديل درجة مستني</div>
                      <div className="d">الطلبات بتتعرض على الأب الكاهن، والقرار بيتسجل في سجل الأحداث.</div>
                    </div>
                    <div className="a">
                      <Link className="btn btn-outline btn-sm" to="/app/requests">راجع الطلبات</Link>
                    </div>
                  </div>
                )}
                {pendingDrafts > 0 && (
                  <div className="row">
                    <div className="dot" aria-hidden="true"><Icon name="calendar" size={18} /></div>
                    <div>
                      <div className="t">{pendingDrafts} جدول امتحانات مستني اعتماد</div>
                      <div className="d">النسخة بتتقفل بعد الاعتماد، وأي تعديل بعدها بيبقى نسخة جديدة.</div>
                    </div>
                    <div className="a">
                      <Link className="btn btn-outline btn-sm" to="/app/approvals">افتح مركز الاعتماد</Link>
                    </div>
                  </div>
                )}
                {studentsWithoutAttempt > 0 && (
                  <div className="row">
                    <div className="dot" aria-hidden="true"><Icon name="layers" size={18} /></div>
                    <div>
                      <div className="t">{studentsWithoutAttempt} دارس من غير محاولة</div>
                      <div className="d">المحاولة هي اللي بتربط الدارس بكتاب وترم. رحّلهم من تهيئة النظام.</div>
                    </div>
                    <div className="a">
                      <Link className="btn btn-outline btn-sm" to="/app/attempts">المحاولات</Link>
                    </div>
                  </div>
                )}
                {standings.every((s) => s.status === 'ok') && pendingRequests === 0 && pendingDrafts === 0 && studentsWithoutAttempt === 0 && (
                  <p className="card-note">مفيش حاجة محتاجة انتباهك دلوقتي.</p>
                )}
              </div>
            )}
          </div>
        </>
      )}

      {!isStudent && (
        <div className="card">
          <div className="card-head">
            <div>
              <div className="card-title">
                <Icon name="bolt" />
                المهام السريعة
              </div>
              <p className="card-note">اللي يخص دورك بس — كل إجراء بيفتح شاشته.</p>
            </div>
          </div>
          <div className="gold-line" />
          <div className="rows">
            {can.recordAttendance(profile.role) && (
              <div className="row">
                <div className="dot" aria-hidden="true"><Icon name="check" size={20} /></div>
                <div>
                  <div className="t">حضور السبت</div>
                  <div className="d">افتح سبت، سجّل النزول، والنظام يحسب وحدات الغياب والنسبة.</div>
                </div>
                <div className="a">
                  <Link className="btn btn-primary btn-sm" to="/app/attendance">
                    فتح التسجيل
                  </Link>
                </div>
              </div>
            )}
            {can.manageStudents(profile.role) && (
              <div className="row">
                <div className="dot" aria-hidden="true"><Icon name="users" size={20} /></div>
                <div>
                  <div className="t">الدارسين</div>
                  <div className="d">قائمة الدارسين، البحث، الإضافة، والتعديل — والكود بيتولد تلقائيًا.</div>
                </div>
                <div className="a">
                  <Link className="btn btn-outline btn-sm" to="/app/students">
                    إدارة الدارسين
                  </Link>
                </div>
              </div>
            )}
            {can.reviewNotes(profile.role) && (
              <div className="row">
                <div className="dot" aria-hidden="true"><Icon name="search" size={20} /></div>
                <div>
                  <div className="t">مراجعة النوتة</div>
                  <div className="d">النوتة اللي الدارسين قدّموها، بالاعتماد أو الإرجاع.</div>
                </div>
                <div className="a">
                  <Link className="btn btn-outline btn-sm" to="/app/review">
                    مراجعة النوتة
                  </Link>
                </div>
              </div>
            )}
            {can.editSettings(profile.role) && (
              <div className="row">
                <div className="dot" aria-hidden="true"><Icon name="layers" size={20} /></div>
                <div>
                  <div className="t">تهيئة النظام</div>
                  <div className="d">الإعدادات والكتب والترمات والدفعة — كله في خطوة واحدة.</div>
                </div>
                <div className="a">
                  <Link className={`btn ${settings ? 'btn-outline' : 'btn-primary'} btn-sm`} to="/app/setup">
                    {settings ? 'مراجعة التهيئة' : 'افتح التهيئة'}
                  </Link>
                </div>
              </div>
            )}
            {can.editSettings(profile.role) && (
              <div className="row">
                <div className="dot" aria-hidden="true"><Icon name="settings" size={20} /></div>
                <div>
                  <div className="t">الإعدادات</div>
                  <div className="d">الأوزان والحدود وقواعد التأخير — كلها بتتعدل من الشاشة.</div>
                </div>
                <div className="a">
                  <Link className="btn btn-outline btn-sm" to="/app/settings">
                    تعديل الإعدادات
                  </Link>
                </div>
              </div>
            )}
          </div>
        </div>
      )}
    </>
  );
}
