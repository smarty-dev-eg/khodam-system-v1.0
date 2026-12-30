import { doc, getDoc } from 'firebase/firestore';
import { useEffect, useState } from 'react';
import { db } from './firebase';
import type { GradeSettings } from './grades';

/**
 * كل وزن وحد ونسبة في النظام بتتقرأ من الإعدادات في Firestore.
 * مفيش رقم ثابت في الكود: القيم الافتراضية بتتزرع بسكربت seed،
 * والإعدادات ممكن تختلف لكل ترم لوحده (settings/term_<termId>).
 */

export interface LateRule {
  /** من كام دقيقة بعد بداية اليوم الدراسي */
  fromMinutes: number;
  /** وحدات غياب المحاضرة الأولى (٠ = حاضر، ٠٫٢٥ = ربع، ١ = غياب كامل) */
  firstLectureUnits: number;
  secondLectureUnits: number;
  label?: string;
}

/**
 * فترة في يوم المحاضرة (RF-ATT-02): اسم ووقت وأثر.
 * الأوقات والأسماء كلها من إعدادات الأب الكاهن — مفيش وقت ثابت في الكود.
 */
export interface SessionPeriod {
  key: string;
  label: string;
  /** "HH:mm" — فاضي يعني الأب لسه ما ظبطش الفترة */
  from: string;
  to: string;
  /** أثر الوصول في الفترة دي على الحضور */
  effect: 'none' | 'quarter' | 'partial' | 'absent';
}

export interface WorkComponent {
  key: string;
  label: string;
  /** الوزن بالنسبة المئوية من إجمالي أعمال السنة */
  weightPercent: number;
  /** الدرجة العظمى للمكوّن */
  maxScore: number;
}

export interface NoteItem {
  key: string;
  label: string;
}

/** بيانات الخدمة اللي بتظهر للناس: الاسم واللوجو وسطر الأخبار. */
export interface ServiceInfo {
  /** اسم الخدمة زي ما يظهر في الشريط وفي رأس التقارير */
  name: string;
  /** اسم النظام نفسه (افتراضي «نظام إعداد خدام») */
  systemName: string;
  /** سطر الأخبار اللي الأب الكاهن بيعدّله — بيظهر في الصفحة التعريفية والرئيسية */
  news: string;
  /** لوجو الخدمة كـdata URL (اختياري — بديل الصليب في الشريط) */
  logo: string;
}

/**
 * محتوى الصفحة التعريفية (§4.1). كل نص هنا بيتكتب من شاشة الإعدادات
 * بواسطة الأب الكاهن، ومفيش نص كنسي ثابت في الكود.
 * أي حقل فاضي بيختفي من الصفحة بدل ما يظهر بحاجة مخترعة.
 */
export interface PublicPage {
  motto: string;
  intro: string;
  vision: string;
  message: string;
  goal: string;
  studySummary: string;
  /** وقت نهاية اليوم الدراسي "21:00" — البداية من sessionStartTime */
  studyEndTime: string;
  schedule: { time: string; title: string; note: string }[];
  admissionTarget: string;
  admissionNote: string;
  announcements: { title: string; body: string }[];
}

export interface Settings {
  version: number;
  studyDay: number; // ٦ = السبت
  sessionStartTime: string; // "18:00"
  lecturesPerSession: number;
  lateRules: LateRule[];
  /** فترات يوم المحاضرة وأثر كل فترة (RF-ATT-02) — بتتعدل من الإعدادات */
  sessionPeriods?: SessionPeriod[];
  attendanceWeights: { attendancePercent: number; questionsPercent: number };
  /** نصيب المحاضرة الواحدة: ٢٥ حضور + ٢٥ أسئلة، فالمحاضرة الأولى ٥٠٪ والتانية ٥٠٪ */
  lectureWeights: { attendancePercent: number; questionsPercent: number };
  questionsMaxScore: number;
  thresholds: { attendancePercent: number; workPercent: number };
  absenceLimits: { scattered: number; consecutive: number };
  notes: {
    minBiblePrayerPercent: number;
    minBiblePrayerDays: number;
    minConfessionPerTerm: number;
    minCommunionPerMonth: number;
    /** عدد الشهور اللي من غير نوتة قبل الحرمان */
    maxMissingNoteMonths: number;
    entryDaysBack: number;
    items: NoteItem[];
  };
  /** درجات الامتحانات: مواد المادة الواحدة ودرجاتها العظمى ونسبة النجاح. */
  exams?: {
    subjects: { key: string; label: string; maxScore: number; countInTotal: boolean }[];
    passPercent: number;
  };
  work: {
    components: WorkComponent[];
    /** سطر منفصل (مش مكوّن): بيتضاف أو بيتخصم بعد مجموع المكوّنات */
    adjustment: { label: string; defaultBonusPercent: number; defaultDeductionPercent: number };
  };
  /** الاسم واللوجو وسطر الأخبار — بتتعدل من الإعدادات ومش ثابتة في الكود */
  service?: ServiceInfo;
  publicPage?: PublicPage;
  /** التقديرات والترتيب (§11.5) — شرائح مبدئية لحد اعتماد اللائحة */
  grades?: GradeSettings;
  studentCode: { prefix: string; sequenceDigits: number; randomLength: number };
  terms: {
    firstTerm: { fromMonth: number; toMonth: number };
    secondTerm: { fromMonth: number; toMonth: number };
  };
}

const SYSTEM_PATH = 'settings/system';

/** مستند إعدادات الترم لو موجود بيغطي قيم النظام (merge سطحي). */
export async function loadSettings(termId?: string): Promise<Settings> {
  const sys = await getDoc(doc(db, SYSTEM_PATH));
  if (!sys.exists()) {
    throw new Error('الإعدادات مش موجودة. شغّل سكربت seed الأول (npm run seed).');
  }
  let merged = sys.data() as Settings;
  if (termId) {
    const termDoc = await getDoc(doc(db, `settings/term_${termId}`));
    if (termDoc.exists()) {
      merged = { ...merged, ...(termDoc.data() as Partial<Settings>) };
    }
  }
  return merged;
}

export function useSettings(termId?: string) {
  const [settings, setSettings] = useState<Settings | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let alive = true;
    setLoading(true);
    loadSettings(termId)
      .then((s) => {
        if (!alive) return;
        setSettings(s);
        setError(null);
      })
      .catch((e: Error) => alive && setError(e.message))
      .finally(() => alive && setLoading(false));
    return () => {
      alive = false;
    };
  }, [termId]);

  return { settings, error, loading };
}

/** "18:00" -> 1080 */
export function timeToMinutes(time: string): number {
  const [h, m] = time.split(':').map(Number);
  return h * 60 + (m || 0);
}
