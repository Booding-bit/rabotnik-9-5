'use strict';
// Checks for the pages built from the recipe text (index.html + scrub.js, character.html): first from the builder's
// text alone (RECIPE-builder.txt), now following the corrected text (RECIPE-final.txt).
// Run:  cd <this folder>; bash build.sh (once); export PATH=/opt/node22/bin:$PATH; node test.cjs [groups]
// Groups: build scroll above anchor slow mobile reduce handoff char mem jank   (default: all but mem/jank; "all" = everything)
// Starts its own static HTTP/1.1 server (Range, switchable Cache-Control) on 127.0.0.1:$PORT (default 8612), root = parent folder,
// so /from-recipe/... and the builder's /site/... are both reachable. PAGE=/site runs the scroll/char checks on the builder's demo.
const { chromium } = require('playwright');
const http = require('http'), fs = require('fs'), path = require('path');
const { execFileSync } = require('child_process');
const sharp = require(path.join(__dirname, '../../node_modules/sharp'));

const ROOT = path.resolve(__dirname, '..');
const PORT = +process.env.PORT || 8612, BASE = `http://127.0.0.1:${PORT}`;
const PAGE = process.env.PAGE || '/from-recipe';
const SCROLL = process.env.SCROLL_PAGE || 'index.html', CHAR = process.env.CHAR_PAGE || 'character.html';
const args = process.argv.slice(2);
const DEFAULT = ['build', 'scroll', 'above', 'anchor', 'slow', 'mobile', 'reduce', 'handoff', 'char'];
const groups = args.length === 0 ? DEFAULT : args.includes('all') ? [...DEFAULT, 'mem', 'jank'] : args;
const want = g => groups.includes(g);

let failed = 0;
const say = (k, n, d) => console.log(`${k} ${n}${d !== undefined && d !== '' ? ': ' + d : ''}`);
const check = (n, ok, d) => { if (!ok) failed++; say(ok ? 'PASS' : 'FAIL', n, d); };
const info = (n, d) => say('INFO', n, d);
const sleep = ms => new Promise(r => setTimeout(r, ms));
const r1 = x => Math.round(x * 10) / 10, r2 = x => Math.round(x * 100) / 100;

// ---------- static server ----------
let cache = 'no-store';
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.webp': 'image/webp', '.mp4': 'video/mp4', '.png': 'image/png', '.css': 'text/css' };
const server = http.createServer((req, res) => {
  let u = decodeURIComponent(req.url.split('?')[0]);
  if (u.endsWith('/')) u += 'index.html';
  const f = path.join(ROOT, u);
  if (!f.startsWith(ROOT)) { res.writeHead(403); return res.end(); }
  fs.stat(f, (err, st) => {
    if (err || !st.isFile()) { res.writeHead(404); return res.end(); }
    const h = { 'Content-Type': TYPES[path.extname(f)] || 'application/octet-stream', 'Cache-Control': cache, 'Accept-Ranges': 'bytes' };
    const m = /bytes=(\d*)-(\d*)/.exec(req.headers.range || '');
    if (m && (m[1] || m[2])) {
      let a = m[1] ? +m[1] : Math.max(0, st.size - +m[2]), b = m[1] && m[2] ? Math.min(+m[2], st.size - 1) : st.size - 1;
      if (a >= st.size) { res.writeHead(416, { 'Content-Range': `bytes */${st.size}` }); return res.end(); }
      res.writeHead(206, { ...h, 'Content-Range': `bytes ${a}-${b}/${st.size}`, 'Content-Length': b - a + 1 });
      if (req.method === 'HEAD') return res.end();
      return fs.createReadStream(f, { start: a, end: b }).pipe(res);
    }
    res.writeHead(200, { ...h, 'Content-Length': st.size });
    if (req.method === 'HEAD') return res.end();
    fs.createReadStream(f).pipe(res);
  });
});

// ---------- page helpers ----------
const raf = (page, n = 2) => page.evaluate(n => new Promise(r => { const f = () => (--n <= 0 ? r() : requestAnimationFrame(f)); requestAnimationFrame(f); }), n);
const INIT = () => {
  try { performance.setResourceTimingBufferSize(5000); } catch (e) {}
  const o = window.requestAnimationFrame.bind(window);
  window.__raf = 0;
  window.requestAnimationFrame = cb => { window.__raf++; return o(cb); };
};
async function newPage(browser, opts = {}) {
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 720 }, ...opts });
  const page = await ctx.newPage();
  await page.addInitScript(INIT);
  page.reqs = [];
  page.errors = [];
  page.on('request', r => page.reqs.push({ t: Date.now(), url: r.url() }));
  page.on('pageerror', e => page.errors.push(String(e)));
  page.on('console', m => { if (m.type() === 'error') page.errors.push(m.text()); });
  return { ctx, page };
}
const frameReqs = (page, d) => page.reqs.map(r => r.url).filter(u => new RegExp(`/${d}/\\d{4}\\.webp$`).test(u));
const dupes = list => { const m = new Map(); list.forEach(u => m.set(u, (m.get(u) || 0) + 1)); return [...m].filter(([, n]) => n > 1); };
const idx = u => +u.match(/(\d{4})\.webp/)[1];
// scroll geometry of the frame section (generic: the first canvas, its sticky parent, its section)
const geo = page => page.evaluate(() => {
  const c = document.querySelector('canvas'), sec = c.closest('section'), stage = c.parentElement;
  const r = sec.getBoundingClientRect();
  return { top: r.top + scrollY, H: sec.offsetHeight, S: stage.offsetHeight, vh: innerHeight, y: scrollY, cw: c.width, ch: c.height,
           ccw: c.clientWidth, cch: c.clientHeight, dpr: devicePixelRatio, frame: +c.dataset.frame, want: +c.dataset.want, draws: +c.dataset.draws || 0 };
});
const expected = g => Math.round(Math.min(1, Math.max(0, (g.y - g.top) / (g.H - g.S))) * 143);
async function scrollP(page, p) {
  const g = await geo(page);
  await page.evaluate(y => scrollTo(0, y), Math.round(g.top + p * (g.H - g.S)));
  await raf(page, 3);
  return geo(page);
}
const loadedCount = (page, d) => page.evaluate(d => performance.getEntriesByType('resource').filter(e => new RegExp(`/${d}/\\d{4}\\.webp$`).test(e.name)).length, d);
async function waitLoaded(page, d, n, ms = 30000) {
  const t0 = Date.now();
  while (Date.now() - t0 < ms) { if (await loadedCount(page, d) >= n) return true; await sleep(100); }
  return false;
}
// Mean |diff| per channel between the canvas and reference renders of frames k-1, k, k+1 (same cover transform).
const pixelDiff = (page, k, d, cover = true, sel = 'canvas', n = d.startsWith('head') ? 72 : 144) => page.evaluate(async ({ k, d, cover, sel, n }) => {
  const c = document.querySelector(sel), W = c.width, H = c.height;
  const a = c.getContext('2d').getImageData(0, 0, W, H).data, out = {};
  for (const j of [k - 1, k, k + 1]) {
    if (j < 0 || j >= n) continue;
    const im = new Image(); im.src = `${d}/${String(j).padStart(4, '0')}.webp?ref`;
    try { await im.decode(); } catch (e) { continue; }
    const o = document.createElement('canvas'); o.width = W; o.height = H;
    const x = o.getContext('2d');
    if (cover) { const s = Math.max(W / im.naturalWidth, H / im.naturalHeight), w = im.naturalWidth * s, h = im.naturalHeight * s; x.drawImage(im, (W - w) / 2, (H - h) / 2, w, h); }
    else x.drawImage(im, 0, 0, W, H);
    const b = x.getImageData(0, 0, W, H).data;
    let s = 0; for (let n = 0; n < a.length; n += 4) s += Math.abs(a[n] - b[n]) + Math.abs(a[n + 1] - b[n + 1]) + Math.abs(a[n + 2] - b[n + 2]);
    out[j] = Math.round(s / (a.length / 4 * 3) * 1000) / 1000;
  }
  return out;
}, { k, d, cover, sel, n });
const pixOk = (diffs, k) => diffs[k] !== undefined && diffs[k] < 0.5 && Object.entries(diffs).every(([j, v]) => +j === k || v > diffs[k]);
async function shotDiff(bufA, bufB) {
  const A = await sharp(bufA).raw().toBuffer({ resolveWithObject: true }), B = await sharp(bufB).raw().toBuffer();
  let sum = 0, big = 0; const n = A.info.width * A.info.height, ch = A.info.channels;
  for (let p = 0; p < n; p++) {
    let m = 0;
    for (let c = 0; c < 3; c++) { const d = Math.abs(A.data[p * ch + c] - B[p * ch + c]); sum += d; if (d > m) m = d; }
    if (m > 24) big++;
  }
  return { mean: r2(sum / (n * 3)), bigPct: r2(big / n * 100) };
}

// ---------- groups ----------
async function gBuild() {
  const dir = __dirname;
  for (const [d, n] of [['frames', 144], ['frames-m', 144], ['head', 72]]) {
    const list = fs.existsSync(path.join(dir, d)) ? fs.readdirSync(path.join(dir, d)).filter(f => f.endsWith('.webp')).sort() : [];
    const bytes = list.reduce((s, f) => s + fs.statSync(path.join(dir, d, f)).size, 0);
    check(`build-${d}-count-and-numbering`, list.length === n && list[0] === '0000.webp' && list[n - 1] === `${String(n - 1).padStart(4, '0')}.webp`,
      `${list.length} files ${list[0]}..${list[list.length - 1]}, ${r2(bytes / 1048576)} MB, ${r1(bytes / list.length / 1024)} KB/frame`);
  }
  // colour: frame 0 patches vs the source decoded by ffmpeg (BT.709 -> RGB), and vs the as-written command (no format=bgra)
  const py = `
import sys, subprocess, numpy as np
from PIL import Image
src = subprocess.run(['ffmpeg','-v','error','-i',sys.argv[1],'-frames:v','1','-vf','scale=1600:900:in_color_matrix=bt709:in_range=tv:out_range=pc','-f','rawvideo','-pix_fmt','rgb24','-'],capture_output=True).stdout
S = np.frombuffer(src, np.uint8).reshape(900,1600,3).astype(int)
A = np.asarray(Image.open(sys.argv[2]).convert('RGB')).astype(int)
B = np.asarray(Image.open(sys.argv[3]).convert('RGB')).astype(int)
# colour patches row: find the 5 saturated patches in the top 20% by scanning the truth
ys = 140; xs = [int(1600*x) for x in (0.4,0.45,0.5,0.55,0.6)]
pa = [tuple(S[ys-6:ys+6, x-6:x+6].reshape(-1,3).mean(0).round().astype(int)) for x in xs]
pb = [tuple(A[ys-6:ys+6, x-6:x+6].reshape(-1,3).mean(0).round().astype(int)) for x in xs]
pc = [tuple(B[ys-6:ys+6, x-6:x+6].reshape(-1,3).mean(0).round().astype(int)) for x in xs]
ea = max(abs(a-b) for p,q in zip(pa,pb) for a,b in zip(p,q)); eb = max(abs(a-b) for p,q in zip(pa,pc) for a,b in zip(p,q))
def psnr(X,Y):
  m = ((X-Y)**2).mean(); return 10*np.log10(255*255/m)
print(ea, eb, round(psnr(S,A),2), round(psnr(S,B),2), pa, pb, pc)
`;
  const asis = path.join(dir, '_asis0.webp');
  execFileSync('ffmpeg', ['-v', 'error', '-y', '-i', path.join(dir, 'in.mp4'), '-frames:v', '1', '-vf', 'fps=24,scale=1600:-2', '-c:v', 'libwebp', '-quality', '75', asis]);
  const out = execFileSync('python3', ['-I', '-c', py, path.join(dir, 'in.mp4'), path.join(dir, 'frames/0000.webp'), asis]).toString().trim();
  fs.unlinkSync(asis);
  const [ea, eb, pA, pB] = out.split(' ').map(Number);
  check('build-colour-format-bgra', ea <= 6 && eb > ea, `max patch error vs BT.709 truth: recipe (bgra) ${ea}, as-written ${eb}; PSNR ${pA} vs ${pB} dB; ${out.slice(out.indexOf('[('))}`);
}

async function gScroll(browser) {
  const { ctx, page } = await newPage(browser);
  const t0 = Date.now();
  await page.goto(`${BASE}${PAGE}/${SCROLL}`);
  const all = await waitLoaded(page, 'frames', 144);
  check('scroll-all-frames-load', all, `${await loadedCount(page, 'frames')} frames in ${Date.now() - t0} ms`);
  const ff = await page.evaluate(() => (performance.getEntriesByName('first-frame')[0] || {}).startTime);
  if (ff !== undefined) check('scroll-time-to-first-frame', ff < 1500, `${Math.round(ff)} ms after navigation start (localhost)`);
  const fr = frameReqs(page, 'frames');
  check('scroll-each-frame-requested-once', fr.length === 144 && dupes(fr).length === 0, `${fr.length} frame requests, dupes ${JSON.stringify(dupes(fr).slice(0, 3))}, other requests: ${page.reqs.filter(r => !/\/frames\//.test(r.url)).map(r => r.url.replace(BASE, '')).join(' ')}`);
  const first36 = fr.slice(0, 36).map(idx);
  check('scroll-every-4th-first', first36.every((v, i) => v === i * 4), first36.join(','));
  // positions forward and back
  const ps = [0, 0.25, 0.5, 0.75, 1, 0.75, 0.5, 0.25, 0];
  const seen = [];
  let pixFail = [];
  for (const p of ps) {
    const g = await scrollP(page, p);
    const e = expected(g);
    const d = await pixelDiff(page, g.frame, 'frames');
    seen.push(`${p}:${g.frame}/${e}`);
    if (g.frame !== e || !pixOk(d, g.frame)) pixFail.push(`${p}: frame ${g.frame} want ${e} diffs ${JSON.stringify(d)}`);
  }
  check('scroll-frame-index-and-pixels', pixFail.length === 0, pixFail.length ? pixFail.join(' | ') : seen.join(' '));
  const fwd = seen.slice(0, 5).map(s => +s.split(':')[1].split('/')[0]), back = seen.slice(4).map(s => +s.split(':')[1].split('/')[0]);
  check('scroll-monotonic-both-ways', fwd.every((v, i) => i === 0 || v > fwd[i - 1]) && back.every((v, i) => i === 0 || v < back[i - 1]), `${fwd} / ${back}`);
  // draw only when the frame changes
  let g = await scrollP(page, 0.5);
  const step = (g.H - g.S) / 143;
  const y0 = Math.round(g.top + (g.frame + 0.0) * step); // frame boundary is at (k-0.5)*step; k*step is mid-frame
  await page.evaluate(y => scrollTo(0, y), y0); await raf(page, 3);
  const d0 = (await geo(page)).draws;
  await sleep(500);
  const d1 = (await geo(page)).draws;
  await page.evaluate(y => scrollTo(0, y), y0 + 1); await raf(page, 3);
  await page.evaluate(y => scrollTo(0, y), y0 + 2); await raf(page, 3);
  const g2 = await geo(page);
  check('scroll-draw-only-on-change', d1 === d0 && g2.draws === d0, `draws ${d0} -> ${d1} after 500 ms idle -> ${g2.draws} after two 1-px scrolls (frame ${g2.frame})`);
  // text overlays: ranges, stagger, reverse
  const ops = async p => { await scrollP(page, p); return page.evaluate(() => [...document.querySelectorAll('.texts span')].map(e => Math.round(+getComputedStyle(e).opacity * 100) / 100)); };
  const t20 = await ops(0.2), t55 = await ops(0.55), t90 = await ops(0.9), t20b = await ops(0.2), t07 = await ops(0.07);
  check('scroll-texts-ranges-reverse', JSON.stringify(t20) === JSON.stringify(t20b) && t20[0] === 1 && t55.indexOf(1) > 1 && t90[t90.length - 1] === 1 && t07[0] > 0 && t07[0] < 1 && t07[1] === 0,
    `p.20 ${JSON.stringify(t20)} p.55 ${JSON.stringify(t55)} p.90 ${JSON.stringify(t90)} back p.20 ${JSON.stringify(t20b)} p.07 ${JSON.stringify(t07)}`);
  // resize mid-scroll
  await scrollP(page, 0.75);
  await page.setViewportSize({ width: 900, height: 900 });
  await raf(page, 4);
  g = await geo(page);
  const dr = await pixelDiff(page, g.frame, 'frames');
  check('scroll-resize', g.cw === Math.round(g.ccw * g.dpr) && g.ch === Math.round(g.cch * g.dpr) && g.frame === expected(g) && pixOk(dr, g.frame),
    `canvas ${g.cw}x${g.ch} for CSS ${g.ccw}x${g.cch}@${g.dpr}, frame ${g.frame} want ${expected(g)}, diffs ${JSON.stringify(dr)}`);
  check('scroll-no-page-errors', page.errors.length === 0, page.errors.slice(0, 3).join(' | '));
  await ctx.close();
}

async function gAbove(browser) {
  const { ctx, page } = await newPage(browser);
  await page.goto(`${BASE}${PAGE}/${SCROLL}?above=1`);
  if (!(await page.evaluate(() => !!document.getElementById('above')))) { info('above', 'page has no ?above=1 block, skipped'); return ctx.close(); }
  await waitLoaded(page, 'frames', 144);
  const res = [];
  let g = await geo(page);
  const at = async y => { await page.evaluate(y => scrollTo(0, y), y); await raf(page, 3); const g = await geo(page); return { y, frame: g.frame, exp: expected(g) }; };
  const span = g.H - g.S;
  for (const y of [0, Math.round(g.top / 2), g.top, Math.round(g.top + span / 2), g.top + span, g.top + span + 400]) res.push(await at(y));
  g = await geo(page);
  const ok = res.every(r => r.frame === r.exp) && res[0].frame === 0 && res[2].frame === 0 && res[4].frame === 143;
  check('above-progress-relative-to-section', ok, `section top ${g.top}px; ` + res.map(r => `y${r.y}:${r.frame}/${r.exp}`).join(' '));
  await ctx.close();
}

async function gAnchor(browser) {
  // 1) direct link to an anchor in the middle of the section
  let { ctx, page } = await newPage(browser);
  await page.goto(`${BASE}${PAGE}/${SCROLL}#mid`);
  let g, v;
  if (await page.evaluate(() => !!document.getElementById('mid'))) {
    await waitLoaded(page, 'frames', 144);
    await sleep(400); await raf(page, 3);
    g = await geo(page);
    v = await page.evaluate(() => { const v = document.querySelector('video'); return v ? { op: getComputedStyle(v).opacity, paused: v.paused, display: getComputedStyle(v).display } : null; });
    check('anchor-frame-correct', g.y > 0 && g.frame === expected(g), `scrollY ${g.y}, frame ${g.frame}, expected ${expected(g)}`);
    check('anchor-hero-not-covering', !v || +v.op === 0 || v.display === 'none', `video after #mid load: ${JSON.stringify(v)}`);
  } else info('anchor', 'page has no #mid anchor, only the reload case runs');
  await ctx.close();
  // 2) reload in the middle (scroll restoration)
  ({ ctx, page } = await newPage(browser));
  await page.goto(`${BASE}${PAGE}/${SCROLL}`);
  await waitLoaded(page, 'frames', 144);
  await scrollP(page, 0.6);
  await sleep(300);
  page.reqs.length = 0;
  await page.reload();
  await waitLoaded(page, 'frames', 144);
  await sleep(400); await raf(page, 3);
  g = await geo(page);
  v = await page.evaluate(() => { const v = document.querySelector('video'); return v ? { op: getComputedStyle(v).opacity, paused: v.paused } : null; });
  check('reload-mid-section-frame', g.y > 0 && g.frame === expected(g), `restored scrollY ${g.y}, frame ${g.frame}, expected ${expected(g)}`);
  check('reload-mid-section-hero-not-covering', !v || +v.op === 0, `video after reload mid-section: ${JSON.stringify(v)}`);
  await ctx.close();
}

async function throttle(page, mbit = 10, latency = 40) {
  const cdp = await page.context().newCDPSession(page);
  await cdp.send('Network.enable');
  await cdp.send('Network.emulateNetworkConditions', { offline: false, latency, downloadThroughput: mbit * 1e6 / 8, uploadThroughput: mbit * 1e6 / 8 });
  return cdp;
}
async function gSlow(browser) {
  // 1) jump to a non-keyframe while loading: nearest loaded, then exact, without further scrolling
  for (const order of ['', 'seq']) {
    const { ctx, page } = await newPage(browser);
    await throttle(page);
    const t0 = Date.now();
    await page.goto(`${BASE}${PAGE}/${SCROLL}${order ? '?order=' + order : ''}`, { waitUntil: 'domcontentloaded' });
    await page.waitForFunction(() => document.querySelector('canvas').dataset.frame !== undefined, null, { timeout: 15000 });
    const tFirst = Date.now() - t0;
    const g = await geo(page);
    const y = Math.round(g.top + (73 / 143) * (g.H - g.S));
    await page.evaluate(y => scrollTo(0, y), y);
    await page.waitForFunction(() => +document.querySelector('canvas').dataset.want === 73, null, { timeout: 5000 });
    const trace = []; let last = null, tExact = null, tNear2 = null;
    while (Date.now() - t0 < 25000) {
      const s = await geo(page);
      if (s.frame !== last) { trace.push(`${s.frame}@${r1((Date.now() - t0) / 1000)}s`); last = s.frame; }
      if (tNear2 === null && Math.abs(s.frame - s.want) <= 2) tNear2 = Date.now() - t0;
      if (s.frame === s.want) { tExact = Date.now() - t0; break; }
      await sleep(50);
    }
    const s = await geo(page);
    if (!order) check('slow-nearest-then-exact', s.frame === s.want && s.want === 73 && trace.length >= 2,
      `10 Mbit/s: first frame drawn ${tFirst} ms; shown frames ${trace.join(' -> ')}; want ${s.want}`);
    info(`slow-jump-to-73-order-${order || 'every4th'}`, `first frame ${tFirst} ms, within 2 frames of target at ${tNear2} ms, exact at ${tExact} ms; trace ${trace.slice(0, 8).join(' ')}`);
    await ctx.close();
  }
  // 2) scroll to the very end immediately, before frames load
  const { ctx, page } = await newPage(browser);
  await throttle(page);
  const t0 = Date.now();
  await page.goto(`${BASE}${PAGE}/${SCROLL}`, { waitUntil: 'domcontentloaded' });
  await page.evaluate(() => { const c = document.querySelector('canvas'), s = c.closest('section'); scrollTo(0, s.offsetTop + s.offsetHeight - c.parentElement.offsetHeight); });
  const trace = []; let last = null;
  while (Date.now() - t0 < 25000) {
    const s = await geo(page);
    if (s.frame !== last) { trace.push(`${s.frame}@${r1((Date.now() - t0) / 1000)}s`); last = s.frame; }
    if (s.frame === 143) break;
    await sleep(50);
  }
  const s = await geo(page);
  check('slow-fast-scroll-to-end', s.frame === 143 && s.want === 143, `shown ${trace.join(' -> ')}`);
  await ctx.close();
}

async function gMobile(browser) {
  for (const dpr of [3, 2]) {
    const { ctx, page } = await newPage(browser, { viewport: { width: 390, height: 844 }, deviceScaleFactor: dpr, isMobile: true, hasTouch: true });
    await page.goto(`${BASE}${PAGE}/${SCROLL}`);
    const ok = await waitLoaded(page, 'frames-m', 144);
    const land = frameReqs(page, 'frames').length, port = frameReqs(page, 'frames-m').length;
    let g = await scrollP(page, 0.5);
    const lay = await page.evaluate(() => { const t = document.querySelector('.texts'); return { sw: document.documentElement.scrollWidth, texts: t ? t.offsetHeight : null }; });
    const d = await pixelDiff(page, g.frame, 'frames-m');
    check(`mobile-dpr${dpr}-set-canvas-frame`, ok && land === 0 && port === 144 && g.cw === Math.round(390 * Math.min(dpr, 2)) && g.ch === Math.round(844 * Math.min(dpr, 2)) && g.frame === expected(g) && pixOk(d, g.frame) && lay.sw === 390,
      `frames-m ${port}, frames ${land}; canvas ${g.cw}x${g.ch}; stage ${g.S}px, texts box ${lay.texts}px; scrollWidth ${lay.sw}; frame ${g.frame}/${expected(g)} diffs ${JSON.stringify(d)}`);
    if (dpr === 3) {
      // rotate to landscape mid-scroll: canvas size, frame, set switch, no blank canvas, then rotate back
      await page.evaluate(() => { window.__alpha = []; const c = document.querySelector('canvas'), x = c.getContext('2d');
        const f = () => { window.__alpha.push(x.getImageData(c.width >> 1, c.height >> 1, 1, 1).data[3]); if (window.__alpha.length < 120) requestAnimationFrame(f); };
        requestAnimationFrame(f); });
      const mBefore = frameReqs(page, 'frames-m').length;
      await page.setViewportSize({ width: 844, height: 390 });
      const switched = await waitLoaded(page, 'frames', 144, 20000);
      await sleep(300); await raf(page, 3);
      g = await geo(page);
      const lf = frameReqs(page, 'frames');
      const d2 = await pixelDiff(page, g.frame, switched ? 'frames' : 'frames-m');
      const blanks = await page.evaluate(() => window.__alpha.filter(a => a === 0).length);
      const fW = switched ? 1600 : 720, fH = switched ? 900 : 1280, s = Math.max(g.cw / fW, g.ch / fH);
      check('mobile-rotate-switches-set', g.cw === 1688 && g.ch === 780 && g.frame === expected(g) && pixOk(d2, g.frame) && switched && lf.slice(0, 36).every((u, i) => idx(u) === i * 4) && dupes(lf).length === 0 && blanks === 0,
        `after rotate to 844x390: canvas ${g.cw}x${g.ch}, frame ${g.frame}/${expected(g)}, landscape frames requested ${lf.length} (every 4th first: ${lf.slice(0, 36).every((u, i) => idx(u) === i * 4)}), blank canvas samples ${blanks}/120, diffs vs ${switched ? 'frames' : 'frames-m'} ${JSON.stringify(d2)}; frame drawn at ${r2(s)} device px per source px, ${Math.round(Math.min(1, g.ch / (fH * s)) * 100)}% of its height visible`);
      fs.writeFileSync(path.join(__dirname, '_shots', 'mobile-rotated.png'), await page.screenshot());
      await page.setViewportSize({ width: 390, height: 844 });
      await sleep(500); await raf(page, 3);
      g = await geo(page);
      const d3 = await pixelDiff(page, g.frame, 'frames-m');
      const mAfter = frameReqs(page, 'frames-m').length;
      check('mobile-rotate-back-reuses-set', mAfter === mBefore && pixOk(d3, g.frame) && g.frame === expected(g), `portrait frames requested before ${mBefore}, after rotating back ${mAfter}; frame ${g.frame}/${expected(g)} diffs ${JSON.stringify(d3)}`);
    }
    await ctx.close();
  }
  // big desktop at DPR 2: canvas size
  const { ctx, page } = await newPage(browser, { viewport: { width: 1920, height: 1080 }, deviceScaleFactor: 2 });
  await page.goto(`${BASE}${PAGE}/${SCROLL}`);
  await waitLoaded(page, 'frames', 144);
  const g = await scrollP(page, 0.5);
  const d = await pixelDiff(page, g.frame, 'frames');
  check('desktop-1920-dpr2-canvas', g.cw === 3840 && g.ch === 2160 && pixOk(d, g.frame), `canvas ${g.cw}x${g.ch} (${r1(g.cw * g.ch / 1e6)} MP), frame ${g.frame}, diffs ${JSON.stringify(d)}`);
  await ctx.close();
}

// share of the source picture's area that is visible, for the set the page drew (frames-m = centre 720/2276 of the width)
async function visibleShare(page) {
  const g = await geo(page);
  const lr = frameReqs(page, 'frames').length, mr = frameReqs(page, 'frames-m').length;
  const set = await page.evaluate(() => document.querySelector('canvas').dataset.set) || (mr > lr ? 'frames-m' : 'frames');
  const a = g.cw / g.ch, fa = set === 'frames-m' ? 720 / 1280 : 1600 / 900, cropW = set === 'frames-m' ? 720 / (1280 * 16 / 9) : 1;
  const wFrac = a < fa ? a / fa : 1, hFrac = a < fa ? 1 : fa / a;
  return { set, share: r2(wFrac * cropW * hFrac), a: r2(a) };
}
async function gSetChoice(browser) {
  const out = [];
  for (const [w, h, m] of [[390, 844, true], [900, 900, false], [820, 1180, true], [1280, 720, false]]) {
    const { ctx, page } = await newPage(browser, { viewport: { width: w, height: h }, isMobile: m, hasTouch: m, deviceScaleFactor: m ? 2 : 1 });
    await page.goto(`${BASE}${PAGE}/${SCROLL}`);
    await sleep(800);
    const v = await visibleShare(page);
    out.push({ vp: `${w}x${h}`, ...v });
    await ctx.close();
  }
  const sq = out.find(o => o.vp === '900x900'), ph = out.find(o => o.vp === '390x844');
  check('set-choice-keeps-composition', ph.set === 'frames-m' && sq.share >= 0.5, out.map(o => `${o.vp} (aspect ${o.a}): ${o.set}, ${Math.round(o.share * 100)}% of the source picture visible`).join('; '));
}
async function gReduce(browser) {
  const { ctx, page } = await newPage(browser, { reducedMotion: 'reduce' });
  await page.goto(`${BASE}${PAGE}/${SCROLL}`);
  await waitLoaded(page, 'frames', 144);
  await sleep(500);
  const vid = await page.evaluate(() => !!document.querySelector('video'));
  const loopReq = page.reqs.filter(r => /\.mp4/.test(r.url)).length;
  let g = await geo(page);
  const f0 = g.frame;
  g = await scrollP(page, 0.5);
  check('reduce-no-loop', !vid && loopReq === 0, `video element present: ${vid}; .mp4 requests: ${loopReq}`);
  check('reduce-frame0-and-scrub', f0 === 0 && g.frame === expected(g), `at top frame ${f0}; at 50% frame ${g.frame}/${expected(g)}`);
  await ctx.close();
}

async function gPlayRejected(browser) {
  const { ctx, page } = await newPage(browser);
  await page.addInitScript(() => { HTMLMediaElement.prototype.play = function () { return Promise.reject(new DOMException('blocked', 'NotAllowedError')); }; });
  await page.goto(`${BASE}${PAGE}/${SCROLL}`);
  await waitLoaded(page, 'frames', 144);
  await sleep(500);
  const v = await page.evaluate(() => { const v = document.querySelector('video'); return v ? { op: getComputedStyle(v).opacity, connected: v.isConnected } : null; });
  const g = await geo(page);
  check('handoff-play-rejected-removes-loop', !v && g.frame === 0, `video after rejected play(): ${JSON.stringify(v)}; canvas frame ${g.frame}`);
  await ctx.close();
}
async function gHandoff(browser) {
  await gPlayRejected(browser);
  let { ctx, page } = await newPage(browser);
  await page.goto(`${BASE}${PAGE}/${SCROLL}`);
  await waitLoaded(page, 'frames', 144);
  await page.waitForFunction(() => { const v = document.querySelector('video'); return v && v.currentTime > 0.3; }, null, { timeout: 10000 });
  const playing = await page.evaluate(() => { const v = document.querySelector('video'); return { t: v.currentTime, paused: v.paused, w: v.videoWidth }; });
  check('handoff-loop-autoplays', !playing.paused && playing.t > 0.3, JSON.stringify(playing));
  const at = async t => {
    await page.evaluate(t => new Promise(res => { const v = document.querySelector('video'); v.pause(); v.style.transition = 'none'; v.style.opacity = '1'; v.addEventListener('seeked', () => res(), { once: true }); v.currentTime = t; }), t);
    await raf(page, 3);
    const a = await page.screenshot();
    await page.evaluate(() => { document.querySelector('video').style.opacity = '0'; });
    await raf(page, 3);
    const b = await page.screenshot();
    return shotDiff(a, b);
  };
  const d0 = await at(0), d1 = await at(0.75), d2 = await at(1.5);
  check('handoff-loop-t0-equals-frame0', d0.mean < 4 && d0.bigPct < 1, `video paused at t=0 vs canvas frame 0: mean |diff| ${d0.mean}/255, ${d0.bigPct}% px off by >24`);
  info('handoff-mid-loop-difference', `if the first scroll lands mid-loop: t=0.75 s mean ${d1.mean}, ${d1.bigPct}% px >24; t=1.5 s mean ${d2.mean}, ${d2.bigPct}% px >24 (covered by the 0.25 s fade)`);
  await ctx.close();
  { // phone: landscape loop (object-fit: cover) over the 720x1280 set
    const ph = await newPage(browser, { viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
    page = ph.page;
    await page.goto(`${BASE}${PAGE}/${SCROLL}`);
    await waitLoaded(page, 'frames-m', 144);
    await page.waitForFunction(() => { const v = document.querySelector('video'); return v && v.currentTime > 0.3; }, null, { timeout: 10000 });
    const dp = await at(0);
    check('handoff-phone-t0-equals-frame0', dp.mean < 4 && dp.bigPct < 1, `390x844@2, loop at t=0 vs canvas frame 0 of frames-m: mean |diff| ${dp.mean}/255, ${dp.bigPct}% px off by >24`);
    await ph.ctx.close();
  }
  // the real first scroll: pause, fade, removal
  const p2 = await newPage(browser);
  await p2.page.goto(`${BASE}${PAGE}/${SCROLL}`);
  await waitLoaded(p2.page, 'frames', 144);
  await p2.page.waitForFunction(() => { const v = document.querySelector('video'); return v && v.currentTime > 0.5; }, null, { timeout: 10000 });
  await p2.page.mouse.wheel(0, 40);
  await p2.page.waitForFunction(() => { const v = document.querySelector('video'); return !v || v.paused; }, null, { timeout: 3000 });
  await sleep(120);
  const mid = await p2.page.evaluate(() => { const v = document.querySelector('video'); return v ? { paused: v.paused, op: Math.round(+getComputedStyle(v).opacity * 100) / 100 } : null; });
  await sleep(450);
  const end = await p2.page.evaluate(() => !!document.querySelector('video'));
  const g = await geo(p2.page);
  check('handoff-first-scroll-pause-fade-remove', mid && mid.paused && mid.op < 1 && !end && g.frame === expected(g), `120 ms after the scroll paused it: ${JSON.stringify(mid)}; video in DOM 450 ms later: ${end}; canvas frame ${g.frame}`);
  await p2.ctx.close();
}

async function charState(page) { return page.evaluate(() => { const c = document.querySelector('canvas'); return { frame: +c.dataset.frame, draws: +c.dataset.draws || 0, raf: window.__raf }; }); }
async function settle(page, ms = 2500) {
  const t0 = Date.now(); let last = null, since = Date.now();
  while (Date.now() - t0 < ms) { const s = await charState(page); if (s.frame !== last) { last = s.frame; since = Date.now(); } else if (Date.now() - since > 350) break; await sleep(40); }
  return charState(page);
}
async function gChar(browser) {
  let { ctx, page } = await newPage(browser);
  await page.goto(`${BASE}${PAGE}/${CHAR}`);
  await waitLoaded(page, 'head', 37);
  await sleep(200);
  const box = await page.evaluate(() => { const r = document.querySelector('canvas').getBoundingClientRect(); return { cx: r.left + r.width / 2, cy: r.top + r.height / 2 }; });
  const res = {};
  for (const [name, x] of [['left', 0], ['quarter', box.cx / 2], ['centre', box.cx], ['right', 1279]]) {
    await page.mouse.move(x, box.cy);
    const s = await settle(page);
    const d = await pixelDiff(page, s.frame, 'head', false);
    res[name] = `${s.frame}${pixOk(d, s.frame) ? '' : ' (pixels mismatch ' + JSON.stringify(d) + ')'}`;
  }
  check('char-mapping-edges-centre', res.left === '18' && res.quarter === '27' && res.centre === '36' && res.right === '54', JSON.stringify(res));
  // lerp: jump from the left edge to the right edge, record the frame each rAF
  await page.mouse.move(0, box.cy); await settle(page);
  const steps = await page.evaluate(() => new Promise(res => {
    const c = document.querySelector('canvas'), out = [];
    const f = () => { out.push(+c.dataset.frame); if (out.length < 90) requestAnimationFrame(f); else res(out); };
    requestAnimationFrame(f);
    const o = { clientX: innerWidth - 1, clientY: innerHeight / 2, bubbles: true };
    window.dispatchEvent(new MouseEvent('mousemove', o)); window.dispatchEvent(new PointerEvent('pointermove', o));
  }));
  const maxStep = Math.max(...steps.slice(1).map((v, i) => Math.abs(v - steps[i])));
  const reach = steps.indexOf(54);
  check('char-lerp-smooth', maxStep <= 6 && reach > 5, `max ${maxStep} frames per rAF, reaches 54 after ${reach} rAFs`);
  const a = await charState(page); await sleep(600); const b = await charState(page);
  check('char-loop-stops-when-settled', a.draws === b.draws && a.raf === b.raf, `draws ${a.draws}->${b.draws}, rAF calls ${a.raf}->${b.raf} in 600 ms`);
  // sweeps: no requests during sweeps
  const before = frameReqs(page, 'head').length;
  for (let k = 0; k < 5; k++) for (let x = 0; x <= 1280; x += 40) await page.mouse.move(k % 2 ? 1280 - x : x, box.cy);
  await settle(page);
  const after = frameReqs(page, 'head');
  check('char-requests-once', before === 37 && after.length === 37 && dupes(after).length === 0, `head frame requests ${before} before sweeps, ${after.length} after 5 sweeps`);
  // cursor leaves the window / drag outside
  await page.mouse.move(1279, box.cy); await settle(page);
  await page.mouse.move(1500, box.cy); const out1 = await settle(page);
  await page.mouse.move(0, box.cy); await settle(page);
  await page.mouse.down(); await page.mouse.move(-300, box.cy, { steps: 4 }); const out2 = await settle(page);
  const tgt = await page.evaluate(() => document.querySelector('canvas').dataset.target); await page.mouse.up();
  const errs = page.errors.slice();
  check('char-cursor-outside-window', out1.frame >= 18 && out1.frame <= 54 && out2.frame >= 18 && out2.frame <= 54 && errs.length === 0,
    `moved to x=1500: frame ${out1.frame}; dragged to x=-300: frame ${out2.frame}${tgt !== undefined ? ', lerp target ' + tgt : ''}; errors ${errs.length ? errs.join(' | ') : 'none'}`);
  await ctx.close();

  // phone: auto ping-pong, offscreen pause
  ({ ctx, page } = await newPage(browser, { viewport: { width: 390, height: 844 }, deviceScaleFactor: 3, isMobile: true, hasTouch: true }));
  await page.goto(`${BASE}${PAGE}/${CHAR}`);
  const hoverNone = await page.evaluate(() => matchMedia('(hover: none)').matches);
  await waitLoaded(page, 'head', 37);
  const samples = [];
  const t0 = Date.now();
  while (Date.now() - t0 < 9000) { samples.push([Date.now() - t0, (await charState(page)).frame]); await sleep(100); }
  const fs_ = samples.map(s => s[1]);
  let maxRate = 0;
  for (let i = 1; i < samples.length; i++) maxRate = Math.max(maxRate, Math.abs(samples[i][1] - samples[i - 1][1]) / ((samples[i][0] - samples[i - 1][0]) / 1000));
  check('char-phone-pingpong', hoverNone && Math.min(...fs_) === 18 && Math.max(...fs_) === 54, `(hover:none) ${hoverNone}; frames ${Math.min(...fs_)}..${Math.max(...fs_)}, max ${Math.round(maxRate)} frames/s`);
  await page.evaluate(() => { // make sure the page can scroll the character out of view
    if (document.documentElement.scrollHeight <= innerHeight * 1.5) document.body.append(Object.assign(document.createElement('div'), { style: 'height:300vh' }));
    scrollTo(0, document.documentElement.scrollHeight);
  });
  await sleep(300);
  const o1 = await charState(page); await sleep(1000); const o2 = await charState(page);
  check('char-phone-offscreen-pause', o1.frame === o2.frame && o1.draws === o2.draws && o2.raf - o1.raf <= 1, `offscreen: frame ${o1.frame}->${o2.frame}, draws ${o1.draws}->${o2.draws}, rAF calls +${o2.raf - o1.raf} in 1 s`);
  await ctx.close();

  // reduced motion: static FRONT, one request
  ({ ctx, page } = await newPage(browser, { reducedMotion: 'reduce' }));
  await page.goto(`${BASE}${PAGE}/${CHAR}`);
  await waitLoaded(page, 'head', 1); await sleep(300);
  for (const x of [0, 640, 1279, 0]) { await page.mouse.move(x, 360); await sleep(150); }
  const rs = await charState(page);
  check('char-reduced-motion-static', rs.frame === 36 && frameReqs(page, 'head').length === 1, `frame ${rs.frame}, head requests ${frameReqs(page, 'head').length}`);
  await ctx.close();

  // a 360-degree clip that starts facing the viewer: left/front/right are 54 / 0 / 18 (wraps around 0)
  if (fs.existsSync(path.join(ROOT, PAGE, 'head-ff'))) {
    const skinOrHair = async () => page.evaluate(() => { const c = document.querySelector('canvas'); const d = c.getContext('2d').getImageData(c.width / 2 - 4, c.height * 0.42, 8, 8).data; let r = 0, g = 0, b = 0; for (let i = 0; i < d.length; i += 4) { r += d[i]; g += d[i + 1]; b += d[i + 2]; } const n = d.length / 4; return [r / n, g / n, b / n].map(Math.round); });
    for (const [range, label] of [['54,0,18', 'literal START/FRONT/END numbers'], ['54,72,90', 'numbers continued past N, frame = i % N']]) {
      ({ ctx, page } = await newPage(browser));
      await page.goto(`${BASE}${PAGE}/${CHAR}?dir=head-ff&range=${range}`);
      await sleep(1500);
      const r = {};
      for (const [name, x] of [['left', 0], ['leftThird', 213], ['centre', 640], ['right', 1279]]) {
        await page.mouse.move(x, 360); const s = await settle(page);
        const col = await skinOrHair();
        r[name] = `${isNaN(s.frame) ? 'nothing drawn' : s.frame % 72}${col[0] < 120 ? ' HAIR' : ''}`;
      }
      const good = r.left === '54' && r.centre === '0' && r.right === '18' && !JSON.stringify(r).includes('HAIR') && !JSON.stringify(r).includes('nothing');
      info(`char-front-first-clip ${label}`, JSON.stringify(r));
      if (range === '54,72,90') check('char-front-first-clip-wraps', good, JSON.stringify(r));
      await ctx.close();
    }
  }
}

async function rss(browser) {
  const cdp = await browser.newBrowserCDPSession();
  const { processInfo } = await cdp.send('SystemInfo.getProcessInfo');
  const read = pid => { try { return +fs.readFileSync(`/proc/${pid}/status`, 'utf8').match(/VmRSS:\s+(\d+)/)[1] / 1024; } catch (e) { return 0; } };
  const r = processInfo.filter(p => p.type === 'renderer').map(p => read(p.id));
  return Math.round(Math.max(...r));
}
async function gMem() {
  for (const set of ['frames', 'frames-m']) {
    for (const mode of ['image', 'bitmap']) {
      const browser = await chromium.launch();
      const { ctx, page } = await newPage(browser);
      await page.goto('about:blank');
      const blank = await rss(browser);
      await page.goto(`${BASE}${PAGE}/${SCROLL}?set=${set}`);
      await waitLoaded(page, set, 144);
      await sleep(500);
      const loaded = await rss(browser);
      let drawn, held;
      if (mode === 'image') {
        const g = await geo(page);
        for (let k = 0; k <= 143; k++) { await page.evaluate(y => scrollTo(0, y), Math.round(g.top + k / 143 * (g.H - g.S))); await raf(page, 1); }
        await sleep(500);
        drawn = await rss(browser);
      } else {
        await page.evaluate(async set => { window.__bm = []; for (let k = 0; k < 144; k++) { const im = new Image(); im.src = `${set}/${String(k).padStart(4, '0')}.webp`; await im.decode(); window.__bm.push(await createImageBitmap(im)); } }, set);
        await sleep(500);
        drawn = await rss(browser);
      }
      const cdp = await ctx.newCDPSession(page);
      await cdp.send('Memory.simulatePressureNotification', { level: 'critical' });
      await sleep(1500);
      held = await rss(browser);
      const g2 = await scrollP(page, 0.5);
      const d = await pixelDiff(page, g2.frame, set);
      info(`mem-${set}-${mode}`, `renderer RSS MB: blank ${blank}, frames loaded ${loaded}, ${mode === 'image' ? 'every frame drawn once' : 'ImageBitmap of every frame'} ${drawn}, after critical pressure ${held}; frame ${g2.frame} still draws: ${pixOk(d, g2.frame)}`);
      await browser.close();
    }
  }
}

async function gJank(browser) {
  for (const set of ['frames', 'frames-m']) {
    const { ctx, page } = await newPage(browser);
    await page.goto(`${BASE}${PAGE}/${SCROLL}?set=${set}`);
    await waitLoaded(page, set, 144);
    const r = await page.evaluate(() => new Promise(res => {
      const c = document.querySelector('canvas'), s = c.closest('section'), span = s.offsetHeight - c.parentElement.offsetHeight;
      const t0 = performance.now(), dts = []; let last = t0, lag = 0, n = 0, d0 = +c.dataset.draws || 0;
      const f = now => {
        dts.push(now - last); last = now; n++;
        if (+c.dataset.frame !== +c.dataset.want) lag++;
        const k = Math.min(1, (now - t0) / 4000);
        scrollTo(0, s.offsetTop + k * span);
        if (k < 1) requestAnimationFrame(f); else { dts.sort((a, b) => a - b); res({ n, p50: dts[dts.length >> 1], p95: dts[Math.floor(dts.length * 0.95)], max: dts[dts.length - 1], draws: (+c.dataset.draws || 0) - d0, lag }); }
      };
      requestAnimationFrame(f);
    }));
    info(`jank-${set}`, `4 s scripted scroll: ${r.n} rAFs, interval p50 ${r1(r.p50)} ms, p95 ${r1(r.p95)} ms, max ${r1(r.max)} ms; ${r.draws} drawImage calls; ${r.lag} rAFs where the shown frame lagged the wanted one`);
    await ctx.close();
  }
}

(async () => {
  fs.mkdirSync(path.join(__dirname, '_shots'), { recursive: true });
  await new Promise(r => server.listen(PORT, '127.0.0.1', r));
  const browser = await chromium.launch();
  try {
    if (want('build')) await gBuild();
    if (want('scroll')) await gScroll(browser);
    if (want('above')) await gAbove(browser);
    if (want('anchor')) await gAnchor(browser);
    if (want('slow')) await gSlow(browser);
    if (want('mobile')) { await gMobile(browser); await gSetChoice(browser); }
    if (want('reduce')) await gReduce(browser);
    if (want('handoff')) await gHandoff(browser);
    if (want('char')) await gChar(browser);
    if (want('jank')) await gJank(browser);
    if (want('mem')) await gMem();
  } catch (e) { failed++; console.log(`FAIL harness: ${e.stack}`); }
  await browser.close();
  server.close();
  console.log(failed ? `${failed} check(s) failed` : 'all checks passed');
  process.exit(failed ? 1 : 0);
})();
