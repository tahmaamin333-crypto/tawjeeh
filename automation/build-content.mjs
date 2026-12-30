import fs from 'node:fs';
import path from 'node:path';

const ROOT = process.cwd();
const TPL = path.join(ROOT, process.env.SITE_DIR || 'site/static');
const SRC = ROOT;
const OUT = path.join(ROOT, process.env.OUT_DIR || '_site');
const BASE = process.env.SITE_BASE || '/tawjeeh/';
const SITE = 'التوجيه المالي والإداري';
const TODAY = '2026-12-15';

const esc = (s) => String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const ar = (n) => new Intl.NumberFormat('ar-EG').format(Number(n || 0));
// تاريخ مقروء بالعربية بدل صيغة ISO الخام
const arDate = (iso) => {
  if (!iso) return '';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return String(iso);
  return new Intl.DateTimeFormat('ar-EG', { dateStyle: 'long', timeStyle: 'short', timeZone: 'Africa/Cairo' }).format(d);
};

// ---------- load content ----------
const library = JSON.parse(fs.readFileSync(path.join(SRC, 'content/library.json'), 'utf8'));
const questions = JSON.parse(fs.readFileSync(path.join(SRC, 'content/questions.json'), 'utf8'));
const schools = JSON.parse(fs.readFileSync(path.join(SRC, 'content/schools.json'), 'utf8'));
const checklist = JSON.parse(fs.readFileSync(path.join(SRC, 'content/checklist.json'), 'utf8'));
const memo = JSON.parse(fs.readFileSync(path.join(SRC, 'content/memo.json'), 'utf8'));
const DEPTS = JSON.parse(fs.readFileSync(path.join(SRC, 'automation/departments.json'), 'utf8')).departments;
const DRIVE = (() => { try { return JSON.parse(fs.readFileSync(path.join(SRC, 'content/drive-docs.json'), 'utf8')); } catch { return { items: [] }; } })();

// ---------- template shell ----------
const shell = fs.readFileSync(path.join(TPL, 'departments/stores/index.html'), 'utf8');
const headerRaw = shell.slice(shell.indexOf('<header class="site">'), shell.indexOf('</header>') + 9);
const footer = shell.slice(shell.indexOf('<footer class="site">'), shell.indexOf('</footer>') + 9);

const NAV = [
  ['', 'الرئيسية'],
  ['departments/', 'الأقسام'],
  ['documents/', 'المكتبة'],
  ['documents/circular/', 'التعليمات والنشرات'],
  ['documents/procedure/', 'الأدلة والإجراءات'],
  ['documents/form/', 'النماذج'],
  ['faq/', 'بنك الأسئلة'],
  ['data/schools/', 'بيانات المدارس'],
  ['checklist/school-visit/', 'نموذج الزيارة'],
  ['glossary/', 'المصطلحات'],
  ['calculators/', 'أدوات حسابية'],
  ['supervision/', 'عجز التوجيه'],
  ['cards/', 'بطاقات وصف وظيفي'],
];
const navHtml = `<nav class="main" aria-label="التنقل الرئيسي"><ul>${NAV.map(
  ([h, t]) => `<li><a href="${BASE}${h}">${t}</a></li>`
).join('')}</ul></nav>`;
const header = headerRaw.replace(/<nav class="main"[\s\S]*?<\/nav>/, navHtml);

function page({ title, body, desc = '', head = '' }) {
  return `<!doctype html>
<html lang="ar" dir="rtl">
<head>
<link rel="icon" href="${BASE}assets/favicon.svg" type="image/svg+xml">
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${esc(title)} | ${esc(SITE)}</title>
<meta name="description" content="${esc(desc || 'مكتبة التوجيه المالي والإداري: مستندات بمصادرها وأسئلة معلّمة بحالتها')}">
<meta name="color-scheme" content="light">
<link rel="stylesheet" href="${BASE}assets/app.css">
${head}
</head>
<body>
<a class="skip" href="#main">تجاوز إلى المحتوى</a>
${header}
<main id="main" class="wrap">
${body}
</main>
${footer}
</body>
</html>`;
}

const written = [];
function write(rel, html) {
  const f = path.join(OUT, rel);
  fs.mkdirSync(path.dirname(f), { recursive: true });
  fs.writeFileSync(f, html);
  written.push(rel);
}

// ---------- record classification ----------
const SLUG = { 'memo-amine': 'case-audit-school' };
const slugOf = (r) => SLUG[r.id] || r.id;

// التاريخ: لا يُعرض تاريخ إلا إذا كان متحققاً من المستند نفسه؛ وما عداه «تاريخ غير محدد».
const DATE = {
  'financial-regulation-2021': { label: 'سنة الإصدار ٢٠٢١', ok: true, basis: 'سنة الإصدار كما في عنوان المستند وغلافه.' },
  'school-guide': { label: 'تاريخ غير محدد', ok: false, basis: 'لا يوجد تاريخ إصدار مطبوع على الغلاف. تاريخ إنشاء الملف (يوليو ٢٠١٩) لا يُعتمد تاريخ إصدار.' },
  'civil-service-reg': { label: '٢٠١٧', ok: true, basis: 'كما هو مطبوع على الغلاف: اللائحة التنفيذية للقانون ٨١ لسنة ٢٠١٦، صادرة ٢٠١٧.' },
  'memo-amine': { label: 'تاريخ غير محدد', ok: false, basis: 'الحالة تغطي الأعوام الدراسية ٢٠٢١/٢٠٢٢ إلى ٢٠٢٣/٢٠٢٤؛ لا تاريخ تحرير في الأصل.' },
  'checklist-20': { label: 'تاريخ غير محدد', ok: false, basis: 'نموذج عمل غير مؤرخ.' },
  'schools-2026': { label: 'تاريخ غير محدد', ok: false, basis: 'ليست مستنداً: بيانات العام ٢٠٢٦ كما وردت في ملف المستخدم، ولا تاريخ إصدار لها.' },
  'circular-1-2020-exam-docs': { label: '٧ مارس ٢٠٢٠', ok: true, basis: 'من ترويسة الصفحة الثانية من الكتاب.' },
  'decree-202-2013': { label: 'تاريخ غير محدد', ok: false, basis: 'رقم القرار وسنته (٢٠٢ لسنة ٢٠١٣) مطابقان للترويسة، لكن اليوم والشهر غير مقروءين في النسخة الممسوحة.' },
  'decree-160-2020': { label: '٢٤ سبتمبر ٢٠٢٠', ok: true, basis: 'من ترويسة الصفحة الثانية: تابع القرار الوزاري رقم (١٦٠) بتاريخ ٢٠٢٠/٩/٢٤.' },
  'vocational-services-spending-rules': { label: 'تاريخ غير محدد', ok: false, basis: 'التاريخ في الصفحة غير مقروء. «٢٠٢٠» مأخوذ من اسم الملف، واسم الملف ليس مستنداً.' },
  'secondary-services-minutes': { label: 'تاريخ غير محدد', ok: false, basis: 'لا تاريخ مقروء على الصفحة الأولى.' },
  'decree-163-2023': { label: '٢ سبتمبر ٢٠٢٣', ok: true, basis: 'من ترويسة الصفحة الثالثة: تابع القرار الوزاري رقم (١٦٣) بتاريخ ٢٠٢٣/٩/٢.' },
  'education-law-16-2019': { label: 'سنة الإصدار ٢٠١٩', ok: true, basis: 'سنة الإصدار من عنوان القانون في الصفحة الأولى؛ اليوم والشهر غير مثبتين.' },
  'law-155-2007': { label: 'سنة الإصدار ٢٠٠٧', ok: true, basis: 'سنة الإصدار من الجريدة الرسمية في الصفحة الأولى؛ اليوم والشهر غير مثبتين.' },
  'financial-regulation-2021-copy2': { label: 'تاريخ غير محدد', ok: false, basis: 'نسخة مصورة ثانية غير منشورة؛ لا نتحقق من تاريخها.' },
  'stores-reg-commentary': { label: 'تاريخ غير محدد', ok: false, basis: 'سنة الإعداد ٢٠٢٢ مذكورة على الغلاف، لكن الملف غير منشور فلا يمكن التحقق منها على الصفحة.' },
  'hr-qna-175': { label: 'تاريخ غير محدد', ok: false, basis: 'تاريخ إنشاء الملف (٢٨ أكتوبر ٢٠٢٣) ليس تاريخ إصدار، ولا تاريخ مطبوع في التجميع.' },
  'tablet-loss-documents': { label: 'تاريخ غير محدد', ok: false, basis: 'لا تاريخ على الورقة.' },
};

function pubOf(r) {
  if (r.id === 'schools-2026') return 'data';
  if (r.id === 'memo-amine') return 'full';
  if (r.withheld_note) return 'withheld';
  if (r.file) return 'full';
  return 'withheld';
}
const PUB_LABEL = {
  full: '<span class="chip" style="background:#e8f5ee;border-color:#b9dfc8;color:#0d4f31">مستند كامل منشور</span>',
  withheld: '<span class="chip" style="background:#fdf3e0;border-color:#f0d8a8;color:#6b4700">سجل — النص غير منشور</span>',
  data: '<span class="chip" style="background:#eef2fb;border-color:#c9d3ee;color:#25376b">سجل بيانات — ليس مستنداً</span>',
};
const STATUS = '<span class="chip" style="background:#f4f4f4;border-color:#ddd;color:#444">السريان: غير متحقق</span>';

// ---------- home ----------
const pubFull = library.records.filter((r) => pubOf(r) === 'full').length;

// ---------- tiering for questions ----------
const recById = Object.fromEntries(library.records.map((r) => [r.id, r]));
const META_CARDS = new Set(['gv-04', 'gv-05']);
function tierOf(it) {
  if (META_CARDS.has(it.id)) return 'meta';
  if (it.basis === 'document') {
    const rec = it.doc ? recById[it.doc] : null;
    if (rec && it.page && rec.file && pubOf(rec) === 'full') return 'settled';
    return 'cited';
  }
  return 'unverified';
}
let nSettled = 0, nCited = 0, nUnv = 0, nMeta = 0;
for (const s of questions.sections) for (const it of s.items) {
  const t = tierOf(it);
  if (t === 'settled') nSettled++; else if (t === 'cited') nCited++; else if (t === 'meta') nMeta++; else nUnv++;
}
const nUnsettled = nCited + nUnv;

// ---------- home page ----------
{
  const latest = library.records.slice(0, 6);
  const body = `
<div class="hero">
  <h1>التوجيه المالي والإداري: مكتبة بمصادرها، وأسئلة معلَّمة بحالتها</h1>
  <p>كل ما يُنشر هنا إما مسند إلى مستند منشور برقم صفحة، أو معلَّم بأنه غير مؤكد ولا يُقرأ كإجراء.</p>
  <div class="actions"><a class="button" style="display:inline-block;background:#1f4d3d;color:#fff;padding:.6rem 1rem;border-radius:10px;text-decoration:none" href="${BASE}documents/">المكتبة</a>
  <a class="button secondary" style="display:inline-block;border:1px solid #1f4d3d;color:#1f4d3d;padding:.6rem 1rem;border-radius:10px;text-decoration:none;margin-inline-start:.5rem" href="${BASE}faq/">بنك الأسئلة</a></div>
  <div class="kpis mt-1">
    <div class="stat"><strong>${ar(library.records.length)}</strong><span>سجل في المكتبة</span></div>
    <div class="stat"><strong>${ar(pubFull)}</strong><span>مستنداً منشوراً كاملاً</span></div>
    <div class="stat"><strong>${ar(nSettled)}</strong><span>سؤالاً موثقاً بصفحة</span></div>
    <div class="stat"><strong>${ar(nUnsettled + nMeta)}</strong><span>سؤالاً غير مؤكد أو بلا مصدر منشور</span></div>
  </div>
</div>

<div class="alert info mt-1">
  <strong>قاعدة الدقة في هذا الموقع</strong>
  <ul class="small" style="margin:.4rem 0 0">
    <li>لا تعليمات بلا مستند منشور عليه رقم صفحة. البطاقة التي لا يستند إليها مستند منشور بصفحة تبدأ بحالتها قبل أي كلام، ولا تحمل إجراءً: السؤال والحالة والسبب فقط.</li>
    <li>المكتبة لا تقول إن نسخة «سارية». ما لم يثبت رقمه أو تاريخه من المستند نفسه يُكتب أمامه «تاريخ غير محدد»، ويُفرَّق بين المستند الكامل والسجل الذي لا نص له.</li>
    <li>لا يُنشر اسم أي شخص، ولا اسم مدرسة في الحالة العملية، ولا نص أي محادثة. ما يظهر من أسئلة فهو معاد صياغته بلا نسبة.</li>
  </ul>
</div>

<div class="grid cols-2 mt-1">
  <section class="card">
    <h2>أحدث سجلات المكتبة</h2>
    <ul class="list-plain">
      ${latest.map((r) => `<li><a href="${BASE}library/${slugOf(r)}/">${esc(r.title)}</a><br><span class="small muted">${esc(r.kind)} · ${DATE[r.id].label}</span></li>`).join('\n      ')}
    </ul>
    <p><a href="${BASE}documents/">كل المكتبة</a></p>
  </section>
  <section class="card">
    <h2>الأبواب</h2>
    <ul class="list-plain">
      ${DEPTS.slice(0, 8).map((d) => `<li><a href="${BASE}${d.page}/">${esc(d.name)}</a></li>`).join('\n      ')}
    </ul>
    <p><a href="${BASE}departments/">كل الأبواب (${ar(DEPTS.length)})</a></p>
  </section>
</div>

<div class="grid cols-2 mt-1">
  <section class="card">
    <h2>بنك الأسئلة</h2>
    <p class="small">${ar(nSettled)} سؤالاً مسنداً إلى مستند منشور برقم صفحة، و${ar(nUnsettled)} سؤالاً غير مؤكد أو بلا مصدر منشور — كلها معلَّمة بحالتها قبل أي كلام.</p>
    <p><a href="${BASE}faq/">افتح بنك الأسئلة</a></p>
  </section>
  <section class="card">
    <h2>أدوات الأبواب اليومية</h2>
    <p class="small">كل باب له مصدر رسمي معلن، ويُحدَّث جدول مستنداته كل يوم من الموقع الرسمي نفسه. ما لم يُذكر له تاريخ يومي يُكتب أنه سنة إصدار فقط، وما لا تاريخ له «تاريخ غير مذكور».</p>
    <p><a href="${BASE}updates/">ما الجديد اليوم</a> · <a href="${BASE}departments/">الأبواب ومصادرها</a></p>
  </section>
</div>
`;
  write('index.html', page({ title: 'الرئيسية', body }));
}

// ---------- library ----------
const KIND_GROUPS = {
  circular: ['كتاب دوري', 'قرار وزاري', 'قانون', 'تعليمات وزارية', 'خطاب ومحضر', 'تعليمات مديرية'],
  procedure: ['لائحة', 'دليل', 'شرح غير رسمي', 'حالة عملية', 'تجميع غير رسمي'],
  form: ['نموذج'],
};
function recordCard(r) {
  const d = DATE[r.id];
  const unofficial = r.unofficial ? ' <span class="chip" style="background:#fde8e8;border-color:#f0b4b4;color:#7a1010">غير رسمي</span>' : '';
  return `<div class="card" style="margin:0 0 .8rem">
  <h3 class="mt-0" style="margin:0 0 .3rem"><a href="${BASE}library/${slugOf(r)}/">${esc(r.title)}</a></h3>
  <p class="small" style="margin:0 0 .35rem">${PUB_LABEL[pubOf(r)]} ${STATUS}${unofficial}</p>
  <p class="small muted" style="margin:0 0 .2rem">${esc(r.kind)}${r.pages ? ' · ' + ar(r.pages) + ' صفحة' : ''}</p>
  <p class="small" style="margin:0"><strong>التاريخ:</strong> ${esc(d.label)}</p>
</div>`;
}
function libraryList(records) {
  return `<div class="grid cols-2">${records.map(recordCard).join('\n')}</div>`;
}
{
  const body = `
<h1>المكتبة</h1>
<p class="muted">${ar(library.records.length)} سجلاً: ${ar(pubFull)} مستنداً منشوراً كاملاً، والباقي سجلات لا نص منشور لها أو بيانات. لا يُقال عن نسخة إنها سارية، والتاريخ لا يُكتب إلا إذا ثبت من المستند نفسه.</p>
<div class="alert info small">
  <strong>كيف تقرأ هذه الصفحة:</strong>
  <ul style="margin:.35rem 0 0">
    <li><strong>مستند كامل منشور</strong>: الملف نفسه متاح على الموقع ويمكن فتحه.</li>
    <li><strong>سجل — النص غير منشور</strong>: نعرف المستند ونذكر سبب حجب نصه، ولا ندّعي أن نصه متاح.</li>
    <li><strong>سجل بيانات</strong>: جدول أو بيانات، وليس مستنداً.</li>
    <li><strong>تاريخ غير محدد</strong>: لم يثبت التاريخ من المستند نفسه. و«السريان: غير متحقق» تعني أن الموقع لا يشهد بأن النسخة سارية.</li>
  </ul>
</div>
${DRIVE.items.length ? `<div class="alert info small" style="margin:0 0 1rem"><strong>مستندات ونماذج من الإدارة:</strong> ${ar(DRIVE.items.length)} ملفاً من درايف الإدارة (قرارات وقوانين وكتب دورية ونماذج) متاح للجميع — <a href="${BASE}documents/drive/">افتح القائمة</a>.</div>` : ''}
${libraryList(library.records)}
`;
  write('documents/index.html', page({ title: 'المكتبة', body }));
}
for (const [g, kinds] of Object.entries(KIND_GROUPS)) {
  const recs = library.records.filter((r) => kinds.includes(r.kind));
  const titles = { circular: 'التعليمات والنشرات والقرارات', procedure: 'الأدلة والإجراءات واللوائح', form: 'النماذج' };
  const body = `<h1>${titles[g]}</h1>
<p class="muted">${ar(recs.length)} سجلاً من هذا النوع. نفس قواعد المكتبة: لا ادعاء سريان، ولا تاريخ بلا إثبات من المستند، ولا نص منشور لسجل محجوب.</p>
${recs.length ? libraryList(recs) : '<p class="muted">لا يوجد سجل منشور من هذا النوع.</p>'}
<p class="small muted">هذه الصفحة جزء من <a href="${BASE}documents/">المكتبة</a>.</p>`;
  write(`documents/${g}/index.html`, page({ title: titles[g], body }));
}

// ---------- Drive documents ----------
if (DRIVE.items.length) {
  const groups = {};
  for (const it of DRIVE.items) {
    const k = it.catName || 'مستندات';
    (groups[k] = groups[k] || []).push(it);
  }
  const blocks = Object.keys(groups).map((k) => `<h2>${esc(k)} (${ar(groups[k].length)})</h2>
<div class="grid cols-2">${groups[k].map((it) => `<div class="card" style="margin:0 0 .6rem">
  <h3 class="mt-0" style="margin:0 0 .3rem"><a href="${esc(it.url)}" target="_blank" rel="noopener">${esc(it.title)}</a></h3>
  <p class="small muted" style="margin:0">${esc(it.catName || '')}${it.date ? ' · ' + esc(it.date) : ''} · <a href="${esc(it.url)}" target="_blank" rel="noopener">فتح PDF من درايف</a></p>
</div>`).join('\n')}</div>`).join('\n');
  const body = `<h1>مستندات ونماذج من الإدارة</h1>
<p class="muted">${ar(DRIVE.items.length)} ملفاً من درايف إدارة العياط التعليمية: قرارات وقوانين وكتب دورية ونماذج. كل ملف بلينك عام يفتح من غير تسجيل دخول، والملفات نفسها على درايف مش على الموقع.</p>
<div class="alert info small">المصدر: ${esc(DRIVE.source || 'درايف الإدارة')} · آخر تحديث ${esc((DRIVE.updated || '').slice(0, 10))}. القائمة بتتحدّث من ملف <code>content/drive-docs.json</code> ومش بتتمسح مع التحديث اليومي.</div>
${blocks}
<p class="small muted">ارجع إلى <a href="${BASE}documents/">المكتبة</a>.</p>`;
  write('documents/drive/index.html', page({ title: 'مستندات ونماذج من الإدارة', body }));
}

// ---------- record pages ----------
for (const r of library.records) {
  const d = DATE[r.id];
  const pub = pubOf(r);
  const parts = [];
  parts.push(`<p class="small"><a href="${BASE}documents/">المكتبة</a> › ${esc(r.kind)}</p>`);
  parts.push(`<h1>${esc(r.title)}</h1>`);
  parts.push(`<p>${PUB_LABEL[pub]} ${STATUS}${r.unofficial ? ' <span class="chip" style="background:#fde8e8;border-color:#f0b4b4;color:#7a1010">غير رسمي</span>' : ''}</p>`);

  if (r.unofficial) {
    parts.push(`<div class="alert error"><strong>تجميع غير رسمي — ليس نصاً رسمياً.</strong> ${esc(r.unofficial)}<br><span class="small">أسماء مُعِدِّيه محجوبة، والملف نفسه غير منشور.</span></div>`);
  }
  if (r.withheld_note) {
    parts.push(`<div class="alert warn"><strong>النص غير منشور.</strong> ${esc(r.withheld_note)}<br><span class="small">هذه الصفحة سجل وصفي فقط: لا ملف ولا نص، ولا ندّعي أن النص متاح.</span></div>`);
  }
  if (pub === 'data') {
    parts.push(`<div class="alert info"><strong>سجل بيانات، وليس مستنداً.</strong> ${esc(r.text_note || '')}</div>`);
  }

  const rows = [
    ['النوع', esc(r.kind)],
    ['عدد الصفحات', r.pages ? ar(r.pages) + ' صفحة' : '—'],
    ['التاريخ', `${esc(d.label)} <span class="small muted">(${esc(d.basis)})</span>`],
    ['السريان', 'غير متحقق — الموقع لا يشهد بأن هذه النسخة سارية، والمرجع الجهة المصدِرة.'],
    ['المصدر', esc(r.source)],
  ];
  parts.push(`<div class="card"><table>${rows.map(([k, v]) => `<tr><th style="width:26%">${k}</th><td>${v}</td></tr>`).join('')}</table></div>`);

  if (pub === 'full') {
    parts.push(`<p><a class="button" style="display:inline-block;background:#1f4d3d;color:#fff;padding:.6rem 1rem;border-radius:10px;text-decoration:none" href="${BASE}content/files/${esc(path.basename(r.file))}" target="_blank" rel="noopener">فتح الملف${r.pages ? ' (' + ar(r.pages) + ' صفحة)' : ''}</a></p>`);
  }
  if (r.text_note && pub === 'full') {
    const cls = r.text_status === 'image_only' || r.text_status === 'unreliable' ? 'alert warn' : 'small muted';
    if (cls === 'alert warn') parts.push(`<div class="${cls}"><strong>البحث بالكلمة داخل هذا الملف غير موثوق.</strong> ${esc(r.text_note)}</div>`);
    else parts.push(`<p class="${cls}">${esc(r.text_note)}</p>`);
  }

  if (r.anchors && r.anchors.length) {
    parts.push(`<h2>روابط إلى مواد بعينها</h2><ul style="list-style:none;padding:0;margin:0">${r.anchors
      .map((a) => `<li class="card" style="margin:0 0 .6rem;text-align:start"><p style="margin:0 0 .35rem"><strong>${esc(a.label)}</strong></p>
      <p class="small muted" style="margin:0 0 .35rem">الصفحة المطبوعة ${esc(a.printed)} · صفحة الملف ${ar(a.pdf)} ${a.verified ? '<span class="chip">تحققنا منها بالعين</span>' : '<span class="chip">غير مؤكدة</span>'}</p>
      <p class="small" style="margin:0"><a href="${BASE}content/files/${esc(path.basename(r.file))}#page=${a.pdf}" target="_blank" rel="noopener">افتح صفحة ${ar(a.pdf)}</a></p></li>`)
      .join('')}</ul>`);
    if (r.offset_note) parts.push(`<p class="small muted">${esc(r.offset_note)}</p>`);
  }
  if (r.gaps && r.gaps.length) {
    parts.push(`<h2>ما لا تحتويه هذه النسخة</h2><div class="alert warn"><ul style="margin:.2rem 0 0">${r.gaps.map((g) => `<li>${esc(g)}</li>`).join('')}</ul></div>`);
  }

  if (r.id === 'memo-amine') {
    parts.push(`<p class="muted">${esc(memo.subtitle || '')}</p>`);
    if (memo.disclaimer) parts.push(`<div class="alert info small">${esc(memo.disclaimer)}</div>`);
    parts.push(`<h2>بيانات الحالة</h2><div class="card"><ul>${(memo.context || []).map((x) => `<li>${esc(x)}</li>`).join('')}</ul></div>`);
    parts.push(`<h2>طريقة الفحص</h2><div class="card"><ol>${(memo.method || []).map((x) => `<li>${esc(x)}</li>`).join('')}</ol></div>`);
    parts.push(`<h2>الوقائع</h2>`);
    for (const f of memo.findings || []) {
      parts.push(`<div class="card" style="margin:0 0 .8rem"><h3 style="margin:0 0 .2rem">${esc(f.year)} — ${esc(f.title)}</h3>
      <ul class="small">${(f.facts || []).map((x) => `<li>${esc(x)}</li>`).join('')}</ul>
      <p class="small" style="margin:0"><strong>الخلاصة:</strong> ${esc(f.conclusion)}</p></div>`);
    }
    parts.push(`<h2>النتيجة</h2><div class="card"><ul>${(memo.outcome || []).map((x) => `<li>${esc(x)}</li>`).join('')}</ul></div>`);
    parts.push(`<h2>دروس مستفادة للدليل</h2><div class="card"><ul>${(memo.lessons || []).map((x) => `<li>${esc(x)}</li>`).join('')}</ul></div>`);
    if (memo.withheld) parts.push(`<div class="alert warn small">${esc(memo.withheld)}</div>`);
  }
  if (r.id === 'checklist-20') parts.push(`<p><a class="chip" href="${BASE}checklist/school-visit/">افتح النموذج القابل للتعبئة والطباعة</a></p>`);
  if (r.id === 'schools-2026') parts.push(`<p><a class="chip" href="${BASE}data/schools/">افتح ملخص بيانات المدارس</a></p>`);

  write(`library/${slugOf(r)}/index.html`, page({ title: r.title, body: parts.join('\n') }));
}

// ---------- questions ----------
{
  const DOC = '<span class="chip" style="background:#e8f5ee;border-color:#b9dfc8;color:#0d4f31">موثق بمستند منشور</span>';
  const UNV = '<span class="chip" style="background:#fdf3e0;border-color:#f0d8a8;color:#6b4700">غير مؤكد — يحتاج مراجعة المختص</span>';
  const CITED = '<span class="chip" style="background:#fdf3e0;border-color:#f0d8a8;color:#6b4700">غير مؤكد — المصدر غير منشور في المكتبة</span>';

  const item = (it, sec) => {
    const t = tierOf(it);
    const id = ` id="${esc(it.id)}"`;
    if (t === 'settled') {
      const rec = recById[it.doc];
      const href = `${BASE}library/${slugOf(rec)}/`;
      const fileHref = `${BASE}content/files/${esc(path.basename(rec.file))}#page=${it.page}`;
      return `<article class="card q-item"${id} data-sec="${esc(sec.id)}" data-basis="settled" style="margin:0 0 .8rem">
  <p class="small" style="margin:0 0 .45rem">${DOC} <span class="muted">صفحة ${ar(it.page)}</span></p>
  <h3 style="margin:0 0 .45rem;font-size:1.02rem;line-height:1.6">${esc(it.q)}</h3>
  <p style="margin:0">${esc(it.a)}</p>
  <p class="small" style="margin:.6rem 0 0"><span class="cite">المصدر: ${esc(it.src)}</span> · <a href="${href}">صفحة المستند</a> · <a href="${fileHref}" target="_blank" rel="noopener">افتح صفحة ${ar(it.page)} في الملف</a></p>
</article>`;
    }
    // غير مؤكد أو بلا مصدر منشور: الحالة أولاً، ثم السؤال، ثم السبب. لا إجراء.
    const status = t === 'cited' ? CITED : t === 'meta' ? '<span class="chip" style="background:#eef2fb;border-color:#c9d3ee;color:#25376b">ملاحظة عن المكتبة — ليست حكماً ولا إجراءً</span>' : UNV;
    const reason = t === 'cited'
      ? `الإجابة في المصدر المتاح مسندة إلى «${esc(it.src)}»، وهذا المستند غير منشور في المكتبة ولا يحمل رقم صفحة، فلا تُنشر هنا كإجراء.`
      : t === 'meta'
        ? esc(it.a)
        : it.src
          ? `${esc(it.src)} — ولا يوجد في المكتبة مستند منشور عليه رقم صفحة يجيب عن هذا السؤال.`
          : 'لا يوجد في المكتبة مستند منشور عليه رقم صفحة يجيب عن هذا السؤال.';
    const dispute = it.dispute ? `<div class="alert warn small" style="margin:.55rem 0 0"><strong>الخلاف:</strong> ${esc(String(it.dispute).replace(/^خلاف قائم:\s*/, ''))}</div>` : '';
    const note = it.note && t !== 'meta' ? `<p class="small muted" style="margin:.45rem 0 0">${esc(it.note)}</p>` : '';
    return `<article class="card q-item"${id} data-sec="${esc(sec.id)}" data-basis="unsettled" style="margin:0 0 .8rem">
  <p class="small" style="margin:0 0 .45rem">${status}</p>
  <h3 style="margin:0 0 .45rem;font-size:1.02rem;line-height:1.6">${esc(it.q)}</h3>
  <p class="small" style="margin:0"><strong>السبب:</strong> ${reason}</p>
  ${dispute}
  ${note}
</article>`;
  };

  const toc = questions.sections
    .map((s) => `<a class="chip" href="#sec-${esc(s.id)}" style="text-decoration:none;padding:.35rem .7rem">${esc(s.name)} <span class="muted">${ar(s.items.length)}</span></a>`)
    .join('');

  const body = `
<h1>${esc(questions.title)}</h1>
<p class="muted">${esc(questions.subtitle)}</p>
<div class="alert info">
  <strong>كيف تُقرأ البطاقة:</strong> البطاقة التي لا يستند إليها مستند منشور عليه رقم صفحة تبدأ بحالتها قبل أي كلام، ولا تحمل أي إجراء — السؤال والحالة والسبب فقط. البطاقة الموثقة تعرض الجواب ومعه المستند ورقم الصفحة.
</div>
<div class="card"><div style="display:flex;flex-wrap:wrap;gap:1rem 1.6rem">
  <div style="min-width:5.5rem"><p class="small muted" style="margin:0">أسئلة</p><p style="margin:.15rem 0 0;font-size:1.35rem;font-weight:700">${ar(questions.stats.questions)}</p></div>
  <div style="min-width:5.5rem"><p class="small muted" style="margin:0">موثق بصفحة</p><p style="margin:.15rem 0 0;font-size:1.35rem;font-weight:700">${ar(nSettled)}</p></div>
  <div style="min-width:5.5rem"><p class="small muted" style="margin:0">مصدر غير منشور</p><p style="margin:.15rem 0 0;font-size:1.35rem;font-weight:700">${ar(nCited + nMeta)}</p></div>
  <div style="min-width:5.5rem"><p class="small muted" style="margin:0">غير مؤكد</p><p style="margin:.15rem 0 0;font-size:1.35rem;font-weight:700">${ar(nUnv)}</p></div>
</div></div>
<p class="mt-1">${esc(questions.intro)}</p>
<div class="alert info small">${esc(questions.privacy)} لا يُنشر نص أي محادثة ولا اقتباس منها؛ المنشور أسئلة أعيدت صياغتها من أول السطر.</div>
<div class="card mt-1">
  <h2 class="mt-0">كيف بُني هذا البنك</h2>
  <ol class="small">${(questions.method || []).map((m) => `<li>${esc(m)}</li>`).join('')}</ol>
  <p class="small muted" style="margin:.4rem 0 0">آخر تحديث: ${esc(questions.updated)}</p>
</div>
<div class="card mt-1"><h2 class="mt-0">الأقسام</h2><div style="display:flex;flex-wrap:wrap;gap:.45rem">${toc}</div></div>
<div class="card mt-1">
  <label for="qq" class="small"><strong>ابحث في الأسئلة</strong></label>
  <input id="qq" type="search" placeholder="كلمة، أو رقم مادة" style="width:100%;padding:.6rem;border:1px solid var(--line);border-radius:10px;margin:.4rem 0">
  <div class="grid cols-3">
    <div class="field"><label for="secsel">القسم</label><select id="secsel"><option value="">كل الأقسام</option>${questions.sections.map((s) => `<option value="${esc(s.id)}">${esc(s.name)}</option>`).join('')}</select></div>
    <div class="field"><label for="onlysel">العرض</label><select id="onlysel"><option value="">كل الأسئلة</option><option value="settled">الموثقة بصفحة فقط</option><option value="unsettled">غير المؤكدة فقط</option></select></div>
    <div class="field self-end"><button type="button" id="resetq" class="secondary">إلغاء التصفية</button></div>
  </div>
  <p class="small muted" id="qcount">${ar(questions.stats.questions)} سؤالاً</p>
</div>
${questions.sections.map((s) => `<section id="sec-${esc(s.id)}" style="margin-top:1.4rem">
  <h2 style="margin:0 0 .2rem">${esc(s.name)} <span class="muted small">(${ar(s.items.length)})</span></h2>
  <p class="small muted" style="margin:0 0 .7rem">${esc(s.intro || '')}</p>
  ${s.items.map((it) => item(it, s)).join('\n')}
</section>`).join('\n')}
<p class="small muted" style="margin-top:1.5rem">الأسئلة أُعيدت صياغتها من أسئلة متكررة في العمل الميداني. الإجابة الموثقة مسندة إلى مستند منشور برقم صفحة، وغير الموثقة معلّمة بوضوح ولا تُقرأ كقاعدة.</p>
<script>
(function(){
  var q=document.getElementById('qq'), sec=document.getElementById('secsel'), only=document.getElementById('onlysel'),
      out=document.getElementById('qcount'), reset=document.getElementById('resetq'),
      items=Array.prototype.slice.call(document.querySelectorAll('.q-item')),
      secs=Array.prototype.slice.call(document.querySelectorAll('section[id^="sec-"]'));
  function apply(){
    var s=(q.value||'').trim(), a=sec.value, b=only.value, n=0;
    items.forEach(function(el){
      var ok=(!s||el.textContent.indexOf(s)>-1)&&(!a||el.getAttribute('data-sec')===a)&&(!b||el.getAttribute('data-basis')===b);
      el.style.display=ok?'':'none'; if(ok)n++;
    });
    secs.forEach(function(sec2){
      var any=Array.prototype.slice.call(sec2.querySelectorAll('.q-item')).some(function(el){return el.style.display!=='none';});
      sec2.style.display=any?'':'none';
    });
    out.textContent=n+' سؤالاً';
  }
  q.addEventListener('input',apply); sec.addEventListener('change',apply); only.addEventListener('change',apply);
  reset.addEventListener('click',function(){q.value='';sec.value='';only.value='';apply();});
})();
</script>`;
  write('faq/index.html', page({ title: questions.title, body }));
}

// ---------- schools (aggregates only) ----------
{
  const t = schools.totals;
  const body = `
<h1>بيانات مدارس ${esc(schools.district)} — ${esc(schools.year)}</h1>
<div class="alert warn">
  <strong>أسماء المدارس غير منشورة.</strong> المنشور إحصاءات مجمعة فقط: لا اسم مدرسة، ولا اسم مدير، ولا رقم هاتف، ولا كود مدرسة. المصدر ملف رفعه المستخدم، والأعداد كما وردت فيه دون تعديل.
</div>
<div class="card"><div style="display:flex;flex-wrap:wrap;gap:1rem 1.4rem">
  <div style="min-width:5.5rem"><p class="small muted" style="margin:0">مدارس</p><p style="margin:.15rem 0 0;font-size:1.35rem;font-weight:700">${ar(schools.count)}</p></div>
  <div style="min-width:5.5rem"><p class="small muted" style="margin:0">طلاب</p><p style="margin:.15rem 0 0;font-size:1.35rem;font-weight:700">${ar(t.students)}</p></div>
  <div style="min-width:5.5rem"><p class="small muted" style="margin:0">بنين</p><p style="margin:.15rem 0 0;font-size:1.35rem;font-weight:700">${ar(t.boys)}</p></div>
  <div style="min-width:5.5rem"><p class="small muted" style="margin:0">بنات</p><p style="margin:.15rem 0 0;font-size:1.35rem;font-weight:700">${ar(t.girls)}</p></div>
  <div style="min-width:5.5rem"><p class="small muted" style="margin:0">مناطق</p><p style="margin:.15rem 0 0;font-size:1.35rem;font-weight:700">${ar(schools.areas)}</p></div>
</div></div>
<div class="card mt-1">
  <h2 class="mt-0">توزيع المراحل</h2>
  <table><thead><tr><th>المرحلة</th><th>عدد المدارس</th></tr></thead><tbody>${schools.stages.map((s) => `<tr><td>${esc(s.name)}</td><td>${ar(s.count)}</td></tr>`).join('')}</tbody></table>
  <h2>توزيع النوع</h2>
  <table><thead><tr><th>النوع</th><th>عدد المدارس</th></tr></thead><tbody>${schools.types.map((s) => `<tr><td>${esc(s.name)}</td><td>${ar(s.count)}</td></tr>`).join('')}</tbody></table>
</div>
<div class="alert warn small">جودة البيانات: ${ar(schools.dupcodes.codes)} كوداً متكرراً تشمل ${ar(schools.dupcodes.schools)} مدرسة، و${ar(schools.nostudents)} مدرسة بلا عدد طلاب. ${esc(schools.areas_note || '')}</div>
<p class="small muted">المصدر: ${esc(schools.source_file)} — رفعه المستخدم. <a href="${BASE}library/schools-2026/">سجل البيانات في المكتبة</a>.</p>`;
  write('data/schools/index.html', page({ title: 'بيانات المدارس', body }));
}

// ---------- checklist ----------
{
  const fin = checklist.items.filter((i) => i.section === 'التعليمات المالية');
  const adm = checklist.items.filter((i) => i.section !== 'التعليمات المالية');
  const row = (it) => `<tr>
<td style="white-space:nowrap"><input type="checkbox" aria-label="البند ${it.n}"></td>
<td style="width:2.5rem">${it.n}</td>
<td>${esc(it.text.replace(/\s*\([^)]*\)\s*\.?$/, ''))}${it.ref ? `<div class="small muted">${esc(it.ref)}</div>` : ''}</td>
<td><input type="text" placeholder="ملاحظة" style="width:100%;border:1px solid var(--line);border-radius:8px;padding:.35rem"></td>
</tr>`;
  const body = `
<h1>${esc(checklist.title)}</h1>
<p class="muted">${esc(checklist.subtitle)}</p>
<div class="alert warn small">${esc(checklist.note)}</div>
<div class="card">
  <div class="grid cols-3">
    <div class="field"><label>الإدارة التعليمية</label><input type="text" placeholder="اكتب اسم الإدارة"></div>
    <div class="field"><label>التاريخ</label><input type="date"></div>
    <div class="field"><label>اسم الموجه المالي والإداري</label><input type="text"></div>
    <div class="field"><label>اسم المدرسة</label><input type="text"></div>
    <div class="field"><label>مدير المدرسة</label><input type="text"></div>
    <div class="field"><label>التوقيت</label><input type="time"></div>
    <div class="field self-end"><button type="button" onclick="window.print()">طباعة</button></div>
  </div>
</div>
<div class="card mt-1"><h2 class="mt-0">محاور الزيارة</h2><ul>${checklist.axes.map((a) => `<li>${esc(a)}</li>`).join('')}</ul></div>
<h2>أولاً: التعليمات المالية</h2>
<div class="table-scroll"><table><thead><tr><th>تم</th><th>#</th><th>البند</th><th>ملاحظة</th></tr></thead><tbody>${fin.map(row).join('')}</tbody></table></div>
<h2>ثانياً: التعليمات الإدارية</h2>
<div class="table-scroll"><table><thead><tr><th>تم</th><th>#</th><th>البند</th><th>ملاحظة</th></tr></thead><tbody>${adm.map(row).join('')}</tbody></table></div>
<h2>ثالثاً: المخالفات المرصودة</h2>
<div class="card"><textarea rows="4" style="width:100%;border:1px solid var(--line);border-radius:10px;padding:.6rem"></textarea></div>
<h2>رابعاً: التوصيات والمقترحات</h2>
<div class="card"><textarea rows="4" style="width:100%;border:1px solid var(--line);border-radius:10px;padding:.6rem"></textarea></div>
<div class="card mt-1"><div class="grid cols-2">
  <div><p class="small muted">مدير المدرسة</p><p>الاسم: .................... التوقيع: ....................</p></div>
  <div><p class="small muted">الموجه المالي والإداري</p><p>الاسم: .................... التوقيع: ....................</p></div>
</div></div>
<p class="small muted">النموذج للطباعة أو التعبئة على الشاشة؛ ما تكتبه لا يُحفظ على الموقع. للنسخة الأصلية: <a href="${BASE}content/files/visit-report-20.docx">ملف Word</a>.</p>`;
  write('checklist/school-visit/index.html', page({
    title: checklist.title,
    body,
    head: `<style>@media print{header.site,footer.site,.skip{display:none!important}main.wrap{max-width:none}body{background:#fff}.card{box-shadow:none}}</style>`,
  }));
}

// ---------- copy template pages, inject department docs ----------
function copyDir(from, to) {
  fs.mkdirSync(to, { recursive: true });
  for (const e of fs.readdirSync(from, { withFileTypes: true })) {
    const s = path.join(from, e.name), d = path.join(to, e.name);
    if (e.isDirectory()) copyDir(s, d);
    else if (!fs.existsSync(d)) fs.copyFileSync(s, d);
  }
}
// assets + pages not generated above
copyDir(path.join(TPL, 'assets'), path.join(OUT, 'assets'));
for (const rel of ['departments', 'glossary', 'calculators', 'supervision', 'cards']) {
  copyDir(path.join(TPL, rel), path.join(OUT, rel));
}
fs.copyFileSync(path.join(TPL, 'robots.txt'), path.join(OUT, 'robots.txt'));

// department pages: nav + daily docs
const deptData = {};
for (const d of DEPTS) {
  const f = path.join(SRC, 'data/departments', `${d.id}.json`);
  if (fs.existsSync(f)) deptData[d.id] = JSON.parse(fs.readFileSync(f, 'utf8'));
}
function docsBlock(dept) {
  const data = deptData[dept.id];
  if (!data) {
    return `<section class="card mt-1"><h2 class="mt-0">المستندات المنشورة</h2><p class="muted">لم يُشغَّل لهذا الباب مصدر رسمي بعد. ${esc(dept.pending || 'يحتاج أن يسمّي المستخدم الموقع الرسمي قبل التشغيل.')}</p></section>`;
  }
  const docs = (data.documents || []).filter((x) => x.status !== 'not_in_latest_listing');
  const withFile = docs.filter((x) => x.file_url);
  const last = data.last_run || data.generated_at;
  const srcs = [...new Set((data.sources || []).map((s) => s.label))];
  const items = docs.slice(0, 60).map((x) => {
    const date = x.date_iso
      ? esc(x.date_iso)
      : x.year
        ? `${esc(x.year)} <span class="small muted">(سنة الإصدار فقط — تاريخ غير محدد)</span>`
        : '<span class="small muted">تاريخ غير محدد</span>';
    const link = x.file_url
      ? `<a href="${esc(x.file_url)}" target="_blank" rel="noopener">فتح الملف على الموقع الرسمي</a>`
      : `<a href="${esc(x.source_url)}" target="_blank" rel="noopener">صفحة المستند الرسمية</a>`;
    const kind = [x.type, x.number ? `رقم ${x.number}` : '', x.year ? `لسنة ${x.year}` : ''].filter(Boolean).join(' ');
    return `<li class="card" style="margin:0 0 .6rem;text-align:start">
  <p style="margin:0 0 .35rem"><strong>${esc(x.title)}</strong></p>
  <p class="small muted" style="margin:0 0 .35rem">${esc(kind)}</p>
  <p class="small" style="margin:0">التاريخ: ${date} · ${link} · <span class="chip">من الموقع الرسمي</span></p>
</li>`;
  }).join('\n');
  const today = String(last || '').slice(0, 10);
  const newToday = docs.filter((x) => String(x.first_seen || '').slice(0, 10) === today).length;
  const lastNew = docs.map((x) => String(x.first_seen || '').slice(0, 10)).filter(Boolean).sort().pop() || '';
  const srcRows = (data.sources || []).map((s) => {
    const st = s.status === 'ok' ? `تم السحب (${ar(s.fetched || 0)} مستند)` : s.status === 'blocked' ? 'الموقع رفض الطلب' : `خطأ: ${esc(s.error || '')}`;
    return `<li>${esc(s.label)}${s.type ? ` — <span class="small muted">${esc(s.type)}</span>` : ''} — ${esc(st)}</li>`;
  }).join('');
  return `<section class="card mt-1" id="daily-docs">
  <h2 class="mt-0">المستندات المنشورة</h2>
  <p class="small muted">يُحدَّث هذا الجدول تلقائياً كل يوم من المصادر الرسمية: ${esc(srcs.join(' — ') || 'لا مصدر')}. آخر تحديث: ${esc(arDate(last))}. العدد: ${ar(docs.length)} مستند${withFile.length ? ` (منها ${ar(withFile.length)} بملف)` : ''}.</p>
  <p class="small muted">${newToday ? `جديد اليوم: ${ar(newToday)} مستند.` : 'لا جديد اليوم: المصادر الرسمية لم تنشر مستنداً جديداً منذ آخر تشغيل.'}${lastNew ? ` آخر مستند أُضيف إلى السجل: ${esc(lastNew)}.` : ''}</p>
  ${srcRows ? `<ul class="small muted" style="margin:0 0 .6rem;padding-inline-start:1.1rem">${srcRows}</ul>` : ''}
  <p class="small muted">كل صف مقتبس حرفياً من الصفحة الرسمية، والرابط يفتح الملف على موقع الجهة نفسها. ما لم يُذكر له تاريخ يومي مكتوب معه أنه سنة إصدار فقط، وما لا تاريخ له «تاريخ غير محدد». لا يضيف النظام أي رقم أو حكم من عنده.</p>
  ${docs.length ? `<ul class="doc-list" style="list-style:none;padding:0;margin:0">${items}</ul>` : `<p class="muted">لا توجد مستندات منشورة لهذا القسم.</p>${data.pending ? `<p class="small muted">${esc(data.pending)}</p>` : ''}`}
  ${docs.length > 60 ? `<p class="small muted">يُعرض أول 60 مستنداً؛ السجل الكامل في data/departments/${esc(dept.id)}.json</p>` : ''}
</section>`;
}
for (const d of DEPTS) {
  const f = path.join(OUT, d.page, 'index.html');
  if (!fs.existsSync(f)) continue;
  let html = fs.readFileSync(f, 'utf8');
  html = html.replace(/<header class="site">[\s\S]*?<\/header>/, header);
  const start = html.indexOf('<h2>المستندات المنشورة</h2>');
  if (start !== -1) {
    const pEnd = html.indexOf('</p>', start);
    if (pEnd !== -1) {
      html = html.slice(0, start) + docsBlock(d).replace(/^<section[^>]*>/, '').replace(/<\/section>$/, '') + html.slice(pEnd + 4);
    }
  }
  fs.writeFileSync(f, html);
}
// other copied pages: nav only
for (const rel of ['glossary/index.html', 'calculators/index.html', 'supervision/index.html', 'cards/index.html']) {
  const f = path.join(OUT, rel);
  let html = fs.readFileSync(f, 'utf8');
  html = html.replace(/<header class="site">[\s\S]*?<\/header>/, header);
  fs.writeFileSync(f, html);
}
// departments index: nav + list with status
{
  const f = path.join(OUT, 'departments/index.html');
  let html = fs.readFileSync(f, 'utf8');
  html = html.replace(/<header class="site">[\s\S]*?<\/header>/, header);
  fs.writeFileSync(f, html);
}

// ---------- updates ----------
{
  const rows = DEPTS.map((d) => {
    const data = deptData[d.id];
    if (!data) return `<li><a href="${BASE}${d.page}/">${esc(d.name)}</a> — <span class="small muted">لم يُشغَّل مصدر رسمي بعد</span></li>`;
    const n = (data.documents || []).length;
    if (!n) {
      const why = data.pending ? esc(String(data.pending).slice(0, 180)) : 'لا يوجد مصدر عام متاح لهذا الباب';
      const srcs0 = data.sources || [];
      const anyOk = srcs0.some((x) => x.status === 'ok');
      const label = !srcs0.length
        ? 'بلا مصدر رسمي عام'
        : anyOk
          ? 'المصدر يعمل لكنه لم ينشر مستندات'
          : data.coverage === 'source_unreachable'
            ? 'المصدر موثّق لكن السحب الآلي متعذر من شبكة التشغيل'
            : 'المصدر محدد ولم يُسحب بعد';
      return `<li><a href="${BASE}${d.page}/">${esc(d.name)}</a> — <strong>${label}</strong> · <span class="small muted">${why}</span></li>`;
    }
    const okSrc = (data.sources || []).filter((x) => x.status === 'ok').length;
    const badSrc = (data.sources || []).length - okSrc;
    return `<li><a href="${BASE}${d.page}/">${esc(d.name)}</a> — ${ar(n)} مستنداً · <span class="small muted">${ar(okSrc)} مصدر يعمل${badSrc ? ` · ${ar(badSrc)} مصدر لم يستجب` : ''} · آخر تحديث ${esc(arDate(data.last_run || data.generated_at))}</span></li>`;
  }).join('\n');
  const body = `<h1>ما الجديد اليوم</h1>
<p class="small muted">كل باب يُحدَّث من مصدره الرسمي مرة كل يوم. هذا ملخص حالة كل باب، والتفاصيل في صفحته.</p>
<div class="card"><ul class="list-plain">${rows}</ul></div>
<p class="small muted">التشغيل اليومي على GitHub: <code>.github/workflows/daily.yml</code> — الساعة ٤ صباحاً UTC (٦ صباحاً بتوقيت القاهرة).</p>`;
  write('updates/index.html', page({ title: 'ما الجديد', body }));
}

// ---------- copy published files ----------
const fileDirs = [path.join(ROOT, 'content/files')];
const fileMap = {};
for (const dir of fileDirs) {
  if (!fs.existsSync(dir)) continue;
  for (const n of fs.readdirSync(dir)) fileMap[n] = path.join(dir, n);
}
fs.mkdirSync(path.join(OUT, 'content/files'), { recursive: true });
const copied = [];
for (const r of library.records) {
  if (pubOf(r) !== 'full' || !r.file) continue;
  const bn = path.basename(r.file);
  const src = fileMap[bn];
  if (!src) { console.log('MISSING FILE', bn); continue; }
  fs.copyFileSync(src, path.join(OUT, 'content/files', bn));
  copied.push(bn);
}
console.log('files copied:', copied.length, copied.join(','));

// ---------- manifest, 200.html, feed ----------
const pages = written.map((p) => ({ route: '/' + p.replace(/index\.html$/, ''), file: p }));
pages.push({ route: '/robots.txt', file: 'robots.txt' });
fs.writeFileSync(path.join(OUT, 'export-manifest.json'), JSON.stringify({ generated_at: new Date().toISOString(), base_path: BASE, pages }, null, 1));
fs.copyFileSync(path.join(OUT, 'index.html'), path.join(OUT, '200.html'));
fs.writeFileSync(path.join(OUT, 'feed.xml'), `<?xml version="1.0" encoding="utf-8"?>
<feed xmlns="http://www.w3.org/2005/Atom" xml:lang="ar">
  <title>${esc(SITE)} — المكتبة</title>
  <link href="https://tawjeeh-eg.surge.sh${BASE}"/>
  <id>urn:tawjeeh:library</id>
  <updated>${TODAY}T00:00:00Z</updated>
${library.records.slice(0, 20).map((r) => `  <entry><title>${esc(r.title)}</title><link href="https://tawjeeh-eg.surge.sh${BASE}library/${slugOf(r)}/"/><id>urn:tawjeeh:${slugOf(r)}</id><updated>${TODAY}T00:00:00Z</updated><summary>${esc(r.kind)} — ${esc(DATE[r.id].label)}</summary></entry>`).join('\n')}
</feed>
`);

// ---------- name audit ----------
const BLOCK = ['عبد القادر', 'همام', 'نصر عبد الحكيم', 'الشهيد النقيب', 'البدرشين', 'memo-amine', 'amine', 'مدير المدرسة فلان'];
const hits = [];
function walk(dir) {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) walk(p);
    else if (/\.(html|json|xml|txt)$/.test(e.name)) {
      const t = fs.readFileSync(p, 'utf8');
      for (const b of BLOCK) if (t.includes(b)) hits.push(`${path.relative(OUT, p)} :: ${b}`);
    }
  }
}
walk(OUT);
console.log('NAME AUDIT HITS:', hits.length ? hits.join('\n') : 'none');
console.log('pages written:', written.length);

// ---------- visitor counter (عداد الزوار) ----------
const COUNTER_SNIP = '<script src="https://tahmaamin333-crypto.github.io/site-counter/c.js" data-site="توجيه" defer></script>';
let counterPages = 0;
function addCounter(dir) {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) addCounter(p);
    else if (e.name.toLowerCase().endsWith('.html')) {
      let s = fs.readFileSync(p, 'utf8');
      if (s.includes('site-counter/c.js')) continue;
      const i = s.toLowerCase().lastIndexOf('</body>');
      s = i === -1 ? s + '\n' + COUNTER_SNIP + '\n' : s.slice(0, i) + COUNTER_SNIP + '\n' + s.slice(i);
      fs.writeFileSync(p, s, 'utf8');
      counterPages++;
    }
  }
}
try { addCounter(OUT); } catch (e) { console.log('counter skipped:', e.message); }
console.log('counter pages:', counterPages);
