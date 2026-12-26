import { initializeApp, type FirebaseApp } from 'firebase/app';
import { getAuth, connectAuthEmulator, type Auth } from 'firebase/auth';
import {
  connectFirestoreEmulator,
  initializeFirestore,
  persistentLocalCache,
  type Firestore,
} from 'firebase/firestore';

/** إعدادات Firebase كلها من متغيرات البيئة — مفيش أي مفتاح مكتوب في الكود. */
const env = import.meta.env;

export const firebaseConfig = {
  apiKey: env.VITE_FIREBASE_API_KEY,
  authDomain: env.VITE_FIREBASE_AUTH_DOMAIN,
  projectId: env.VITE_FIREBASE_PROJECT_ID,
  storageBucket: env.VITE_FIREBASE_STORAGE_BUCKET,
  messagingSenderId: env.VITE_FIREBASE_MESSAGING_SENDER_ID,
  appId: env.VITE_FIREBASE_APP_ID,
};

const missing = Object.entries(firebaseConfig)
  .filter(([, v]) => !v)
  .map(([k]) => k);

if (missing.length > 0) {
  // رسالة واضحة بدل شاشة بيضاء
  console.error('إعدادات Firebase ناقصة:', missing.join(', '));
}

export const configError =
  missing.length > 0
    ? `إعدادات Firebase ناقصة: ${missing.join(', ')}. انسخ .env.example إلى .env.local واملأ القيم.`
    : null;

/** لو الإعدادات ناقصة منعملش تهيئة خالص — الواجهة بتعرض شاشة الخطأ بدالها. */
const app: FirebaseApp | null =
  missing.length === 0 ? initializeApp(firebaseConfig) : null;

export const auth = (app ? getAuth(app) : null) as Auth;

// الكاش المحلي بيحتاج IndexedDB، ومش موجود في Node (اختبارات/تمرين)،
// فبنسيب الإعداد الافتراضي في البيئة اللي مفيهاش window.
export const db = (app
  ? initializeFirestore(
      app,
      typeof window !== 'undefined' ? { localCache: persistentLocalCache() } : {},
    )
  : null) as Firestore;

export const usingEmulators = env.VITE_USE_EMULATORS === 'true';

if (app && usingEmulators) {
  const host = env.VITE_EMULATOR_HOST || '127.0.0.1';
  // البورتات من الإعدادات لو موجودة (التمرين بيستخدم بورتات فاضية)،
  // وإلا الافتراضي اللي في firebase.json.
  const authPort = Number(env.VITE_AUTH_EMULATOR_PORT || 9099);
  const firestorePort = Number(env.VITE_FIRESTORE_EMULATOR_PORT || 8080);
  connectAuthEmulator(auth, `http://${host}:${authPort}`, { disableWarnings: true });
  connectFirestoreEmulator(db, host, firestorePort);
}
