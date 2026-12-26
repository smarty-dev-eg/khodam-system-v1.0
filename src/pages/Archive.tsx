import { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { useAuth } from '../lib/auth';
import { useSettings } from '../lib/settings';
import { serviceInfo } from '../lib/service';
import { listBatches, listStudents } from '../lib/data';
import { listAllAttempts, type Attempt } from '../lib/attempts';
import {
  LEAVE_DECISION_CLASS,
  LEAVE_DECISION_LABEL,
  LEAVE_KIND_LABEL,
  listAllLeaves,
  type StudentLeave,
} from '../lib/studentLeaves';
import {
  CORRECTION_STATE_LABEL,
  CORRECTION_TYPE_LABEL,
  listCorrections,
  type CorrectionRequest,
} from '../lib/correctionRequests';
import { dutyState, listDuties, listDelegations, type Delegation, type Duty } from '../lib/duties';
import {
  ARCHIVE_STATUS_LABEL,
  archivedStudents,
  archiveTotals,
  batchArchiveRows,
  matchesQuery,
  setBatchArchived,
} from '../lib/archive';
import { useToast } from '../components/Toast';
import { downloadCsv } from '../lib/csv';
import Icon from '../components/Icon';
import type { Batch, Student } from '../lib/types';

/**
 * الأرشيف التاريخي (§15.1) والأرشفة (§15.4).
 * الشاشة قراءة بس، ما عدا أرشفة الدفعة وإرجاعها: مفيش أي حذف من هنا،
 * والأرشفة بتعلّم الدفعة ومابتلمسش ملفات الدارسين ولا سجلاتهم.
 */

type ArchiveTab = 'files' | 'batches' | 'attempts' | 'leaves' | 'corrections' | 'duties';

const TABS: { key: ArchiveTab; label: string }[] = [
  { key: 'files', label: 'ملفات الدارسين' },
  { key: 'batches', label: 'الدفعات' },
  { key: 'attempts', label: 'محاولات الدراسة' },
  { key: 'leaves', label: 'التأجيل والانقطاع والعودة' },
  { key: 'corrections', label: 'طلبات التصحيح' },
  { key: 'duties', label: 'الاعتمادات والتفويضات' },
];

const ATTEMPT_STATUS_LABEL: Record<string, string> = {
  active: 'جارية',
  repeating: 'إعادة',
  completed: 'خلصت',
  withdrawn: 'منسحبة',
};

export default function Archive() {
  const { profile } = useAuth();
  const { settings } = useSettings();
  const toast = useToast();
  const churchName = serviceInfo(settings).name;

  const [tab, setTab] = useState<ArchiveTab>('files');
  const [q, setQ] = useState('');
  const [students, setStudents] = useState<Student[]>([]);
  const [batches, setBatches] = useState<Batch[]>([]);
  const [attempts, setAttempts] = useState<Attempt[]>([]);
  const [leaves, setLeaves] = useState<StudentLeave[]>([]);
  const [corrections, setCorrections] = useState<CorrectionRequest[]>([]);
  const [duties, setDuties] = useState<Duty[]>([]);
  const [delegations, setDelegations] = useState<Delegation[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [busyBatch, setBusyBatch] = useState('');

  const canArchiveBatch = profile?.role === 'priest' || profile?.role === 'developer';

  const load = () => {
    setLoading(true);
    setError(null);
    Promise.all([
      listStudents(),
      listBatches(),
      listAllAttempts().catch(() => []),
      listAllLeaves().catch(() => []),
      listCorrections().catch(() => []),
      listDuties().catch(() => []),
      listDelegations().catch(() => []),
    ])
      .then(([st, bt, at, lv, cr, du, dl]) => {
        setStudents(st);
        setBatches(bt);
        setAttempts(at as Attempt[]);
        setLeaves(lv as StudentLeave[]);
        setCorrections(cr as CorrectionRequest[]);
        setDuties(du as Duty[]);
        setDelegations(dl as Delegation[]);
      })
      .catch((e: Error) => setError(e.message))
      .finally(() => setLoading(false));
  };

  useEffect(load, []);

  const files = useMemo(() => archivedStudents(students, q), [students, q]);
  const batchRows = useMemo(() => batchArchiveRows(batches, students, q), [batches, students, q]);
  const totals = useMemo(() => archiveTotals(students, batchRows), [students, batchRows]);

  const attemptRows = useMemo(() => {
    const name = new Map(students.map((s) => [s.id, s]));
    return attempts
      .filter((a) => matchesQuery({ name: a.studentName || name.get(a.studentId)?.name, code: name.get(a.studentId)?.code }, q))
      .sort((a, b) => (a.studentName ?? '').localeCompare(b.studentName ?? '', 'ar') || a.sequence - b.sequence);
  }, [attempts, students, q]);

  const leaveRows = useMemo(
    () =>
      leaves
        .filter((l) => matchesQuery({ name: l.studentName }, q))
        .sort((a, b) => String(b.startDate ?? '').localeCompare(String(a.startDate ?? ''))),
    [leaves, q],
  );

  const correctionRows = useMemo(
    () =>
      corrections
        .filter((c) => matchesQuery({ name: c.studentName, code: c.target }, q))
        .sort((a, b) => String(b.id).localeCompare(String(a.id))),
    [corrections, q],
  );

  const dutyRows = useMemo(
    () =>
      duties
        .filter((d) => matchesQuery({ name: d.personName, code: d.typeLabel }, q))
        .sort((a, b) => String(b.startDate).localeCompare(String(a.startDate))),
    [duties, q],
  );

  const delegationRows = useMemo(
    () => delegations.filter((d) => matchesQuery({ name: d.delegateName, code: d.scopeLabel }, q)),
    [delegations, q],
  );

  const toggleBatch = async (row: { id: string; name: string; archived: boolean }) => {
    if (!profile) return;
    setBusyBatch(row.id);
    try {
      await setBatchArchived(row.id, !row.archived, { uid: profile.uid, name: profile.name || profile.email });
      toast.push(row.archived ? 'الدفعة رجعت مفتوحة.' : 'الدفعة اتأرشفت. مفيش أي سجل اتحذف.');
      load();
    } catch (e) {
      toast.push((e as Error).message);
    } finally {
      setBusyBatch('');
    }
  };

  /** تصدير القسم المفتوح — نفس أعمدة الجدول اللي على الشاشة. */
  const exportCsv = () => {
    const batchName = (id?: string) => batches.find((b) => b.id === id)?.name ?? '';
    if (tab === 'files') {
      downloadCsv(
        'أرشيف-الدارسين.csv',
        ['الدارس', 'الكود', 'الحالة', 'الدفعة'],
        files.map((s) => [s.name, s.code, ARCHIVE_STATUS_LABEL[s.status] ?? s.status, batchName(s.batchId)]),
      );
      return;
    }
    if (tab === 'batches') {
      downloadCsv(
        'أرشيف-الدفعات.csv',
        ['الدفعة', 'الدارسين', 'منتظم', 'خريج', 'خارج الخدمة', 'الحالة'],
        batchRows.map((r) => [r.name, r.total, r.active, r.graduated, r.out, r.archived ? 'مؤرشفة' : 'مفتوحة']),
      );
      return;
    }
    if (tab === 'attempts') {
      downloadCsv(
        'محاولات-الدراسة.csv',
        ['الدارس', 'المحاولة', 'الترم', 'الكتاب', 'الحالة'],
        attemptRows.map((a) => [
          a.studentName || students.find((x) => x.id === a.studentId)?.name || '',
          a.sequence,
          a.termId,
          a.bookTitle ?? a.bookId,
          ATTEMPT_STATUS_LABEL[a.status] ?? a.status,
        ]),
      );
      return;
    }
    if (tab === 'leaves') {
      downloadCsv(
        'قرارات-التأجيل.csv',
        ['الدارس', 'النوع', 'السبب', 'من', 'إلى', 'القرار', 'صاحب القرار'],
        leaveRows.map((l) => [
          l.studentName,
          LEAVE_KIND_LABEL[l.kind],
          l.reason,
          l.startDate ?? '',
          l.endDate ?? '',
          LEAVE_DECISION_LABEL[l.decision],
          l.decidedByName ?? '',
        ]),
      );
      return;
    }
    if (tab === 'corrections') {
      downloadCsv(
        'طلبات-التصحيح.csv',
        ['الطلب', 'النوع', 'الدارس', 'مقدم الطلب', 'الحالة'],
        correctionRows.map((c) => [
          c.target,
          CORRECTION_TYPE_LABEL[c.type] ?? c.type,
          c.studentName ?? '',
          c.requesterName,
          CORRECTION_STATE_LABEL[c.state] ?? c.state,
        ]),
      );
      return;
    }
    downloadCsv(
      'التكليفات-والتفويضات.csv',
      ['النوع', 'الشخص', 'من', 'النطاق', 'من تاريخ', 'إلى تاريخ', 'الحالة'],
      [
        ...dutyRows.map((d) => [
          'تكليف',
          d.personName,
          d.issuedByName,
          d.scopeLabel,
          d.startDate,
          d.endDate,
          dutyState(d) === 'active' ? 'سارية' : d.state === 'ended' ? 'منتهية' : d.state,
        ]),
        ...delegationRows.map((d) => [
          'تفويض',
          d.delegateName,
          d.grantorName,
          d.scopeLabel,
          d.startDate,
          d.endDate,
          d.state === 'active' ? 'سارية' : d.state === 'revoked' ? 'ملغاة' : 'منتهية',
        ]),
      ],
    );
  };

  return (
    <>
      <div className="page-head">
        <div>
          <h1>الأرشيف</h1>
          <p className="sub">تاريخ الخدمة كما هو — مفيش سجل رسمي بيتحذف، والأرشفة بتعلّم مش بتمسح.</p>
        </div>
        <div className="acts print-actions">
          <button className="btn btn-outline" onClick={() => window.print()}>
            <Icon name="folder" size={16} /> طباعة
          </button>
          <button className="btn btn-primary" onClick={exportCsv}>
            تصدير CSV
          </button>
        </div>
      </div>

      <div className="tabs print-actions" style={{ marginBottom: 12 }}>
        {TABS.map((t) => (
          <button key={t.key} className={tab === t.key ? 'active' : ''} onClick={() => setTab(t.key)}>
            {t.label}
          </button>
        ))}
      </div>

      <div className="toolbar print-actions">
        <div className="toolbar-filters">
          <input
            className="filter-select"
            type="search"
            placeholder="بحث بالاسم أو الكود"
            value={q}
            onChange={(e) => setQ(e.target.value)}
            aria-label="بحث"
          />
        </div>
      </div>

      {error && <div className="danger-msg">{error}</div>}
      {loading && (
        <div className="loading-state-box">
          <div className="state-box-icon"><Icon name="clock" size={28} /></div>
          <p>جاري التجميع…</p>
        </div>
      )}

      {!loading && tab === 'files' && (
        <div className="card print-area">
          <div className="print-head">
            <div className="print-church">{churchName}</div>
            <div className="print-title">أرشيف ملفات الدارسين</div>
          </div>
          <div className="card-title">
            <Icon name="folder" /> ملفات مؤرشفة — {files.length}
          </div>
          <div className="gold-line" />
          <p className="card-note">
            خريج {totals.graduated} · خارج الخدمة {totals.out}. الملف بيدخل الأرشيف لما حالة الدارس
            تتغير (تخرج/انقطاع/انسحاب/تأجيل)، وسجلاته بتبقى قابلة للرجوع زي ما هي.
          </p>
          <div className="table-wrap">
            <table>
              <thead>
                <tr><th>الدارس</th><th>الكود</th><th>الحالة</th><th>الدفعة</th><th>الملف</th></tr>
              </thead>
              <tbody>
                {files.map((s) => (
                  <tr key={s.id}>
                    <td data-label="الدارس">{s.name}</td>
                    <td data-label="الكود" className="cw-code">{s.code}</td>
                    <td data-label="الحالة">{ARCHIVE_STATUS_LABEL[s.status] ?? s.status}</td>
                    <td data-label="الدفعة">{batches.find((b) => b.id === s.batchId)?.name ?? '—'}</td>
                    <td data-label="الملف">
                      <Link className="btn-icon" to={`/app/students/${s.id}`} title="فتح الملف">
                        <Icon name="user" size={16} />
                      </Link>
                    </td>
                  </tr>
                ))}
                {!files.length && <tr><td colSpan={5}>مفيش ملفات مطابقة.</td></tr>}
              </tbody>
            </table>
          </div>
          <div className="print-sign">
            <span>التاريخ: {new Date().toLocaleDateString('ar-EG')}</span>
            <span>أعدّه: {profile?.name || profile?.email || '—'}</span>
          </div>
        </div>
      )}

      {!loading && tab === 'batches' && (
        <div className="card print-area">
          <div className="print-head">
            <div className="print-church">{churchName}</div>
            <div className="print-title">أرشيف الدفعات</div>
          </div>
          <div className="card-title">
            <Icon name="layers" /> الدفعات — {batchRows.length} · مقفولة {totals.closedBatches}
          </div>
          <div className="gold-line" />
          <p className="card-note">
            أرشفة الدفعة بتقفلها في الأرشيف ومابتلمسش ملفات دارسيها ولا سجلاتهم. الإرجاع بيفتحها تاني.
            {!canArchiveBatch ? ' الأرشفة والإرجاع للأب الكاهن أو مسؤول النظام بس.' : ''}
          </p>
          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>الدفعة</th>
                  <th>الدارسين</th>
                  <th>منتظم</th>
                  <th>خريج</th>
                  <th>خارج الخدمة</th>
                  <th>الحالة</th>
                  {canArchiveBatch && <th className="print-actions">إجراء</th>}
                </tr>
              </thead>
              <tbody>
                {batchRows.map((r) => (
                  <tr key={r.id}>
                    <td data-label="الدفعة">{r.name}</td>
                    <td data-label="الدارسين">{r.total}</td>
                    <td data-label="منتظم">{r.active}</td>
                    <td data-label="خريج">{r.graduated}</td>
                    <td data-label="خارج الخدمة">{r.out}</td>
                    <td data-label="الحالة">
                      <span className={`badge ${r.archived ? 'badge-info' : 'badge-success'}`}>
                        {r.archived ? 'مؤرشفة' : 'مفتوحة'}
                      </span>
                    </td>
                    {canArchiveBatch && (
                      <td data-label="إجراء" className="print-actions">
                        <button
                          className="btn btn-outline"
                          disabled={busyBatch === r.id}
                          onClick={() => toggleBatch(r)}
                        >
                          {r.archived ? 'إرجاع' : 'أرشفة'}
                        </button>
                      </td>
                    )}
                  </tr>
                ))}
                {!batchRows.length && <tr><td colSpan={7}>مفيش دفعات مطابقة.</td></tr>}
              </tbody>
            </table>
          </div>
          <div className="print-sign">
            <span>التاريخ: {new Date().toLocaleDateString('ar-EG')}</span>
            <span>أعدّه: {profile?.name || profile?.email || '—'}</span>
          </div>
        </div>
      )}

      {!loading && tab === 'attempts' && (
        <div className="card print-area">
          <div className="print-head">
            <div className="print-church">{churchName}</div>
            <div className="print-title">محاولات الدراسة</div>
          </div>
          <div className="card-title">
            <Icon name="layers" /> محاولات الدراسة — {attemptRows.length}
          </div>
          <div className="gold-line" />
          <div className="table-wrap">
            <table>
              <thead>
                <tr><th>الدارس</th><th>المحاولة</th><th>الترم</th><th>الكتاب</th><th>الحالة</th></tr>
              </thead>
              <tbody>
                {attemptRows.map((a) => (
                  <tr key={a.id}>
                    <td data-label="الدارس">{a.studentName || students.find((s) => s.id === a.studentId)?.name || '—'}</td>
                    <td data-label="المحاولة">{a.sequence}</td>
                    <td data-label="الترم">{a.termId}</td>
                    <td data-label="الكتاب">{a.bookTitle ?? a.bookId}</td>
                    <td data-label="الحالة">{ATTEMPT_STATUS_LABEL[a.status] ?? a.status}</td>
                  </tr>
                ))}
                {!attemptRows.length && <tr><td colSpan={5}>مفيش محاولات مطابقة.</td></tr>}
              </tbody>
            </table>
          </div>
          <div className="print-sign">
            <span>التاريخ: {new Date().toLocaleDateString('ar-EG')}</span>
            <span>أعدّه: {profile?.name || profile?.email || '—'}</span>
          </div>
        </div>
      )}

      {!loading && tab === 'leaves' && (
        <div className="card print-area">
          <div className="print-head">
            <div className="print-church">{churchName}</div>
            <div className="print-title">قرارات التأجيل والانقطاع والعودة</div>
          </div>
          <div className="card-title">
            <Icon name="calendar" /> القرارات — {leaveRows.length}
          </div>
          <div className="gold-line" />
          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>الدارس</th><th>النوع</th><th>السبب</th><th>من</th><th>إلى</th><th>القرار</th><th>صاحب القرار</th>
                </tr>
              </thead>
              <tbody>
                {leaveRows.map((l) => (
                  <tr key={l.id}>
                    <td data-label="الدارس">{l.studentName}</td>
                    <td data-label="النوع">{LEAVE_KIND_LABEL[l.kind]}</td>
                    <td data-label="السبب">{l.reason}</td>
                    <td data-label="من">{l.startDate ?? '—'}</td>
                    <td data-label="إلى">{l.endDate ?? '—'}</td>
                    <td data-label="القرار">
                      <span className={`badge ${LEAVE_DECISION_CLASS[l.decision]}`}>
                        {LEAVE_DECISION_LABEL[l.decision]}
                      </span>
                    </td>
                    <td data-label="صاحب القرار">{l.decidedByName ?? '—'}</td>
                  </tr>
                ))}
                {!leaveRows.length && <tr><td colSpan={7}>مفيش قرارات مسجلة.</td></tr>}
              </tbody>
            </table>
          </div>
          <div className="print-sign">
            <span>التاريخ: {new Date().toLocaleDateString('ar-EG')}</span>
            <span>أعدّه: {profile?.name || profile?.email || '—'}</span>
          </div>
        </div>
      )}

      {!loading && tab === 'corrections' && (
        <div className="card print-area">
          <div className="print-head">
            <div className="print-church">{churchName}</div>
            <div className="print-title">سجل طلبات التصحيح</div>
          </div>
          <div className="card-title">
            <Icon name="inbox" /> طلبات التصحيح — {correctionRows.length}
          </div>
          <div className="gold-line" />
          <div className="table-wrap">
            <table>
              <thead>
                <tr><th>الطلب</th><th>النوع</th><th>الدارس</th><th>مقدم الطلب</th><th>الحالة</th></tr>
              </thead>
              <tbody>
                {correctionRows.map((c) => (
                  <tr key={c.id}>
                    <td data-label="الطلب">{c.target}</td>
                    <td data-label="النوع">{CORRECTION_TYPE_LABEL[c.type] ?? c.type}</td>
                    <td data-label="الدارس">{c.studentName ?? '—'}</td>
                    <td data-label="مقدم الطلب">{c.requesterName}</td>
                    <td data-label="الحالة">{CORRECTION_STATE_LABEL[c.state] ?? c.state}</td>
                  </tr>
                ))}
                {!correctionRows.length && <tr><td colSpan={5}>مفيش طلبات مسجلة.</td></tr>}
              </tbody>
            </table>
          </div>
          <div className="print-sign">
            <span>التاريخ: {new Date().toLocaleDateString('ar-EG')}</span>
            <span>أعدّه: {profile?.name || profile?.email || '—'}</span>
          </div>
        </div>
      )}

      {!loading && tab === 'duties' && (
        <>
          <div className="card print-area">
            <div className="print-head">
              <div className="print-church">{churchName}</div>
              <div className="print-title">الاعتمادات والتكليفات</div>
            </div>
            <div className="card-title">
              <Icon name="users" /> التكليفات — {dutyRows.length}
            </div>
            <div className="gold-line" />
            <div className="table-wrap">
              <table>
                <thead>
                  <tr><th>الشخص</th><th>المهمة</th><th>النطاق</th><th>من</th><th>إلى</th><th>الحالة</th></tr>
                </thead>
                <tbody>
                  {dutyRows.map((d) => (
                    <tr key={d.id}>
                      <td data-label="الشخص">{d.personName}</td>
                      <td data-label="المهمة">{d.typeLabel}</td>
                      <td data-label="النطاق">{d.scopeLabel}</td>
                      <td data-label="من">{d.startDate}</td>
                      <td data-label="إلى">{d.endDate}</td>
                      <td data-label="الحالة">
                        {dutyState(d) === 'active' ? 'سارية' : d.state === 'ended' ? 'منتهية' : d.state}
                      </td>
                    </tr>
                  ))}
                  {!dutyRows.length && <tr><td colSpan={6}>مفيش تكليفات مسجلة.</td></tr>}
                </tbody>
              </table>
            </div>
          </div>

          <div className="card print-area">
            <div className="card-title">
              <Icon name="lock" /> التفويضات — {delegationRows.length}
            </div>
            <div className="gold-line" />
            <div className="table-wrap">
              <table>
                <thead>
                  <tr><th>المفوَّض</th><th>من</th><th>النطاق</th><th>الصلاحيات</th><th>من تاريخ</th><th>إلى تاريخ</th><th>الحالة</th></tr>
                </thead>
                <tbody>
                  {delegationRows.map((d) => (
                    <tr key={d.id}>
                      <td data-label="المفوَّض">{d.delegateName}</td>
                      <td data-label="من">{d.grantorName}</td>
                      <td data-label="النطاق">{d.scopeLabel}</td>
                      <td data-label="الصلاحيات">{d.permissions.length}</td>
                      <td data-label="من تاريخ">{d.startDate}</td>
                      <td data-label="إلى تاريخ">{d.endDate}</td>
                      <td data-label="الحالة">
                        {d.state === 'active' ? 'سارية' : d.state === 'revoked' ? 'ملغاة' : 'منتهية'}
                      </td>
                    </tr>
                  ))}
                  {!delegationRows.length && <tr><td colSpan={7}>مفيش تفويضات مسجلة.</td></tr>}
                </tbody>
              </table>
            </div>
            <div className="print-sign">
              <span>التاريخ: {new Date().toLocaleDateString('ar-EG')}</span>
              <span>أعدّه: {profile?.name || profile?.email || '—'}</span>
            </div>
          </div>
        </>
      )}
    </>
  );
}
