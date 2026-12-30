import { useEffect, useState } from 'react';
import Icon from '../components/Icon';
import { useToast } from '../components/Toast';
import { useAuth } from '../lib/auth';
import { listBatches, listStudents } from '../lib/data';
import {
  IMPORT_FIELDS,
  IMPORT_KINDS,
  commitStudentImport,
  dryRunReport,
  listImportedStudents,
  listImportRuns,
  previewStudents,
  previewWithMapping,
  suggestMapping,
  verifyImportedStudents,
  type ColumnMapping,
  type ImportedStudentRow,
  type ImportPreview,
  type ImportRun,
} from '../lib/imports';
import type { Role } from '../lib/types';

/**
 * استيراد البيانات التاريخية (§15.2 و§15.3).
 * اختيار الملف ← نوع البيانات ← معاينة ← تحقق وتكرار وتعارض ← اللي محتاج مراجعة
 * ← الاعتماد ← تقرير بما اتدخل واستُبعد وليه. مفيش استبدال ولا مسح،
 * والمستورد بيتحفظ غير معتمد لحد ما يراجعه حد.
 */

const CAN_IMPORT: Role[] = ['amin', 'priest', 'developer'];

export default function ImportData() {
  const { profile } = useAuth();
  const toast = useToast();
  const canImport = Boolean(profile && CAN_IMPORT.includes(profile.role));

  const [fileName, setFileName] = useState('');
  const [preview, setPreview] = useState<ImportPreview | null>(null);
  // ربط الأعمدة والاستيراد التجريبي (RF-IMP-01 / RF-IMP-03)
  const [rawText, setRawText] = useState('');
  const [mapping, setMapping] = useState<ColumnMapping>({});
  const [headers, setHeaders] = useState<string[]>([]);
  const [stage, setStage] = useState<'idle' | 'map' | 'preview'>('idle');
  const [runs, setRuns] = useState<ImportRun[]>([]);
  const [imported, setImported] = useState<ImportedStudentRow[]>([]);
  const [verifying, setVerifying] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [ok, setOk] = useState<string | null>(null);

  const loadImported = () => listImportedStudents().then(setImported).catch(() => undefined);

  useEffect(() => {
    listImportRuns().then(setRuns).catch(() => undefined);
    loadImported();
  }, []);

  const pending = imported.filter((r) => !r.verified);

  const verify = async (ids: string[]) => {
    if (!profile || !ids.length) return;
    setVerifying(true);
    setError(null);
    try {
      const done = await verifyImportedStudents(ids, { uid: profile.uid, name: profile.name });
      toast.push(`اتأكد من ${done} دارس مستورد.`);
      await loadImported();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setVerifying(false);
    }
  };

  const context = async () => {
    const [students, batches] = await Promise.all([listStudents(), listBatches()]);
    return {
      existingStudents: students.map((s) => ({ id: s.id, name: s.name, code: s.code, email: s.email, phone: s.phone })),
      batchNames: batches.map((b) => ({ id: b.id, name: b.name })),
    };
  };

  const onFile = async (file: File | null) => {
    setError(null);
    setOk(null);
    setPreview(null);
    if (!file) return;
    setFileName(file.name);
    setBusy(true);
    try {
      const text = await file.text();
      setRawText(text);
      const ctx = await context();
      // نعرض الأعمدة الأول، والمعاينة تتحسب بالمطابقة المقترحة — عشان الأرقام
      // اللي المستخدم شايفها تبقى نفس اللي هتتنفّذ
      const headerRow = previewStudents(text, ctx).headers;
      const guess = suggestMapping(headerRow);
      setHeaders(headerRow);
      setMapping(guess);
      setPreview(previewWithMapping(text, guess, ctx));
      setStage('map');
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  /** تطبيق المطابقة اللي اختارها المستخدم وإعادة المعاينة (المرحلة ٤). */
  const applyMapping = async () => {
    setBusy(true);
    setError(null);
    try {
      setPreview(previewWithMapping(rawText, mapping, await context()));
      setStage('preview');
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const approve = async () => {
    if (!preview || !profile) return;
    setBusy(true);
    setError(null);
    try {
      const run = await commitStudentImport(preview, fileName, await context(), {
        uid: profile.uid,
        name: profile.name || profile.email,
      });
      toast.push('اتعتمد الاستيراد.');
      setOk(`اتسجل ${run.importedCount} دارس من ${run.totalRows} صف، واستُبعد ${run.excludedCount}.`);
      setPreview(null);
      setFileName('');
      setRuns(await listImportRuns());
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  if (!canImport) {
    return (
      <div className="card">
        <div className="card-title">استيراد البيانات</div>
        <div className="gold-line" />
        <p className="card-note">الشاشة دي لأمين الخدمة والأب الكاهن ومسؤول النظام.</p>
      </div>
    );
  }

  const kind = IMPORT_KINDS[0];

  return (
    <>
      <div className="page-head">
        <div>
          <h1>استيراد البيانات</h1>
          <p className="sub">البيانات التاريخية بتتنقل زي ما هي، وبتتحفظ غير معتمدة لحد ما تراجعها.</p>
        </div>
      </div>

      {error && <div className="danger-msg">{error}</div>}
      {ok && <div className="success-msg">{ok}</div>}

      <div className="card">
        <div className="card-title">
          <Icon name="folder" size={18} /> ملف جديد
        </div>
        <div className="gold-line" />
        <p className="card-note">نوع البيانات: <b>{kind.label}</b> · {kind.hint}</p>
        <div className="form-group">
          <label htmlFor="impfile">اختار ملف CSV</label>
          <input id="impfile" type="file" accept=".csv,text/csv" disabled={busy} onChange={(e) => onFile(e.target.files?.[0] ?? null)} />
          {fileName && <div className="footnote">الملف: {fileName}</div>}
        </div>
      </div>

      {stage !== 'idle' && headers.length > 0 && (
        <div className="card" style={{ marginTop: 16 }}>
          <div className="card-title">
            <Icon name="layers" size={18} /> ربط الأعمدة (RF-IMP-01)
          </div>
          <div className="gold-line" />
          <p className="card-note">
            الأعمدة اللي في ملفك قصاد الحقول اللي في النظام. الاقتراح جاي من أسماء الأعمدة،
            ولو غلط غيّره قبل ما تعمل معاينة.
          </p>
          <div className="table-wrap" style={{ marginTop: 10 }}>
            <table>
              <thead>
                <tr>
                  <th>الحقل في النظام</th>
                  <th>العمود في ملفك</th>
                </tr>
              </thead>
              <tbody>
                {IMPORT_FIELDS.map((f) => (
                  <tr key={f.key}>
                    <td data-label="الحقل">
                      {f.label}
                      {f.required ? ' (مطلوب)' : ''}
                    </td>
                    <td data-label="العمود">
                      <select
                        className="quick-eval-input"
                        aria-label={`عمود ${f.label}`}
                        value={mapping[f.key] ?? ''}
                        onChange={(e) =>
                          setMapping((prev) => ({
                            ...prev,
                            [f.key]: e.target.value === '' ? null : Number(e.target.value),
                          }))
                        }
                      >
                        <option value="">— مش في الملف —</option>
                        {headers.map((h, idx) => (
                          <option key={`${h}-${idx}`} value={idx}>
                            {h}
                          </option>
                        ))}
                      </select>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <div className="btn-row" style={{ marginTop: 12 }}>
            <button className="btn btn-primary" onClick={applyMapping} disabled={busy}>
              طبّق المطابقة واعمل معاينة
            </button>
          </div>
        </div>
      )}

      {preview && (
        <div className="card" style={{ marginTop: 16 }}>
          <div className="card-title">
            <Icon name="search" size={18} /> معاينة قبل الاعتماد
          </div>
          <div className="gold-line" />
          <p className="card-note">
            {preview.rows.length} صف · {preview.valid.length} صالح · {preview.excluded.length} مستبعد ·{' '}
            {preview.needsReview.length} محتاج مراجعة
          </p>
          {(() => {
            const dry = dryRunReport(preview);
            return (
              <div className={dry.blocked ? 'warning-msg' : 'success-msg'} style={{ marginTop: 8 }}>
                <b>الاستيراد التجريبي (RF-IMP-03):</b> هيتضاف {dry.willAdd} · مكرر {dry.duplicate} · بلا أصل{' '}
                {dry.noSource} · محتاج مراجعة {dry.needsReview}.
                {dry.blocked && ' الصف بلا أصل بيوقف العملية — صحّح الملف أو المطابقة الأول.'}
              </div>
            );
          })()}

          {!!preview.excluded.length && (
            <>
              <div className="section-header">صفوف مستبعدة</div>
              <ul className="apply-steps">
                {preview.excluded.map((x) => (
                  <li key={`ex-${x.line}-${x.reason}`}>سطر {x.line}: {x.reason}</li>
                ))}
              </ul>
            </>
          )}

          {!!preview.needsReview.length && (
            <>
              <div className="section-header">محتاج مراجعة (هيتسجل زي ما هو)</div>
              <ul className="apply-steps">
                {preview.needsReview.map((x) => (
                  <li key={`rv-${x.line}-${x.reason}`}>سطر {x.line}: {x.reason}</li>
                ))}
              </ul>
            </>
          )}

          <div className="table-wrap" style={{ marginTop: 12 }}>
            <table>
              <thead>
                <tr>
                  <th>سطر</th><th>الاسم</th><th>الكود</th><th>التليفون</th><th>الدفعة</th><th>الحالة</th>
                </tr>
              </thead>
              <tbody>
                {preview.valid.slice(0, 30).map((r) => (
                  <tr key={r.line}>
                    <td data-label="سطر">{r.line}</td>
                    <td data-label="الاسم">{r.values.name}</td>
                    <td data-label="الكود">{r.values.code || '—'}</td>
                    <td data-label="التليفون">{r.values.phone || '—'}</td>
                    <td data-label="الدفعة">{r.values.batch || '—'}</td>
                    <td data-label="الحالة">{r.values.status || 'نشط'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {preview.valid.length > 30 && (
            <p className="footnote">معروض أول ٣٠ صف من {preview.valid.length}.</p>
          )}

          <button className="btn btn-primary" style={{ marginTop: 12 }} disabled={busy} onClick={approve}>
            <Icon name="check" size={16} /> اعتمد الاستيراد
          </button>
        </div>
      )}

      <div className="card" style={{ marginTop: 16 }}>
        <div className="card-title">
          <Icon name="check" size={18} /> مراجعة الدارسين المستوردين
        </div>
        <div className="gold-line" />
        <p className="card-note">
          كل دارس دخل باستيراد بيتسجل بمصدره وتاريخ إدخاله، وبيقعد «مش متراجع» لحد ما حد يتأكد منه —
          الاستيراد مش اعتماد. الأرقام اللي فوق في التقارير بتشملهم عادي، بس الحالة دي بتوريك مين لسه محتاج مراجعة.
        </p>
        <div className="lines">
          <div className="line"><span>مستوردين لسه ما اتراجعوش</span><b>{pending.length}</b></div>
          <div className="line"><span>مستوردين اتأكد منهم</span><b>{imported.length - pending.length}</b></div>
        </div>
        <div className="table-wrap" style={{ marginTop: 12 }}>
          <table>
            <thead>
              <tr><th>الدارس</th><th>الكود</th><th>الملف</th><th>تاريخ الإدخال</th><th>اللي استورد</th><th>الحالة</th><th>إجراء</th></tr>
            </thead>
            <tbody>
              {pending.map((r) => (
                <tr key={r.id}>
                  <td data-label="الدارس">{r.name}</td>
                  <td data-label="الكود" className="cw-code">{r.code || '—'}</td>
                  <td data-label="الملف">{r.fileName || '—'}</td>
                  <td data-label="تاريخ الإدخال">{r.importedAt.slice(0, 10) || '—'}</td>
                  <td data-label="اللي استورد">{r.importedByName || '—'}</td>
                  <td data-label="الحالة"><span className="badge badge-warning">مش متراجع</span></td>
                  <td data-label="إجراء">
                    <button className="btn btn-outline btn-sm" disabled={verifying || !canImport} onClick={() => verify([r.id])}>
                      اتأكدت منه
                    </button>
                  </td>
                </tr>
              ))}
              {!pending.length && (
                <tr><td colSpan={7}>مفيش صفوف مستوردة مستنية مراجعة.</td></tr>
              )}
            </tbody>
          </table>
        </div>
        {pending.length > 0 && canImport && (
          <button className="btn btn-primary" style={{ marginTop: 12 }} disabled={verifying} onClick={() => verify(pending.map((r) => r.id))}>
            <Icon name="check" size={16} /> اتأكد من كل اللي فوق ({pending.length})
          </button>
        )}
      </div>

      <div className="card" style={{ marginTop: 16 }}>
        <div className="card-title">
          <Icon name="clipboard" size={18} /> تقارير الاستيراد السابقة
        </div>
        <div className="gold-line" />
        <div className="table-wrap">
          <table>
            <thead>
              <tr>
                <th>الملف</th><th>اللي دخل</th><th>اللي اتبعد</th><th>محتاج مراجعة</th><th>اللي عمله</th><th>التاريخ</th>
              </tr>
            </thead>
            <tbody>
              {runs.map((r) => (
                <tr key={r.id}>
                  <td data-label="الملف">{r.fileName}</td>
                  <td data-label="اللي دخل">{r.importedCount}</td>
                  <td data-label="اللي اتبعد">{r.excludedCount}</td>
                  <td data-label="محتاج مراجعة">{r.reviewCount}</td>
                  <td data-label="اللي عمله">{r.importedByName}</td>
                  <td data-label="التاريخ">{String(r.importedAt ?? '').slice(0, 10)}</td>
                </tr>
              ))}
              {!runs.length && (
                <tr><td colSpan={6}>مفيش استيراد اتسجل قبل كده.</td></tr>
              )}
            </tbody>
          </table>
        </div>
      </div>
    </>
  );
}
