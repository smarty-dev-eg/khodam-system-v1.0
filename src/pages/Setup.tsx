import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { doc, getDoc, serverTimestamp, setDoc } from 'firebase/firestore';
import { db } from '../lib/firebase';
import { useAuth, can } from '../lib/auth';
import { BASE_BATCH, BASE_BOOKS, BASE_POLICY, BASE_SETTINGS, BASE_TERMS } from '../lib/setupData';
import { listBooks } from '../lib/examSchedule';
import { listStudents, listTerms } from '../lib/data';
import { migrateStudentsToFirstAttempts, type MigrationResult } from '../lib/attempts';
import { useToast } from '../components/Toast';
import Icon from '../components/Icon';

interface PlanItem {
  path: string;
  label: string;
  data: Record<string, unknown>;
}

function plan(): PlanItem[] {
  return [
    {
      path: 'settings/system',
      label: 'الإعدادات (الأوزان والحدود وقواعد التأخير)',
      data: BASE_SETTINGS as unknown as Record<string, unknown>,
    },
    { path: 'settings/policies', label: 'نص السياسات (نسخة أولية)', data: BASE_POLICY as unknown as Record<string, unknown> },
    ...BASE_BOOKS.map((b) => ({ path: `books/${b.id}`, label: `كتاب ${b.data.title}`, data: b.data })),
    ...BASE_TERMS.map((t) => ({ path: `terms/${t.id}`, label: t.data.name, data: t.data })),
    { path: `batches/${BASE_BATCH.id}`, label: `دفعة: ${BASE_BATCH.data.name}`, data: BASE_BATCH.data },
  ];
}

export default function Setup() {
  const { profile } = useAuth();
  const toast = useToast();
  const items = plan();
  const [state, setState] = useState<'idle' | 'running' | 'done'>('idle');
  const [result, setResult] = useState<{ created: number; skipped: number } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [exists, setExists] = useState<boolean | null>(null);
  const [migrating, setMigrating] = useState(false);
  const [migration, setMigration] = useState<MigrationResult | null>(null);
  const [migrationError, setMigrationError] = useState<string | null>(null);

  useEffect(() => {
    getDoc(doc(db, 'settings', 'system'))
      .then((s) => setExists(s.exists()))
      .catch(() => setExists(null));
  }, [state]);

  if (!profile || !can.editSettings(profile.role)) {
    return (
      <div className="empty-state-box">
        <div className="state-box-icon"><Icon name="lock" size={30} /></div>
        <h4>تهيئة النظام</h4>
        <p>الشاشة دي للأب الكاهن أو أمين الخدمة بس.</p>
      </div>
    );
  }

  const run = async () => {
    setState('running');
    setError(null);
    try {
      let created = 0;
      let skipped = 0;
      for (const item of items) {
        const ref = doc(db, item.path);
        const snap = await getDoc(ref);
        if (snap.exists()) {
          skipped += 1;
          continue;
        }
        await setDoc(ref, {
          ...item.data,
          createdAt: serverTimestamp(),
          createdBy: profile.uid,
        });
        created += 1;
      }
      setResult({ created, skipped });
      setState('done');
      toast.push(`اتكتب ${created} مستند، و${skipped} كان موجود فاتساب.`);
    } catch (e) {
      setError((e as Error).message);
      setState('idle');
    }
  };

  return (
    <>
      <div className="page-head">
        <div>
          <h1>تهيئة النظام</h1>
          <p className="sub">خطوة واحدة، وبتتكرر بأمان</p>
        </div>
        <div className="acts">
          <button className="btn btn-primary" onClick={run} disabled={state === 'running'}>
            {state === 'running' ? 'جاري التهيئة…' : 'تهيئة النظام دلوقتي'}
          </button>
          <Link className="btn btn-outline" to="/app/settings">
            شاشة الإعدادات
          </Link>
        </div>
      </div>

      {exists && (
        <div className="success-msg">
          الإعدادات موجودة بالفعل. التشغيل تاني مش هيضيف ولا يغيّر حاجة — بيروح لللي ناقص بس.
        </div>
      )}

      <div className="card">
        <div className="card-title">
          <Icon name="layers" />
          هيتعمل إيه
        </div>
        <div className="gold-line" />
        <p className="card-note">
          المستندات دي بتتكتب بأسماء ثابتة، فلو موجودة بتتساب زي ما هي من غير أي تكرار أو تعديل.
        </p>
        <div className="lines" style={{ marginTop: 10 }}>
          <div className="line">
            <span>الإعدادات</span>
            <b>حضور وأسئلة ٥٠/٥٠، والمحاضرة ٢٥ + ٢٥، والحرمان بعد ٣ شهور من غير نوتة</b>
          </div>
          <div className="line">
            <span>أعمال السنة</span>
            <b>خمسة مكوّنات × ٢٠٪ + سطر بونص/خصم منفصل</b>
          </div>
          <div className="line">
            <span>الكتب</span>
            <b>أربع كتب، وعلى كل كتاب مواد المنهج الثمانية</b>
          </div>
          <div className="line">
            <span>الترمات</span>
            <b>٢٠٢٦/١ (يوليو–ديسمبر) و٢٠٢٧/٢ (يناير–يونيو)</b>
          </div>
          <div className="line">
            <span>الدفعة</span>
            <b>دفعة واحدة اسمها «الدفعة الحالية» مربوطة بترم ٢٠٢٧/٢ والكتاب الأول</b>
          </div>
          <div className="line">
            <span>السياسات</span>
            <b>نص نسخة أولية تُستبدل بنص الأب الكاهن</b>
          </div>
        </div>
      </div>

      <div className="card">
        <div className="card-title">
          <Icon name="folder" />
          المستندات ({items.length})
        </div>
        <div className="gold-line" />
        <div className="table-wrap">
          <table>
            <thead>
              <tr>
                <th>المسار</th>
                <th>إيه ده</th>
              </tr>
            </thead>
            <tbody>
              {items.map((i) => (
                <tr key={i.path}>
                  <td data-label="المسار">
                    <span className="code-badge" dir="ltr">
                      {i.path}
                    </span>
                  </td>
                  <td data-label="إيه ده">{i.label}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      <div className="card">
        <div className="card-title">
          <Icon name="users" />
          ترحيل الدارسين إلى محاولات
        </div>
        <div className="gold-line" />
        <p className="card-note">
          كل دارس بياخد محاولة أولى مربوطة بترمه وكتابه. الدارسين اللي عندهم محاولة بيتسابوا زي ما هم،
          وملف الدارس نفسه ما بيتغيّرش. الدرجات المرصودة قبل الترحيل بتفضل زي ما هي.
        </p>
        <button
          className="btn btn-outline"
          disabled={migrating}
          onClick={async () => {
            setMigrating(true);
            setMigrationError(null);
            setMigration(null);
            try {
              const [students, terms, books] = await Promise.all([listStudents(), listTerms(), listBooks()]);
              const res = await migrateStudentsToFirstAttempts(students, terms, books, profile ? { uid: profile.uid } : undefined);
              setMigration(res);
            } catch (e) {
              setMigrationError((e as Error).message);
            } finally {
              setMigrating(false);
            }
          }}
        >
          {migrating ? 'جاري الترحيل…' : 'رحّل الدارسين'}
        </button>
        {migrationError && <div className="danger-msg" style={{ marginTop: 10 }}>{migrationError}</div>}
        {migration && (
          <div className="success-msg" style={{ marginTop: 10 }}>
            اتفحص {migration.scanned} دارس: اتعملت {migration.created} محاولة، و{migration.skipped} دارس
            كان عنده محاولة فاتساب.
            {migration.errors.length > 0 && (
              <div className="danger-msg" style={{ marginTop: 8 }}>
                {migration.errors.map((e) => (
                  <div key={e}>{e}</div>
                ))}
              </div>
            )}
          </div>
        )}
      </div>

      {error && <div className="danger-msg">{error}</div>}
      {result && (
        <div className="success-msg">
          اتكتب {result.created} مستند، و{result.skipped} كان موجود فاتساب. تقدر تفتح شاشة الإعدادات
          والحضور دلوقتي.
        </div>
      )}
    </>
  );
}
