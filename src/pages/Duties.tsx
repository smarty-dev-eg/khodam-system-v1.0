import { useEffect, useMemo, useState } from 'react';
import Icon from '../components/Icon';
import { useToast } from '../components/Toast';
import { useAuth } from '../lib/auth';
import { listAccounts, type AccountRow } from '../lib/accounts';
import { listBatches, listTerms } from '../lib/data';
import { listBooks } from '../lib/examSchedule';
import {
  DELEGABLE, DUTY_ACTIONS, DUTY_TYPES, SCOPE_KINDS,
  createDelegation, createDuty, delegationState, dutyLabel, dutyState,
  endDuty, listDelegations, listDuties, revokeDelegation, todayISO,
  type Delegation, type Duty,
} from '../lib/duties';
import type { Role } from '../lib/types';

/**
 * التكليفات والتفويضات (§13).
 * التكليف مسؤولية داخل الدور، والتفويض صلاحية مؤقتة صريحة — والاتنين
 * ما بيغيّروش الدور الأساسي. الشاشة للقيادة بس (أمين/أب/مسؤول النظام).
 */

const CAN_MANAGE: Role[] = ['amin', 'priest', 'developer'];
const STATE_LABEL: Record<string, string> = {
  active: 'ساري', ended: 'منتهي', canceled: 'ملغي', revoked: 'ملغي', expired: 'انتهت مدته',
};
const STATE_CLASS: Record<string, string> = {
  active: 'badge-success', ended: 'badge-muted', canceled: 'badge-danger',
  revoked: 'badge-danger', expired: 'badge-muted',
};

export default function Duties() {
  const { profile } = useAuth();
  const toast = useToast();
  const canManage = Boolean(profile && CAN_MANAGE.includes(profile.role));

  const [people, setPeople] = useState<AccountRow[]>([]);
  const [batches, setBatches] = useState<{ id: string; name: string }[]>([]);
  const [books, setBooks] = useState<{ id: string; title: string }[]>([]);
  const [terms, setTerms] = useState<{ id: string; name: string }[]>([]);
  const [duties, setDuties] = useState<Duty[]>([]);
  const [delegations, setDelegations] = useState<Delegation[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [ok, setOk] = useState<string | null>(null);

  const [personUid, setPersonUid] = useState('');
  const [typeKey, setTypeKey] = useState('');
  const [scopeKind, setScopeKind] = useState('batch');
  const [scopeLabel, setScopeLabel] = useState('');
  const [actions, setActions] = useState<string[]>([]);
  const [startDate, setStartDate] = useState(todayISO());
  const [endDate, setEndDate] = useState('');
  const [note, setNote] = useState('');

  const [delegateUid, setDelegateUid] = useState('');
  const [permissions, setPermissions] = useState<string[]>([]);
  const [dScopeKind, setDScopeKind] = useState('batch');
  const [dScopeLabel, setDScopeLabel] = useState('');
  const [dStart, setDStart] = useState(todayISO());
  const [dEnd, setDEnd] = useState('');
  const [dNote, setDNote] = useState('');

  const [endingDuty, setEndingDuty] = useState<string | null>(null);
  const [endingDelegation, setEndingDelegation] = useState<string | null>(null);
  const [reason, setReason] = useState('');

  const load = async () => {
    const [acc, bs, bk, tm, du, dl] = await Promise.all([
      listAccounts().catch(() => []),
      listBatches().catch(() => []),
      listBooks().catch(() => []),
      listTerms().catch(() => []),
      listDuties().catch(() => []),
      listDelegations().catch(() => []),
    ]);
    setPeople(acc.filter((a) => a.role !== 'student'));
    setBatches(bs.map((b) => ({ id: b.id, name: b.name })));
    setBooks(bk);
    setTerms(tm.map((t) => ({ id: t.id, name: t.name })));
    setDuties(du);
    setDelegations(dl);
  };

  useEffect(() => {
    load().catch((e) => setError((e as Error).message));
  }, []);

  const scopeOptions = useMemo(() => {
    if (scopeKind === 'batch') return batches;
    if (scopeKind === 'book') return books.map((b) => ({ id: b.id, name: b.title }));
    if (scopeKind === 'term') return terms;
    return [];
  }, [scopeKind, batches, books, terms]);

  const dScopeOptions = useMemo(() => {
    if (dScopeKind === 'batch') return batches;
    if (dScopeKind === 'book') return books.map((b) => ({ id: b.id, name: b.title }));
    if (dScopeKind === 'term') return terms;
    return [];
  }, [dScopeKind, batches, books, terms]);

  const personName = (uid: string) => people.find((p) => p.uid === uid)?.name ?? '';
  const toggle = (list: string[], key: string) =>
    list.includes(key) ? list.filter((k) => k !== key) : [...list, key];

  const run = async (fn: () => Promise<void>, message: string) => {
    setBusy(true);
    setError(null);
    setOk(null);
    try {
      await fn();
      toast.push(message);
      setOk(message);
      await load();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const submitDuty = () =>
    run(async () => {
      if (!profile) return;
      await createDuty(
        { personUid, personName: personName(personUid), typeKey, scopeKind, scopeLabel, actions, startDate, endDate, note },
        { uid: profile.uid, name: profile.name || profile.email },
      );
      setPersonUid(''); setTypeKey(''); setScopeLabel(''); setActions([]); setEndDate(''); setNote('');
    }, 'اتسجل التكليف.');

  const submitDelegation = () =>
    run(async () => {
      if (!profile) return;
      await createDelegation(
        { delegateUid, delegateName: personName(delegateUid), permissions, scopeKind: dScopeKind, scopeLabel: dScopeLabel, startDate: dStart, endDate: dEnd, note: dNote },
        { uid: profile.uid, name: profile.name || profile.email },
      );
      setDelegateUid(''); setPermissions([]); setDScopeLabel(''); setDEnd(''); setDNote('');
    }, 'اتسجل التفويض.');

  if (!canManage) {
    return (
      <div className="card">
        <div className="card-title">التكليفات والتفويضات</div>
        <div className="gold-line" />
        <p className="card-note">الشاشة دي لأمين الخدمة والأب الكاهن ومسؤول النظام.</p>
      </div>
    );
  }

  return (
    <>
      <div className="page-head">
        <div>
          <h1>التكليفات والتفويضات</h1>
          <p className="sub">
            {duties.filter((d) => dutyState(d) === 'active').length} تكليف ساري ·{' '}
            {delegations.filter((d) => delegationState(d) === 'active').length} تفويض ساري
          </p>
        </div>
      </div>

      {error && <div className="danger-msg">{error}</div>}
      {ok && <div className="success-msg">{ok}</div>}

      <div className="card">
        <div className="card-title">
          <Icon name="users" size={18} /> تكليف جديد
        </div>
        <div className="gold-line" />
        <p className="card-note">
          التكليف بيحدد مسؤولية عملية داخل دور الشخص — مش رتبة إدارية جديدة، والدور الأساسي بيفضل زي ما هو.
        </p>
        <div className="form-grid">
          <div className="form-group">
            <label htmlFor="dperson">الشخص المكلف</label>
            <select id="dperson" value={personUid} onChange={(e) => setPersonUid(e.target.value)}>
              <option value="">اختار</option>
              {people.map((p) => (
                <option key={p.uid} value={p.uid}>{p.name} — {p.role}</option>
              ))}
            </select>
          </div>
          <div className="form-group">
            <label htmlFor="dtype">نوع المهمة</label>
            <select id="dtype" value={typeKey} onChange={(e) => setTypeKey(e.target.value)}>
              <option value="">اختار</option>
              {DUTY_TYPES.map((t) => (
                <option key={t.key} value={t.key}>{t.label}</option>
              ))}
            </select>
          </div>
          <div className="form-group">
            <label htmlFor="dscope">نوع النطاق</label>
            <select id="dscope" value={scopeKind} onChange={(e) => { setScopeKind(e.target.value); setScopeLabel(''); }}>
              {SCOPE_KINDS.map((s) => (
                <option key={s.key} value={s.key}>{s.label}</option>
              ))}
            </select>
          </div>
          <div className="form-group">
            <label htmlFor="dscopelabel">النطاق</label>
            {scopeOptions.length ? (
              <select id="dscopelabel" value={scopeLabel} onChange={(e) => setScopeLabel(e.target.value)}>
                <option value="">اختار</option>
                {scopeOptions.map((o) => (
                  <option key={o.id} value={o.name}>{o.name}</option>
                ))}
              </select>
            ) : (
              <input id="dscopelabel" value={scopeLabel} onChange={(e) => setScopeLabel(e.target.value)} placeholder="اكتب اسم المجموعة أو المادة" />
            )}
          </div>
          <div className="form-group">
            <label htmlFor="dstart">من تاريخ</label>
            <input id="dstart" type="date" value={startDate} onChange={(e) => setStartDate(e.target.value)} />
          </div>
          <div className="form-group">
            <label htmlFor="dend">إلى تاريخ</label>
            <input id="dend" type="date" value={endDate} onChange={(e) => setEndDate(e.target.value)} />
          </div>
        </div>
        <div className="form-group form-span">
          <label>المهام المسموح له بتنفيذها</label>
          <div className="check-row">
            {DUTY_ACTIONS.map((a) => (
              <label key={a.key} className="check">
                <input type="checkbox" checked={actions.includes(a.key)} onChange={() => setActions(toggle(actions, a.key))} />
                {a.label}
              </label>
            ))}
          </div>
        </div>
        <div className="form-group form-span">
          <label htmlFor="dnote">ملاحظة</label>
          <input id="dnote" value={note} onChange={(e) => setNote(e.target.value)} />
        </div>
        <button className="btn btn-primary" disabled={busy} onClick={submitDuty}>
          <Icon name="plus" size={16} /> أنشئ التكليف
        </button>

        <div className="table-wrap" style={{ marginTop: 16 }}>
          <table>
            <thead>
              <tr>
                <th>الشخص</th><th>المهمة</th><th>النطاق</th><th>من</th><th>إلى</th><th>المهام</th><th>الحالة</th><th>إجراء</th>
              </tr>
            </thead>
            <tbody>
              {duties.map((d) => {
                const state = dutyState(d);
                return (
                  <tr key={d.id}>
                    <td data-label="الشخص">{d.personName}</td>
                    <td data-label="المهمة">{d.typeLabel}</td>
                    <td data-label="النطاق">{dutyLabel(SCOPE_KINDS, d.scopeKind)}: {d.scopeLabel}</td>
                    <td data-label="من">{d.startDate}</td>
                    <td data-label="إلى">{d.endDate}</td>
                    <td data-label="المهام">{(d.actions ?? []).map((a) => dutyLabel(DUTY_ACTIONS, a)).join(' · ')}</td>
                    <td data-label="الحالة">
                      <span className={`badge ${STATE_CLASS[state] ?? 'badge-info'}`}>{STATE_LABEL[state] ?? state}</span>
                    </td>
                    <td data-label="إجراء">
                      {state === 'active' && (
                        <button className="btn btn-outline btn-sm" disabled={busy} onClick={() => { setEndingDuty(d.id); setReason(''); }}>
                          إنهاء
                        </button>
                      )}
                      {endingDuty === d.id && (
                        <div style={{ marginTop: 6 }}>
                          <input placeholder="سبب الإنهاء" value={reason} onChange={(e) => setReason(e.target.value)} />
                          <button
                            className="btn btn-primary btn-sm"
                            disabled={busy}
                            onClick={() =>
                              run(async () => {
                                if (!profile) return;
                                await endDuty(d, reason, { uid: profile.uid, name: profile.name || profile.email });
                                setEndingDuty(null);
                                setReason('');
                              }, 'اتنهى التكليف.')
                            }
                          >
                            تأكيد
                          </button>
                        </div>
                      )}
                    </td>
                  </tr>
                );
              })}
              {!duties.length && (
                <tr><td colSpan={8}>مفيش تكليفات مسجلة.</td></tr>
              )}
            </tbody>
          </table>
        </div>
      </div>
      <div className="card" style={{ marginTop: 16 }}>
        <div className="card-title">
          <Icon name="lock" size={18} /> تفويض جديد
        </div>
        <div className="gold-line" />
        <p className="card-note">
          التفويض بيدّي صلاحيات محددة لمدة محددة، يدوي وصريح، وبينتهي بانتهاء مدته أو لما يتلغى. ما بيغيّرش دور
          الشخص ولا طريقة دخوله، ومينفعش حد يفوّض نفسه.
        </p>
        <div className="form-grid">
          <div className="form-group">
            <label htmlFor="gperson">الشخص المفوض</label>
            <select id="gperson" value={delegateUid} onChange={(e) => setDelegateUid(e.target.value)}>
              <option value="">اختار</option>
              {people.filter((p) => p.uid !== profile?.uid).map((p) => (
                <option key={p.uid} value={p.uid}>{p.name} — {p.role}</option>
              ))}
            </select>
          </div>
          <div className="form-group">
            <label htmlFor="gscope">نوع النطاق</label>
            <select id="gscope" value={dScopeKind} onChange={(e) => { setDScopeKind(e.target.value); setDScopeLabel(''); }}>
              {SCOPE_KINDS.map((s) => (
                <option key={s.key} value={s.key}>{s.label}</option>
              ))}
            </select>
          </div>
          <div className="form-group">
            <label htmlFor="gscopelabel">النطاق</label>
            {dScopeOptions.length ? (
              <select id="gscopelabel" value={dScopeLabel} onChange={(e) => setDScopeLabel(e.target.value)}>
                <option value="">اختار</option>
                {dScopeOptions.map((o) => (
                  <option key={o.id} value={o.name}>{o.name}</option>
                ))}
              </select>
            ) : (
              <input id="gscopelabel" value={dScopeLabel} onChange={(e) => setDScopeLabel(e.target.value)} placeholder="اكتب اسم المجموعة أو المادة" />
            )}
          </div>
          <div className="form-group">
            <label htmlFor="gstart">من تاريخ</label>
            <input id="gstart" type="date" value={dStart} onChange={(e) => setDStart(e.target.value)} />
          </div>
          <div className="form-group">
            <label htmlFor="gend">إلى تاريخ</label>
            <input id="gend" type="date" value={dEnd} onChange={(e) => setDEnd(e.target.value)} />
          </div>
        </div>
        <div className="form-group form-span">
          <label>الصلاحيات الممنوحة</label>
          <div className="check-row">
            {DELEGABLE.map((p) => (
              <label key={p.key} className="check">
                <input type="checkbox" checked={permissions.includes(p.key)} onChange={() => setPermissions(toggle(permissions, p.key))} />
                {p.label}
              </label>
            ))}
          </div>
        </div>
        <div className="form-group form-span">
          <label htmlFor="gnote">ملاحظة</label>
          <input id="gnote" value={dNote} onChange={(e) => setDNote(e.target.value)} />
        </div>
        <button className="btn btn-primary" disabled={busy} onClick={submitDelegation}>
          <Icon name="plus" size={16} /> أنشئ التفويض
        </button>
        <div className="table-wrap" style={{ marginTop: 16 }}>
          <table>
            <thead>
              <tr>
                <th>المفوِّض</th><th>المفوض</th><th>الصلاحيات</th><th>النطاق</th><th>من</th><th>إلى</th><th>الحالة</th><th>إجراء</th>
              </tr>
            </thead>
            <tbody>
              {delegations.map((d) => {
                const state = delegationState(d);
                return (
                  <tr key={d.id}>
                    <td data-label="المفوِّض">{d.grantorName}</td>
                    <td data-label="المفوض">{d.delegateName}</td>
                    <td data-label="الصلاحيات">{(d.permissions ?? []).map((p) => dutyLabel(DELEGABLE, p)).join(' · ')}</td>
                    <td data-label="النطاق">{dutyLabel(SCOPE_KINDS, d.scopeKind)}: {d.scopeLabel}</td>
                    <td data-label="من">{d.startDate}</td>
                    <td data-label="إلى">{d.endDate}</td>
                    <td data-label="الحالة">
                      <span className={`badge ${STATE_CLASS[state] ?? 'badge-info'}`}>{STATE_LABEL[state] ?? state}</span>
                      {state === 'revoked' && d.revokeReason ? <div className="footnote">السبب: {d.revokeReason}</div> : null}
                    </td>
                    <td data-label="إجراء">
                      {state === 'active' && (
                        <button className="btn btn-outline btn-sm" disabled={busy} onClick={() => { setEndingDelegation(d.id); setReason(''); }}>
                          إلغاء
                        </button>
                      )}
                      {endingDelegation === d.id && (
                        <div style={{ marginTop: 6 }}>
                          <input placeholder="سبب الإلغاء" value={reason} onChange={(e) => setReason(e.target.value)} />
                          <button
                            className="btn btn-primary btn-sm"
                            disabled={busy}
                            onClick={() =>
                              run(async () => {
                                if (!profile) return;
                                await revokeDelegation(d, reason, { uid: profile.uid, name: profile.name || profile.email });
                                setEndingDelegation(null);
                                setReason('');
                              }, 'اتلغى التفويض.')
                            }
                          >
                            تأكيد
                          </button>
                        </div>
                      )}
                      {(d.decisions ?? []).length > 0 && (
                        <div className="footnote">قرارات أثناء التفويض: {d.decisions.length}</div>
                      )}
                    </td>
                  </tr>
                );
              })}
              {!delegations.length && (
                <tr><td colSpan={8}>مفيش تفويضات مسجلة.</td></tr>
              )}
            </tbody>
          </table>
        </div>
      </div>
    </>
  );
}
