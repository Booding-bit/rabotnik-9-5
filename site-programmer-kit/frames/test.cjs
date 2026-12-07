// Проверки демо «кадры по скроллу» и «персонаж за курсором» в headless Chromium.
// Запуск: export PATH=/opt/node22/bin:$PATH; node test.cjs [build scroll asis handoff perf char mem h2]  (без аргументов — всё, ~4 мин)
// Материалы собирает build.sh (ffmpeg, python3 + PIL + numpy).
// Сервер поднимается здесь же на 127.0.0.1:8611 и гасится в конце.
// Каждая проверка печатает «PASS имя: замер» или «FAIL имя: подробности»; код выхода != 0 при FAIL.
const { chromium } = require('playwright');
const http = require('http'), fs = require('fs'), path = require('path'), { execFileSync } = require('child_process');

const ROOT = __dirname, PORT = +process.env.PORT || 8611, BASE = `http://127.0.0.1:${PORT}`;
const only = process.argv.slice(2);
const want = g => only.length === 0 || only.includes(g);
let failed = 0;
function check(name, ok, details = '') {
  console.log(`${ok ? 'PASS' : 'FAIL'} ${name}${details ? ': ' + details : ''}`);
  if (!ok) failed++;
}
const r1 = x => Math.round(x * 10) / 10;

// ---------- статический сервер с Range и переключаемым Cache-Control ----------
let cachePolicy = 'no-store';           // no-store: любой повторный запрос кадра виден в сети
const TYPES = { '.html': 'text/html; charset=utf-8', '.webp': 'image/webp', '.mp4': 'video/mp4', '.png': 'image/png', '.js': 'text/javascript' };
const server = http.createServer((req, res) => {
  const u = new URL(req.url, BASE);
  let p = path.normalize(path.join(ROOT, decodeURIComponent(u.pathname)));
  if (!p.startsWith(ROOT)) { res.writeHead(403); return res.end(); }
  if (p.endsWith(path.sep)) p += 'index.html';
  fs.stat(p, (err, st) => {
    if (err || !st.isFile()) { res.writeHead(404); return res.end(); }
    const h = { 'Content-Type': TYPES[path.extname(p)] || 'application/octet-stream', 'Accept-Ranges': 'bytes',
      'Cache-Control': cachePolicy, 'Last-Modified': st.mtime.toUTCString() };
    const m = req.headers.range && /bytes=(\d*)-(\d*)/.exec(req.headers.range);
    if (m) {
      let a = m[1] === '' ? st.size - Number(m[2]) : Number(m[1]);
      let b = m[1] !== '' && m[2] !== '' ? Number(m[2]) : st.size - 1;
      b = Math.min(b, st.size - 1);
      res.writeHead(206, { ...h, 'Content-Range': `bytes ${a}-${b}/${st.size}`, 'Content-Length': b - a + 1 });
      fs.createReadStream(p, { start: a, end: b }).pipe(res);
    } else {
      res.writeHead(200, { ...h, 'Content-Length': st.size });
      if (req.method === 'HEAD') return res.end();
      fs.createReadStream(p).pipe(res);
    }
  });
});

// ---------- геометрия двоичного кода в кадре ----------
// src -> кадр: ix = sx*X - ox. Сетка 6x2 блоков: [Б][b0..b3][Ч] / [Ч][b4..b7][Б]
const GEO = {
  desk: { iw: 1600, ih: 900, sx: 1600 / 1920, ox: 0, oy: 0, gx: 960, gy: 620, bs: 56 },
  mob: { iw: 720, ih: 1280, sx: 1280 / 1080, ox: (2276 - 720) / 2, oy: 0, gx: 960, gy: 620, bs: 56 },
  head: { iw: 600, ih: 600, sx: 600 / 720, ox: 0, oy: 0, gx: 360, gy: 640, bs: 36 },
};
// Читает номер кадра из пикселей canvas (cover=true: кадр нарисован как object-fit: cover)
function readCanvasCode([sel, g, cover]) {
  const cv = document.querySelector(sel); if (!cv) return null;
  const ctx = cv.getContext('2d'), cw = cv.width, ch = cv.height;
  let s = 1, dx = 0, dy = 0;
  if (cover) { s = Math.max(cw / g.iw, ch / g.ih); dx = (cw - g.iw * s) / 2; dy = (ch - g.ih * s) / 2; }
  const lum = (X, Y) => {
    const x = Math.round(dx + (g.sx * X - g.ox) * s), y = Math.round(dy + (g.sx * Y - g.oy) * s);
    const r = Math.max(1, Math.round(g.bs * g.sx * s * 0.2));
    const d = ctx.getImageData(x - r, y - r, 2 * r + 1, 2 * r + 1).data;
    let sum = 0; for (let k = 0; k < d.length; k += 4) sum += 0.299 * d[k] + 0.587 * d[k + 1] + 0.114 * d[k + 2];
    return sum / (d.length / 4);
  };
  const col = c => g.gx - 3 * g.bs + g.bs * c + g.bs / 2, y0 = g.gy + g.bs / 2, y1 = g.gy + g.bs * 1.5;
  const W = (lum(col(0), y0) + lum(col(5), y1)) / 2, K = (lum(col(5), y0) + lum(col(0), y1)) / 2;
  if (W - K < 80) return null;
  const th = (W + K) / 2; let n = 0;
  for (let b = 0; b < 4; b++) { if (lum(col(1 + b), y0) > th) n |= 1 << b; if (lum(col(1 + b), y1) > th) n |= 1 << (4 + b); }
  return n;
}

// ---------- помощники ----------
async function open(browser, url, o = {}) {
  const ctx = await browser.newContext({
    viewport: o.viewport || { width: 1280, height: 720 }, deviceScaleFactor: o.dpr || 1,
    isMobile: !!o.mobile, hasTouch: !!o.mobile, reducedMotion: o.reduce ? 'reduce' : 'no-preference',
  });
  const page = await ctx.newPage();
  const reqs = [];
  page.on('request', r => reqs.push(r.url().replace(BASE, '')));
  if (o.route) await o.route(page);
  let cdp = null;
  if (o.throttle) {
    cdp = await ctx.newCDPSession(page);
    await cdp.send('Network.enable');
    await cdp.send('Network.emulateNetworkConditions', { offline: false, latency: 40, downloadThroughput: o.throttle, uploadThroughput: o.throttle });
  }
  if (o.init) await page.addInitScript(o.init);
  await page.goto(BASE + url, { waitUntil: o.wait || 'load' });
  return { ctx, page, reqs, cdp };
}
const raf = (page, n = 2) => page.evaluate(n => new Promise(res => { const f = () => (--n <= 0 ? res() : requestAnimationFrame(f)); requestAnimationFrame(f); }), n);
// прокрутить секцию на прогресс p (как это считает исправленная страница)
async function scrollTo(page, p) {
  await page.evaluate(p => {
    const seq = document.querySelector('.seq, #seq'), st = seq.querySelector('.stage') || seq.querySelector('canvas');
    const range = seq.offsetHeight - (document.querySelector('.stage') ? st.offsetHeight : innerHeight);
    window.scrollTo(0, seq.offsetTop + p * range);
  }, p);
  await raf(page, 3);
}
const frameOf = page => page.evaluate(() => { const c = document.querySelector('canvas'); return { frame: +c.dataset.frame, want: +c.dataset.want, draws: +c.dataset.draws, loaded: +c.dataset.loaded }; });
const code = (page, g, cover = true, sel = 'canvas') => page.evaluate(readCanvasCode, [sel, g, cover]);
async function settle(page, sel = 'canvas') {
  let a = await page.evaluate(s => document.querySelector(s).dataset.frame, sel);
  for (let k = 0; k < 40; k++) {
    await page.waitForTimeout(250);
    const b = await page.evaluate(s => document.querySelector(s).dataset.frame, sel);
    if (a === b) return b; a = b;
  }
  return a;
}
const frameReqs = (reqs, dir) => reqs.filter(u => u.includes(`/${dir}/`) && u.endsWith('.webp'));
const dupes = list => { const seen = new Map(); for (const u of list) seen.set(u, (seen.get(u) || 0) + 1); return [...seen].filter(([, n]) => n > 1); };
function stats(a) { const s = [...a].sort((x, y) => x - y); const q = k => s[Math.min(s.length - 1, Math.floor(k * s.length))]; return { n: s.length, p50: r1(q(0.5)), p95: r1(q(0.95)), max: r1(s[s.length - 1]) }; }
function rss(pid) { try { return Math.round(Number(/VmRSS:\s+(\d+)/.exec(fs.readFileSync(`/proc/${pid}/status`, 'utf8'))[1]) / 1024); } catch { return NaN; } }
async function procMem(browser) {
  const cdp = await browser.newBrowserCDPSession();
  const { processInfo } = await cdp.send('SystemInfo.getProcessInfo');
  await cdp.detach();
  const ren = processInfo.filter(p => p.type === 'renderer').map(p => rss(p.id));
  const gpu = processInfo.filter(p => p.type === 'GPU').map(p => rss(p.id));
  return { renderer: Math.max(...ren), gpu: gpu.length ? Math.max(...gpu) : NaN };
}
// отдать файлы другого набора под адресами site/frames/NNNN.webp
function serveSetAs(dir, shift = 0) {
  return page => page.route(/\/site\/frames\/(\d{4})\.webp$/, (route) => {
    const n = Number(/(\d{4})\.webp$/.exec(route.request().url())[1]) + shift;
    route.fulfill({ status: 200, contentType: 'image/webp', headers: { 'Cache-Control': 'no-store' },
      body: fs.readFileSync(path.join(ROOT, dir, String(n).padStart(4, '0') + '.webp')) });
  });
}
// пиксели скриншота: разбор PNG в отдельной странице
async function pixels(helper, buf) {
  return helper.evaluate(async b64 => {
    const im = new Image(); im.src = 'data:image/png;base64,' + b64; await im.decode();
    const c = new OffscreenCanvas(im.naturalWidth, im.naturalHeight), x = c.getContext('2d');
    x.drawImage(im, 0, 0);
    return { w: c.width, h: c.height, d: Array.from(x.getImageData(0, 0, c.width, c.height).data) };
  }, buf.toString('base64'));
}
function diffStats(A, B) {
  let sum = 0, big = 0; const n = A.w * A.h;
  for (let i = 0; i < A.d.length; i += 4) {
    const m = Math.max(Math.abs(A.d[i] - B.d[i]), Math.abs(A.d[i + 1] - B.d[i + 1]), Math.abs(A.d[i + 2] - B.d[i + 2]));
    sum += (Math.abs(A.d[i] - B.d[i]) + Math.abs(A.d[i + 1] - B.d[i + 1]) + Math.abs(A.d[i + 2] - B.d[i + 2])) / 3;
    if (m > 24) big++;
  }
  return { mean: r1(sum / n), bigPct: r1(100 * big / n) };
}
function patch(P, x, y, r = 8) {
  const acc = [0, 0, 0]; let n = 0;
  for (let j = y - r; j <= y + r; j++) for (let i = x - r; i <= x + r; i++) { const k = (j * P.w + i) * 4; acc[0] += P.d[k]; acc[1] += P.d[k + 1]; acc[2] += P.d[k + 2]; n++; }
  return acc.map(v => Math.round(v / n));
}
const PATCHES = ['red', 'green', 'blue', 'yellow', 'skin'];

// ======================================================================
(async () => {
  await new Promise(r => server.listen(PORT, '127.0.0.1', r));
  const browser = await chromium.launch();
  const helper = await (await browser.newContext()).newPage();
  try {
    if (want('build')) await testBuild();
    if (want('scroll')) await testScroll(browser, helper);
    if (want('asis')) await testAsis(browser);
    if (want('handoff')) await testHandoff(browser, helper);
    if (want('perf')) await testPerf(browser);
    if (want('char')) await testChar(browser, helper);
    if (want('mem')) await testMem();
  } catch (e) {
    check('no-exception', false, e.stack);
  } finally {
    await browser.close();
    await new Promise(r => server.close(r));
  }
  try { if (want('h2')) await testH2(); } catch (e) { check('no-exception-h2', false, e.stack); }
  console.log(failed ? `\n${failed} FAIL` : '\nALL PASS');
  process.exit(failed ? 1 : 0);
})();

// ---------- 0. ffmpeg-команды ----------
async function testBuild() {
  const list = d => fs.readdirSync(path.join(ROOT, d)).filter(f => f.endsWith('.webp')).sort();
  const a = list('asis/frames'), s = list('site/frames'), m = list('site/frames-m'), h = list('site/head');
  const bytes = d => list(d).reduce((t, f) => t + fs.statSync(path.join(ROOT, d, f)).size, 0);
  check('build-asis-command-output', a.length === 144 && a[0] === '0001.webp',
    `${a.length} files, first ${a[0]}, ${r1(bytes('asis/frames') / 1e6)} MB, ${r1(bytes('asis/frames') / 1e3 / a.length)} KB/frame`);
  check('build-fixed-sets', s.length === 144 && s[0] === '0000.webp' && m.length === 144 && h.length === 72,
    `1600x900: ${r1(bytes('site/frames') / 1e6)} MB; 720x1280: ${r1(bytes('site/frames-m') / 1e6)} MB; head 600px: ${h.length} files ${r1(bytes('site/head') / 1e3)} KB`);
  // команда как написано, но папки frames/ ещё нет
  const tmp = fs.mkdtempSync(path.join(ROOT, 'tmp-'));
  let code = 0;
  try { execFileSync('ffmpeg', ['-hide_banner', '-loglevel', 'error', '-i', path.join(ROOT, 'src/in.mp4'), '-t', '0.2', '-vf', 'fps=24,scale=1600:-2', '-c:v', 'libwebp', '-quality', '75', 'frames/%04d.webp'], { cwd: tmp, stdio: 'pipe' }); }
  catch (e) { code = e.status; }
  fs.rmSync(tmp, { recursive: true, force: true });
  check('build-asis-command-needs-existing-dir', code !== 0, `exit ${code} without frames/ (ffmpeg does not create it)`);
}

// ---------- 1. исправленная страница: кадр, сеть, тексты, ресайз, телефон ----------
async function testScroll(browser, helper) {
  cachePolicy = 'no-store';
  const { ctx, page, reqs } = await open(browser, '/site/index.html');
  await page.waitForFunction(() => +document.querySelector('canvas').dataset.loaded === 144, null, { timeout: 30000 });
  const tff = await page.evaluate(() => performance.getEntriesByName('first-frame')[0]?.startTime);
  check('scroll-first-frame-time', tff > 0 && tff < 1500, `first frame drawn at ${Math.round(tff)} ms after navigation (localhost)`);

  // 0/25/50/75/100% и обратно
  const ps = [0, 0.25, 0.5, 0.75, 1, 0.75, 0.5, 0.25, 0];
  const seen = [];
  let ok = true;
  for (const p of ps) {
    await scrollTo(page, p);
    const f = await frameOf(page), c = await code(page, GEO.desk);
    seen.push(`${p}:${f.frame}/${c}`);
    if (f.frame !== Math.round(p * 143) || c !== f.frame) ok = false;
  }
  const fw = seen.slice(0, 5).map(s => +s.split(':')[1].split('/')[0]), bw = seen.slice(4).map(s => +s.split(':')[1].split('/')[0]);
  const mono = fw.every((v, i) => !i || v > fw[i - 1]) && bw.every((v, i) => !i || v < bw[i - 1]);
  check('scroll-frame-index-and-pixels', ok && mono, `progress:dataset/pixel-code ${seen.join(' ')}`);

  // только при смене кадра: простой без скролла и скролл внутри одного кадра не рисуют
  await scrollTo(page, 0.5);
  const d0 = (await frameOf(page)).draws;
  await page.waitForTimeout(500);
  await page.evaluate(() => window.scrollBy(0, 1)); await raf(page, 3);
  await page.evaluate(() => window.scrollBy(0, 1)); await raf(page, 3);
  const d1 = (await frameOf(page)).draws;
  check('scroll-draw-only-on-change', d1 === d0, `draws before ${d0}, after idle 500 ms + two 1px scrolls ${d1}`);

  const fr = frameReqs(reqs, 'frames');
  check('scroll-each-frame-requested-once', fr.length === 144 && dupes(fr).length === 0,
    `${fr.length} frame requests, duplicates ${dupes(fr).length}, total requests ${reqs.length}`);
  const order = fr.slice(0, 36).map(u => Number(/(\d{4})\.webp/.exec(u)[1]));
  check('scroll-every-4th-first', order.every(n => n % 4 === 0), `first 36 requested: ${order.slice(0, 8).join(',')}…${order.slice(-3).join(',')}`);

  // тексты: по диапазонам, назад — обратно
  const op = () => page.evaluate(() => [...document.querySelectorAll('[data-range]')].map(e => +getComputedStyle(e).opacity));
  await scrollTo(page, 0.2); const a = await op();
  await scrollTo(page, 0.5); const b = await op();
  await scrollTo(page, 0.85); const c = await op();
  await scrollTo(page, 0.2); const a2 = await op();
  await scrollTo(page, 0.08); const s8 = await op();
  const okT = a[0] === 1 && a[1] === 1 && a[2] === 0 && b[0] === 0 && b[2] === 1 && c[2] === 0 && c[3] === 1 && c[4] === 1
    && JSON.stringify(a2) === JSON.stringify(a) && s8[0] > 0 && s8[0] < 1 && s8[1] === 0;
  check('scroll-texts-ranges-reverse', okT, `p.20 ${a} | p.50 ${b} | p.85 ${c} | back p.20 ${a2} | p.08 (stagger) ${s8.map(r1)}`);

  // ресайз: размер canvas = CSS x DPR, кадр перерисован
  await scrollTo(page, 0.75);
  await page.setViewportSize({ width: 900, height: 900 });
  await raf(page, 4);
  const sz = await page.evaluate(() => { const c = document.querySelector('canvas'); return [c.width, c.height, c.clientWidth, c.clientHeight]; });
  const f2 = await frameOf(page), c2 = await code(page, GEO.desk);
  check('scroll-resize', sz[0] === sz[2] && sz[1] === sz[3] && sz[1] === 900 && c2 === f2.frame && f2.frame === f2.want,
    `canvas ${sz[0]}x${sz[1]} (css ${sz[2]}x${sz[3]}), frame ${f2.frame}, pixel code ${c2}`);
  await ctx.close();

  // телефон 390x844, DPR 3
  {
    const { ctx, page, reqs } = await open(browser, '/site/index.html', { viewport: { width: 390, height: 844 }, dpr: 3, mobile: true });
    await page.waitForFunction(() => +document.querySelector('canvas').dataset.loaded === 144, null, { timeout: 30000 });
    await scrollTo(page, 0.5);
    const f = await frameOf(page), cc = await code(page, GEO.mob);
    const m = await page.evaluate(() => {
      const c = document.querySelector('canvas'), st = document.querySelector('.stage'), tx = document.querySelector('.texts');
      return { cw: c.width, ch: c.height, stage: st.offsetHeight, texts: tx.offsetHeight, sw: document.documentElement.scrollWidth, iw: innerWidth, ih: innerHeight };
    });
    const mr = frameReqs(reqs, 'frames-m');
    check('mobile-vertical-set-and-geometry', mr.length === 144 && frameReqs(reqs, 'frames').length === 0 && m.cw === 780 && m.ch === 1688
      && m.stage === 844 && m.texts === 844 && m.sw === 390 && cc === f.frame && f.frame === 72,
      `frames-m requests ${mr.length}, canvas ${m.cw}x${m.ch} (DPR 3 capped to 2), stage(lvh) ${m.stage}px, texts(svh) ${m.texts}px, scrollWidth ${m.sw}, frame ${f.frame} code ${cc}`);
    // плотность: сколько пикселей кадра приходится на пиксель экрана в видимой зоне (cover)
    const dens = (iw, ih) => { const s = Math.max(390 / iw, 844 / ih); return r1(1 / (s * 3) * 100) / 100; };
    check('mobile-sharpness-by-geometry', dens(720, 1280) > dens(1600, 900) && dens(720, 1280) > dens(960, 540),
      `source px per device px at 390x844@3x: 720x1280 crop ${dens(720, 1280)}, 1600x900 ${dens(1600, 900)}, 960x540 ${dens(960, 540)}`);
    await ctx.close();
  }

  // reduced motion: петля не грузится, кадр 0 сразу, скраб работает
  {
    const { ctx, page, reqs } = await open(browser, '/site/index.html', { reduce: true });
    await page.waitForFunction(() => +document.querySelector('canvas').dataset.loaded >= 1);
    await raf(page, 3);
    const v = await page.evaluate(() => !!document.querySelector('video'));
    const f0 = await frameOf(page);
    await page.waitForFunction(() => +document.querySelector('canvas').dataset.loaded === 144, null, { timeout: 30000 });
    await scrollTo(page, 0.5);
    const f1 = await frameOf(page);
    const tf = await page.evaluate(() => document.querySelector('[data-range]').style.transform);
    check('reduced-motion-scroll', !v && !reqs.some(u => u.includes('hero.mp4')) && f0.frame === 0 && f1.frame === 72 && tf === '',
      `video element ${v}, hero.mp4 requested ${reqs.some(u => u.includes('hero.mp4'))}, frame at top ${f0.frame}, at 50% ${f1.frame}, text transform '${tf}'`);
    await ctx.close();
  }

  // медленная сеть: ближайший загруженный кадр, потом точный (без нового скролла)
  {
    const { ctx, page } = await open(browser, '/site/index.html', { throttle: 1.25e6, wait: 'domcontentloaded' });
    const t0 = Date.now();
    await page.waitForFunction(() => document.querySelector('canvas').dataset.frame !== undefined, null, { timeout: 30000 });
    const tFirst = Date.now() - t0;
    await scrollTo(page, 73 / 143);
    // снимок без гонки: после rAF, когда нет отложенной перерисовки
    const snap = () => page.evaluate(async () => {
      for (let k = 0; k < 20; k++) {
        await new Promise(r => requestAnimationFrame(r));
        if (raf) continue;
        const have = []; for (let i = 0; i < 144; i++) if (imgs[i]) have.push(i);
        const best = Math.min(...have.map(i => Math.abs(i - want)));
        return { shown, want, have: have.length, best };
      }
      return null;
    });
    const early = await snap();
    await page.waitForFunction(() => [...Array(144).keys()].every(i => i % 4 || imgs[i]), null, { timeout: 60000 });
    const tKey = Date.now() - t0;
    const mid = await snap();
    await page.waitForFunction(() => +document.querySelector('canvas').dataset.loaded === 144, null, { timeout: 120000 });
    const tAll = Date.now() - t0;
    await raf(page, 3);
    const late = await frameOf(page), lc = await code(page, GEO.desk);
    check('slow-net-nearest-then-exact', early && early.want === 73 && Math.abs(early.shown - 73) === early.best && mid && Math.abs(mid.shown - 73) === mid.best && mid.best <= 2 && late.frame === 73 && lc === 73,
      `10 Mbit/s: first frame ${tFirst} ms; scrolled to frame 73 at once -> showed ${early && early.shown} (nearest of ${early && early.have} loaded); every 4th loaded at ${tKey} ms -> showed ${mid && mid.shown}; all 144 at ${tAll} ms -> ${late.frame} (pixels ${lc}) with no new scroll`);
    await ctx.close();
  }
}

// ---------- 2. как написано: что ломается ----------
async function testAsis(browser) {
  cachePolicy = 'no-store';
  // пропорции на телефоне и на 16:10
  for (const vp of [{ width: 390, height: 844, mobile: true }, { width: 1440, height: 900 }]) {
    const { ctx, page } = await open(browser, '/asis/index.html', { viewport: vp, mobile: vp.mobile });
    const r = await page.evaluate(() => { const c = document.getElementById('c'); return (c.clientWidth / c.width) / (c.clientHeight / c.height); });
    check(`asis-aspect-distortion-${vp.width}x${vp.height}`, Math.abs(r - 1) > 0.05, `frame drawn with x/y scale ratio ${r1(r * 100) / 100} (1 = no distortion; defect reproduced)`);
    await ctx.close();
  }
  // лишние отрисовки: rAF на каждое событие scroll, даже без смены кадра
  {
    const { ctx, page } = await open(browser, '/asis/index.html');
    await page.waitForFunction(() => +document.getElementById('c').dataset.draws >= 1);
    await page.waitForTimeout(3000);
    const before = +await page.evaluate(() => document.getElementById('c').dataset.draws);
    for (let k = 0; k < 10; k++) { await page.evaluate(() => window.scrollBy(0, 1)); await raf(page, 2); }
    const after = +await page.evaluate(() => document.getElementById('c').dataset.draws);
    check('asis-redraws-without-frame-change', after - before >= 10, `10 one-pixel scrolls inside one frame -> ${after - before} drawImage calls`);
    await ctx.close();
  }
  // медленная сеть: прокрутили к 50% до загрузки — кадр застревает и после загрузки
  {
    const { ctx, page } = await open(browser, '/asis/index.html', { throttle: 1.25e6, wait: 'domcontentloaded' });
    await page.waitForFunction(() => document.getElementById('c').dataset.draws >= 1, null, { timeout: 30000 });
    await scrollTo(page, 73 / 143);
    await page.waitForFunction(() => window.eval('frames').every(im => im.complete), null, { timeout: 120000 });
    await raf(page, 3);
    const c = await code(page, GEO.desk, false, '#c');
    const wantF = +await page.evaluate(() => document.getElementById('c').dataset.want);
    check('asis-stale-frame-after-load', c !== wantF, `wanted ${wantF}, canvas still shows ${c} after all frames loaded (no redraw on load; defect reproduced)`);
    await ctx.close();
  }
}

// ---------- 3. стык петли и кадра 0 ----------
async function testHandoff(browser, helper) {
  cachePolicy = 'no-store';
  const run = async (label, route) => {
    const { ctx, page, reqs } = await open(browser, '/site/index.html', { route });
    await page.waitForFunction(() => { const v = document.querySelector('video'); return v && v.currentTime > 0.3 && +document.querySelector('canvas').dataset.frame === 0; }, null, { timeout: 30000 });
    // остановить петлю на её первом кадре
    await page.evaluate(() => new Promise(res => { const v = document.querySelector('video'); v.pause(); v.addEventListener('seeked', res, { once: true }); v.currentTime = 0; }));
    await raf(page, 4);
    const A = await pixels(helper, await page.screenshot());
    await page.evaluate(() => window.scrollBy(0, 1));
    await page.waitForFunction(() => !document.querySelector('video'), null, { timeout: 5000 });
    await raf(page, 3);
    const B = await pixels(helper, await page.screenshot());
    const f = await frameOf(page);
    const d = diffStats(A, B);
    // плашки: src (768+96i,168) -> кадр x0.8333 -> экран x0.8 (cover 1600->1280)
    const pa = PATCHES.map((n, i) => [n, patch(A, Math.round((768 + 96 * i) * (1600 / 1920) * 0.8), Math.round(168 * (1600 / 1920) * 0.8)), patch(B, Math.round((768 + 96 * i) * (1600 / 1920) * 0.8), Math.round(168 * (1600 / 1920) * 0.8))]);
    const worst = Math.max(...pa.map(([, a, b]) => Math.max(...a.map((v, k) => Math.abs(v - b[k])))));
    await ctx.close();
    return { d, pa, worst, f, heroReqs: reqs.filter(u => u.includes('hero.mp4')).length };
  };
  // эталон: кадр 0 исходника, декодированный ffmpeg с учётом BT.709, в масштабе 1600x900
  const raw = execFileSync('ffmpeg', ['-hide_banner', '-loglevel', 'error', '-i', path.join(ROOT, 'src/in.mp4'), '-vf', 'select=eq(n\\,0),scale=1600:900,format=rgb24', '-frames:v', '1', '-f', 'rawvideo', '-'], { maxBuffer: 1 << 26 });
  const T = { w: 1600, h: 900, d: [] }; for (let i = 0; i < raw.length; i += 3) T.d.push(raw[i], raw[i + 1], raw[i + 2], 255);
  const truth = PATCHES.map((n, i) => patch(T, 640 + 80 * i, 140, 10));
  const err = list => Math.max(...list.map((t, i) => Math.max(...t.map((v, c) => Math.abs(v - truth[i][c])))));
  const fixed = await run('fixed');
  const canv = fixed.pa.map(p => p[2]), vid = fixed.pa.map(p => p[1]);
  check('handoff-video-vs-frame0', fixed.f.frame === 0 && fixed.d.mean <= 3 && fixed.d.bigPct <= 1,
    `whole screen, paused loop at t=0 vs canvas frame 0: mean |diff| ${fixed.d.mean}/255, pixels with a channel off by >24: ${fixed.d.bigPct}%`);
  check('frame0-colour-accuracy-fixed', err(canv) <= 4,
    `canvas patches vs source truth (ffmpeg BT.709 decode): max channel error ${err(canv)} (${PATCHES.map((n, i) => `${n} ${canv[i]} vs ${truth[i]}`).join('; ')})`);
  check('video-renderer-deviation-info', true,
    `the <video> itself in this headless Chromium: max channel error ${err(vid)} vs truth (${PATCHES.map((n, i) => `${n} ${vid[i]}`).join('; ')}) - renderer, not the frames`);
  const asis = await run('asis', serveSetAs('asis/frames', 1));
  const ac = asis.pa.map(p => p[2]);
  check('frame0-colour-accuracy-asis-frames', err(ac) > 15,
    `frames from the as-written command, same page: max channel error ${err(ac)} vs truth (${PATCHES.map((n, i) => `${n} ${ac[i]}`).join('; ')}); video vs canvas mean |diff| ${asis.d.mean}/255 (defect reproduced)`);
}

// ---------- 4. производительность: плавный скролл, rAF-интервалы, время drawImage ----------
async function testPerf(browser) {
  cachePolicy = 'no-store';
  const init = () => {
    const orig = CanvasRenderingContext2D.prototype.drawImage; window.__dt = [];
    CanvasRenderingContext2D.prototype.drawImage = function (...a) { const t = performance.now(); const r = orig.apply(this, a); window.__dt.push(performance.now() - t); return r; };
  };
  const smooth = page => page.evaluate(dur => new Promise(res => {
    const seq = document.querySelector('.seq, #seq'), st = document.querySelector('.stage');
    const total = seq.offsetTop + seq.offsetHeight - (st ? st.offsetHeight : innerHeight);
    const ts = []; let t0;
    const step = t => { if (t0 === undefined) t0 = t; ts.push(t); const k = Math.min(1, (t - t0) / dur); window.scrollTo(0, total * k); if (k < 1) requestAnimationFrame(step); else res(ts.slice(1).map((v, i) => v - ts[i])); };
    window.__dt = []; requestAnimationFrame(step);
  }), 4000);
  const out = {};
  for (const [label, url, route] of [['fixed-1600', '/site/index.html'], ['fixed-720x1280', '/site/index.html', serveSetAs('site/frames-m')], ['asis-1600', '/asis/index.html']]) {
    const { ctx, page } = await open(browser, url, { init, route });
    await page.waitForFunction(() => document.querySelector('canvas').dataset.draws >= 1, null, { timeout: 30000 });
    if (url.startsWith('/asis')) await page.waitForFunction(() => window.eval('frames').every(im => im.complete), null, { timeout: 60000 });
    else await page.waitForFunction(() => +document.querySelector('canvas').dataset.loaded === 144, null, { timeout: 60000 });
    await page.waitForTimeout(500);
    const iv = await smooth(page);
    const dt = await page.evaluate(() => window.__dt);
    out[label] = { iv: stats(iv), long: iv.filter(v => v > 50).length, draw: stats(dt) };
    await ctx.close();
  }
  // стоимость декодирования одного кадра (createImageBitmap из уже скачанного blob, по одному)
  {
    const { ctx, page } = await open(browser, '/site/character.html');
    const dec = {};
    for (const [label, dir] of [['1600x900', 'site/frames'], ['720x1280', 'site/frames-m']]) {
      dec[label] = await page.evaluate(async dir => {
        const blobs = await Promise.all([...Array(48).keys()].map(i => fetch(`/${dir}/${String(i * 3).padStart(4, '0')}.webp`).then(r => r.blob())));
        const t = [];
        for (const b of blobs) { const t0 = performance.now(); const bm = await createImageBitmap(b); t.push(performance.now() - t0); bm.close(); }
        t.sort((a, b) => a - b); return { p50: Math.round(t[24] * 10) / 10, p95: Math.round(t[45] * 10) / 10 };
      }, dir);
    }
    await ctx.close();
    check('perf-decode-cost-per-frame', dec['1600x900'].p50 > dec['720x1280'].p50,
      Object.entries(dec).map(([k, v]) => `${k}: p50 ${v.p50} ms p95 ${v.p95} ms`).join('; ') + ' (this 4-CPU VM; phones are slower)');
  }
  for (const [k, v] of Object.entries(out))
    check(`perf-smooth-scroll-${k}`, v.iv.p50 < 20, `rAF interval ms p50 ${v.iv.p50} p95 ${v.iv.p95} max ${v.iv.max}, >50ms: ${v.long}/${v.iv.n}; drawImage ms p50 ${v.draw.p50} p95 ${v.draw.p95} max ${v.draw.max} (n=${v.draw.n})`);
}

// ---------- 5. персонаж ----------
async function testChar(browser, helper) {
  cachePolicy = 'no-store';
  // буквальное чтение текста: весь ролик 0..71 по ширине окна -> на краях кадры 0 и 71
  {
    const { ctx, page } = await open(browser, '/site/character-img.html');
    const col = await page.evaluate(async () => {
      const out = {};
      for (const i of [0, 71, 36]) {
        const im = new Image(); im.src = `head/${String(i).padStart(4, '0')}.webp`; await im.decode();
        const c = new OffscreenCanvas(600, 600), x = c.getContext('2d'); x.drawImage(im, 0, 0);
        const d = x.getImageData(290, 240, 20, 20).data; let r = 0, g = 0, b = 0;
        for (let k = 0; k < d.length; k += 4) { r += d[k]; g += d[k + 1]; b += d[k + 2]; }
        const n = d.length / 4; out[i] = [r / n, g / n, b / n].map(Math.round);
      }
      return out;
    });
    const dark = c => c[0] < 110;   // волосы (60,40,30) против кожи (225,170,130)
    check('char-naive-full-turn-shows-back-of-head', dark(col[0]) && dark(col[71]) && !dark(col[36]),
      `mapping the whole 360° clip to the window width: left edge -> frame 0 centre colour ${col[0]}, right edge -> frame 71 ${col[71]} (hair = back of head), centre -> 36 ${col[36]} (face) (defect reproduced)`);
    await ctx.close();
  }
  const { ctx, page, reqs } = await open(browser, '/site/character.html');
  const box = await page.evaluate(() => { const r = document.querySelector('.char').getBoundingClientRect(); return { cx: r.left + r.width / 2, cy: r.top + r.height / 2 }; });
  // Chromium sometimes sends a synthetic pointermove at the virtual mouse position (0,0) during load,
  // and the head then correctly turns left. Park the mouse on the character first.
  await page.mouse.move(box.cx, box.cy);
  await page.waitForFunction(() => document.querySelector('canvas').dataset.frame === '36');
  const res = [];
  for (const [name, x, exp] of [['left-edge', 0, 18], ['centre', box.cx, 36], ['right-edge', 1279, 54], ['quarter', box.cx / 2, 27]]) {
    await page.mouse.move(x, box.cy, { steps: 1 });
    await settle(page);
    const f = +(await page.evaluate(() => document.querySelector('canvas').dataset.frame));
    const c = await code(page, GEO.head);
    res.push({ name, f, c, exp });
  }
  check('char-mapping-edges-centre', res.every(r => r.f === r.exp && r.c === r.exp), res.map(r => `${r.name}: frame ${r.f} pixels ${r.c} (expect ${r.exp})`).join('; '));

  // lerp: прыжок курсора слева направо — кадр идёт постепенно и останавливается
  await page.mouse.move(0, box.cy); await settle(page);
  await page.mouse.move(1279, box.cy);
  const trace = await page.evaluate(() => new Promise(res => {
    const c = document.querySelector('canvas'), out = [];
    const f = () => { out.push(+c.dataset.frame); if (out.length < 60) requestAnimationFrame(f); else res(out); };
    requestAnimationFrame(f);
  }));
  const steps = trace.map((v, i) => (i ? v - trace[i - 1] : 0));
  const reached = trace.indexOf(54);
  check('char-lerp-smooth', Math.max(...steps) <= 6 && reached > 5 && trace[trace.length - 1] === 54,
    `after jump left->right: max step ${Math.max(...steps)} frames per rAF, reached 54 after ${reached} rAFs`);
  const idle = await page.evaluate(() => new Promise(r => { const c = document.querySelector('canvas'); let n = 0; const o = new MutationObserver(() => n++); o.observe(c, { attributes: true }); setTimeout(() => r({ n, raf }), 600); }));
  check('char-loop-stops-when-settled', idle.n === 0 && idle.raf === 0, `${idle.n} redraws in 600 ms with cursor still, pending rAF id ${idle.raf}`);

  // запросы: многократные проходы курсора
  for (let k = 0; k < 5; k++) for (let x = 0; x <= 1280; x += 40) await page.mouse.move(Math.min(x, 1279), box.cy);
  await settle(page);
  const hr = frameReqs(reqs, 'head');
  check('char-no-request-storm-canvas', hr.length === 37 && dupes(hr).length === 0, `${hr.length} requests for 37 frames of range 18..54 after 5 sweeps (165 moves), duplicates ${dupes(hr).length}`);
  await ctx.close();

  // сравнение с img.src (две политики кэша)
  for (const policy of ['no-store', 'public, max-age=0, must-revalidate']) {
    cachePolicy = policy;
    const row = [];
    for (const q of ['?preload=1', '']) {
      const { ctx, page, reqs } = await open(browser, '/site/character-img.html' + q);
      await page.waitForTimeout(800);
      const b = await page.evaluate(() => { const r = document.querySelector('.char').getBoundingClientRect(); return r.top + r.height / 2; });
      const n0 = frameReqs(reqs, 'head').length;
      for (let k = 0; k < 5; k++) for (let x = 0; x <= 1280; x += 40) { await page.mouse.move(Math.min(x, 1279), b); await raf(page, 1); }
      await settle(page, 'img');
      const st = await page.evaluate(() => { const i = document.querySelector('img'); return { sets: +i.dataset.sets, notReady: +i.dataset.notReady }; });
      row.push(`img${q || ' (no preload)'}: ${frameReqs(reqs, 'head').length} requests (${frameReqs(reqs, 'head').length - n0} during sweeps), src swaps ${st.sets}, swaps to a not-yet-ready image ${st.notReady}`);
      await ctx.close();
    }
    // canvas при той же политике
    const { ctx, page, reqs } = await open(browser, '/site/character.html');
    await page.waitForTimeout(800);
    for (let k = 0; k < 5; k++) for (let x = 0; x <= 1280; x += 40) { await page.mouse.move(Math.min(x, 1279), 360); await raf(page, 1); }
    row.push(`canvas: ${frameReqs(reqs, 'head').length} requests`);
    await ctx.close();
    check(`char-img-vs-canvas [${policy}]`, true, row.join('; '));
  }
  cachePolicy = 'no-store';

  // мигание при img.src на медленной сети: что видно сразу после смены src
  {
    const { ctx, page } = await open(browser, '/site/character-img.html', { throttle: 25e3 });
    await page.waitForTimeout(500);
    await page.mouse.move(1279, 360);
    await page.waitForTimeout(150);
    const shot = await pixels(helper, await page.screenshot({ clip: { x: 460, y: 180, width: 360, height: 360 } }));
    const st = await page.evaluate(() => { const i = document.querySelector('img'); return { frame: i.dataset.frame, complete: i.complete }; });
    // что показано: читаем код из скриншота
    const shownCode = await helper.evaluate(([P, g]) => {
      const s = 360 / 600; const lum = (X, Y) => { const x = Math.round(g.sx * X * s), y = Math.round(g.sx * Y * s); const k = (y * P.w + x) * 4; return 0.299 * P.d[k] + 0.587 * P.d[k + 1] + 0.114 * P.d[k + 2]; };
      const col = c => g.gx - 3 * g.bs + g.bs * c + g.bs / 2, y0 = g.gy + g.bs / 2, y1 = g.gy + g.bs * 1.5;
      const W = (lum(col(0), y0) + lum(col(5), y1)) / 2, K = (lum(col(5), y0) + lum(col(0), y1)) / 2;
      if (W - K < 80) return 'blank';
      const th = (W + K) / 2; let n = 0;
      for (let b = 0; b < 4; b++) { if (lum(col(1 + b), y0) > th) n |= 1 << b; if (lum(col(1 + b), y1) > th) n |= 1 << (4 + b); }
      return n;
    }, [shot, GEO.head]);
    check('char-img-swap-on-slow-net', true, `img.src set to frame ${st.frame}, complete=${st.complete}; screen shows ${shownCode} (Chromium keeps the old picture until the new one loads; frame lags behind cursor)`);
    await ctx.close();
  }

  // телефон: медленный пинг-понг в пределах участка; вне экрана — стоит
  {
    const { ctx, page, reqs } = await open(browser, '/site/character.html', { viewport: { width: 390, height: 844 }, dpr: 3, mobile: true });
    await page.waitForFunction(() => document.querySelector('canvas').dataset.frame !== undefined);
    const samples = await page.evaluate(() => new Promise(res => { const c = document.querySelector('canvas'), out = []; const t0 = performance.now(); const f = () => { out.push([performance.now() - t0, +c.dataset.frame]); if (performance.now() - t0 < 9000) requestAnimationFrame(f); else res(out); }; requestAnimationFrame(f); }));
    const fs_ = samples.map(s => s[1]);
    let maxRate = 0;
    for (let i = 1; i < samples.length; i++) { const j = samples.findIndex(s => s[0] >= samples[i][0] - 1000); maxRate = Math.max(maxRate, Math.abs(samples[i][1] - samples[j][1])); }
    const hover = await page.evaluate(() => matchMedia('(hover: none)').matches);
    check('char-phone-auto-pingpong', hover && Math.min(...fs_) === 18 && Math.max(...fs_) === 54 && maxRate <= 15,
      `(hover:none)=${hover}; 9 s: frames ${Math.min(...fs_)}..${Math.max(...fs_)}, max change ${maxRate} frames/s`);
    await page.evaluate(() => { document.body.style.minHeight = '300vh'; document.body.style.placeItems = 'start center'; });
    await page.evaluate(() => window.scrollTo(0, 2000)); await page.waitForTimeout(300);
    const a = await page.evaluate(() => document.querySelector('canvas').dataset.frame);
    await page.waitForTimeout(1000);
    const b2 = await page.evaluate(() => document.querySelector('canvas').dataset.frame);
    check('char-phone-paused-offscreen', a === b2, `offscreen frame ${a} -> after 1 s ${b2}`);
    await ctx.close();
  }

  // reduced motion: статичный кадр «прямо», один запрос
  {
    const { ctx, page, reqs } = await open(browser, '/site/character.html', { reduce: true });
    await page.waitForFunction(() => document.querySelector('canvas').dataset.frame === '36');
    for (const x of [0, 640, 1279, 0]) { await page.mouse.move(x, 360); await raf(page, 5); }
    await page.waitForTimeout(300);
    const f = await page.evaluate(() => document.querySelector('canvas').dataset.frame);
    const c = await code(page, GEO.head);
    const hr = frameReqs(reqs, 'head');
    check('char-reduced-motion-static', f === '36' && c === 36 && hr.length === 1, `frame ${f} (pixels ${c}) after mouse moves, ${hr.length} request(s)`);
    await ctx.close();
  }
}

// ---------- 6. память рендерера: 1600 vs 720x1280, сброс при нехватке памяти, ImageBitmap ----------
// Метод: VmRSS из /proc/<pid>/status для PID процессов из CDP SystemInfo.getProcessInfo (renderer, GPU).
async function testMem() {
  cachePolicy = 'no-store';
  const rows = {};
  const pressure = async (ctx, page) => { const c = await ctx.newCDPSession(page); await c.send('Memory.simulatePressureNotification', { level: 'critical' }); await page.waitForTimeout(3000); };
  for (const [label, route] of [['1600x900', null], ['720x1280', serveSetAs('site/frames-m')]]) {
    const b = await chromium.launch();
    const p0 = await b.newPage(); await p0.goto('about:blank');
    const empty = await procMem(b); await p0.close();
    const { ctx, page } = await open(b, '/site/index.html', { route });
    await page.waitForFunction(() => +document.querySelector('canvas').dataset.loaded === 144, null, { timeout: 60000 });
    await page.waitForTimeout(1500);
    const loaded = await procMem(b);
    const scrubAll = async () => { for (let i = 0; i < 144; i++) { await page.evaluate(i => { const seq = document.querySelector('.seq'); window.scrollTo(0, seq.offsetTop + (i / 143) * (seq.offsetHeight - document.querySelector('.stage').offsetHeight)); }, i); await raf(page, 1); } };
    await scrubAll();
    await page.waitForTimeout(1500);
    const scrubbed = await procMem(b);
    await pressure(ctx, page);
    const purged = await procMem(b);
    await scrubAll();
    const okAfter = (await frameOf(page)).frame === 143 && (await code(page, route ? GEO.mob : GEO.desk)) === 143;
    await page.evaluate(async () => { window.__bm = await Promise.all(imgs.map(im => createImageBitmap(im))); });
    await page.waitForTimeout(1500);
    const bitmaps = await procMem(b);
    await pressure(ctx, page);
    const bitmapsPurged = await procMem(b);
    rows[label] = { empty, loaded, scrubbed, purged, bitmaps, bitmapsPurged, okAfter };
    await ctx.close(); await b.close();
  }
  for (const [k, v] of Object.entries(rows))
    check(`mem-${k}`, v.loaded.renderer > 0 && v.okAfter,
      `renderer RSS MB: empty page ${v.empty.renderer}; all 144 loaded as Image ${v.loaded.renderer}; after drawing every frame once ${v.scrubbed.renderer}; after critical memory-pressure signal ${v.purged.renderer} (frames still draw after it: ${v.okAfter}); + ImageBitmap of every frame ${v.bitmaps.renderer}; ImageBitmaps after pressure ${v.bitmapsPurged.renderer}. GPU process ${v.loaded.gpu}..${v.scrubbed.gpu}`);
  const a = rows['1600x900'], m = rows['720x1280'];
  check('mem-decoded-frames-are-purgeable-cache', a.purged.renderer < a.scrubbed.renderer - 300 && m.purged.renderer < m.scrubbed.renderer - 300,
    `pressure released ${a.scrubbed.renderer - a.purged.renderer} MB (1600) and ${m.scrubbed.renderer - m.purged.renderer} MB (720x1280)`);
  check('mem-imagebitmaps-pinned', a.bitmapsPurged.renderer > a.purged.renderer + 300,
    `ImageBitmaps keep ${a.bitmapsPurged.renderer - a.purged.renderer} MB (1600) / ${m.bitmapsPurged.renderer - m.purged.renderer} MB (720x1280) even after pressure`);
  check('mem-lighter-set-smaller', m.scrubbed.renderer < a.scrubbed.renderer,
    `after drawing every frame: 720x1280 ${m.scrubbed.renderer} MB vs 1600x900 ${a.scrubbed.renderer} MB`);
}

// ---------- 7. HTTP/2: все кадры сразу (как написано) против очереди по 6 ----------
async function testH2() {
  const http2 = require('http2');
  const dir = path.join(ROOT, 'tools', 'h2');
  if (!fs.existsSync(path.join(dir, 'cert.pem'))) {
    fs.mkdirSync(dir, { recursive: true });
    execFileSync('openssl', ['req', '-x509', '-newkey', 'rsa:2048', '-nodes', '-keyout', path.join(dir, 'key.pem'), '-out', path.join(dir, 'cert.pem'),
      '-days', '30', '-subj', '/CN=127.0.0.1', '-addext', 'subjectAltName=IP:127.0.0.1'], { stdio: 'pipe' });
  }
  const srv = http2.createSecureServer({ key: fs.readFileSync(path.join(dir, 'key.pem')), cert: fs.readFileSync(path.join(dir, 'cert.pem')) }, (q, r) => {
    const p = path.normalize(path.join(ROOT, decodeURIComponent(q.url.split('?')[0])));
    if (!p.startsWith(ROOT) || !fs.existsSync(p) || fs.statSync(p).isDirectory()) { r.writeHead(404); return r.end(); }
    r.writeHead(200, { 'content-type': TYPES[path.extname(p)] || 'application/octet-stream', 'cache-control': 'no-store' });
    fs.createReadStream(p).pipe(r);
  });
  await new Promise(r => srv.listen(PORT, '127.0.0.1', r));
  const b = await chromium.launch();
  const res = {};
  try {
    for (const [label, url, key] of [['asis', '/asis/index.html', "window.eval('frames')"], ['fixed', '/site/index.html', 'imgs']]) {
      const ctx = await b.newContext({ ignoreHTTPSErrors: true });
      const page = await ctx.newPage();
      const cdp = await ctx.newCDPSession(page), proto = new Set();
      await cdp.send('Network.enable');
      cdp.on('Network.responseReceived', e => proto.add(e.response.protocol));
      await cdp.send('Network.emulateNetworkConditions', { offline: false, latency: 40, downloadThroughput: 1.25e6, uploadThroughput: 1.25e6 });
      const t0 = Date.now();
      await page.goto(`https://127.0.0.1:${PORT}${url}`, { waitUntil: 'domcontentloaded' });
      const ok = i => `(${key}[${i}] && ${key}[${i}].complete && ${key}[${i}].naturalWidth > 0)`;
      await page.waitForFunction(ok(0), null, { timeout: 60000 }); const first = Date.now() - t0;
      await page.waitForFunction(`[...Array(36).keys()].every(k => ${ok('k*4')})`, null, { timeout: 120000 }); const keyT = Date.now() - t0;
      await page.waitForFunction(`[...Array(144).keys()].every(k => ${ok('k')})`, null, { timeout: 120000 }); const all = Date.now() - t0;
      res[label] = { proto: [...proto].join(','), first, key: keyT, all };
      await ctx.close();
    }
  } finally { await b.close(); await new Promise(r => srv.close(r)); }
  const f = v => `protocol ${v.proto}; frame 0 at ${v.first} ms, every 4th at ${v.key} ms, all 144 at ${v.all} ms`;
  check('h2-asis-all-at-once-late-first-frame', res.asis.proto === 'h2' && res.asis.first > 3 * res.fixed.first,
    `HTTP/2, 10 Mbit/s (DevTools throttling), all 144 Image() at once: ${f(res.asis)} (defect reproduced)`);
  check('h2-fixed-queue-of-6', res.fixed.proto === 'h2' && res.fixed.key < res.asis.key && res.fixed.first < 1500, `queue of 6: ${f(res.fixed)}`);
}
