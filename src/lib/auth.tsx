import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from 'react';
import { setViewer } from './scope';
import {
  browserLocalPersistence,
  onAuthStateChanged,
  setPersistence,
  signInWithEmailAndPassword,
  signOut,
  type User,
} from 'firebase/auth';
import { doc, getDoc } from 'firebase/firestore';
import { auth, db } from './firebase';
import type { AppUser, Role } from './types';

interface AuthState {
  firebaseUser: User | null;
  profile: AppUser | null;
  loading: boolean;
  error: string | null;
  signIn: (email: string, password: string) => Promise<void>;
  logout: () => Promise<void>;
  refreshProfile: () => Promise<void>;
}

const AuthContext = createContext<AuthState | null>(null);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [firebaseUser, setFirebaseUser] = useState<User | null>(null);
  const [profile, setProfile] = useState<AppUser | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const loadProfile = useCallback(async (user: User): Promise<AppUser | null> => {
    const snap = await getDoc(doc(db, 'users', user.uid));
    if (!snap.exists()) return null;
    const data = snap.data() as Partial<AppUser>;
    if (!data.role) return null;
    return {
      uid: user.uid,
      email: data.email ?? user.email ?? '',
      name: data.name ?? '',
      role: data.role as Role,
      status: data.status ?? 'active',
      linkedId: data.linkedId,
      batchId: data.batchId,
    };
  }, []);

  // نطاق القراءة في القواعد بيتحدد من الملف الحالي (خادم/مساعد/دارس/قيادة)
  useEffect(() => {
    setViewer(profile);
  }, [profile]);

  useEffect(() => {
    let alive = true;
    setPersistence(auth, browserLocalPersistence).catch(() => undefined);
    const unsub = onAuthStateChanged(auth, async (user) => {
      if (!alive) return;
      setFirebaseUser(user);
      if (!user) {
        setProfile(null);
        setLoading(false);
        return;
      }
      try {
        const p = await loadProfile(user);
        if (!alive) return;
        setProfile(p);
        setError(p ? null : 'الحساب ده مش متسجل في مجموعة users. كلّم أمين الخدمة.');
      } catch (e) {
        if (alive) setError((e as Error).message);
      } finally {
        if (alive) setLoading(false);
      }
    });
    return () => {
      alive = false;
      unsub();
    };
  }, [loadProfile]);

  const signIn = useCallback(async (email: string, password: string) => {
    setError(null);
    await signInWithEmailAndPassword(auth, email.trim(), password);
  }, []);

  const logout = useCallback(async () => {
    await signOut(auth);
  }, []);

  const refreshProfile = useCallback(async () => {
    if (!auth.currentUser) return;
    setProfile(await loadProfile(auth.currentUser));
  }, [loadProfile]);

  const value = useMemo(
    () => ({ firebaseUser, profile, loading, error, signIn, logout, refreshProfile }),
    [firebaseUser, profile, loading, error, signIn, logout, refreshProfile],
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthState {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth خارج AuthProvider');
  return ctx;
}

/** صلاحيات مبسطة على مستوى الواجهة — الحماية الحقيقية في firestore.rules. */
export const can = {
  manageStudents: (r?: Role) => r === 'amin' || r === 'assistant' || r === 'priest' || r === 'developer',
  manageAccounts: (r?: Role) => r === 'amin' || r === 'priest' || r === 'developer',
  recordAttendance: (r?: Role) => r === 'servant' || r === 'amin' || r === 'assistant' || r === 'developer',
  reviewNotes: (r?: Role) => r === 'servant' || r === 'amin' || r === 'assistant' || r === 'developer',
  writeNote: (r?: Role) => r === 'student',
  /** أعمال السنة: أمين الخدمة والأب الكاهن والمساعد بيقروا، والكتابة نفسها محكومة بقواعد Firestore. */
  recordCoursework: (r?: Role) =>
    r === 'servant' || r === 'amin' || r === 'assistant' || r === 'priest' || r === 'developer',
  /** درجات الامتحانات: الكتابة للخادم والأمين والمساعد ومسؤول النظام، والأب الكاهن للقراءة. */
  recordExams: (r?: Role) =>
    r === 'servant' || r === 'amin' || r === 'assistant' || r === 'developer',
  /** النتيجة والأهلية: قراءة للكل، والدارس يشوف نتيجته هو. */
  viewResults: (r?: Role) =>
    r === 'servant' || r === 'amin' || r === 'assistant' || r === 'priest' || r === 'developer' || r === 'student',
  editSettings: (r?: Role) => r === 'priest' || r === 'developer',
  /** مراجعة طلبات الالتحاق: أمين الخدمة والمساعد والأب الكاهن ومسؤول النظام. */
  reviewApplications: (r?: Role) =>
    r === 'amin' || r === 'assistant' || r === 'priest' || r === 'developer',
};
