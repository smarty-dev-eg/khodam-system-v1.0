import { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { useAuth } from '../lib/auth';
import { useSettings } from '../lib/settings';
import { listAllAttendance, listAllNotes, listSessions, listStudents, listTerms } from '../lib/data';
import { listAssignmentsForTerm, listSubmissions, type Assignment, type Submission } from '../lib/assignments';
import { followupRows, followupSummary, FLAG_CLASS, type FollowupRow } from '../lib/followup';
import Icon from '../components/Icon';
import type { Student } from '../lib/types';

/**
 * المتابعة (§18.3): حالات الغياب والنواقص والمتأخرين.
 * الخادم بيشوف دارسيه بس، والقيادة بتشوف الكل.
 * كل الحدود من إعدادات الأب — الشاشة مش بتفترض رقم.
 */

const monthStart = () => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-01`;
};

const todayISO = () => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};

export default function FollowUp() {
  const { profile } = useAuth();
  const { settings } = useSettings();
  const [students, setStudents] = useState<Student[]>([]);
  const [rows, setRows] = useState<FollowupRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [termLabel, setTermLabel] = useState('');
  const [filter, setFilter] = useState<'all' | 'absence' | 'note' | 'assignment'>('all');
  const [query, setQuery] = useState('');

  useEffect(() => {
    if (!profile || !settings) return;
    let alive = true;
    setLoading(true);
    Promise.all([
      listStudents(),
      listAllAttendance(),
      listSessions(),
      listAllNotes().catch(() => []),
      listTerms(),
    ])
      .then(async ([all, records, sessions, notes, terms]) => {
        if (!alive) return;
        const mine = profile.role === 'servant' ? all.filter((s) => (s.servantIds ?? []).includes(profile.uid)) : all;
        setStudents(mine);
        // الترم الجاري = الترم اللي النهارده جواه، وإلا آخر ترم
        const today = todayISO();
        const active =
          terms.find((t) => t.startDate <= today && today <= t.endDate) ??
          terms.slice().sort((a, b) => b.startDate.localeCompare(a.startDate))[0];
        setTermLabel(active?.name ?? '');
        let assignments: Assignment[] = [];
        let submissions: Submission[] = [];
        if (active) {
          assignments = await listAssignmentsForTerm(active.id).catch(() => []);
          const lists = await Promise.all(assignments.map((a) => listSubmissions(a.id).catch(() => [])));
          submissions = lists.flat();
        }
        if (!alive) return;
        setRows(
          followupRows({
            students: mine,
            records: records as never,
            sessionDates: sessions.map((x) => x.date),
            settings,
            notes: notes as never,
            monthStart: monthStart(),
            today: todayISO(),
            assignments: assignments.map((a) => ({ id: a.id, dueDate: a.dueDate })),
            submissions: submissions.map((s) => ({ assignmentId: s.assignmentId, studentId: s.studentId })),
          }),
        );
      })
      .catch((e: Error) => alive && setError(e.message))
      .finally(() => alive && setLoading(false));
    return () => {
      alive = false;
    };
  }, [profile, settings]);

  const summary = useMemo(() => followupSummary(rows), [rows]);
  const shown = useMemo(() => {
    const q = query.trim();
    return rows.filter((r) => {
      if (filter === 'absence' && !r.flags.some((f) => f.kind === 'absenceOver' || f.kind === 'absenceNear')) return false;
      if (filter === 'note' && !r.flags.some((f) => f.kind === 'noteMissing')) return false;
      if (filter === 'assignment' && !r.flags.some((f) => f.kind === 'assignmentMissing')) return false;
      if (q && !r.name.includes(q) && !r.studentId.includes(q)) return false;
      return true;
    });
  }, [rows, filter, query]);

  if (!profile) return null;
  if (profile.role === 'student') {
    return (
      <div className="empty-state-box">
        <div className="state-box-icon">
          <Icon name="lock" size={30} />
        </div>
        <h4>المتابعة</h4>
        <p>الشاشة دي للخدام والقيادة. حالتك إنت في «ملفي الدراسي» و«حضوري».</p>
      </div>
    );
  }

  return (
    <>
      <div className="page-head">
        <div>
          <h1>المتابعة</h1>
          <p className="sub">
            {students.length} دارس في نطاقك{termLabel ? ` — ترم ${termLabel}` : ''} — اللي محتاج وقفة بس
          </p>
        </div>
      </div>

      {error && <div className="danger-msg">{error}</div>}
      {loading && (
        <div className="loading-state-box">
          <div className="state-box-icon">
            <Icon name="clock" size={28} />
          </div>
          <p>جاري التحميل…</p>
        </div>
      )}

      {!loading && (
        <>
          <div className="stats-grid stats-grid-4">
            <div className="stat-card">
              <div className="num">{summary.total}</div>
              <div className="lbl">محتاجين متابعة</div>
            </div>
            <div className="stat-card">
              <div className="num">{summary.absence}</div>
              <div className="lbl">قربوا من حد الغياب أو عدّوه</div>
            </div>
            <div className="stat-card">
              <div className="num">{summary.notes}</div>
              <div className="lbl">نوتة الشهر ناقصة</div>
            </div>
            <div className="stat-card">
              <div className="num">{summary.assignments}</div>
              <div className="lbl">تكليفات مستحقة ناقصة</div>
            </div>
          </div>

          <div className="toolbar-filters stack-on-mobile">
            <input
              type="search"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="بحث بالاسم أو الكود"
              aria-label="بحث"
            />
            <div className="tabs">
              {(
                [
                  ['all', 'الكل'],
                  ['absence', 'غياب'],
                  ['note', 'نوتة'],
                  ['assignment', 'تكليفات'],
                ] as const
              ).map(([key, label]) => (
                <button
                  key={key}
                  type="button"
                  className={`tab${filter === key ? ' active' : ''}`}
                  onClick={() => setFilter(key)}
                >
                  {label}
                </button>
              ))}
            </div>
          </div>

          {shown.length === 0 ? (
            <div className="empty-state-box">
              <div className="state-box-icon">
                <Icon name="check" size={30} />
              </div>
              <h4>مفيش حد محتاج متابعة</h4>
              <p>
                {rows.length === 0
                  ? 'كل دارسي نطاقك داخل الحدود، ونوتة الشهر متسجلة، ومفيش تكليفات مستحقة ناقصة.'
                  : 'مفيش حد مطابق للفلتر اللي اخترته.'}
              </p>
            </div>
          ) : (
            <div className="table-wrap">
              <table className="data-table">
                <thead>
                  <tr>
                    <th>الدارس</th>
                    <th>الحضور</th>
                    <th>غياب (وحدة)</th>
                    <th>النواقص</th>
                    <th />
                  </tr>
                </thead>
                <tbody>
                  {shown.map((r) => (
                    <tr key={r.studentId}>
                      <td data-label="الدارس">
                        <strong>{r.name}</strong>
                        <div className="role-desc" dir="ltr">
                          {r.studentId}
                        </div>
                      </td>
                      <td data-label="الحضور">{r.attendancePercent}%</td>
                      <td data-label="غياب">{r.absentUnits}</td>
                      <td data-label="النواقص">
                        <div className="chips">
                          {r.flags.map((f) => (
                            <span key={f.kind} className={FLAG_CLASS[f.kind]} title={f.text}>
                              {f.text}
                            </span>
                          ))}
                        </div>
                      </td>
                      <td data-label="ملف">
                        <Link className="btn btn-outline btn-sm" to={`/app/students/${r.studentId}`}>
                          الملف
                        </Link>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </>
      )}
    </>
  );
}
