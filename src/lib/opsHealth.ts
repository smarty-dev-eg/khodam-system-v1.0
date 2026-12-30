import { addDoc, collection, doc, getDoc, getDocs, limit, orderBy, query, serverTimestamp } from 'firebase/firestore';
import { db } from './firebase';

/**
 * التحقق من أرقام التصدير وتسجيله (RF-OPS-01 / RF-OPS-02).
 *
 * النسخة مش نسخة إلا لو أرقامها مطابقة: عدد الدارسين، عدد التسجيلات، ومجموع
 * درجات كل مادة. بنقارن أرقام النسخة الجديدة بآخر نسخة مسجّلة، والفرق بيظهر
 * قبل ما المستخدم يقول إنه خد نسخة.
 *
 * وكل تصدير بيتسجل: مين أخده، وامتى، وفين اتحفظ، ونتيجة التحقق.
 */

export interface ExportChecks {
  students: number;
  enrollments: number;
  attendance: number;
  notes: number;
  termResults: number;
  /** مجموع درجة كل مادة على حدة */
  subjectSums: Record<string, number>;
  /** مجموع درجات الامتحان الكلي — رقم واحد سريع للمقارنة */
  examTotal: number;
}

export interface ExportLogEntry {
  id?: string;
  exportedAt: string;
  by: string;
  byName?: string;
  /** فين اتحفظت النسخة بره النظام (المطلوب في الخطوة التالتة) */
  savedTo: string;
  documentCount: number;
  checks: ExportChecks;
  /** نتيجة المقارنة بآخر نسخة */
  verdict: 'ok' | 'changed' | 'first';
  differences: string[];
}

const num = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) ? v : 0);

/** حساب الأرقام من ملف النسخة نفسه — مش من قراءة تانية للنظام. */
export function computeChecks(file: {
  collections: Record<string, { id: string; data: Record<string, unknown> }[]>;
}): ExportChecks {
  const rows = (name: string) => file.collections[name] ?? [];
  const subjectSums: Record<string, number> = {};
  let examTotal = 0;
  for (const r of rows('examResults')) {
    const d = r.data as Record<string, unknown>;
    const subject = String(d.subjectKey ?? d.subject ?? d.bookId ?? 'غير محدد');
    const score = num(d.score ?? d.mark ?? d.value);
    subjectSums[subject] = Math.round(((subjectSums[subject] ?? 0) + score) * 100) / 100;
    examTotal = Math.round((examTotal + score) * 100) / 100;
  }
  return {
    students: rows('students').length,
    enrollments: rows('enrollments').length,
    attendance: rows('attendance').length,
    notes: rows('spiritualNotes').length,
    termResults: rows('termResults').length,
    subjectSums,
    examTotal,
  };
}

export function compareChecks(previous: ExportChecks | null, next: ExportChecks): { verdict: ExportLogEntry['verdict']; differences: string[] } {
  if (!previous) return { verdict: 'first', differences: [] };
  const differences: string[] = [];
  const label: Record<keyof Omit<ExportChecks, 'subjectSums'>, string> = {
    students: 'عدد الدارسين',
    enrollments: 'عدد التسجيلات',
    attendance: 'سجلات الحضور',
    notes: 'النوتة',
    termResults: 'نسخ النتائج',
    examTotal: 'مجموع درجات الامتحان',
  };
  for (const key of Object.keys(label) as (keyof typeof label)[]) {
    if (previous[key] !== next[key]) {
      differences.push(`${label[key]}: كانت ${previous[key]} وبقت ${next[key]}`);
    }
  }
  const subjects = new Set([...Object.keys(previous.subjectSums), ...Object.keys(next.subjectSums)]);
  for (const s of subjects) {
    const a = previous.subjectSums[s] ?? 0;
    const b = next.subjectSums[s] ?? 0;
    if (a !== b) differences.push(`مجموع مادة ${s}: كان ${a} وبقى ${b}`);
  }
  return { verdict: differences.length ? 'changed' : 'ok', differences };
}

export async function lastExportLog(): Promise<ExportLogEntry | null> {
  const snap = await getDocs(query(collection(db, 'exportLog'), orderBy('exportedAt', 'desc'), limit(1)));
  if (snap.empty) return null;
  const d = snap.docs[0];
  return { id: d.id, ...(d.data() as Omit<ExportLogEntry, 'id'>) };
}

/** تسجيل التصدير بعد ما المستخدم يقول فين حفظه — الخطوة الرابعة في §10.3. */
export async function logExport(input: {
  entry: Omit<ExportLogEntry, 'id' | 'exportedAt'>;
}): Promise<string> {
  const ref = await addDoc(collection(db, 'exportLog'), {
    ...input.entry,
    exportedAt: new Date().toISOString(),
    createdAt: serverTimestamp(),
  });
  return ref.id;
}

export async function listExportLog(limitCount = 20): Promise<ExportLogEntry[]> {
  const snap = await getDocs(query(collection(db, 'exportLog'), orderBy('exportedAt', 'desc'), limit(limitCount)));
  return snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<ExportLogEntry, 'id'>) }));
}

/**
 * لوحة الحالة (RF-OPS-04): النظام يعمل / يعمل جزئيًا / لا يعمل — برسالة مفهومة
 * لغير التقني، مبنيّة على قراءات حقيقية مش على نص ثابت.
 */
export interface HealthCheck {
  key: string;
  label: string;
  ok: boolean;
  detail: string;
}

export interface HealthReport {
  state: 'ok' | 'partial' | 'down';
  message: string;
  checks: HealthCheck[];
}

export async function healthReport(): Promise<HealthReport> {
  const checks: HealthCheck[] = [];

  try {
    const s = await getDoc(doc(db, 'settings', 'system'));
    checks.push({
      key: 'settings',
      label: 'إعدادات الخدمة',
      ok: s.exists(),
      detail: s.exists() ? 'الإعدادات موجودة ومقروءة.' : 'الإعدادات مش موجودة — لازم الأب الكاهن يظبطها من شاشة الإعدادات.',
    });
  } catch (e) {
    checks.push({ key: 'settings', label: 'إعدادات الخدمة', ok: false, detail: `مش قادر أقرا الإعدادات: ${(e as Error).message}` });
  }

  for (const [name, label] of [
    ['students', 'ملفات الدارسين'],
    ['enrollments', 'تسجيلات الترم'],
    ['spiritualNotes', 'النوتة الروحية'],
  ] as const) {
    try {
      const snap = await getDocs(query(collection(db, name), limit(1)));
      checks.push({ key: name, label, ok: true, detail: snap.size >= 0 ? 'مقروءة.' : 'فاضية.' });
    } catch (e) {
      checks.push({ key: name, label, ok: false, detail: `مش قادر أقرا ${label}: ${(e as Error).message}` });
    }
  }

  try {
    const last = await lastExportLog();
    const days = last ? Math.floor((Date.now() - new Date(last.exportedAt).getTime()) / 86400000) : null;
    checks.push({
      key: 'backup',
      label: 'آخر نسخة احتياطية',
      ok: days !== null && days <= 7,
      detail:
        last === null
          ? 'مفيش نسخة مسجّلة لحد دلوقتي. النسخة المطلوبة كل سبت بعد المحاضرات.'
          : days === null
            ? 'في نسخة مسجّلة بس تاريخها مش مقروء.'
            : days <= 7
              ? `آخر نسخة من ${days} يوم، والتحقق كان: ${last.verdict === 'ok' ? 'الأرقام مطابقة' : last.verdict === 'first' ? 'أول نسخة' : 'الأرقام اتغيرت'}`
              : `آخر نسخة من ${days} يوم — أقدم من أسبوع، وده أقصى فقد مسموح.`,
    });
  } catch {
    checks.push({ key: 'backup', label: 'آخر نسخة احتياطية', ok: false, detail: 'سجل النسخ مش مقروء.' });
  }

  const failed = checks.filter((c) => !c.ok);
  const state: HealthReport['state'] = failed.length === 0 ? 'ok' : failed.length === checks.length ? 'down' : 'partial';
  const message =
    state === 'ok'
      ? 'النظام شغال: البيانات بتتقرا، والإعدادات موجودة، وآخر نسخة احتياطية في وقتها.'
      : state === 'down'
        ? 'النظام مش شغال: ولا حاجة بتتقرا. بلّغ مسؤول النظام قبل يوم المحاضرة.'
        : `النظام شغال جزئيًا: ${failed.map((f) => f.label).join(' · ')} محتاجة انتباه.`;
  return { state, message, checks };
}
