import { useEffect, useState } from 'react';
import { Link, Navigate, useNavigate } from 'react-router-dom';
import { createUserWithEmailAndPassword, signOut } from 'firebase/auth';
import { doc, getDoc, serverTimestamp, writeBatch } from 'firebase/firestore';
import { auth, db } from '../lib/firebase';
import { useAuth } from '../lib/auth';
import { LOGIN_TABS, type LoginTab, type Role } from '../lib/types';
import { sendPasswordReset } from '../lib/accounts';
import CopticCross from '../components/CopticCross';
import PublicShell from '../components/PublicShell';

/** كل تبويب بيقبل أنهي أدوار. أعلى صلاحية بتدخل من تبويب الأب الكاهن. */
const TAB_ROLES: Record<LoginTab, Role[]> = {
  student: ['student'],
  servant: ['servant'],
  amin: ['amin'],
  assistant: ['assistant'],
  priest: ['priest', 'developer'],
};

/** شاشة أول تشغيل: بتظهر بس لو مستند meta/bootstrap لسه مش موجود. */
function Bootstrap() {
  const navigate = useNavigate();
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    if (password.length < 8) return setError('كلمة السر لازم ٨ حروف على الأقل.');
    if (password !== confirm) return setError('كلمتا السر مش متطابقتين.');
    setBusy(true);
    try {
      const cred = await createUserWithEmailAndPassword(auth, email.trim(), password);
      const batch = writeBatch(db);
      batch.set(doc(db, 'users', cred.user.uid), {
        email: email.trim(),
        name: name.trim(),
        role: 'developer',
        status: 'active',
        createdAt: serverTimestamp(),
      });
      batch.set(doc(db, 'meta', 'bootstrap'), {
        uid: cred.user.uid,
        createdAt: serverTimestamp(),
      });
      await batch.commit();
      navigate('/app', { replace: true });
    } catch (err) {
      const code = (err as { code?: string }).code;
      if (code === 'auth/email-already-in-use') {
        setError('البريد ده معمول بيه حساب قبل كده.');
      } else if (code === 'permission-denied') {
        setError('قواعد الأمان رفضت الإنشاء — أول حساب معمول خلاص. اعمل دخول عادي.');
      } else {
        setError((err as Error).message);
      }
      await signOut(auth).catch(() => undefined);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="login-box">
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', marginBottom: 8 }}>
        <CopticCross size={38} />
      </div>
      <h2>إنشاء حساب المسؤول</h2>
      <p className="sub">أول تشغيل — مرة واحدة على النظام</p>
      <div className="gold-line" style={{ margin: '0 auto 18px' }} />
      <div className="info-msg">
        الحساب ده بيتعمل مرة واحدة على النظام، وبعد كده الشاشة دي بتقفل. من الحساب ده بتعمل حساب
        الأب الكاهن، ومنه باقي الفئات — وكل الحسابات بتتدار من شاشة «إدارة الحسابات».
      </div>
      <form onSubmit={submit}>
        <div className="form-group">
          <label htmlFor="b-name">الاسم</label>
          <input id="b-name" value={name} onChange={(e) => setName(e.target.value)} required />
        </div>
        <div className="form-group">
          <label htmlFor="b-email">البريد الإلكتروني</label>
          <input
            id="b-email"
            type="email"
            autoComplete="username"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            required
          />
        </div>
        <div className="form-group">
          <label htmlFor="b-pass">كلمة السر</label>
          <input
            id="b-pass"
            type="password"
            autoComplete="new-password"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            minLength={8}
            required
          />
          <div className="footnote">٨ حروف على الأقل. خدها من مدير الباسوردز.</div>
        </div>
        <div className="form-group">
          <label htmlFor="b-confirm">تأكيد كلمة السر</label>
          <input
            id="b-confirm"
            type="password"
            autoComplete="new-password"
            value={confirm}
            onChange={(e) => setConfirm(e.target.value)}
            required
          />
        </div>
        {error && <div className="danger-msg">{error}</div>}
        <button className="btn btn-primary btn-block" type="submit" disabled={busy}>
          {busy ? 'جاري الإنشاء…' : 'إنشاء الحساب والدخول'}
        </button>
      </form>
    </div>
  );
}

export default function Login() {
  const { signIn, firebaseUser, loading, logout } = useAuth();
  const navigate = useNavigate();
  const [tab, setTab] = useState<LoginTab>('student');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [code, setCode] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [firstRun, setFirstRun] = useState<boolean | null>(null);
  const [resetMsg, setResetMsg] = useState<string | null>(null);
  const [resetErr, setResetErr] = useState<string | null>(null);
  const [resetBusy, setResetBusy] = useState(false);

  useEffect(() => {
    getDoc(doc(db, 'meta', 'bootstrap'))
      .then((snap) => setFirstRun(!snap.exists()))
      .catch(() => setFirstRun(false));
  }, []);

  if (!loading && firebaseUser) return <Navigate to="/app" replace />;

  /** رابط إعادة تعيين كلمة السر — على البريد المكتوب في الخانة. */
  const requestReset = async () => {
    setResetErr(null);
    setResetMsg(null);
    const target = email.trim();
    if (!target) {
      setResetErr('اكتب بريدك في الخانة الأول، وبعدها اطلب رابط إعادة التعيين.');
      return;
    }
    setResetBusy(true);
    try {
      await sendPasswordReset(target);
      setResetMsg(`اتبعت رابط إعادة التعيين على ${target}. افتح بريدك، اضغط الرابط، وحدّد كلمة سر جديدة — وبعدها ادخل من هنا.`);
    } catch (e) {
      const code = (e as { code?: string }).code;
      if (code === 'auth/user-not-found') {
        setResetErr('مفيش حساب بالبريد ده. راجع البريد أو كلّم أمين الخدمة.');
      } else if (code === 'auth/invalid-email') {
        setResetErr('البريد مش مكتوب صح.');
      } else {
        setResetErr((e as Error).message);
      }
    } finally {
      setResetBusy(false);
    }
  };

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setBusy(true);
    try {
      await signIn(email, password);
      const user = auth.currentUser;
      if (!user) throw new Error('الدخول لم يكتمل.');
      const snap = await getDoc(doc(db, 'users', user.uid));
      const data = snap.data();
      const role = snap.exists() && data ? (data.role as Role | undefined) : undefined;
      if (!role) {
        await logout();
        throw new Error('الحساب ده مش متسجل في مجموعة users. كلّم أمين الخدمة.');
      }
      if (!TAB_ROLES[tab].includes(role)) {
        await logout();
        throw new Error('الحساب ده دوره مختلف. اختار التبويب الصح من فوق.');
      }
      if (role === 'student') {
        const linkedId = data?.linkedId as string | undefined;
        if (!linkedId) throw new Error('حساب الدارس مش مربوط بملف دارس.');
        const studentSnap = await getDoc(doc(db, 'students', linkedId));
        const storedCode = studentSnap.exists() ? (studentSnap.data().code as string) : '';
        if (!code.trim() || code.trim().toUpperCase() !== storedCode.toUpperCase()) {
          await logout();
          throw new Error('الكود الشخصي مش مطابق. راجع الكود اللي معاك.');
        }
      }
      navigate('/app', { replace: true });
    } catch (e) {
      const msg = (e as { code?: string }).code;
      if (msg === 'auth/invalid-credential' || msg === 'auth/wrong-password') {
        setError('البريد أو كلمة السر غلط.');
      } else if (msg === 'auth/user-not-found') {
        setError('مفيش حساب بالبريد ده.');
      } else if (msg === 'auth/too-many-requests') {
        setError('محاولات كتير. جرّب بعد شوية.');
      } else {
        setError((e as Error).message);
      }
    } finally {
      setBusy(false);
    }
  };

  const isStudent = tab === 'student';

  return (
    <PublicShell
      nav={
        <Link className="btn btn-outline btn-sm" to="/">
          ← الرئيسية
        </Link>
      }
    >
      {firstRun === true ? (
        <Bootstrap />
      ) : (
        <div className="login-box">
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', marginBottom: 8 }}>
            <CopticCross size={38} />
          </div>
          <h2>تسجيل الدخول</h2>
          <p className="sub">اختار فئتك، وبعدها بياناتك.</p>

          <div className="login-tabs">
            {LOGIN_TABS.map((t) => (
              <button
                key={t.id}
                type="button"
                className={tab === t.id ? 'active' : ''}
                onClick={() => {
                  setTab(t.id);
                  setError(null);
                }}
              >
                {t.label}
              </button>
            ))}
          </div>

          <p className="footnote" style={{ textAlign: 'center', marginBottom: 14 }}>
            {LOGIN_TABS.find((t) => t.id === tab)?.hint}
          </p>

          <form onSubmit={submit}>
            <div className="form-group">
              <label htmlFor="email">البريد الإلكتروني</label>
              <input
                id="email"
                type="email"
                inputMode="email"
                autoComplete="username"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                required
              />
            </div>

            {isStudent && (
              <div className="form-group">
                <label htmlFor="code">الكود الشخصي</label>
                <input
                  id="code"
                  value={code}
                  onChange={(e) => setCode(e.target.value.toUpperCase())}
                  placeholder="KH-27-0001-ABC"
                  autoComplete="off"
                  required
                />
                <div className="footnote">الكود اللي أمين الخدمة سلمهولك وقت التسجيل.</div>
              </div>
            )}

            <div className="form-group">
              <label htmlFor="password">كلمة السر</label>
              <input
                id="password"
                type="password"
                autoComplete="current-password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                required
              />
              {isStudent && <div className="footnote">كلمة السر اللي اتسلمتلك مع الكود.</div>}
              <div className="footnote" style={{ marginTop: 6 }}>
                <button type="button" className="link-btn" onClick={requestReset} disabled={resetBusy}>
                  {resetBusy ? 'جاري الإرسال…' : 'نسيت كلمة السر؟ ابعتلي رابط إعادة التعيين'}
                </button>
              </div>
            </div>

            {error && <div className="danger-msg">{error}</div>}

            {error && (
              <div className="warning-msg">
                لو المشكلة في كلمة السر، استعمل رابط إعادة التعيين اللي فوق خانة كلمة السر، وحدّد
                كلمة سر جديدة بنفسك.
              </div>
            )}
            {resetMsg && <div className="success-msg">{resetMsg}</div>}
            {resetErr && <div className="danger-msg">{resetErr}</div>}

            <button className="btn btn-primary btn-block" type="submit" disabled={busy}>
              {busy ? 'جاري الدخول…' : 'دخول'}
            </button>
          </form>

          <p className="footnote" style={{ textAlign: 'center', marginTop: 16 }}>
            الحسابات بتتعمل من أمين الخدمة أو الأب الكاهن. لو نسيت كلمة السر، استعمل رابط إعادة
            التعيين فوق — أو كلّم أمين الخدمة.
          </p>
        </div>
      )}
    </PublicShell>
  );
}
