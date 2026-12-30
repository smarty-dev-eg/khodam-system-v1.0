import { useEffect, useState } from 'react';
import { useAuth } from '../lib/auth';
import { useToast } from '../components/Toast';
import Icon from '../components/Icon';
import {
  BACKUP_COLLECTIONS,
  downloadJson,
  exportBackup,
  parseBackup,
  restoreBackup,
  type BackupFile,
  type ExportProgress,
  type RestoreResult,
} from '../lib/backup';
import {
  compareChecks,
  computeChecks,
  lastExportLog,
  listExportLog,
  logExport,
  type ExportChecks,
  type ExportLogEntry,
} from '../lib/opsHealth';

/**
 * النسخ الاحتياطي: تصدير كل البيانات في ملف JSON، واسترجاع ملف في النظام.
 * الشاشة للأب الكاهن ومسؤول النظام بس.
 */
export default function Backup() {
  const { profile } = useAuth();
  const toast = useToast();

  const [exporting, setExporting] = useState(false);
  const [restoring, setRestoring] = useState(false);
  const [summary, setSummary] = useState<ExportProgress[]>([]);
  const [results, setResults] = useState<RestoreResult[]>([]);
  const [text, setText] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [exported, setExported] = useState<BackupFile | null>(null);
  // التحقق من الأرقام وتسجيل التصدير (RF-OPS-01 / RF-OPS-02)
  const [checks, setChecks] = useState<ExportChecks | null>(null);
  const [verdict, setVerdict] = useState<{ verdict: ExportLogEntry['verdict']; differences: string[] } | null>(null);
  const [savedTo, setSavedTo] = useState('');
  const [log, setLog] = useState<ExportLogEntry[]>([]);
  const [logBusy, setLogBusy] = useState(false);

  const refreshLog = () => listExportLog(10).then(setLog).catch(() => undefined);

  useEffect(() => {
    refreshLog();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const canUse = profile?.role === 'priest' || profile?.role === 'developer';

  if (!canUse) {
    return (
      <div className="empty-state-box">
        <div className="state-box-icon"><Icon name="lock" size={30} /></div>
        <h4>الشاشة دي للأب الكاهن ومسؤول النظام</h4>
        <p>النسخ الاحتياطي والاسترجاع بيتغيروا بيانات النظام كلها.</p>
      </div>
    );
  }

  const doExport = async () => {
    setExporting(true);
    setError(null);
    setSummary([]);
    try {
      const { file, summary: sum } = await exportBackup((p) =>
        setSummary((prev) => [...prev.filter((x) => x.name !== p.name), p]),
      );
      setSummary(sum);
      const stamp = new Date().toISOString().slice(0, 10);
      downloadJson(file, `khodam-backup-${stamp}.json`);
      // التحقق من الأرقام قبل ما نقول إن فيه نسخة (RF-OPS-01)
      const nextChecks = computeChecks(file);
      const previous = await lastExportLog().catch(() => null);
      setChecks(nextChecks);
      setVerdict(compareChecks(previous?.checks ?? null, nextChecks));
      setExported(file);
      await refreshLog();
      toast.push('اتعملت النسخة الاحتياطية واتنزلت — راجع أرقام التحقق قبل ما تعتبرها نسخة.');
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setExporting(false);
    }
  };

  const doRestore = async () => {
    setError(null);
    setResults([]);
    let file: BackupFile;
    try {
      file = parseBackup(text);
    } catch (e) {
      setError((e as Error).message);
      return;
    }
    setRestoring(true);
    try {
      const res = await restoreBackup(file, (r) =>
        setResults((prev) => [...prev.filter((x) => x.name !== r.name), r]),
      );
      setResults(res);
      const failed = res.filter((r) => r.error).length;
      toast.push(failed ? `خلص الاسترجاع مع ${failed} مجموعة فيها مشاكل.` : 'خلص الاسترجاع.');
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setRestoring(false);
    }
  };

  const totalExported = summary.reduce((sum, s) => sum + s.count, 0);

  return (
    <>
      <div className="page-head">
        <div>
          <h1>النسخ الاحتياطي</h1>
          <p className="sub">
            تصدير كل بيانات النظام في ملف واحد، واسترجاع ملف نسخة احتياطية.
          </p>
        </div>
      </div>

      <div className="warning-msg">
        حسابات الدخول (كلمات السر) مش بتنسخ: Firebase مش بيسمح بقراءتها. النسخة بتحتوي مستندات
        النظام كلها، وبعد الاسترجاع كل مستخدم بيعمل «نسيت كلمة السر» أو بتديله كلمة سر من إدارة الحسابات.
      </div>

      {error && <div className="danger-msg">{error}</div>}

      <div className="card">
        <div className="card-title">
          <Icon name="folder" />
          تصدير نسخة
        </div>
        <div className="gold-line" />
        <p className="card-note">
          الملف بيتنزل على جهازك، ومش بيروح لأي سيرفر تاني. عدد المجموعات:{' '}
          {BACKUP_COLLECTIONS.length}
          {summary.length > 0 ? ` · إجمالي المستندات: ${totalExported}` : ''}
        </p>
        <div className="btn-row" style={{ marginTop: 12 }}>
          <button className="btn btn-primary" onClick={doExport} disabled={exporting}>
            {exporting ? 'جاري التصدير…' : 'صدّر نسخة احتياطية'}
          </button>
          {exported && (
            <button
              className="btn btn-outline"
              onClick={() => downloadJson(exported, `khodam-backup-${new Date().toISOString().slice(0, 10)}.json`)}
            >
              نزّل الملف تاني
            </button>
          )}
        </div>
        {summary.length > 0 && (
          <div className="table-wrap" style={{ marginTop: 14 }}>
            <table>
              <thead>
                <tr>
                  <th>المجموعة</th>
                  <th>عدد المستندات</th>
                </tr>
              </thead>
              <tbody>
                {summary.map((s) => (
                  <tr key={s.name}>
                    <td data-label="المجموعة">{s.label}</td>
                    <td data-label="عدد المستندات">{s.count}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {checks && (
        <div className="card">
          <div className="card-title">
            <Icon name="check" />
            التحقق من أرقام النسخة (RF-OPS-01)
          </div>
          <div className="gold-line" />
          <div className={`badge ${verdict?.verdict === 'ok' ? 'badge-success' : verdict?.verdict === 'first' ? 'badge-muted' : 'badge-warning'}`}>
            {verdict?.verdict === 'ok'
              ? 'الأرقام مطابقة لآخر نسخة'
              : verdict?.verdict === 'first'
                ? 'أول نسخة مسجّلة — مفيش أرقام تتحاكي معاها'
                : 'الأرقام اتغيرت عن آخر نسخة — راجع الفرق قبل ما تعتبرها نسخة'}
          </div>
          <div className="table-wrap" style={{ marginTop: 12 }}>
            <table>
              <thead>
                <tr>
                  <th>الرقم</th>
                  <th>القيمة</th>
                </tr>
              </thead>
              <tbody>
                <tr><td data-label="الرقم">عدد الدارسين</td><td data-label="القيمة">{checks.students}</td></tr>
                <tr><td data-label="الرقم">عدد التسجيلات</td><td data-label="القيمة">{checks.enrollments}</td></tr>
                <tr><td data-label="الرقم">سجلات الحضور</td><td data-label="القيمة">{checks.attendance}</td></tr>
                <tr><td data-label="الرقم">النوتة</td><td data-label="القيمة">{checks.notes}</td></tr>
                <tr><td data-label="الرقم">نسخ النتائج</td><td data-label="القيمة">{checks.termResults}</td></tr>
                {Object.entries(checks.subjectSums).map(([subject, sum]) => (
                  <tr key={subject}>
                    <td data-label="الرقم">مجموع مادة {subject}</td>
                    <td data-label="القيمة">{sum}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {verdict && verdict.differences.length > 0 && (
            <ul className="footnote" style={{ marginTop: 10 }}>
              {verdict.differences.map((d) => (
                <li key={d}>{d}</li>
              ))}
            </ul>
          )}
          <div className="toolbar" style={{ marginTop: 12 }}>
            <input
              className="quick-eval-input"
              placeholder="فين حفظت النسخة؟ (مثال: فلاشة أمين الخدمة)"
              value={savedTo}
              onChange={(e) => setSavedTo(e.target.value)}
              style={{ minWidth: 300 }}
            />
            <button
              className="btn btn-primary"
              disabled={logBusy || !savedTo.trim() || !profile}
              onClick={async () => {
                if (!profile || !checks || !verdict) return;
                setLogBusy(true);
                try {
                  await logExport({
                    entry: {
                      by: profile.uid,
                      byName: profile.name,
                      savedTo: savedTo.trim(),
                      documentCount: totalExported,
                      checks,
                      verdict: verdict.verdict,
                      differences: verdict.differences,
                    },
                  });
                  setSavedTo('');
                  await refreshLog();
                  toast.push('اتسجلت النسخة: مين أخدها وامتى وفين اتحفظت.');
                } catch (e) {
                  setError((e as Error).message);
                } finally {
                  setLogBusy(false);
                }
              }}
            >
              سجّل النسخة
            </button>
          </div>
          <p className="footnote">
            النسخة على نفس النظام مش نسخة. لازم تتحفظ بره النظام (فلاشة أو تخزين مستقل)، والتسجيل
            هو اللي بيثبت إن ده حصل.
          </p>
        </div>
      )}

      {log.length > 0 && (
        <div className="card">
          <div className="card-title">
            <Icon name="clock" />
            سجل النسخ (RF-OPS-02)
          </div>
          <div className="gold-line" />
          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>التاريخ</th>
                  <th>اللي أخدها</th>
                  <th>فين اتحفظت</th>
                  <th>عدد المستندات</th>
                  <th>نتيجة التحقق</th>
                </tr>
              </thead>
              <tbody>
                {log.map((l) => (
                  <tr key={l.id}>
                    <td data-label="التاريخ">{l.exportedAt?.slice(0, 16).replace('T', ' ')}</td>
                    <td data-label="اللي أخدها">{l.byName ?? l.by}</td>
                    <td data-label="فين اتحفظت">{l.savedTo}</td>
                    <td data-label="عدد المستندات">{l.documentCount}</td>
                    <td data-label="نتيجة التحقق">
                      {l.verdict === 'ok' ? 'مطابقة' : l.verdict === 'first' ? 'أول نسخة' : 'اتغيرت'}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      <div className="card">
        <div className="card-title">
          <Icon name="layers" />
          استرجاع نسخة
        </div>
        <div className="gold-line" />
        <p className="card-note">
          الصق محتوى ملف النسخة هنا. المستندات بتتكتب بمعرّفاتها زي ما هي، فأي مستند موجود
          بنفس المعرّف بيتستبدل بمحتوى النسخة.
        </p>
        <div className="form-group" style={{ marginTop: 10 }}>
          <label>محتوى ملف النسخة (JSON)</label>
          <textarea
            dir="ltr"
            rows={8}
            value={text}
            placeholder='{"app":"khodam-system","version":1,"collections":{...}}'
            onChange={(e) => setText(e.target.value)}
          />
        </div>
        <button
          className="btn btn-primary"
          onClick={doRestore}
          disabled={restoring || text.trim().length === 0}
        >
          {restoring ? 'جاري الاسترجاع…' : 'استرجع النسخة'}
        </button>
        {results.length > 0 && (
          <div className="table-wrap" style={{ marginTop: 14 }}>
            <table>
              <thead>
                <tr>
                  <th>المجموعة</th>
                  <th>اتكتب</th>
                  <th>الحالة</th>
                </tr>
              </thead>
              <tbody>
                {results.map((r) => (
                  <tr key={r.name}>
                    <td data-label="المجموعة">{r.label}</td>
                    <td data-label="اتكتب">{r.written}</td>
                    <td data-label="الحالة">
                      {r.error ? (
                        <span className="badge badge-danger">{r.error}</span>
                      ) : (
                        <span className="badge badge-success">تمام</span>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </>
  );
}
