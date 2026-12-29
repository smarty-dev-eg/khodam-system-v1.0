import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { defineConfig, loadEnv } from 'vite';
import react from '@vitejs/plugin-react';

/**
 * إعدادات Firebase للويب **عامة بطبيعتها** (بتظهر في المتصفح لأي زائر)،
 * فبتتخزن في ملف مرفوع مع الكود: firebase.config.public.json.
 * الأمان الحقيقي في firestore.rules مش في المفتاح.
 *
 * السبب: البناء الأول كان بياخد الإعدادات من .env.local، والملف ده مش مرفوع،
 * فأي بناء من نسخة نضيفة (أو من CI) طلع حزمة من غير أي إعدادات وكل شاشة
 * وقفت على «الإعدادات ناقصة». دلوقتي البناء بيشتغل من غير أي ملف سري.
 * لو فيه متغير بيئة معرّف، بيكسب على الملف (للتشغيل على المحاكيات مثلًا).
 */
export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), '');
  const publicConfig = JSON.parse(
    readFileSync(resolve(process.cwd(), 'firebase.config.public.json'), 'utf8'),
  ) as Record<string, string>;

  const define = Object.fromEntries(
    Object.keys(publicConfig).map((key) => [
      `import.meta.env.${key}`,
      JSON.stringify(env[key] ?? publicConfig[key] ?? ''),
    ]),
  );

  return {
    base: './',
    plugins: [react()],
    // base: './' keeps the build working both on Firebase Hosting and on
    // GitHub Pages under /<repo>/docs/ without a second config.
    // المدخل app.html: الجذر index.html محجوز لصفحة تحويل لـ./docs/،
    // فالبناء مايقدرش يكتب فوقها قالب التطوير.
    define,
    build: {
      outDir: 'dist',
      sourcemap: false,
      rollupOptions: { input: { app: 'app.html' } },
    },
  };
});
