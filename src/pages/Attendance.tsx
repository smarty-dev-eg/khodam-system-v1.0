import { useEffect, useMemo, useState } from 'react';
import { collection, getDocs, orderBy, query } from 'firebase/firestore';
import { db } from '../lib/firebase';
import { useAuth } from '../lib/auth';
import { useSettings } from '../lib/settings';
import {
  ensureSession,
  listAllAttendance,
  listAttendanceForSession,
  listSessions,
  listBatches,
  listStudents,
  markSessionHeld,
  saveAttendance,
  type AttendanceDraft,
} from '../lib/data';
import { lectureAbsences, lecturePercent, minutesLate } from '../lib/attendance';
import {
  ATTENDANCE_STATES,
  ATTENDANCE_STATE_EFFECT,
  ATTENDANCE_STATE_LABEL,
  expectedStateAt,
  periodAt,
  periodsConfigured,
} from '../lib/attendanceStates';
import { maybeRaiseAbsenceAlert, standingsFor } from '../lib/absence';
import { arabicDate, nowTime, todayISO, weekdayIndex } from '../lib/dates';
import { Link } from 'react-router-dom';
import type { Batch, Session, Student } from '../lib/types';
import Icon from '../components/Icon';

interface Offering {
  id: string;
  label: string;
  batchId: string;
}

interface RowState {
  arrivedAt: string;
  /** درجة أسئلة كل محاضرة، بالترتيب */
  questions: string[];
  absent: boolean;
}

export default function Attendance() {
  const { profile } = useAuth();
  const { settings, error: settingsError } = useSettings();

  const [offerings, setOfferings] = useState<Offering[]>([]);
  const [offeringId, setOfferingId] = useState('');
  const [date, setDate] = useState(todayISO());
  const [students, setStudents] = useState<Student[]>([]);
  const [rows, setRows] = useState<Record<string, RowState>>({});
  const [session, setSession] = useState<Session | null>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);

  const lectureCount = settings?.lecturesPerSession ?? 2;
  const emptyRow = (arrivedAt: string): RowState => ({
    arrivedAt,
    questions: Array.from({ length: lectureCount }, () => ''),
    absent: false,
  });

  useEffect(() => {
    (async () => {
      try {
        const [batches, offeringSnap] = await Promise.all([
          listBatches(),
          getDocs(query(collection(db, 'offerings'), orderBy('termId', 'desc'))),
        ]);
        const fromDb: Offering[] = offeringSnap.docs.map((d) => {
          const data = d.data() as { batchId?: string; bookId?: string; termId?: string };
          return {
            id: d.id,
            batchId: data.batchId ?? '',
            label: `${data.termId ?? ''} · ${data.bookId ?? ''}`.trim() || d.id,
          };
        });
        const list =
          fromDb.length > 0 ? fromDb : batches.map((b: Batch) => ({ id: b.id, batchId: b.id, label: b.name }));
        setOfferings(list);
        if (list.length > 0) setOfferingId((prev) => prev || list[0].id);
      } catch (e) {
        setError((e as Error).message);
      } finally {
        setLoading(false);
      }
    })();
  }, []);

  useEffect(() => {
    if (!offeringId || !settings) return;
    const offering = offerings.find((o) => o.id === offeringId);
    if (!offering) return;
    listStudents()
      .then((all) => {
        const inBatch = all.filter(
          (s) => s.batchId === offering.batchId && (s.status === 'active' || s.status === 'listener'),
        );
        setStudents(inBatch);
        setRows((prev) => {
          const next: Record<string, RowState> = {};
          for (const s of inBatch) next[s.id] = prev[s.id] ?? emptyRow(settings.sessionStartTime);
          return next;
        });
      })
      .catch((e: Error) => setError(e.message));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [offeringId, offerings, settings]);

  useEffect(() => {
    if (!offeringId || !date) return;
    (async () => {
      try {
        const snap = await getDocs(query(collection(db, 'sessions'), orderBy('date', 'desc')));
        const found =
          snap.docs
            .map((d) => ({ id: d.id, ...(d.data() as Omit<Session, 'id'>) }))
            .find((s) => s.offeringId === offeringId && s.date === date) ?? null;
        setSession(found);
        if (!found) return;
        const existing = await listAttendanceForSession(found.id);
        if (existing.length === 0) return;
        setRows((prev) => {
          const next = { ...prev };
          for (const rec of existing) {
            const sid = rec.studentId as string;
            const lectures = (rec.lectures as { questionsScore?: number }[] | undefined) ?? [];
            next[sid] = {
              arrivedAt: (rec.arrivedAt as string) ?? '',
              questions: Array.from({ length: lectureCount }, (_, i) =>
                lectures[i]?.questionsScore != null ? String(lectures[i].questionsScore) : '',
              ),
              absent: Boolean(rec.fullAbsence),
            };
          }
          return next;
        });
      } catch {
        // السبت ده جديد
      }
    })();
  }, [offeringId, date, lectureCount]);

  const isStudyDay = settings ? weekdayIndex(date) === settings.studyDay : true;

  const computed = useMemo(() => {
    if (!settings) return {} as Record<string, { units: number; label: string; score: number }>;
    const out: Record<string, { units: number; label: string; score: number }> = {};
    for (const s of students) {
      const row = rows[s.id];
      if (!row) continue;
      if (row.absent) {
        out[s.id] = { units: settings.lecturesPerSession, label: 'غياب كامل', score: 0 };
        continue;
      }
      const lectures = lectureAbsences(settings, row.arrivedAt || settings.sessionStartTime);
      const units = lectures.reduce((sum, l) => sum + l.absenceUnits, 0);
      const score =
        lectures.reduce(
          (sum, l, i) => sum + lecturePercent(settings, l.absenceUnits, Number(row.questions[i] || 0)),
          0,
        ) / Math.max(lectures.length, 1);
      const label =
        units === 0 ? 'حاضر' : units >= settings.lecturesPerSession ? 'غياب كامل' : `${units} وحدة غياب`;
      out[s.id] = { units, label, score: Math.round(score * 10) / 10 };
    }
    return out;
  }, [rows, students, settings]);

  const totals = useMemo(() => {
    const values = Object.values(computed);
    return {
      present: values.filter((v) => v.units === 0).length,
      partial: values.filter((v) => v.units > 0 && v.units < lectureCount).length,
      absent: values.filter((v) => v.units >= lectureCount).length,
    };
  }, [computed, lectureCount]);

  const save = async () => {
    if (!settings || !profile) return;
    setBusy(true);
    setError(null);
    setMessage(null);
    try {
      const created = await ensureSession(date, offeringId, settings.lecturesPerSession);
      setSession(created);
      const drafts: AttendanceDraft[] = students.map((s) => {
        const row = rows[s.id] ?? emptyRow(settings.sessionStartTime);
        const arrivedAt = row.absent ? '' : row.arrivedAt || settings.sessionStartTime;
        const absences = row.absent
          ? Array.from({ length: settings.lecturesPerSession }, () => ({
              status: 'absent',
              absenceUnits: 1,
            }))
          : lectureAbsences(settings, arrivedAt);
        const lectures = absences.map((l, i) => {
          const raw = Number(row.questions[i] || 0);
          const q = Math.min(Number.isFinite(raw) ? raw : 0, settings.questionsMaxScore);
          return { status: l.status, absenceUnits: l.absenceUnits, questionsScore: q };
        });
        return {
          studentId: s.id,
          sessionId: created.id,
          date,
          arrivedAt,
          minutesLate: row.absent ? 0 : minutesLate(settings, arrivedAt),
          lectures,
          questionsScore: lectures.reduce((sum, l) => sum + l.questionsScore, 0),
          fullAbsence: lectures.every((l) => l.absenceUnits >= 1),
        };
      });
      await saveAttendance(drafts, profile.uid);
      await markSessionHeld(created.id);
      // تنبيه الغياب: بيتحسب بعد الحفظ وبيتبعت مرة عند التحذير ومرة عند التعدية
      try {
        const [allRecords, allSessions] = await Promise.all([listAllAttendance(), listSessions()]);
        const list = standingsFor(students, allRecords as never, settings!, allSessions.length);
        for (const st of list) {
          const student = students.find((x) => x.id === st.studentId);
          if (student && st.status !== 'ok') {
            await maybeRaiseAbsenceAlert(student, st, { uid: profile.uid, name: profile.name });
          }
        }
      } catch {
        /* التنبيه مش بيمنع حفظ الحضور */
      }
      setMessage(`اتسجل حضور ${drafts.length} دارس لسبت ${arabicDate(date)} — أسئلة لكل محاضرة.`);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  if (!settings) {
    return (
      <>
        <div className="page-head">
          <div>
            <h1>حضور السبت</h1>
            <p className="sub">الشاشة بتحسب من إعدادات الترم</p>
          </div>
        </div>
        <div className="empty-state-box">
          <div className="state-box-icon"><Icon name="settings" size={30} /></div>
          <h4>الإعدادات لسه مش متظبطة</h4>
          <p>شاشة الحضور بتحسب من إعدادات الترم، فمحتاجة تهيئة أولى الأول.</p>
          <Link className="btn btn-primary" to="/app/setup">
            افتح تهيئة النظام
          </Link>
          {settingsError && <div className="error-state-detail">{settingsError}</div>}
        </div>
      </>
    );
  }

  const setRow = (id: string, patch: Partial<RowState>) =>
    setRows((prev) => ({ ...prev, [id]: { ...prev[id], ...patch } }));

  return (
    <>
      <div className="page-head">
        <div>
          <h1>حضور السبت</h1>
          <p className="sub">
            بداية اليوم {settings.sessionStartTime} · {lectureCount} محاضرات · كل محاضرة{' '}
            {settings.lectureWeights.attendancePercent} حضور + {settings.lectureWeights.questionsPercent}{' '}
            أسئلة · أسئلة المحاضرة من {settings.questionsMaxScore}
          </p>
        </div>
        <div className="acts">
          <button
            className="btn btn-outline btn-sm"
            type="button"
            disabled={students.length === 0}
            onClick={() => {
              const now = nowTime();
              setRows((prev) => {
                const next = { ...prev };
                for (const s of students) next[s.id] = { ...next[s.id], arrivedAt: now, absent: false };
                return next;
              });
            }}
          >
            الجميع نزل {nowTime()}
          </button>
        </div>
      </div>

      <div className="toolbar">
        <div className="toolbar-filters">
          <select
            className="filter-select"
            value={offeringId}
            onChange={(e) => setOfferingId(e.target.value)}
            aria-label="الدفعة"
          >
            {offerings.map((o) => (
              <option key={o.id} value={o.id}>
                {o.label}
              </option>
            ))}
          </select>
          <input
            className="week-picker"
            type="date"
            value={date}
            onChange={(e) => setDate(e.target.value)}
            aria-label="تاريخ السبت"
          />
        </div>
        <span className="spacer" />
        <div className="legend">
          <span>
            حاضر <b>{totals.present}</b>
          </span>
          <span>
            متأخر <b>{totals.partial}</b>
          </span>
          <span>
            غايب <b>{totals.absent}</b>
          </span>
        </div>
      </div>

      {!isStudyDay && (
        <div className="warning-msg">التاريخ ده مش يوم الدراسة في الإعدادات ({arabicDate(date)}).</div>
      )}
      {session?.status === 'held' && (
        <div className="success-msg">السبت ده متسجل قبل كده — أي حفظ هيعدّل السجلات الموجودة.</div>
      )}

      {loading && (
        <div className="loading-state-box">
          <div className="state-box-icon"><Icon name="clock" size={30} /></div>
          <p>جاري التحميل…</p>
        </div>
      )}

      {!loading && students.length === 0 && (
        <div className="empty-state-box">
          <div className="state-box-icon"><Icon name="users" size={30} /></div>
          <h4>مفيش دارسين في الدفعة دي</h4>
          <p>مفيش دارسين منتظمين في الدفعة دي، فمفيش حضور يتسجل.</p>
        </div>
      )}

      {students.length > 0 && (
        <div className="card">
          <div className="stats">
            <div className="stat">
              <div className="n">{totals.present}</div>
              <div className="l">حاضر</div>
            </div>
            <div className="stat">
              <div className="n">{totals.partial}</div>
              <div className="l">متأخر</div>
            </div>
            <div className="stat">
              <div className="n">{totals.absent}</div>
              <div className="l">غايب</div>
            </div>
            <div className="stat">
              <div className="n">{students.length}</div>
              <div className="l">إجمالي الدارسين</div>
            </div>
          </div>

          <div className="card" style={{ marginBottom: 12 }}>
            <div className="card-title">حالات الحضور السبعة وأثرها في الحساب</div>
            <div className="gold-line" />
            <div className="chips-wrap" style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
              {ATTENDANCE_STATES.map((st) => (
                <span
                  key={st}
                  className="badge badge-muted"
                  title={ATTENDANCE_STATE_EFFECT[st].note}
                >
                  {ATTENDANCE_STATE_LABEL[st]}
                  {!ATTENDANCE_STATE_EFFECT[st].inDenominator ? ' (خارج المقام)' : ''}
                </span>
              ))}
            </div>
            <p className="footnote" style={{ marginTop: 8 }}>
              {periodsConfigured(settings)
                ? `فترات اليوم من إعدادات الخدمة: ${(settings.sessionPeriods ?? [])
                    .map((p) => p.label)
                    .join(' · ')}`
                : 'أوقات فترات اليوم لسه ما اتظبطتش في الإعدادات — الحساب شغال بقواعد التأخير لحد ما الأب الكاهن يحددها.'}
            </p>
          </div>

          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>الدارس</th>
                  <th>وقت النزول</th>
                  {Array.from({ length: lectureCount }, (_, i) => (
                    <th key={i}>أسئلة {i + 1}</th>
                  ))}
                  <th>الحالة</th>
                  <th>الدرجة</th>
                </tr>
              </thead>
              <tbody>
                {students.map((s) => {
                  const row = rows[s.id] ?? emptyRow(settings.sessionStartTime);
                  const calc = computed[s.id];
                  return (
                    <tr key={s.id}>
                      <td data-label="الدارس">
                        <div className="staff-name">{s.name}</div>
                        <div className="staff-sub">{s.code}</div>
                      </td>
                      <td data-label="وقت النزول">
                        <input
                          type="time"
                          aria-label={`وقت نزول ${s.name}`}
                          value={row.absent ? '' : row.arrivedAt}
                          disabled={row.absent}
                          onChange={(e) => setRow(s.id, { arrivedAt: e.target.value, absent: false })}
                        />
                      </td>
                      {Array.from({ length: lectureCount }, (_, i) => (
                        <td key={i} data-label={`أسئلة ${i + 1}`}>
                          <input
                            className={`quick-eval-input${row.questions[i] ? ' filled' : ''}`}
                            type="number"
                            inputMode="decimal"
                            dir="ltr"
                            min={0}
                            max={settings.questionsMaxScore}
                            disabled={row.absent}
                            placeholder={`من ${settings.questionsMaxScore}`}
                            aria-label={`أسئلة المحاضرة ${i + 1} — ${s.name}`}
                            value={row.questions[i] ?? ''}
                            onChange={(e) => {
                              const questions = [...row.questions];
                              questions[i] = e.target.value;
                              setRow(s.id, { questions });
                            }}
                          />
                        </td>
                      ))}
                      <td data-label="الحالة">
                        <div className="cb-cell" role="group" aria-label={`حالة ${s.name}`}>
                          <input
                            type="radio"
                            className="attendance-radio present"
                            name={`att_state_${s.id}`}
                            checked={!row.absent}
                            onChange={() => setRow(s.id, { absent: false })}
                            aria-label={`حاضر — ${s.name}`}
                          />
                          <input
                            type="radio"
                            className="attendance-radio absent"
                            name={`att_state_${s.id}`}
                            checked={row.absent}
                            onChange={() => setRow(s.id, { absent: true })}
                            aria-label={`غايب — ${s.name}`}
                          />
                        </div>
                        <div className="reason-line">{calc ? calc.label : '—'}</div>
                        <div className="footnote">
                          {(() => {
                            const expected = row.absent
                              ? 'absent'
                              : expectedStateAt(settings, row.arrivedAt || settings.sessionStartTime);
                            const period = periodAt(settings, row.arrivedAt || settings.sessionStartTime);
                            return (
                              <>
                                {expected ? `الحالة: ${ATTENDANCE_STATE_LABEL[expected]}` : 'الحالة: —'}
                                {period ? ` · ${period.label}` : ''}
                              </>
                            );
                          })()}
                        </div>
                      </td>
                      <td data-label="الدرجة">
                        <div className="bar">
                          <i style={{ width: `${Math.min(Math.max(calc?.score ?? 0, 0), 100)}%` }} />
                        </div>
                        <div className="footnote">{calc ? `${calc.score}/100` : '—'}</div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>

          {error && <div className="danger-msg" style={{ marginTop: 14 }}>{error}</div>}
          {message && <div className="success-msg" style={{ marginTop: 14 }}>{message}</div>}

          <div className="btn-row" style={{ marginTop: 16 }}>
            <button className="btn btn-primary" onClick={save} disabled={busy}>
              {busy ? 'جاري الحفظ…' : 'حفظ حضور السبت'}
            </button>
          </div>
        </div>
      )}
    </>
  );
}
