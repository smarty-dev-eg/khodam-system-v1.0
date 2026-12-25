import { useEffect, useMemo, useState } from 'react';
import Icon from '../components/Icon';
import { useToast } from '../components/Toast';
import { useAuth } from '../lib/auth';
import { useSettings } from '../lib/settings';
import { listStudents, listTerms } from '../lib/data';
import { listExamResultsForTerm, resolveExamSettings } from '../lib/exams';
import {
  createMakeupSitting,
  listMakeupResults,
  listMakeupSittings,
  makeupNeeds,
  saveMakeupResult,
  type MakeupResult,
  type MakeupSitting,
} from '../lib/makeupExams';
import type { Role, Student, Term } from '../lib/types';

/**
 * امتحانات التخلفات (§10.4) — قسم منفصل عن جدول الامتحانات الأساسي.
 * المستحق بيتحدد من درجاته (غايب أو أقل من نسبة النجاح)، ودرجة التخلف
 * بتتسجل في مستند مستقل مربوط بالمحاولة، والأصل بيفضل زي ما هو.
 */

const CAN_WRITE: Role[] = ['amin', 'priest', 'developer'];

export default function MakeupExams() {
  const { profile } = useAuth();
  const { settings } = useSettings();
  const toast = useToast();
  const exam = useMemo(() => resolveExamSettings(settings), [settings]);
  const canWrite = Boolean(profile && CAN_WRITE.includes(profile.role));

  const [terms, setTerms] = useState<Term[]>([]);
  const [students, setStudents] = useState<Student[]>([]);
  const [termId, setTermId] = useState('');
  const [sittings, setSittings] = useState<MakeupSitting[]>([]);
  const [sittingId, setSittingId] = useState('');
  const [results, setResults] = useState<MakeupResult[]>([]);
  const [examRows, setExamRows] = useState<{ studentId: string; subjectKey: string; mark: number }[]>([]);
  const [draft, setDraft] = useState<Record<string, string>>({});
  const [date, setDate] = useState('');
  const [time, setTime] = useState('');
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [ok, setOk] = useState<string | null>(null);

  useEffect(() => {
    listTerms()
      .then((t) => {
        setTerms(t);
        if (t[0]) setTermId(t[0].id);
      })
      .catch(() => undefined);
    listStudents().then(setStudents).catch(() => undefined);
  }, []);

  useEffect(() => {
    if (!termId) return;
    listMakeupSittings(termId)
      .then((s) => {
        setSittings(s);
        if (s[0]) setSittingId(s[0].id);
      })
      .catch(() => undefined);
    listExamResultsForTerm(termId).then(setExamRows).catch(() => undefined);
  }, [termId]);

  useEffect(() => {
    if (!sittingId) {
      setResults([]);
      return;
    }
    listMakeupResults(sittingId)
      .then(setResults)
      .catch(() => undefined);
  }, [sittingId]);

  const needs = useMemo(
    () => makeupNeeds(students, examRows as never, exam),
    [students, examRows, exam],
  );

  const byStudent = useMemo(() => {
    const map = new Map<string, typeof needs>();
    for (const n of needs) {
      const list = map.get(n.studentId) ?? [];
      list.push(n);
      map.set(n.studentId, list);
    }
    return map;
  }, [needs]);

  const sitting = sittings.find((s) => s.id === sittingId) ?? null;

  const createSitting = async () => {
    setError(null);
    setOk(null);
    if (!profile) return;
    if (!termId) {
      setError('اختار الترم الأول.');
      return;
    }
    if (!date) {
      setError('حدد تاريخ لجنة التخلف.');
      return;
    }
    setBusy(true);
    try {
      const id = await createMakeupSitting(
        { termId, date, time, note },
        { uid: profile.uid, name: profile.name || profile.email },
      );
      setSittingId(id);
      setDate('');
      setTime('');
      setNote('');
      toast.push('اتعملت لجنة التخلف.');
      const s = await listMakeupSittings(termId);
      setSittings(s);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const record = async (need: (typeof needs)[number]) => {
    if (!profile || !sitting) return;
    const key = `${need.studentId}|${need.subjectKey}`;
    const raw = draft[key];
    const value = Number(raw);
    const subject = exam.subjects.find((s) => s.key === need.subjectKey);
    setError(null);
    setOk(null);
    if (!subject) return;
    if (raw === undefined || raw === '' || Number.isNaN(value)) {
      setError('اكتب الدرجة الأول.');
      return;
    }
    if (value < 0 || value > subject.maxScore) {
      setError(`درجة ${subject.label} لازم تكون بين ٠ و${subject.maxScore}.`);
      return;
    }
    setBusy(true);
    try {
      await saveMakeupResult(
        {
          sitting,
          student: { id: need.studentId, name: need.studentName },
          subject: { key: subject.key, label: subject.label, maxScore: subject.maxScore },
          originalMark: need.originalMark,
          mark: value,
        },
        { uid: profile.uid, name: profile.name || profile.email },
      );
      toast.push('اتسجلت درجة التخلف.');
      setOk('اتسجلت درجة التخلف — النتيجة النهائية بقت بتقراها.');
      setResults(await listMakeupResults(sitting.id));
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const resultFor = (studentId: string, subjectKey: string) =>
    results.find((r) => r.studentId === studentId && r.subjectKey === subjectKey) ?? null;

  return (
    <>
      <div className="page-head">
        <div>
          <h1>امتحانات التخلفات</h1>
          <p className="sub">
            قسم منفصل عن جدول الامتحانات — {needs.length} مادة مستحقة التخلف على {byStudent.size} دارس
          </p>
        </div>
      </div>

      {error && <div className="danger-msg">{error}</div>}
      {ok && <div className="success-msg">{ok}</div>}

      <div className="card">
        <div className="card-title"><Icon name="calendar" size={18} /> لجنة تخلف جديدة</div>
        <div className="gold-line" />
        <div className="form-grid">
          <div className="form-group">
            <label htmlFor="mterm">الترم</label>
            <select id="mterm" value={termId} onChange={(e) => setTermId(e.target.value)}>
              {terms.map((t) => (
                <option key={t.id} value={t.id}>{t.name}</option>
              ))}
            </select>
          </div>
          <div className="form-group">
            <label htmlFor="mdate">تاريخ اللجنة</label>
            <input id="mdate" type="date" value={date} onChange={(e) => setDate(e.target.value)} />
          </div>
          <div className="form-group">
            <label htmlFor="mtime">الوقت</label>
            <input id="mtime" type="time" value={time} onChange={(e) => setTime(e.target.value)} />
          </div>
          <div className="form-group">
            <label htmlFor="mnote">ملاحظة</label>
            <input id="mnote" value={note} onChange={(e) => setNote(e.target.value)} />
          </div>
        </div>
        {canWrite && (
          <button className="btn btn-primary" disabled={busy} onClick={createSitting}>
            <Icon name="plus" size={16} /> اعمل اللجنة
          </button>
        )}
      </div>

      {sittings.length > 0 && (
        <div className="card">
          <div className="card-title"><Icon name="clipboard" size={18} /> اللجان المسجلة</div>
          <div className="gold-line" />
          <div className="btn-row">
            {sittings.map((s) => (
              <button
                key={s.id}
                type="button"
                className={`btn btn-sm ${s.id === sittingId ? 'btn-primary' : 'btn-outline'}`}
                onClick={() => setSittingId(s.id)}
              >
                {s.date}
                {s.time ? ` · ${s.time}` : ''}
              </button>
            ))}
          </div>
          {sitting?.note && <p className="footnote" style={{ marginTop: 10 }}>{sitting.note}</p>}
        </div>
      )}

      <div className="card">
        <div className="card-title"><Icon name="users" size={18} /> المستحقون ودرجات التخلف</div>
        <div className="gold-line" />
        {!sitting && (
          <p className="footnote">اختار لجنة أو اعمل لجنة جديدة عشان تسجل الدرجات.</p>
        )}
        {byStudent.size === 0 && <p className="footnote">مفيش دارس مستحق تخلف في الترم ده حسب الدرجات المسجلة.</p>}

        {[...byStudent.entries()].map(([studentId, rows]) => {
          const student = students.find((s) => s.id === studentId);
          return (
            <div key={studentId} className="form-section">
              <div className="section-header">{student?.name ?? studentId} — {rows.length} مادة</div>
              {rows.map((n) => {
                const key = `${n.studentId}|${n.subjectKey}`;
                const subject = exam.subjects.find((s) => s.key === n.subjectKey);
                const saved = resultFor(n.studentId, n.subjectKey);
                const passPercent = exam.passPercent;
                const savedPercent = saved && subject ? Math.round((saved.mark / subject.maxScore) * 1000) / 10 : null;
                return (
                  <div
                    key={key}
                    style={{
                      display: 'flex',
                      flexWrap: 'wrap',
                      gap: 12,
                      alignItems: 'flex-end',
                      justifyContent: 'space-between',
                      padding: '10px 0',
                      borderBottom: '1px dashed var(--line)',
                    }}
                  >
                    <div style={{ minWidth: 150, flex: '1 1 150px' }}>
                      <div style={{ fontWeight: 700 }}>{n.subjectLabel}</div>
                      <div>
                        {n.reason === 'absent' ? 'غايب — مفيش درجة' : `الدرجة الأصلية ${n.originalMark}`}
                      </div>
                    </div>
                    <div className="form-group" style={{ flex: '0 1 190px', marginBottom: 0 }}>
                      <label htmlFor={`mark-${key}`}>درجة التخلف (من {subject?.maxScore ?? '—'})</label>
                      <input
                        id={`mark-${key}`}
                        type="number"
                        inputMode="numeric"
                        value={draft[key] ?? (saved ? String(saved.mark) : '')}
                        onChange={(e) => setDraft((prev) => ({ ...prev, [key]: e.target.value }))}
                        disabled={!sitting || !canWrite}
                      />
                    </div>
                    <div>
                      {saved ? (
                        <span className={`badge ${savedPercent !== null && savedPercent >= passPercent ? 'badge-success' : 'badge-danger'}`}>
                          {savedPercent}% {savedPercent !== null && savedPercent >= passPercent ? 'ناجح' : 'راسب'}
                        </span>
                      ) : (
                        <span className="badge badge-muted">لسه</span>
                      )}
                    </div>
                    {canWrite && (
                      <div style={{ marginBottom: 0 }}>
                        <button
                          className="btn btn-outline btn-sm"
                          disabled={busy || !sitting}
                          onClick={() => record(n)}
                        >
                          حفظ الدرجة
                        </button>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          );
        })}
        <p className="footnote">
          درجة التخلف بتتسجل في مستند مستقل مربوط بالمحاولة، والدرجة الأصلية بتفضل في سجل الامتحانات.
          النتيجة والأهلية بيقروا درجة التخلف لو موجودة.
        </p>
      </div>
    </>
  );
}
