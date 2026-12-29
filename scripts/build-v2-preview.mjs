#!/usr/bin/env node
/**
 * بناء معاينة v2 تحت نفس موقع GitHub Pages على مسار /v2/.
 *
 * ليه؟ الصفحات بتتخدم من docs/ على main. المعاينة لازم تبقى في docs/v2/ عشان
 * سامي يفتح الاتنين جنب بعض ويقارن — من غير ما يتغيّر التطبيق الحي في docs/.
 *
 * الخطوات: vite build → dist، وبعدها ننسخ الناتج على docs/v2/ بدل docs/.
 * base في vite.config.ts نسبي ('./')، فالحزمة بتشتغل تحت أي مسار.
 */
import { execFileSync } from 'node:child_process';
import { cpSync, existsSync, mkdirSync, readFileSync, readdirSync, rmSync } from 'node:fs';
import { join } from 'node:path';

const root = process.cwd();
const dist = join(root, 'dist');
const target = join(root, 'docs', 'v2');

execFileSync('npx', ['vite', 'build'], { stdio: 'inherit', cwd: root });

if (!existsSync(join(dist, 'app.html'))) {
  console.error('البناء مطلعش dist/app.html — وقف.');
  process.exit(1);
}

// نفس حرس البناء الأساسي: مفيش حزمة من غير إعدادات Firebase
const publicConfig = JSON.parse(readFileSync(join(root, 'firebase.config.public.json'), 'utf8'));
const apiKey = publicConfig.VITE_FIREBASE_API_KEY;
const bundle = readdirSync(join(dist, 'assets'))
  .filter((f) => f.endsWith('.js'))
  .map((f) => readFileSync(join(dist, 'assets', f), 'utf8'))
  .join('\n');
if (!apiKey || !bundle.includes(apiKey)) {
  console.error('الحزمة من غير إعدادات Firebase — البناء وقف.');
  process.exit(1);
}

rmSync(target, { recursive: true, force: true });
mkdirSync(target, { recursive: true });
cpSync(join(dist, 'assets'), join(target, 'assets'), { recursive: true });
cpSync(join(dist, 'app.html'), join(target, 'index.html'));

for (const file of readdirSync(dist)) {
  if (file === 'assets' || file === 'app.html') continue;
  cpSync(join(dist, file), join(target, file), { recursive: true });
}

console.log('تم: معاينة v2 اتبنت في docs/v2/ — هتتخدم على /v2/ بعد النشر.');
