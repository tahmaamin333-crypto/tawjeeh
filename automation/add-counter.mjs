// يركّب سطر عداد الزوار في كل صفحة html داخل _site قبل النشر.
// لا يخزّن أي بيانات شخصية: معرّف عشوائي في متصفح الزائر فقط.
import { readdirSync, readFileSync, writeFileSync, statSync } from 'node:fs';
import { join } from 'node:path';

const SNIP = '<script src="https://tahmaamin333-crypto.github.io/site-counter/c.js" data-site="توجيه" defer></script>';
const ROOT = '_site';

function walk(dir) {
  let out = [];
  for (const name of readdirSync(dir)) {
    const p = join(dir, name);
    if (statSync(p).isDirectory()) out = out.concat(walk(p));
    else if (name.toLowerCase().endsWith('.html')) out.push(p);
  }
  return out;
}

let changed = 0, total = 0;
try {
  for (const p of walk(ROOT)) {
    total++;
    let s = readFileSync(p, 'utf8');
    if (s.includes('site-counter/c.js')) continue;
    const i = s.toLowerCase().lastIndexOf('</body>');
    s = i === -1 ? s + '\n' + SNIP + '\n' : s.slice(0, i) + SNIP + '\n' + s.slice(i);
    writeFileSync(p, s, 'utf8');
    changed++;
  }
  console.log(`counter: ${changed}/${total} pages`);
} catch (e) {
  console.log('counter skipped:', e.message);
}
