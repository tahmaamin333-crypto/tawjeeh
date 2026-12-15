#!/usr/bin/env node
// بناء الموقع المنشور: نسخة من الموقع الثابت + حقن المستندات المجمّعة في صفحة كل باب.
// لا يعيد تصميم أي صفحة؛ يضيف جدول المستندات فقط داخل صفحة الباب كما هي.
import fs from 'node:fs/promises';
import path from 'node:path';

const ROOT = process.cwd();
const CFG = JSON.parse(await fs.readFile(path.join(ROOT, 'automation/departments.json'), 'utf8'));
const SITE_DIR = process.env.SITE_DIR || 'site/static';
const OUT_DIR = process.env.OUT_DIR || '_site';
const BASE = process.env.SITE_BASE || CFG.site?.base_path || '/tawjeeh/';
const SRC_BASE = CFG.site?.base_path || '/tawjeeh/';
const SITE_NAME = CFG.site?.name || 'التوجيه المالي والإداري';

const esc = (s) =>
  String(s ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');

const arDate = (iso) => {
  if (!iso) return '';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  return new Intl.DateTimeFormat('ar-EG', { dateStyle: 'long', timeZone: 'Africa/Cairo' }).format(d);
};

async function copyDir(from, to) {
  await fs.mkdir(to, { recursive: true });
  for (const e of await fs.readdir(from, { withFileTypes: true })) {
    const s = path.join(from, e.name);
    const d = path.join(to, e.name);
    if (e.isDirectory()) await copyDir(s, d);
    else if (e.isSymbolicLink()) await fs.copyFile(await fs.realpath(s), d);
    else await fs.copyFile(s, d);
  }
}

// إعادة كتابة المسار الجذري إذا كان اسم المستودع مختلفاً عن tawjeeh
async function rewriteBase(dir) {
  if (BASE === SRC_BASE) return 0;
  let n = 0;
  for (const e of await fs.readdir(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) {
      n += await rewriteBase(p);
    } else if (/\.(html|xml|css|js|json|txt)$/i.test(e.name)) {
      const t = await fs.readFile(p, 'utf8');
      const out = t.split(SRC_BASE).join(BASE);
      if (out !== t) {
        await fs.writeFile(p, out);
        n++;
      }
    }
  }
  return n;
}

const START = '<!-- daily-docs:start -->';
const END = '<!-- daily-docs:end -->';

function renderDocsBlock(dept, data) {
  const docs = (data.documents || []).filter((d) => d.status !== 'not_in_latest_listing');
  const withFile = docs.filter((d) => d.file_url);
  const last = data.last_run || data.generated_at;
  const sources = [...new Set((data.sources || []).map((s) => s.label))];
  const head = [
    START,
    `<section class="card mt-1" id="daily-docs">`,
    `<h2 class="mt-0">المستندات المنشورة</h2>`,
    `<p class="small muted">يُحدَّث هذا الجدول تلقائياً كل يوم من المصادر الرسمية: ${esc(sources.join(' — ') || 'لا مصدر')}. آخر تحديث: ${esc(arDate(last))}. العدد: ${docs.length} مستند (${withFile.length} بملف).</p>`,
    `<p class="small muted">كل صف مقتبس حرفياً من الصفحة الرسمية، والرابط يفتح الملف على موقع الجهة نفسها. ما لم يُذكر له تاريخ يومي مكتوب معه أنه سنة إصدار فقط. لا يضيف النظام أي رقم أو حكم من عنده.</p>`,
  ];
  if (!docs.length) {
    head.push(`<p class="muted">لا توجد مستندات منشورة لهذا القسم.</p>`);
  } else {
    head.push(`<ul class="doc-list" style="list-style:none;padding:0;margin:0">`);
    for (const d of docs.slice(0, 60)) {
      const dateTxt = d.date_iso ? esc(d.date_iso) : d.year ? `${esc(d.year)} <span class="small muted">(سنة الإصدار فقط)</span>` : '<span class="small muted">تاريخ غير مذكور</span>';
      const file = d.archived && d.local_path
        ? `<a href="${BASE}${esc(d.local_path)}" target="_blank" rel="noopener">تنزيل الملف${d.size ? ` (${esc(d.size)})` : ''}</a> <span class="small muted">نسخة محفوظة</span>`
        : d.file_url && d.link_kind !== 'temporary'
          ? `<a href="${esc(d.file_url)}" target="_blank" rel="noopener">فتح الملف على الموقع الرسمي${d.size ? ` (${esc(d.size)})` : ''}</a>`
          : `<a href="${esc(d.source_url)}" target="_blank" rel="noopener">الملف على الصفحة الرسمية</a> <span class="small muted">(رابط الملف المباشر مؤقت على موقع الجهة)</span>`;
      const kind = [d.type, d.number ? `رقم ${d.number}` : '', d.year ? `لسنة ${d.year}` : ''].filter(Boolean).join(' ');
      head.push(`<li class="card" style="margin:0 0 .6rem;text-align:start">
  <p style="margin:0 0 .35rem"><strong>${esc(d.title)}</strong></p>
  <p class="small muted" style="margin:0 0 .35rem">${esc(kind)}</p>
  <p class="small" style="margin:0">التاريخ: ${dateTxt} · ${file} · <a href="${esc(d.source_url)}" target="_blank" rel="noopener">الصفحة الرسمية</a> <span class="chip">من الموقع الرسمي</span></p>
</li>`);
    }
    head.push(`</ul>`);
    if (docs.length > 60) head.push(`<p class="small muted">يُعرض أول 60 مستنداً؛ السجل الكامل في data/departments/${esc(dept.id)}.json</p>`);
  }
  head.push(`</section>`, END);
  return head.join('\n');
}

function inject(html, block) {
  const s = html.indexOf(START);
  const e = html.indexOf(END);
  if (s !== -1 && e !== -1) return html.slice(0, s) + block + html.slice(e + END.length);
  // أول مرة: نستبدل كتلة "لا توجد مستندات" الأصلية
  const marker = '<h2>المستندات المنشورة</h2>';
  const i = html.indexOf(marker);
  if (i === -1) return html; // صفحة بلا مكان معروف: لا نلمسها
  const afterH2 = html.indexOf('</p>', html.indexOf('لا توجد مستندات منشورة', i));
  const cut = afterH2 !== -1 ? afterH2 + 4 : i + marker.length;
  return html.slice(0, i) + block + html.slice(cut);
}

function feedFor(dept, data) {
  const docs = (data.documents || []).slice(0, 20);
  const link = `${BASE}${dept.page}/`;
  const items = docs
    .map(
      (d) => `  <entry>
    <title>${esc(d.title)}</title>
    <link href="${esc(d.file_url || d.source_url)}"/>
    <id>urn:tawjeeh:${esc(d.id)}</id>
    <updated>${esc(d.last_seen || new Date().toISOString())}</updated>
    <summary>${esc(`${d.type || ''} ${d.number || ''} — ${d.year || ''} — المصدر: ${d.source_name || ''}`)}</summary>
  </entry>`
    )
    .join('\n');
  return `<?xml version="1.0" encoding="utf-8"?>
<feed xmlns="http://www.w3.org/2005/Atom" xml:lang="ar">
  <title>${esc(`${SITE_NAME} — ${dept.name}`)}</title>
  <link href="${esc(link)}"/>
  <id>urn:tawjeeh:${esc(dept.id)}</id>
  <updated>${esc(data.last_run || new Date().toISOString())}</updated>
${items}
</feed>
`;
}

// صفحة "ما الجديد" اليومية
function updatesPage(runReport, allData) {
  const rows = [];
  for (const d of CFG.departments) {
    const data = allData[d.id];
    if (!data) continue;
    const newest = (data.documents || []).filter((x) => (x.first_seen || '').slice(0, 10) === (data.last_run || '').slice(0, 10));
    if (!newest.length) continue;
    rows.push(`<div class="card"><h2 class="mt-0"><a href="${BASE}${d.page}/">${esc(d.name)}</a></h2><ul>`);
    for (const x of newest.slice(0, 10)) rows.push(`<li>${esc(x.title)} <span class="small muted">(${esc(x.year || '')})</span> — <a href="${esc(x.file_url || x.source_url)}" target="_blank" rel="noopener">الملف الرسمي</a></li>`);
    rows.push(`</ul></div>`);
  }
  return `<!doctype html><html lang="ar" dir="rtl"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>ما الجديد | ${esc(SITE_NAME)}</title><link rel="stylesheet" href="${BASE}assets/app.css"></head><body>
<header class="site"><div class="wrap"><a class="brand" href="${BASE}"><strong>${esc(SITE_NAME)}</strong><span>تحديث يومي من المصادر الرسمية</span></a></div></header>
<main id="main" class="wrap"><h1>ما الجديد اليوم</h1>
<p class="small muted">آخر تشغيل: ${esc(arDate(runReport?.finished_at))}. كل ما هنا مقتبس من صفحات رسمية ومعه رابط مصدره.</p>
${rows.length ? rows.join('\n') : '<p class="muted">لا مستندات جديدة في آخر تشغيل.</p>'}
</main></body></html>`;
}

// ---------- التنفيذ ----------
await fs.rm(OUT_DIR, { recursive: true, force: true });
await copyDir(SITE_DIR, OUT_DIR);
const rewritten = await rewriteBase(OUT_DIR);

const allData = {};
for (const dept of CFG.departments) {
  const f = path.join(ROOT, 'data', 'departments', `${dept.id}.json`);
  try {
    allData[dept.id] = JSON.parse(await fs.readFile(f, 'utf8'));
  } catch {
    continue;
  }
  const pageFile = path.join(OUT_DIR, dept.page, 'index.html');
  try {
    const html = await fs.readFile(pageFile, 'utf8');
    const block = renderDocsBlock(dept, allData[dept.id]);
    await fs.writeFile(pageFile, inject(html, block));
    await fs.mkdir(path.join(OUT_DIR, dept.page), { recursive: true });
    await fs.writeFile(path.join(OUT_DIR, dept.page, 'feed.xml'), feedFor(dept, allData[dept.id]));
    console.log(`[render] ${dept.id}: ${(allData[dept.id].documents || []).length} مستند`);
  } catch (e) {
    console.log(`[render] ${dept.id}: تخطّي (${e.code || e.message})`);
  }
}

let runReport = null;
try {
  runReport = JSON.parse(await fs.readFile(path.join(ROOT, 'data', 'last-run.json'), 'utf8'));
} catch {}
await fs.mkdir(path.join(OUT_DIR, 'updates'), { recursive: true });
await fs.writeFile(path.join(OUT_DIR, 'updates', 'index.html'), updatesPage(runReport, allData));

// نسخ الملفات المحفوظة
try {
  await copyDir(path.join(ROOT, 'docs'), path.join(OUT_DIR, 'docs'));
  console.log('[render] نُسخت الملفات المحفوظة إلى docs/');
} catch {
  console.log('[render] لا ملفات محفوظة بعد');
}

// نسخة قابلة للقراءة الآلية
await fs.mkdir(path.join(OUT_DIR, 'data', 'departments'), { recursive: true });
for (const [id, data] of Object.entries(allData)) {
  await fs.writeFile(path.join(OUT_DIR, 'data', 'departments', `${id}.json`), JSON.stringify(data, null, 2));
}
console.log(`[render] تم البناء في ${OUT_DIR} (إعادة كتابة المسار: ${rewritten} ملف)`);
