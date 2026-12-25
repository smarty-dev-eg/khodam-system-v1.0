import { doc, setDoc } from 'firebase/firestore';
import { useEffect, useState } from 'react';
import { db } from './firebase';
import { loadSettings, type ServiceInfo, type Settings } from './settings';

/**
 * بيانات الخدمة: الاسم واللوجو وسطر الأخبار.
 *
 * مفيش اسم كنيسة ولا لوجو ثابت في الكود: كلهم بيتقروا من settings/system
 * من قسم service، والأب الكاهن بيعدّلهم من شاشة الإعدادات من غير ما نعيد بناء.
 * لو القسم لسه ما اتظبطش، الشريط بيظهر باسم النظام بس.
 */

export const SERVICE_FALLBACK: ServiceInfo = {
  name: '',
  systemName: 'نظام إعداد خدام',
  news: '',
  logo: '',
};

export function serviceInfo(settings: Settings | null | undefined): ServiceInfo {
  const s = settings?.service;
  return {
    name: (s?.name ?? '').trim(),
    systemName: (s?.systemName ?? '').trim() || SERVICE_FALLBACK.systemName,
    news: (s?.news ?? '').trim(),
    logo: s?.logo ?? '',
  };
}

// نسخة واحدة في الذاكرة: الشريط والرئيسية والتقارير كلهم بيقروا منها
let cache: ServiceInfo | null = null;

export function primeServiceInfo(info: ServiceInfo) {
  cache = info;
}

export function useServiceInfo(): ServiceInfo {
  const [info, setInfo] = useState<ServiceInfo>(cache ?? SERVICE_FALLBACK);
  useEffect(() => {
    if (cache) return;
    let alive = true;
    loadSettings()
      .then((s) => {
        cache = serviceInfo(s);
        if (alive) setInfo(cache);
      })
      .catch(() => undefined);
    return () => {
      alive = false;
    };
  }, []);
  return info;
}

/** حفظ بيانات الخدمة — بيتكتب قسم service بس، ومش بيمسّ باقي الإعدادات. */
export async function saveServiceInfo(info: ServiceInfo): Promise<void> {
  await setDoc(doc(db, 'settings', 'system'), { service: info }, { merge: true });
  primeServiceInfo(info);
}
