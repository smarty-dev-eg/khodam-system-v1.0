import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { useSettings, timeToMinutes } from '../lib/settings';
import { ROLE_LABELS, type Term } from '../lib/types';
import CopticCross from '../components/CopticCross';
import PublicShell from '../components/PublicShell';
import { useServiceInfo } from '../lib/service';
import { listTerms } from '../lib/data';
import { listBooks } from '../lib/examSchedule';
import { BASE_SETTINGS } from '../lib/setupData';
import Icon from '../components/Icon';

/**
 * الصفحة التعريفية (§4.1).
 *
 * كل نص فيها بييجي من الإعدادات (`publicPage`) أو من بيانات الكتب والترمات
 * أو من إعدادات الحضور والنوتة. مفيش اسم كنيسة ولا موعد ولا إعلان مكتوب في
 * الكود، وأي حقل فاضي بيختفي بدل ما يظهر بحاجة مخترعة.
 */

const ROLE_HINTS: Record<string, string> = {
  student: 'ملفه الدراسي وحضوره ودرجاته ونوته الروحية',
  servant: 'حضور دفعته ودرجات أعمال السنة ومراجعة النوتة',
  amin: 'إدارة الدارسين والخدام والاعتماد المبدئي',
  assistant: 'متابعة الحضور والدرجات زي أمين الخدمة',
  priest: 'كل الصلاحيات والاعتماد النهائي والإعدادات',
};

const DAY_NAMES = ['الأحد', 'الاتنين', 'الثلاثاء', 'الأربعاء', 'الخميس', 'الجمعة', 'السبت'];

const MONTHS = ['يناير', 'فبراير', 'مارس', 'أبريل', 'مايو', 'يونيو', 'يوليو', 'أغسطس', 'سبتمبر', 'أكتوبر', 'نوفمبر', 'ديسمبر'];
const monthName = (m: number) => MONTHS[(m - 1 + 12) % 12];

const AR_DIGITS = ['٠', '١', '٢', '٣', '٤', '٥', '٦', '٧', '٨', '٩'];
const arabicDigits = (value: string) => value.replace(/\d/g, (d) => AR_DIGITS[Number(d)]);

const minutesLabel = (m: number) =>
  arabicDigits(
    m % 60 === 0 ? `${Math.floor(m / 60)}:00` : `${Math.floor(m / 60)}:${String(m % 60).padStart(2, '0')}`,
  );

/** عدّ بالعربي: ١ كتاب، ٢ كتابين، ٣ كتب — بدل «١ كتب». */
const countLabel = (n: number, one: string, two: string, many: string) =>
  n === 1 ? one : n === 2 ? two : `${arabicDigits(String(n))} ${many}`;

const dayName = (d?: number) => (typeof d === 'number' && DAY_NAMES[d] ? DAY_NAMES[d] : '');

export default function Landing() {
  const { settings } = useSettings();
  const service = useServiceInfo();
  // القيم المزروعة بتشتغل لحد ما الأب الكاهن يحفظ من شاشة الإعدادات،
  // فالصفحة ما بتفضاش لو مستند الإعدادات القديم لسه مفيهوش قسم publicPage.
  const page = settings?.publicPage ?? BASE_SETTINGS.publicPage;
  const [books, setBooks] = useState<{ id: string; title: string }[]>([]);
  const [terms, setTerms] = useState<Term[]>([]);

  useEffect(() => {
    listBooks().then((rows) => setBooks(rows.map((b) => ({ id: b.id, title: b.title })))).catch(() => undefined);
    listTerms().then(setTerms).catch(() => undefined);
  }, []);

  const start = settings?.sessionStartTime ?? '';
  const end = page?.studyEndTime ?? '';
  const day = dayName(settings?.studyDay);
  const studyTime =
    start && end
      ? `${day} من ${minutesLabel(timeToMinutes(start))} إلى ${minutesLabel(timeToMinutes(end))}`
      : start
        ? `${day} من ${minutesLabel(timeToMinutes(start))}`
        : '';
  const hasNews = Boolean(service.news) || Boolean(page?.announcements?.length);

  return (
    <PublicShell
      nav={
        <>
          <button onClick={() => document.getElementById('apply')?.scrollIntoView({ behavior: 'smooth' })}>
            التقديم
          </button>
          <Link className="btn btn-gold btn-sm" to="/login">
            تسجيل الدخول
          </Link>
        </>
      }
    >
      <section className="hero public-hero">
        <div className="public-cross" style={{ display: 'flex', justifyContent: 'center' }}>
          <CopticCross size={46} title="صليب قبطي" />
        </div>
        <h1>
          نظام <span>خدمة إعداد الخدام</span>
        </h1>
        {service.name && <h2>{service.name}</h2>}
        {page?.motto && <p className="public-motto">{page.motto}</p>}
        {page?.intro && <p>{page.intro}</p>}
        <div className="btn-row" style={{ justifyContent: 'center' }}>
          <Link className="btn btn-primary btn-lg" to="/login">
            تسجيل الدخول
          </Link>
          <Link className="btn btn-outline btn-lg" to="/apply">
            متابعة طلب الالتحاق
          </Link>
        </div>
      </section>

      {studyTime && (
        <div className="schedule-banner">
          <strong>{studyTime}</strong>
          {settings && settings.lecturesPerSession > 0 && (
            <span>{arabicDigits(String(settings.lecturesPerSession))} محاضرة وبرنامج كامل كل أسبوع</span>
          )}
        </div>
      )}

      {(page?.vision || page?.message || page?.goal) && (
        <section className="public-section">
          <h2 className="section-title">الرؤية والرسالة والهدف</h2>
          <div className="gold-line" style={{ margin: '10px auto 22px' }} />
          <div className="grid-3">
            {page?.vision && (
              <div className="vision-card">
                <span className="icon" aria-hidden="true" style={{ display: 'flex', justifyContent: 'center' }}><Icon name="cross" size={40} /></span>
                <h3>رؤية الاجتماع</h3>
                <p className="sub-note">{page.vision}</p>
              </div>
            )}
            {page?.message && (
              <div className="vision-card">
                <span className="icon" aria-hidden="true" style={{ display: 'flex', justifyContent: 'center' }}><Icon name="book" size={40} /></span>
                <h3>رسالة التأسيس</h3>
                <p className="sub-note">{page.message}</p>
              </div>
            )}
            {page?.goal && (
              <div className="vision-card">
                <span className="icon" aria-hidden="true" style={{ display: 'flex', justifyContent: 'center' }}><Icon name="target" size={40} /></span>
                <h3>رؤية الخادم الخريج</h3>
                <p className="sub-note">{page.goal}</p>
              </div>
            )}
          </div>
        </section>
      )}

      <section className="public-section">
        <h2 className="section-title">نظام الدراسة</h2>
        <div className="gold-line" style={{ margin: '10px auto 22px' }} />
        <div className="grid-2">
          <div className="public-card">
            <h2>
              {terms.length ? countLabel(terms.length, 'ترم واحد', 'ترمين', 'ترمات') : ''}
              {terms.length && books.length ? ' · ' : ''}
              {books.length ? countLabel(books.length, 'كتاب واحد', 'كتابين', 'كتب') : ''}
            </h2>
            {page?.studySummary && <p>{page.studySummary}</p>}
            {books.length > 0 && (
              <div className="study-books">
                {books.map((b) => (
                  <span key={b.id}>{b.title}</span>
                ))}
              </div>
            )}
          </div>
          <div className="public-card">
            <h2>مواعيد الترمات</h2>
            {settings ? (
              <p>
                الترم الأول من {monthName(settings.terms.firstTerm.fromMonth)} إلى{' '}
                {monthName(settings.terms.firstTerm.toMonth)}، والترم الثاني من{' '}
                {monthName(settings.terms.secondTerm.fromMonth)} إلى{' '}
                {monthName(settings.terms.secondTerm.toMonth)}.
              </p>
            ) : (
              <p>مواعيد الترمات بتتحدد في إعدادات النظام.</p>
            )}
            {studyTime && (
              <>
                <h2 style={{ marginTop: 18 }}>يوم {day}</h2>
                <p>{studyTime}</p>
              </>
            )}
          </div>
        </div>

        {Boolean(page?.schedule?.length) && (
          <div className="timeline-grid" style={{ marginTop: 18 }}>
            {page?.schedule.map((row, i) => (
              <div className="timeline-item" key={`${row.time}-${i}`}>
                <b>{row.time}</b>
                <h3>{row.title}</h3>
                <p>{row.note || '—'}</p>
              </div>
            ))}
          </div>
        )}
      </section>

      {settings && (
        <section className="public-section">
          <h2 className="section-title">الحضور والغياب</h2>
          <div className="gold-line" style={{ margin: '10px auto 22px' }} />
          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>وقت النزول</th>
                  <th>المحاضرة الأولى</th>
                  <th>المحاضرة التانية</th>
                </tr>
              </thead>
              <tbody>
                {settings.lateRules.map((r, i) => (
                  <tr key={r.fromMinutes}>
                    <td data-label="وقت النزول">
                      {i === 0 ? `قبل ${minutesLabel(r.fromMinutes + 30)}` : `من ${minutesLabel(r.fromMinutes)}`}
                    </td>
                    <td data-label="المحاضرة الأولى">
                      {r.firstLectureUnits === 0 ? 'حاضر' : `${r.firstLectureUnits} وحدة غياب`}
                    </td>
                    <td data-label="المحاضرة التانية">
                      {r.secondLectureUnits === 0 ? 'حاضر' : `${r.secondLectureUnits} وحدة غياب`}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <div className="grid-2" style={{ marginTop: 18 }}>
            <div className="public-card">
              <h2>نسبة الحضور</h2>
              <p>
                {settings.attendanceWeights.attendancePercent}% حضور +{' '}
                {settings.attendanceWeights.questionsPercent}% درجة الأسئلة.
              </p>
            </div>
            <div className="public-card">
              <h2>حدود الغياب</h2>
              <p>
                {settings.absenceLimits.scattered} غياب متقطع أو {settings.absenceLimits.consecutive}{' '}
                متواصل ← خروج من الترم لمجموعة المستمعين. ودخول الامتحان محتاج حضور أكبر من{' '}
                {settings.thresholds.attendancePercent}%.
              </p>
            </div>
          </div>
        </section>
      )}

      {settings && (
        <section className="public-section">
          <h2 className="section-title">النوتة وأعمال السنة</h2>
          <div className="gold-line" style={{ margin: '10px auto 22px' }} />
          <div className="grid-2">
            <div className="public-card">
              <h2>النوتة الروحية</h2>
              <div className="study-books">
                <span>الإنجيل والصلاة {settings.notes.minBiblePrayerPercent}% على الأقل، وبحد أدنى{' '}
                  {settings.notes.minBiblePrayerDays} يوم في الشهر.
                </span>
                <span>الاعتراف {settings.notes.minConfessionPerTerm} مرات في الترم.</span>
                <span>التناول {settings.notes.minCommunionPerMonth} مرات على الأقل كل شهر.</span>
                <span>{settings.notes.maxMissingNoteMonths} شهور من غير نوتة ← حرمان من امتحان الترم.</span>
              </div>
            </div>
            <div className="public-card">
              <h2>أعمال السنة</h2>
              <div className="study-books">
                {settings.work.components.map((c) => (
                  <span key={c.key}>
                    {c.label} — {c.weightPercent}%
                  </span>
                ))}
                <span>{settings.work.adjustment?.label ?? 'البونص / خصم أعمال السنة'} — سطر منفصل، بيتضاف
                  أو بيتخصم بعد مجموع المكوّنات.
                </span>
                <span>دخول الامتحان محتاج إجمالي أكبر من {settings.thresholds.workPercent}%.</span>
              </div>
            </div>
          </div>
        </section>
      )}

      <section className="public-section" id="apply">
        <h2 className="section-title">القبول والتقديم</h2>
        <div className="gold-line" style={{ margin: '10px auto 22px' }} />
        {(page?.admissionTarget || page?.admissionNote) && (
          <div className="public-info-grid grid-2">
            {page?.admissionTarget && (
              <div className="public-card">
                <h2>الفئة المستهدفة</h2>
                <p>{page.admissionTarget}</p>
              </div>
            )}
            {page?.admissionNote && (
              <div className="public-card">
                <h2>استقبال الدفعات الجديدة</h2>
                <p>{page.admissionNote}</p>
              </div>
            )}
          </div>
        )}
        <div className="public-card" style={{ marginTop: 18 }}>
          <h2>التقديم ومتابعة الطلب</h2>
          <p>
            التقديم أونلاين من صفحة التقديم، وبعد الإرسال بيطلع لك رمز متابعة تتابع بيه حالة طلبك من
            غير حساب.
          </p>
          <div className="btn-row">
            <Link className="btn btn-primary btn-sm" to="/apply">
              قدّم طلب التحاق
            </Link>
            <Link className="btn btn-outline btn-sm" to="/apply">
              متابعة طلب سابق
            </Link>
          </div>
        </div>
      </section>

      {hasNews && (
        <section className="public-section">
          <h2 className="section-title">أخبارنا</h2>
          <div className="gold-line" style={{ margin: '10px auto 22px' }} />
          {service.news && (
            <p className="news-line">
              <Icon name="megaphone" size={18} /> {service.news}
            </p>
          )}
          {Boolean(page?.announcements?.length) && (
            <div className="public-news">
              <div className="grid-3">
                {page?.announcements.map((n, i) => (
                  <div className="news-card" key={`${n.title}-${i}`}>
                    <span aria-hidden="true" style={{ color: 'var(--gold)', display: 'inline-block' }}>
                      <Icon name="megaphone" size={26} />
                    </span>
                    <h3>{n.title}</h3>
                    <p>{n.body}</p>
                  </div>
                ))}
              </div>
            </div>
          )}
        </section>
      )}

      <section className="public-section">
        <h2 className="section-title">مين بيدخل النظام</h2>
        <div className="gold-line" style={{ margin: '10px auto 22px' }} />
        <div className="grid-3">
          {Object.entries(ROLE_LABELS).filter(([role]) => role !== 'developer').map(([role, label]) => (
            <div className="public-card" key={role}>
              <h2>{label}</h2>
              <p>{ROLE_HINTS[role]}</p>
            </div>
          ))}
        </div>
        <div className="btn-row" style={{ marginTop: 20 }}>
          <Link className="btn btn-primary" to="/login">
            دخول بحسابك
          </Link>
        </div>
      </section>

      <footer className="public-section" style={{ textAlign: 'center' }}>
        <div className="gold-line" style={{ margin: '0 auto 16px' }} />
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 8 }}>
          <CopticCross size={22} />
          <span className="sub-note">{service.name || service.systemName}</span>
        </div>
        <p className="footnote">
          نظام خدمة إعداد الخدام — البيانات الدراسية محفوظة في Firebase، والصلاحيات بتتفحص على
          السيرفر.
        </p>
      </footer>
    </PublicShell>
  );
}
