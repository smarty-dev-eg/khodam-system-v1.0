import { useEffect, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { useAuth, can } from '../lib/auth';
import { getServantRecord, saveServantRecord } from '../lib/data';
import { useToast } from '../components/Toast';
import Icon from '../components/Icon';
import {
  PERMISSION_ACTIONS,
  PERMISSION_RESOURCES,
  SERVANT_SUBJECTS,
  emptyMatrix,
  type PermissionMatrix,
  type Servant,
} from '../lib/types';
import { DEFAULT_ROLES, listRoles, type RoleRecord } from '../lib/roles';
import { SERVICE_ROLE_GROUPS, serviceRoleLabel } from '../lib/serviceRoles';

const ACCOUNT_TYPES = ['خادم', 'أمين مساعد إعداد خدام', 'أمين خدمة إعداد الخدام', 'آباء الكنيسة'];
const ACCOUNT_STATUS: { value: Servant['accountStatus']; label: string }[] = [
  { value: 'active', label: 'نشط' },
  { value: 'pending', label: 'بانتظار التفعيل' },
  { value: 'suspended', label: 'موقوف' },
];
const SCOPE: { value: Servant['scope']; label: string }[] = [
  { value: 'assigned', label: 'المكلف به فقط' },
  { value: 'classes', label: 'فصول محددة' },
  { value: 'all', label: 'كل البيانات' },
];
const SCOPE_TARGETS = ['الكل', 'السنة الأولى', 'السنة الثانية', ...Array.from({ length: 11 }, (_, i) => String(2017 + i))];

function previewServantCode(): string {
  const year = new Date().getFullYear().toString().slice(-2);
  const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let tail = '';
  for (let i = 0; i < 4; i++) tail += alphabet[Math.floor(Math.random() * alphabet.length)];
  const seq = String(Math.floor(Math.random() * 9000) + 1000);
  return `SV-${year}-${seq}-${tail}`;
}

export default function ServantEditor() {
  const { id } = useParams();
  const isNew = !id;
  const navigate = useNavigate();
  const { profile } = useAuth();
  const toast = useToast();

  const [code, setCode] = useState(previewServantCode());
  const [name, setName] = useState('');
  const [phone, setPhone] = useState('');
  const [email, setEmail] = useState('');
  const [accountType, setAccountType] = useState(ACCOUNT_TYPES[0]);
  const [serviceRole, setServiceRole] = useState<string>('');
  const [accountStatus, setAccountStatus] = useState<Servant['accountStatus']>('pending');
  const [mfa, setMfa] = useState(false);
  const [subjects, setSubjects] = useState<string[]>([]);
  const [roles, setRoles] = useState<string[]>([]);
  const [roleOptions, setRoleOptions] = useState<RoleRecord[]>([]);
  const [scope, setScope] = useState<Servant['scope']>('assigned');
  const [scopeTargets, setScopeTargets] = useState<string[]>([]);
  const [matrix, setMatrix] = useState<PermissionMatrix>(emptyMatrix());
  const [preset, setPreset] = useState('');
  const [rolesNote, setRolesNote] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);

  // الأدوار بقت بيانات في مجموعة roles
  useEffect(() => {
    listRoles()
      .then((list) => {
        if (list.length > 0) {
          setRoleOptions(list.filter((r) => r.active));
          return;
        }
        setRolesNote('جدول الأدوار لسه فاضي — دي الأدوار الافتراضية. حمّلها من شاشة «الأدوار والصلاحيات».');
        setRoleOptions(
          DEFAULT_ROLES.map((r) => ({
            ...r,
            id: `role-${r.name}`,
            permissions: r.permissions,
          })) as RoleRecord[],
        );
      })
      .catch(() => {
        setRolesNote('مش قادر أقرا جدول الأدوار — دي الأدوار الافتراضية.');
        setRoleOptions(
          DEFAULT_ROLES.map((r) => ({ ...r, id: `role-${r.name}` })) as RoleRecord[],
        );
      });
  }, []);

  useEffect(() => {
    if (isNew || !id) return;
    getServantRecord(id)
      .then((s) => {
        if (!s) return setError('سجل الخادم مش موجود.');
        setCode(s.code);
        setName(s.name ?? '');
        setPhone(s.phone ?? '');
        setEmail(s.email ?? '');
        setAccountType(s.accountType ?? ACCOUNT_TYPES[0]);
        setServiceRole(s.serviceRole ?? '');
        setAccountStatus(s.accountStatus ?? 'pending');
        setMfa(Boolean(s.mfa));
        setSubjects(s.subjects ?? []);
        setRoles(s.roles ?? []);
        setScope(s.scope ?? 'assigned');
        setScopeTargets(s.scopeTargets ?? []);
        setMatrix(s.permissions ?? emptyMatrix());
      })
      .catch((e: Error) => setError(e.message));
  }, [id, isNew]);

  if (!profile || !can.editSettings(profile.role)) {
    return (
      <div className="empty-state-box">
        <div className="state-box-icon">
          <Icon name="lock" size={30} />
        </div>
        <h4>سجل الخادم</h4>
        <p>الشاشة دي للأب الكاهن أو أمين الخدمة بس.</p>
      </div>
    );
  }

  const toggle = (list: string[], value: string) =>
    list.includes(value) ? list.filter((x) => x !== value) : [...list, value];

  const applyPreset = (roleId: string) => {
    setPreset(roleId);
    const role = roleOptions.find((r) => r.id === roleId);
    if (!role) return;
    setMatrix(structuredClone(role.permissions));
    if (role.defaultDataScope) setScope(role.defaultDataScope);
  };

  const toggleCell = (resource: string, action: string) =>
    setMatrix((prev) => ({
      ...prev,
      [resource]: { ...prev[resource], [action]: !prev[resource]?.[action] },
    }));

  const copyCode = async () => {
    try {
      await navigator.clipboard.writeText(code);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1600);
    } catch {
      setError('المتصفح منع النسخ — انسخ الكود بإيدك.');
    }
  };

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    if (!name.trim()) return setError('اسم الخادم مطلوب.');
    if (!phone.trim()) return setError('الهاتف مطلوب.');
    if (!email.trim()) return setError('البريد الإلكتروني / معرف الدخول مطلوب.');
    setBusy(true);
    try {
      const savedId = await saveServantRecord(
        {
          id: isNew ? undefined : id,
          code,
          name: name.trim(),
          phone: phone.trim(),
          email: email.trim(),
          accountType,
          ...(serviceRole ? { serviceRole } : {}),
          accountStatus,
          mfa,
          subjects,
          roles,
          scope,
          scopeTargets,
          permissions: matrix,
        },
        profile.uid,
      );
      toast.push('اتحفظ سجل الخادم.');
      if (isNew) navigate(`/app/servants/${savedId}`, { replace: true });
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const granted = PERMISSION_RESOURCES.reduce(
    (sum, r) => sum + PERMISSION_ACTIONS.filter((a) => matrix[r]?.[a]).length,
    0,
  );

  return (
    <>
      <div className="page-head">
        <div>
          <h1>{isNew ? 'إضافة خادم' : 'سجل الخادم'}</h1>
          <p className="sub">
            <Link to="/app/servants">← الخدام</Link>
            {!isNew && ` · ${granted} صلاحية ممنوحة`}
          </p>
        </div>
        <div className="acts">
          <Link className="btn btn-outline" to="/app/servants">
            إلغاء
          </Link>
        </div>
      </div>

      <div className="code-display">
        <div className="code-label">كود الخادم (تلقائي)</div>
        <div className="code-value" dir="ltr">
          {code}
        </div>
        <div className="code-actions">
          <button type="button" className="btn btn-gold btn-sm" onClick={copyCode}>
            <Icon name="clipboard" size={16} /> {copied ? 'اتنسخ' : 'نسخ'}
          </button>
          <button
            type="button"
            className="btn btn-outline btn-sm"
            onClick={() => setCode(previewServantCode())}
            disabled={!isNew}
          >
            <Icon name="refresh" size={16} /> تغيير
          </button>
        </div>
      </div>

      <form className="card" onSubmit={submit}>
        <div className="form-section">
          <div className="section-header">
            <Icon name="user" size={16} /> البيانات الأساسية
          </div>
          <div className="form-grid">
            <div className="form-group">
              <label htmlFor="sv-name">
                اسم الخادم <span style={{ color: 'var(--bad)' }}>*</span>
              </label>
              <input id="sv-name" value={name} onChange={(e) => setName(e.target.value)} />
            </div>
            <div className="form-group">
              <label htmlFor="sv-phone">
                الهاتف <span style={{ color: 'var(--bad)' }}>*</span>
              </label>
              <input id="sv-phone" type="tel" dir="ltr" value={phone} onChange={(e) => setPhone(e.target.value)} />
            </div>
            <div className="form-group">
              <label htmlFor="sv-email">
                البريد الإلكتروني / معرف الدخول <span style={{ color: 'var(--bad)' }}>*</span>
              </label>
              <input id="sv-email" type="email" dir="ltr" value={email} onChange={(e) => setEmail(e.target.value)} />
            </div>
            <div className="form-group">
              <label htmlFor="sv-service-role">دور الخدمة</label>
              <select
                id="sv-service-role"
                value={serviceRole}
                onChange={(e) => setServiceRole(e.target.value)}
              >
                <option value="">من غير دور محدد</option>
                {SERVICE_ROLE_GROUPS.map((group) => (
                  <optgroup key={group.title} label={group.title}>
                    {group.roles.map((r) => (
                      <option key={r.key} value={r.key}>
                        {r.label}
                      </option>
                    ))}
                  </optgroup>
                ))}
              </select>
              <p className="role-desc">
                الدور تكليف مش فئة: أي خادم ممكن يتكلف أي دور، والصلاحية الفعلية بتيجي من
                الأدوار والصلاحيات تحت.
                {serviceRole ? ` — المختار: ${serviceRoleLabel(serviceRole)}` : ''}
              </p>
            </div>
            <div className="form-group">
              <label htmlFor="sv-type">نوع الحساب</label>
              <select id="sv-type" value={accountType} onChange={(e) => setAccountType(e.target.value)}>
                {ACCOUNT_TYPES.map((t) => (
                  <option key={t} value={t}>
                    {t}
                  </option>
                ))}
              </select>
            </div>
            <div className="form-group">
              <label htmlFor="sv-status">حالة الحساب</label>
              <select
                id="sv-status"
                value={accountStatus}
                onChange={(e) => setAccountStatus(e.target.value as Servant['accountStatus'])}
              >
                {ACCOUNT_STATUS.map((s) => (
                  <option key={s.value} value={s.value}>
                    {s.label}
                  </option>
                ))}
              </select>
            </div>
          </div>
          <label className="security-toggle" style={{ opacity: 0.65 }}>
            <input type="checkbox" checked={mfa} disabled onChange={() => undefined} />
            فرض المصادقة متعددة العوامل MFA
          </label>
          <div className="footnote">المصادقة متعددة العوامل لسه مش مفعّلة — الخانة محفوظة للتطوير بعدين.</div>
        </div>

        <div className="form-section">
          <div className="section-header">
            <Icon name="book" size={16} /> المواد التي يدرسها
          </div>
          <div className="subjects-grid">
            {SERVANT_SUBJECTS.map((s) => (
              <label key={s} className={`subject-checkbox${subjects.includes(s) ? ' checked' : ''}`}>
                <input
                  type="checkbox"
                  checked={subjects.includes(s)}
                  onChange={() => setSubjects((prev) => toggle(prev, s))}
                />
                {s}
              </label>
            ))}
          </div>
        </div>

        <div className="form-section">
          <div className="section-header">
            <Icon name="tag" size={16} /> الأدوار الإدارية
          </div>
          <div className="roles-grid">
            {roleOptions.map((r) => (
              <label key={r.id} className="role-option">
                <input
                  type="checkbox"
                  checked={roles.includes(r.id)}
                  onChange={() => setRoles((prev) => toggle(prev, r.id))}
                />
                <span>
                  <span className="role-title">{r.name}</span>
                  <span className="role-desc">{r.description}</span>
                </span>
              </label>
            ))}
          </div>
          {rolesNote && <div className="footnote">{rolesNote}</div>}
        </div>

        <div className="form-section">
          <div className="section-header">
            <Icon name="lock" size={16} /> نطاق الوصول ومصفوفة الصلاحيات
          </div>

          <div className="form-grid">
            <div className="form-group">
              <label htmlFor="sv-scope">نطاق البيانات</label>
              <select
                id="sv-scope"
                value={scope}
                onChange={(e) => setScope(e.target.value as Servant['scope'])}
              >
                {SCOPE.map((s) => (
                  <option key={s.value} value={s.value}>
                    {s.label}
                  </option>
                ))}
              </select>
            </div>
            <div className="form-group">
              <label htmlFor="sv-preset">نسخة صلاحيات جاهزة</label>
              <select id="sv-preset" value={preset} onChange={(e) => applyPreset(e.target.value)}>
                <option value="">اختار دور تملا منه المصفوفة</option>
                {roleOptions.map((r) => (
                  <option key={r.id} value={r.id}>
                    {r.name}
                  </option>
                ))}
              </select>
              <div className="footnote">بتنسخ الصلاحيات المقترحة للدور، وبعدها تعدّلها سطر بسطر.</div>
            </div>
          </div>

          <div className="form-group">
            <label>الفصول / الدفعات المسؤولة</label>
            <div className="classes-grid">
              {SCOPE_TARGETS.map((t) => (
                <button
                  key={t}
                  type="button"
                  className={`class-checkbox-btn${scopeTargets.includes(t) ? ' checked' : ''}`}
                  onClick={() => setScopeTargets((prev) => toggle(prev, t))}
                >
                  {t}
                </button>
              ))}
            </div>
          </div>

          <div className="permission-matrix-wrap">
            <div className="permission-matrix">
              <table>
                <thead>
                  <tr>
                    <th>البيانات / العمليات</th>
                    {PERMISSION_ACTIONS.map((a) => (
                      <th key={a}>{a}</th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {PERMISSION_RESOURCES.map((r) => (
                    <tr key={r}>
                      <th>{r}</th>
                      {PERMISSION_ACTIONS.map((a) => (
                        <td key={a}>
                          <label className="permission-cell">
                            <input
                              type="checkbox"
                              checked={Boolean(matrix[r]?.[a])}
                              onChange={() => toggleCell(r, a)}
                              aria-label={`${a} — ${r}`}
                            />
                            <span>{matrix[r]?.[a] ? '✓' : '—'}</span>
                          </label>
                        </td>
                      ))}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
          <p className="footnote" style={{ marginTop: 10 }}>
            الصلاحيات دي بتتفحص على السيرفر — الواجهة بتخفي بس، والقرار النهائي في القواعد.
          </p>
        </div>

        {error && <div className="danger-msg">{error}</div>}

        <div className="btn-row" style={{ marginTop: 8 }}>
          <button className="btn btn-primary" type="submit" disabled={busy}>
            {busy ? 'جاري الحفظ…' : 'حفظ سجل الخادم'}
          </button>
          <Link className="btn btn-outline" to="/app/servants">
            إلغاء
          </Link>
        </div>
      </form>
    </>
  );
}
