#!/usr/bin/env node
'use strict';
/*
  qa-shots.cjs — визуальная проверка страниц перед словом «готово».

  Запуск:
    node qa-shots.cjs <url> [ещё url или /путь] [--out dir] [--crawl N] [--widths 375,768,1024,1440]
  Установка в проекте (один раз):
    npm i -D playwright axe-core && npx playwright install chromium

  Что делает на каждой странице и ширине: горизонтальная прокрутка, ошибки консоли и
  запросов, axe-core (WCAG 2.0–2.2 A/AA), видимость фокуса с клавиатуры, размер целей
  касания (375/768), картинки, LCP/CLS/вес, анимации при prefers-reduced-motion, базовые
  мета-теги. Пишет <out>/report.md, <out>/report.json и <out>/shots/*.png.
  Код выхода 1, если есть блокеры; 2, если сам запуск не удался.

  Инструмент сам ничего никуда не отправляет. Страница грузит то, что в ней прописано;
  известные счётчики и сборщики ошибок блокируются, --offline блокирует всё чужое.
*/

const fs = require('fs');
const path = require('path');
const zlib = require('zlib');

const VERSION = '1.0.0';
const DEFAULT_WIDTHS = [375, 768, 1024, 1440];
const SEV_ORDER = ['blocker', 'major', 'minor', 'info'];
const SEV_RU = { blocker: 'Блокеры', major: 'Важно', minor: 'Мелочи', info: 'Для сведения' };

// Счётчики, пиксели и сборщики ошибок: их запросы не пропускаем, чтобы прогон проверки
// не засорял статистику и не слал ошибки страницы в чужие сервисы.
const TRACKER_HOSTS = [
  'google-analytics.com', 'analytics.google.com', 'googletagmanager.com', 'doubleclick.net',
  'googleadservices.com', 'cloudflareinsights.com', 'mc.yandex.ru', 'mc.yandex.com', 'mc.yandex.by',
  'mc.yandex.kz', 'mc.webvisor.org', 'connect.facebook.net', 'facebook.com/tr', 'hotjar.com', 'hotjar.io',
  'clarity.ms', 'plausible.io', 'cdn.segment.com', 'api.segment.io', 'mixpanel.com', 'amplitude.com',
  'posthog.com', 'sentry.io', 'ingest.sentry.io', 'bugsnag.com', 'logrocket.io', 'lr-ingest.io',
  'fullstory.com', 'top-fwz1.mail.ru', 'vk.com/rtrg', 'analytics.tiktok.com', 'snap.licdn.com',
  'bat.bing.com', 'stats.wp.com', 'umami.is', 'cdn.usefathom.com', 'static.ads-twitter.com',
];

// ---------------------------------------------------------------------------------------
// Аргументы

function fail(msg, code = 2) {
  process.stderr.write(`qa-shots: ${msg}\n`);
  process.exit(code);
}

const HELP = `qa-shots ${VERSION} — проверка страниц перед «готово»

node qa-shots.cjs <url> [url|/путь ...] [опции]
  /путь            дополнительная страница того же сайта, что и первый url
  --out DIR        папка отчёта (по умолчанию ./qa-report)
  --crawl N        добавить до N страниц того же сайта по ссылкам
  --widths LIST    ширины через запятую (по умолчанию 375,768,1024,1440; до 820 — телефон/планшет с тачем)
  --jobs N         сколько страниц проверять параллельно (по умолчанию 2)
  --tabs N         сколько остановок Tab проверять (по умолчанию 25)
  --max-shot-height PX  предел высоты снимка всей страницы (по умолчанию 12000)
  --timeout MS     ожидание загрузки страницы (по умолчанию 30000)
  --script-delay MS  придержать ответы со скриптами (по умолчанию 250): как в реальной сети,
                   страница успевает отрисоваться до JS, и сдвиги от JS видны в CLS; 0 — без задержки
  --dark           проверять в тёмной теме (prefers-color-scheme: dark)
  --overlay-scrollbars  на десктопных ширинах прятать полосу прокрутки (как в macOS с трекпадом);
                   по умолчанию она обычная, 15 px, и width: 100vw даёт прокрутку вбок, как в Windows
  --offline        блокировать все запросы к чужим адресам (не к проверяемым сайтам)
  --allow-trackers не блокировать счётчики и сборщики ошибок
  --no-axe         не запускать axe-core

Код выхода: 0 — блокеров нет, 1 — есть блокеры, 2 — проверка не запустилась.`;

function parseArgs(argv) {
  const o = {
    urls: [], out: 'qa-report', crawl: 0, widths: DEFAULT_WIDTHS.slice(), jobs: 2, tabs: 25,
    maxShot: 12000, timeout: 30000, dark: false, offline: false, blockTrackers: true, axe: true, scriptDelay: 250,
    overlayScrollbars: false,
  };
  const rel = [];
  for (let i = 0; i < argv.length; i++) {
    let a = argv[i];
    let v;
    const eq = a.startsWith('--') ? a.indexOf('=') : -1;
    if (eq > 0) { v = a.slice(eq + 1); a = a.slice(0, eq); }
    const val = () => {
      if (v !== undefined) return v;
      const n = argv[++i];
      if (n === undefined) fail(`нет значения для ${a}`);
      return n;
    };
    const int = (x, name) => {
      const n = parseInt(x, 10);
      if (!Number.isFinite(n) || n < 0) fail(`${name}: ожидалось число, получено «${x}»`);
      return n;
    };
    if (a === '-h' || a === '--help') { process.stdout.write(HELP + '\n'); process.exit(0); }
    else if (a === '--out' || a === '-o') o.out = val();
    else if (a === '--crawl') o.crawl = int(val(), a);
    else if (a === '--widths') {
      o.widths = String(val()).split(',').map(s => s.trim()).filter(Boolean).map(s => int(s, a));
      if (!o.widths.length || o.widths.some(w => w < 200 || w > 3840)) fail('--widths: ширины от 200 до 3840');
    }
    else if (a === '--jobs') o.jobs = Math.max(1, Math.min(6, int(val(), a)));
    else if (a === '--tabs') o.tabs = Math.max(1, int(val(), a));
    else if (a === '--max-shot-height') o.maxShot = Math.max(1000, int(val(), a));
    else if (a === '--timeout') o.timeout = Math.max(3000, int(val(), a));
    else if (a === '--script-delay') o.scriptDelay = Math.min(5000, int(val(), a));
    else if (a === '--dark') o.dark = true;
    else if (a === '--overlay-scrollbars') o.overlayScrollbars = true;
    else if (a === '--offline') o.offline = true;
    else if (a === '--allow-trackers') o.blockTrackers = false;
    else if (a === '--no-axe') o.axe = false;
    else if (a.startsWith('-')) fail(`неизвестная опция ${a}\n\n${HELP}`);
    else if (a.startsWith('/')) rel.push(a);
    else o.urls.push(normalizeUrl(a));
  }
  if (!o.urls.length) fail(`нужен хотя бы один адрес\n\n${HELP}`);
  for (const r of rel) o.urls.push(new URL(r, o.urls[0]).href);
  o.urls = Array.from(new Set(o.urls));
  return o;
}

function normalizeUrl(u) {
  if (/^https?:\/\//i.test(u)) return new URL(u).href;
  if (/^file:/i.test(u) || fs.existsSync(u)) {
    fail(`«${u}» — это файл. Откройте сайт через локальный сервер, например:\n` +
      `  python3 -m http.server 8080 --bind 127.0.0.1   и проверяйте http://127.0.0.1:8080/`);
  }
  return new URL('http://' + u).href;
}

// ---------------------------------------------------------------------------------------
// Зависимости: playwright и axe-core из node_modules проекта или рядом со скриптом

function loadPlaywright() {
  const paths = [process.cwd(), __dirname];
  for (const name of ['playwright', 'playwright-core', '@playwright/test']) {
    try { return require(require.resolve(name, { paths })); } catch (e) { /* next */ }
    try { return require(name); } catch (e) { /* next */ }
  }
  return fail('не найден playwright. Установите: npm i -D playwright axe-core && npx playwright install chromium');
}

function loadAxe() {
  const cands = [];
  if (process.env.AXE_PATH) cands.push(process.env.AXE_PATH);
  for (const p of [process.cwd(), __dirname]) {
    try { cands.push(require.resolve('axe-core/axe.min.js', { paths: [p] })); } catch (e) { /* next */ }
  }
  cands.push(path.join(__dirname, 'node_modules', 'axe-core', 'axe.min.js'));
  cands.push(path.join(__dirname, '..', 'node_modules', 'axe-core', 'axe.min.js'));
  for (const c of cands) {
    if (!c || !fs.existsSync(c)) continue;
    const src = fs.readFileSync(c, 'utf8');
    let ru = null;
    try { ru = JSON.parse(fs.readFileSync(path.join(path.dirname(c), 'locales', 'ru.json'), 'utf8')); } catch (e) { /* English */ }
    const m = src.match(/axe v(\d+\.\d+\.\d+)/);
    return { src, file: c, version: m ? m[1] : '?', ru };
  }
  return null;
}

// ---------------------------------------------------------------------------------------
// PNG: минимальный декодер для сравнения снимков (Chromium пишет 8-битные RGB/RGBA без interlace)

function decodePNG(buf) {
  let pos = 8;
  let width = 0, height = 0, depth = 0, ctype = 0;
  const idat = [];
  while (pos < buf.length) {
    const len = buf.readUInt32BE(pos);
    const type = buf.toString('ascii', pos + 4, pos + 8);
    const data = buf.subarray(pos + 8, pos + 8 + len);
    if (type === 'IHDR') {
      width = data.readUInt32BE(0); height = data.readUInt32BE(4); depth = data[8]; ctype = data[9];
      if (data[12] !== 0) throw new Error('interlaced PNG');
    } else if (type === 'IDAT') idat.push(data);
    else if (type === 'IEND') break;
    pos += 12 + len;
  }
  const bpp = { 0: 1, 2: 3, 4: 2, 6: 4 }[ctype];
  if (depth !== 8 || !bpp) throw new Error(`unsupported PNG ${depth}/${ctype}`);
  const raw = zlib.inflateSync(Buffer.concat(idat));
  const stride = width * bpp;
  const out = Buffer.alloc(height * stride);
  let prev = Buffer.alloc(stride);
  for (let y = 0; y < height; y++) {
    const f = raw[y * (stride + 1)];
    const line = raw.subarray(y * (stride + 1) + 1, (y + 1) * (stride + 1));
    const cur = out.subarray(y * stride, (y + 1) * stride);
    for (let x = 0; x < stride; x++) {
      const a = x >= bpp ? cur[x - bpp] : 0;
      const b = prev[x];
      const c = x >= bpp ? prev[x - bpp] : 0;
      let v = line[x];
      if (f === 1) v += a;
      else if (f === 2) v += b;
      else if (f === 3) v += (a + b) >> 1;
      else if (f === 4) {
        const p = a + b - c, pa = Math.abs(p - a), pb = Math.abs(p - b), pc = Math.abs(p - c);
        v += (pa <= pb && pa <= pc) ? a : (pb <= pc ? b : c);
      }
      cur[x] = v & 255;
    }
    prev = cur;
  }
  return { width, height, bpp, data: out };
}

function diffPNG(bufA, bufB, threshold = 40) {
  const a = decodePNG(bufA), b = decodePNG(bufB);
  if (a.width !== b.width || a.height !== b.height) return { changed: a.width * a.height, total: a.width * a.height, bbox: null };
  let changed = 0, minX = Infinity, minY = Infinity, maxX = -1, maxY = -1;
  for (let y = 0; y < a.height; y++) {
    for (let x = 0; x < a.width; x++) {
      const ia = (y * a.width + x) * a.bpp, ib = (y * b.width + x) * b.bpp;
      let d = 0;
      for (let k = 0; k < Math.min(3, a.bpp, b.bpp); k++) d += Math.abs(a.data[ia + k] - b.data[ib + k]);
      if (d > threshold) {
        changed++;
        if (x < minX) minX = x; if (x > maxX) maxX = x;
        if (y < minY) minY = y; if (y > maxY) maxY = y;
      }
    }
  }
  return { changed, total: a.width * a.height, bbox: changed ? { x: minX, y: minY, w: maxX - minX + 1, h: maxY - minY + 1 } : null };
}

// Сколько пикселей изменилось внутри заданных прямоугольников (каждый пиксель считается один раз)
function diffInRects(bufA, bufB, rects, threshold = 40) {
  const a = decodePNG(bufA), b = decodePNG(bufB);
  if (a.width !== b.width || a.height !== b.height) return 0;
  const seen = new Uint8Array(a.width * a.height);
  let changed = 0;
  for (const r of rects) {
    const x0 = Math.max(0, Math.floor(r.x)), y0 = Math.max(0, Math.floor(r.y));
    const x1 = Math.min(a.width, Math.ceil(r.x + r.w)), y1 = Math.min(a.height, Math.ceil(r.y + r.h));
    for (let y = y0; y < y1; y++) {
      for (let x = x0; x < x1; x++) {
        const p = y * a.width + x;
        if (seen[p]) continue;
        seen[p] = 1;
        const ia = p * a.bpp, ib = p * b.bpp;
        let d = 0;
        for (let k = 0; k < Math.min(3, a.bpp, b.bpp); k++) d += Math.abs(a.data[ia + k] - b.data[ib + k]);
        if (d > threshold) changed++;
      }
    }
  }
  return changed;
}

// Контраст по пикселям: A — участок как есть, B — тот же участок без текста (только фон).
// Буквы — пиксели, где A и B различаются. Если цвет текста сплошной, считаем его против настоящего
// фона под каждой буквой (худшие 5 %), если текст-градиент — сердцевину букв против фона (худшие 10 %).
async function pixelContrast(page, target) {
  const info = await page.evaluate(t => window.__qaLib.cxPrepare(t), target);
  try {
    if (!info) return null;
    await sleep(60);
    const clip = { x: Math.floor(info.x), y: Math.floor(info.y), width: Math.max(1, Math.floor(info.w)), height: Math.max(1, Math.floor(info.h)) };
    const A = await page.screenshot({ clip, timeout: 10000 });
    await page.evaluate(() => window.__qaLib.cxHide());
    const B = await page.screenshot({ clip, timeout: 10000 });
    return contrastFromShots(A, B, info);
  } finally {
    await page.evaluate(() => window.__qaLib.cxRestore()).catch(() => {});
  }
}

function contrastFromShots(bufA, bufB, info) {
  const a = decodePNG(bufA), b = decodePNG(bufB);
  if (a.width !== b.width || a.height !== b.height) return null;
  const lin = c => { c /= 255; return c <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4); };
  const lum = (r, g, bl) => 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(bl);
  const ratio = (x, y) => (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05);
  const glyph = [];
  for (let p = 0; p < a.width * a.height; p++) {
    const ia = p * a.bpp, ib = p * b.bpp;
    const d = Math.max(Math.abs(a.data[ia] - b.data[ib]), Math.abs(a.data[ia + 1] - b.data[ib + 1]), Math.abs(a.data[ia + 2] - b.data[ib + 2]));
    if (d > 24) glyph.push([d, ia, ib]);
  }
  if (glyph.length < 12) return null; // текста на снимке не нашлось
  const vals = [];
  const c = info.color;
  if (c) {
    for (const [, , ib] of glyph) {
      const R = b.data[ib], G = b.data[ib + 1], Bl = b.data[ib + 2];
      vals.push(ratio(lum(c[0] * c[3] + R * (1 - c[3]), c[1] * c[3] + G * (1 - c[3]), c[2] * c[3] + Bl * (1 - c[3])), lum(R, G, Bl)));
    }
  } else {
    glyph.sort((x, y) => y[0] - x[0]);
    for (const [, ia, ib] of glyph.slice(0, Math.max(12, Math.floor(glyph.length / 4)))) {
      vals.push(ratio(lum(a.data[ia], a.data[ia + 1], a.data[ia + 2]), lum(b.data[ib], b.data[ib + 1], b.data[ib + 2])));
    }
  }
  vals.sort((x, y) => x - y);
  const at = f => vals[Math.min(vals.length - 1, Math.floor(f * vals.length))];
  const worst = at(c ? 0.05 : 0.1);
  return { method: c ? 'color' : 'pixels', worst: +worst.toFixed(2), min: +vals[0].toFixed(2), median: +at(0.5).toFixed(2), need: info.need, ok: worst >= info.need, px: glyph.length };
}

// ---------------------------------------------------------------------------------------
// Код внутри страницы. Функции сериализуются через toString(), поэтому самодостаточны.

function initObservers() {
  if (window.top !== window || window.__qa) return;
  const q = window.__qa = { lcp: null, lcpEl: null, lcpUrl: null, shifts: [] };
  try {
    new PerformanceObserver(l => {
      for (const e of l.getEntries()) { q.lcp = e.startTime; q.lcpEl = e.element || null; q.lcpUrl = e.url || null; }
    }).observe({ type: 'largest-contentful-paint', buffered: true });
  } catch (e) { /* not supported */ }
  try {
    new PerformanceObserver(l => {
      for (const e of l.getEntries()) {
        // hadRecentInput не фильтруем: при эмуляции телефона (isMobile) Chromium ставит его и без
        // нажатий, а до замера CLS проверка ничего не нажимает (Tab идёт позже).
        q.shifts.push({ t: e.startTime, v: e.value, input: e.hadRecentInput, nodes: (e.sources || []).map(s => s.node && (s.node.nodeType === 1 ? s.node : s.node.parentElement)) });
      }
    }).observe({ type: 'layout-shift', buffered: true });
  } catch (e) { /* not supported */ }
}

function pageLib() {
  if (window.__qaLib) return;
  const esc = s => (window.CSS && CSS.escape) ? CSS.escape(s) : String(s).replace(/[^\w-]/g, '\\$&');
  const isUnique = s => { try { return document.querySelectorAll(s).length === 1; } catch (e) { return false; } };
  const text = (el, n) => String((el && (el.innerText || el.textContent)) || '').replace(/\s+/g, ' ').trim().slice(0, n || 50);
  const classes = el => Array.from(el.classList || [])
    .filter(c => c.length <= 40 && !/^(is-|has-|js-)/.test(c) && !/\d{5,}/.test(c))
    .slice(0, 2).map(c => '.' + esc(c)).join('');

  function sel(el) {
    try {
      if (!el || el.nodeType !== 1) return '';
      if (el === document.documentElement) return 'html';
      if (el === document.body) return 'body';
      const parts = [];
      let cur = el;
      while (cur && cur.nodeType === 1 && parts.length < 6) {
        if (cur.id && isUnique('#' + esc(cur.id))) { parts.unshift('#' + esc(cur.id)); break; }
        if (cur === document.body || cur === document.documentElement) { parts.unshift(cur.localName); break; }
        let p = cur.localName + classes(cur);
        const parent = cur.parentElement;
        if (parent) {
          const kids = Array.from(parent.children);
          const same = kids.filter(c => { try { return c.matches(p); } catch (e) { return false; } });
          if (same.length > 1) p += ':nth-of-type(' + (kids.filter(c => c.localName === cur.localName).indexOf(cur) + 1) + ')';
        }
        parts.unshift(p);
        if (isUnique(parts.join(' > '))) break;
        cur = parent;
      }
      let out = parts.join(' > ');
      if (!/[.#\[]/.test(out)) {
        // Читаемость: добавить ближайшего предка с id/классом, если путь из одних тегов
        let a = cur && cur.parentElement, hops = 0;
        while (a && a !== document.body && hops < 4) {
          const ap = a.id && isUnique('#' + esc(a.id)) ? '#' + esc(a.id) : (classes(a) ? a.localName + classes(a) : '');
          if (ap && isUnique(ap + ' ' + out)) { out = ap + ' ' + out; break; }
          a = a.parentElement; hops++;
        }
      }
      return out;
    } catch (e) { return (el && el.localName) || '?'; }
  }

  function isShown(el) {
    const r = el.getBoundingClientRect();
    if (r.width < 1 || r.height < 1) return false;
    if (el.checkVisibility) return el.checkVisibility({ opacityProperty: true, visibilityProperty: true });
    const cs = getComputedStyle(el);
    return cs.visibility !== 'hidden' && cs.opacity !== '0';
  }

  // ---------- 1. горизонтальное переполнение
  // Обрезает ли кто-то из предков элемент el (до root). overflow ≠ visible обрезает только тех,
  // чей содержащий блок — сам предок или что-то внутри него: absolute «проскакивает» обрезку
  // неспозиционированного предка, а всё внутри fixed на прокрутку документа не влияет.
  const containsPaint = cs => /paint|strict|content/.test(cs.contain || '');
  function cbForFixed(cs) {
    return cs.transform !== 'none' || cs.perspective !== 'none' || cs.filter !== 'none' ||
      (cs.backdropFilter && cs.backdropFilter !== 'none') || /paint|layout|strict|content/.test(cs.contain || '') ||
      /transform|perspective|filter/.test(cs.willChange || '') || (cs.containerType && cs.containerType !== 'normal');
  }
  const isTop = (a, root) => !a || a === root || a === document.body || a === document.documentElement;
  // a — содержащий блок (или его предок) для потомка: обрезает ли a или кто-то выше
  function clipsStatic(a, root, memo) {
    if (isTop(a, root)) return false;
    if (memo.has(a)) return memo.get(a);
    const cs = getComputedStyle(a);
    let r;
    if (containsPaint(cs) || cs.overflowX !== 'visible' || cs.position === 'fixed') r = true;
    else if (cs.position === 'absolute') r = clipsFor(a.parentElement, 'absolute', root, memo);
    else r = clipsStatic(a.parentElement, root, memo);
    memo.set(a, r);
    return r;
  }
  // для absolute/fixed: предки до содержащего блока не обрезают (кроме contain: paint)
  function clipsFor(a, need, root, memo) {
    for (; !isTop(a, root); a = a.parentElement) {
      const cs = getComputedStyle(a);
      if (containsPaint(cs) || (need === 'absolute' ? cs.position !== 'static' || cbForFixed(cs) : cbForFixed(cs))) return clipsStatic(a, root, memo);
    }
    return false;
  }
  function clippedAbove(el, root, memo) {
    const pos = getComputedStyle(el).position;
    return pos === 'absolute' || pos === 'fixed' ? clipsFor(el.parentElement, pos, root, memo) : clipsStatic(el.parentElement, root, memo);
  }
  // Кто торчит правее limit. root — корень обхода (документ или главный прокручиваемый блок).
  function offenders(limit, root) {
    root = root || document.body;
    if (!root) return [];
    const memo = new Map();
    const info = new Map();
    const boxOff = [];
    const sx = root === document.body ? window.scrollX : 0;
    for (const el of root.getElementsByTagName('*')) {
      if (el.namespaceURI === 'http://www.w3.org/2000/svg' && el.localName !== 'svg') continue;
      if (/^(script|style|template|noscript|link|meta)$/.test(el.localName)) continue;
      const cs = getComputedStyle(el);
      if (cs.display === 'none' || cs.position === 'fixed') continue;
      if (clippedAbove(el, root, memo)) continue;
      const r = el.getBoundingClientRect();
      if (r.width === 0 && r.height === 0) continue;
      const right = r.right + sx;
      let contentRight = right;
      if (cs.overflowX === 'visible' && el.clientWidth > 0 && el.scrollWidth > el.clientWidth + 1) {
        contentRight = r.left + sx + el.clientLeft + el.scrollWidth;
      }
      if (right > limit + 1) { boxOff.push(el); info.set(el, { kind: 'box', right, width: r.width }); }
      else if (contentRight > limit + 1) info.set(el, { kind: 'content', right: contentRight, width: r.width });
    }
    const out = [];
    for (const [el, d] of info) {
      if (d.kind === 'box') {
        const pd = el.parentElement && info.get(el.parentElement);
        if (pd && pd.kind === 'box' && pd.right >= d.right - 1) continue; // родитель торчит не меньше — причина в нём
      } else if (boxOff.some(b => b !== el && el.contains(b))) continue; // причина глубже, она уже в списке
      const t = text(el, 40);
      let depth = 0;
      for (let a = el; a && a !== root; a = a.parentElement) depth++;
      out.push({
        sel: sel(el), kind: d.kind, right: Math.round(d.right), width: Math.round(d.width), over: Math.round(d.right - limit),
        text: t, shown: isShown(el), depth,
        meaningful: !!t || el.matches('a,button,input,select,textarea,img,video,[role=button]') || !!el.querySelector('a,button,input,select,textarea,img,video'),
        decorative: !!el.closest('[aria-hidden="true"],[inert]') || getComputedStyle(el).pointerEvents === 'none',
      });
    }
    // Правее — раньше; при равенстве сначала сам торчащий блок, потом более глубокий
    out.sort((a, b) => b.right - a.right || (a.kind === 'box' ? 0 : 1) - (b.kind === 'box' ? 0 : 1) || b.depth - a.depth);
    return out.slice(0, 8);
  }

  // Главная прокрутка не у окна, а у блока на весь экран (оболочка приложения или body с overflow: auto):
  // если он ездит вбок, это та же горизонтальная прокрутка.
  function innerScroller() {
    const vw = document.documentElement.clientWidth, vh = window.innerHeight;
    const seen = new Set();
    for (const [fx, fy] of [[0.5, 0.5], [0.5, 0.3], [0.5, 0.75], [0.2, 0.5]]) {
      for (let a = document.elementFromPoint(vw * fx, vh * fy); a && a !== document.documentElement; a = a.parentElement) {
        if (seen.has(a)) break;
        seen.add(a);
        const cs = getComputedStyle(a);
        if (!/^(auto|scroll)$/.test(cs.overflowY) || !/^(auto|scroll)$/.test(cs.overflowX)) continue;
        if (a === document.body && getComputedStyle(document.documentElement).overflowX === 'visible') continue; // overflow body ушёл на окно
        // Карусель на весь экран вбок не считаем: главная область прокручивается и вниз (body — всегда главная)
        if (a.clientWidth < vw * 0.9 || a.clientHeight < vh * 0.6 || (a !== document.body && a.scrollHeight <= a.clientHeight + 1)) continue;
        if (a.scrollWidth > a.clientWidth + 1) {
          const r = a.getBoundingClientRect();
          return { el: a, sel: sel(a), sw: a.scrollWidth, cw: a.clientWidth, limit: r.left + a.clientLeft + a.clientWidth };
        }
      }
    }
    return null;
  }

  function overflow(mobile) {
    const de = document.documentElement, body = document.body;
    const se = document.scrollingElement || de;
    const vw = de.clientWidth;
    const hides = v => v === 'hidden' || v === 'clip';
    const rootX = getComputedStyle(de).overflowX;
    const bodyX = body ? getComputedStyle(body).overflowX : 'visible';
    // Что стоит у самого окна: значение html, а если там visible — значение body (оно переходит на окно).
    // hidden/clip у окна значит: колесом и пальцем вбок не прокрутить, лишнее просто отрезано.
    const viewX = rootX !== 'visible' ? rootX : bodyX;
    const sw = se.scrollWidth;
    // Обычная (не накладная) полоса прокрутки окна. В эмуляции телефона innerWidth растёт вместе с
    // переполнением, поэтому там полосу не считаем: на телефонах она всегда накладная.
    const sbw = mobile ? 0 : Math.max(0, window.innerWidth - vw);
    const res = { vw, sw, innerWidth: window.innerWidth, sbw, rootX, bodyX, viewX, real: sw > vw + 1 && !hides(viewX), offenders: [], hidden: null, inner: null };
    if (res.real) res.offenders = offenders(vw);
    else {
      const inner = innerScroller();
      if (inner) {
        res.real = true;
        res.inner = { sel: inner.sel, sw: inner.sw, cw: inner.cw };
        res.offenders = offenders(inner.limit, inner.el);
      }
    }
    if (!res.real && (hides(rootX) || hides(bodyX))) {
      // Временно снимаем overflow с html/body (через CSSOM, это не мешает CSP) и меряем, что скрыто.
      const saved = [de.style.cssText, body ? body.style.cssText : ''];
      de.style.setProperty('overflow', 'visible', 'important');
      if (body) body.style.setProperty('overflow', 'visible', 'important');
      const sw2 = se.scrollWidth;
      const offs = sw2 > vw + 1 ? offenders(vw) : [];
      de.style.cssText = saved[0];
      if (body) body.style.cssText = saved[1];
      if (offs.length) res.hidden = { sw: sw2, offenders: offs };
    }
    return res;
  }

  // ---------- 5. цели касания
  function targets() {
    const vw = document.documentElement.clientWidth;
    const SEL = 'a[href],button,input:not([type=hidden]),select,textarea,summary,[role=button],[role=link],[role=checkbox],' +
      '[role=radio],[role=switch],[role=tab],[role=menuitem],[role=option],[tabindex]:not([tabindex="-1"])';
    const list = [];
    const seen = new Set();
    const blockLen = new Map();
    for (let el of Array.from(document.querySelectorAll(SEL))) {
      if (el.disabled || el.closest('[inert],[aria-hidden="true"]')) continue;
      // Скрытый настоящий чекбокс/радио с подписью: целью служит подпись
      if (/^(checkbox|radio)$/.test(el.type || '') && el.labels && el.labels.length && !isShown(el)) el = el.labels[0];
      if (seen.has(el)) continue;
      seen.add(el);
      const r = el.getBoundingClientRect();
      if (r.width <= 2 || r.height <= 2) continue;      // визуально скрытые (sr-only) и пустые
      if (!isShown(el)) continue;
      if (r.right <= 0 || r.left >= vw) continue;         // за краем (выезжающее меню)
      if (clippedAway(el, r, true)) continue;             // срезан родителем (свёрнутый аккордеон, скрытый слайд)
      if (r.bottom + window.scrollY <= 0) continue;      // спрятана над страницей (ссылка «к содержимому»)
      const rect = { l: r.left, t: r.top + window.scrollY, r: r.right, b: r.bottom + window.scrollY };
      if (/^(checkbox|radio)$/.test(el.type || '') && el.labels) {
        for (const lb of el.labels) {
          const q = lb.getBoundingClientRect();
          if (q.width > 0 && q.height > 0) {
            rect.l = Math.min(rect.l, q.left); rect.r = Math.max(rect.r, q.right);
            rect.t = Math.min(rect.t, q.top + window.scrollY); rect.b = Math.max(rect.b, q.bottom + window.scrollY);
          }
        }
      }
      let inline = false;
      if (getComputedStyle(el).display === 'inline') {
        let blk = el.parentElement;
        while (blk && getComputedStyle(blk).display === 'inline') blk = blk.parentElement;
        if (blk && !blockLen.has(blk)) blockLen.set(blk, text(blk, 100000).length);
        const all = blk ? blockLen.get(blk) : 0;
        if (all - text(el, 100000).length >= 8) inline = true; // ссылка внутри предложения — исключение WCAG 2.5.8
      }
      list.push({ el, rect, w: rect.r - rect.l, h: rect.b - rect.t, inline });
    }
    const undersized = t => !t.inline && (t.w < 24 || t.h < 24);
    const viol = [], advice = [];
    for (const t of list) {
      if (t.inline) continue;
      if (undersized(t)) {
        const cx = (t.rect.l + t.rect.r) / 2, cy = (t.rect.t + t.rect.b) / 2;
        let ok = true, near = null;
        for (const o of list) {
          if (o === t || o.el.contains(t.el) || t.el.contains(o.el)) continue;
          const dx = Math.max(o.rect.l - cx, 0, cx - o.rect.r), dy = Math.max(o.rect.t - cy, 0, cy - o.rect.b);
          if (Math.hypot(dx, dy) < 12) { ok = false; near = o; break; }
          if (undersized(o)) {
            const ox = (o.rect.l + o.rect.r) / 2, oy = (o.rect.t + o.rect.b) / 2;
            if (Math.hypot(ox - cx, oy - cy) < 24) { ok = false; near = o; break; }
          }
        }
        const item = { sel: sel(t.el), w: Math.round(t.w), h: Math.round(t.h), text: text(t.el, 30) || t.el.getAttribute('aria-label') || '', near: near ? sel(near.el) : null };
        if (!ok) viol.push(item); else advice.push(item);
      } else if (t.w < 44 || t.h < 44) {
        advice.push({ sel: sel(t.el), w: Math.round(t.w), h: Math.round(t.h), text: text(t.el, 30) || t.el.getAttribute('aria-label') || '' });
      }
    }
    advice.sort((a, b) => Math.min(a.w, a.h) - Math.min(b.w, b.h));
    return { count: list.length, inlineSkipped: list.filter(t => t.inline).length, viol, advice: advice.slice(0, 12), adviceCount: advice.length };
  }

  // ---------- 6. картинки
  function images() {
    const out = [];
    for (const img of Array.from(document.images)) {
      const cs = getComputedStyle(img);
      if (cs.display === 'none') continue;
      const src = img.currentSrc || img.src || '';
      if (!src) continue;
      const r = img.getBoundingClientRect();
      const hasW = img.hasAttribute('width'), hasH = img.hasAttribute('height');
      let sized = hasW && hasH, how = sized ? 'attrs' : '';
      if (!sized && cs.aspectRatio && cs.aspectRatio !== 'auto') { sized = true; how = 'aspect-ratio'; }
      if (!sized && (cs.position === 'absolute' || cs.position === 'fixed')) { sized = true; how = 'out-of-flow'; }
      if (!sized && img.parentElement) {
        // Пробник: та же картинка без источника. Если CSS сам задаёт высоту — сдвига не будет.
        // Внутри <picture> копируем и сам picture, но без <source>: так ничего не грузится, а CSS тот же.
        try {
          const pic = img.parentElement.localName === 'picture' ? img.parentElement : null;
          const probe = img.cloneNode(false);
          ['src', 'srcset', 'sizes', 'id', 'loading'].forEach(a => probe.removeAttribute(a));
          probe.alt = '';
          let holder = probe;
          if (pic) { holder = pic.cloneNode(false); holder.removeAttribute('id'); holder.appendChild(probe); }
          holder.style.setProperty('visibility', 'hidden', 'important');
          const host = pic || img;
          if (host.parentElement) {
            host.parentElement.insertBefore(holder, host.nextSibling);
            const pr = probe.getBoundingClientRect();
            holder.remove();
            if (pr.height >= 2 && Math.abs(pr.height - r.height) <= 2) { sized = true; how = 'css-size'; }
          }
        } catch (e) { /* ignore */ }
      }
      out.push({
        sel: sel(img), src, hasW, hasH, sized, how, loading: img.loading || '', complete: img.complete,
        nw: img.naturalWidth, nh: img.naturalHeight, w: Math.round(r.width), h: Math.round(r.height),
        shown: r.width > 0 && r.height > 0 && isShown(img),
        svg: /\.svg(\?|#|$)/i.test(src) || /^data:image\/svg/i.test(src),
      });
    }
    return out;
  }

  // ---------- первый экран закрыт фиксированным блоком (плашка cookie, всплывающее окно, прелоадер)
  // Точка считается закрытой, если сверху fixed/sticky-блок, а под ним есть содержимое страницы.
  // Фон с z-index: -1 и слои с pointer-events: none сюда не попадают.
  function cover() {
    const vw = document.documentElement.clientWidth, vh = window.innerHeight;
    const N = 12, M = 24;
    const counts = new Map();
    const fixedOf = el => {
      for (let n = el; n && n !== document.body && n !== document.documentElement; n = n.parentElement) {
        const p = getComputedStyle(n).position;
        if (p === 'fixed' || p === 'sticky') return n;
      }
      return null;
    };
    for (let i = 0; i < N; i++) {
      for (let j = 0; j < M; j++) {
        const hits = document.elementsFromPoint((i + 0.5) * vw / N, (j + 0.5) * vh / M);
        const F = hits.length ? fixedOf(hits[0]) : null;
        if (!F) continue;
        if (hits.slice(1).some(h => h !== document.body && h !== document.documentElement && !F.contains(h) && !h.contains(F))) {
          counts.set(F, (counts.get(F) || 0) + 1);
        }
      }
    }
    let best = null;
    for (const [F, c] of counts) if (!best || c > best.c) best = { F, c };
    if (!best) return null;
    const r = best.F.getBoundingClientRect();
    return { sel: sel(best.F), share: +(best.c / (N * M)).toFixed(3), text: text(best.F, 60), y: Math.round(r.top), h: Math.round(r.height) };
  }

  // ---------- 9. база
  function basics() {
    const q = s => document.querySelector(s);
    const attr = (s, a) => { const e = q(s); return e ? e.getAttribute(a) : null; };
    const icon = q('link[rel~="icon"]');
    return {
      lang: document.documentElement.getAttribute('lang'), title: document.title || '',
      description: attr('meta[name="description"]', 'content'), viewport: attr('meta[name="viewport"]', 'content'),
      favicon: icon ? icon.href : null, ogImage: attr('meta[property="og:image"]', 'content'),
      ogTitle: attr('meta[property="og:title"]', 'content'), canonical: attr('link[rel="canonical"]', 'href'),
      h1: document.querySelectorAll('h1').length, origin: location.origin,
    };
  }

  // ---------- 7. скорость
  function perf() {
    const q = window.__qa || { shifts: [] };
    const nav = performance.getEntriesByType('navigation')[0];
    const shifts = (q.shifts || []).slice().sort((a, b) => a.t - b.t);
    let cls = 0, win = 0, start = -1, last = -1;
    for (const s of shifts) {
      if (start < 0 || s.t - last > 1000 || s.t - start > 5000) { win = 0; start = s.t; }
      win += s.v; last = s.t;
      if (win > cls) cls = win;
    }
    const top = shifts.slice().sort((a, b) => b.v - a.v).slice(0, 3)
      .map(s => ({ v: +s.v.toFixed(4), t: Math.round(s.t), src: (s.nodes || []).filter(Boolean).map(sel).filter(Boolean).slice(0, 2) }));
    return {
      lcp: q.lcp != null ? Math.round(q.lcp) : null, lcpEl: q.lcpEl ? sel(q.lcpEl) : null, lcpUrl: q.lcpUrl || null,
      cls: +cls.toFixed(4), shifts: top,
      dcl: nav ? Math.round(nav.domContentLoadedEventEnd) : null, load: nav ? Math.round(nav.loadEventEnd) : null,
    };
  }

  // ---------- 4. фокус
  const FPROPS = ['outline-style', 'outline-width', 'outline-color', 'outline-offset', 'box-shadow', 'border-top-color',
    'border-right-color', 'border-bottom-color', 'border-left-color', 'border-top-width', 'border-right-width',
    'border-bottom-width', 'border-left-width', 'background-color', 'background-image', 'color', 'text-decoration-line',
    'text-decoration-color', 'text-decoration-thickness', 'text-underline-offset', 'transform', 'opacity', 'filter',
    'scale', 'translate', 'fill', 'stroke'];
  const clear = c => !c || c === 'transparent' || /^rgba\([^)]*,\s*0(\.0+)?\)$/.test(c.trim());
  function propVal(cs, p) {
    const v = cs.getPropertyValue(p);
    if (p.startsWith('outline-') && (cs.getPropertyValue('outline-style') === 'none' || parseFloat(cs.getPropertyValue('outline-width')) === 0 || clear(cs.getPropertyValue('outline-color')))) return 'none';
    if (p === 'box-shadow' && v !== 'none') {
      const parts = v.split(/,(?![^(]*\))/).map(x => x.trim());
      if (parts.every(x => { const m = x.match(/^(rgba?\([^)]*\)|transparent)/); return m && clear(m[1]); })) return 'none';
    }
    return v;
  }
  function styleKey(e) {
    const cs = getComputedStyle(e);
    let s = FPROPS.map(p => propVal(cs, p)).join('|');
    for (const pe of ['::before', '::after']) {
      const c = getComputedStyle(e, pe);
      const content = c.getPropertyValue('content');
      s += '||' + content + (content && content !== 'none' && content !== 'normal' ? '|' + FPROPS.map(p => propVal(c, p)).join('|') : '');
    }
    return s;
  }
  function group(el) {
    const g = [el];
    let p = el.parentElement;
    for (let i = 0; i < 2 && p && p !== document.body; i++, p = p.parentElement) g.push(p);
    if (el.previousElementSibling) g.push(el.previousElementSibling);
    if (el.nextElementSibling) g.push(el.nextElementSibling);
    for (const c of Array.from(el.querySelectorAll('*')).slice(0, 12)) g.push(c);
    return g;
  }
  const snapGroup = el => group(el).map(styleKey);
  function finishTransitions() {
    for (const a of document.getAnimations()) {
      try { if (window.CSSTransition && a instanceof CSSTransition) a.finish(); } catch (e) { /* ignore */ }
    }
  }
  function deepActive() {
    let a = document.activeElement;
    while (a && a.shadowRoot && a.shadowRoot.activeElement) a = a.shadowRoot.activeElement;
    return a;
  }
  function focusBaseline() {
    finishTransitions();
    const base = new Map();
    const SEL = 'a[href],button,input,select,textarea,summary,iframe,[tabindex],[contenteditable=""],[contenteditable="true"],audio[controls],video[controls]';
    for (const el of document.querySelectorAll(SEL)) base.set(el, snapGroup(el));
    window.__qaFocusBase = base;
    // Где стоят блоки с overflow: hidden до Tab: если фокус их прокрутит, значит, ушёл в спрятанное
    const sb = new Map();
    for (const el of document.querySelectorAll('body *')) {
      const cs = getComputedStyle(el);
      if (cs.overflowX === 'hidden' || cs.overflowY === 'hidden') sb.set(el, [el.scrollLeft, el.scrollTop]);
    }
    window.__qaScrollBase = sb;
    window.__qaWinX = window.scrollX;
    return base.size;
  }
  // Сколько элемента реально видно: пересечение с обрезкой предков (overflow, contain: paint) и с экраном
  function visiblePart(el, r, ignoreViewport) {
    let x1 = r.left, y1 = r.top, x2 = r.right, y2 = r.bottom;
    let need = getComputedStyle(el).position;
    if (need !== 'absolute' && need !== 'fixed') need = '';
    for (let a = el.parentElement; a && a !== document.body && a !== document.documentElement; a = a.parentElement) {
      const cs = getComputedStyle(a);
      const paint = containsPaint(cs);
      const isCB = paint || (need === 'absolute' ? cs.position !== 'static' || cbForFixed(cs) : need === 'fixed' ? cbForFixed(cs) : true);
      if (!isCB) continue;
      if (cs.display !== 'inline' && cs.display !== 'contents') {
        const cx = paint || cs.overflowX !== 'visible', cy = paint || cs.overflowY !== 'visible';
        if (cx || cy) {
          const q = a.getBoundingClientRect();
          const l = q.left + a.clientLeft, t = q.top + a.clientTop;
          if (cx) { x1 = Math.max(x1, l); x2 = Math.min(x2, l + a.clientWidth); }
          if (cy) { y1 = Math.max(y1, t); y2 = Math.min(y2, t + a.clientHeight); }
        }
      }
      if (cs.position === 'fixed') break;
      need = cs.position === 'absolute' ? 'absolute' : cs.position === 'fixed' ? 'fixed' : '';
    }
    const vw = ignoreViewport ? Infinity : document.documentElement.clientWidth, vh = ignoreViewport ? Infinity : window.innerHeight;
    const w = Math.max(0, Math.min(x2, vw) - Math.max(x1, ignoreViewport ? -Infinity : 0)), h = Math.max(0, Math.min(y2, vh) - Math.max(y1, ignoreViewport ? -Infinity : 0));
    return { w, h, fx: w / Math.max(1, Math.min(r.width, vw)), fy: h / Math.max(1, Math.min(r.height, vh)) };
  }
  function clippedAway(el, r, ignoreViewport) {
    const vp = visiblePart(el, r, ignoreViewport);
    return vp.w < 3 || vp.h < 3 || vp.fx < 0.2 || vp.fy < 0.2;
  }
  // Фокус прокрутил блок с overflow: hidden (или окно при html { overflow-x: hidden }) — вернуть как было
  function forcedScroll(el) {
    const sb = window.__qaScrollBase || new Map();
    const vw = document.documentElement.clientWidth;
    for (let a = el.parentElement; a && a !== document.documentElement; a = a.parentElement) {
      if (a === document.body) continue;
      const cs = getComputedStyle(a);
      if (cs.overflowX !== 'hidden' && cs.overflowY !== 'hidden') continue;
      const b = sb.get(a) || [0, 0];
      const dx = Math.round(a.scrollLeft - b[0]), dy = Math.round(a.scrollTop - b[1]);
      if (Math.abs(dx) >= 4 || Math.abs(dy) >= 4) {
        const ar = a.getBoundingClientRect();
        // Даже после прокрутки не видно (свёрнутый блок высотой 0) — это хуже, чем просто сдвиг
        const invisible = clippedAway(el, el.getBoundingClientRect());
        a.scrollLeft = b[0]; a.scrollTop = b[1];
        return { box: sel(a), dx, dy, wide: ar.width >= vw * 0.9, invisible };
      }
    }
    const de = document.documentElement;
    const rootX = getComputedStyle(de).overflowX, viewX = rootX !== 'visible' ? rootX : getComputedStyle(document.body).overflowX;
    const dx = Math.round(window.scrollX - (window.__qaWinX || 0));
    if ((viewX === 'hidden' || viewX === 'clip') && Math.abs(dx) >= 4) {
      window.scrollTo({ left: window.__qaWinX || 0, top: window.scrollY, behavior: 'instant' });
      return { box: 'html', dx, dy: 0, wide: true };
    }
    return null;
  }
  // Где искать рамку фокуса на снимке всего экрана: сам элемент и небольшие предки и соседи
  function focusContextRects() {
    const el = window.__qaFocusEl;
    if (!el || !el.isConnected) return [];
    const vw = document.documentElement.clientWidth, vh = window.innerHeight;
    const rects = [];
    const add = (r, pad) => { if (r.width > 0 && r.height > 0) rects.push({ x: r.left - pad, y: r.top - pad, w: r.width + pad * 2, h: r.height + pad * 2 }); };
    add(el.getBoundingClientRect(), 12);
    let a = el.parentElement;
    for (let i = 0; i < 8 && a && a !== document.body && a !== document.documentElement; i++, a = a.parentElement) {
      const r = a.getBoundingClientRect();
      if (r.width * r.height > vw * vh * 0.4) break;
      add(r, 8);
    }
    for (const s of [el.previousElementSibling, el.nextElementSibling]) {
      if (!s) continue;
      const r = s.getBoundingClientRect();
      if (r.width * r.height <= vw * vh * 0.4) add(r, 4);
    }
    return rects;
  }
  function focusProbe() {
    const el = deepActive();
    if (!el || el === document.body || el === document.documentElement) return { none: true };
    window.__qaFocusEl = el;
    finishTransitions();
    const forced = forcedScroll(el);
    const now = snapGroup(el);
    window.__qaFocusNow = now;
    const base = window.__qaFocusBase && window.__qaFocusBase.get(el);
    const changed = base && base.length === now.length ? now.some((s, i) => s !== base[i]) : null;
    let r = el.getBoundingClientRect();
    const vw = document.documentElement.clientWidth, vh = window.innerHeight;
    const within = q => q.right > 0 && q.bottom > 0 && q.left < vw && q.top < vh;
    let inView = within(r);
    let shown = r.width >= 2 && r.height >= 2 && isShown(el) && inView;
    let clipped = false;
    if (shown && !forced && clippedAway(el, r)) { shown = false; clipped = true; } // внутри свёрнутого блока: элемент «есть», но его не видно
    let proxy = null;
    if (!shown && !clipped && /^(input|select|textarea)$/.test(el.localName)) {
      // Свой чекбокс/радио/файл: сам input спрятан, фокус рисуют на подписи или соседнем элементе
      const cands = [].concat(Array.from(el.labels || []), [el.nextElementSibling, el.previousElementSibling, el.parentElement]);
      for (const c of cands) {
        if (!c || c === document.body) continue;
        const cr = c.getBoundingClientRect();
        if (cr.width >= 2 && cr.height >= 2 && cr.width * cr.height < 200000 && isShown(c) && within(cr)) { proxy = c; break; }
      }
      if (proxy) { r = proxy.getBoundingClientRect(); inView = true; shown = true; }
    }
    let coveredBy = null, coveredBottom = false;
    if (shown && el.localName !== 'iframe') {
      const pts = [[0.5, 0.5], [0.15, 0.2], [0.85, 0.2], [0.15, 0.8], [0.85, 0.8]];
      let covered = 0, by = null;
      for (const [fx, fy] of pts) {
        const x = Math.min(Math.max(r.left + r.width * fx, 0), vw - 1), y = Math.min(Math.max(r.top + r.height * fy, 0), vh - 1);
        const top = document.elementFromPoint(x, y);
        if (top && top !== el && !el.contains(top) && !top.contains(el) && !(proxy && (proxy === top || proxy.contains(top) || top.contains(proxy)))) {
          let n = top, sticky = false;
          while (n && n !== document.body) { const p = getComputedStyle(n).position; if (p === 'fixed' || p === 'sticky') { sticky = true; break; } n = n.parentElement; }
          if (sticky) { covered++; by = n; }
        }
      }
      if (covered === pts.length) { coveredBy = sel(by); coveredBottom = by.getBoundingClientRect().top > vh / 2; }
    }
    return {
      sel: sel(el), tag: el.localName, text: text(el, 40) || el.getAttribute('aria-label') || '',
      rect: { x: r.left, y: r.top, w: r.width, h: r.height }, changed, shown, inView, coveredBy, coveredBottom, iframe: el.localName === 'iframe',
      proxy: proxy ? sel(proxy) : null, forced, clipped,
    };
  }
  function focusBlur(compare) {
    const el = window.__qaFocusEl;
    if (!el) return null;
    el.blur();
    finishTransitions();
    if (!compare) return null;
    const off = snapGroup(el);
    const on = window.__qaFocusNow || [];
    return off.length === on.length ? off.some((s, i) => s !== on[i]) : true;
  }
  function focusPrepare() {
    // Плавная прокрутка (scroll-behavior: smooth) не должна мешать мерить элемент в фокусе
    for (const e of [document.documentElement, document.body]) if (e) e.style.setProperty('scroll-behavior', 'auto', 'important');
    window.scrollTo({ top: 0, left: 0, behavior: 'instant' });
    const a = document.activeElement;
    if (a && a !== document.body && a.blur) a.blur();
  }
  async function settleScroll() {
    let last = '', same = 0;
    const t0 = performance.now();
    while (performance.now() - t0 < 600) {
      await new Promise(r => requestAnimationFrame(r));
      const cur = window.scrollX + ',' + window.scrollY;
      same = cur === last ? same + 1 : 0;
      last = cur;
      if (same >= 2) break;
    }
  }
  function focusRestore() {
    const el = window.__qaFocusEl;
    if (el && el.isConnected) el.focus({ preventScroll: true });
    finishTransitions();
  }

  // ---------- 8. движение
  function motion() {
    const anims = [];
    for (const a of document.getAnimations()) {
      try {
        const eff = a.effect;
        if (!eff || a.playState !== 'running') continue;
        const t = eff.getComputedTiming();
        if (t.iterations !== Infinity) continue;
        const target = eff.target;
        const r = target ? target.getBoundingClientRect() : { width: 0, height: 0 };
        anims.push({
          name: a.animationName || (a.transitionProperty ? 'transition ' + a.transitionProperty : (a.id || 'Web Animations API')),
          kind: a.constructor.name, target: target ? sel(target) + (eff.pseudoElement || '') : '',
          duration: Math.round(Number(t.duration) || 0), w: Math.round(r.width), h: Math.round(r.height),
          shown: target ? isShown(target) : false,
        });
      } catch (e) { /* ignore */ }
    }
    const videos = Array.from(document.querySelectorAll('video'))
      .filter(v => !v.paused && !v.ended)
      .map(v => { const r = v.getBoundingClientRect(); return { sel: sel(v), w: Math.round(r.width), h: Math.round(r.height), shown: isShown(v) }; });
    return { anims, videos };
  }
  function elementAt(x, y) { const e = document.elementFromPoint(x, y); return e ? sel(e) : null; }

  // ---------- вспомогательное
  function links() {
    return Array.from(document.querySelectorAll('a[href]')).map(a => a.href);
  }
  async function scrollThrough(maxMs) {
    const t0 = Date.now();
    const step = Math.max(200, Math.round(window.innerHeight * 0.8));
    let y = 0;
    while (Date.now() - t0 < maxMs) {
      const h = (document.scrollingElement || document.documentElement).scrollHeight;
      if (y >= h - window.innerHeight) break;
      y += step;
      window.scrollTo({ top: y, left: 0, behavior: 'instant' });
      await new Promise(r => setTimeout(r, 120));
    }
    const pending = Array.from(document.images).filter(i => !i.complete && (i.currentSrc || i.src));
    await Promise.race([
      Promise.all(pending.map(i => new Promise(r => { i.addEventListener('load', r, { once: true }); i.addEventListener('error', r, { once: true }); }))),
      new Promise(r => setTimeout(r, Math.min(4000, Math.max(500, maxMs - (Date.now() - t0))))),
    ]);
    window.scrollTo({ top: 0, left: 0, behavior: 'instant' });
    return { steps: Math.round(y / step), height: (document.scrollingElement || document.documentElement).scrollHeight };
  }
  function finishFinite() {
    for (const a of document.getAnimations()) {
      try { const t = a.effect && a.effect.getComputedTiming(); if (t && t.iterations !== Infinity && a.playState === 'running') a.finish(); } catch (e) { /* ignore */ }
    }
  }
  function docSize() {
    const se = document.scrollingElement || document.documentElement;
    return { w: Math.max(se.scrollWidth, document.documentElement.clientWidth), h: se.scrollHeight };
  }

  // ---------- контраст текста на градиенте/картинке (axe его не считает): прячем текст через CSSOM,
  // а не <style> — строгая CSP (style-src 'self') вставленный <style> молча отбрасывает
  let cxState = null;
  function cxPrepare(target) {
    let el = null;
    try { el = document.querySelector(target); } catch (e) { return null; }
    if (!el || !isShown(el)) return null;
    cxState = { x: window.scrollX, y: window.scrollY, el, saved: null, fill: false };
    const vh = window.innerHeight, vw = document.documentElement.clientWidth;
    const r0 = el.getBoundingClientRect();
    window.scrollTo({ left: window.scrollX, top: Math.max(0, window.scrollY + r0.top - Math.max(0, (vh - r0.height) / 2)), behavior: 'instant' });
    const r = el.getBoundingClientRect();
    const vp = visiblePart(el, r, true);
    if (vp.fx < 0.9 || vp.fy < 0.9) return null; // срезан своим блоком (слайдер, аккордеон) — оставляем человеку
    const x = Math.max(0, r.left), y = Math.max(0, r.top), x2 = Math.min(vw, r.right), y2 = Math.min(vh, r.bottom);
    if (x2 - x < 4 || y2 - y < 4) return null;
    const cs = getComputedStyle(el);
    const rgba = v => { const m = /rgba?\(([\d.]+),\s*([\d.]+),\s*([\d.]+)(?:,\s*([\d.]+))?/.exec(v || ''); return m ? [+m[1], +m[2], +m[3], m[4] === undefined ? 1 : +m[4]] : null; };
    const fill = rgba(cs.webkitTextFillColor), color = rgba(cs.color);
    cxState.fill = !!(fill && color && fill.join() !== color.join());
    const shown = cxState.fill ? fill : color;
    const clipText = cs.backgroundClip === 'text' || cs.webkitBackgroundClip === 'text';
    const fs = parseFloat(cs.fontSize) || 16, fw = parseInt(cs.fontWeight, 10) || 400;
    return { x, y, w: x2 - x, h: y2 - y, color: !clipText && shown && shown[3] > 0 ? shown : null, need: fs >= 24 || (fs >= 18.66 && fw >= 700) ? 3 : 4.5 };
  }
  function cxHide() {
    const el = cxState && cxState.el;
    if (!el) return;
    cxState.saved = el.style.cssText;
    const cs = getComputedStyle(el);
    const clipText = cs.backgroundClip === 'text' || cs.webkitBackgroundClip === 'text';
    el.style.setProperty('transition', 'none', 'important');
    el.style.setProperty('color', 'transparent', 'important');
    el.style.setProperty('text-shadow', 'none', 'important');
    el.style.setProperty('caret-color', 'transparent', 'important');
    if (cxState.fill || clipText) el.style.setProperty('-webkit-text-fill-color', 'transparent', 'important');
    if (clipText) el.style.setProperty('background-image', 'none', 'important');
  }
  function cxRestore() {
    if (!cxState) return;
    if (cxState.saved !== null) cxState.el.style.cssText = cxState.saved;
    window.scrollTo({ left: cxState.x, top: cxState.y, behavior: 'instant' });
    cxState = null;
  }

  window.__qaLib = {
    sel, overflow, targets, images, basics, perf, focusBaseline, focusProbe, focusBlur, focusRestore, focusPrepare, settleScroll,
    focusContextRects, cover, motion, elementAt, links, scrollThrough, finishFinite, docSize, cxPrepare, cxHide, cxRestore,
  };
}

// ---------------------------------------------------------------------------------------
// Утилиты

const sleep = ms => new Promise(r => setTimeout(r, ms));
const withTimeout = (p, ms, label) => Promise.race([
  p, new Promise((_, rej) => setTimeout(() => rej(new Error(`${label}: нет ответа ${Math.round(ms / 1000)} с`)), ms)),
]);
const kb = n => Math.round((n || 0) / 1024);
const short = (s, n = 120) => { s = String(s == null ? '' : s).replace(/\s+/g, ' ').trim(); return s.length > n ? s.slice(0, n - 1) + '…' : s; };
const uniq = a => Array.from(new Set(a));

function slugFor(u, used) {
  const url = new URL(u);
  let s = url.pathname.replace(/^\/+|\/+$/g, '').replace(/\.html?$/i, '') || 'index';
  s = s.replace(/\//g, '-').replace(/[^a-zA-Z0-9_-]+/g, '_').replace(/^_+|_+$/g, '').slice(0, 60) || 'page';
  if (url.search) s += '-q' + Buffer.from(url.search).toString('hex').slice(0, 6);
  let out = s, i = 2;
  while (used.has(out)) out = `${s}-${i++}`;
  used.add(out);
  return out;
}

function hostMatches(urlStr, list) {
  let u;
  try { u = new URL(urlStr); } catch (e) { return false; }
  const hp = u.hostname + u.pathname;
  return list.some(h => (h.includes('/') ? hp.startsWith(h) || hp.includes('.' + h) : (u.hostname === h || u.hostname.endsWith('.' + h))));
}

function deviceFor(pw, width) {
  const mobile = width <= 820;
  const height = width <= 480 ? 812 : width <= 900 ? 1024 : width <= 1100 ? 768 : 900;
  let ua;
  try {
    const d = pw.devices || {};
    ua = width <= 480 ? (d['Pixel 7'] || d['Pixel 5'] || {}).userAgent : mobile ? (d['Galaxy Tab S4'] || {}).userAgent : undefined;
  } catch (e) { ua = undefined; }
  return { viewport: { width, height }, isMobile: mobile, hasTouch: mobile, deviceScaleFactor: 1, ...(ua ? { userAgent: ua } : {}) };
}

// ---------------------------------------------------------------------------------------
// Одна страница на одной ширине

async function runOne(browser, pw, job, opts, axe, shotsDir) {
  const { url, width, slug, first } = job;
  const dev = deviceFor(pw, width);
  const R = {
    url, width, mobile: dev.isMobile, slug, status: null, loadFired: false, errors: [], console: [], warnings: [],
    pageErrors: [], failed: [], blocked: [], dialogs: [], shots: {}, net: {}, overflow: null, axe: null, targets: null,
    images: null, perf: null, focus: null, motion: null, basics: null, toolErrors: [],
  };
  const state = { phase: 'main', closing: false, reloading: false };
  const testedOrigins = opts.origins;
  const ctx = await browser.newContext({
    ...dev, colorScheme: opts.dark ? 'dark' : 'light', reducedMotion: 'no-preference', serviceWorkers: 'block',
  });
  ctx.setDefaultTimeout(15000);
  await ctx.addInitScript(`(${initObservers.toString()})()`);
  const page = await ctx.newPage();

  // --- сеть (CDP: точные байты и число запросов)
  const net = { requests: 0, bytes: 0, inflight: new Set(), urls: new Map(), meta: new Map(), byUrl: new Map(), raw: new Map() };
  try {
    const cdp = await ctx.newCDPSession(page);
    await cdp.send('Network.enable');
    cdp.on('Network.requestWillBeSent', e => {
      if (/^(data|blob):/i.test(e.request.url)) return;
      net.requests++; net.inflight.add(e.requestId); net.urls.set(e.requestId, e.request.url);
    });
    cdp.on('Network.responseReceived', e => {
      const h = e.response.headers || {};
      const enc = Object.keys(h).filter(k => k.toLowerCase() === 'content-encoding').map(k => h[k]).join(',');
      net.meta.set(e.requestId, { mime: e.response.mimeType, status: e.response.status, type: e.type, enc });
    });
    cdp.on('Network.loadingFinished', e => {
      net.inflight.delete(e.requestId);
      net.bytes += e.encodedDataLength || 0;
      const u = net.urls.get(e.requestId);
      if (u) net.byUrl.set(u, { bytes: e.encodedDataLength || 0, ...(net.meta.get(e.requestId) || {}) });
      // текст без gzip/brotli: запомнить и оценить, сколько было бы со сжатием
      const m = net.meta.get(e.requestId) || {};
      if (u && !m.enc && m.status === 200 && (e.encodedDataLength || 0) > 20 * 1024 && !net.raw.has(u) &&
          /^(text\/|application\/(javascript|x-javascript|json|xml|manifest\+json)|image\/svg)/i.test(m.mime || '')) {
        const rec = { bytes: e.encodedDataLength, type: m.type, gz: null };
        net.raw.set(u, rec);
        cdp.send('Network.getResponseBody', { requestId: e.requestId }).then(b => {
          rec.gz = zlib.gzipSync(Buffer.from(b.body, b.base64Encoded ? 'base64' : 'utf8'), { level: 6 }).length;
        }).catch(() => {});
      }
    });
    cdp.on('Network.loadingFailed', e => net.inflight.delete(e.requestId));
  } catch (e) { R.toolErrors.push('CDP: ' + e.message); }
  const waitQuiet = async (maxMs) => {
    const t0 = Date.now();
    let quietSince = null;
    while (Date.now() - t0 < maxMs) {
      if (net.inflight.size === 0) { quietSince = quietSince || Date.now(); if (Date.now() - quietSince >= 300) return true; }
      else quietSince = null;
      await sleep(100);
    }
    return false;
  };

  // --- блокировка счётчиков / чужих адресов
  const blockedSet = new Set();
  if (opts.blockTrackers || opts.offline || opts.scriptDelay) {
    await page.route('**/*', async route => {
      const req = route.request();
      const u = req.url();
      let origin = '';
      try { origin = new URL(u).origin; } catch (e) { /* data: etc */ }
      const foreign = /^https?:/i.test(u) && !testedOrigins.has(origin);
      if ((opts.blockTrackers && hostMatches(u, TRACKER_HOSTS)) || (opts.offline && foreign)) {
        blockedSet.add(u);
        return route.abort('blockedbyclient').catch(() => {});
      }
      if (opts.scriptDelay && state.phase === 'main' && req.resourceType() === 'script') await sleep(opts.scriptDelay);
      return route.continue().catch(() => {});
    });
  }

  // --- события страницы
  page.on('console', m => {
    if (state.closing) return;
    const t = m.text();
    if (m.type() === 'error') {
      if (/ERR_BLOCKED_BY_CLIENT/.test(t)) return;
      const loc = m.location() || {};
      R.console.push({ text: short(t, 300), url: loc.url || '', line: loc.lineNumber, phase: state.phase, resource: /^Failed to load resource/.test(t) });
    } else if (m.type() === 'warning') R.warnings.push({ text: short(t, 200), phase: state.phase });
  });
  page.on('pageerror', e => {
    if (state.closing) return;
    const stack = String(e.stack || '').split('\n').slice(1, 2).join(' ').trim();
    R.pageErrors.push({ text: short(`${e.name || 'Error'}: ${e.message}`, 300), at: short(stack, 160), phase: state.phase });
  });
  page.on('requestfailed', r => {
    if (state.closing) return;
    const u = r.url();
    if (blockedSet.has(u)) { R.blocked.push(u); return; }
    const f = (r.failure() && r.failure().errorText) || 'failed';
    if (state.reloading && f === 'net::ERR_ABORTED') return;
    R.failed.push({ url: u, failure: f, type: r.resourceType(), phase: state.phase });
  });
  page.on('response', r => {
    if (state.closing) return;
    if (r.status() >= 400) R.failed.push({ url: r.url(), status: r.status(), type: r.request().resourceType(), phase: state.phase, main: r.request().isNavigationRequest() && r.frame() === page.mainFrame() });
  });
  // «Покинуть сайт?» (beforeunload) подтверждаем, иначе перезагрузка для reduced motion отменится
  page.on('dialog', d => {
    const type = d.type();
    if (!state.closing) R.dialogs.push({ type, text: short(d.message(), 120) });
    (type === 'beforeunload' ? d.accept() : d.dismiss()).catch(() => {});
  });
  page.on('popup', p => p.close().catch(() => {}));

  const lib = `(${pageLib.toString()})()`;
  const ev = async (fn, arg) => {
    await page.evaluate(lib);
    return page.evaluate(fn, arg);
  };
  const step = async (name, fn) => {
    try { return await fn(); } catch (e) { R.toolErrors.push(`${name}: ${short(e.message, 200)}`); return null; }
  };
  const shotPath = name => path.join(shotsDir, `${slug}-${width}-${name}.png`);
  const rel = p => path.relative(opts.outDir, p).split(path.sep).join('/');

  const openPage = async (reload) => {
    const t0 = Date.now();
    let resp = null;
    try {
      state.reloading = !!reload; // старые запросы при перезагрузке отменяются (ERR_ABORTED) — это не дефект
      resp = reload ? await page.reload({ waitUntil: 'domcontentloaded', timeout: opts.timeout })
        : await page.goto(url, { waitUntil: 'domcontentloaded', timeout: opts.timeout });
    } catch (e) {
      if (!reload) R.errors.push(`страница не открылась: ${short(e.message, 200)}`);
      return null;
    } finally { state.reloading = false; }
    let loadOk = true;
    const loadWait = Math.max(5000, opts.timeout - (Date.now() - t0));
    try { await page.waitForLoadState('load', { timeout: reload ? Math.min(10000, loadWait) : loadWait }); } catch (e) { loadOk = false; }
    await page.evaluate(() => Promise.race([document.fonts ? document.fonts.ready : null, new Promise(r => setTimeout(r, 3000))])).catch(() => {});
    await waitQuiet(1500);
    return { resp, loadOk };
  };

  try {
    // ---------- загрузка
    const o = await openPage(false);
    if (!o) return R;
    R.status = o.resp ? o.resp.status() : null;
    R.loadFired = o.loadOk;
    await sleep(600);

    R.perf = await step('perf', () => ev(() => window.__qaLib.perf()));
    R.net.atLoad = { requests: net.requests, bytes: net.bytes };
    if (first) R.basics = await step('basics', () => ev(() => window.__qaLib.basics()));

    // ---------- первый экран
    await step('shot-first', async () => {
      const p = shotPath('first');
      await page.screenshot({ path: p, timeout: 20000 });
      R.shots.first = rel(p);
    });
    R.cover = await step('cover', () => ev(() => window.__qaLib.cover()));

    // ---------- прокрутка (ленивые картинки), затем полная страница
    await step('scroll', () => ev(ms => window.__qaLib.scrollThrough(ms), 12000));
    await waitQuiet(1500);
    await step('finish-animations', () => ev(() => window.__qaLib.finishFinite()));
    await sleep(300);

    R.perf2 = await step('perf2', () => ev(() => window.__qaLib.perf()));
    R.overflow = await step('overflow', () => ev(m => window.__qaLib.overflow(m), dev.isMobile));

    await step('shot-full', async () => {
      const ds = await ev(() => window.__qaLib.docSize());
      const h = Math.min(ds.h, opts.maxShot);
      const p = shotPath('full');
      await page.screenshot({ path: p, fullPage: true, clip: { x: 0, y: 0, width: ds.w, height: h }, timeout: 30000 });
      R.shots.full = rel(p);
      R.shots.fullCut = ds.h > opts.maxShot ? ds.h : 0;
    });

    // ---------- картинки
    R.images = await step('images', async () => {
      const list = await ev(() => window.__qaLib.images());
      for (const im of list) {
        const n = net.byUrl.get(im.src);
        im.bytes = n ? n.bytes : null;
        if (n && /svg/i.test(n.mime || '')) im.svg = true; // SVG без .svg в адресе — вектор, «слишком большим» не бывает
      }
      return list;
    });
    R.heavyFiles = [];
    for (const [u, n] of net.byUrl) {
      if ((n.mime || '').startsWith('image/') && n.bytes > 300 * 1024) R.heavyFiles.push({ url: u, bytes: n.bytes, mime: n.mime });
    }

    // ---------- цели касания (только тач-ширины)
    if (dev.isMobile) R.targets = await step('targets', () => ev(() => window.__qaLib.targets()));

    // ---------- axe-core
    if (axe) {
      R.axe = await step('axe', async () => {
        await page.evaluate(axe.src);
        const out = await withTimeout(page.evaluate(async (cfg) => {
          if (cfg.ru) { try { window.axe.configure({ locale: cfg.ru }); } catch (e) { /* English */ } }
          const res = await window.axe.run(document, {
            runOnly: { type: 'tag', values: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'] },
            resultTypes: ['violations', 'incomplete'], iframes: false,
          });
          const pick = v => ({
            id: v.id, impact: v.impact, help: v.help, helpUrl: v.helpUrl, count: v.nodes.length,
            nodes: v.nodes.slice(0, 6).map(n => ({ target: (n.target || []).map(t => Array.isArray(t) ? t.join(' ') : t).join(' '), html: String(n.html || '').slice(0, 140), summary: String(n.failureSummary || '').replace(/\s+/g, ' ').slice(0, 260) })),
          });
          // «Проверить глазами» оставляем только там, где это нужно человеку: текст на картинке,
          // градиенте, под перекрытием, полупрозрачный или в ::before/::after. Ячейки, обрезанные
          // своим скролл-контейнером, и иконки-шрифты — не дефект.
          const REVIEW = ['bgImage', 'bgGradient', 'imgNode', 'bgOverlap', 'fgAlpha', 'pseudoContent'];
          const key = n => { const c = [].concat(n.any || [], n.all || [], n.none || []).find(x => x.data && x.data.messageKey); return c ? c.data.messageKey : ''; };
          const incomplete = res.incomplete.map(v => {
            const nodes = v.id === 'color-contrast' ? v.nodes.filter(n => REVIEW.includes(key(n))) : v.nodes;
            return { id: v.id, impact: v.impact, help: v.help, count: nodes.length, nodes: nodes.slice(0, v.id === 'color-contrast' ? 8 : 3).map(n => ({ target: (n.target || []).join(' '), reason: key(n) })) };
          }).filter(v => v.count > 0);
          return { violations: res.violations.map(pick), incomplete };
        }, { ru: axe.ru }), 90000, 'axe');
        // Текст на градиенте, картинке или полупрозрачный axe не считает — меряем по пикселям сами
        for (const v of out.incomplete) {
          if (v.id !== 'color-contrast') continue;
          for (const n of v.nodes) n.px = await withTimeout(pixelContrast(page, n.target), 20000, 'контраст').catch(() => null);
        }
        return out;
      });
    }

    R.net.total = { requests: net.requests, bytes: net.bytes };

    // ---------- фокус с клавиатуры
    R.focus = await step('focus', async () => {
      const F = { stops: 0, checked: 0, noVisible: [], hidden: [], obscured: [], scrolled: [], iframes: 0, cycled: false };
      await ev(() => window.__qaLib.focusPrepare());
      await ev(() => window.__qaLib.focusBaseline());
      const seen = new Set();
      let lastSel = null;
      for (let i = 0; i < opts.tabs * 2 + 10 && F.stops < opts.tabs; i++) {
        await page.keyboard.press('Tab');
        await ev(() => window.__qaLib.settleScroll());
        const p = await ev(() => window.__qaLib.focusProbe());
        if (p.none) { if (F.stops > 0) { F.cycled = true; break; } continue; }
        if (p.iframe) { F.iframes++; continue; }
        if (p.sel === lastSel) continue; // части одного поля (дата: день, месяц, год, календарь)
        if (seen.has(p.sel)) { F.cycled = true; break; }
        seen.add(p.sel);
        lastSel = p.sel;
        F.stops++;
        if (p.forced) { F.scrolled.push({ sel: p.sel, text: p.text, ...p.forced }); continue; }
        if (!p.shown) { F.hidden.push({ sel: p.sel, text: p.text, rect: p.rect, inView: p.inView, clipped: p.clipped }); continue; }
        // Целиком под липкой панелью: рамки не видно из-за панели, это отдельная находка, а не «нет фокуса»
        if (p.coveredBy) { F.obscured.push({ sel: p.sel, text: p.text, by: p.coveredBy, bottom: p.coveredBottom }); continue; }
        F.checked++;
        let styled = p.changed;
        if (styled === null) {
          styled = await page.evaluate(() => window.__qaLib.focusBlur(true));
          await page.evaluate(() => window.__qaLib.focusRestore());
        }
        // Видно ли это на экране? Стиль может меняться, а пиксели нет (белая рамка на белом, рамку
        // срезает overflow), и наоборот. Поэтому всегда сравниваем снимки в фокусе и без него.
        const vp = page.viewportSize();
        const pad = 8;
        const x = Math.max(0, Math.floor(p.rect.x - pad)), y = Math.max(0, Math.floor(p.rect.y - pad));
        const w = Math.min(vp.width - x, Math.ceil(p.rect.w + pad * 2)), h = Math.min(vp.height - y, Math.ceil(p.rect.h + pad * 2));
        let visible = false, onCrop = null;
        if (w >= 2 && h >= 2) {
          onCrop = await page.screenshot({ clip: { x, y, width: w, height: h }, timeout: 10000 });
          await page.evaluate(() => window.__qaLib.focusBlur(false));
          const off = await page.screenshot({ clip: { x, y, width: w, height: h }, timeout: 10000 });
          await page.evaluate(() => window.__qaLib.focusRestore());
          const d = diffPNG(onCrop, off);
          visible = d.changed >= Math.max(6, d.total * 0.002);
        }
        if (!visible) {
          // Рамка бывает дальше от элемента (вся карточка через :focus-within): весь экран, но считаем
          // только изменения на самом элементе, его небольших предках и соседях
          const rects = await page.evaluate(() => window.__qaLib.focusContextRects());
          if (rects.length) {
            const onFull = await page.screenshot({ timeout: 10000 });
            await page.evaluate(() => window.__qaLib.focusBlur(false));
            const offFull = await page.screenshot({ timeout: 10000 });
            await page.evaluate(() => window.__qaLib.focusRestore());
            visible = diffInRects(onFull, offFull, rects) >= 12;
          }
        }
        if (!visible) {
          let evidence = null;
          if (onCrop && F.noVisible.length < 6) {
            const p2 = shotPath(`focus-${F.noVisible.length + 1}`);
            fs.writeFileSync(p2, onCrop);
            evidence = rel(p2);
          }
          F.noVisible.push({ sel: p.sel, text: p.text, tag: p.tag, shot: evidence, proxy: p.proxy, styled: !!styled });
        } else if (p.proxy) F.viaProxy = (F.viaProxy || 0) + 1;
      }
      return F;
    });

    // ---------- prefers-reduced-motion: reduce
    R.motion = await step('reduced-motion', async () => {
      state.phase = 'reduce';
      await page.emulateMedia({ reducedMotion: 'reduce' });
      const o2 = await openPage(true);
      if (!o2) throw new Error('перезагрузка не удалась');
      await page.evaluate(() => window.scrollTo({ top: 0, left: 0, behavior: 'instant' }));
      await sleep(1200);
      const m = await ev(() => window.__qaLib.motion());
      const a = await page.screenshot({ timeout: 20000 });
      await sleep(700);
      const b = await page.screenshot({ timeout: 20000 });
      const p = shotPath('reduced');
      fs.writeFileSync(p, b);
      R.shots.reduced = rel(p);
      const d = diffPNG(a, b);
      m.pixels = { changed: d.changed, total: d.total, share: +(d.changed / d.total).toFixed(4), bbox: d.bbox };
      if (d.bbox) {
        const cx = d.bbox.x + d.bbox.w / 2, cy = d.bbox.y + d.bbox.h / 2;
        m.pixels.at = await page.evaluate(([x, y]) => window.__qaLib.elementAt(x, y), [cx, cy]).catch(() => null);
      }
      return m;
    });
  } catch (e) {
    R.toolErrors.push(short(e.message, 300));
  } finally {
    state.closing = true;
    R.net.final = { requests: net.requests, bytes: net.bytes };
    R.net.raw = Array.from(net.raw, ([url, v]) => ({ url, ...v }));
    R.blocked = uniq(R.blocked);
    await ctx.close().catch(() => {});
  }
  return R;
}

// ---------------------------------------------------------------------------------------
// Обход ссылок (--crawl)

async function discover(browser, seeds, limit, opts) {
  const SKIP = /\.(pdf|zip|rar|7z|docx?|xlsx?|pptx?|jpe?g|png|gif|webp|avif|svg|mp4|webm|mov|mp3|wav|ico|xml|txt|json|js|css|woff2?)$/i;
  const known = new Set(seeds.map(u => u.split('#')[0]));
  const queue = seeds.slice();
  const added = [];
  const ctx = await browser.newContext({ serviceWorkers: 'block' });
  const page = await ctx.newPage();
  if (opts.blockTrackers || opts.offline) {
    await page.route('**/*', r => {
      const u = r.request().url();
      let origin = '';
      try { origin = new URL(u).origin; } catch (e) { /* ignore */ }
      if ((opts.blockTrackers && hostMatches(u, TRACKER_HOSTS)) || (opts.offline && /^https?:/i.test(u) && !opts.origins.has(origin))) return r.abort('blockedbyclient');
      return r.continue();
    });
  }
  while (queue.length && added.length < limit) {
    const u = queue.shift();
    try {
      await page.goto(u, { waitUntil: 'domcontentloaded', timeout: opts.timeout });
      await page.waitForLoadState('load', { timeout: 8000 }).catch(() => {});
      const hrefs = await page.evaluate(() => Array.from(document.querySelectorAll('a[href]')).map(a => a.href));
      const origin = new URL(u).origin;
      for (const h of hrefs) {
        let x;
        try { x = new URL(h); } catch (e) { continue; }
        if (x.origin !== origin || !/^https?:$/.test(x.protocol)) continue;
        x.hash = '';
        if (SKIP.test(x.pathname)) continue;
        const k = x.href;
        if (known.has(k)) continue;
        known.add(k);
        if (added.length < limit) { added.push(k); queue.push(k); }
      }
    } catch (e) { /* skip page */ }
  }
  await ctx.close().catch(() => {});
  return added;
}

// ---------------------------------------------------------------------------------------
// Находки

function pagePath(u) { try { const x = new URL(u); return x.pathname + x.search; } catch (e) { return u; } }
const fileName = u => short(String(u).replace(/^https?:\/\/[^/]+/, ''), 90);
const q = s => '`' + s + '`';

function issuesFor(R, opts) {
  const I = [];
  const P = pagePath(R.url);
  const W = R.width;
  // key объединяет одинаковые находки со всех страниц и ширин; item — строка списка внутри находки
  const add = (sev, check, key, title, detail, extra = {}) => I.push({ sev, check, key: `${check}|${key}`, title, detail, page: P, width: W, ...extra });

  for (const e of R.errors) add('blocker', 'open', P, 'Страница не открылась', e);
  if (R.status && R.status >= 400) {
    const looks404 = /404/.test(P);
    add(looks404 ? 'info' : 'blocker', 'status', P, `Страница отвечает ${R.status}`, looks404 ? 'адрес похож на проверку страницы 404 — так и задумано' : `сервер вернул код ${R.status} на сам адрес страницы`);
  }
  if (R.status && !R.loadFired) add('major', 'load', 'all', 'Событие load не наступило', `за ${Math.round(opts.timeout / 1000)} с страница так и не догрузилась (висящий запрос?); проверки сделаны по тому, что успело загрузиться`);

  // 1. переполнение
  // Ключ — страница: у разных страниц свои виновники, иначе общий `#main` склеивал бы их в одну находку
  const ov = R.overflow;
  if (ov && ov.real) {
    const offs = ov.offenders.slice(0, 4).map(o => `${q(o.sel)} (правый край ${o.right} px${o.kind === 'content' ? ', вылезает содержимое' : ''}${o.text ? `, «${short(o.text, 30)}»` : ''}${o.shown ? '' : ', невидимый'})`).join('; ');
    const extra = ov.inner ? ov.inner.sw - ov.inner.cw : ov.sw - ov.vw;
    const where = ov.inner
      ? `окно не прокручивается, главная прокрутка у блока ${q(ov.inner.sel)} — и он ездит вбок: содержимое шире его на ${extra} px (scrollWidth ${ov.inner.sw} при ширине ${ov.inner.cw})`
      : `страница шире экрана на ${extra} px (scrollWidth ${ov.sw} при ширине ${ov.vw})`;
    const sb = !ov.inner && ov.sbw > 0 && extra <= ov.sbw + 1
      ? ` Лишнее не больше полосы прокрутки (${ov.sbw} px): похоже на width: 100vw — при обычной полосе прокрутки (так по умолчанию в Windows) 100vw шире видимой области. Замените на width: 100% или уберите 100vw.`
      : '';
    add('blocker', 'overflow', P, 'Горизонтальная прокрутка', `${where}.${offs ? ' Виновники: ' + offs + '.' : ''}${sb}`, { shot: R.shots.full, num: extra });
  }
  if (ov && ov.hidden) {
    const offs = ov.hidden.offenders;
    const meaningful = offs.some(o => o.meaningful && o.shown && !o.decorative);
    const where = ov.rootX !== 'visible' ? `html { overflow-x: ${ov.rootX} }` : `body { overflow-x: ${ov.bodyX} }`;
    add(meaningful ? 'major' : 'minor', 'overflow-hidden', P, 'Переполнение спрятано через overflow-x на html/body',
      `${where} прячет то, что торчит вправо на ${ov.hidden.sw - ov.vw} px: ${offs.slice(0, 4).map(o => `${q(o.sel)} (до ${o.right} px${o.text ? `, «${short(o.text, 30)}»` : ''})`).join('; ')}. ` +
      (meaningful ? 'Среди скрытого есть текст или кнопки — их обрезает край экрана. ' : 'Похоже на декор, но проверьте. ') + 'В Safari на iPhone такое скрытие срабатывает не всегда — лучше убрать причину.',
      { shot: R.shots.full, num: ov.hidden.sw - ov.vw });
  }

  // 2. консоль, ошибки JS, запросы
  const statusUrls = new Set(R.failed.filter(f => f.status).map(f => f.url));
  for (const c of R.console) {
    if (c.resource && R.failed.length) continue; // «Failed to load resource» — тот же запрос, он в списке файлов
    add('blocker', 'console', c.text, 'Ошибка в консоли', `${c.text}${c.url ? ` — ${short(c.url, 100)}${c.line != null ? ':' + (c.line + 1) : ''}` : ''}`);
  }
  for (const e of R.pageErrors) add('blocker', 'pageerror', e.text, 'Необработанная ошибка JS', `${e.text}${e.at ? ` (${e.at})` : ''}`);
  for (const f of R.failed) {
    if (f.main) continue; // код ответа самой страницы — выше
    if (!f.status && statusUrls.has(f.url)) continue; // ответ 4xx уже записан, обрыв того же запроса — дубль
    const isFav = /\/favicon\.ico(\?|$)/.test(f.url);
    const aborted = f.failure === 'net::ERR_ABORTED';
    if (aborted || isFav) {
      add('minor', 'request', 'minor', aborted ? 'Запрос прерван' : 'Нет favicon.ico', aborted ? 'обычно это отмена при переходе или замене src; если файл нужен — проверьте' : 'браузер просит /favicon.ico, а его нет',
        { item: `${f.status ? 'код ' + f.status : f.failure} — ${fileName(f.url)} (${f.type})` });
    } else {
      add('blocker', 'request', 'blocker', 'Файлы не загрузились', 'проверьте пути и регистр букв в именах файлов; на хостинге регистр важен',
        { item: `${f.status ? 'код ' + f.status : f.failure} — ${fileName(f.url)} (${f.type})` });
    }
  }
  const leave = R.dialogs.filter(d => d.type === 'beforeunload');
  const other = R.dialogs.filter(d => d.type !== 'beforeunload');
  if (other.length) add('minor', 'dialog', P, 'Страница показывает alert/confirm', other.slice(0, 3).map(d => d.text || d.type).join(' | '));
  if (leave.length) add('minor', 'beforeunload', P, 'Страница спрашивает «Покинуть сайт?»', 'окно при уходе появилось, хотя проверка ничего не заполняла (только нажимала Tab). Ставьте beforeunload, только когда в форме есть несохранённые данные.');

  // 3. axe
  if (R.axe) {
    for (const v of R.axe.violations) {
      const sev = v.impact === 'critical' || v.impact === 'serious' ? 'blocker' : v.impact === 'moderate' ? 'major' : 'minor';
      for (const n of v.nodes) {
        add(sev, 'axe', v.id, `Доступность: ${v.help}`, `правило ${v.id} (${v.impact}).`, { axe: v, item: q(n.target) });
      }
    }
    const why = { bgImage: 'текст на картинке', bgGradient: 'текст на градиенте', imgNode: 'текст поверх <img>', bgOverlap: 'фон перекрыт другим элементом', fgAlpha: 'полупрозрачный текст', pseudoContent: 'фон из ::before/::after' };
    const inc = R.axe.incomplete.filter(v => v.id === 'color-contrast' || v.impact === 'critical' || v.impact === 'serious');
    for (const v of inc) {
      for (const n of v.nodes) {
        const px = v.id === 'color-contrast' ? n.px : null;
        if (px && px.ok) continue; // измерили по пикселям — контраст в норме
        if (px && px.method === 'color') {
          add('major', 'contrast-px', 'all', 'Мало контраста: текст на градиенте или картинке', 'axe такой текст не считает, проверка измерила по пикселям: цвет текста против настоящего фона под буквами, худшие 5 % (WCAG 1.4.3). Затемните или осветлите фон под текстом, подложите плашку или смените цвет текста.',
            { located: true, item: `${P}: ${q(n.target)} — ${px.worst.toFixed(1)}:1 при норме ${px.need}:1` });
          continue;
        }
        add('info', 'axe-review', v.id, `axe просит проверить глазами: ${v.help}`, `правило ${v.id}: автомат не смог посчитать — посмотрите на снимке.`, { item: `${q(n.target)}${n.reason ? ` (${why[n.reason] || n.reason})` : ''}${px ? ` — по пикселям около ${px.worst.toFixed(1)}:1, нужно ${px.need}:1` : ''}` });
      }
    }
  }

  // 4. фокус
  if (R.focus) {
    for (const f of R.focus.noVisible) {
      add('major', 'focus', 'all', 'Нет видимого фокуса с клавиатуры', 'в фокусе выглядят так же, как без него (WCAG 2.4.7). Добавьте :focus-visible { outline: 2px solid …; outline-offset: 2px }. Если стиль фокуса задан, но не виден, — у рамки цвет фона или её срезает overflow: hidden у родителя (тогда outline-offset: -3px или рамка внутри).',
        { shot: f.shot, item: `${q(f.sel)}${f.text ? ` «${short(f.text, 30)}»` : ''}${f.styled ? ' (стиль фокуса есть, но на экране ничего не меняется)' : ''}` });
    }
    for (const f of R.focus.hidden) {
      add('major', 'focus-hidden', 'all', 'Фокус уходит на невидимый элемент', 'получают фокус по Tab, но их не видно. Спрячьте от Tab (display:none, visibility:hidden или inert) или покажите при фокусе.',
        { item: `${q(f.sel)}${f.text ? ` «${short(f.text, 30)}»` : ''}${f.clipped ? ' (обрезан родителем с overflow)' : f.inView ? '' : ' (за краем экрана)'}` });
    }
    for (const f of R.focus.scrolled || []) {
      const serious = f.wide || f.invisible;
      add(serious ? 'major' : 'minor', 'focus-scroll', serious ? 'major' : 'minor', 'Tab уводит в спрятанное, и браузер сдвигает вёрстку',
        'фокус попадает в элемент, спрятанный за краем блока с overflow: hidden (закрытое меню, соседний слайд, свёрнутый раздел); браузер сам прокручивает этот блок, и всё внутри съезжает. Закрытое уберите из Tab (visibility: hidden, inert или display: none); где нужна только обрезка, ставьте overflow: clip.',
        { item: `${q(f.sel)}${f.text ? ` «${short(f.text, 30)}»` : ''} — ${q(f.box)} прокручен на ${[f.dx ? `${f.dx} px по горизонтали` : '', f.dy ? `${f.dy} px по вертикали` : ''].filter(Boolean).join(' и ')}${f.invisible ? ', а элемента всё равно не видно' : ''}` });
    }
    for (const f of R.focus.obscured) {
      add('minor', 'focus-obscured', 'all', 'Элемент в фокусе целиком под липкой шапкой/панелью', 'WCAG 2.4.11. Браузер прокручивает к элементу, но его закрывает фиксированный блок. Помогает html { scroll-padding-top / scroll-padding-bottom: <высота блока> } или плашка, которая не висит поверх страницы.', { item: `${q(f.sel)} под ${q(f.by)}${f.bottom ? ' (снизу)' : ''}` });
    }
    if (R.focus.stops === 0) add('info', 'focus-none', 'all', 'Tab не нашёл ни одного элемента', 'на странице нет ссылок, кнопок и полей, до которых можно дойти с клавиатуры');
  }

  // первый экран под фиксированным блоком
  if (R.cover && R.cover.share >= 0.3) {
    const big = R.cover.share >= 0.6;
    add(big ? 'major' : 'minor', 'cover', big ? 'major' : 'minor', 'Первый экран закрыт фиксированным блоком',
      'сразу после загрузки поверх страницы висит блок (плашка cookie, всплывающее окно, прелоадер). Проверьте, что он не мешает читать и закрывается одним касанием; на снимках первого экрана страница видна вместе с ним.',
      { located: true, shot: R.shots.first, item: `${P} @${W}: ${q(R.cover.sel)}${R.cover.text ? ` «${short(R.cover.text, 40)}»` : ''} — ${Math.round(R.cover.share * 100)} % экрана` });
  }

  // 5. цели касания
  if (R.targets) {
    for (const t of R.targets.viol) {
      add('major', 'touch', 'all', 'Слишком мелкие цели касания', 'меньше 24×24 px и вплотную к соседней цели (WCAG 2.5.8). Увеличьте padding или min-height/min-width до 44 px.',
        { item: `${q(t.sel)}${t.text ? ` «${short(t.text, 24)}»` : ''} ${t.w}×${t.h}` });
    }
    for (const t of R.targets.advice) {
      add('info', 'touch-advice', 'all', 'Цели касания меньше 44×44 (совет)', 'норма WCAG выполнена, но пальцем удобнее 44×44.', { item: `${q(t.sel)}${t.text ? ` «${short(t.text, 24)}»` : ''} ${t.w}×${t.h}` });
    }
  }

  // 6. картинки
  for (const im of R.images || []) {
    const name = fileName(im.src);
    if (im.complete && im.nw === 0 && !im.svg && im.shown !== false) add('major', 'img-broken', 'all', 'Картинка не отрисовалась', 'файл не загрузился или битый.', { item: `${q(im.sel)} — ${name}` });
    if (!im.sized && im.shown) add('minor', 'img-dims', 'all', 'Картинки без width/height', 'пока файл грузится, место не занято и текст прыгает. Добавьте width и height (или aspect-ratio в CSS).', { item: `${name} (${q(im.sel)})` });
    if (im.bytes && im.bytes > 300 * 1024) {
      const big = im.bytes > 1024 * 1024;
      add(big ? 'major' : 'minor', 'img-heavy', big ? 'major' : 'minor', big ? 'Очень тяжёлые картинки (больше 1 МБ)' : 'Тяжёлые картинки (больше 300 КБ)', 'сожмите в WebP/AVIF и уменьшите до нужной ширины.', { item: `${name} — ${kb(im.bytes)} КБ` });
    }
    if (!im.svg && im.nw && im.w >= 1 && im.nw > 2.5 * im.w) add('minor', 'img-oversized', 'all', 'Картинки намного больше места на экране', 'дайте srcset/sizes или уменьшите файл (на экране 2x хватает с запасом).', { item: `${name}: файл ${im.nw} px, показан на ${im.w} px (×${(im.nw / im.w).toFixed(1)})` });
  }
  const imgSrcs = new Set((R.images || []).map(i => i.src));
  for (const f of R.heavyFiles || []) {
    if (imgSrcs.has(f.url)) continue;
    const big = f.bytes > 1024 * 1024;
    add(big ? 'major' : 'minor', 'img-heavy', big ? 'major' : 'minor', big ? 'Очень тяжёлые картинки (больше 1 МБ)' : 'Тяжёлые картинки (больше 300 КБ)', 'сожмите в WebP/AVIF и уменьшите до нужной ширины.', { item: `${fileName(f.url)} — ${kb(f.bytes)} КБ (CSS-фон или другая картинка)` });
  }

  // 7. скорость (ориентир)
  const pf = R.perf || {};
  const pf2 = R.perf2 || {};
  if (pf.lcp != null && pf.lcp > 1500) {
    const big = pf.lcp > 2500;
    add(big ? 'major' : 'minor', 'perf-lcp', big ? 'major' : 'minor', 'Долгая отрисовка главного блока (LCP)', 'даже локально без замедления; в мобильной сети будет в разы дольше.', { located: true, item: `${P} @${W}: ${pf.lcp} мс${pf.lcpEl ? ` (${q(pf.lcpEl)})` : ''}` });
  }
  const cls = Math.max(pf.cls || 0, pf2.cls || 0);
  if (cls > 0.1) {
    const src = (pf2.shifts && pf2.shifts.length ? pf2.shifts : pf.shifts || []).flatMap(s => s.src).slice(0, 2).map(q).join(', ');
    add(cls > 0.25 ? 'major' : 'minor', 'perf-cls', cls > 0.25 ? 'major' : 'minor', 'Сдвиги вёрстки (CLS больше 0,1)', 'текст и кнопки прыгают при загрузке или прокрутке. Зарезервируйте место под то, что дорисует JS (min-height или скелет), картинкам и встройкам задайте размеры.', { located: true, item: `${P} @${W}: ${cls.toFixed(3)}${src ? ` (сдвигались ${src})` : ''}` });
  }
  const tot = R.net.total || {};
  if ((tot.bytes || 0) > 2.5 * 1024 * 1024) {
    const big = tot.bytes > 5 * 1024 * 1024;
    add(big ? 'major' : 'minor', 'perf-weight', big ? 'major' : 'minor', 'Тяжёлые страницы', 'передано с прокруткой до конца; цель для телефона — до 1,5–2 МБ.', { located: true, item: `${P} @${W}: ${kb(tot.bytes)} КБ` });
  }
  if ((tot.requests || 0) > 120) add('minor', 'perf-requests', 'all', 'Много запросов', 'больше 120 запросов на страницу.', { located: true, item: `${P} @${W}: ${tot.requests}` });
  for (const f of R.net.raw || []) {
    add('info', 'perf-raw', 'all', 'Текстовые файлы без сжатия (gzip/brotli)', 'сервер отдал их как есть. Локальный сервер часто не сжимает — тогда это поправка к весу в таблице, а не ошибка; на хостинге проверьте заголовок content-encoding.',
      { located: f.type === 'Document', item: `${fileName(f.url)} — ${kb(f.bytes)} КБ${f.gz ? `, со сжатием ≈ ${kb(f.gz)} КБ` : ''}` });
  }

  // 8. reduced motion
  if (R.motion) {
    for (const a of R.motion.anims) {
      if (!a.shown) continue;
      const big = a.w * a.h >= 48 * 48;
      add(big ? 'major' : 'minor', 'motion', big ? 'major' : 'minor', 'Бесконечная анимация при «уменьшить движение»',
        'крутится, хотя в системе включено «уменьшить движение». Оберните в @media (prefers-reduced-motion: no-preference) или остановите в reduce.',
        { shot: R.shots.reduced, item: `${q(a.target)} «${a.name}» ${a.w}×${a.h}, ${a.duration} мс по кругу` });
    }
    for (const v of R.motion.videos) {
      if (!v.shown) continue;
      add('minor', 'motion-video', 'all', 'Видео играет при «уменьшить движение»', 'при reduce показывайте постер или ставьте на паузу.', { shot: R.shots.reduced, item: `${q(v.sel)} ${v.w}×${v.h}` });
    }
    const px = R.motion.pixels;
    if (px && px.share > 0.003 && !R.motion.anims.some(a => a.shown) && !R.motion.videos.some(v => v.shown)) {
      add(px.share > 0.05 ? 'major' : 'minor', 'motion-pixels', P, 'Первый экран двигается при «уменьшить движение»',
        `за 0,7 с изменилось ${(px.share * 100).toFixed(1)} % пикселей первого экрана (область ${px.bbox.w}×${px.bbox.h} у x=${px.bbox.x}, y=${px.bbox.y}${px.at ? `, элемент ${q(px.at)}` : ''}). Это JS, canvas, GIF или анимация, которую не видно через CSS.`,
        { shot: R.shots.reduced });
    }
  }

  // 9. база (один раз на страницу)
  const b = R.basics;
  if (b) {
    if (!b.viewport) add('major', 'basics-viewport', 'missing', 'Нет meta viewport', 'без <meta name="viewport" content="width=device-width, initial-scale=1"> телефон рисует страницу шириной 980 px и уменьшает.');
    else if (!/width\s*=\s*device-width/i.test(b.viewport)) add('minor', 'basics-viewport', b.viewport, 'Странный meta viewport', `content="${b.viewport}" — обычно нужен width=device-width, initial-scale=1.`);
    if (!b.lang) add('info', 'basics-lang', 'missing', 'Нет lang у <html>', 'укажите язык: <html lang="ru"> / "uk" / "en".');
    if (!b.title) add('info', 'basics-title', 'missing', 'Нет <title>', 'заголовок вкладки и поисковой выдачи пуст.');
    else if (b.title.length > 70) add('info', 'basics-title-long', 'all', 'Длинный <title>', 'поисковик покажет примерно 60 знаков.', { located: true, item: `${P}: ${b.title.length} знаков` });
    if (!b.description) add('info', 'basics-description', 'missing', 'Нет meta description', 'описание для поисковой выдачи и превью ссылок.');
    else if (b.description.length > 170) add('info', 'basics-description-long', 'all', 'Длинный meta description', 'выдача покажет примерно 150–160 знаков.', { located: true, item: `${P}: ${b.description.length} знаков` });
    if (!b.favicon) add('info', 'basics-favicon', 'missing', 'Нет иконки сайта (favicon)', 'добавьте <link rel="icon" href="/favicon.svg">.');
    if (!b.ogImage) add('info', 'basics-og', 'missing', 'Нет og:image', 'ссылка в мессенджерах и соцсетях будет без картинки-превью.');
    else if (!/^https?:\/\//i.test(b.ogImage)) add('info', 'basics-og-rel', b.ogImage, 'og:image с относительным адресом', `«${b.ogImage}» — мессенджеры понимают только полный адрес https://….`);
    if (b.h1 !== 1) add('info', 'basics-h1', 'all', 'Не один h1 на странице', 'обычно на странице ровно один h1.', { located: true, item: `${P}: h1 — ${b.h1}` });
  }
  if (R.blocked.length) {
    for (const h of uniq(R.blocked.map(u => { try { return new URL(u).hostname; } catch (e) { return u; } }))) {
      add('info', 'blocked', 'all', 'Заблокированы запросы к счётчикам/чужим адресам', 'сама проверка ничего никуда не отправляет; статистика сайта не засоряется.', { item: h });
    }
  }
  for (const t of R.toolErrors) add('major', 'tool', t.split(':')[0], 'Часть проверки не выполнилась', t);
  return I;
}

function mergeIssues(all, pagesTotal) {
  const map = new Map();
  for (const i of all) {
    let m = map.get(i.key);
    if (!m) {
      m = { ...i, pages: new Set(), widths: new Set(), items: new Map(), shots: [], num: 0 };
      map.set(i.key, m);
    }
    m.pages.add(i.page);
    m.widths.add(i.width);
    if (i.item) {
      if (!m.items.has(i.item)) m.items.set(i.item, { pages: new Set(), widths: new Set(), located: !!i.located });
      m.items.get(i.item).pages.add(i.page);
      m.items.get(i.item).widths.add(i.width);
    }
    if (i.shot && !m.shots.includes(i.shot)) m.shots.push(i.shot);
    if ((i.num || 0) > m.num) { m.num = i.num; m.detail = i.detail; }
    if (SEV_ORDER.indexOf(i.sev) < SEV_ORDER.indexOf(m.sev)) m.sev = i.sev;
  }
  return Array.from(map.values()).map(m => {
    const pages = Array.from(m.pages);
    const widths = Array.from(m.widths).sort((a, b) => a - b);
    const items = Array.from(m.items.entries()).map(([text, v]) => ({
      text, pages: Array.from(v.pages), widths: Array.from(v.widths).sort((a, b) => a - b), located: v.located || undefined,
    }));
    return {
      sev: m.sev, check: m.check, title: m.title, detail: m.detail, pages, widths, items,
      allPages: m.pages.size === pagesTotal && pagesTotal > 1, shots: m.shots.slice(0, 4),
      axe: m.axe ? { id: m.axe.id, impact: m.axe.impact, help: m.axe.help, helpUrl: m.axe.helpUrl, example: (m.axe.nodes[0] || {}).summary || '' } : undefined,
    };
  }).sort((a, b) => SEV_ORDER.indexOf(a.sev) - SEV_ORDER.indexOf(b.sev) || a.check.localeCompare(b.check));
}

// ---------------------------------------------------------------------------------------
// Отчёт

function writeReports(opts, results, merged, meta) {
  const counts = Object.fromEntries(SEV_ORDER.map(s => [s, merged.filter(i => i.sev === s).length]));
  const total = meta.pages.length;
  const L = [];
  const verdict = counts.blocker ? `есть блокеры (${counts.blocker}) — «готово» говорить рано` : 'блокеров нет';
  L.push(`# Проверка перед «готово»: ${verdict}`);
  L.push('');
  L.push(`${meta.date} · страниц: ${total} · ширины: ${opts.widths.map(w => w + (w <= 820 ? ' (тач)' : '')).join(', ')}${opts.dark ? ' · тёмная тема' : ''}${opts.widths.some(w => w > 820) ? (opts.overlayScrollbars ? ' · десктоп без полосы прокрутки' : ' · десктоп с обычной полосой прокрутки') : ''} · axe-core ${meta.axeVersion || 'не запускался'} (WCAG 2.0–2.2 A/AA) · qa-shots ${VERSION}`);
  L.push('');
  L.push(`Итого: блокеров ${counts.blocker}, важных ${counts.major}, мелочей ${counts.minor}, для сведения ${counts.info}. Скорость снята локально без замедления сети и процессора (только скрипты придержаны на ${opts.scriptDelay} мс, чтобы страница рисовалась до JS, как в реальной сети): это ориентир, не замер телефона в мобильной сети.`);
  const listPages = (ps, all) => {
    if (all) return `все страницы (${ps.length})`;
    return ps.length > 5 ? `${ps.slice(0, 5).join(', ')} и ещё ${ps.length - 5}` : ps.join(', ');
  };
  const sameSet = (a, b) => a.length === b.length && a.every(x => b.includes(x));
  for (const sev of SEV_ORDER) {
    const list = merged.filter(i => i.sev === sev);
    if (!list.length) continue;
    L.push('');
    L.push(`## ${SEV_RU[sev]} — ${list.length}`);
    L.push('');
    list.forEach((i, n) => {
      let line = `${n + 1}. **${i.title}**`;
      if (i.items.length) {
        const shown = i.items.slice(0, 6).map(it => {
          let t = it.text;
          if (it.located) return t; // страница и ширина уже в тексте
          const tail = [];
          if (!sameSet(it.pages, i.pages)) tail.push(listPages(it.pages, false));
          if (!sameSet(it.widths, i.widths)) tail.push('@' + it.widths.join(','));
          return tail.length ? `${t} — ${tail.join(' ')}` : t;
        });
        const d = String(i.detail || '');
        line += ` (${i.items.length}): ${shown.join('; ')}${i.items.length > 6 ? `; и ещё ${i.items.length - 6} (см. report.json)` : ''}. ${d.charAt(0).toUpperCase() + d.slice(1)}`;
      } else line += ` — ${i.detail}`;
      if (i.axe) {
        if (i.axe.example) line += ` Пример: ${short(i.axe.example, 220)}`;
        if (i.axe.helpUrl) line += ` Как чинить: ${i.axe.helpUrl}`;
      }
      line += ` _Страницы: ${listPages(i.pages, i.allPages)}; ширины: ${i.widths.join(', ')}._`;
      if (i.shots.length) line += ` Снимок: ${i.shots.map(s => q(s)).join(', ')}`;
      L.push(line);
    });
  }
  L.push('');
  L.push('## Страницы');
  L.push('');
  L.push(`Снимки в \`shots/\`: \`<страница>-<ширина>-first.png\` (первый экран), \`-full.png\` (целиком), \`-reduced.png\` (первый экран при «уменьшить движение»).`);
  L.push('');
  L.push(`| Страница | LCP, мс (${opts.widths.join(' / ')}) | CLS max | Передано КБ / запросов (${opts.widths[0]}) | Целиком |`);
  L.push('|---|---|---|---|---|');
  const byPage = new Map();
  for (const r of results) { if (!byPage.has(r.url)) byPage.set(r.url, []); byPage.get(r.url).push(r); }
  for (const [u, rs] of byPage) {
    rs.sort((a, b) => a.width - b.width);
    const lcp = rs.map(r => (r.perf && r.perf.lcp != null ? r.perf.lcp : '—')).join(' / ');
    const cls = Math.max(...rs.map(r => Math.max((r.perf || {}).cls || 0, (r.perf2 || {}).cls || 0)));
    const n0 = (rs[0].net.total || rs[0].net.final || {});
    const shots = rs.filter(r => r.shots.full).map(r => `[${r.width}](${r.shots.full})`).join(' ');
    L.push(`| ${pagePath(u)} | ${lcp} | ${cls.toFixed(3)} | ${kb(n0.bytes)} / ${n0.requests || 0} | ${shots} |`);
  }
  const cut = results.filter(r => r.shots.fullCut);
  if (cut.length) L.push('', `Снимок «целиком» обрезан на ${opts.maxShot} px у: ${cut.map(r => `${pagePath(r.url)} @${r.width} (${r.shots.fullCut} px)`).join(', ')}.`);
  L.push('');
  L.push('## Как читать');
  L.push('');
  L.push('- Блокер: горизонтальная прокрутка (и окна, и главного блока прокрутки; на десктопе — с обычной полосой прокрутки, поэтому видна ошибка width: 100vw), ошибки консоли и JS, незагруженные файлы, нарушения axe уровня critical/serious. Пока они есть, код выхода 1.');
  L.push('- Важно: нет видимого фокуса (сверяется по пикселям), Tab уходит в невидимое или в спрятанное за overflow: hidden, мелкие цели касания, мало контраста у текста на градиенте или картинке (меряется по пикселям), анимация при «уменьшить движение», спрятанное переполнение с текстом, экран закрыт плашкой больше чем на 60 %. Мелочи: картинки, скорость, плашка на 30–60 % экрана, окно «Покинуть сайт?». Для сведения: мета-теги и советы; «axe просит проверить глазами» — только то, что не удалось измерить по пикселям.');
  L.push('- Не проверено здесь: Safari/WebKit и Firefox, реальные телефоны, медленная сеть, логика форм. Снимки 1x (deviceScaleFactor 1).');
  fs.writeFileSync(path.join(opts.outDir, 'report.md'), L.join('\n') + '\n');

  const json = {
    tool: 'qa-shots', version: VERSION, date: meta.date, widths: opts.widths, dark: opts.dark, offline: opts.offline, scriptDelay: opts.scriptDelay,
    axe: meta.axeVersion || null, exitCode: counts.blocker ? 1 : 0, counts, pages: meta.pages, issues: merged,
    results,
  };
  fs.writeFileSync(path.join(opts.outDir, 'report.json'), JSON.stringify(json, null, 2) + '\n');
  return counts;
}

// ---------------------------------------------------------------------------------------

async function main() {
  const opts = parseArgs(process.argv.slice(2));
  const pw = loadPlaywright();
  const axe = opts.axe ? loadAxe() : null;
  if (opts.axe && !axe) fail('не найден axe-core. Установите: npm i -D axe-core (или запустите с --no-axe)');
  opts.outDir = path.resolve(opts.out);
  const shotsDir = path.join(opts.outDir, 'shots');
  fs.mkdirSync(shotsDir, { recursive: true });
  for (const f of fs.readdirSync(shotsDir)) if (/-\d+-(first|full|reduced|focus-\d+)\.png$/.test(f)) fs.unlinkSync(path.join(shotsDir, f));
  opts.origins = new Set(opts.urls.map(u => new URL(u).origin));

  // Два браузера: телефоны/планшеты — с накладной полосой прокрутки (как в жизни), десктоп — с обычной
  // полосой 15 px, которая занимает место (Playwright по умолчанию прячет её флагом --hide-scrollbars).
  let browser, desktop;
  try {
    browser = await pw.chromium.launch();
    const needDesktop = opts.widths.some(w => w > 820);
    desktop = opts.overlayScrollbars || !needDesktop ? browser : await pw.chromium.launch({ ignoreDefaultArgs: ['--hide-scrollbars'] });
  } catch (e) {
    fail(`Chromium не запустился: ${short(e.message, 300)}\nУстановите браузер: npx playwright install chromium`);
  }
  const t0 = Date.now();
  let pages = opts.urls.slice();
  if (opts.crawl > 0) {
    const extra = await discover(browser, pages, opts.crawl, opts);
    pages = pages.concat(extra);
    process.stdout.write(`crawl: +${extra.length} стр.\n`);
  }
  const used = new Set();
  const slugs = new Map(pages.map(u => [u, slugFor(u, used)]));
  const jobs = [];
  for (const u of pages) opts.widths.forEach((w, i) => jobs.push({ url: u, width: w, slug: slugs.get(u), first: i === 0 }));

  const results = new Array(jobs.length);
  let next = 0, done = 0;
  const worker = async () => {
    while (next < jobs.length) {
      const idx = next++;
      const j = jobs[idx];
      const budget = opts.timeout * 2 + 150000;
      let r;
      const t1 = Date.now();
      try {
        r = await withTimeout(runOne(j.width > 820 ? desktop : browser, pw, j, opts, axe, shotsDir), budget, 'проверка страницы');
      } catch (e) {
        r = { url: j.url, width: j.width, slug: j.slug, status: null, errors: [], console: [], warnings: [], pageErrors: [], failed: [], blocked: [], dialogs: [], shots: {}, net: {}, toolErrors: [short(e.message, 200)] };
      }
      r.ms = Date.now() - t1;
      results[idx] = r;
      done++;
      const v = (r.overflow && r.overflow.real) ? ' ПЕРЕПОЛНЕНИЕ' : '';
      process.stdout.write(`[${done}/${jobs.length}] ${pagePath(j.url)} @${j.width}${v}${r.toolErrors && r.toolErrors.length ? ' (часть проверок не выполнилась)' : ''}\n`);
    }
  };
  await Promise.all(Array.from({ length: Math.min(opts.jobs, jobs.length) }, worker));
  await browser.close().catch(() => {});
  if (desktop !== browser) await desktop.close().catch(() => {});

  const all = results.flatMap(r => issuesFor(r, opts));
  const merged = mergeIssues(all, pages.length);
  const date = new Date().toISOString().replace('T', ' ').slice(0, 16);
  const counts = writeReports(opts, results, merged, { date, pages: pages.map(pagePath), axeVersion: axe && axe.version });
  process.stdout.write(`\nБлокеров ${counts.blocker}, важных ${counts.major}, мелочей ${counts.minor}, для сведения ${counts.info} · ${Math.round((Date.now() - t0) / 1000)} с\n`);
  process.stdout.write(`Отчёт: ${path.join(opts.outDir, 'report.md')}\n`);
  process.exit(counts.blocker ? 1 : 0);
}

if (require.main === module) {
  main().catch(e => fail(e && e.stack ? e.stack : String(e)));
}

module.exports = { decodePNG, diffPNG, parseArgs, slugFor };
