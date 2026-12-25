import { useEffect, useMemo, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { listAllAttendance, listBatches, listSessions, listStudents } from '../lib/data';
import { standingFor, STANDING_CLASS, STANDING_LABEL } from '../lib/absence';
import type { Batch, Student } from '../lib/types';
import { useSettings } from '../lib/settings';
import { summarizeAttendance } from '../lib/attendance';
import type { AttendanceRecord } from '../lib/types';
import Icon from '../components/Icon';

const STATUS_LABEL: Record<Student['status'], string> = {
  active: 'منتظم',
  listener: 'مستمع',
  postponed: 'مؤجل',
  interrupted: 'منقطع',
  withdrawn: 'منسحب',
  graduated: 'خريج',
};

const STATUS_CHIP: Record<Student['status'], string> = {
  active: 'chip ok',
  listener: 'chip warn',
  postponed: 'chip warn',
  interrupted: 'chip bad',
  withdrawn: 'chip bad',
  graduated: 'chip navy',
};

export default function Students() {
  const [params] = useSearchParams();
  const [students, setStudents] = useState<Student[]>([]);
  const [batches, setBatches] = useState<Batch[]>([]);
  const [q, setQ] = useState(params.get('q') ?? '');
  const [batchFilter, setBatchFilter] = useState('');
  const [attendance, setAttendance] = useState<Record<string, AttendanceRecord[]>>({});
  const [sessionsPlanned, setSessionsPlanned] = useState(0);
  const { settings } = useSettings();
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    Promise.all([listStudents(), listBatches(), listAllAttendance(), listSessions()])
      .then(([s, b, records, sessions]) => {
        setStudents(s);
        setBatches(b);
        setSessionsPlanned(sessions.length);
        const grouped: Record<string, AttendanceRecord[]> = {};
        for (const rec of records) {
          const row = rec as unknown as AttendanceRecord;
          if (!row.studentId) continue;
          (grouped[row.studentId] ??= []).push(row);
        }
        setAttendance(grouped);
      })
      .catch((e: Error) => setError(e.message))
      .finally(() => setLoading(false));
  }, []);

  // البحث السريع في الهيدر بيوصل هنا بـ ?q=
  useEffect(() => {
    setQ(params.get('q') ?? '');
  }, [params]);

  const batchName = (id: string) => batches.find((b) => b.id === id)?.name ?? id;

  /** نسبة الحضور على السبتات المسجّلة بس — مفيش أهلية ولا نجاح/رسوب هنا. */
  const percentFor = (studentId: string) => {
    const records = attendance[studentId] ?? [];
    if (!settings || records.length === 0) return '—';
    const summary = summarizeAttendance(records, settings, records.length);
    return `${summary.percent}% · ${records.length} سبت`;
  };

  /** موقف الدارس من حدود الغياب — نفس الكلمات اللي في اللوحة. */
  const standingOf = (studentId: string) => {
    if (!settings) return null;
    const records = attendance[studentId] ?? [];
    if (records.length === 0) return null;
    return standingFor(records, settings, Math.max(sessionsPlanned, records.length), studentId);
  };

  const filtered = useMemo(() => {
    const term = q.trim().toLowerCase();
    return students.filter((s) => {
      const matchBatch = !batchFilter || s.batchId === batchFilter;
      if (!matchBatch) return false;
      if (!term) return true;
      return (
        s.name.toLowerCase().includes(term) ||
        s.code.toLowerCase().includes(term) ||
        s.email.toLowerCase().includes(term) ||
        (s.phone ?? '').includes(term)
      );
    });
  }, [students, q, batchFilter]);

  return (
    <>
      <div className="page-head">
        <div>
          <h1>الدارسين</h1>
          <p className="sub">{students.length} دارس مسجل في النظام</p>
        </div>
        <div className="acts">
          <Link className="btn btn-primary" to="/app/students/new">
            + دارس جديد
          </Link>
        </div>
      </div>

      <div className="toolbar">
        <label className="search">
          <span aria-hidden="true"><Icon name="search" size={16} /></span>
          <input
            type="search"
            placeholder="بحث بالاسم أو الكود أو البريد أو التليفون"
            value={q}
            onChange={(e) => setQ(e.target.value)}
            aria-label="بحث في الدارسين"
          />
        </label>
        <div className="toolbar-filters">
          <select
            className="filter-select"
            value={batchFilter}
            onChange={(e) => setBatchFilter(e.target.value)}
            aria-label="الدفعة"
          >
            <option value="">كل الدفعات</option>
            {batches.map((b) => (
              <option key={b.id} value={b.id}>
                {b.name}
              </option>
            ))}
          </select>
          <span className="lbl">
            {filtered.length} من {students.length}
          </span>
        </div>
      </div>

      {error && <div className="danger-msg">{error}</div>}
      {loading && (
        <div className="loading-state-box">
          <div className="state-box-icon"><Icon name="clock" size={30} /></div>
          <p>جاري التحميل…</p>
        </div>
      )}

      {!loading && filtered.length === 0 && (
        <div className="empty-state-box">
          <div className="state-box-icon"><Icon name="users" size={30} /></div>
          <h4>{students.length === 0 ? 'مفيش دارسين مسجلين لسه' : 'مفيش نتائج مطابقة'}</h4>
          <p>
            {students.length === 0
              ? 'ابدأ بإضافة دارس أو استخدم سكربت الاستيراد.'
              : 'جرّب كلمة تانية أو غيّر الدفعة.'}
          </p>
          {students.length === 0 && (
            <Link className="btn btn-primary btn-sm" to="/app/students/new">
              + دارس جديد
            </Link>
          )}
        </div>
      )}

      {filtered.length > 0 && (
        <div className="card">
          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>الاسم</th>
                  <th>الكود</th>
                  <th>الدفعة</th>
                  <th>الحضور</th>
                  <th>الغياب</th>
                  <th>الحالة</th>
                  <th style={{ width: '1%' }}> </th>
                </tr>
              </thead>
              <tbody>
                {filtered.map((s) => (
                  <tr key={s.id}>
                    <td data-label="الاسم">
                      <div className="staff-name">{s.name}</div>
                      <div className="staff-sub">{s.email}</div>
                    </td>
                    <td data-label="الكود">
                      <span className="code-badge">{s.code}</span>
                    </td>
                    <td data-label="الدفعة">{batchName(s.batchId)}</td>
                    <td data-label="الحضور">{percentFor(s.id)}</td>
                    <td data-label="الغياب">
                      {(() => {
                        const st = standingOf(s.id);
                        if (!st) return '—';
                        return (
                          <>
                            <span className={`badge ${STANDING_CLASS[st.status]}`}>
                              {STANDING_LABEL[st.status]}
                            </span>
                            <div className="cw-last">
                              {st.absentUnits} / {st.scatteredLimit} وحدة
                            </div>
                          </>
                        );
                      })()}
                    </td>
                    <td data-label="الحالة">
                      <span className={STATUS_CHIP[s.status]}>{STATUS_LABEL[s.status]}</span>
                    </td>
                    <td data-label="إجراءات">
                      <div className="table-actions">
                        <Link
                          className="btn-icon"
                          to={`/app/students/${s.id}`}
                          title="تعديل بيانات الدارس"
                          aria-label={`تعديل ${s.name}`}
                        >
                          <Icon name="pencil" size={18} />
                        </Link>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </>
  );
}
