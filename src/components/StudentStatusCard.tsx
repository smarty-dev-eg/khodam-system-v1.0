import { useEffect, useState } from 'react';
import Icon from './Icon';
import { listAttemptsForStudent, type Attempt, type AttemptStatus } from '../lib/attempts';
import { ROLE_LABELS } from '../lib/types';
import type { Student } from '../lib/types';

/**
 * الحالة الإدارية وحالة المحاولة الأكاديمية — منفصلين زي ما المستند الوظيفي
 * §4.4 بيطلب. الدارس ممكن يبقى «حالي» إداريًا وعنده محاولة «إعادة» في كتاب
 * معيّن، فالحقلين بيتعرضوا جنب بعض ومش بيتدمجوا في كلمة واحدة.
 */

const ATTEMPT_STATUS_LABEL: Record<AttemptStatus, string> = {
  active: 'جارٍ',
  repeating: 'إعادة',
  completed: 'خلصت',
  withdrawn: 'منسحب',
};

const ATTEMPT_STATUS_CLASS: Record<AttemptStatus, string> = {
  active: 'badge-success',
  repeating: 'badge-warning',
  completed: 'badge-info',
  withdrawn: 'badge-danger',
};

const ADMIN_STATUS_LABEL: Record<Student['status'], string> = {
  active: 'نشط',
  listener: 'مستمع',
  postponed: 'مؤجل',
  interrupted: 'منقطع',
  withdrawn: 'منسحب',
  graduated: 'خريج',
};

export default function StudentStatusCard({ student }: { student: Student }) {
  const [attempts, setAttempts] = useState<Attempt[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let alive = true;
    listAttemptsForStudent(student.id)
      .then((rows) => alive && setAttempts(rows))
      .catch(() => undefined)
      .finally(() => alive && setLoading(false));
    return () => {
      alive = false;
    };
  }, [student.id]);

  const current = attempts.length ? attempts[attempts.length - 1] : null;

  return (
    <div className="card">
      <div className="card-title"><Icon name="layers" size={18} /> الحالة الإدارية وحالة المحاولة</div>
      <div className="gold-line" />
      <div className="form-grid">
        <div>
          <div className="footnote">الحالة الإدارية</div>
          <div style={{ fontWeight: 800, color: 'var(--navy)' }}>
            {student.studentState || ADMIN_STATUS_LABEL[student.status]}
          </div>
          <div className="footnote">
            {ADMIN_STATUS_LABEL[student.status]} · {ROLE_LABELS.student}
          </div>
        </div>
        <div>
          <div className="footnote">حالة المحاولة الأكاديمية</div>
          {loading ? (
            <div className="footnote">جاري التحميل…</div>
          ) : current ? (
            <>
              <div style={{ fontWeight: 800, color: 'var(--navy)' }}>
                <span className={`badge ${ATTEMPT_STATUS_CLASS[current.status]}`}>
                  {ATTEMPT_STATUS_LABEL[current.status]}
                </span>{' '}
                {current.bookTitle || current.bookId}
              </div>
              <div className="footnote">
                محاولة رقم {current.sequence} · {current.termId}
                {attempts.length > 1 ? ` · ${attempts.length} محاولات محفوظة` : ''}
              </div>
            </>
          ) : (
            <div className="footnote">مفيش محاولة مفتوحة — المحاولة بتتفتح من شاشة المحاولات.</div>
          )}
        </div>
      </div>
      <p className="footnote" style={{ marginTop: 10 }}>
        الحالتين منفصلين: الإدارية بتتحكم في ظهور الدارس في الشاشات، والمحاولة بتتحكم في الكتاب والترم
        اللي درجاته بتتحسب عليه.
      </p>
    </div>
  );
}
