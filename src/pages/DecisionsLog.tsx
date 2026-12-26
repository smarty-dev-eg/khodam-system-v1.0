import { useEffect, useMemo, useState } from 'react';
import Icon from '../components/Icon';
import { useAuth } from '../lib/auth';
import { listBooks, listApprovedSchedules, type BookOption } from '../lib/examSchedule';
import { listCorrections } from '../lib/correctionRequests';
import { listAllLeaves } from '../lib/studentLeaves';
import { listStudents } from '../lib/data';
import { listGraduations } from '../lib/graduation';
import { listRecentAudit } from '../lib/markRequests';
import { listApprovedResultCycles } from '../lib/resultCycle';
import {
  POLICY_ITEMS,
  openCount,
  settledCount,
  mustDecideNow,
  PRIORITY_LABEL,
  type PolicyState,
} from '../lib/policyLog';
import type { Role } from '../lib/types';

/**
 * سجل القرارات (§18.5): كل قرار اتاخد في النظام في مكان واحد — اعتماد نتائج،
 * اعتماد جدول، تخرج، تأجيل/انقطاع/عودة، طلبات تصحيح، وتعديلات درجات.
 * الشاشة للقراءة بس، ومبنية من السجلات الموجودة نفسها مش من سجل مكتوب لوحده،
 * فمفيش قرار بيظهر مرتين ولا قرار بيغيب.
 */

const VIEWERS: Role[] = ['amin', 'priest', 'developer'];

interface Row {
  id: string;
  at: string;
  kind: string;
  subject: string;
  decision: string;
  by: string;
  note: string;
}

/** تاريخ من نص أو من Firestore Timestamp، ولو مش معروف بيرجع فاضي. */
function atText(value: unknown): string {
  if (!value) return '';
  if (typeof value === 'string') return value.slice(0, 10);
  const v = value as { seconds?: number; toDate?: () => Date };
  if (typeof v.toDate === 'function') {
    try {
      return v.toDate().toISOString().slice(0, 10);
    } catch {
      return '';
    }
  }
  if (typeof v.seconds === 'number') return new Date(v.seconds * 1000).toISOString().slice(0, 10);
  return '';
}

const CORRECTION_DECISION: Record<string, string> = {
  accepted: 'قبول',
  rejected: 'رفض',
  executed: 'تنفيذ',
  closed: 'إغلاق',
};

const LEAVE_KIND: Record<string, string> = {
  postpone: 'تأجيل',
  interrupt: 'انقطاع',
  return: 'عودة',
};

export default function DecisionsLog() {
  const { profile } = useAuth();

  const [rows, setRows] = useState<Row[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [search, setSearch] = useState('');
  const [policyTab, setPolicyTab] = useState<PolicyState>('open');
  const [kind, setKind] = useState('all');

  const canView = Boolean(profile && VIEWERS.includes(profile.role));

  useEffect(() => {
    if (!canView) {
      setLoading(false);
      return;
    }
    let alive = true;
    (async () => {
      setLoading(true);
      setError(null);
      try {
        const [corrections, leaves, graduations, schedules, books, results, audit, students] = await Promise.all([
          listCorrections(),
          listAllLeaves(),
          listGraduations(),
          listApprovedSchedules(),
          listBooks(),
          listApprovedResultCycles(),
          listRecentAudit(200),
          listStudents(),
        ]);
        if (!alive) return;
        const bookName = (id: string) => books.find((b: BookOption) => b.id === id)?.title ?? id;
        const studentName = (id?: string) => students.find((st) => st.id === id)?.name ?? '';
        const all: Row[] = [];

        for (const c of corrections) {
          if (!['accepted', 'rejected', 'executed', 'closed'].includes(c.state)) continue;
          all.push({
            id: `corr-${c.id}`,
            at: atText(c.decision?.at ?? c.updatedAt),
            kind: 'طلب تصحيح',
            subject: c.studentName || c.target,
            decision: CORRECTION_DECISION[c.state] ?? c.state,
            by: c.decision?.byName ?? '',
            note: c.decision?.reason || c.reason,
          });
        }

        for (const l of leaves) {
          if (l.decision === 'pending') continue;
          all.push({
            id: `leave-${l.id}`,
            at: atText(l.decidedAt ?? l.createdAt),
            kind: LEAVE_KIND[l.kind] ?? l.kind,
            subject: l.studentName,
            decision: l.decision === 'approved' ? 'موافقة' : 'رفض',
            by: l.decidedByName ?? '',
            note: l.decisionNote || l.reason,
          });
        }

        for (const g of graduations) {
          all.push({
            id: `grad-${g.id}`,
            at: atText(g.approvedAt),
            kind: 'تخرج',
            subject: g.studentName,
            decision: 'اعتماد',
            by: g.approvedByName,
            note: g.note || `كتب ${g.booksPassed} من ${g.booksRequired}`,
          });
        }

        for (const s of schedules) {
          all.push({
            id: `sched-${s.id}`,
            at: atText(s.approvedAt),
            kind: 'جدول امتحانات',
            subject: bookName(s.bookId),
            decision: 'اعتماد',
            by: s.approvedByName ?? '',
            note: `نسخة ${s.version}`,
          });
        }

        for (const r of results) {
          all.push({
            id: `res-${r.id}`,
            at: atText(r.approvedAt),
            kind: 'نتائج ترم',
            subject: r.batchName || r.batchId,
            decision: 'اعتماد',
            by: r.approvedByName ?? '',
            note: `${r.termName || r.termId} · نسخة ${r.version} · ${r.counts.total} دارس`,
          });
        }

        for (const a of audit) {
          all.push({
            id: `audit-${a.id}`,
            at: atText(a.at),
            kind: 'درجة امتحان',
            subject: studentName(a.studentId) || a.requestedByName || '',
            decision: a.action === 'examMark.approve' ? 'اعتماد' : 'رفض',
            by: a.decidedByName ?? '',
            note: a.note || (a.newMark !== undefined ? `الدرجة الجديدة ${a.newMark}` : ''),
          });
        }

        setRows(all.sort((x, y) => (y.at || '').localeCompare(x.at || '')));
      } catch (e) {
        if (alive) setError((e as Error).message);
      } finally {
        if (alive) setLoading(false);
      }
    })();
    return () => {
      alive = false;
    };
  }, [canView]);

  const kinds = useMemo(() => Array.from(new Set(rows.map((r) => r.kind))), [rows]);

  const shown = useMemo(() => {
    const q = search.trim();
    return rows.filter(
      (r) =>
        (kind === 'all' || r.kind === kind) &&
        (!q || r.subject.includes(q) || r.by.includes(q) || r.note.includes(q)),
    );
  }, [rows, kind, search]);

  if (!canView) {
    return (
      <div className="empty-state-box">
        <div className="state-box-icon"><Icon name="lock" size={30} /></div>
        <p>الشاشة دي للأب الكاهن وأمين الخدمة ومسؤول النظام.</p>
      </div>
    );
  }

  return (
    <>
      <div className="page-head">
        <div>
          <h1>سجل القرارات</h1>
          <p className="sub">{shown.length} قرار — من السجلات نفسها، مش إدخال يدوي.</p>
        </div>
      </div>

      {error && <div className="danger-msg">{error}</div>}

      <div className="toolbar">
        <div className="toolbar-filters">
          <label className="lbl" htmlFor="decisions-kind">النوع</label>
          <select id="decisions-kind" className="filter-select" value={kind} onChange={(e) => setKind(e.target.value)}>
            <option value="all">كل الأنواع</option>
            {kinds.map((k) => (
              <option key={k} value={k}>{k}</option>
            ))}
          </select>
          <input
            className="filter-select"
            type="search"
            placeholder="اسم أو ملاحظة"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
        </div>
      </div>

      {loading ? (
        <div className="loading-state-box">
          <div className="state-box-icon"><Icon name="clock" size={30} /></div>
          <p>جاري التحميل…</p>
        </div>
      ) : (
        <div className="card">
          <div className="card-title"><Icon name="clipboard" size={18} /> القرارات</div>
          <div className="gold-line" />
          <p className="card-note">
            كل صف قرار اتاخد فعلًا: مين قرره وامتى وعلى مين. مفيش حذف — القرار لو اتغيّر بيفضل
            القديم في سجله الأصلي والتغيير بيبان في سجل التصحيحات.
          </p>
          <div className="table-wrap">
            <table>
              <thead>
                <tr><th>التاريخ</th><th>النوع</th><th>الموضوع</th><th>القرار</th><th>مين قرر</th><th>ملاحظة</th></tr>
              </thead>
              <tbody>
                {shown.map((r) => (
                  <tr key={r.id}>
                    <td data-label="التاريخ">{r.at || '—'}</td>
                    <td data-label="النوع">{r.kind}</td>
                    <td data-label="الموضوع">{r.subject || '—'}</td>
                    <td data-label="القرار">
                      <span className={`badge ${r.decision === 'رفض' ? 'badge-danger' : 'badge-success'}`}>
                        {r.decision}
                      </span>
                    </td>
                    <td data-label="مين قرر">{r.by || '—'}</td>
                    <td data-label="ملاحظة">{r.note || '—'}</td>
                  </tr>
                ))}
                {!shown.length && (
                  <tr><td colSpan={6}>مفيش قرارات مطابقة للفلتر.</td></tr>
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}
      <div className="card" style={{ marginTop: 16 }}>
        <div className="card-title">
          <Icon name="target" size={18} /> نقاط محتاجة قرار ({openCount()})
        </div>
        <div className="gold-line" />
        <p className="card-note">
          دي النقاط اللي الماستر برومبت سايبها مفتوحة أو متعارضة (§19). منها <strong>{mustDecideNow().length}</strong>{' '}
          لازم تتقرر قبل أول سبت — لأن الافتراضي فيها إما بيحسب رقم غلط أو بيبني هيكل بيتغير بعدين
          بمشقة — والباقي ممكن يمشي على الافتراضي ويتغير من الإعدادات في أي وقت. لحد ما تتقرر،
          النظام ماشي على اللي محسوم بس، ومفيش قاعدة مخترعة في الكود.
        </p>
        <div className="tabs">
          <button
            type="button"
            className={`tab${policyTab === 'open' ? ' active' : ''}`}
            onClick={() => setPolicyTab('open')}
          >
            مستني قرار ({openCount()})
          </button>
          <button
            type="button"
            className={`tab${policyTab === 'settled' ? ' active' : ''}`}
            onClick={() => setPolicyTab('settled')}
          >
            محسوم ومطبّق ({settledCount()})
          </button>
        </div>
        <div className="table-wrap">
          <table>
            <thead>
              <tr>
                <th>الموضوع</th>
                <th>النقطة</th>
                <th>{policyTab === 'open' ? 'المطلوب' : 'فين بيتظبط'}</th>
              </tr>
            </thead>
            <tbody>
              {(policyTab === 'open'
                ? POLICY_ITEMS.filter((i) => i.state === 'open').sort(
                    (a, b) => (a.priority === 'now' ? 0 : 1) - (b.priority === 'now' ? 0 : 1),
                  )
                : POLICY_ITEMS.filter((i) => i.state === 'settled')
              ).map((i) => (
                <tr key={i.id}>
                  <td data-label="الموضوع">
                    {i.topic}
                    {i.state === 'open' && i.priority && (
                      <div>
                        <span className={`chip${i.priority === 'now' ? ' warn' : ''}`}>
                          {PRIORITY_LABEL[i.priority]}
                        </span>
                      </div>
                    )}
                  </td>
                  <td data-label="النقطة">{i.text}</td>
                  <td data-label={policyTab === 'open' ? 'المطلوب' : 'فين بيتظبط'}>
                    {policyTab === 'open' ? i.needed : i.where}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </>
  );
}
