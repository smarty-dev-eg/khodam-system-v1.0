import { addDoc, collection, getDocs, serverTimestamp } from 'firebase/firestore';
import { db } from './firebase';
import type { Settings } from './settings';

/**
 * سريان السياسات ونسخها (§14.9).
 *
 * كل سياسة ليها اسم واضح وقيمة معتمدة وتاريخ سريان وصاحب قرار وسبب تغيير
 * والقيمة القديمة والجديدة. التغيير بيتسجل لحظة الحفظ في سجل مستقل،
 * ونتائج الترمات المعتمدة قبل كده ما بتتغيرش لأنه محفوظة كنسخة وقت الاعتماد.
 */

export type PolicyKey =
  | 'attendanceWeights'
  | 'lectureWeights'
  | 'thresholds'
  | 'absenceLimits'
  | 'notes'
  | 'work'
  | 'exams'
  | 'studentCode'
  | 'terms';

export const POLICY_LABEL: Record<PolicyKey, string> = {
  attendanceWeights: 'أوزان الحضور والأسئلة',
  lectureWeights: 'توزيع وزن المحاضرة',
  thresholds: 'حدود الأهلية',
  absenceLimits: 'حدود الغياب',
  notes: 'قواعد النوتة الروحية',
  work: 'أعمال السنة',
  exams: 'الامتحانات والنجاح',
  studentCode: 'صيغة الكود الشخصي',
  terms: 'مواعيد الترمات',
};

export const POLICY_KEYS: PolicyKey[] = [
  'attendanceWeights',
  'lectureWeights',
  'thresholds',
  'absenceLimits',
  'notes',
  'work',
  'exams',
  'studentCode',
  'terms',
];

export interface PolicyVersion {
  id: string;
  key: PolicyKey;
  label: string;
  previousValue: string;
  newValue: string;
  effectiveFrom: string;
  reason: string;
  approvedBy: string;
  approvedByName: string;
  approvedAt?: unknown;
}

const pct = (n: unknown) => `${Number(n ?? 0)}٪`;

/** صياغة مقروءة لكل سياسة — عشان السجل يتقرا بالعربي مش JSON. */
export function describePolicy(key: PolicyKey, value: unknown): string {
  const v = (value ?? {}) as Record<string, unknown>;
  switch (key) {
    case 'attendanceWeights':
      return `حضور ${pct(v.attendancePercent)} + أسئلة ${pct(v.questionsPercent)}`;
    case 'lectureWeights':
      return `المحاضرة: حضور ${pct(v.attendancePercent)} + أسئلة ${pct(v.questionsPercent)}`;
    case 'thresholds':
      return `أهلية الحضور أكبر من ${pct(v.attendancePercent)} · أعمال السنة أكبر من ${pct(v.workPercent)}`;
    case 'absenceLimits':
      return `متقطع ${v.scattered ?? 0} · متواصل ${v.consecutive ?? 0}`;
    case 'notes': {
      const n = v as Record<string, unknown>;
      return `إنجيل وصلاة ${pct(n.minBiblePrayerPercent)} · اعتراف ${n.minConfessionPerTerm ?? 0} · تناول ${n.minCommunionPerMonth ?? 0} · حرمان بعد ${n.maxMissingNoteMonths ?? 0} شهور`;
    }
    case 'work': {
      const components = (v.components ?? []) as { label?: string; weightPercent?: number }[];
      return components.map((c) => `${c.label ?? ''} ${pct(c.weightPercent)}`).join(' · ') || '—';
    }
    case 'exams': {
      const e = v as { subjects?: unknown[]; passPercent?: number };
      return `${e.subjects?.length ?? 0} مادة · النجاح ${pct(e.passPercent)}`;
    }
    case 'studentCode':
      return `${v.prefix ?? ''} · ${v.sequenceDigits ?? 0} رقم · ${v.randomLength ?? 0} حرف`;
    case 'terms': {
      const t = v as { firstTerm?: { fromMonth?: number; toMonth?: number }; secondTerm?: { fromMonth?: number; toMonth?: number } };
      return `الأول ${t.firstTerm?.fromMonth ?? '—'}→${t.firstTerm?.toMonth ?? '—'} · الثاني ${t.secondTerm?.fromMonth ?? '—'}→${t.secondTerm?.toMonth ?? '—'}`;
    }
    default:
      return JSON.stringify(value ?? null);
  }
}

export interface PolicyChange {
  key: PolicyKey;
  label: string;
  previousValue: string;
  newValue: string;
}

/** بيقارن الإعدادات قبل وبعد ويرجّع السياسات اللي اتغيرت بصياغة مقروءة. */
export function diffPolicies(before: Settings, after: Settings): PolicyChange[] {
  const out: PolicyChange[] = [];
  for (const key of POLICY_KEYS) {
    const a = JSON.stringify(before[key] ?? null);
    const b = JSON.stringify(after[key] ?? null);
    if (a === b) continue;
    out.push({
      key,
      label: POLICY_LABEL[key],
      previousValue: describePolicy(key, before[key]),
      newValue: describePolicy(key, after[key]),
    });
  }
  return out;
}

export async function recordPolicyChanges(
  changes: PolicyChange[],
  meta: { effectiveFrom: string; reason: string },
  actor: { uid: string; name: string },
): Promise<void> {
  for (const change of changes) {
    await addDoc(collection(db, 'policyVersions'), {
      key: change.key,
      label: change.label,
      previousValue: change.previousValue,
      newValue: change.newValue,
      effectiveFrom: meta.effectiveFrom,
      reason: meta.reason.trim(),
      approvedBy: actor.uid,
      approvedByName: actor.name,
      approvedAt: serverTimestamp(),
    });
  }
}

export async function listPolicyVersions(): Promise<PolicyVersion[]> {
  const snap = await getDocs(collection(db, 'policyVersions'));
  return snap.docs
    .map((d) => ({ id: d.id, ...(d.data() as Omit<PolicyVersion, 'id'>) }))
    .sort((a, b) => String(b.effectiveFrom ?? '').localeCompare(String(a.effectiveFrom ?? '')));
}
