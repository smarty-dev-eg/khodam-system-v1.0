import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { listServantRecords } from '../lib/data';
import { useAuth, can } from '../lib/auth';
import { PERMISSION_ACTIONS, PERMISSION_RESOURCES, SERVANT_ROLES, type Servant } from '../lib/types';
import Icon from '../components/Icon';
import { serviceRoleLabel } from '../lib/serviceRoles';

const SCOPE_LABEL: Record<Servant['scope'], string> = {
  assigned: 'المكلف به فقط',
  classes: 'فصول محددة',
  all: 'كل البيانات',
};

const STATUS_LABEL: Record<Servant['accountStatus'], string> = {
  active: 'نشط',
  pending: 'بانتظار التفعيل',
  suspended: 'موقوف',
};

const STATUS_CHIP: Record<Servant['accountStatus'], string> = {
  active: 'chip ok',
  pending: 'chip warn',
  suspended: 'chip bad',
};

export default function Servants() {
  const { profile } = useAuth();
  const [rows, setRows] = useState<Servant[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    listServantRecords()
      .then(setRows)
      .catch((e: Error) => setError(e.message))
      .finally(() => setLoading(false));
  }, []);

  if (!profile || !can.editSettings(profile.role)) {
    return (
      <div className="empty-state-box">
        <div className="state-box-icon">
          <Icon name="lock" size={30} />
        </div>
        <h4>الخدام</h4>
        <p>الشاشة دي للأب الكاهن أو أمين الخدمة بس.</p>
      </div>
    );
  }

  const roleLabel = (key: string) => SERVANT_ROLES.find((r) => r.key === key)?.label ?? key;
  const granted = (s: Servant) =>
    PERMISSION_RESOURCES.reduce(
      (sum, r) => sum + PERMISSION_ACTIONS.filter((a) => s.permissions?.[r]?.[a]).length,
      0,
    );

  return (
    <>
      <div className="page-head">
        <div>
          <h1>الخدام والمسؤولون</h1>
          <p className="sub">{rows.length} سجل خادم — الأدوار ومصفوفة الصلاحيات</p>
        </div>
        <div className="acts">
          <Link className="btn btn-primary" to="/app/servants/new">
            <Icon name="plus" size={18} /> خادم جديد
          </Link>
        </div>
      </div>

      {error && <div className="danger-msg">{error}</div>}
      {loading && (
        <div className="loading-state-box">
          <div className="state-box-icon">
            <Icon name="clock" size={28} />
          </div>
          <p>جاري التحميل…</p>
        </div>
      )}

      {!loading && rows.length === 0 && (
        <div className="empty-state-box">
          <div className="state-box-icon">
            <Icon name="users" size={30} />
          </div>
          <h4>مفيش سجلات خدام لسه</h4>
          <p>ابدأ بسجل خادم، وبعدها اربطه بحساب دخول من «إدارة الحسابات».</p>
          <Link className="btn btn-primary btn-sm" to="/app/servants/new">
            خادم جديد
          </Link>
        </div>
      )}

      {rows.length > 0 && (
        <div className="card">
          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>الاسم</th>
                  <th>الكود</th>
                  <th>نوع الحساب</th>
                  <th>الأدوار</th>
                  <th>النطاق</th>
                  <th>الصلاحيات</th>
                  <th>الحالة</th>
                  <th style={{ width: '1%', whiteSpace: 'nowrap' }}> </th>
                </tr>
              </thead>
              <tbody>
                {rows.map((s) => (
                  <tr key={s.id}>
                    <td data-label="الاسم">
                      <div className="staff-name">{s.name}</div>
                      <div className="staff-sub" dir="ltr" style={{ textAlign: 'start' }}>
                        {s.email}
                      </div>
                    </td>
                    <td data-label="الكود">
                      <span className="code-badge" dir="ltr">
                        {s.code}
                      </span>
                    </td>
                    <td data-label="دور الخدمة">{serviceRoleLabel(s.serviceRole)}</td>
                    <td data-label="الأدوار">
                      {s.roles?.length ? s.roles.map(roleLabel).join(' · ') : '—'}
                    </td>
                    <td data-label="النطاق">{SCOPE_LABEL[s.scope]}</td>
                    <td data-label="الصلاحيات">{granted(s)}</td>
                    <td data-label="الحالة">
                      <span className={STATUS_CHIP[s.accountStatus]}>{STATUS_LABEL[s.accountStatus]}</span>
                    </td>
                    <td data-label="إجراءات">
                      <div className="table-actions row-acts">
                        <Link
                          className="btn-icon"
                          to={`/app/servants/${s.id}`}
                          title="فتح سجل الخادم"
                          aria-label={`فتح سجل ${s.name}`}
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
