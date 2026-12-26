import { dutyState, type Duty } from './duties';
import type { Student } from './types';

/**
 * أرقام لوحة المتابعة (§17.2 و§17.3).
 * المكان الوحيد اللي بيحسب الأرقام: الشاشة بتعرضها والتمرين بيختبرها.
 * الخادم بيشوف أرقامه هو بس، والقيادة بتشوف الكل.
 */

export interface DashboardInput {
  role: string;
  uid: string;
  students: Pick<Student, 'id'>[];
  atRisk: number;
  notes: { studentId?: string }[];
  corrections: { state?: string; assigneeUid?: string }[];
  resultDrafts: unknown[];
  duties: Duty[];
  servants: unknown[];
  applications?: { state?: string }[];
}

export interface DashboardNumbers {
  students: number;
  atRisk: number;
  notesToReview: number;
  openCorrections: number;
  pendingResults: number;
  myDuties: number;
  servants: number;
  newApplications: number;
}

export function dashboardNumbers(input: DashboardInput): DashboardNumbers {
  const isServant = input.role === 'servant';
  const mine = new Set(input.students.map((s) => s.id));
  return {
    students: input.students.length,
    atRisk: input.atRisk,
    notesToReview: input.notes.filter((n) => (isServant ? mine.has(String(n.studentId)) : true)).length,
    openCorrections: input.corrections.filter(
      (c) => c.state !== 'closed' && (isServant ? c.assigneeUid === input.uid : true),
    ).length,
    pendingResults: input.resultDrafts.length,
    myDuties: input.duties.filter((d) => d.personUid === input.uid && dutyState(d) === 'active').length,
    servants: input.servants.length,
    // طلبات الالتحاق الجديدة: الطاقم هو اللي عنده حساب، فالتنبيه بيوصله هنا (§16.3)
    newApplications: (input.applications ?? []).filter((a) => (a.state ?? 'new') === 'new').length,
  };
}
