#!/usr/bin/env node
// جمع المستندات الرسمية لكل باب من أبواب موقع التوجيه المالي والإداري.
// لا تبعيات خارجية. يعمل في GitHub Actions وفي الطرفية.
// الاستخدام: node automation/collect.mjs [department-id ...]
import fs from 'node:fs/promises';
import path from 'node:path';
import crypto from 'node:crypto';

const ROOT = process.cwd();
const CFG = JSON.parse(await fs.readFile(path.join(ROOT, 'automation/departments.json'), 'utf8'));
const D = CFG.defaults || {};
// خريطة المصادر الرسمية (data/source-map.json) هي المرجع الأول لمصادر كل باب.
// departments.json يبقى مرجع الأسماء والصفحات، ويُستخدم كمصدر احتياطي إن غابت الخريطة.
let SMAP = null;
try {
  SMAP = JSON.parse(await fs.readFile(path.join(ROOT, 'data/source-map.json'), 'utf8'));
} catch {}
const MAP_DEPT = (id) => (SMAP && SMAP.departments && SMAP.departments[id]) || null;
const UA = (process.env.TAWJEEH_UA || D.user_agent || 'TawjeehBot/1.0').replace(/[^\x20-\x7E]/g, '').trim() || 'TawjeehBot/1.0';
const DELAY_MS = Number(process.env.TAWJEEH_DELAY_MS || D.delay_ms || 2500);
const TIMEOUT_MS = Number(D.timeout_ms || 30000);
// مهلة قابلة للتعديل لكل مصدر على حدة (بعض مواقع الجهات بطيئة)
let CURRENT_TIMEOUT = TIMEOUT_MS;
const RETRIES = Number(D.retries ?? 2);
const HEAD_MAX = Number(D.head_check_max ?? 5);
const ROBOTS_ON = D.respect_robots !== false;

const DATA_DIR = path.join(ROOT, 'data', 'departments');
const LAST_RUN = path.join(ROOT, 'data', 'last-run.json');

const only = process.argv.slice(2).filter((a) => !a.startsWith('-'));
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// ---------- أدوات نصية ----------
const AR_DIGITS = { '٠': '0', '١': '1', '٢': '2', '٣': '3', '٤': '4', '٥': '5', '٦': '6', '٧': '7', '٨': '8', '٩': '9' };
const toAsciiDigits = (s) => String(s || '').replace(/[٠-٩]/g, (c) => AR_DIGITS[c]);
const stripTags = (s) => String(s || '').replace(/<[^>]*>/g, ' ');
const decode = (s) =>
  String(s || '')
    .replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&apos;/g, "'")
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&raquo;|&laquo;/g, '')
    .replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(Number(n)));
const clean = (s) => decode(stripTags(s)).replace(/\s+/g, ' ').trim();
const idOf = (s) => crypto.createHash('sha1').update(s).digest('hex').slice(0, 16);
const nowIso = () => new Date().toISOString();
const urlKey = (u) => {
  try {
    const x = new URL(u);
    return x.origin + x.pathname;
  } catch {
    return String(u || '');
  }
};

// ---------- robots.txt + معدّل الطلبات ----------
const robotsCache = new Map();
const lastHit = new Map();

async function robotsFor(url) {
  const u = new URL(url);
  if (robotsCache.has(u.origin)) return robotsCache.get(u.origin);
  const result = { allow: [], disallow: [], crawlDelayMs: 0, note: '' };
  try {
    const res = await fetch(`${u.origin}/robots.txt`, {
      headers: { 'user-agent': UA, accept: 'text/plain' },
      signal: AbortSignal.timeout(CURRENT_TIMEOUT),
      redirect: 'follow',
    });
    if (res.status === 200) {
      const txt = await res.text();
      if (!/<\s*html/i.test(txt)) {
        let applies = false;
        for (const raw of txt.split(/\r?\n/)) {
          const line = raw.replace(/#.*$/, '').trim();
          if (!line) continue;
          const [k, ...rest] = line.split(':');
          const key = k.trim().toLowerCase();
          const val = rest.join(':').trim();
          if (key === 'user-agent') {
            applies = val === '*' || /tawjeeh/i.test(val);
          } else if (applies && key === 'disallow') {
            if (val) result.disallow.push(val);
          } else if (applies && key === 'allow') {
            if (val) result.allow.push(val);
          } else if (applies && key === 'crawl-delay') {
            const n = Number(val);
            if (Number.isFinite(n)) result.crawlDelayMs = Math.max(result.crawlDelayMs, n * 1000);
          }
        }
        result.note = `robots.txt موجود (${res.status})`;
      } else {
        result.note = 'robots.txt غير موجود (أعاد صفحة HTML) — لا قيود معلنة';
      }
    } else {
      result.note = `robots.txt غير موجود (${res.status}) — لا قيود معلنة`;
    }
  } catch (e) {
    result.note = `تعذر قراءة robots.txt (${e.name}) — لا قيود معلنة`;
  }
  robotsCache.set(u.origin, result);
  return result;
}

function robotsAllows(robots, pathname) {
  if (!ROBOTS_ON) return true;
  const hit = (rule) => rule && pathname.startsWith(rule);
  const allowed = robots.allow.some((r) => hit(r) && (pathname.startsWith(r) || pathname === r));
  const blocked = robots.disallow.some((r) => hit(r));
  return allowed || !blocked;
}

class Blocked extends Error {}

async function politeFetch(url, { method = 'GET', accept = 'text/html,application/xhtml+xml' } = {}) {
  const u = new URL(url);
  const robots = await robotsFor(url);
  if (!robotsAllows(robots, u.pathname)) throw new Blocked(`robots.txt يمنع ${u.pathname}`);

  const wait = Math.max(0, (lastHit.get(u.origin) || 0) + Math.max(DELAY_MS, robots.crawlDelayMs) - Date.now());
  if (wait) await sleep(wait);
  lastHit.set(u.origin, Date.now());

  const res = await fetch(url, {
    method,
    headers: { 'user-agent': UA, accept, 'accept-language': 'ar,en;q=0.6' },
    signal: AbortSignal.timeout(TIMEOUT_MS),
    redirect: 'follow',
  });
  if (res.status === 403 || res.status === 429 || res.status === 503) {
    throw new Blocked(`الموقع رفض الطلب (${res.status}) — توقفنا ولم نُعد المحاولة`);
  }
  return res;
}

// ---------- جلب مع إعادة محاولة ----------
// الموقع الرسمي قد يتأخر أو يسقط مرة واحدة؛ نحاول مرتين قبل أن نعلن الخطأ.
async function politeFetchRetry(url, opts = {}, tries = RETRIES) {
  let lastErr;
  for (let i = 0; i < Math.max(1, tries); i++) {
    try {
      const res = await politeFetch(url, opts);
      if (res.status >= 500 && i + 1 < tries) {
        lastErr = new Error(`الموقع أعاد ${res.status}`);
        await sleep(1500 * (i + 1));
        continue;
      }
      return res;
    } catch (e) {
      if (e instanceof Blocked) throw e;
      lastErr = e;
      if (i + 1 < tries) await sleep(1500 * (i + 1));
    }
  }
  throw lastErr;
}

// كاش داخل التشغيل الواحد: نفس الصفحة قد يحتاجها أكثر من باب، فلا نطلبها من الموقع أكثر من مرة.
const htmlCache = new Map();
async function getHtml(url, tries = RETRIES) {
  if (htmlCache.has(url)) return { status: 200, text: htmlCache.get(url), cached: true };
  const res = await politeFetchRetry(url, {}, tries);
  if (!res.ok) return { status: res.status, text: '', cached: false };
  const text = await res.text();
  htmlCache.set(url, text);
  return { status: res.status, text, cached: false };
}

// ---------- محلّل عام لأي صفحة رسمية ----------
// يستخرج روابط الملفات (pdf/doc/docx/xls/xlsx/ppt/rar/zip) من الصفحة،
// ويأخذ العنوان من نص الرابط، فإن كان نصاً عاماً مثل «تحميل» أخذه من أقرب عنوان قبله.
const GENERIC_LINK_WORDS = /^(تحميل|هنا|اضغط|اضغط هنا|عرض|مشاهدة|فتح|فتح الملف|تنزيل|download|view|open|pdf|ملف)$/i;

function extractDocs(html, pageUrl) {
  const out = [];
  const seen = new Set();
  const re = /<(h[1-5])\b[^>]*>([\s\S]*?)<\/\1>|<a\b([^>]*)>([\s\S]*?)<\/a>/gi;
  let lastHeading = '';
  let m;
  while ((m = re.exec(html))) {
    if (m[1]) {
      const t = clean(m[2]);
      if (t) lastHeading = t;
      continue;
    }
    const attrs = m[3] || '';
    const hrefM = attrs.match(/href\s*=\s*"([^"]+)"/i) || attrs.match(/href\s*=\s*'([^']+)'/i);
    if (!hrefM) continue;
    const href = decode(hrefM[1]).trim();
    if (!/\.(pdf|docx?|xlsx?|pptx?|rar|zip)(\?|#|$)/i.test(href)) continue;
    let abs;
    try {
      abs = new URL(href, pageUrl).href;
    } catch {
      continue;
    }
    const key = urlKey(abs);
    if (seen.has(key)) continue;
    seen.add(key);
    let title = clean(m[4]);
    if (!title || title.length < 5 || GENERIC_LINK_WORDS.test(title)) {
      title = lastHeading || decodeURIComponent((abs.split('/').pop() || '').replace(/\.[a-z0-9]+$/i, ''));
    }
    const yearM = (abs.match(/(20\d{2})/) || [])[1] || (title.match(/(20\d{2})/) || [])[1] || '';
    out.push({ title, year: yearM, fileUrl: abs, key, linkKind: 'stable', sourcePage: pageUrl });
  }
  return out;
}

// جدول مستندات رسمي: العنوان في الخلية الأولى، السنة والرقم في خلايا منفصلة، والملف في رابط الصف.
function extractDocTable(html, pageUrl) {
  const out = [];
  const seen = new Set();
  for (const row of html.match(/<tr[\s\S]*?<\/tr>/gi) || []) {
    const cells = [...row.matchAll(/<td[^>]*>([\s\S]*?)<\/td>/gi)].map((m) => clean(m[1]));
    if (cells.length < 2) continue;
    const title = cells.find((c) => c.length >= 8 && !/^(الموضوع|تحميل|السنة|الرقم|م)$/.test(c));
    if (!title) continue;
    const linkM = row.match(/href\s*=\s*"([^"]+)"/i);
    let abs = null;
    if (linkM) {
      const href = decode(linkM[1]).trim();
      if (!/^javascript:/i.test(href) && !/^#/.test(href)) {
        try {
          abs = new URL(href.replace(/\s+/g, ''), pageUrl).href;
        } catch {
          abs = null;
        }
      }
    }
    const year = cells.find((c) => /^(?:19|20)\d{2}$/.test(c)) || '';
    const number = cells.find((c) => /^\d{1,5}$/.test(c) && c !== year) || '';
    const key = abs ? urlKey(abs) : `row:${title}|${year}|${number}`;
    if (seen.has(key)) continue;
    seen.add(key);
    out.push({ title, year, number, fileUrl: abs, key, linkKind: 'stable', sourcePage: abs || pageUrl });
  }
  return out;
}

function applyFilters(docs, src) {
  let list = docs;
  if (src.keywords && src.keywords.length) list = list.filter((d) => src.keywords.some((k) => (d.title + ' ' + (d.type || '')).includes(k)));
  if (src.exclude_keywords && src.exclude_keywords.length) list = list.filter((d) => !src.exclude_keywords.some((k) => d.title.includes(k)));
  return list;
}

async function collectPage(src, log) {
  const docs = [];
  const urls = Array.isArray(src.urls) ? src.urls : [src.url];
  const cap = Number(src.max_docs || 400);
  CURRENT_TIMEOUT = Number(src.timeout_ms || TIMEOUT_MS);
  let okCount = 0;
  let lastError = null;
  for (const u of urls) {
    let status;
    let html;
    try {
      const r = await getHtml(u);
      status = r.status;
      html = r.text;
    } catch (e) {
      lastError = e;
      log.push({ url: u, status: e instanceof Blocked ? 'blocked' : 'error', error: e.message });
      continue;
    }
    if (status !== 200) {
      lastError = new Error(`الموقع أعاد ${status}`);
      log.push({ url: u, status, note: 'توقفنا عند هذه الصفحة' });
      continue;
    }
    okCount++;
    const found = applyFilters(src.table_links ? extractDocTable(html, u) : extractDocs(html, u), src);
    log.push({ url: u, status, rows: found.length });
    for (const d of found) {
      if (docs.length >= cap) break;
      docs.push(d);
    }
    // بعض المواقع الرسمية تنشر القرارات كصفحات HTML بلا ملف.
    // عند تعريف entry_pattern نلتقط كل رابط يطابقه كسجل بعنوانه ورابط صفحته الرسمية.
    if (src.entry_pattern) {
      const pat = new RegExp(src.entry_pattern, 'i');
      const seenEntry = new Set(docs.map((d) => d.key));
      let entries = 0;
      for (const m of html.matchAll(/<a\b[^>]*href="([^"]+)"[^>]*>([\s\S]{0,400}?)<\/a>/gi)) {
        const href = decode(m[1]).replace(/\s+/g, '').trim();
        if (!pat.test(href)) continue;
        const text = clean(m[2]);
        if (!text || text.length < 12 || GENERIC_LINK_WORDS.test(text)) continue;
        let abs;
        try {
          abs = new URL(href, u).href;
        } catch {
          continue;
        }
        const key = abs; // صفحات القرارات تختلف بالمعرّف في الاستعلام، فالمفتاح هو الرابط كاملاً
        if (seenEntry.has(key)) continue;
        seenEntry.add(key);
        docs.push({
          title: text,
          year: (text.match(/(?:19|20)\d{2}/) || [''])[0],
          type: src.entry_type || 'قرار',
          fileUrl: null,
          key,
          linkKind: 'page',
          sourcePage: abs,
        });
        entries++;
        if (docs.length >= cap) break;
      }
      if (entries) log.push({ url: u, entries });
    }
  }
  if (!okCount) throw lastError || new Error('لم تُفتح أي صفحة من هذا المصدر');
  return docs;
}

// ---------- محلّل الهيئة العامة للخدمات الحكومية ----------
// صفحة: http://www.gags.gov.eg/Book/index/{section}?page=N
// صف: <tr><td>رقم</td><td>النوع</td><td>السنة</td><td>الموضوع</td><td><a href="...pdf">…</a></td></tr>
function parseGags(html, pageUrl) {
  const rows = html.match(/<tr[\s\S]*?<\/tr>/gi) || [];
  const out = [];
  for (const row of rows) {
    const tds = row.match(/<td[\s\S]*?<\/td>/gi) || [];
    if (tds.length < 4) continue;
    const cells = tds.map(clean);
    const [number, type, year, subject] = cells;
    if (!subject || subject.length < 6) continue;
    if (!/^\d{4}$/.test(toAsciiDigits(year))) continue;
    const linkMatch = row.match(/href="([^"]+)"/i);
    let fileUrl = linkMatch ? decode(linkMatch[1]) : null;
    if (fileUrl && !/^https?:/i.test(fileUrl)) fileUrl = new URL(fileUrl, pageUrl).href;
    out.push({
      number: toAsciiDigits(number),
      type,
      year: toAsciiDigits(year),
      title: subject,
      fileUrl,
      key: fileUrl ? urlKey(fileUrl) : `title:${subject}|${toAsciiDigits(year)}|${toAsciiDigits(number)}`,
      linkKind: 'temporary',
      sourcePage: pageUrl,
    });
  }
  return out;
}

async function collectGagsSection(src, log) {
  const docs = [];
  const maxPages = Number(src.max_pages || D.max_pages || 3);
  for (let page = 1; page <= maxPages; page++) {
    const url = `http://www.gags.gov.eg/Book/index/${src.section}` + (page > 1 ? `?page=${page}` : '');
    const { status, text: html } = await getHtml(url);
    if (status !== 200) {
      log.push({ url, status, note: 'توقفنا عند هذه الصفحة' });
      break;
    }
    const rows = parseGags(html, url);
    log.push({ url, status, rows: rows.length });
    if (!rows.length) break;
    for (const r of rows) {
      if (src.keywords && src.keywords.length) {
        const hay = r.title + ' ' + r.type;
        if (!src.keywords.some((k) => hay.includes(k))) continue;
      }
      docs.push(r);
    }
  }
  return docs;
}

// ---------- محلّل إصدارات وزارة المالية ----------
// صفحة تفصيلية فيها بطاقات: عنوان <p> ثم تاريخ YYYY-MM-DD ثم حجم ثم رابط media.mof.gov.eg/*.pdf
function parseMofDetail(html, pageUrl) {
  const out = [];
  const re = /<a[^>]+href="(https:\/\/media\.mof\.gov\.eg\/[^"]+?\.(?:pdf|PDF|rar|docx|xlsx))"/gi;
  let m;
  while ((m = re.exec(html))) {
    const before = html.slice(Math.max(0, m.index - 2600), m.index);
    const paras = [...before.matchAll(/<p[^>]*>([\s\S]{4,300}?)<\/p>/gi)].map((x) => clean(x[1])).filter((t) => t.length > 6);
    const title = paras.length ? paras[paras.length - 1] : '';
    const dates = [...before.matchAll(/\b(20\d{2})-(\d{2})-(\d{2})\b/g)].map((x) => x[0]);
    const sizes = [...before.matchAll(/([\d.]+)\s*(KB|MB)/g)].map((x) => `${x[1]} ${x[2]}`);
    if (!title) continue;
    const raw = decode(m[1]);
    const bare = urlKey(raw);
    out.push({
      title,
      year: dates.length ? dates[dates.length - 1].slice(0, 4) : '',
      dateIso: dates.length ? dates[dates.length - 1] : null,
      size: sizes.length ? sizes[sizes.length - 1] : '',
      fileUrl: /media\.mof\.gov\.eg/.test(bare) ? bare : raw,
      linkKind: 'stable',
      key: bare,
      sourcePage: pageUrl,
    });
  }
  // إزالة التكرار: نفس الرابط قد يظهر مرتين (رابط + رابط تحميل)
  const seen = new Set();
  return out.filter((d) => (seen.has(d.key) ? false : seen.add(d.key)));
}

async function collectMofReleases(src, log) {
  const listingUrl = src.url || `https://mof.gov.eg/ar/financial-data/releases/${src.path}`;
  const { status: listStatus, text: html } = await getHtml(listingUrl);
  if (listStatus !== 200) {
    log.push({ url: listingUrl, status: listStatus, note: 'توقفنا' });
    return [];
  }
  const detailUrls = [...new Set([...html.matchAll(/href="(\/ar\/financial-data\/releases\/[^"]*release-[0-9a-f]{16,})"/g)].map((m) => new URL(m[1], listingUrl).href))];
  log.push({ url: listingUrl, status: listStatus, detail_pages: detailUrls.length });
  const docs = [];
  const cap = Number(src.max_detail_pages || 6);
  let consecutiveFails = 0;
  for (const du of detailUrls.slice(0, cap)) {
    let dh;
    let dstatus;
    try {
      const r2 = await getHtml(du, 1);
      dh = r2.text;
      dstatus = r2.status;
    } catch (e) {
      consecutiveFails++;
      log.push({ url: du, status: 'error', error: e.message });
      if (consecutiveFails >= 3) {
        log.push({ note: 'توقفنا بعد ٣ صفحات تفاصيل متتالية بلا رد — الباقي يُترك للتشغيل التالي' });
        break;
      }
      continue;
    }
    consecutiveFails = 0;
    if (dstatus !== 200) {
      log.push({ url: du, status: dstatus });
      continue;
    }
    const found = parseMofDetail(dh, du);
    log.push({ url: du, status: dstatus, rows: found.length });
    for (const d of found) {
      if (src.keywords && src.keywords.length) {
        if (!src.keywords.some((k) => d.title.includes(k))) continue;
      }
      docs.push(d);
    }
  }
  return docs;
}

// ---------- دمج مع السجل السابق ----------
function merge(prev, incoming, ctx) {
  const byId = new Map((prev?.documents || []).map((d) => [d.id, d]));
  let added = 0;
  let refreshed = 0;
  for (const d of incoming) {
    const key = d.key || d.fileUrl || `${d.title}|${d.year}|${d.number || ''}`;
    const id = idOf(`${ctx.deptId}|${key}`);
    const old = byId.get(id);
    const base = {
      id,
      title: d.title,
      number: d.number || '',
      year: d.year || '',
      type: d.type || 'مستند',
      date_iso: d.dateIso || null,
      date_precision: d.dateIso ? 'day' : d.year ? 'year' : 'none',
      date_source: d.dateIso ? 'تاريخ الصفحة الرسمية' : d.year ? 'سنة الإصدار من الجدول الرسمي' : 'غير مذكور',
      size: d.size || '',
      file_url: d.fileUrl || null,
      has_file: Boolean(d.fileUrl),
      link_kind: d.linkKind || 'stable',
      source_name: ctx.sourceName,
      source_url: d.sourcePage,
      verified: true,
      verification_note: 'مقتبس حرفياً من صفحة رسمية؛ الرابط الرسمي مذكور معه',
      last_seen: ctx.now,
    };
    if (old) {
      byId.set(id, { ...old, ...base, first_seen: old.first_seen || ctx.now, status: 'current', link_ok: old.link_ok ?? null, link_checked_at: old.link_checked_at || null });
      refreshed++;
    } else {
      byId.set(id, { ...base, first_seen: ctx.now, status: 'current', is_new: true, link_ok: null, link_checked_at: null });
      added++;
    }
  }
  const seenIds = new Set(incoming.map((d) => idOf(`${ctx.deptId}|${d.key || d.fileUrl || `${d.title}|${d.year}|${d.number || ''}`}`)));
  for (const [id, d] of byId) {
    if (!seenIds.has(id) && d.status === 'current' && !d.pinned) byId.set(id, { ...d, status: 'not_in_latest_listing' });
  }
  const documents = [...byId.values()].sort((a, b) => {
    const y = Number(b.year || 0) - Number(a.year || 0);
    if (y) return y;
    return String(b.number || '').localeCompare(String(a.number || ''), 'ar', { numeric: true });
  });
  return { documents, added, refreshed };
}

// ---------- التشغيل ----------
await fs.mkdir(DATA_DIR, { recursive: true });
const runReport = { started_at: nowIso(), site: CFG.site?.name || '', departments: [] };

const list = CFG.departments.filter((d) => (only.length ? only.includes(d.id) : true));
console.log(`[tawjeeh] تشغيل ${list.length} باب — ${runReport.started_at}`);

for (const dept of list) {
  const file = path.join(DATA_DIR, `${dept.id}.json`);
  let prev = null;
  try {
    prev = JSON.parse(await fs.readFile(file, 'utf8'));
  } catch {}
  const mapped = MAP_DEPT(dept.id);
  const sources = mapped && Array.isArray(mapped.sources) && mapped.sources.length ? mapped.sources : dept.sources || [];
  const pendingNote = (mapped && mapped.note) || dept.pending || null;
  const coverage = (mapped && mapped.status) || (sources.length ? 'covered' : 'no_public_source');
  const entry = {
    id: dept.id,
    name: dept.name,
    sources: [],
    added: 0,
    total: prev?.documents?.length || 0,
    pending: pendingNote,
    coverage,
  };

  if (!sources.length) {
    console.log(`[tawjeeh] ${dept.id}: بلا مصدر (${pendingNote ? 'سبب موثق' : 'لا مصدر'})`);
    // نكتب سجلاً لكل باب حتى تظهر حالته صريحة على الموقع، ولا تبقى خانة فاضية بلا تفسير.
    if (prev?.documents?.length) {
      await fs.writeFile(file, JSON.stringify({ ...prev, last_run: nowIso(), pending: pendingNote, coverage }, null, 2));
    } else {
      const empty = {
        department: { id: dept.id, name: dept.name, page: dept.page },
        site: CFG.site?.name || '',
        generated_at: nowIso(),
        last_run: nowIso(),
        sources: [],
        pending: pendingNote,
        coverage,
        counts: { total: 0, with_file: 0 },
        documents: [],
      };
      await fs.writeFile(file, JSON.stringify(empty, null, 2));
    }
    runReport.departments.push(entry);
    continue;
  }

  const all = [];
  let src_archive_max = null;
  for (const src of sources) {
    const log = [];
    let docs = [];
    try {
      if (src.adapter === 'gags-section') docs = await collectGagsSection(src, log);
      else if (src.adapter === 'mof-releases') docs = await collectMofReleases(src, log);
      else if (src.adapter === 'page') docs = await collectPage(src, log);
      else throw new Error(`محوّل غير معروف: ${src.adapter}`);
      console.log(`[tawjeeh] ${dept.id} ← ${src.label || src.adapter}: ${docs.length} مستند`);
      if (src.archive_max != null) src_archive_max = src.archive_max;
    } catch (e) {
      console.log(`[tawjeeh] ${dept.id} ← ${src.label || src.adapter}: توقف (${e.message})`);
      entry.sources.push({ label: src.label || src.adapter, adapter: src.adapter, status: e instanceof Blocked ? 'blocked' : 'error', error: e.message, log });
      entry.blocked = true;
      continue;
    }
    entry.sources.push({
      label: src.label || src.adapter,
      adapter: src.adapter,
      type: src.type || '',
      url: src.url || (src.adapter === 'mof-releases' ? `https://mof.gov.eg/ar/financial-data/releases/${src.path}` : src.adapter === 'gags-section' ? `http://www.gags.gov.eg/Book/index/${src.section}` : (src.urls || []).join(' , ')),
      status: 'ok',
      fetched: docs.length,
      robots: [...robotsCache.values()].map((r) => r.note).slice(-1)[0] || '',
      log,
    });
    for (const d of docs) all.push({ ...d, _sourceName: src.label || src.adapter });
  }

  if (!all.length) {
    if (prev) {
      await fs.writeFile(file, JSON.stringify({ ...prev, last_run: nowIso(), pending: pendingNote, coverage, sources: entry.sources.map(({ log, ...x }) => x) }, null, 2));
    } else {
      // الباب له مصدر يعمل لكنه لم ينشر أي مستند: نكتب سجلاً يشرح ذلك بدل أن يظهر كأنه لم يُشغَّل.
      const empty = {
        department: { id: dept.id, name: dept.name, page: dept.page },
        site: CFG.site?.name || '',
        generated_at: nowIso(),
        last_run: nowIso(),
        sources: entry.sources.map(({ log, ...x }) => x),
        pending: pendingNote || 'المصدر الرسمي المربوط بهذا الباب استُدعي ولم يُرجع أي مستند في هذا التشغيل.',
        coverage,
        counts: { total: 0, with_file: 0 },
        documents: [],
      };
      await fs.writeFile(file, JSON.stringify(empty, null, 2));
    }
    runReport.departments.push(entry);
    continue;
  }

  const ctx = { deptId: dept.id, now: nowIso(), sourceName: all[0]._sourceName };
  const { documents, added } = merge(prev, all, ctx);

  // تنزيل نسخة من الملفات الجديدة (بعدد محدود) لتبقى متاحة بعد انتهاء صلاحية الرابط الرسمي
  const ARCHIVE_MAX = Number(src_archive_max ?? D.archive_max_per_run ?? 6);
  const ARCHIVE_BYTES = Number(D.archive_max_bytes ?? 8 * 1024 * 1024);
  let archivedNow = 0;
  let checked = 0;
  for (const d of documents) {
    if (d.status !== 'current' || !d.file_url || d.archived) continue;
    if (archivedNow < ARCHIVE_MAX && !/\.(rar|zip|7z)$/i.test(new URL(d.file_url).pathname)) {
      try {
        const r = await politeFetch(d.file_url, { accept: 'application/pdf,*/*' });
        if (r.ok) {
          const buf = Buffer.from(await r.arrayBuffer());
          if (buf.length && buf.length <= ARCHIVE_BYTES) {
            const ext = ((new URL(d.file_url).pathname.match(/\.([a-z0-9]{2,5})$/i) || [])[1] || 'pdf').toLowerCase();
            const rel = `docs/${dept.id}/${d.id}.${ext}`;
            await fs.mkdir(path.join(ROOT, 'docs', dept.id), { recursive: true });
            await fs.writeFile(path.join(ROOT, rel), buf);
            d.archived = true;
            d.archived_at = nowIso();
            d.local_path = rel;
            d.bytes = buf.length;
            d.size = `${Math.round(buf.length / 1024)} KB`;
            d.link_ok = true;
            d.link_checked_at = nowIso();
            archivedNow++;
            continue;
          }
        }
      } catch (e) {
        d.archive_error = e.message;
      }
    }
    // لم نؤرشف: نفحص الرابط مرة واحدة فقط للتأكد أنه يعمل
    if (checked < HEAD_MAX && !d.link_checked_at) {
      try {
        const r = await politeFetch(d.file_url, { method: 'HEAD', accept: '*/*' });
        d.link_ok = r.ok;
      } catch {
        d.link_ok = false;
      }
      d.link_checked_at = nowIso();
      checked++;
    }
  }
  entry.archived = archivedNow;

  const out = {
    department: { id: dept.id, name: dept.name, page: dept.page },
    site: CFG.site?.name || '',
    generated_at: nowIso(),
    last_run: nowIso(),
    sources: entry.sources.map(({ log, ...s }) => s),
    pending: pendingNote,
    coverage,
    counts: { total: documents.length, with_file: documents.filter((d) => d.has_file).length },
    documents: documents.map(({ is_new, ...d }) => d),
  };
  await fs.writeFile(file, JSON.stringify(out, null, 2));
  entry.added = added;
  entry.total = documents.length;
  console.log(`[tawjeeh] ${dept.id}: ${documents.length} مستند (جديد: ${added})`);
  runReport.departments.push(entry);
}

runReport.finished_at = nowIso();
await fs.writeFile(LAST_RUN, JSON.stringify(runReport, null, 2));
console.log('[tawjeeh] انتهى. التقرير: data/last-run.json');
