import { collection, doc, getDocs, setDoc, writeBatch } from 'firebase/firestore';
import { db } from './firebase';

/**
 * النسخ الاحتياطي والاسترجاع.
 *
 * التصدير بيقرا كل المجموعات وبيطلع ملف JSON واحد. الاسترجاع بيقرا نفس الشكل
 * وبيكتب المستندات بمعرّفاتها زي ما هي.
 *
 * تنبيه مهم بيتعرض في الشاشة: حسابات الدخول نفسها (كلمات السر) مش موجودة في
 * Firestore أصلاً — اللي بيتنسخ هو مستندات النظام، فالمستخدم بعد الاسترجاع
 * بيسجّل دخول بكلمة سر جديدة أو بإعادة تعيين.
 */

export const BACKUP_COLLECTIONS = [
  { name: 'settings', label: 'الإعدادات' },
  { name: 'roles', label: 'الأدوار' },
  { name: 'users', label: 'حسابات المستخدمين' },
  { name: 'servants', label: 'سجلات الخدام' },
  { name: 'students', label: 'الدارسين' },
  { name: 'batches', label: 'الدفعات' },
  { name: 'books', label: 'الكتب' },
  { name: 'terms', label: 'الترمات' },
  { name: 'offerings', label: 'المناهج' },
  { name: 'sessions', label: 'مواعيد الدراسة' },
  { name: 'attendance', label: 'الحضور' },
  { name: 'spiritualNotes', label: 'النوتة الروحية' },
  { name: 'workScores', label: 'أعمال السنة' },
  { name: 'examResults', label: 'درجات الامتحانات' },
  { name: 'examSchedules', label: 'جداول الامتحانات' },
  { name: 'examMarkRequests', label: 'طلبات تعديل الدرجات' },
  { name: 'auditLog', label: 'سجل الأحداث' },
  { name: 'codes', label: 'الأكواد' },
  { name: 'counters', label: 'العدادات' },
] as const;

export interface BackupFile {
  app: 'khodam-system';
  version: 1;
  exportedAt: string;
  collections: Record<string, { id: string; data: Record<string, unknown> }[]>;
}

export interface ExportProgress {
  name: string;
  label: string;
  count: number;
}

export async function exportBackup(
  onProgress?: (p: ExportProgress) => void,
): Promise<{ file: BackupFile; summary: ExportProgress[] }> {
  const collections: BackupFile['collections'] = {};
  const summary: ExportProgress[] = [];
  for (const c of BACKUP_COLLECTIONS) {
    const snap = await getDocs(collection(db, c.name));
    const rows = snap.docs.map((d) => ({ id: d.id, data: d.data() as Record<string, unknown> }));
    collections[c.name] = rows;
    const entry = { name: c.name, label: c.label, count: rows.length };
    summary.push(entry);
    onProgress?.(entry);
  }
  return {
    file: {
      app: 'khodam-system',
      version: 1,
      exportedAt: new Date().toISOString(),
      collections,
    },
    summary,
  };
}

export interface RestoreResult {
  name: string;
  label: string;
  written: number;
  error?: string;
}

export function parseBackup(text: string): BackupFile {
  const parsed = JSON.parse(text) as BackupFile;
  if (parsed?.app !== 'khodam-system' || !parsed.collections) {
    throw new Error('الملف ده مش ملف نسخة احتياطية للنظام.');
  }
  return parsed;
}

/** الاسترجاع بيكتب المستندات بمعرّفاتها؛ أي مجموعة فيها مشكلة بتترجع بخطأها لوحدها. */
export async function restoreBackup(
  file: BackupFile,
  onProgress?: (r: RestoreResult) => void,
): Promise<RestoreResult[]> {
  const results: RestoreResult[] = [];
  for (const c of BACKUP_COLLECTIONS) {
    const rows = file.collections[c.name] ?? [];
    let written = 0;
    let error: string | undefined;
    try {
      for (let i = 0; i < rows.length; i += 400) {
        const batch = writeBatch(db);
        for (const row of rows.slice(i, i + 400)) {
          batch.set(doc(db, c.name, row.id), row.data, { merge: false });
        }
        await batch.commit();
        written += Math.min(400, rows.length - i);
      }
    } catch (e) {
      error = (e as Error).message;
    }
    const res = { name: c.name, label: c.label, written, error };
    results.push(res);
    onProgress?.(res);
  }
  return results;
}

/** تنزيل الملف في المتصفح من غير أي سيرفر. */
export function downloadJson(file: BackupFile, filename: string) {
  const blob = new Blob([JSON.stringify(file, null, 2)], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}

export { setDoc };
