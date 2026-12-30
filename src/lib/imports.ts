import { collection, doc, getDocs, serverTimestamp, updateDoc, writeBatch } from 'firebase/firestore';
import { db } from './firebase';
import type { Student } from './types';

/**
 * استيراد البيانات التاريخية (§15.2 و§15.3).
 *
 * القواعد اللي بنمشي عليها:
 * - مفيش اختراع: السجل بيتنقل زي ما هو في الملف، وأي خانة مش موجودة بتفضل فاضية.
 * - كل مجموعة بيانات مربوطة بمصدرها وتاريخ إدخالها (`source` على كل صف).
 * - المستورد مش معتمد تلقائيًا: `verified: false` لحد ما حد يراجعه.
 * - الاستيراد ما بيستبدلش ولا بيمسح أي بيانات موجودة — الصفوف المتعارضة بتتستبعد
 *   وبتتكتب في تقرير الاستيراد بسببه.
 */

export type ImportKind = 'students';

export const IMPORT_KINDS: { key: ImportKind; label: string; hint: string }[] = [
  {
    key: 'students',
    label: 'دارسين',
    hint: 'الأعمدة: الاسم (مطلوب)، الكود، الإيميل، التليفون، الدفعة، الخادم، الحالة',
  },
];

export interface ParsedRow {
  line: number;
  values: Record<string, string>;
}

export interface RowIssue {
  line: number;
  reason: string;
}

export interface ImportPreview {
  headers: string[];
  rows: ParsedRow[];
  valid: ParsedRow[];
  excluded: RowIssue[];
  needsReview: RowIssue[];
}

export interface ImportRun {
  id: string;
  kind: ImportKind;
  fileName: string;
  importedBy: string;
  importedByName: string;
  importedAt?: unknown;
  totalRows: number;
  importedCount: number;
  excludedCount: number;
  excluded: RowIssue[];
  reviewCount: number;
}

/** CSV بسيط: بيتعامل مع علامات التنصيص والفواصل جوه النص والأسطر المتعددة. */
export function parseCsv(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = '';
  let quoted = false;
  const src = text.replace(/^\uFEFF/, '').replace(/\r\n/g, '\n').replace(/\r/g, '\n');
  for (let i = 0; i < src.length; i++) {
    const ch = src[i];
    if (quoted) {
      if (ch === '"' && src[i + 1] === '"') {
        cell += '"';
        i++;
      } else if (ch === '"') {
        quoted = false;
      } else {
        cell += ch;
      }
      continue;
    }
    if (ch === '"') {
      quoted = true;
    } else if (ch === ',') {
      row.push(cell);
      cell = '';
    } else if (ch === '\n') {
      row.push(cell);
      rows.push(row);
      row = [];
      cell = '';
    } else {
      cell += ch;
    }
  }
  if (cell.length || row.length) {
    row.push(cell);
    rows.push(row);
  }
  return rows.filter((r) => r.some((c) => c.trim().length));
}

/**
 * ربط الأعمدة (RF-IMP-01، المرحلة ٣): الملف بييجي بأسماء أعمدة مختلفة،
 * فبنعرض على المستخدم كل عمود في ملفه قصاد الحقل اللي في النظام،
 * وبنقترح مطابقة من الأسماء المعروفة، والقرار النهائي له.
 */
export const IMPORT_FIELDS: { key: string; label: string; required?: boolean }[] = [
  { key: 'name', label: 'الاسم', required: true },
  { key: 'code', label: 'الكود' },
  { key: 'email', label: 'الإيميل' },
  { key: 'phone', label: 'التليفون' },
  { key: 'batch', label: 'الدفعة' },
  { key: 'servant', label: 'الخادم' },
  { key: 'status', label: 'الحالة' },
];

export type ColumnMapping = Record<string, number | null>;

/** اقتراح مطابقة من أسماء الأعمدة المعروفة (المستخدم بيقدر يغيّرها). */
export function suggestMapping(headers: string[]): ColumnMapping {
  const mapping: ColumnMapping = {};
  for (const field of IMPORT_FIELDS) mapping[field.key] = null;
  // ١) مطابقة بالاسم بالظبط
  headers.forEach((h, idx) => {
    const key = HEADER_ALIASES[h.trim()] ?? h.trim();
    if (IMPORT_FIELDS.some((f) => f.key === key) && mapping[key] === null) mapping[key] = idx;
  });
  // ٢) لو لسه فيه حقل بلا عمود: مطابقة بالاحتواء («اسم الدارس» = الاسم)
  for (const field of IMPORT_FIELDS) {
    if (mapping[field.key] !== null) continue;
    const aliases = Object.entries(HEADER_ALIASES)
      .filter(([, key]) => key === field.key)
      .map(([alias]) => alias);
    const idx = headers.findIndex((h, i) => {
      if (Object.values(mapping).includes(i)) return false;
      const text = h.trim();
      return aliases.some((a) => text.includes(a));
    });
    if (idx >= 0) mapping[field.key] = idx;
  }
  return mapping;
}

export interface DryRunReport {
  willAdd: number;
  duplicate: number;
  noSource: number;
  needsReview: number;
  blocked: boolean;
  /** الصف بلا أصل بيوقف العملية (RF-IMP-04) */
  blockers: RowIssue[];
}

/** تقرير الاستيراد التجريبي (RF-IMP-03): بيقول هيتضاف كام وهيتكرر كام قبل أي كتابة. */
export function dryRunReport(preview: ImportPreview): DryRunReport {
  const duplicate = preview.excluded.filter((e) => e.reason.includes('مستخدم بالفعل') || e.reason.includes('مسجل بالفعل')).length;
  const noSource = preview.excluded.filter((e) => e.reason.includes('من غير')).length;
  return {
    willAdd: preview.valid.length,
    duplicate,
    noSource,
    needsReview: preview.needsReview.length,
    blocked: noSource > 0,
    blockers: preview.excluded.filter((e) => e.reason.includes('من غير')),
  };
}

const HEADER_ALIASES: Record<string, string> = {
  الاسم: 'name',
  اسم: 'name',
  name: 'name',
  الكود: 'code',
  كود: 'code',
  code: 'code',
  الإيميل: 'email',
  الايميل: 'email',
  email: 'email',
  التليفون: 'phone',
  الموبايل: 'phone',
  phone: 'phone',
  الدفعة: 'batch',
  دفعة: 'batch',
  batch: 'batch',
  الخادم: 'servant',
  خادم: 'servant',
  servant: 'servant',
  الحالة: 'status',
  حالة: 'status',
  status: 'status',
};

const STATUSES: Record<string, Student['status']> = {
  نشط: 'active',
  active: 'active',
  مستمع: 'listener',
  listener: 'listener',
  مؤجل: 'postponed',
  postponed: 'postponed',
  منقطع: 'interrupted',
  interrupted: 'interrupted',
  منسحب: 'withdrawn',
  withdrawn: 'withdrawn',
};

export interface ImportContext {
  existingStudents: Pick<Student, 'id' | 'name' | 'code' | 'email' | 'phone'>[];
  batchNames: { id: string; name: string }[];
}

/**
 * معاينة بمطابقة أعمدة يحددها المستخدم. أي حقل مطلوب بلا عمود = الصف بلا أصل،
 * والعملية بتتوقف بدل ما تدخل بيانات ناقصة بصمت (RF-IMP-04).
 */
export function previewWithMapping(text: string, mapping: ColumnMapping, ctx: ImportContext): ImportPreview {
  const table = parseCsv(text);
  if (!table.length) return { headers: [], rows: [], valid: [], excluded: [], needsReview: [] };
  const rawHeaders = table[0].map((h) => h.trim());
  const missingRequired = IMPORT_FIELDS.filter((f) => f.required && (mapping[f.key] === null || mapping[f.key] === undefined));
  const rows: ParsedRow[] = table.slice(1).map((cells, i) => {
    const values: Record<string, string> = {};
    for (const field of IMPORT_FIELDS) {
      const idx = mapping[field.key];
      values[field.key] = idx === null || idx === undefined ? '' : (cells[idx] ?? '').trim();
    }
    return { line: i + 2, values };
  });
  if (missingRequired.length) {
    // مفيش عمود للاسم: كل الصفوف بلا أصل، والعملية متوقفة
    return {
      headers: rawHeaders,
      rows,
      valid: [],
      excluded: rows.map((r) => ({ line: r.line, reason: `من غير ${missingRequired.map((f) => f.label).join(' / ')}` })),
      needsReview: [],
    };
  }
  return validateRows(rows, ctx, rawHeaders);
}

/** المراحل ٣–٧: معاينة، تحقق، تكرار، تعارض، والسجلات اللي محتاجة مراجعة. */
export function previewStudents(text: string, ctx: ImportContext): ImportPreview {
  const table = parseCsv(text);
  if (!table.length) return { headers: [], rows: [], valid: [], excluded: [], needsReview: [] };
  const headers = table[0].map((h) => HEADER_ALIASES[h.trim()] ?? h.trim());
  const rows: ParsedRow[] = table.slice(1).map((cells, i) => {
    const values: Record<string, string> = {};
    headers.forEach((h, idx) => {
      values[h] = (cells[idx] ?? '').trim();
    });
    return { line: i + 2, values };
  });

  return validateRows(rows, ctx, headers);
}

function validateRows(rows: ParsedRow[], ctx: ImportContext, headers: string[]): ImportPreview {
  const excluded: RowIssue[] = [];
  const needsReview: RowIssue[] = [];
  const valid: ParsedRow[] = [];
  const seenCodes = new Set<string>();
  const seenEmails = new Set<string>();

  for (const row of rows) {
    const name = row.values.name ?? '';
    if (!name) {
      excluded.push({ line: row.line, reason: 'من غير اسم' });
      continue;
    }
    const code = row.values.code ?? '';
    const email = (row.values.email ?? '').toLowerCase();
    if (code) {
      const clash = ctx.existingStudents.some((s) => s.code === code) || seenCodes.has(code);
      if (clash) {
        excluded.push({ line: row.line, reason: `الكود ${code} مستخدم بالفعل` });
        continue;
      }
      seenCodes.add(code);
    }
    if (email) {
      const clash = ctx.existingStudents.some((s) => (s.email ?? '').toLowerCase() === email) || seenEmails.has(email);
      if (clash) {
        excluded.push({ line: row.line, reason: `الإيميل ${email} مسجل بالفعل` });
        continue;
      }
      seenEmails.add(email);
    }
    const sameName = ctx.existingStudents.some((s) => s.name.trim() === name);
    if (sameName) {
      needsReview.push({ line: row.line, reason: 'اسم موجود بالفعل — راجعه قبل الاعتماد' });
    }
    if (row.values.status && !STATUSES[row.values.status]) {
      needsReview.push({ line: row.line, reason: `حالة غير معروفة: ${row.values.status}` });
    }
    if (row.values.batch && !ctx.batchNames.some((b) => b.name.trim() === row.values.batch.trim())) {
      needsReview.push({ line: row.line, reason: `دفعة غير موجودة: ${row.values.batch}` });
    }
    valid.push(row);
  }
  return { headers, rows, valid, excluded, needsReview };
}

/** المرحلة ٨–٩: الاعتماد بيكتب الصفوف بحالتها غير المعتمدة، وبيرجّع تقرير. */
export async function commitStudentImport(
  preview: ImportPreview,
  fileName: string,
  ctx: ImportContext,
  actor: { uid: string; name: string },
): Promise<ImportRun> {
  const batch = writeBatch(db);
  const source = {
    fileName,
    importedAt: new Date().toISOString(),
    importedBy: actor.uid,
    importedByName: actor.name,
  };
  let imported = 0;
  for (const row of preview.valid) {
    const ref = doc(collection(db, 'students'));
    const batchId = ctx.batchNames.find((b) => b.name.trim() === (row.values.batch ?? '').trim())?.id ?? '';
    const status = STATUSES[row.values.status ?? ''] ?? 'active';
    batch.set(ref, {
      name: row.values.name.trim(),
      code: row.values.code?.trim() || '',
      email: row.values.email?.trim() || '',
      phone: row.values.phone?.trim() || '',
      batchId,
      servantIds: [],
      status,
      // مستورد مش معتمد: لحد ما حد يراجعه (§15.2)
      verified: false,
      importRun: source,
      createdAt: serverTimestamp(),
      createdBy: actor.uid,
    });
    imported++;
  }
  const runRef = doc(collection(db, 'importRuns'));
  const run: Omit<ImportRun, 'id'> = {
    kind: 'students',
    fileName,
    importedBy: actor.uid,
    importedByName: actor.name,
    importedAt: new Date().toISOString(),
    totalRows: preview.rows.length,
    importedCount: imported,
    excludedCount: preview.excluded.length,
    excluded: preview.excluded,
    reviewCount: preview.needsReview.length,
  };
  batch.set(runRef, { ...run, createdAt: serverTimestamp() });
  await batch.commit();
  return { id: runRef.id, ...run };
}

export async function listImportRuns(): Promise<ImportRun[]> {
  const snap = await getDocs(collection(db, 'importRuns'));
  return snap.docs
    .map((d) => ({ id: d.id, ...(d.data() as Omit<ImportRun, 'id'>) }))
    .sort((a, b) => String(b.importedAt ?? '').localeCompare(String(a.importedAt ?? '')));
}

export interface ImportedStudentRow {
  id: string;
  name: string;
  code: string;
  status: string;
  fileName: string;
  importedAt: string;
  importedByName: string;
  verified: boolean;
}

/** الدارسين اللي دخلوا باستيراد — عشان تفرقهم عن اللي اتسجلوا جوه النظام (§15.2). */
export async function listImportedStudents(): Promise<ImportedStudentRow[]> {
  const snap = await getDocs(collection(db, 'students'));
  return snap.docs
    .map((d) => ({ id: d.id, ...(d.data() as Omit<Student, 'id'>) }))
    .filter((s) => Boolean(s.importRun))
    .map((s) => ({
      id: s.id,
      name: s.name,
      code: s.code ?? '',
      status: s.status ?? '',
      fileName: s.importRun?.fileName ?? '',
      importedAt: s.importRun?.importedAt ?? '',
      importedByName: s.importRun?.importedByName ?? '',
      verified: s.verified === true,
    }))
    .sort((a, b) => a.name.localeCompare(b.name, 'ar'));
}

/** مراجعة صف مستورد: بيبقى معتمد بعد المراجعة بس، مش تلقائي. */
export async function verifyImportedStudents(
  ids: string[],
  actor: { uid: string; name: string },
): Promise<number> {
  let done = 0;
  for (const id of ids) {
    await updateDoc(doc(db, 'students', id), {
      verified: true,
      verifiedBy: actor.uid,
      verifiedByName: actor.name,
      verifiedAt: serverTimestamp(),
    });
    done++;
  }
  return done;
}
