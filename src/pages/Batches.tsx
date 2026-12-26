import { useEffect, useMemo, useState } from 'react';
import Icon from '../components/Icon';
import { useAuth } from '../lib/auth';
import { useToast } from '../components/Toast';
import { listBatches, listStudents } from '../lib/data';
import {
  BATCH_STATUS_LABEL,
  BATCH_STATUS_ORDER,
  assignStudentGroup,
  createBatch,
  createBatchGroup,
  listBatchGroups,
  updateBatch,
  updateBatchGroup,
} from '../lib/batches';
import type { Batch, BatchGroup, BatchStatus, Role, Student } from '../lib/types';

/**
 * الدفعات والمجموعات (§18.4).
 * أمين الخدمة بيعمل الدفعة ومجموعاتها ويوزّع الدارسين، والأب الكاهن بيراجع
 * ويعدّل، ومسؤول النظام بيقرا بس. نقل الدارس بين مجموعتين مش بيضيّع تاريخه.
 */

const CAN_MANAGE: Role[] = ['amin', 'priest'];

export default function Batches() {
  const { profile } = useAuth();
  const toast = useToast();
  const canManage = Boolean(profile && CAN_MANAGE.includes(profile.role));

  const [batches, setBatches] = useState<Batch[]>([]);
  const [groups, setGroups] = useState<BatchGroup[]>([]);
  const [students, setStudents] = useState<Student[]>([]);
  const [selected, setSelected] = useState('');
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // نموذج دفعة جديدة
  const [newName, setNewName] = useState('');
  const [newYear, setNewYear] = useState('');
  const [newStatus, setNewStatus] = useState<BatchStatus>('preparing');

  // نموذج مجموعة جديدة
  const [groupName, setGroupName] = useState('');
  const [groupCapacity, setGroupCapacity] = useState('');

  // فلتر التوزيع
  const [onlyUngrouped, setOnlyUngrouped] = useState(false);
  const [search, setSearch] = useState('');

  const load = async () => {
    setLoading(true);
    setError(null);
    try {
      const [b, g, s] = await Promise.all([listBatches(), listBatchGroups(), listStudents()]);
      setBatches(b);
      setGroups(g);
      setStudents(s);
      setSelected((prev) => prev || b[0]?.id || '');
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    load();
  }, []);

  const batch = batches.find((b) => b.id === selected) ?? null;
  const batchGroups = useMemo(
    () => groups.filter((g) => g.batchId === selected),
    [groups, selected],
  );
  const batchStudents = useMemo(
    () => students.filter((s) => s.batchId === selected),
    [students, selected],
  );
  const countIn = (name: string) => batchStudents.filter((s) => (s.group ?? '').trim() === name).length;

  const shownStudents = useMemo(() => {
    const q = search.trim();
    return batchStudents
      .filter((s) => (!onlyUngrouped || !(s.group ?? '').trim()))
      .filter((s) => !q || s.name.includes(q) || s.code.includes(q))
      .sort((a, b) => a.name.localeCompare(b.name, 'ar'));
  }, [batchStudents, onlyUngrouped, search]);

  const run = async (fn: () => Promise<void>, okText?: string) => {
    setBusy(true);
    setError(null);
    try {
      await fn();
      if (okText) toast.push(okText);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const addBatch = () =>
    run(async () => {
      if (!profile) return;
      const id = await createBatch(
        { name: newName, year: newYear, status: newStatus },
        batches,
        { uid: profile.uid, name: profile.name },
      );
      setNewName('');
      setNewYear('');
      setNewStatus('preparing');
      await load();
      setSelected(id);
    }, 'الدفعة اتضافت.');

  const addGroup = () =>
    run(async () => {
      if (!profile || !batch) return;
      const capacity = groupCapacity.trim() ? Number(groupCapacity) : undefined;
      await createBatchGroup(
        { batchId: batch.id, name: groupName, capacity },
        groups,
        { uid: profile.uid, name: profile.name },
      );
      setGroupName('');
      setGroupCapacity('');
      await load();
    }, 'المجموعة اتضافت.');

  const changeStatus = (b: Batch, status: BatchStatus) =>
    run(async () => {
      await updateBatch(b.id, { status });
      await load();
    }, 'حالة الدفعة اتغيّرت.');

  const renameGroup = (g: BatchGroup) => {
    const next = window.prompt('اسم المجموعة الجديد', g.name);
    if (next === null) return;
    run(async () => {
      await updateBatchGroup(g.id, { name: next });
      await load();
    }, 'اسم المجموعة اتغيّر.');
  };

  const setCapacity = (g: BatchGroup) => {
    const raw = window.prompt('السعة (سيبه فاضي لو مفيش حد أقصى)', g.capacity ? String(g.capacity) : '');
    if (raw === null) return;
    run(async () => {
      await updateBatchGroup(g.id, { capacity: raw.trim() ? Number(raw) : null });
      await load();
    }, 'السعة اتظبطت.');
  };

  const assign = (s: Student, group: string) =>
    run(async () => {
      if (!profile) return;
      await assignStudentGroup(s, group, { uid: profile.uid, name: profile.name });
      await load();
    }, 'التوزيع اتحدّث.');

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
          <h1>الدفعات والمجموعات</h1>
          <p className="sub">
            {batches.length} دفعة · {groups.length} مجموعة · {students.length} دارس
          </p>
        </div>
        <div className="acts">
          <button className="btn btn-outline" onClick={load} disabled={busy}>تحديث</button>
        </div>
      </div>

      {error && <div className="danger-msg">{error}</div>}
      {!canManage && (
        <div className="card-note" style={{ marginBottom: 12 }}>
          الشاشة دي للعرض بس لحسابك — إنشاء الدفعات والمجموعات وتوزيع الدارسين لأمين الخدمة والأب الكاهن.
        </div>
      )}

      <div className="card">
        <div className="card-title"><Icon name="layers" size={18} /> الدفعات</div>
        <div className="gold-line" />
        <div className="table-wrap">
          <table>
            <thead>
              <tr><th>الدفعة</th><th>السنة</th><th>الحالة</th><th>دارسين</th><th>مجموعات</th><th> </th></tr>
            </thead>
            <tbody>
              {batches.map((b) => {
                const count = students.filter((s) => s.batchId === b.id).length;
                const gcount = groups.filter((g) => g.batchId === b.id).length;
                return (
                  <tr key={b.id} className={b.id === selected ? 'row-selected' : undefined}>
                    <td data-label="الدفعة">{b.name}</td>
                    <td data-label="السنة">{b.year || '—'}</td>
                    <td data-label="الحالة">
                      <span className={`badge ${b.status === 'active' ? 'badge-success' : b.status === 'archived' ? 'badge-info' : 'badge-warning'}`}>
                        {BATCH_STATUS_LABEL[(b.status ?? 'preparing') as BatchStatus]}
                      </span>
                    </td>
                    <td data-label="دارسين">{count}</td>
                    <td data-label="مجموعات">{gcount}</td>
                    <td data-label="اختيار">
                      <div className="table-actions row-acts">
                        <button className="btn btn-outline btn-sm" onClick={() => setSelected(b.id)}>
                          اختَر
                        </button>
                        {canManage && (
                          <select
                            className="filter-select"
                            aria-label={`حالة دفعة ${b.name}`}
                            value={b.status ?? 'preparing'}
                            disabled={busy}
                            onChange={(e) => changeStatus(b, e.target.value as BatchStatus)}
                          >
                            {BATCH_STATUS_ORDER.map((st) => (
                              <option key={st} value={st}>{BATCH_STATUS_LABEL[st]}</option>
                            ))}
                          </select>
                        )}
                      </div>
                    </td>
                  </tr>
                );
              })}
              {!batches.length && <tr><td colSpan={6}>مفيش دفعات لسه.</td></tr>}
            </tbody>
          </table>
        </div>

        {canManage && (
          <div className="form-grid" style={{ marginTop: 14 }}>
            <div className="form-group">
              <label htmlFor="batch-name">اسم الدفعة</label>
              <input id="batch-name" value={newName} onChange={(e) => setNewName(e.target.value)} placeholder="مثال: دفعة ٢٠٢٧" />
            </div>
            <div className="form-group">
              <label htmlFor="batch-year">السنة</label>
              <input id="batch-year" value={newYear} onChange={(e) => setNewYear(e.target.value)} placeholder="٢٠٢٧" />
            </div>
            <div className="form-group">
              <label htmlFor="batch-status">الحالة</label>
              <select id="batch-status" value={newStatus} onChange={(e) => setNewStatus(e.target.value as BatchStatus)}>
                {BATCH_STATUS_ORDER.map((st) => (
                  <option key={st} value={st}>{BATCH_STATUS_LABEL[st]}</option>
                ))}
              </select>
            </div>
            <div className="form-group">
              <label>&nbsp;</label>
              <button className="btn btn-primary" onClick={addBatch} disabled={busy || !newName.trim()}>
                <Icon name="check" size={16} /> إضافة دفعة
              </button>
            </div>
          </div>
        )}
      </div>

      {batch && (
        <div className="card" style={{ marginTop: 16 }}>
          <div className="card-title"><Icon name="users" size={18} /> مجموعات «{batch.name}»</div>
          <div className="gold-line" />
          <div className="table-wrap">
            <table>
              <thead>
                <tr><th>المجموعة</th><th>السعة</th><th>عدد الدارسين</th><th> </th></tr>
              </thead>
              <tbody>
                {batchGroups.map((g) => {
                  const count = countIn(g.name);
                  const over = g.capacity ? count > g.capacity : false;
                  return (
                    <tr key={g.id}>
                      <td data-label="المجموعة">{g.name}</td>
                      <td data-label="السعة">{g.capacity ?? '—'}</td>
                      <td data-label="عدد الدارسين">
                        <span className={`badge ${over ? 'badge-danger' : 'badge-info'}`}>{count}</span>
                      </td>
                      <td data-label="تعديل">
                        {canManage && (
                          <div className="table-actions row-acts">
                            <button className="btn btn-outline btn-sm" onClick={() => renameGroup(g)} disabled={busy}>اسم</button>
                            <button className="btn btn-outline btn-sm" onClick={() => setCapacity(g)} disabled={busy}>سعة</button>
                          </div>
                        )}
                      </td>
                    </tr>
                  );
                })}
                {!batchGroups.length && <tr><td colSpan={4}>مفيش مجموعات في الدفعة دي لسه.</td></tr>}
              </tbody>
            </table>
          </div>

          {canManage && (
            <div className="form-grid" style={{ marginTop: 14 }}>
              <div className="form-group">
                <label htmlFor="group-name">اسم المجموعة</label>
                <input id="group-name" value={groupName} onChange={(e) => setGroupName(e.target.value)} placeholder="مثال: مجموعة ١" />
              </div>
              <div className="form-group">
                <label htmlFor="group-capacity">السعة (اختياري)</label>
                <input id="group-capacity" value={groupCapacity} onChange={(e) => setGroupCapacity(e.target.value)} inputMode="numeric" />
              </div>
              <div className="form-group">
                <label>&nbsp;</label>
                <button className="btn btn-primary" onClick={addGroup} disabled={busy || !groupName.trim()}>
                  <Icon name="check" size={16} /> إضافة مجموعة
                </button>
              </div>
            </div>
          )}
        </div>
      )}

      {batch && (
        <div className="card" style={{ marginTop: 16 }}>
          <div className="card-title"><Icon name="clipboard" size={18} /> توزيع دارسي «{batch.name}»</div>
          <div className="gold-line" />
          <p className="card-note">
            نقل الدارس من مجموعة لمجموعة تانية مش بيلمس تاريخه: الحضور والنوتة والدرجات كلها مربوطة
            بالدارس نفسه، والنقل بيتسجل في سجل الدارس.
          </p>
          <div className="toolbar-filters stack-on-mobile" style={{ marginBottom: 10 }}>
            <input
              className="filter-select"
              type="search"
              placeholder="اسم أو كود"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
            />
            <label className="check-line">
              <input type="checkbox" checked={onlyUngrouped} onChange={(e) => setOnlyUngrouped(e.target.checked)} />
              اللي لسه بدون مجموعة
            </label>
          </div>
          <div className="table-wrap">
            <table>
              <thead>
                <tr><th>الدارس</th><th>الكود</th><th>المجموعة الحالية</th><th>المجموعة</th></tr>
              </thead>
              <tbody>
                {shownStudents.map((s) => (
                  <tr key={s.id}>
                    <td data-label="الدارس">{s.name}</td>
                    <td data-label="الكود" className="cw-code">{s.code}</td>
                    <td data-label="المجموعة الحالية">
                      {(s.group ?? '').trim() ? (
                        <span className="badge badge-info">{s.group}</span>
                      ) : (
                        <span className="badge badge-warning">بدون مجموعة</span>
                      )}
                    </td>
                    <td data-label="المجموعة">
                      {canManage ? (
                        <select
                          className="filter-select"
                          aria-label={`مجموعة ${s.name}`}
                          value={(s.group ?? '').trim()}
                          disabled={busy}
                          onChange={(e) => assign(s, e.target.value)}
                        >
                          <option value="">بدون مجموعة</option>
                          {batchGroups.map((g) => (
                            <option key={g.id} value={g.name}>{g.name}</option>
                          ))}
                          {(s.group ?? '').trim() && !batchGroups.some((g) => g.name === (s.group ?? '').trim()) && (
                            <option value={(s.group ?? '').trim()}>{(s.group ?? '').trim()} (مش في قايمة المجموعات)</option>
                          )}
                        </select>
                      ) : (
                        (s.group ?? '—')
                      )}
                    </td>
                  </tr>
                ))}
                {!shownStudents.length && <tr><td colSpan={4}>مفيش دارسين مطابقين.</td></tr>}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </>
  );
}
