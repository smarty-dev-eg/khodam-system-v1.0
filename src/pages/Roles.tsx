import { useEffect, useState } from 'react';
import { useAuth } from '../lib/auth';
import { listRoles, saveRole, seedRoles, setRoleActive, type RoleRecord } from '../lib/roles';
import { DEFAULT_ROLES } from '../lib/roles';
import {
  PERMISSION_ACTIONS,
  PERMISSION_RESOURCES,
  emptyMatrix,
  type PermissionMatrix,
} from '../lib/types';
import { useToast } from '../components/Toast';
import Modal from '../components/Modal';
import Icon from '../components/Icon';

const SCOPE_LABEL: Record<RoleRecord['defaultDataScope'], string> = {
  assigned: 'المكلف به فقط',
  classes: 'فصول محددة',
  all: 'كل البيانات',
};

export default function Roles() {
  const { profile } = useAuth();
  const toast = useToast();
  const [rows, setRows] = useState<RoleRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [open, setOpen] = useState(false);

  const [id, setId] = useState('');
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [scope, setScope] = useState<RoleRecord['defaultDataScope']>('classes');
  const [matrix, setMatrix] = useState<PermissionMatrix>(emptyMatrix());

  const allowed = profile ? profile.role === 'priest' || profile.role === 'developer' : false;

  const load = async (uid: string) => {
    setLoading(true);
    try {
      const list = await listRoles();
      if (list.length === 0) {
        const created = await seedRoles(uid);
        const after = await listRoles();
        setRows(after);
        if (created > 0) toast.push(`اتحمّلت ${created} أدوار افتراضية — تعدّلها زي ما تحب.`);
      } else {
        setRows(list);
      }
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (profile && allowed) load(profile.uid);
  }, [profile, allowed]);

  if (!profile) return null;
  if (!allowed) {
    return (
      <div className="empty-state-box">
        <div className="state-box-icon">
          <Icon name="lock" size={30} />
        </div>
        <h4>الأدوار والصلاحيات</h4>
        <p>الشاشة دي للأب الكاهن أو مسؤول النظام بس.</p>
      </div>
    );
  }

  const granted = (m: PermissionMatrix) =>
    PERMISSION_RESOURCES.reduce(
      (sum, r) => sum + PERMISSION_ACTIONS.filter((a) => m?.[r]?.[a]).length,
      0,
    );

  const openNew = () => {
    setId('');
    setName('');
    setDescription('');
    setScope('classes');
    setMatrix(emptyMatrix());
    setError(null);
    setOpen(true);
  };

  const openEdit = (role: RoleRecord) => {
    setId(role.id);
    setName(role.name);
    setDescription(role.description ?? '');
    setScope(role.defaultDataScope ?? 'classes');
    setMatrix(role.permissions ?? emptyMatrix());
    setError(null);
    setOpen(true);
  };

  const toggleCell = (resource: string, action: string) =>
    setMatrix((prev) => ({
      ...prev,
      [resource]: { ...prev[resource], [action]: !prev[resource]?.[action] },
    }));

  const save = async () => {
    if (!profile) return;
    if (!name.trim()) return setError('اسم الدور مطلوب.');
    setBusy(true);
    setError(null);
    try {
      const existing = rows.find((r) => r.id === id);
      await saveRole(
        {
          id: id || `role-${Date.now()}`,
          name: name.trim(),
          description: description.trim(),
          permissions: matrix,
          defaultDataScope: scope,
          isSystem: existing?.isSystem ?? false,
          active: existing?.active ?? true,
        },
        profile.uid,
      );
      setOpen(false);
      await load(profile.uid);
      toast.push('اتحفظ الدور. التغيير بيسري على كل اللي حاملينه.');
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const toggleActive = async (role: RoleRecord) => {
    if (!profile) return;
    setBusy(true);
    try {
      await setRoleActive(role.id, !role.active, profile.uid);
      setRows((prev) => prev.map((r) => (r.id === role.id ? { ...r, active: !r.active } : r)));
      toast.push(role.active ? `اتوقف دور ${role.name}.` : `اتنشّط دور ${role.name}.`);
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
          <h1>الأدوار والصلاحيات</h1>
          <p className="sub">{rows.length} دور — كل دور بمصفوفة صلاحياته ونطاق بياناته</p>
        </div>
        <div className="acts">
          <button className="btn btn-outline" onClick={() => profile && load(profile.uid)} disabled={loading}>
            <Icon name="refresh" size={16} /> تحديث
          </button>
          <button className="btn btn-primary" onClick={openNew}>
            <Icon name="plus" size={18} /> دور جديد
          </button>
        </div>
      </div>

      {error && !open && <div className="danger-msg">{error}</div>}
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
            <Icon name="layers" size={30} />
          </div>
          <h4>مفيش أدوار لسه</h4>
          <p>حمّل الأدوار الافتراضية ({DEFAULT_ROLES.length} دور) وعدّلها بعدها.</p>
          <button className="btn btn-primary btn-sm" onClick={() => profile && load(profile.uid)}>
            تحميل الأدوار الافتراضية
          </button>
        </div>
      )}

      {rows.length > 0 && (
        <div className="card">
          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>الدور</th>
                  <th>الوصف</th>
                  <th>نطاق البيانات</th>
                  <th>الصلاحيات</th>
                  <th>الحالة</th>
                  <th style={{ width: '1%', whiteSpace: 'nowrap' }}> </th>
                </tr>
              </thead>
              <tbody>
                {rows.map((r) => (
                  <tr key={r.id}>
                    <td data-label="الدور">
                      <div className="staff-name">{r.name}</div>
                      {r.isSystem && <div className="staff-sub">دور أساسي</div>}
                    </td>
                    <td data-label="الوصف">{r.description}</td>
                    <td data-label="نطاق البيانات">{SCOPE_LABEL[r.defaultDataScope] ?? '—'}</td>
                    <td data-label="الصلاحيات">
                      <span className="chip navy">{granted(r.permissions)}</span>
                    </td>
                    <td data-label="الحالة">
                      <span className={`chip ${r.active ? 'ok' : 'bad'}`}>{r.active ? 'نشط' : 'موقوف'}</span>
                    </td>
                    <td data-label="إجراءات">
                      <div className="table-actions row-acts">
                        <button
                          className="btn-icon gold"
                          title="تعديل المصفوفة"
                          aria-label={`تعديل ${r.name}`}
                          onClick={() => openEdit(r)}
                        >
                          <Icon name="pencil" size={18} />
                        </button>
                        <button
                          className={`btn-icon ${r.active ? 'danger' : 'ok'}`}
                          title={r.active ? 'إيقاف الدور' : 'تنشيط الدور'}
                          aria-label={r.active ? `إيقاف ${r.name}` : `تنشيط ${r.name}`}
                          disabled={busy}
                          onClick={() => toggleActive(r)}
                        >
                          <Icon name="power" size={18} />
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      <Modal
        open={open}
        title={id ? 'تعديل دور' : 'دور جديد'}
        icon="lock"
        large
        onClose={() => setOpen(false)}
        footer={
          <>
            <button className="btn btn-primary" onClick={save} disabled={busy}>
              {busy ? 'جاري الحفظ…' : 'حفظ الدور'}
            </button>
            <button className="btn btn-ghost" onClick={() => setOpen(false)}>
              إلغاء
            </button>
          </>
        }
      >
        <div className="form-grid">
          <div className="form-group">
            <label htmlFor="role-name">اسم الدور</label>
            <input id="role-name" value={name} onChange={(e) => setName(e.target.value)} />
          </div>
          <div className="form-group">
            <label htmlFor="role-scope">نطاق البيانات الافتراضي</label>
            <select
              id="role-scope"
              value={scope}
              onChange={(e) => setScope(e.target.value as RoleRecord['defaultDataScope'])}
            >
              <option value="assigned">المكلف به فقط</option>
              <option value="classes">فصول محددة</option>
              <option value="all">كل البيانات</option>
            </select>
          </div>
          <div className="form-group" style={{ gridColumn: '1 / -1' }}>
            <label htmlFor="role-desc">الوصف</label>
            <input id="role-desc" value={description} onChange={(e) => setDescription(e.target.value)} />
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
          الصلاحيات دي بتتفحص على السيرفر. تغيير الدور بيسري على كل اللي حاملينه من غير إعادة دخول.
        </p>
        {error && <div className="danger-msg">{error}</div>}
      </Modal>
    </>
  );
}
