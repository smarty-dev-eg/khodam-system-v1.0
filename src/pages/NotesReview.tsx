import { useEffect, useState } from 'react';
import { useAuth } from '../lib/auth';
import { useSettings } from '../lib/settings';
import { listAllNotes, listStudents, listSubmittedNotes, reviewNote } from '../lib/data';
import { arabicDate } from '../lib/dates';
import { useToast } from '../components/Toast';
import Modal from '../components/Modal';
import {
  approveNoteMonth,
  daysInMonth,
  getNoteMonth,
  NOTE_MONTH_STATUS_LABEL,
  reopenNoteMonth,
  type NoteMonthDoc,
} from '../lib/noteMonths';
import { currentMonth } from '../lib/reports';
import type { SpiritualNote, Student } from '../lib/types';
import Icon from '../components/Icon';

export default function NotesReview() {
  const { profile } = useAuth();
  const { settings } = useSettings();
  const toast = useToast();
  const [notes, setNotes] = useState<SpiritualNote[]>([]);
  const [loading, setLoading] = useState(true);
  const [openId, setOpenId] = useState<string | null>(null);
  const [reviewText, setReviewText] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // اعتماد الشهر (RF-SPN-08)
  const [month, setMonth] = useState(currentMonth());
  const [allNotes, setAllNotes] = useState<SpiritualNote[]>([]);
  const [students, setStudents] = useState<Student[]>([]);
  const [monthDocs, setMonthDocs] = useState<Record<string, NoteMonthDoc | null>>({});
  const [reopenReason, setReopenReason] = useState('');
  const [monthBusy, setMonthBusy] = useState(false);

  const loadMonth = async (m: string) => {
    const [notesAll, studentList] = await Promise.all([listAllNotes(), listStudents()]);
    setAllNotes(notesAll);
    setStudents(studentList);
    const docs: Record<string, NoteMonthDoc | null> = {};
    for (const st of studentList) {
      docs[st.id] = await getNoteMonth(st.id, m).catch(() => null);
    }
    setMonthDocs(docs);
  };

  const load = () => {
    setLoading(true);
    listSubmittedNotes()
      .then(setNotes)
      .catch((e: Error) => setError(e.message))
      .finally(() => setLoading(false));
  };

  useEffect(load, []);
  useEffect(() => {
    loadMonth(month).catch((e: Error) => setError(e.message));
  }, [month]);

  const decide = async (note: SpiritualNote, decision: 'reviewed' | 'draft') => {
    if (!profile) return;
    setBusy(true);
    setError(null);
    try {
      await reviewNote(note.id, decision, { uid: profile.uid, name: profile.name }, reviewText);
      setNotes((prev) => prev.filter((n) => n.id !== note.id));
      setOpenId(null);
      setReviewText('');
      toast.push(decision === 'reviewed' ? 'اتعتمدت النوتة.' : 'رجعت النوتة للدارس.');
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const notesOf = (studentId: string) =>
    allNotes.filter((n) => n.studentId === studentId && n.date && n.date.startsWith(month) && n.status !== 'draft');

  const approveMonth = async (studentId: string) => {
    if (!profile) return;
    setMonthBusy(true);
    setError(null);
    try {
      await approveNoteMonth({
        studentId,
        month,
        notes: notesOf(studentId),
        actor: { uid: profile.uid, name: profile.name },
      });
      toast.push('اتعتمد الشهر، وأرقامه اتقفلت.');
      await loadMonth(month);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setMonthBusy(false);
    }
  };

  const reopenMonth = async (studentId: string) => {
    if (!profile) return;
    setMonthBusy(true);
    setError(null);
    try {
      await reopenNoteMonth({
        studentId,
        month,
        reason: reopenReason,
        actor: { uid: profile.uid, name: profile.name },
      });
      toast.push('اتفتح الشهر لإعادة الاعتماد.');
      setReopenReason('');
      await loadMonth(month);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setMonthBusy(false);
    }
  };

  const current = notes.find((n) => n.id === openId) ?? null;
  const items = settings?.notes.items ?? [];

  return (
    <>
      <div className="page-head">
        <div>
          <h1>مراجعة النوتة</h1>
          <p className="sub">{notes.length} نوتة مستنية المراجعة</p>
        </div>
        <div className="acts">
          <button className="btn btn-outline" onClick={load}>
            تحديث
          </button>
        </div>
      </div>

      {error && <div className="danger-msg">{error}</div>}
      {loading && (
        <div className="loading-state-box">
          <div className="state-box-icon"><Icon name="clock" size={30} /></div>
          <p>جاري التحميل…</p>
        </div>
      )}

      {!loading && notes.length === 0 && (
        <div className="empty-state-box">
          <div className="state-box-icon"><Icon name="inbox" size={30} /></div>
          <h4>مفيش نوتات مستنية المراجعة</h4>
          <p>أول ما دارس يقدّم نوتته هتظهر هنا.</p>
        </div>
      )}

      <div className="card" style={{ marginTop: 16 }}>
        <div className="card-title">
          <Icon name="clipboard" />
          اعتماد الشهر (RF-SPN-08)
        </div>
        <div className="gold-line" />
        <p className="footnote" style={{ marginBottom: 10 }}>
          اعتماد الشهر بيقفل أرقامه على سياسة الترم. التعديل بعده محتاج إعادة فتح بسبب مكتوب،
          وبعدها اعتماد تاني — عشان مفيش رقم معتمد يتغيّر من غير أثر.
        </p>
        <div className="toolbar">
          <span style={{ display: 'inline-flex', alignItems: 'center', gap: 8, flexWrap: 'wrap', minWidth: 240 }}>
            <span className="footnote" style={{ whiteSpace: 'nowrap' }}>الشهر</span>
            <input
              className="quick-eval-input"
              type="month"
              value={month}
              onChange={(e) => setMonth(e.target.value)}
              style={{ minWidth: 170 }}
            />
          </span>
          <span className="footnote" style={{ whiteSpace: 'nowrap' }}>أيام الشهر: {daysInMonth(month)}</span>
        </div>
        <div className="table-wrap">
          <table>
            <thead>
              <tr>
                <th>الدارس</th>
                <th>أيام مسجّلة</th>
                <th>النسبة</th>
                <th>حالة الشهر</th>
                <th> </th>
              </tr>
            </thead>
            <tbody>
              {students.map((st) => {
                const own = notesOf(st.id);
                const doc = monthDocs[st.id] ?? null;
                const days = daysInMonth(month);
                const percent = days > 0 ? Math.round((own.length / days) * 1000) / 10 : 0;
                return (
                  <tr key={st.id}>
                    <td data-label="الدارس">
                      <div className="staff-name">{st.name}</div>
                      <div className="staff-sub">{st.code}</div>
                    </td>
                    <td data-label="أيام مسجّلة">{own.length}</td>
                    <td data-label="النسبة">{percent}%</td>
                    <td data-label="حالة الشهر">
                      <span className={doc?.status === 'approved' ? 'badge badge-success' : 'badge badge-muted'}>
                        {NOTE_MONTH_STATUS_LABEL[doc?.status ?? 'open']}
                      </span>
                    </td>
                    <td data-label="إجراء">
                      <div className="table-actions">
                        {doc?.status !== 'approved' && (
                          <button
                            className={`btn btn-sm ${own.length === 0 ? 'btn-outline' : 'btn-primary'}`}
                            disabled={monthBusy || own.length === 0}
                            title={
                              own.length === 0
                                ? 'مفيش أيام مسجّلة في الشهر ده — مفيش حاجة تتعتمد'
                                : 'اعتماد الشهر وقفل أرقامه'
                            }
                            onClick={() => approveMonth(st.id)}
                          >
                            {own.length === 0 ? 'مفيش أيام مسجّلة' : 'اعتماد الشهر'}
                          </button>
                        )}
                        {doc?.status === 'approved' && (
                          <button
                            className="btn btn-outline btn-sm"
                            disabled={monthBusy || !reopenReason.trim()}
                            title={reopenReason.trim() ? 'إعادة فتح الشهر' : 'اكتب سبب إعادة الفتح الأول'}
                            onClick={() => reopenMonth(st.id)}
                          >
                            إعادة فتح
                          </button>
                        )}
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
        <div className="toolbar" style={{ marginTop: 10 }}>
          <input
            className="quick-eval-input"
            placeholder="سبب إعادة الفتح (مطلوب لإعادة فتح شهر معتمد)"
            value={reopenReason}
            onChange={(e) => setReopenReason(e.target.value)}
            style={{ minWidth: 320 }}
          />
        </div>
      </div>

      {notes.length > 0 && (
        <div className="card">
          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>الدارس</th>
                  <th>اليوم</th>
                  <th>البنود</th>
                  <th>الحالة</th>
                  <th style={{ width: '1%' }}> </th>
                </tr>
              </thead>
              <tbody>
                {notes.map((n) => {
                  const done = items.filter((i) => n.items?.[i.key]).length;
                  return (
                    <tr key={n.id}>
                      <td data-label="الدارس">
                        <div className="staff-name">
                          {(n as SpiritualNote & { studentName?: string }).studentName ?? n.studentId}
                        </div>
                      </td>
                      <td data-label="اليوم">{arabicDate(n.date)}</td>
                      <td data-label="البنود">
                        {done} من {items.length}
                      </td>
                      <td data-label="الحالة">
                        <span className="chip warn">تحت المراجعة</span>
                      </td>
                      <td data-label="إجراءات">
                        <div className="table-actions">
                          <button
                            className="btn btn-primary btn-sm"
                            onClick={() => {
                              setOpenId(n.id);
                              setReviewText('');
                            }}
                          >
                            مراجعة
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}

      <Modal
        open={Boolean(current)}
        title="مراجعة نوتة"
        icon="search"
        onClose={() => setOpenId(null)}
        footer={
          current && (
            <>
              <button className="btn btn-primary" disabled={busy} onClick={() => decide(current, 'reviewed')}>
                اعتماد
              </button>
              <button className="btn btn-outline" disabled={busy} onClick={() => decide(current, 'draft')}>
                إرجاع للدارس
              </button>
              <button className="btn btn-ghost" onClick={() => setOpenId(null)}>
                إلغاء
              </button>
            </>
          )
        }
      >
        {current && (
          <>
            <p className="sub-note">
              {(current as SpiritualNote & { studentName?: string }).studentName ?? current.studentId} ·{' '}
              {arabicDate(current.date)}
            </p>
            <div className="gold-line" />
            <div className="grid-2">
              {items.map((i) => (
                <div key={i.key} className={`chip ${current.items?.[i.key] ? 'ok' : 'bad'}`}>
                  <span aria-hidden="true">{current.items?.[i.key] ? '✓' : '✗'}</span>
                  {i.label}
                </div>
              ))}
            </div>
            {current.note && (
              <div className="note-card" style={{ marginTop: 16 }}>
                <div className="note-header">
                  <span>ملاحظة الدارس</span>
                </div>
                <div className="note-body">{current.note}</div>
              </div>
            )}
            <div className="form-group" style={{ marginTop: 16 }}>
              <label htmlFor="rev-note">ملاحظة المراجعة (اختياري)</label>
              <textarea
                id="rev-note"
                rows={2}
                value={reviewText}
                onChange={(e) => setReviewText(e.target.value)}
              />
            </div>
          </>
        )}
      </Modal>
    </>
  );
}
