import { useEffect, useMemo, useState } from 'react';
import { useAuth } from '../lib/auth';
import { useSettings } from '../lib/settings';
import { getStudent, listTerms } from '../lib/data';
import { bookOfStudent } from '../lib/enrollments';
import { resolveExamSettings } from '../lib/exams';
import {
  approveSchedule,
  latestByStatus,
  listBooks,
  listSchedulesForTerm,
  nextVersion,
  saveDraft,
  sortDays,
  type BookOption,
  type ExamScheduleDoc,
  type ScheduleDay,
} from '../lib/examSchedule';
import { useToast } from '../components/Toast';
import { notifyRole } from '../lib/notifications';
import Icon from '../components/Icon';
import type { Term } from '../lib/types';

const emptySitting = (subjectKey: string, subjectLabel: string) => ({
  subjectKey,
  subjectLabel,
  time: '18:00',
  note: '',
});

export default function ExamSchedule() {
  const { profile } = useAuth();
  const { settings } = useSettings();
  const toast = useToast();

  const [terms, setTerms] = useState<Term[]>([]);
  const [termId, setTermId] = useState('');
  const [books, setBooks] = useState<BookOption[]>([]);
  const [bookId, setBookId] = useState('');
  const [rows, setRows] = useState<ExamScheduleDoc[]>([]);
  const [days, setDays] = useState<ScheduleDay[]>([]);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const exam = resolveExamSettings(settings);
  const isStudent = profile?.role === 'student';
  const canBuild = profile?.role === 'amin';
  const canApprove = profile?.role === 'priest';

  useEffect(() => {
    listTerms().then((t) => {
      setTerms(t);
      setTermId((prev) => prev || t[0]?.id || '');
    }).catch(() => undefined);
    listBooks().then((b) => {
      setBooks(b);
      setBookId((prev) => prev || b[0]?.id || '');
    }).catch(() => undefined);
  }, []);

  // الدارس بيشوف كتابه هو — من تسجيله في الترم (RF-STU-03)، والحقل القديم fallback
  useEffect(() => {
    if (!isStudent || !profile?.linkedId || books.length === 0) return;
    const term = termId || '';
    getStudent(profile.linkedId)
      .then(async (st) => {
        if (!st) return;
        const fromEnrollment = term
          ? await bookOfStudent(st, term).catch(() => null)
          : null;
        const title = fromEnrollment?.bookTitle || st.khodamBook;
        const match = books.find((b) => b.title === title);
        if (match) setBookId(match.id);
      })
      .catch(() => undefined);
  }, [isStudent, profile?.linkedId, books, termId]);

  useEffect(() => {
    if (!termId) return;
    setLoading(true);
    setError(null);
    listSchedulesForTerm(termId)
      .then((all) => {
        setRows(all);
        const draft = latestByStatus(all, bookId, 'draft');
        const approved = latestByStatus(all, bookId, 'approved');
        setDays(sortDays((draft ?? approved)?.days ?? []));
      })
      .catch((e: Error) => setError(e.message))
      .finally(() => setLoading(false));
  }, [termId, bookId]);

  const approved = useMemo(() => latestByStatus(rows, bookId, 'approved'), [rows, bookId]);
  const draft = useMemo(() => latestByStatus(rows, bookId, 'draft'), [rows, bookId]);

  const reload = async () => {
    const all = await listSchedulesForTerm(termId);
    setRows(all);
    return all;
  };

  const startDraft = async () => {
    if (!profile) return;
    setBusy(true);
    setError(null);
    try {
      const version = nextVersion(rows, bookId);
      const seed = approved?.days ?? [];
      await saveDraft({
        termId,
        bookId,
        version,
        days: seed,
        createdBy: profile.uid,
        createdByName: profile.name,
      });
      const all = await reload();
      setDays(sortDays(latestByStatus(all, bookId, 'draft')?.days ?? []));
      await notifyRole(
        {
          toRole: 'priest',
          title: 'جدول امتحانات مستني اعتماد',
          body: `مسودة جديدة (نسخة ${version}) من جدول الامتحانات مستنية اعتمادك.`,
          kind: 'schedule',
          link: '/app/schedule',
        },
        { uid: profile.uid, name: profile.name },
      ).catch(() => undefined);
      toast.push(`اتعملت مسودة جديدة (نسخة ${version}).`);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const persistDraft = async () => {
    if (!profile || !draft) return;
    setBusy(true);
    setError(null);
    try {
      await saveDraft({
        termId,
        bookId,
        version: draft.version,
        days: sortDays(days),
        createdBy: draft.createdBy,
        createdByName: draft.createdByName,
      });
      await reload();
      toast.push('اتحفظت المسودة.');
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const approve = async () => {
    if (!profile || !draft) return;
    setBusy(true);
    setError(null);
    try {
      await approveSchedule(draft, { uid: profile.uid, name: profile.name });
      const all = await reload();
      setDays(sortDays(latestByStatus(all, bookId, 'approved')?.days ?? []));
      toast.push('اتعتمد الجدول. النسخة دي بقت مقفولة.');
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const shown = isStudent ? approved?.days ?? [] : days;
  const sortedShown = sortDays(shown);

  return (
    <>
      <div className="page-head">
        <div>
          <h1>جدول الامتحانات</h1>
          <p className="sub">
            {terms.find((t) => t.id === termId)?.name ?? '—'} ·{' '}
            {books.find((b) => b.id === bookId)?.title ?? '—'}
            {approved ? ` · النسخة المعتمدة ${approved.version}` : ' · مفيش نسخة معتمدة'}
          </p>
        </div>
        <div className="acts">
          {canApprove && draft && (
            <button className="btn btn-primary" onClick={approve} disabled={busy}>
              <Icon name="check" size={16} /> اعتماد الجدول
            </button>
          )}
          {canBuild && !draft && (
            <button className="btn btn-primary" onClick={startDraft} disabled={busy}>
              <Icon name="plus" size={16} /> {approved ? 'نسخة جديدة' : 'ابدأ مسودة'}
            </button>
          )}
        </div>
      </div>

      <div className="toolbar">
        <div className="toolbar-filters">
          <select className="filter-select" value={termId} onChange={(e) => setTermId(e.target.value)} aria-label="الترم">
            {terms.map((t) => (
              <option key={t.id} value={t.id}>{t.name}</option>
            ))}
          </select>
          <select className="filter-select" value={bookId} onChange={(e) => setBookId(e.target.value)} aria-label="الكتاب">
            {books.map((b) => (
              <option key={b.id} value={b.id}>{b.title}</option>
            ))}
          </select>
        </div>
        <span className="spacer" />
        <p className="footnote">
          {draft
            ? `مسودة نسخة ${draft.version} — ${canApprove ? 'جاهزة للاعتماد' : 'قابلة للتعديل لحد الاعتماد'}`
            : approved
              ? 'النسخة المعتمدة مقفولة: أي تعديل بيعمل نسخة جديدة'
              : 'مفيش جدول للترم والكتاب دول'}
        </p>
      </div>

      {error && <div className="danger-msg">{error}</div>}
      {loading && (
        <div className="loading-state-box">
          <div className="state-box-icon"><Icon name="clock" size={28} /></div>
          <p>جاري التحميل…</p>
        </div>
      )}

      {!loading && sortedShown.length === 0 && (
        <div className="empty-state-box">
          <div className="state-box-icon"><Icon name="calendar" size={30} /></div>
          <h4>مفيش مواعيد امتحان</h4>
          <p>
            {isStudent
              ? 'الجدول بيتعرض بعد ما الأب الكاهن يعتمده.'
              : canBuild
                ? 'ابدأ مسودة وأضف الأيام والمواد.'
                : 'مفيش مسودة مفتوحة على الترم والكتاب دول.'}
          </p>
        </div>
      )}

      {!loading && sortedShown.map((day, di) => (
        <div className="card" key={day.date}>
          <div className="card-title">
            <Icon name="calendar" />
            <span dir="ltr">{day.date}</span>
            {draft && canBuild && (
              <button
                className="btn-icon"
                title="حذف اليوم"
                aria-label={`حذف ${day.date}`}
                style={{ marginInlineStart: 'auto' }}
                onClick={() => setDays((prev) => prev.filter((_, i) => i !== di))}
              >
                <Icon name="cross" size={16} />
              </button>
            )}
          </div>
          <div className="gold-line" />
          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>المادة</th>
                  <th>الوقت</th>
                  <th>ملاحظة</th>
                  {draft && canBuild && <th> </th>}
                </tr>
              </thead>
              <tbody>
                {day.sittings.map((sit, si) => (
                  <tr key={`${day.date}-${sit.subjectKey}-${si}`}>
                    <td data-label="المادة">
                      {draft && canBuild ? (
                        <select
                          className="filter-select"
                          value={sit.subjectKey}
                          onChange={(e) =>
                            setDays((prev) =>
                              prev.map((d, i) =>
                                i !== di
                                  ? d
                                  : {
                                      ...d,
                                      sittings: d.sittings.map((x, j) =>
                                        j !== si
                                          ? x
                                          : {
                                              ...x,
                                              subjectKey: e.target.value,
                                              subjectLabel:
                                                exam.subjects.find((s) => s.key === e.target.value)?.label ??
                                                x.subjectLabel,
                                            },
                                      ),
                                    },
                              ),
                            )
                          }
                        >
                          {exam.subjects.map((s) => (
                            <option key={s.key} value={s.key}>{s.label}</option>
                          ))}
                        </select>
                      ) : (
                        sit.subjectLabel
                      )}
                    </td>
                    <td data-label="الوقت">
                      {draft && canBuild ? (
                        <input
                          className="quick-eval-input"
                          type="text"
                          dir="ltr"
                          placeholder="18:00"
                          value={sit.time}
                          onChange={(e) =>
                            setDays((prev) =>
                              prev.map((d, i) =>
                                i !== di
                                  ? d
                                  : {
                                      ...d,
                                      sittings: d.sittings.map((x, j) =>
                                        j !== si ? x : { ...x, time: e.target.value },
                                      ),
                                    },
                              ),
                            )
                          }
                        />
                      ) : (
                        <span dir="ltr">{sit.time}</span>
                      )}
                    </td>
                    <td data-label="ملاحظة">
                      {draft && canBuild ? (
                        <input
                          type="text"
                          value={sit.note ?? ''}
                          onChange={(e) =>
                            setDays((prev) =>
                              prev.map((d, i) =>
                                i !== di
                                  ? d
                                  : {
                                      ...d,
                                      sittings: d.sittings.map((x, j) =>
                                        j !== si ? x : { ...x, note: e.target.value },
                                      ),
                                    },
                              ),
                            )
                          }
                        />
                      ) : (
                        sit.note || '—'
                      )}
                    </td>
                    {draft && canBuild && (
                      <td>
                        <button
                          className="btn-icon"
                          title="حذف المادة"
                          aria-label={`حذف ${sit.subjectLabel}`}
                          onClick={() =>
                            setDays((prev) =>
                              prev.map((d, i) =>
                                i !== di
                                  ? d
                                  : { ...d, sittings: d.sittings.filter((_, j) => j !== si) },
                              ),
                            )
                          }
                        >
                          <Icon name="cross" size={16} />
                        </button>
                      </td>
                    )}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {draft && canBuild && (
            <button
              className="btn btn-outline"
              style={{ marginTop: 10 }}
              onClick={() =>
                setDays((prev) =>
                  prev.map((d, i) =>
                    i !== di
                      ? d
                      : {
                          ...d,
                          sittings: [
                            ...d.sittings,
                            emptySitting(exam.subjects[0]?.key ?? '', exam.subjects[0]?.label ?? ''),
                          ],
                        },
                  ),
                )
              }
            >
              <Icon name="plus" size={16} /> إضافة مادة في اليوم
            </button>
          )}
        </div>
      ))}

      {!isStudent && !loading && canBuild && (
        <div className="btn-row" style={{ marginBottom: 24 }}>
          {draft && canBuild && (
            <button className="btn btn-primary" onClick={persistDraft} disabled={busy}>
              {busy ? 'جاري الحفظ…' : 'حفظ المسودة'}
            </button>
          )}
          {draft && canBuild && (
            <button
              className="btn btn-outline"
              onClick={() => {
                setDays([
                  ...days,
                  { date: '', sittings: [emptySitting(exam.subjects[0]?.key ?? '', exam.subjects[0]?.label ?? '')] },
                ]);
              }}
            >
              <Icon name="plus" size={16} /> إضافة يوم
            </button>
          )}
        </div>
      )}

      {!isStudent && draft && days.some((d) => !d.date) && (
        <div className="warning-msg">
          فيه يوم من غير تاريخ — اكتب التاريخ بصيغة YYYY-MM-DD قبل الحفظ.
        </div>
      )}

      {approved && !isStudent && (
        <p className="footnote">
          المعتمد: نسخة {approved.version}
          {approved.approvedByName ? ` — اعتمدها ${approved.approvedByName}` : ''}
          {draft ? ` · المسودة المفتوحة نسخة ${draft.version}` : ''}
        </p>
      )}
    </>
  );
}
