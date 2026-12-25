import { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import Icon from '../components/Icon';
import { can, useAuth } from '../lib/auth';
import {
  APPLICATION_STATE_CLASS,
  APPLICATION_STATE_LABEL,
  APPLICATION_STATE_ORDER,
  countByState,
  lastStep,
  listApplications,
  tsMillis,
  type Application,
  type ApplicationState,
} from '../lib/applications';

/**
 * شاشة مراجعة طلبات الالتحاق — الخطوة ٤ من مسار الطلب.
 * القايمة بتعرض كل الطلبات بعدّادات لكل حالة، والطلب نفسه بيتفتح
 * على صفحة فيها بيانات المتقدم وسجل الخطوات والإجراءات المتاحة.
 */

const FILTERS: (ApplicationState | 'all')[] = ['all', ...APPLICATION_STATE_ORDER];

function formatDate(value: unknown): string {
  const ms = tsMillis(value);
  if (!ms) return '—';
  return new Date(ms).toLocaleDateString('ar-EG', { day: 'numeric', month: 'short', year: 'numeric' });
}

export default function Applications() {
  const { profile } = useAuth();
  const [apps, setApps] = useState<Application[]>([]);
  const [filter, setFilter] = useState<ApplicationState | 'all'>('all');
  const [q, setQ] = useState('');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const allowed = can.reviewApplications(profile?.role);

  useEffect(() => {
    if (!allowed) {
      setLoading(false);
      return;
    }
    listApplications()
      .then(setApps)
      .catch((e: Error) => setError(e.message))
      .finally(() => setLoading(false));
  }, [allowed]);

  const counts = useMemo(() => countByState(apps), [apps]);

  const rows = useMemo(() => {
    const term = q.trim().toLowerCase();
    return apps.filter((a) => {
      if (filter !== 'all' && a.state !== filter) return false;
      if (!term) return true;
      return (
        a.applicant.name.toLowerCase().includes(term) ||
        (a.applicant.phone ?? '').includes(term) ||
        a.code.toLowerCase().includes(term)
      );
    });
  }, [apps, filter, q]);

  if (!allowed) {
    return (
      <div className="container">
        <div className="empty-state-box">
          <div className="state-box-icon"><Icon name="lock" size={30} /></div>
          <h4>مراجعة الطلبات مش من صلاحيتك</h4>
          <p>الشاشة دي لأمين الخدمة والمساعد والأب الكاهن.</p>
        </div>
      </div>
    );
  }

  return (
    <>
      <div className="page-head">
        <div>
          <h1>طلبات الالتحاق</h1>
          <p className="sub">
            {apps.length} طلب مسجل · {counts.new} جديد · {counts.reviewing + counts.needsInfo + counts.interview} تحت
            الإجراء
          </p>
        </div>
        <div className="acts">
          <Link className="btn btn-outline" to="/apply" target="_blank" rel="noreferrer">
            <Icon name="pencil" size={16} /> صفحة التقديم
          </Link>
        </div>
      </div>

      <div className="stats">
        {(['new', 'reviewing', 'needsInfo', 'interview'] as ApplicationState[]).map((s) => (
          <button
            key={s}
            type="button"
            className="stat"
            style={{ textAlign: 'inherit', cursor: 'pointer', font: 'inherit' }}
            onClick={() => setFilter(filter === s ? 'all' : s)}
          >
            <div className="n">{counts[s]}</div>
            <div className="l">{APPLICATION_STATE_LABEL[s]}</div>
          </button>
        ))}
      </div>

      <div className="card">
        <div className="btn-row" style={{ marginBottom: 14 }}>
          {FILTERS.map((f) => (
            <button
              key={f}
              type="button"
              className={`btn btn-sm ${filter === f ? 'btn-primary' : 'btn-outline'}`}
              onClick={() => setFilter(f)}
            >
              {f === 'all' ? `الكل (${apps.length})` : `${APPLICATION_STATE_LABEL[f]} (${counts[f]})`}
            </button>
          ))}
        </div>

        <label className="search" style={{ display: 'block', marginBottom: 16 }}>
          <input
            type="search"
            value={q}
            onChange={(e) => setQ(e.target.value)}
            placeholder="بحث بالاسم أو التليفون أو رمز الطلب"
            aria-label="بحث في الطلبات"
            style={{ width: '100%' }}
          />
        </label>

        {error && <div className="danger-msg">{error}</div>}
        {loading && <p className="footnote">جاري التحميل…</p>}

        {!loading && rows.length === 0 && (
          <div className="empty-state-box">
            <div className="state-box-icon"><Icon name="inbox" size={30} /></div>
            <h4>مفيش طلبات في الحالة دي</h4>
            <p>الطلبات اللي بتتقدم من صفحة التقديم بتظهر هنا على طول.</p>
          </div>
        )}

        {rows.map((a) => {
          const step = lastStep(a);
          return (
            <div
              key={a.id}
              className="card"
              style={{ padding: '16px 18px', marginBottom: 12, boxShadow: 'none' }}
            >
              <div
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  gap: 12,
                  flexWrap: 'wrap',
                  justifyContent: 'space-between',
                }}
              >
                <div style={{ minWidth: 0 }}>
                  <div style={{ fontWeight: 800, color: 'var(--navy)' }}>{a.applicant.name}</div>
                  <div className="footnote" dir="auto">
                    {a.applicant.phone} · رمز الطلب {a.code} · {formatDate(a.createdAt)}
                  </div>
                  {step && <div className="footnote">آخر خطوة: {step.action}</div>}
                </div>
                <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                  <span className={`badge ${APPLICATION_STATE_CLASS[a.state]}`}>
                    {APPLICATION_STATE_LABEL[a.state]}
                  </span>
                  <Link className="btn btn-outline btn-sm" to={`/app/applications/${a.code}`}>
                    افتح الطلب
                  </Link>
                </div>
              </div>
            </div>
          );
        })}
      </div>
    </>
  );
}
