import type { Role } from './types';

/**
 * تصنيف أدوار الخدمة (من نظام صاحب الخدمة الحالي).
 *
 * القاعدة: الدور **تكليف** مش فئة ثابتة — أي خادم ممكن يتكلف أي دور، والدور
 * بيوصف شغله في الخدمة. الصلاحية الفعلية في النظام لسه بتتحدد من الدور الأساسي
 * (`baseRole`) ومصفوفة الصلاحيات على سجل الخادم.
 *
 * `control` و`observer` اللي في وثيقة v2 بيتقابلوا هنا: «مسؤول الكنترول والامتحانات»
 * و«مراقب».
 */

export type ServiceRoleKey =
  | 'priestCare'
  | 'serviceHead'
  | 'serviceHeadAssistant'
  | 'serviceOfficer'
  | 'familyLead'
  | 'attendanceLead'
  | 'noteLead'
  | 'curriculumLead'
  | 'controlLead'
  | 'subjectLead'
  | 'accountantControl'
  | 'observer';

export interface ServiceRoleDef {
  key: ServiceRoleKey;
  label: string;
  /** الدور الأساسي في النظام اللي بيدي الصلاحيات الفعلية */
  baseRole: Role;
  /** سطر واحد يقول شغل الدور */
  about: string;
}

export interface ServiceRoleGroup {
  title: string;
  roles: ServiceRoleDef[];
}

export const SERVICE_ROLE_GROUPS: ServiceRoleGroup[] = [
  {
    title: 'الأدوار القيادية',
    roles: [
      {
        key: 'priestCare',
        label: 'رعاية الأب الكاهن',
        baseRole: 'priest',
        about: 'الاعتماد النهائي للنتائج والقرارات، واعتماد السياسات.',
      },
      {
        key: 'serviceHead',
        label: 'أمين خدمة إعداد خدام',
        baseRole: 'amin',
        about: 'إدارة الخدمة اليومية: الدارسين والدفعات والحسابات.',
      },
      {
        key: 'serviceHeadAssistant',
        label: 'أمين مساعد خدمة إعداد خدام',
        baseRole: 'assistant',
        about: 'مساندة أمين الخدمة بنطاق محدود.',
      },
      {
        key: 'serviceOfficer',
        label: 'مسؤول خدمة',
        baseRole: 'amin',
        about: 'مسؤولية تشغيلية كاملة على الخدمة.',
      },
    ],
  },
  {
    title: 'المسؤوليات التشغيلية',
    roles: [
      {
        key: 'familyLead',
        label: 'مسؤول أسرة/دفعة',
        baseRole: 'servant',
        about: 'متابعة أسرة أو فئة من الدارسين.',
      },
      {
        key: 'attendanceLead',
        label: 'مسؤول الحضور والانصراف',
        baseRole: 'servant',
        about: 'تسجيل الحضور ومتابعة الغياب والانضباط.',
      },
      {
        key: 'noteLead',
        label: 'مسؤول النوتة الروحية',
        baseRole: 'servant',
        about: 'مراجعة النوتة ومتابعة الشهور الناقصة.',
      },
      {
        key: 'curriculumLead',
        label: 'مسؤول المناهج والتصحيح',
        baseRole: 'servant',
        about: 'المسابقات والمنهج والتكليفات.',
      },
      {
        key: 'controlLead',
        label: 'مسؤول الكنترول والامتحانات',
        baseRole: 'assistant',
        about: 'مراجعة الدرجات والجداول قبل الاعتماد (دور الكنترول في v2).',
      },
    ],
  },
  {
    title: 'أدوار مساعدة',
    roles: [
      {
        key: 'subjectLead',
        label: 'مسؤول مادة',
        baseRole: 'servant',
        about: 'مادة واحدة: رصد درجاتها ومتابعة منهجها.',
      },
      {
        key: 'accountantControl',
        label: 'حاسب إداري/كنترول',
        baseRole: 'assistant',
        about: 'أعمال إدارية ومراجعة أرقام.',
      },
    ],
  },
  {
    title: 'مراقب',
    roles: [
      {
        key: 'observer',
        label: 'مراقب',
        baseRole: 'servant',
        about: 'قراءة فقط من غير أي كتابة (دور المراقب في v2).',
      },
    ],
  },
];

export const ALL_SERVICE_ROLES: ServiceRoleDef[] = SERVICE_ROLE_GROUPS.flatMap((g) => g.roles);

export const SERVICE_ROLE_BY_KEY: Record<string, ServiceRoleDef> = Object.fromEntries(
  ALL_SERVICE_ROLES.map((r) => [r.key, r]),
);

export function serviceRoleLabel(key?: string): string {
  if (!key) return '—';
  return SERVICE_ROLE_BY_KEY[key]?.label ?? key;
}

/** الدور الأساسي المقترح لما حد يختار دور خدمة — الواجهة بتستخدمه كاقتراح بس. */
export function baseRoleFor(key: ServiceRoleKey): Role {
  return SERVICE_ROLE_BY_KEY[key]?.baseRole ?? 'servant';
}
