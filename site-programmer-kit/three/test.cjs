// Проверка рецепта «3D-модель на Three.js» в headless Chromium. Запуск: node test.cjs
// Сам поднимает сервер на 127.0.0.1:8631 (другой порт: PORT=8632 node test.cjs) и гасит его. Модели готовят: node make-models.mjs && node pipeline.mjs
// Печатает «PASS имя» / «FAIL имя: детали», код выхода 1 при любом FAIL. Строки «repro:» подтверждают поломки рецепта как написан.
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { spawnSync } = require('node:child_process');
const { chromium } = require('playwright');
const sharp = require('sharp');
const { start } = require('./server.cjs');
const { diff, coverage, clipped, raw } = require('./lib-img.cjs');

const PORT = +process.env.PORT || 8631;
const BASE = `http://127.0.0.1:${PORT}/`;
const BG = [0xf3, 0xed, 0xe4];
const DIR = __dirname;
const SHOTS = path.join(DIR, 'shots');
fs.mkdirSync(SHOTS, { recursive: true });
let failed = 0;
const summary = {};
const pass = (n, d) => console.log(`PASS ${n}${d ? ': ' + d : ''}`);
const fail = (n, d) => { failed++; console.log(`FAIL ${n}: ${d}`); };
const check = (n, ok, d) => (ok ? pass(n, d) : fail(n, d));
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const kb = (b) => Math.round(b / 1024);

// счётчики в странице: колбэки rAF, вызовы отрисовки WebGL, момент появления модели (.is-3d)
function counters() {
  window.__raf = 0;
  window.__draws = 0;
  const raf = window.requestAnimationFrame.bind(window);
  window.requestAnimationFrame = (cb) => raf((t) => { window.__raf++; cb(t); });
  for (const k of ['drawElements', 'drawArrays']) {
    const f = WebGL2RenderingContext.prototype[k];
    WebGL2RenderingContext.prototype[k] = function (...a) { window.__draws++; return f.apply(this, a); };
  }
  new MutationObserver(() => {
    if (!window.__ready && document.querySelector('.model3d.is-3d')) window.__ready = performance.now();
  }).observe(document, { subtree: true, attributes: true, attributeFilter: ['class'] });
}
const noWebGL = () => {
  const g = HTMLCanvasElement.prototype.getContext;
  HTMLCanvasElement.prototype.getContext = function (type, ...a) { return /webgl/.test(type) ? null : g.call(this, type, ...a); };
};

let ENV_WARNING = null; // предупреждение драйвера headless SwiftShader — фильтруется, только если его даёт и голый canvas
function watch(page) {
  const msgs = [];
  page.on('console', (m) => {
    if ((m.type() === 'error' || m.type() === 'warning') && !(ENV_WARNING && ENV_WARNING.test(m.text()))) msgs.push(`${m.type()}: ${m.text()}`);
  });
  page.on('pageerror', (e) => msgs.push('pageerror: ' + e.message));
  return msgs;
}
async function trackBytes(ctx, page) {
  const cdp = await ctx.newCDPSession(page);
  await cdp.send('Network.enable');
  const req = {};
  cdp.on('Network.responseReceived', (e) => { req[e.requestId] = { url: e.response.url, bytes: 0 }; });
  cdp.on('Network.loadingFinished', (e) => { if (req[e.requestId]) req[e.requestId].bytes = e.encodedDataLength; });
  return {
    cdp,
    urls: () => Object.values(req).map((r) => r.url.replace(BASE, '')),
    sum: () => {
      const s = { total: 0, js: 0, wasm: 0, glb: 0, image: 0, other: 0 };
      for (const r of Object.values(req)) {
        s.total += r.bytes;
        const k = /\.m?js(\?|$)/.test(r.url) ? 'js' : /\.wasm/.test(r.url) ? 'wasm' : /\.glb/.test(r.url) ? 'glb' : /\.(webp|png|avif|jpg)/.test(r.url) ? 'image' : 'other';
        s[k] += r.bytes;
      }
      return s;
    },
  };
}
const fmtBytes = (s) => `total ${kb(s.total)} KB (js ${kb(s.js)}, wasm ${kb(s.wasm)}, glb ${kb(s.glb)}, images ${kb(s.image)}, html/css ${kb(s.other)})`;
// модель видна и с текстурой: доля пикселей, отличных от фона, и средняя насыщенность этих пикселей
async function modelStats(png) {
  const a = await raw(png);
  let n = 0, sat = 0, clip = 0;
  for (let i = 0; i < a.data.length; i += 4) {
    const r = a.data[i], g = a.data[i + 1], b = a.data[i + 2];
    if (Math.max(Math.abs(r - BG[0]), Math.abs(g - BG[1]), Math.abs(b - BG[2])) <= 24) continue;
    n++;
    const mx = Math.max(r, g, b), mn = Math.min(r, g, b);
    sat += mx ? (mx - mn) / mx : 0;
    if (mx >= 250) clip++;
  }
  const total = a.w * a.h;
  return { coverage: +(n / total).toFixed(3), saturation: +(n ? sat / n : 0).toFixed(3), clippedPct: +(n ? (100 * clip) / n : 0).toFixed(2) };
}
const textured = (s) => s.coverage > 0.12 && s.saturation > 0.25;

async function openIndex(browser, { ctxOpts = {}, init = [], url = 'index.html', model = null, waitModel = true, timeout = 30000 } = {}) {
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 800 }, ...ctxOpts });
  const page = await ctx.newPage();
  await page.addInitScript(counters);
  for (const f of init) await page.addInitScript(f);
  const msgs = watch(page);
  const bytes = await trackBytes(ctx, page);
  if (model) await page.route('**/models/model.glb', (r) => r.continue({ url: BASE + 'models/' + model }));
  await page.goto(BASE + url);
  let ready = false;
  if (waitModel) ready = await page.waitForSelector('.model3d.is-3d', { timeout }).then(() => true, () => false);
  return { ctx, page, msgs, bytes, ready };
}
async function drawsIn(page, ms) {
  await page.evaluate(() => { window.__draws = 0; window.__raf = 0; });
  await sleep(ms);
  return page.evaluate(() => ({ draws: window.__draws, raf: window.__raf }));
}
async function shotModel(page) {
  await sleep(800); // плавная смена постера на canvas
  return page.locator('.model3d').screenshot();
}

(async () => {
  const server = await start(PORT);
  const browser = await chromium.launch();
  try {
    // ---------- контроль окружения ----------
    {
      const page = await browser.newPage();
      const seen = [];
      page.on('console', (m) => seen.push(m.text()));
      await page.setContent('<canvas width=200 height=200></canvas><script>const gl=document.querySelector("canvas").getContext("webgl2",{alpha:true});let n=0;(function f(){gl.clearColor(1,0,0,1);gl.clear(gl.COLOR_BUFFER_BIT);if(++n<60)requestAnimationFrame(f)})()</script>');
      await sleep(1500);
      const w = seen.find((t) => /GPU stall due to ReadPixels/.test(t));
      if (w) ENV_WARNING = /GL Driver Message .*GPU stall due to ReadPixels/;
      pass('control: headless GL warning', w ? 'bare alpha WebGL2 canvas without three.js also logs "GPU stall due to ReadPixels" -> filtered as environment noise' : 'not emitted here, nothing filtered');
      await page.close();
    }

    // ---------- конвейер сжатия (факты) ----------
    const pipe = JSON.parse(fs.readFileSync(path.join(DIR, 'results', 'pipeline.json'), 'utf8'));
    const model = (f) => pipe.models.find((m) => m.file === f);
    const step = (n) => pipe.steps.find((s) => s.name === n);
    {
      const GT = path.join(DIR, '..', 'node_modules', '.bin', 'gltf-transform');
      const r = spawnSync(GT, ['inspect', 'src/obj/ai-export.obj'], { cwd: DIR, encoding: 'utf8' });
      const out = (r.stdout + r.stderr).trim().split('\n').filter(Boolean).pop();
      check('pipeline: gltf-transform does not read OBJ', r.status !== 0 && /JSON/.test(out), `exit ${r.status}: ${out}`);
      const o = model('from-obj.glb');
      check('pipeline: obj2gltf converts OBJ+MTL+PNG to GLB', o && o.triangles === 307200 && o.textures[0].mime === 'image/png',
        `${pipe.objMb} MB OBJ -> ${o.mb} MB GLB, ${o.triangles} tris, texture ${o.textures[0].size}, roughness ${o.materials[0].roughness}; then draco+webp -> ${model('from-obj-draco-webp.glb').mb} MB`);
      const a = model('asis-webp.glb');
      check('pipeline: optimize default --compress is meshopt', a.extensions.includes('EXT_meshopt_compression'),
        `"optimize --texture-compress webp" -> ${a.extensions.join(', ')}`);
      const s = model('src.glb'), d = model('draco-webp.glb'), m = model('meshopt-webp.glb');
      check('pipeline: draco + webp size', d.mb <= 2, `${s.mb} MB (${s.triangles} tris, PNG ${s.textures[0].size} ${s.textures[0].kb} KB) -> ${d.mb} MB (${d.triangles} tris after default simplify, WebP ${d.textures[0].kb} KB); meshopt ${m.mb} MB (gzip ${m.gzipMb})`);
      for (const v of ['draco-webp-nosimp.glb', 'draco-webp-1024.glb', 'draco-webp-r25.glb', 'draco-avif.glb', 'draco-etc1s.glb', 'draco-uastc.glb']) {
        const x = model(v);
        pass('pipeline: variant ' + v, `${x.mb} MB, ${x.triangles} tris, ${x.textures[0].mime} ${x.textures[0].size} ${x.textures[0].kb} KB`);
      }
      const un = step('npx-unscoped-name'), sc = step('npx-scoped-name');
      check('pipeline: npm package name is @gltf-transform/cli', un.exit !== 0 && /No versions available|E404/.test(un.error || '') && sc.exit === 0,
        `npm exec --package=gltf-transform -> exit ${un.exit} (${un.error}); --package=@gltf-transform/cli -> exit ${sc.exit}`);
      const hasKtx = spawnSync('sh', ['-c', 'command -v ktx'], { encoding: 'utf8' }).status === 0;
      const cli = fs.readFileSync(path.join(DIR, '..', 'node_modules', '@gltf-transform', 'cli', 'dist', 'cli.mjs'), 'utf8');
      const min = (cli.match(/KTX_SOFTWARE_VERSION_MIN = "([\d.]+)"/) || [])[1];
      const usesKtx = /spawn\("ktx", params\)/.test(cli);
      const e = step('etc1s-cli'), u = step('uastc-cli'), k = step('optimize-ktx2-cli');
      check('pipeline: etc1s/uastc need KTX-Software "ktx"', usesKtx && (hasKtx ? e.exit === 0 && u.exit === 0 : e.exit !== 0 && u.exit !== 0 && k.exit !== 0),
        `CLI spawns "ktx create" (not toktx), min KTX-Software ${min}; ktx on PATH: ${hasKtx}; etc1s exit ${e.exit}, uastc exit ${u.exit}, optimize --texture-compress ktx2 exit ${k.exit}: ${e.error || ''}`);
    }

    // ---------- целостность картинки после сжатия ----------
    {
      const ctx = await browser.newContext({ viewport: { width: 600, height: 600 }, deviceScaleFactor: 2 });
      const page = await ctx.newPage();
      const msgs = watch(page);
      const shot = async (q) => {
        await page.goto(BASE + 'compare.html?' + q);
        await page.waitForFunction(() => /^(ready|error)/.test(document.title), null, { timeout: 60000, polling: 100 });
        const t = await page.title();
        if (!t.startsWith('ready')) throw new Error(q + ': ' + t);
        return page.locator('#box').screenshot({ omitBackground: true });
      };
      const ref = await shot('model=models/src.glb&angle=0.6');
      const tiles = [ref];
      const rows = [];
      for (const v of ['from-obj.glb', 'draco-webp.glb', 'meshopt-webp.glb', 'from-obj-draco-webp.glb', 'draco-webp-1024.glb', 'draco-webp-r25.glb', 'draco-avif.glb']) {
        const img = await shot(`model=models/${v}&angle=0.6`);
        const d = await diff(ref, img);
        rows.push([v, d]);
        if (['draco-webp.glb', 'meshopt-webp.glb', 'from-obj-draco-webp.glb', 'draco-webp-1024.glb', 'draco-webp-r25.glb'].includes(v)) tiles.push(img);
        if (v === 'draco-webp.glb') { // до/после целиком: исходник 17,6 МБ слева, Draco + WebP справа
          const flat = (b) => sharp(b).flatten({ background: '#f3ede4' }).png().toBuffer();
          await sharp({ create: { width: 2400, height: 1200, channels: 3, background: '#f3ede4' } })
            .composite([{ input: await flat(ref), left: 0, top: 0 }, { input: await flat(img), left: 1200, top: 0 }]).png().toFile(path.join(SHOTS, 'before-after-draco-webp.png'));
        }
        const strict = ['draco-webp.glb', 'meshopt-webp.glb'].includes(v);
        check('visual: ' + v + ' vs uncompressed', d.silhouetteDiffPct < 0.5 && d.psnr >= (strict ? 40 : 34),
          `PSNR ${d.psnr} dB, mean |diff| ${d.meanAbsDiff}/255, silhouette ${d.silhouetteDiffPct}% (${strict ? 'need >=40 dB' : 'need >=34 dB'})`);
      }
      summary.visual = rows;
      // контактный лист: src, draco-webp, meshopt-webp, from-obj-draco-webp, 1024, ratio 0.25 (кроп по центру)
      const crops = await Promise.all(tiles.map((b) => sharp(b).extract({ left: 330, top: 330, width: 420, height: 420 }).flatten({ background: '#f3ede4' }).png().toBuffer()));
      await sharp({ create: { width: 3 * 424, height: 2 * 424, channels: 3, background: '#ffffff' } })
        .composite(crops.map((b, i) => ({ input: b, left: (i % 3) * 424, top: Math.floor(i / 3) * 424 }))).png().toFile(path.join(SHOTS, 'variants-crops.png'));
      const tm = {};
      for (const k of ['none', 'aces', 'agx', 'neutral']) tm[k] = await clipped(await shot('model=models/draco-webp.glb&angle=0.6&tm=' + k));
      summary.toneMapping = tm;
      check('visual: tone mapping', tm.none.clippedPct > 5 && tm.neutral.clippedPct < 1 && tm.neutral.meanSaturation > tm.aces.meanSaturation && tm.neutral.meanSaturation > tm.agx.meanSaturation,
        `clipped model pixels: none ${tm.none.clippedPct}%, ACES ${tm.aces.clippedPct}%, AgX ${tm.agx.clippedPct}%, Neutral ${tm.neutral.clippedPct}%; saturation none ${tm.none.meanSaturation}, ACES ${tm.aces.meanSaturation}, AgX ${tm.agx.meanSaturation}, Neutral ${tm.neutral.meanSaturation}`);
      check('visual: compare page console clean', msgs.length === 0, msgs.slice(0, 3).join(' | '));
      await ctx.close();
    }

    // ---------- исправленная страница: ПК ----------
    {
      const { ctx, page, msgs, bytes, ready } = await openIndex(browser);
      check('desktop: 3D model appears', ready, ready ? '.model3d.is-3d set' : 'no .is-3d in 30 s');
      const png = await shotModel(page);
      fs.writeFileSync(path.join(SHOTS, 'desktop-model.png'), png);
      const ms = await modelStats(png);
      const op = await page.evaluate(() => ({ img: getComputedStyle(document.querySelector('.model3d img')).opacity, canvas: getComputedStyle(document.querySelector('.model3d canvas')).opacity }));
      check('desktop: canvas not blank, textured model visible', textured(ms) && op.canvas === '1' && op.img === '0',
        `non-background pixels ${(ms.coverage * 100).toFixed(1)}%, mean saturation ${ms.saturation}, clipped ${ms.clippedPct}%, poster opacity ${op.img}, canvas opacity ${op.canvas}`);
      const t = await page.evaluate(() => {
        const nav = performance.getEntriesByType('navigation')[0];
        const r = performance.getEntriesByType('resource');
        const first = (re) => (r.find((e) => re.test(e.name)) || {}).startTime;
        const fcp = (performance.getEntriesByName('first-contentful-paint')[0] || {}).startTime;
        return { ready: window.__ready, load: nav.loadEventStart, fcp, three: first(/three\.module\.js/), glb: first(/\.glb/) };
      });
      summary.desktopTiming = t;
      check('desktop: three.js and model requested after first paint and load', t.three >= t.load && t.glb >= t.load && t.three >= t.fcp,
        `FCP ${Math.round(t.fcp)} ms, load ${Math.round(t.load)} ms, three.module.js requested at ${Math.round(t.three)} ms, model at ${Math.round(t.glb)} ms`);
      check('desktop: time to first rendered model', t.ready < 5000, `${Math.round(t.ready)} ms after navigation (localhost, software WebGL)`);
      const b = bytes.sum();
      summary.desktopBytes = b;
      check('desktop: bytes transferred', b.total < 2.5 * 1048576, fmtBytes(b) + '; files: ' + bytes.urls().filter((u) => /\.(m?js|wasm|glb|webp)/.test(u)).map((u) => u.replace('vendor/three/examples/jsm/', 'addons/')).join(', '));
      check('desktop: DPR 1 canvas size', await page.evaluate(() => { const c = document.querySelector('.model3d canvas'); return c.width === Math.round(c.clientWidth * devicePixelRatio); }), 'drawing buffer = CSS size x DPR');

      const top = await drawsIn(page, 1000);
      await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight));
      await sleep(600);
      const off = await drawsIn(page, 1000);
      await page.evaluate(() => window.scrollTo(0, 0));
      await sleep(600);
      const back = await drawsIn(page, 1000);
      summary.loop = { top, off, back };
      check('desktop: render loop runs on screen', top.draws > 10, `${top.draws} draw calls, ${top.raf} rAF callbacks in 1 s`);
      check('desktop: render loop fully stopped offscreen', off.draws === 0 && off.raf === 0, `${off.draws} draw calls, ${off.raf} rAF callbacks in 1 s`);
      check('desktop: render loop resumes on return', back.draws > 10, `${back.draws} draw calls in 1 s`);

      await page.mouse.move(1270, 400);
      await sleep(300);
      await page.setViewportSize({ width: 1000, height: 700 });
      await sleep(600);
      const rs = await page.evaluate(() => {
        const c = document.querySelector('.model3d canvas'), box = document.querySelector('.model3d');
        return { cw: c.width, ccss: c.clientWidth, bw: box.clientWidth, dpr: devicePixelRatio, sw: document.documentElement.scrollWidth, iw: innerWidth };
      });
      check('desktop: resize keeps canvas sharp and in its box', rs.cw === Math.round(rs.ccss * rs.dpr) && rs.ccss === rs.bw && rs.sw <= rs.iw,
        `box ${rs.bw}px, canvas css ${rs.ccss}px, buffer ${rs.cw}px, page scrollWidth ${rs.sw} <= ${rs.iw}`);
      await sleep(300);
      check('desktop: no console errors or warnings', msgs.length === 0, msgs.slice(0, 4).join(' | ') || 'clean');
      await ctx.close();
    }

    // ---------- DPR 3 -> 2 ----------
    {
      const { ctx, page, msgs, ready } = await openIndex(browser, { ctxOpts: { deviceScaleFactor: 3 } });
      const r = await page.evaluate(() => { const c = document.querySelector('.model3d canvas'); return c ? { w: c.width, css: c.clientWidth, dpr: devicePixelRatio } : null; });
      check('dpr3: pixel ratio capped at 2', ready && r && r.w === r.css * 2, r ? `devicePixelRatio ${r.dpr}, canvas css ${r.css}px, buffer ${r.w}px (x${(r.w / r.css).toFixed(2)})` : 'no canvas');
      check('dpr3: console clean', msgs.length === 0, msgs.slice(0, 3).join(' | ') || 'clean');
      await ctx.close();
    }

    // ---------- reduced motion -> только постер ----------
    {
      const { ctx, page, msgs, bytes } = await openIndex(browser, { ctxOpts: { reducedMotion: 'reduce' }, waitModel: false });
      await page.waitForLoadState('load');
      await sleep(2000);
      const d = await drawsIn(page, 1500);
      const st = await page.evaluate(() => { const i = document.querySelector('.model3d img'); return { canvas: !!document.querySelector('.model3d canvas'), poster: i.complete && i.naturalWidth > 0 && getComputedStyle(i).opacity === '1' }; });
      const heavy = bytes.urls().filter((u) => /three\.module|\.glb|draco/.test(u));
      check('reduced motion: no continuous rendering, poster only', d.draws === 0 && !st.canvas && st.poster && heavy.length === 0,
        `${d.draws} draw calls in 1.5 s, canvas ${st.canvas}, poster shown ${st.poster}, heavy requests ${heavy.length}; ${fmtBytes(bytes.sum())}`);
      check('reduced motion: console clean', msgs.length === 0, msgs.slice(0, 3).join(' | ') || 'clean');
      await ctx.close();
    }

    // ---------- узкий экран -> постер ----------
    {
      const { ctx, page, msgs, bytes } = await openIndex(browser, { ctxOpts: { viewport: { width: 390, height: 844 }, deviceScaleFactor: 3, isMobile: true, hasTouch: true }, waitModel: false });
      await page.waitForLoadState('load');
      await sleep(1500);
      const st = await page.evaluate(() => { const i = document.querySelector('.model3d img'); return { canvas: !!document.querySelector('.model3d canvas'), poster: i.complete && i.naturalWidth > 0, sw: document.documentElement.scrollWidth, iw: innerWidth }; });
      const heavy = bytes.urls().filter((u) => /three\.module|\.glb|draco/.test(u));
      check('phone 390px: poster instead of 3D, no horizontal scroll', !st.canvas && st.poster && heavy.length === 0 && st.sw <= st.iw,
        `canvas ${st.canvas}, poster ${st.poster}, heavy requests ${heavy.length}, scrollWidth ${st.sw}/${st.iw}; ${fmtBytes(bytes.sum())}`);
      await page.locator('.model3d').screenshot({ path: path.join(SHOTS, 'phone-poster.png') });
      check('phone 390px: console clean', msgs.length === 0, msgs.slice(0, 3).join(' | ') || 'clean');
      await ctx.close();
    }

    // ---------- нет WebGL ----------
    {
      const { ctx, page, msgs } = await openIndex(browser, { init: [noWebGL], waitModel: false });
      await page.waitForLoadState('load');
      await sleep(2500);
      const st = await page.evaluate(() => { const i = document.querySelector('.model3d img'); return { canvas: !!document.querySelector('.model3d canvas'), poster: i.complete && i.naturalWidth > 0 && getComputedStyle(i).opacity === '1' }; });
      check('no WebGL2: poster stays, no errors', !st.canvas && st.poster && msgs.length === 0, `canvas ${st.canvas}, poster ${st.poster}; console: ${msgs.slice(0, 2).join(' | ') || 'clean'}`);
      await ctx.close();
    }

    // ---------- медленная сеть и CPU (как мобильный профиль Lighthouse), ширина ПК ----------
    {
      const ctx = await browser.newContext({ viewport: { width: 1280, height: 800 } });
      const page = await ctx.newPage();
      await page.addInitScript(counters);
      const cdp = await ctx.newCDPSession(page);
      await cdp.send('Network.enable');
      await cdp.send('Emulation.setCPUThrottlingRate', { rate: 4 });
      await cdp.send('Network.emulateNetworkConditions', { offline: false, latency: 150, downloadThroughput: (1.6 * 1048576) / 8, uploadThroughput: (750 * 1024) / 8 });
      await page.goto(BASE + 'index.html');
      const ok = await page.waitForSelector('.model3d.is-3d', { timeout: 90000 }).then(() => true, () => false);
      const t = await page.evaluate(() => ({ ready: window.__ready, poster: (performance.getEntriesByType('resource').find((e) => /poster/.test(e.name)) || {}).responseEnd }));
      summary.throttled = t;
      check('slow 4G + 4x CPU: time to 3D vs poster', ok, `poster loaded at ${(t.poster / 1000).toFixed(1)} s, 3D model at ${(t.ready / 1000).toFixed(1)} s (1.6 Mbit/s, RTT 150 ms, CPU x4, software WebGL)`);
      await ctx.close();
    }

    // ---------- CSP ----------
    {
      const html = fs.readFileSync(path.join(DIR, 'public', 'index.html'), 'utf8');
      const im = html.match(/<script type="importmap">([\s\S]*?)<\/script>/)[1];
      const H = `'sha256-${crypto.createHash('sha256').update(im).digest('base64')}'`;
      const policy = (o) => ["default-src 'self'", `script-src 'self'${o.hash === false ? '' : ' ' + H}${o.wasm === false ? '' : " 'wasm-unsafe-eval'"}`,
        o.worker === false ? null : 'worker-src blob:', o.connect === false ? null : "connect-src 'self' blob:", o.img === false ? null : "img-src 'self' blob:"].filter(Boolean).join('; ');
      const SAFARI16 = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/16.6 Safari/605.1.15';
      const run = async (csp, { model = 'draco-webp.glb', ua, url = 'index.html' } = {}) => {
        const o = await openIndex(browser, { url: url + '?csp=' + encodeURIComponent(csp), model, ctxOpts: ua ? { userAgent: ua } : {}, timeout: 7000 });
        let ms = null;
        if (o.ready) ms = await modelStats(await shotModel(o.page));
        await sleep(300);
        const res = { ready: o.ready, ok: o.ready && ms && textured(ms), ms, errors: o.msgs.slice() };
        await o.ctx.close();
        return res;
      };
      const firstErr = (r) => (r.errors.find((e) => /Content Security|violates|setMeshopt|resolve module|texture/i.test(e)) || r.errors[0] || '').slice(0, 170);
      summary.cspFinal = policy({});

      const strict = await run("default-src 'self'; script-src 'self'");
      check('csp: strict policy blocks inline import map (3D off, poster stays)', !strict.ready && strict.errors.some((e) => /inline script/.test(e)), firstErr(strict));
      const fin = await run(policy({}));
      check('csp: final policy renders textured Draco model with no console errors', fin.ok && fin.errors.length === 0, `${policy({})} -> ${fin.ok ? 'textured render' : 'broken'}; ${fin.errors.slice(0, 2).join(' | ') || 'clean'}`);
      for (const [name, o, model] of [['import map hash', { hash: false }], ["'wasm-unsafe-eval'", { wasm: false }], ['worker-src blob: (Draco)', { worker: false }], ["connect-src 'self' blob: (GLB textures)", { connect: false }]]) {
        const r = await run(policy(o), { model });
        check('csp: needed - ' + name, !r.ok && r.errors.length > 0, `without it: ${r.ready ? 'model untextured' : 'no 3D'}; ${firstErr(r)}`);
      }
      const mo = await run(policy({ worker: false }), { model: 'meshopt-webp.glb' });
      check('csp: Meshopt needs no worker-src', mo.ok && mo.errors.length === 0, `meshopt model, policy without worker-src -> ${mo.ok ? 'textured render, clean console' : mo.errors.slice(0, 2).join(' | ')}`);
      const sNo = await run(policy({ img: false }), { ua: SAFARI16 });
      const sYes = await run(policy({}), { ua: SAFARI16 });
      check("csp: Safari <17 code path (TextureLoader) needs img-src blob:", !sNo.ok && sYes.ok && sYes.errors.length === 0,
        `GLTFLoader with Safari 16 user agent: without img-src blob: -> ${sNo.ready ? 'untextured' : 'no 3D'} (${firstErr(sNo)}); with it -> ${sYes.ok ? 'textured' : 'broken'}`);
      const ktx = async (csp) => {
        const ctx = await browser.newContext({ viewport: { width: 600, height: 600 } });
        const page = await ctx.newPage();
        const msgs = watch(page);
        await page.goto(BASE + 'ktx2.html?csp=' + encodeURIComponent(csp));
        await page.waitForFunction(() => /^(ready|error)/.test(document.title), null, { timeout: 30000, polling: 100 }).catch(() => {});
        await sleep(300);
        const title = await page.title();
        const cov = await coverage(await page.locator('#box').screenshot(), [255, 255, 255]);
        await ctx.close();
        return { ok: title.startsWith('ready') && cov > 0.2 && msgs.length === 0, title, cov, msgs };
      };
      const kNo = await ktx(policy({}));
      const kYes = await ktx(policy({}).replace("'wasm-unsafe-eval'", "'wasm-unsafe-eval' 'unsafe-eval'"));
      check("csp: KTX2 (basis transcoder) additionally needs 'unsafe-eval'", !kNo.ok && kNo.msgs.some((m) => /Evaluating a string as JavaScript/.test(m)) && kYes.ok,
        `final policy -> ${kNo.msgs[0] ? kNo.msgs[0].slice(0, 120) : kNo.title}; with 'unsafe-eval' -> ${kYes.ok ? 'textured render, clean console' : kYes.msgs.slice(0, 2).join(' | ')}`);
      const ext = await (async () => {
        const ctx = await browser.newContext();
        const page = await ctx.newPage();
        const msgs = watch(page);
        await page.goto(BASE + 'x/external-importmap.html');
        await sleep(1200);
        const title = await page.title();
        await ctx.close();
        return { title, msgs };
      })();
      check('csp: external import map (<script type=importmap src>) is ignored by Chromium', !/^three/.test(ext.title) && ext.msgs.some((m) => /resolve module specifier "three"/.test(m)), ext.msgs[0]);
      pass('csp: import map hash for script-src', H + ' (changes with any byte of the inline import map)');
    }

    // ---------- рецепт как написан (asis.html) — воспроизведение поломок ----------
    {
      let o = await openIndex(browser, { url: 'asis.html', timeout: 8000 });
      check('repro: as-written page + default gltf-transform output (meshopt) -> no model', !o.ready && o.msgs.some((m) => /setMeshoptDecoder must be called/.test(m)), o.msgs.find((m) => /Meshopt/.test(m)));
      await o.ctx.close();

      o = await openIndex(browser, { url: 'asis.html?model=models/draco-webp.glb' });
      const dec = o.bytes.urls().filter((u) => /draco_/.test(u));
      check('repro: as-written page + Draco model loads; decoder from default path (unbundled three r187)', o.ready, dec.join(', '));
      const png = await shotModel(o.page);
      fs.writeFileSync(path.join(SHOTS, 'asis-draco.png'), png);
      const ms = await modelStats(png);
      summary.asisClipped = ms.clippedPct;
      check('repro: as-written (no tone mapping) blows out highlights', ms.clippedPct > 5, `${ms.clippedPct}% of model pixels have a channel >= 250 (fixed page: see desktop shot)`);
      await o.page.evaluate(() => window.scrollTo(0, document.body.scrollHeight));
      await sleep(600);
      const off = await drawsIn(o.page, 1000);
      check('repro: as-written pause flag leaves rAF loop running offscreen', off.draws === 0 && off.raf > 20, `${off.draws} draw calls but ${off.raf} rAF callbacks in 1 s offscreen`);
      await o.page.evaluate(() => window.scrollTo(0, 0));
      await o.page.setViewportSize({ width: 820, height: 700 });
      await sleep(600);
      const rs = await o.page.evaluate(() => { const c = document.querySelector('.model3d canvas'), b = document.querySelector('.model3d'); return { c: Math.round(c.getBoundingClientRect().width), b: b.clientWidth }; });
      check('repro: as-written has no resize handling (canvas overflows its box)', rs.c > rs.b, `after resize: box ${rs.b}px, canvas ${rs.c}px`);
      await o.ctx.close();

      o = await openIndex(browser, { url: 'asis.html?model=models/draco-webp.glb', ctxOpts: { reducedMotion: 'reduce' } });
      const rm = await drawsIn(o.page, 1000);
      check('repro: as-written keeps animating with prefers-reduced-motion', rm.draws > 10, `${rm.draws} draw calls in 1 s with reduce`);
      await o.ctx.close();

      o = await openIndex(browser, { url: 'asis.html?model=models/draco-webp.glb', init: [noWebGL], waitModel: false });
      await sleep(2000);
      check('repro: as-written without WebGL -> console error, empty box (no fallback)', o.msgs.some((m) => /WebGL/.test(m)), o.msgs.find((m) => /WebGL/.test(m)));
      await o.ctx.close();

      o = await openIndex(browser, { url: 'asis-bundle.html?model=models/draco-webp.glb', timeout: 6000 });
      const nf = o.bytes.urls().filter((u) => /draco_/.test(u));
      check('repro: bundled DRACOLoader without setDecoderPath -> decoder 404', !o.ready && o.msgs.some((m) => /404/.test(m)), `requested ${nf.join(', ')}; ${o.msgs.find((m) => /404/.test(m) && /draco/.test(m)) || ''}`);
      await o.ctx.close();

      o = await openIndex(browser, { url: 'compare.html?model=models/draco-etc1s.glb', waitModel: false });
      await o.page.waitForFunction(() => /^(ready|error)/.test(document.title), null, { timeout: 30000, polling: 100 });
      const t = await o.page.title();
      check('repro: KTX2 texture with GLTFLoader + DRACOLoader only -> load error', /setKTX2Loader must be called/.test(t), t);
      await o.ctx.close();

      o = await openIndex(browser, { url: 'asis.html?model=models/draco-webp.glb', waitModel: false });
      await o.page.evaluate(() => import('three').then((T) => new T.Clock()));
      await sleep(300);
      check('repro: THREE.Clock is deprecated in r187 (console warning)', o.msgs.some((m) => /Clock: This module has been deprecated/.test(m)), o.msgs.find((m) => /Clock/.test(m)));
      await o.ctx.close();
    }
  } catch (e) {
    fail('test harness', e.stack || e.message);
  } finally {
    fs.writeFileSync(path.join(DIR, 'results', 'test-summary.json'), JSON.stringify(summary, null, 1));
    await browser.close();
    server.close();
  }
  console.log(failed ? `\n${failed} FAIL` : '\nall PASS');
  process.exit(failed ? 1 : 0);
})();
