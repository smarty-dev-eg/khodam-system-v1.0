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
