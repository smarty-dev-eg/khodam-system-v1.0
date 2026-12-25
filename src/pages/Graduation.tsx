import { useEffect, useMemo, useState } from 'react';
import { collection, getDocs } from 'firebase/firestore';
import Icon from '../components/Icon';
import { useToast } from '../components/Toast';
import { useAuth } from '../lib/auth';
import { db } from '../lib/firebase';
import { listStudents } from '../lib/data';
import { listAllAttempts, type Attempt } from '../lib/attempts';
import { listBooks } from '../lib/examSchedule';
import {
  graduateStudent,
  graduationReadiness,
  listGraduations,
  type ApprovedResultRow,
  type GraduationReadiness,
  type GraduationRecord,
} from '../lib/graduation';
import type { Role, Student } from '../lib/types';

/**
 * التخرج (§5.4): الجاهزية بتتحسب من المحاولات ونتائج الترمات المعتمدة،
 * وقرار إتمام الدراسة بيد الأب الكاهن. ملف الخريج بيفضل في الأرشيف.
 */

const CAN_GRADUATE: Role[] = ['priest', 'developer'];

export default function Graduation() {
  const { profile } = useAuth();
  const toast = useToast();
  const canGraduate = Boolean(profile && CAN_GRADUATE.includes(profile.role));

  const [students, setStudents] = useState<Student[]>([]);
  const [attempts, setAttempts] = useState<Attempt[]>([]);
  const [books, setBooks] = useState<{ id: string; title: string }[]>([]);
  const [approved, setApproved] = useState<ApprovedResultRow[]>([]);
  const [records, setRecords] = useState<GraduationRecord[]>([]);
  const [notes, setNotes] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [ok, setOk] = useState<string | null>(null);

  const load = async () => {
    const [st, at, bk, recs] = await Promise.all([
      listStudents(),
      listAllAttempts(),
      listBooks(),
      listGraduations(),
    ]);
    setStudents(st);
    setAttempts(at);
    setBooks(bk.map((b) => ({ id: b.id, title: b.title })));
    setRecords(recs);

    // نتائج الترمات المعتمدة بس هي اللي بتتحسب
    const snap = await getDocs(collection(db, 'termResults'));
    const rows: ApprovedResultRow[] = [];
    snap.docs.forEach((d) => {
      const data = d.data() as { status?: string; termId?: string; rows?: ApprovedResultRow[] };
      if (data.status !== 'approved') return;
      // الترم ممكن يكون على المستند مش على الصف
      for (const r of data.rows ?? []) {
        rows.push({ studentId: r.studentId, termId: r.termId ?? data.termId ?? '', result: r.result });
      }
    });
    setApproved(rows);
  };

  useEffect(() => {
    load().catch((e: Error) => setError(e.message));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const active = useMemo(() => students.filter((s) => s.status !== 'graduated'), [students]);

  const rows = useMemo(
    () =>
      active
        .map((s) => ({ student: s, readiness: graduationReadiness(s, attempts, approved, books) }))
        .sort((a, b) => Number(b.readiness.ready) - Number(a.readiness.ready)),
    [active, attempts, approved, books],
  );

  const readyCount = rows.filter((r) => r.readiness.ready).length;

  const graduate = async (student: Student, readiness: GraduationReadiness) => {
    if (!profile) return;
    setError(null);
    setOk(null);
    const note = notes[student.id] ?? '';
    if (note.trim().length < 4) {
      setError('اكتب نص قرار إتمام الدراسة — ده اللي بيتسجل في الأرشيف.');
      return;
    }
    setBusy(true);
    try {
      await graduateStudent(student, readiness, note, {
        uid: profile.uid,
        name: profile.name || profile.email,
      });
      toast.push(`اتسجل ${student.name} خريج.`);
      setOk(`اتسجل ${student.name} خريج — ملفه فضل في الأرشيف.`);
      await load();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <>
      <div className="page-head">
        <div>
          <h1>التخرج</h1>
          <p className="sub">
            {records.length} خريج · {readyCount} دارس جاهز لقرار التخرج من {rows.length}
          </p>
        </div>
      </div>

      {error && <div className="danger-msg">{error}</div>}
      {ok && <div className="success-msg">{ok}</div>}

      <div className="card">
        <div className="card-title"><Icon name="cap" size={18} /> الجاهزية للتخرج</div>
        <div className="gold-line" />
        <p className="card-note">
          الجاهزية بتتحسب من المحاولات ونتائج الترمات المعتمدة والكتب المعرّفة في النظام. القرار نفسه
          بيد الأب الكاهن، وملف الخريج بيفضل في الأرشيف.
        </p>

        {rows.map(({ student, readiness }) => (
          <div
            key={student.id}
            style={{
              display: 'flex',
              flexWrap: 'wrap',
              gap: 12,
              alignItems: 'flex-end',
              justifyContent: 'space-between',
              padding: '12px 0',
              borderBottom: '1px dashed var(--line)',
            }}
          >
            <div style={{ minWidth: 180, flex: '1 1 180px' }}>
              <div style={{ fontWeight: 800, color: 'var(--navy)' }}>{student.name}</div>
              <div className="footnote" dir="auto">{student.code}</div>
              <div className="footnote">
                كتب اتعدت: {readiness.booksPassed} من {readiness.booksRequired}
              </div>
              {!readiness.ready && <div className="footnote">ناقص: {readiness.reasons.join(' · ')}</div>}
            </div>
            <div>
              <span className={`badge ${readiness.ready ? 'badge-success' : 'badge-muted'}`}>
                {readiness.ready ? 'جاهز' : 'لسه'}
              </span>
            </div>
            {canGraduate && (
              <div style={{ display: 'flex', gap: 8, alignItems: 'flex-end', flexWrap: 'wrap' }}>
                <div className="form-group" style={{ marginBottom: 0, minWidth: 200 }}>
                  <label htmlFor={`gnote-${student.id}`}>قرار إتمام الدراسة</label>
                  <input
                    id={`gnote-${student.id}`}
                    value={notes[student.id] ?? ''}
                    onChange={(e) => setNotes((prev) => ({ ...prev, [student.id]: e.target.value }))}
                  />
                </div>
                <button
                  className="btn btn-primary btn-sm"
                  disabled={busy || !readiness.ready}
                  onClick={() => graduate(student, readiness)}
                >
                  سجّل التخرج
                </button>
              </div>
            )}
          </div>
        ))}
        {rows.length === 0 && <p className="footnote">مفيش دارسين نشطين.</p>}
      </div>

      <div className="card">
        <div className="card-title"><Icon name="cap" size={18} /> الخريجون</div>
        <div className="gold-line" />
        {records.length === 0 && <p className="footnote">مفيش قرارات تخرج مسجلة.</p>}
        {records.map((r) => (
          <div key={r.id} className="footnote" style={{ padding: '6px 0' }}>
            <b>{r.studentName}</b> — {r.studentCode} · {r.booksPassed}/{r.booksRequired} كتب · القرار:{' '}
            {r.approvedByName} {r.note ? `· ${r.note}` : ''}
          </div>
        ))}
      </div>
    </>
  );
}
