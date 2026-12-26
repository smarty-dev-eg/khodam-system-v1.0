import { useEffect, useMemo, useState } from 'react';
import Icon from '../components/Icon';
import { useAuth } from '../lib/auth';
import { useSettings } from '../lib/settings';
import { listAttendanceForStudent, type AttendanceRow } from '../lib/data';

/**
 * سجل الحضور التفصيلي للدارس (§18.2).
 * كل سبت بسجله: حاضر ولا غايب، اتأخر كام دقيقة، ودرجة الأسئلة.
 * النسبة وحدود الإنذار بتتحسب من الإعدادات، مش أرقام مكتوبة في الكود.
 */
export default function MyAttendance() {
  const { profile } = useAuth();
  const { settings } = useSettings();

  const [rows, setRows] = useState<AttendanceRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const linkedId = profile?.linkedId;
    if (!linkedId) {
      setLoading(false);
      return;
    }
    let alive = true;
    (async () => {
      try {
        const data = await listAttendanceForStudent(linkedId);
        if (alive) setRows(data);
      } catch (e) {
        if (alive) setError((e as Error).message);
      } finally {
        if (alive) setLoading(false);
      }
    })();
    return () => {
      alive = false;
    };
  }, [profile?.linkedId]);

  const stats = useMemo(() => {
    const total = rows.length;
    const absent = rows.filter((r) => r.fullAbsence === true).length;
    const present = total - absent;
    const late = rows.filter((r) => !r.fullAbsence && Number(r.minutesLate ?? 0) > 0).length;
    const questions = rows.reduce((sum, r) => sum + Number(r.questionsScore ?? 0), 0);
    const percent = total ? Math.round((present / total) * 100) : 0;
    return { total, present, absent, late, questions, percent };
  }, [rows]);

  const threshold = settings?.thresholds.attendancePercent ?? null;
  const below = threshold !== null && stats.total > 0 && stats.percent < threshold;

  if (loading) {
    return (
      <div className="loading-state-box">
        <div className="state-box-icon"><Icon name="clock" size={30} /></div>
        <p>جاري التحميل…</p>
      </div>
    );
  }

  return (
    <>
      <div className="page-head">
        <div>
          <h1>حضوري</h1>
          <p className="sub">سجل الحضور والغياب والتأخير — من تسجيل الخادم نفسه.</p>
        </div>
      </div>

      {error && <div className="danger-msg">{error}</div>}

      <div className="card">
        <div className="card-title"><Icon name="check" size={18} /> الملخص</div>
        <div className="gold-line" />
        <div className="lines">
          <div className="line"><span>عدد السبت</span><b>{stats.total}</b></div>
          <div className="line"><span>حضرت</span><b>{stats.present}</b></div>
          <div className="line"><span>غيبت</span><b>{stats.absent}</b></div>
          <div className="line"><span>أتأخرت</span><b>{stats.late}</b></div>
          <div className="line"><span>مجموع درجات الأسئلة</span><b>{stats.questions}</b></div>
          <div className="line">
            <span>نسبة الحضور</span>
            <b className={below ? 'cw-danger' : undefined}>
              {stats.total ? `${stats.percent}٪` : '—'}
              {threshold !== null && stats.total > 0 ? ` (المطلوب ${threshold}٪)` : ''}
            </b>
          </div>
        </div>
        {below && (
          <p className="card-note">
            نسبة حضورك أقل من الحد المطلوب لدخول الامتحان. الحد نفسه في إعدادات الخدمة، ولو عندك
            ظرف اتكلم مع خادمك.
          </p>
        )}
        {!stats.total && (
          <p className="card-note">لسه مفيش حضور متسجل باسمك — أول ما الخادم يسجل السبت بيظهر هنا.</p>
        )}
      </div>

      <div className="card" style={{ marginTop: 16 }}>
        <div className="card-title"><Icon name="calendar" size={18} /> السبت بسجلها</div>
        <div className="gold-line" />
        <div className="table-wrap">
          <table>
            <thead>
              <tr><th>التاريخ</th><th>الحضور</th><th>التأخير</th><th>درجة الأسئلة</th></tr>
            </thead>
            <tbody>
              {rows.map((r) => {
                const late = Number(r.minutesLate ?? 0);
                return (
                  <tr key={r.id}>
                    <td data-label="التاريخ">{r.date ?? '—'}</td>
                    <td data-label="الحضور">
                      <span className={`badge ${r.fullAbsence ? 'badge-danger' : 'badge-success'}`}>
                        {r.fullAbsence ? 'غايب' : 'حاضر'}
                      </span>
                    </td>
                    <td data-label="التأخير">{late > 0 ? `${late} دقيقة` : '—'}</td>
                    <td data-label="درجة الأسئلة">{r.questionsScore ?? '—'}</td>
                  </tr>
                );
              })}
              {!rows.length && <tr><td colSpan={4}>مفيش سجلات حضور لسه.</td></tr>}
            </tbody>
          </table>
        </div>
      </div>
    </>
  );
}
