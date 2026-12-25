import { Link } from 'react-router-dom';
import { useSettings } from '../lib/settings';
import { ROLE_LABELS } from '../lib/types';
import CopticCross from '../components/CopticCross';
import PublicShell from '../components/PublicShell';
import { useServiceInfo } from '../lib/service';
import Icon, { type IconName } from '../components/Icon';

const ROLE_HINTS: Record<string, string> = {
  student: 'ملفه الدراسي وحضوره ودرجاته ونوته الروحية',
  servant: 'حضور دفعته ودرجات أعمال السنة ومراجعة النوتة',
  amin: 'إدارة الدارسين والخدام والاعتماد المبدئي',
  assistant: 'متابعة الحضور والدرجات زي أمين الخدمة',
  priest: 'كل الصلاحيات والاعتماد النهائي والإعدادات',
};

const SATURDAY = [
  ['٦:٠٠ – ٦:٣٠', 'رفع بخور عشية', 'لا يُحسب غياب'],
  ['٦:٣٠ – ٧:٠٠', 'فقرة افتتاحية وفقرات تعليمية', 'ترانيم وإبصالية، آية وحكاية، سؤال دفاعي، تسميع مزامير'],
  ['٧:٠٠ – ٧:٤٥', 'المحاضرة الأولى', ''],
  ['٧:٤٥ – ٨:٠٠', 'استراحة', ''],
  ['٨:٠٠ – ٨:٤٥', 'المحاضرة الثانية', ''],
  ['٨:٤٥ – ٩:٠٠', 'الختام', 'أسئلة ومسابقات ومتابعة النوتة والصلاة'],
];

const NEWS: { icon: IconName; label: string; text: string }[] = [
  { icon: 'megaphone', label: 'إعلانات رسمية', text: 'كل إعلان رسمي بيظهر هنا أول ما ينزل.' },
  { icon: 'pencil', label: 'فتح باب التقديم', text: 'موعد استقبال الدفعة الجديدة بيتعلن قبل الصيف.' },
  { icon: 'calendar', label: 'مواعيد الامتحانات المركزية', text: 'جدول امتحانات الترم بينزل قبلها.' },
  { icon: 'cross', label: 'أيام روحية ومؤتمرات', text: 'مواعيد الأيام الروحية والمؤتمرات.' },
  { icon: 'cap', label: 'أخبار الدفعات والخريجين', text: 'تخرج دفعة جديدة ونتائجها.' },
];

const MONTHS = ['يناير', 'فبراير', 'مارس', 'أبريل', 'مايو', 'يونيو', 'يوليو', 'أغسطس', 'سبتمبر', 'أكتوبر', 'نوفمبر', 'ديسمبر'];
const monthName = (m: number) => MONTHS[(m - 1 + 12) % 12];

const minutesLabel = (m: number) =>
  m % 60 === 0 ? `${Math.floor(m / 60)}:00` : `${Math.floor(m / 60)}:${String(m % 60).padStart(2, '0')}`;

export default function Landing() {
  const { settings } = useSettings();
  const service = useServiceInfo();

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
        <p className="public-motto">سنتان · أربعة كتب · سبت واحد في الأسبوع</p>
        <p>
          ملف واحد لكل دارس: حضوره، أعمال سنته، ونوته الروحية — كل فئة بتشوف اللي يخصها بس.
        </p>
        <div className="btn-row" style={{ justifyContent: 'center' }}>
          <Link className="btn btn-primary btn-lg" to="/login">
            تسجيل الدخول
          </Link>
          <Link className="btn btn-outline btn-lg" to="/apply">
            متابعة طلب الالتحاق
          </Link>
        </div>
      </section>

      <div className="schedule-banner">
        <strong>السبت ٦:٠٠ – ٩:٠٠ مساءً</strong>
        <span>محاضرتان وبرنامج كامل كل أسبوع</span>
      </div>

      <section className="public-section">
        <h2 className="section-title">الرؤية والرسالة والهدف</h2>
        <div className="gold-line" style={{ margin: '10px auto 22px' }} />
        <div className="grid-3">
          <div className="vision-card">
            <span className="icon" aria-hidden="true" style={{ display: 'flex', justifyContent: 'center' }}><Icon name="cross" size={40} /></span>
            <h3>رؤية الاجتماع</h3>
            <p className="sub-note">إعداد جيل خادم يخدم في ريعان شبابه، ويتعلّم قبل ما يعلّم.</p>
          </div>
          <div className="vision-card">
            <span className="icon" aria-hidden="true" style={{ display: 'flex', justifyContent: 'center' }}><Icon name="book" size={40} /></span>
            <h3>رسالة التأسيس</h3>
            <p className="sub-note">التعليم بالمعايشة والتلمذة والتكوين.</p>
          </div>
          <div className="vision-card">
            <span className="icon" aria-hidden="true" style={{ display: 'flex', justifyContent: 'center' }}><Icon name="target" size={40} /></span>
            <h3>رؤية الخادم الخريج</h3>
            <p className="sub-note">
              أرثوذكسي صحيح العقيدة والفكر، متأصل كنسيًا، عميق روحيًا، مفكر ومبدع، واعي لعصره،
              سوي نفسيًا، ناجح اجتماعيًا، منتمٍ لكنيسته ووطنه.
            </p>
          </div>
        </div>
      </section>

      <section className="public-section">
        <h2 className="section-title">نظام الدراسة</h2>
        <div className="gold-line" style={{ margin: '10px auto 22px' }} />
        <div className="grid-2">
          <div className="public-card">
            <h2>سنتان · ٤ ترمات · ٤ كتب</h2>
            <p>
              كتاب واحد في كل ترم. النجاح في الأربعة معناه التخرج، والرسوب في أي ترم بيتحفظ في
              السجل ويُعاد مع الدفعة اللي بتدرس الكتاب في وقتها.
            </p>
            <div className="study-books">
              {['الكتاب الأول', 'الكتاب الثاني', 'الكتاب الثالث', 'الكتاب الرابع'].map((b) => (
                <span key={b}>{b}</span>
              ))}
            </div>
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
            <h2 style={{ marginTop: 18 }}>يوم السبت</h2>
            <p>السبت من ٦:٠٠ لـ ٩:٠٠ مساءً — محاضرتين وبرنامج كامل.</p>
          </div>
        </div>

        <div className="timeline-grid" style={{ marginTop: 18 }}>
          {SATURDAY.map(([time, title, detail]) => (
            <div className="timeline-item" key={time}>
              <b>{time}</b>
              <h3>{title}</h3>
              <p>{detail || '—'}</p>
            </div>
          ))}
        </div>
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
        <div className="public-info-grid grid-2">
          <div className="public-card">
            <h2>الفئة المستهدفة</h2>
            <p>النشء المبكر — ويفضل خلال مرحلة ثانوي، عشان يخدم في ريعان شبابه.</p>
          </div>
          <div className="public-card">
            <h2>استقبال الدفعات الجديدة</h2>
            <p>في صيف أولى ثانوي.</p>
          </div>
        </div>
        <div className="public-card" style={{ marginTop: 18 }}>
          <h2>التقديم ومتابعة الطلب</h2>
          <p>
            التقديم أونلاين ومتابعة حالة الطلب برقم أو رمز متابعة آمن — بيتفتح في مرحلة جاية.
          </p>
          <Link className="btn btn-outline btn-sm" to="/apply">
            متابعة الطلب
          </Link>
        </div>
      </section>

      <section className="public-section">
        <h2 className="section-title">أخبارنا</h2>
        <div className="gold-line" style={{ margin: '10px auto 22px' }} />
        {service.news && (
          <p className="news-line">
            <Icon name="megaphone" size={18} /> {service.news}
          </p>
        )}
        <div className="public-news">
          <div className="grid-3">
            {NEWS.map((n) => (
              <div className="news-card" key={n.label}>
                <span aria-hidden="true" style={{ color: 'var(--gold)', display: 'inline-block' }}>
                  <Icon name={n.icon} size={26} />
                </span>
                <h3>{n.label}</h3>
                <p>{n.text}</p>
              </div>
            ))}
          </div>
        </div>
      </section>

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
