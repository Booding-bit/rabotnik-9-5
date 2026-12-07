// Проверка страницы, собранной только по тексту рецепта. Запуск: export PATH=/opt/node22/bin:$PATH; node test.cjs
// Сервер поднимается здесь же на 127.0.0.1:8632 (или PORT) и гасится в конце; печатает PASS/FAIL, код выхода 1 при FAIL.
// Флаги: --build (заново: obj2gltf и gltf-transform по рецепту), --poster (перегенерировать poster.webp),
// --serve (только сервер для ручного просмотра: /index.html, ?model=, ?decoder=, ?csp=<политика>, #poster).
const path = require('path');
const fs = require('fs');
const http = require('http');
const zlib = require('zlib');
const crypto = require('crypto');
const { chromium } = require('playwright');
const sharp = require('sharp');

const ROOT = __dirname;
const PARENT = path.resolve(ROOT, '..');
const PORT = +process.env.PORT || 8632;
const BASE = `http://127.0.0.1:${PORT}`;
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css', '.json': 'application/json', '.wasm': 'application/wasm', '.glb': 'model/gltf-binary', '.webp': 'image/webp', '.png': 'image/png' };
const GZ = new Set(['.html', '.js', '.css', '.json', '.wasm']);

function startServer() {
  const cache = new Map();
  const server = http.createServer((req, res) => {
    const u = new URL(req.url, BASE);
    let p = decodeURIComponent(u.pathname);
    if (p.endsWith('/')) p += 'index.html';
    // /src/* = исходники модели из родительской папки (для сравнения сжатия)
    const file = p.startsWith('/src/') ? path.join(PARENT, p) : path.join(ROOT, p);
    if (!file.startsWith(PARENT)) { res.writeHead(403); return res.end(); }
    fs.readFile(file, (err, buf) => {
      if (err) { res.writeHead(404, { 'Content-Type': 'text/plain' }); return res.end('404'); }
      const ext = path.extname(file);
      const h = { 'Content-Type': TYPES[ext] || 'application/octet-stream', 'Cache-Control': 'no-store' };
      const csp = u.searchParams.get('csp');
      if (csp && ext === '.html') h['Content-Security-Policy'] = csp;
      if (GZ.has(ext) && /gzip/.test(req.headers['accept-encoding'] || '')) {
        if (!cache.has(file)) cache.set(file, zlib.gzipSync(buf, { level: 9 }));
        buf = cache.get(file);
        h['Content-Encoding'] = 'gzip';
      }
      res.writeHead(200, h);
      res.end(buf);
    });
  });
  return new Promise((r) => server.listen(PORT, '127.0.0.1', () => r(server)));
}

// ---------- счётчики в странице ----------
const COUNTERS = `(() => {
  window.__c = { draws: 0, raf: 0, t3d: null };
  const raf = window.requestAnimationFrame.bind(window);
  window.requestAnimationFrame = (cb) => raf((t) => { window.__c.raf++; cb(t); });
  const P = window.WebGL2RenderingContext && WebGL2RenderingContext.prototype;
  if (P) for (const m of ['drawElements', 'drawArrays', 'drawElementsInstanced', 'drawArraysInstanced', 'drawRangeElements']) {
    const f = P[m]; if (!f) continue;
    P[m] = function (...a) { window.__c.draws++; return f.apply(this, a); };
  }
  new MutationObserver(() => {
    if (window.__c.t3d === null && document.querySelector('.is-3d')) window.__c.t3d = performance.now();
  }).observe(document, { attributes: true, subtree: true, attributeFilter: ['class'] });
})();`;
const NO_WEBGL = `(() => { const g = HTMLCanvasElement.prototype.getContext;
  HTMLCanvasElement.prototype.getContext = function (type, ...a) { return /webgl/.test(type) ? null : g.call(this, type, ...a); }; })();`;
const ENV_NOISE = /GPU stall due to ReadPixels/;

// ---------- вывод ----------
let fails = 0;
const lines = [];
function report(ok, name, details) {
  const s = ok ? `PASS ${name}${details ? ' — ' + details : ''}` : `FAIL ${name}: ${details}`;
  if (!ok) fails++;
  lines.push(s);
  console.log(s);
}
async function check(name, fn) {
  try { const r = await fn(); report(r.ok, name, r.details); } catch (e) { report(false, name, 'exception ' + (e.stack || e).toString().split('\n').slice(0, 3).join(' | ')); }
}

// ---------- пиксели ----------
async function raw(png) { const { data, info } = await sharp(png).ensureAlpha().raw().toBuffer({ resolveWithObject: true }); return { data, w: info.width, h: info.height }; }
async function modelStats(png, bg = [20, 22, 26]) {
  const { data, w, h } = await raw(png);
  let cover = 0, sat = 0, clip = 0;
  for (let i = 0; i < data.length; i += 4) {
    const r = data[i], g = data[i + 1], b = data[i + 2];
    if (Math.max(Math.abs(r - bg[0]), Math.abs(g - bg[1]), Math.abs(b - bg[2])) <= 24) continue;
    cover++;
    const mx = Math.max(r, g, b), mn = Math.min(r, g, b);
    sat += mx ? (mx - mn) / mx : 0;
    if (mx >= 250) clip++;
  }
  return { cover: cover / (w * h), sat: cover ? sat / cover : 0, clip: cover ? clip / cover : 0 };
}
async function compare(a, b) { // PSNR по RGB поверх одного фона + расхождение силуэта по альфе
  const A = await raw(await sharp(a).flatten({ background: '#808080' }).png().toBuffer());
  const B = await raw(await sharp(b).flatten({ background: '#808080' }).png().toBuffer());
  const Aa = await raw(a), Ba = await raw(b);
  if (A.w !== B.w || A.h !== B.h) throw new Error('size mismatch');
  let se = 0, n = 0, sil = 0, uni = 0;
  for (let i = 0; i < A.data.length; i += 4) {
    for (let c = 0; c < 3; c++) { const d = A.data[i + c] - B.data[i + c]; se += d * d; n++; }
    const ia = Aa.data[i + 3] > 128, ib = Ba.data[i + 3] > 128;
    if (ia || ib) uni++;
    if (ia !== ib) sil++;
  }
  const mse = se / n;
  return { psnr: mse ? 10 * Math.log10(255 * 255 / mse) : 99, silhouette: uni ? sil / uni : 0 };
}

// ---------- помощники ----------
function watchConsole(page) {
  const bag = [];
  page.on('console', (m) => { if ((m.type() === 'error' || m.type() === 'warning') && !ENV_NOISE.test(m.text())) bag.push(`${m.type()}: ${m.text().slice(0, 200)}`); });
  page.on('pageerror', (e) => bag.push('pageerror: ' + e.message.slice(0, 200)));
  return bag;
}
async function trackBytes(page) {
  const cdp = await page.context().newCDPSession(page);
  await cdp.send('Network.enable');
  const urls = new Map();
  const out = { total: 0, by: {}, urls: [] };
  cdp.on('Network.requestWillBeSent', (e) => { urls.set(e.requestId, e.request.url); out.urls.push(e.request.url); });
  cdp.on('Network.loadingFinished', (e) => {
    const u = urls.get(e.requestId) || '';
    const k = /\.glb/.test(u) ? 'glb' : /\.wasm/.test(u) ? 'wasm' : /\.js/.test(u) ? 'js' : /\.(webp|png)/.test(u) ? 'img' : 'html/css';
    out.total += e.encodedDataLength;
    out.by[k] = (out.by[k] || 0) + e.encodedDataLength;
  });
  return out;
}
const heavy = (urls) => urls.filter((u) => /three\.module|\.glb|\.wasm|draco|3d\.js/.test(u));
async function rate(page, ms) {
  const a = await page.evaluate(() => ({ ...window.__c }));
  await page.waitForTimeout(ms);
  const b = await page.evaluate(() => ({ ...window.__c }));
  return { draws: Math.round((b.draws - a.draws) * 1000 / ms), raf: Math.round((b.raf - a.raf) * 1000 / ms) };
}
const kb = (n) => Math.round(n / 1024);
const is3d = (page, timeout = 30000) => page.waitForSelector('.model3d.is-3d', { timeout });
function importMapHash() {
  const html = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8');
  const m = html.match(/<script type="importmap">([\s\S]*?)<\/script>/);
  return 'sha256-' + crypto.createHash('sha256').update(m[1], 'utf8').digest('base64');
}
function recipeCsp(drop) {
  const parts = {
    hash: `'${importMapHash()}'`, wasm: "'wasm-unsafe-eval'", worker: 'worker-src blob:', connect: "connect-src 'self' blob:", img: "img-src 'self' blob:",
  };
  const script = ["'self'", drop === 'hash' ? null : parts.hash, drop === 'wasm' ? null : parts.wasm].filter(Boolean).join(' ');
  return [`default-src 'self'`, `script-src ${script}`, drop === 'worker' ? null : parts.worker, drop === 'connect' ? null : parts.connect, drop === 'img' ? null : parts.img].filter(Boolean).join('; ');
}
const withCsp = (csp, extra = '') => `${BASE}/index.html?csp=${encodeURIComponent(csp)}${extra}`;

async function makePoster(browser) {
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 800 }, deviceScaleFactor: 2 });
  const page = await ctx.newPage();
  await page.goto(`${BASE}/index.html#poster`);
  await is3d(page);
  await page.waitForTimeout(1000);
  const png = await page.locator('#model3d').screenshot({ omitBackground: true });
  await sharp(png).webp({ quality: 80, alphaQuality: 90, effort: 6 }).toFile(path.join(ROOT, 'poster.webp'));
  await ctx.close();
}

// Сборка по тексту рецепта (если чего-то нет или --build): копия three, декодер Draco, OBJ -> GLB, сжатие.
function buildFromRecipe() {
  const { spawnSync } = require('child_process');
  const KIT = path.resolve(PARENT, '..');
  const run = (cwd, args) => {
    const r = spawnSync('npx', args, { cwd, encoding: 'utf8' });
    if (r.status !== 0) throw new Error(`npx ${args.join(' ')} -> exit ${r.status}: ${(r.stderr || '').slice(-300)}`);
    return (r.stdout + r.stderr).trim().split('\n').pop();
  };
  fs.mkdirSync(path.join(ROOT, 'vendor'), { recursive: true });
  fs.mkdirSync(path.join(ROOT, 'work'), { recursive: true });
  if (!fs.existsSync(path.join(ROOT, 'vendor/three'))) fs.symlinkSync('../../../node_modules/three', path.join(ROOT, 'vendor/three'));
  fs.mkdirSync(path.join(ROOT, 'draco'), { recursive: true });
  const dsrc = path.join(KIT, 'node_modules/three/examples/jsm/libs/draco/gltf');
  for (const f of fs.readdirSync(dsrc)) fs.copyFileSync(path.join(dsrc, f), path.join(ROOT, 'draco', f));
  const out = [];
  out.push(run(PARENT, ['obj2gltf', '-i', 'src/obj/ai-export.obj', '-o', path.join(ROOT, 'work/from-obj.glb')]));
  out.push(run(KIT, ['@gltf-transform/cli', 'optimize', path.join(PARENT, 'src/ai-export.glb'), path.join(ROOT, 'model.glb'), '--compress', 'draco', '--texture-compress', 'webp']));
  out.push(run(KIT, ['@gltf-transform/cli', 'optimize', path.join(ROOT, 'work/from-obj.glb'), path.join(ROOT, 'work/from-obj-opt.glb'), '--compress', 'draco', '--texture-compress', 'webp']));
  console.log('built: ' + out.join(' | '));
}

async function main() {
  const need = ['model.glb', 'work/from-obj.glb', 'work/from-obj-opt.glb', 'draco/draco_decoder.wasm', 'vendor/three/build/three.module.js'];
  if (process.argv.includes('--build') || need.some((f) => !fs.existsSync(path.join(ROOT, f)))) buildFromRecipe();
  const server = await startServer();
  if (process.argv.includes('--serve')) { console.log(`serving ${BASE}/ (Ctrl+C to stop)`); return; }
  const browser = await chromium.launch();
  try {
    if (process.argv.includes('--poster') || !fs.existsSync(path.join(ROOT, 'poster.webp'))) await makePoster(browser);

    // 0. контроль: предупреждение про ReadPixels даёт сам headless GL, не three
    await check('control: ReadPixels GPU-stall warning is environmental', async () => {
      const ctx = await browser.newContext(); const page = await ctx.newPage();
      const msgs = []; page.on('console', (m) => msgs.push(m.text()));
      await page.setContent('<canvas id=c width=64 height=64></canvas>');
      await page.evaluate(() => { const gl = document.getElementById('c').getContext('webgl2'); gl.clearColor(1, 0, 0, 1); gl.clear(gl.COLOR_BUFFER_BIT); const px = new Uint8Array(4); gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, px); });
      await page.locator('#c').screenshot();
      await page.waitForTimeout(300); await ctx.close();
      return { ok: true, details: `bare WebGL2 page console: ${JSON.stringify(msgs.filter((m) => ENV_NOISE.test(m)).length)} ReadPixels messages (filtered everywhere below)` };
    });

    // 1. пайплайн из рецепта: размеры и расширения
    await check('pipeline: recipe optimize output', async () => {
      const { NodeIO } = await import(require.resolve('@gltf-transform/core', { paths: [path.resolve(ROOT, '../..')] }));
      const { ALL_EXTENSIONS } = await import(require.resolve('@gltf-transform/extensions', { paths: [path.resolve(ROOT, '../..')] }));
      const draco3d = require(require.resolve('draco3dgltf', { paths: [path.resolve(ROOT, '../..')] }));
      const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({ 'draco3d.decoder': await draco3d.createDecoderModule() });
      const info = async (f) => {
        const doc = await io.read(f); const root = doc.getRoot();
        let tris = 0; for (const m of root.listMeshes()) for (const p of m.listPrimitives()) tris += (p.getIndices() ? p.getIndices().getCount() : p.getAttribute('POSITION').getCount()) / 3;
        const tex = root.listTextures().map((t) => `${t.getMimeType()} ${t.getSize().join('x')} ${kb(t.getImage().byteLength)}KB`);
        return { mb: +(fs.statSync(f).size / 1048576).toFixed(2), tris, ext: root.listExtensionsUsed().map((e) => e.extensionName).sort(), tex };
      };
      const src = await info(path.join(PARENT, 'src/ai-export.glb'));
      const out = await info(path.join(ROOT, 'model.glb'));
      const objRaw = await info(path.join(ROOT, 'work/from-obj.glb'));
      const objOpt = await info(path.join(ROOT, 'work/from-obj-opt.glb'));
      const ok = out.mb <= 2 && out.ext.includes('KHR_draco_mesh_compression') && out.ext.includes('EXT_texture_webp') && objRaw.tex.length === 1 && objOpt.mb <= 2;
      return { ok, details: `src ${JSON.stringify(src)} -> model.glb ${JSON.stringify(out)}; OBJ route: obj2gltf ${JSON.stringify(objRaw)} -> optimize ${JSON.stringify(objOpt)}` };
    });

    // 2. ПК: постер сразу, three после load и FCP, модель видна, консоль чистая, байты
    let baseRate = null;
    await check('desktop: poster first, then 3D after load+FCP, textured model, clean console', async () => {
      const ctx = await browser.newContext({ viewport: { width: 1280, height: 800 } });
      await ctx.addInitScript(COUNTERS);
      const page = await ctx.newPage();
      const bag = watchConsole(page);
      const bytes = await trackBytes(page);
      await page.goto(`${BASE}/index.html`);
      await is3d(page);
      await page.waitForTimeout(1500);
      const t = await page.evaluate(() => {
        const fcp = performance.getEntriesByName('first-contentful-paint')[0]?.startTime;
        const nav = performance.getEntriesByType('navigation')[0];
        const res = (s) => performance.getEntriesByType('resource').find((e) => e.name.includes(s))?.startTime;
        return { fcp, load: nav.loadEventEnd, three: res('three.module.js'), glb: res('model.glb'), poster: res('poster.webp'), t3d: window.__c.t3d };
      });
      const st = await modelStats(await page.locator('#model3d').screenshot());
      const posterOpacity = await page.$eval('.poster', (e) => getComputedStyle(e).opacity);
      baseRate = await rate(page, 2000);
      await ctx.close();
      const ok = t.three > t.fcp && t.three >= t.load && st.cover > 0.1 && st.sat > 0.3 && st.clip < 0.01 && posterOpacity === '0' && bag.length === 0 && baseRate.draws > 0;
      return { ok, details: `FCP ${t.fcp?.toFixed(0)}ms load ${t.load?.toFixed(0)} three req ${t.three?.toFixed(0)} glb req ${t.glb?.toFixed(0)} 3D shown ${t.t3d?.toFixed(0)}ms; cover ${(st.cover * 100).toFixed(1)}% sat ${st.sat.toFixed(2)} clipped ${(st.clip * 100).toFixed(2)}%; ${baseRate.draws} draws/s ${baseRate.raf} rAF/s; bytes ${kb(bytes.total)}KB ${JSON.stringify(Object.fromEntries(Object.entries(bytes.by).map(([k, v]) => [k, kb(v)])))}; console ${JSON.stringify(bag)}` };
    });

    // 3. вне экрана цикл стоит, возвращается; 20 раз туда-обратно — без двойных циклов и лишних слушателей
    await check('loop: stops offscreen, resumes, no duplicate loops after 20 scroll cycles', async () => {
      const ctx = await browser.newContext({ viewport: { width: 1280, height: 800 } });
      await ctx.addInitScript(COUNTERS);
      const page = await ctx.newPage();
      const bag = watchConsole(page);
      await page.goto(`${BASE}/index.html`);
      await is3d(page); await page.waitForTimeout(800);
      const on1 = await rate(page, 1500);
      await page.evaluate(() => scrollTo(0, document.body.scrollHeight)); await page.waitForTimeout(400);
      const off1 = await rate(page, 1500);
      for (let i = 0; i < 20; i++) {
        await page.evaluate(() => scrollTo(0, document.body.scrollHeight)); await page.waitForTimeout(60);
        await page.evaluate(() => scrollTo(0, 0)); await page.waitForTimeout(60);
      }
      await page.waitForTimeout(400);
      const on2 = await rate(page, 1500);
      await page.evaluate(() => scrollTo(0, document.body.scrollHeight)); await page.waitForTimeout(400);
      const off2 = await rate(page, 1500);
      const cdp = await ctx.newCDPSession(page);
      const { result } = await cdp.send('Runtime.evaluate', { expression: 'window' });
      const { listeners } = await cdp.send('DOMDebugger.getEventListeners', { objectId: result.objectId });
      const pm = listeners.filter((l) => l.type === 'pointermove').length;
      await ctx.close();
      const ok = on1.draws > 0 && off1.draws === 0 && off1.raf === 0 && on2.draws > 0 && on2.raf <= on1.raf * 1.4 + 2 && off2.draws === 0 && off2.raf === 0 && pm === 1 && bag.length === 0;
      return { ok, details: `on ${JSON.stringify(on1)} off ${JSON.stringify(off1)} after 20 cycles on ${JSON.stringify(on2)} off ${JSON.stringify(off2)}; window pointermove listeners ${pm}; console ${JSON.stringify(bag)}` };
    });

    // 4. возврат после паузы: модель не перескакивает (dt после паузы)
    await check('loop: no rotation jump after 3 s offscreen', async () => {
      const ctx = await browser.newContext({ viewport: { width: 1280, height: 800 } });
      const page = await ctx.newPage();
      await page.goto(`${BASE}/index.html`);
      await is3d(page); await page.waitForTimeout(500);
      const s0 = await page.$eval('#model3d', (b) => [b.m3d.spin, performance.now()]);
      await page.waitForTimeout(500);
      const s1 = await page.$eval('#model3d', (b) => [b.m3d.spin, performance.now()]);
      const perSec = (s1[0] - s0[0]) / ((s1[1] - s0[1]) / 1000);
      await page.evaluate(() => scrollTo(0, document.body.scrollHeight)); await page.waitForTimeout(300);
      const a = await page.$eval('#model3d', (b) => b.m3d.spin);
      await page.waitForTimeout(3000);
      await page.evaluate(() => new Promise((r) => { scrollTo(0, 0); requestAnimationFrame(() => requestAnimationFrame(() => requestAnimationFrame(r))); }));
      const b = await page.$eval('#model3d', (x) => x.m3d.spin);
      await ctx.close();
      const jump = b - a;
      return { ok: jump < 0.3, details: `spin ${perSec.toFixed(3)} rad/s on screen; after 3 s offscreen, 3 frames later spin moved ${jump.toFixed(3)} rad (expect < 0.3; 0.75+ without the dt cap)` };
    });

    // 5. ресайз и DPR
    await check('resize: canvas buffer = box x min(DPR,2), no overflow', async () => {
      const out = [];
      let ok = true;
      for (const dsf of [1, 3]) {
        const ctx = await browser.newContext({ viewport: { width: 1280, height: 800 }, deviceScaleFactor: dsf });
        const page = await ctx.newPage();
        const bag = watchConsole(page);
        await page.goto(`${BASE}/index.html`);
        await is3d(page); await page.waitForTimeout(300);
        await page.setViewportSize({ width: 900, height: 700 }); await page.waitForTimeout(500);
        const m = await page.evaluate(() => { const c = document.querySelector('.model3d canvas'), b = document.querySelector('.model3d').getBoundingClientRect(), r = c.getBoundingClientRect(); return { box: Math.round(b.width), css: Math.round(r.width), buf: c.width, sw: document.documentElement.scrollWidth, vw: innerWidth }; });
        const ratio = m.buf / m.box;
        const good = m.css === m.box && Math.abs(ratio - Math.min(dsf, 2)) < 0.02 && m.sw <= m.vw && bag.length === 0;
        ok = ok && good;
        out.push(`DPR ${dsf}: box ${m.box} css ${m.css} buffer ${m.buf} (x${ratio.toFixed(2)}) scrollWidth ${m.sw}/${m.vw} console ${bag.length}`);
        await ctx.close();
      }
      return { ok, details: out.join('; ') };
    });

    // 6. только постер: reduced motion, телефон, нет WebGL (заглушка и флаг Chromium)
    for (const [name, opts, init] of [
      ['reduced motion -> poster only', { viewport: { width: 1280, height: 800 }, reducedMotion: 'reduce' }],
      ['phone 390px -> poster only', { viewport: { width: 390, height: 844 }, deviceScaleFactor: 3, isMobile: true, hasTouch: true }],
      ['no WebGL (getContext stub) -> poster only', { viewport: { width: 1280, height: 800 } }, NO_WEBGL],
    ]) {
      await check(name, async () => {
        const ctx = await browser.newContext(opts);
        await ctx.addInitScript(COUNTERS);
        if (init) await ctx.addInitScript(init);
        const page = await ctx.newPage();
        const bag = watchConsole(page);
        const bytes = await trackBytes(page);
        await page.goto(`${BASE}/index.html`, { waitUntil: 'load' });
        await page.waitForTimeout(2000);
        const m = await page.evaluate(() => ({ canvas: !!document.querySelector('canvas'), poster: (() => { const p = document.querySelector('.poster'); return p.complete && p.naturalWidth > 0 && getComputedStyle(p).opacity === '1'; })(), draws: window.__c.draws, sw: document.documentElement.scrollWidth, vw: innerWidth }));
        const st = await modelStats(await page.locator('#model3d').screenshot());
        await ctx.close();
        const h = heavy(bytes.urls);
        const ok = !m.canvas && m.poster && m.draws === 0 && h.length === 0 && m.sw <= m.vw && st.cover > 0.1 && bag.length === 0;
        return { ok, details: `canvas ${m.canvas} poster ${m.poster} (cover ${(st.cover * 100).toFixed(1)}%) draws ${m.draws} heavy requests ${h.length} total ${kb(bytes.total)}KB scrollWidth ${m.sw}/${m.vw} console ${JSON.stringify(bag)}` };
      });
    }
    await check('no WebGL (chromium --disable-webgl) -> poster only', async () => {
      const b2 = await chromium.launch({ args: ['--disable-webgl'] });
      const ctx = await b2.newContext({ viewport: { width: 1280, height: 800 } });
      const page = await ctx.newPage();
      const bag = watchConsole(page);
      await page.goto(`${BASE}/index.html`, { waitUntil: 'load' });
      await page.waitForTimeout(2000);
      const m = await page.evaluate(() => ({ gl2: !!document.createElement('canvas').getContext('webgl2'), canvas: !!document.querySelector('canvas'), poster: document.querySelector('.poster').naturalWidth > 0 }));
      await b2.close();
      return { ok: !m.gl2 && !m.canvas && m.poster && bag.length === 0, details: `${JSON.stringify(m)} console ${JSON.stringify(bag)}` };
    });

    // 7. неверный путь декодера: постер остаётся
    await check('wrong Draco decoder path -> poster stays, no blank canvas', async () => {
      const ctx = await browser.newContext({ viewport: { width: 1280, height: 800 } });
      const page = await ctx.newPage();
      const bag = watchConsole(page);
      await page.goto(`${BASE}/index.html?decoder=/nope/`);
      await page.waitForTimeout(4000);
      const m = await page.evaluate(() => ({ is3d: !!document.querySelector('.is-3d'), posterOpacity: getComputedStyle(document.querySelector('.poster')).opacity }));
      await ctx.close();
      return { ok: !m.is3d && m.posterOpacity === '1', details: `${JSON.stringify(m)}; console: ${JSON.stringify(bag)}` };
    });

    // 8. CSP: строгая политика, политика из рецепта, и что каждая добавка нужна
    await check('csp strict (default-src self; script-src self) -> poster stays', async () => {
      const ctx = await browser.newContext({ viewport: { width: 1280, height: 800 } });
      const page = await ctx.newPage();
      const bag = watchConsole(page);
      await page.goto(withCsp("default-src 'self'; script-src 'self'"));
      await page.waitForTimeout(3000);
      const m = await page.evaluate(() => ({ is3d: !!document.querySelector('.is-3d'), poster: document.querySelector('.poster').naturalWidth > 0, styled: getComputedStyle(document.body).backgroundColor }));
      await ctx.close();
      return { ok: !m.is3d && m.poster, details: `${JSON.stringify(m)}; console: ${JSON.stringify(bag.map((s) => s.slice(0, 110)))}` };
    });
    await check('csp from recipe -> textured 3D, clean console', async () => {
      const csp = recipeCsp();
      const ctx = await browser.newContext({ viewport: { width: 1280, height: 800 } });
      const page = await ctx.newPage();
      const bag = watchConsole(page);
      await page.goto(withCsp(csp));
      await is3d(page); await page.waitForTimeout(1200);
      const st = await modelStats(await page.locator('#model3d').screenshot());
      await ctx.close();
      return { ok: st.cover > 0.1 && st.sat > 0.3 && bag.length === 0, details: `policy "${csp}" cover ${(st.cover * 100).toFixed(1)}% sat ${st.sat.toFixed(2)} console ${JSON.stringify(bag)}` };
    });
    for (const drop of ['hash', 'wasm', 'worker', 'connect']) {
      await check(`csp without ${drop} -> breaks (addition is needed)`, async () => {
        const ctx = await browser.newContext({ viewport: { width: 1280, height: 800 } });
        const page = await ctx.newPage();
        const bag = watchConsole(page);
        await page.goto(withCsp(recipeCsp(drop)));
        await page.waitForTimeout(5000);
        const shown = await page.evaluate(() => !!document.querySelector('.is-3d'));
        const st = shown ? await modelStats(await page.locator('#model3d').screenshot()) : null;
        await ctx.close();
        const broken = !shown || st.sat < 0.15;
        return { ok: broken && bag.some((s) => /Content Security Policy|violates/i.test(s)), details: `3D shown ${shown}${st ? ` sat ${st.sat.toFixed(2)}` : ''}; first console line: ${(bag[0] || '-').slice(0, 160)}` };
      });
    }
    await check('csp img-src blob: needed on the Safari<17 texture path (UA spoof)', async () => {
      const ua = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/16.6 Safari/605.1.15';
      const res = {};
      for (const drop of [null, 'img']) {
        const ctx = await browser.newContext({ viewport: { width: 1280, height: 800 }, userAgent: ua });
        const page = await ctx.newPage();
        const bag = watchConsole(page);
        await page.goto(withCsp(recipeCsp(drop)));
        await is3d(page); await page.waitForTimeout(1200);
        const st = await modelStats(await page.locator('#model3d').screenshot());
        res[drop || 'full'] = { sat: +st.sat.toFixed(2), csp: bag.filter((s) => /Content Security Policy/.test(s)).length };
        await ctx.close();
      }
      return { ok: res.full.sat > 0.3 && res.full.csp === 0 && res.img.sat < 0.15 && res.img.csp > 0, details: JSON.stringify(res) };
    });

    // 9. сжатая модель в браузере выглядит как исходная (тот же кадр)
    await check('visual: compressed GLB (GLB and OBJ routes) vs uncompressed source', async () => {
      const shot = async (model) => {
        const ctx = await browser.newContext({ viewport: { width: 1280, height: 800 }, deviceScaleFactor: 1 });
        const page = await ctx.newPage();
        const bag = watchConsole(page);
        await page.goto(`${BASE}/index.html?model=${model}#poster`);
        await is3d(page, 60000); await page.waitForTimeout(1000);
        const png = await page.locator('#model3d').screenshot({ omitBackground: true });
        await ctx.close();
        if (bag.length) throw new Error(model + ' console: ' + bag.join(' | '));
        return png;
      };
      const src = await shot('/src/ai-export.glb');
      const outs = {};
      for (const m of ['model.glb', 'work/from-obj.glb', 'work/from-obj-opt.glb']) {
        const r = await compare(src, await shot(m));
        outs[m] = `PSNR ${r.psnr.toFixed(1)} dB, silhouette diff ${(r.silhouette * 100).toFixed(2)}%`;
      }
      fs.writeFileSync(path.join(ROOT, 'work/src-render.png'), src);
      const ok = Object.values(outs).every((s) => +s.match(/PSNR ([\d.]+)/)[1] > 33 && +s.match(/diff ([\d.]+)/)[1] < 0.5);
      return { ok, details: JSON.stringify(outs) };
    });

    // 10. постер совпадает с первым кадром (смена без скачка): цикл замораживается в момент .is-3d
    await check('poster matches the first 3D frame (crossfade without a jump)', async () => {
      const ctx = await browser.newContext({ viewport: { width: 1280, height: 800 }, deviceScaleFactor: 2 });
      await ctx.addInitScript(() => {
        new MutationObserver((_, obs) => {
          const b = document.querySelector('.model3d.is-3d');
          if (b && b.m3d) { obs.disconnect(); b.m3d.renderer.setAnimationLoop(null); b.m3d.renderer.setAnimationLoop = () => {}; }
        }).observe(document, { attributes: true, subtree: true, attributeFilter: ['class'] });
      });
      const page = await ctx.newPage();
      await page.route('**/3d.js', async (r) => { await new Promise((x) => setTimeout(x, 300)); r.continue(); });
      await page.goto(`${BASE}/index.html`, { waitUntil: 'load' });
      await page.waitForTimeout(100);
      const before = await page.locator('#model3d').screenshot();
      const posterVisible = await page.evaluate(() => !document.querySelector('.is-3d'));
      await is3d(page);
      const op = [];
      for (let i = 0; i < 4; i++) { op.push(await page.$eval('.model3d canvas', (c) => (+getComputedStyle(c).opacity).toFixed(2))); await page.waitForTimeout(120); }
      await page.waitForTimeout(800);
      const after = await page.locator('#model3d').screenshot();
      await ctx.close();
      const r = await compare(before, after);
      return { ok: posterVisible && r.psnr > 24 && op[0] < 1, details: `poster shown before 3D: ${posterVisible}; poster vs first 3D frame PSNR ${r.psnr.toFixed(1)} dB; canvas opacity during fade ${op.join(' -> ')}` };
    });

    // 12. ловушки: что выходит, если пропустить детали, которые рецепт теперь называет явно
    await check('trap: PerformanceObserver without buffered:true + slow app.js -> 3D never loads', async () => {
      const src = fs.readFileSync(path.join(ROOT, 'app.js'), 'utf8');
      const noBuf = src.replace(", buffered: true", '');
      if (noBuf === src) throw new Error('buffered: true not found in app.js');
      const run = async (delay) => {
        const ctx = await browser.newContext({ viewport: { width: 1280, height: 800 } });
        const page = await ctx.newPage();
        await page.route('**/app.js', async (r) => { await new Promise((x) => setTimeout(x, delay)); r.fulfill({ status: 200, contentType: 'text/javascript', body: noBuf }); });
        await page.goto(`${BASE}/index.html`);
        const shown = await page.waitForSelector('.model3d.is-3d', { timeout: 6000 }).then(() => true, () => false);
        await ctx.close();
        return shown;
      };
      const fast = await run(0), slow = await run(400);
      return { ok: !slow, details: `without buffered: app.js on time -> 3D ${fast ? 'shown' : 'missing'}; app.js 400 ms late (FCP already past) -> 3D ${slow ? 'shown' : 'never shown'}` };
    });
    await check('trap: dt without a cap -> rotation jump after 3 s offscreen', async () => {
      const src = fs.readFileSync(path.join(ROOT, '3d.js'), 'utf8');
      const noCap = src.replace('Math.min(t - last, 100) / 1000', '(t - last) / 1000');
      if (noCap === src) throw new Error('dt cap not found in 3d.js');
      const run = async (body) => {
        const ctx = await browser.newContext({ viewport: { width: 1280, height: 800 } });
        const page = await ctx.newPage();
        if (body) await page.route('**/3d.js', (r) => r.fulfill({ status: 200, contentType: 'text/javascript', body }));
        await page.goto(`${BASE}/index.html`);
        await is3d(page); await page.waitForTimeout(500);
        const spin = () => page.$eval('#model3d', (b) => b.m3d.spin);
        const frames = (n) => page.evaluate((k) => new Promise((r) => { const f = () => (--k ? requestAnimationFrame(f) : r()); requestAnimationFrame(f); }), n);
        await page.evaluate(() => scrollTo(0, document.body.scrollHeight)); await page.waitForTimeout(300);
        const a = await spin(); await page.waitForTimeout(3000);
        await page.evaluate(() => scrollTo(0, 0)); await frames(3);
        const jump = (await spin()) - a;
        await ctx.close();
        return +jump.toFixed(3);
      };
      const capped = await run(null), uncapped = await run(noCap);
      return { ok: capped < 0.3 && uncapped - capped > 0.5, details: `spin change over the first frames back on screen, rad: with cap ${capped}, without cap ${uncapped} (spin 0.25 rad/s, so 3 s offscreen = 0.75 rad jump without the cap; rAF also pauses in background tabs, same mechanism)` };
    });
    await check('trap: camera.aspect without updateProjectionMatrix() -> stretched model in a 2:1 box', async () => {
      const src = fs.readFileSync(path.join(ROOT, '3d.js'), 'utf8');
      const noUpd = src.replace('camera.updateProjectionMatrix();', '');
      if (noUpd === src) throw new Error('updateProjectionMatrix not found');
      const wide = '.model3d { aspect-ratio: 2 / 1 !important; max-width: 800px !important; }';
      const bboxRatio = async (body) => {
        const ctx = await browser.newContext({ viewport: { width: 1600, height: 900 } });
        const page = await ctx.newPage();
        if (body) await page.route('**/3d.js', (r) => r.fulfill({ status: 200, contentType: 'text/javascript', body }));
        await page.goto(`${BASE}/index.html#poster`);
        await page.addStyleTag({ content: wide });
        await is3d(page); await page.waitForTimeout(1000);
        const png = await page.locator('#model3d').screenshot({ omitBackground: true });
        await ctx.close();
        const { data, w, h } = await raw(png);
        let x0 = w, x1 = 0, y0 = h, y1 = 0;
        for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const i = (y * w + x) * 4; const d = Math.max(data[i], data[i + 1], data[i + 2]); if (data[i + 3] > 200 && d > 60) { if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; } }
        return +((x1 - x0) / (y1 - y0)).toFixed(2);
      };
      const good = await bboxRatio(null), bad = await bboxRatio(noUpd);
      return { ok: bad > good * 1.5, details: `model width/height on screen: with updateProjectionMatrix ${good}, without ${bad}` };
    });
    await check('trap: setSize(w, h, false) without canvas CSS size -> canvas 2x its box at DPR 2', async () => {
      const css = fs.readFileSync(path.join(ROOT, 'style.css'), 'utf8');
      const noSize = css.replace('.model3d .poster, .model3d canvas { position: absolute; inset: 0; width: 100%; height: 100%; display: block; }', '.model3d .poster { position: absolute; inset: 0; width: 100%; height: 100%; display: block; } .model3d canvas { position: absolute; inset: 0; display: block; }');
      if (noSize === css) throw new Error('canvas rule not found in style.css');
      const ctx = await browser.newContext({ viewport: { width: 1280, height: 800 }, deviceScaleFactor: 2 });
      const page = await ctx.newPage();
      await page.route('**/style.css', (r) => r.fulfill({ status: 200, contentType: 'text/css', body: noSize }));
      await page.goto(`${BASE}/index.html`);
      await is3d(page); await page.waitForTimeout(500);
      const m = await page.evaluate(() => ({ box: Math.round(document.querySelector('.model3d').getBoundingClientRect().width), css: Math.round(document.querySelector('.model3d canvas').getBoundingClientRect().width) }));
      await ctx.close();
      return { ok: m.css >= m.box * 1.9, details: `box ${m.box}px, canvas shown at ${m.css}px` };
    });

    // 11. FCP раньше, чем выполнился app.js? (тогда без buffered: true наблюдатель промолчит)
    await check('timing: is FCP already past when app.js runs (slow app.js)', async () => {
      const ctx = await browser.newContext({ viewport: { width: 1280, height: 800 } });
      await ctx.addInitScript(COUNTERS);
      const page = await ctx.newPage();
      const body = 'window.__fcpAtRun = performance.getEntriesByName("first-contentful-paint").length;\n' + fs.readFileSync(path.join(ROOT, 'app.js'), 'utf8');
      await page.route('**/app.js', async (r) => { await new Promise((x) => setTimeout(x, 400)); r.fulfill({ status: 200, contentType: 'text/javascript', body }); });
      await page.goto(`${BASE}/index.html`);
      await is3d(page);
      const v = await page.evaluate(() => window.__fcpAtRun);
      await ctx.close();
      return { ok: true, details: `FCP entries already present when the delayed module ran: ${v} -> buffered: true is ${v ? 'required' : 'not required in this run'}; 3D still appeared` };
    });
  } finally {
    await browser.close();
    server.close();
    fs.mkdirSync(path.join(ROOT, 'work'), { recursive: true });
    fs.writeFileSync(path.join(ROOT, 'work/test-output.txt'), lines.join('\n') + '\n');
    console.log(fails ? `${fails} FAIL` : 'all PASS');
    process.exitCode = fails ? 1 : 0;
  }
}
main().catch((e) => { console.error(e); process.exit(1); });
