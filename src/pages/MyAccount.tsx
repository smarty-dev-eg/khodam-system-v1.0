import { useEffect, useMemo, useState } from 'react';
import Icon from '../components/Icon';
import { useAuth } from '../lib/auth';
import { listDelegations, listDuties, type Delegation, type Duty } from '../lib/duties';
import { ROLE_LABELS } from '../lib/types';

/**
 * حسابي وتكليفاتي (§18.3): بيانات الحساب، والتكليفات الحالية والمنتهية،
 * والتفويضات الممنوحة لي — للقراءة بس، والكتابة من شاشة التكليفات والتفويضات.
 */

const DUTY_STATE_LABEL: Record<string, string> = {
  active: 'ساري',
  ended: 'خلص',
  cancelled: 'ملغي',
};

export default function MyAccount() {
  const { profile } = useAuth();

  const [duties, setDuties] = useState<Duty[]>([]);
  const [delegations, setDelegations] = useState<Delegation[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let alive = true;
    (async () => {
      try {
        const [d, g] = await Promise.all([listDuties(), listDelegations()]);
        if (!alive) return;
        setDuties(d);
        setDelegations(g);
      } catch (e) {
        if (alive) setError((e as Error).message);
      } finally {
        if (alive) setLoading(false);
      }
    })();
    return () => {
      alive = false;
    };
  }, []);

  const mine = useMemo(
    () => duties.filter((d) => d.personUid === profile?.uid),
    [duties, profile?.uid],
  );
  const myDelegations = useMemo(
    () => delegations.filter((d) => d.delegateUid === profile?.uid),
    [delegations, profile?.uid],
  );

  const today = new Date().toISOString().slice(0, 10);
  const activeDuties = mine.filter((d) => d.state === 'active' && (!d.endDate || d.endDate >= today));
  const pastDuties = mine.filter((d) => !activeDuties.includes(d));
  const activeDelegations = myDelegations.filter((d) => d.state === 'active');

  if (!profile) return null;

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
          <h1>حسابي وتكليفاتي</h1>
          <p className="sub">{activeDuties.length} تكليف ساري · {activeDelegations.length} تفويض ساري</p>
        </div>
      </div>

      {error && <div className="danger-msg">{error}</div>}

      <div className="card">
        <div className="card-title"><Icon name="user" size={18} /> بيانات الحساب</div>
        <div className="gold-line" />
        <div className="lines">
          <div className="line"><span>الاسم</span><b>{profile.name}</b></div>
          <div className="line"><span>الإيميل</span><b>{profile.email}</b></div>
          <div className="line"><span>الدور</span><b>{ROLE_LABELS[profile.role]}</b></div>
        </div>
      </div>

      <div className="card" style={{ marginTop: 16 }}>
        <div className="card-title"><Icon name="clipboard" size={18} /> تكليفاتي الحالية</div>
        <div className="gold-line" />
        <div className="table-wrap">
          <table>
            <thead>
              <tr><th>التكليف</th><th>النطاق</th><th>من</th><th>لحد</th><th>الحالة</th></tr>
            </thead>
            <tbody>
              {activeDuties.map((d) => (
                <tr key={d.id}>
                  <td data-label="التكليف">{d.typeLabel}</td>
                  <td data-label="النطاق">{d.scopeLabel}</td>
                  <td data-label="من">{d.startDate || '—'}</td>
                  <td data-label="لحد">{d.endDate || '—'}</td>
                  <td data-label="الحالة"><span className="badge badge-success">ساري</span></td>
                </tr>
              ))}
              {!activeDuties.length && <tr><td colSpan={5}>مفيش تكليفات سارية عليك دلوقتي.</td></tr>}
            </tbody>
          </table>
        </div>
      </div>

      <div className="card" style={{ marginTop: 16 }}>
        <div className="card-title"><Icon name="lock" size={18} /> تفويضاتي</div>
        <div className="gold-line" />
        <p className="card-note">
          التفويض صلاحية إضافية مؤقتة، مش تغيير في دورك. لو انتهى أو اتلغى، صلاحياتك بترجع زي ما كانت.
        </p>
        <div className="table-wrap">
          <table>
            <thead>
              <tr><th>الصلاحيات</th><th>النطاق</th><th>من</th><th>لحد</th><th>الحالة</th></tr>
            </thead>
            <tbody>
              {myDelegations.map((d) => (
                <tr key={d.id}>
                  <td data-label="الصلاحيات">{d.permissions.join(' · ')}</td>
                  <td data-label="النطاق">{d.scopeLabel}</td>
                  <td data-label="من">{d.startDate || '—'}</td>
                  <td data-label="لحد">{d.endDate || '—'}</td>
                  <td data-label="الحالة">
                    <span className={`badge ${d.state === 'active' ? 'badge-success' : 'badge-info'}`}>
                      {d.state === 'active' ? 'ساري' : d.state === 'revoked' ? 'ملغي' : 'منتهي'}
                    </span>
                  </td>
                </tr>
              ))}
              {!myDelegations.length && <tr><td colSpan={5}>مفيش تفويضات ليك.</td></tr>}
            </tbody>
          </table>
        </div>
      </div>

      {pastDuties.length > 0 && (
        <div className="card" style={{ marginTop: 16 }}>
          <div className="card-title"><Icon name="clock" size={18} /> تكليفات خلصت</div>
          <div className="gold-line" />
          <div className="table-wrap">
            <table>
              <thead>
                <tr><th>التكليف</th><th>النطاق</th><th>من</th><th>لحد</th><th>الحالة</th></tr>
              </thead>
              <tbody>
                {pastDuties.map((d) => (
                  <tr key={d.id}>
                    <td data-label="التكليف">{d.typeLabel}</td>
                    <td data-label="النطاق">{d.scopeLabel}</td>
                    <td data-label="من">{d.startDate || '—'}</td>
                    <td data-label="لحد">{d.endDate || '—'}</td>
                    <td data-label="الحالة">
                      <span className="badge badge-info">{DUTY_STATE_LABEL[d.state] ?? d.state}</span>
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
