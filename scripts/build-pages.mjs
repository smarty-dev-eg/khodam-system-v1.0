#!/usr/bin/env node
/**
 * بناء صفحة GitHub Pages:
 *   1. vite build  → dist/app.html + dist/assets
 *   2. نسخ الناتج إلى docs/ (docs هو اللي Pages بيخدمه)
 *   3. إعادة كتابة index.html في الجذر كصفحة تحويل لـ./docs/
 *
 * الخطوة ٣ مقصودة: أي بناء بيعيد توليد صفحة التحويل، فمستحيل البناء
 * يكتب فوقها قالب التطوير اللي بيشير لـ/src/main.tsx.
 */
import { execFileSync } from 'node:child_process';
import { cpSync, existsSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const root = process.cwd();
const dist = join(root, 'dist');
const docs = join(root, 'docs');

execFileSync('npx', ['vite', 'build'], { stdio: 'inherit', cwd: root });

if (!existsSync(join(dist, 'app.html'))) {
  console.error('البناء مطلعش dist/app.html — وقف.');
  process.exit(1);
}

// حرس: لو الحزمة طلعت من غير إعدادات Firebase، البناء بيفشل بدل ما ينشر موقع ميت.
// الإعدادات عامة ومرفوعة في firebase.config.public.json، فمفيش سبب إنها تغيب.
const publicConfig = JSON.parse(readFileSync(join(root, 'firebase.config.public.json'), 'utf8'));
const apiKey = publicConfig.VITE_FIREBASE_API_KEY;
const assetsDir = join(dist, 'assets');
const bundle = readdirSync(assetsDir)
  .filter((f) => f.endsWith('.js'))
  .map((f) => readFileSync(join(assetsDir, f), 'utf8'))
  .join('\n');
if (!apiKey || !bundle.includes(apiKey)) {
  console.error('الحزمة من غير إعدادات Firebase — البناء وقف. راجع firebase.config.public.json.');
  process.exit(1);
}

rmSync(join(docs, 'assets'), { recursive: true, force: true });
mkdirSync(docs, { recursive: true });
cpSync(join(dist, 'assets'), join(docs, 'assets'), { recursive: true });
cpSync(join(dist, 'app.html'), join(docs, 'index.html'));

for (const file of readdirSync(dist)) {
  if (file === 'assets' || file === 'app.html') continue;
  cpSync(join(dist, file), join(docs, file), { recursive: true });
}

const redirect = `<!doctype html>
<html lang="ar" dir="rtl">
  <head>
    <meta charset="UTF-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1.0" />
    <meta name="theme-color" content="#0B1F3A" />
    <title>نظام خدمة إعداد الخدام</title>
    <meta http-equiv="refresh" content="0; url=./docs/" />
    <script>
      // التحويل لبناء docs/ مع الحفاظ على المسار (#/login مثلًا)
      location.replace('./docs/' + location.hash);
    </script>
  </head>
  <body>
    <p style="font-family: 'Segoe UI', Tahoma, sans-serif; text-align: center; margin-top: 40px">
      <a href="./docs/">الدخول لنظام خدمة إعداد الخدام</a>
    </p>
  </body>
</html>
`;
writeFileSync(join(root, 'index.html'), redirect, 'utf8');
console.log('تم: docs/ اتبنى، وindex.html في الجذر بقى صفحة تحويل لـ./docs/.');
