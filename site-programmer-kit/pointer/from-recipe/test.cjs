// Проверка страниц, собранных только по тексту рецептов «1. Проявление под курсором» и «6. Ховеры и фон».
// Запуск:  export PATH=/opt/node22/bin:$PATH && node test.cjs           — сборка по финальному тексту (final.html, trail-final.html)
//          node test.cjs builder   — то же на сборке по тексту сборщика (index.html, trail.html); FAIL там ожидаемы
// Текст рецепта: recipe-final.txt (финальный) и recipe-builder.txt (сборщика).
// Сервер поднимается сам на 127.0.0.1:${PORT:-8602} (корень — папка pointer/), в конце закрывается.
// Нужны playwright и sharp (берётся из kit/node_modules). ~80 с. Строки INFO — справка, не проверки.
const { chromium } = require('playwright');
const sharp = require('sharp');
const { start } = require('./serve.cjs');

const PORT = +(process.env.PORT || 8602);
const MODE = process.argv[2] === 'builder' ? 'builder' : 'final';
const BASE = `http://127.0.0.1:${PORT}/from-recipe/`;
const PAGE = BASE + (MODE === 'builder' ? 'index.html' : 'final.html');
const TRAIL = BASE + (MODE === 'builder' ? 'trail.html' : 'trail-final.html');   // наивное растяжение «до» — trail.html?fit=stretch
const R = 170;
let fails = 0, ALT = false;           // ALT: другие прочтения текста — печатаются как INFO и не роняют прогон
const pass = (n, d = '') => console.log(`${ALT ? 'INFO alt PASS' : 'PASS'} ${n}${d ? ': ' + d : ''}`);
const fail = (n, d = '') => { if (ALT) return console.log(`INFO alt FAIL ${n}: ${d}`); fails++; console.log(`FAIL ${n}: ${d}`); };
const info = (n, d) => console.log(`INFO ${n}: ${d}`);
const ok = (cond, n, d) => (cond ? pass(n, d) : fail(n, d));
async function check(name, fn) { try { await fn(); } catch (e) { fail(name, 'exception ' + (e && e.stack || e).toString().split('\n').slice(0, 3).join(' | ')); } }

// ---------- пиксели ----------
async function alphaAt(page, x, y) {     // альфа canvas следа в точке (x,y) окна через 2 кадра: 255 — «до» не тронуто, 0 — стёрто кистью
  return page.evaluate(([x, y]) => new Promise(res => requestAnimationFrame(() => requestAnimationFrame(() => {
    const c = document.querySelector('#trail canvas'), r = c.getBoundingClientRect(), k = c.width / r.width;
    res(c.getContext('2d').getImageData(Math.round((x - r.left) * k), Math.round((y - r.top) * k), 1, 1).data[3]);
  }))), [x, y]);
}
async function grab(page) {               // снимок экрана; при зависании снимка (бывает под нагрузкой) — повтор
  let buf;
  for (let k = 0; ; k++) { try { buf = await page.screenshot({ timeout: 10000 }); break; } catch (e) { if (k >= 2) throw e; await page.waitForTimeout(500); } }
  const { data, info: i } = await sharp(buf).raw().toBuffer({ resolveWithObject: true });
  return { data, w: i.width, h: i.height, ch: i.channels, s: i.width / page.viewportSize().width };
}
function patch(img, x, y, r = 2) {
  const s = img.s, cx = Math.round(x * s), cy = Math.round(y * s), rr = Math.max(1, Math.round(r * s));
  let R0 = 0, G = 0, B = 0, n = 0;
  for (let j = -rr; j <= rr; j++) for (let i = -rr; i <= rr; i++) {
    const X = cx + i, Y = cy + j; if (X < 0 || Y < 0 || X >= img.w || Y >= img.h) continue;
    const o = (Y * img.w + X) * img.ch; R0 += img.data[o]; G += img.data[o + 1]; B += img.data[o + 2]; n++;
  }
  return [R0 / n, G / n, B / n];
}
const dist = (a, b) => Math.abs(a[0] - b[0]) + Math.abs(a[1] - b[1]) + Math.abs(a[2] - b[2]);
function classify(S, A, B, x, y) {
  const s = patch(S, x, y), a = patch(A, x, y), b = patch(B, x, y), ab = dist(a, b);
  if (ab < 60) return 'flat';
  if (dist(s, a) < 0.3 * ab) return 'after';
  if (dist(s, b) < 0.3 * ab) return 'before';
  return 'mixed';
}
function pick(A, B, x, y, rad = 24) {           // точка рядом с (x,y), где «до» и «после» сильно различаются
  let best = [x, y], bv = -1;
  for (let j = -rad; j <= rad; j += 3) for (let i = -rad; i <= rad; i += 3) {
    const v = dist(patch(A, x + i, y + j), patch(B, x + i, y + j)); if (v > bv) { bv = v; best = [x + i, y + j]; }
  }
  return best;
}
async function refs(page, sel) {                // «до» = маска снята, «после» = верхний слой скрыт
  try {
    await page.evaluate(s => document.querySelectorAll(s).forEach(l => { l.style.setProperty('-webkit-mask-image', 'none'); l.style.setProperty('mask-image', 'none'); }), sel);
    const B = await grab(page);
    await page.evaluate(s => document.querySelectorAll(s).forEach(l => { l.style.removeProperty('-webkit-mask-image'); l.style.removeProperty('mask-image'); l.style.visibility = 'hidden'; }), sel);
    const A = await grab(page);
    return { A, B };
  } finally {                                    // вернуть слой как был, даже если снимок упал
    await page.evaluate(s => document.querySelectorAll(s).forEach(l => { l.style.removeProperty('-webkit-mask-image'); l.style.removeProperty('mask-image'); l.style.visibility = ''; }), sel);
  }
}
async function verdictAt(page, sel, x, y) {
  const S = await grab(page); const { A, B } = await refs(page, sel); const [px, py] = pick(A, B, x, y);
  return { cls: classify(S, A, B, px, py), at: [px, py], S, A, B };
}
function blockDiff(X, Y, x0, y0, w, h, bs = 8) {   // сравнение средних по блокам 8x8: сдвиг кадра виден, разница фильтров масштабирования — нет
  let s = 0, n = 0;
  for (let y = y0; y + bs <= y0 + h; y += bs) for (let x = x0; x + bs <= x0 + w; x += bs) {
    const a = patch(X, x + bs / 2, y + bs / 2, bs / 2), b = patch(Y, x + bs / 2, y + bs / 2, bs / 2); s += dist(a, b) / 3; n++;
  }
  return s / n;
}
function sharpness(X, x0, y0, w, h) {               // средний перепад соседних пикселей по горизонтали (в пикселях устройства)
  let s = 0, n = 0;
  for (let y = Math.round(y0 * X.s); y < (y0 + h) * X.s; y += 2) for (let x = Math.round(x0 * X.s) + 1; x < (x0 + w) * X.s; x++) {
    const o = (y * X.w + x) * X.ch; s += Math.abs(X.data[o] - X.data[o - X.ch]); n++;
  }
  return s / n;
}
function structDiff(X, Y, x0, y0, w, h, bs = 4) {  // разница градиентов яркости (блоки 4x4): сдвиг/растяжение кадра видно, мелкий цветовой сдвиг декодера — нет
  const cols = Math.floor(w / bs), rows = Math.floor(h / bs);
  const L = img => { const a = new Float32Array(cols * rows); for (let j = 0; j < rows; j++) for (let i = 0; i < cols; i++) { const c = patch(img, x0 + i * bs + bs / 2, y0 + j * bs + bs / 2, bs / 2); a[j * cols + i] = 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2]; } return a; };
  const a = L(X), b = L(Y); let num = 0, den = 0;
  for (let j = 1; j < rows; j++) for (let i = 1; i < cols; i++) { const k = j * cols + i; num += Math.abs((a[k] - a[k - 1]) - (b[k] - b[k - 1])) + Math.abs((a[k] - a[k - cols]) - (b[k] - b[k - cols])); den += Math.abs(b[k] - b[k - 1]) + Math.abs(b[k] - b[k - cols]); }
  return num / den;
}
const lum = c => { const f = v => { v /= 255; return v <= 0.04045 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4); }; return 0.2126 * f(c[0]) + 0.7152 * f(c[1]) + 0.0722 * f(c[2]); };
const contrastWhite = c => 1.05 / (lum(c) + 0.05);

// ---------- страница ----------
const RAF = () => { const o = window.requestAnimationFrame.bind(window); window.__raf = 0; window.requestAnimationFrame = cb => o(t => { window.__raf++; cb(t); }); };
async function open(browser, url, ctxOpts = {}) {
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 800 }, ...ctxOpts });
  await ctx.addInitScript(RAF);
  const page = await ctx.newPage();
  await page.goto(url);
  await page.evaluate(() => Promise.all([...document.images].map(i => i.decode().catch(() => {}))));
  await page.waitForTimeout(250);
  return { ctx, page };
}
const rafN = page => page.evaluate(() => window.__raf);
async function rafDuring(page, ms) { const a = await rafN(page); await page.waitForTimeout(ms); return (await rafN(page)) - a; }
async function settle(page, max = 4000) {
  let prev = await rafN(page), still = 0; const t0 = Date.now();
  while (Date.now() - t0 < max) { await page.waitForTimeout(150); const n = await rafN(page); if (n === prev) { still += 150; if (still >= 450) return true; } else { still = 0; prev = n; } }
  return false;
}
const frames = (page, n) => page.evaluate(n => new Promise(r => { let k = 0; const f = () => (++k >= n ? r() : requestAnimationFrame(f)); requestAnimationFrame(f); }), n);
const state = (page, sel) => page.evaluate(s => {
  const l = document.querySelector(s), cs = getComputedStyle(l), b = l.getBoundingClientRect();
  const num = v => parseFloat(v);
  return { x: num(cs.getPropertyValue('--x')), y: num(cs.getPropertyValue('--y')), r: num(cs.getPropertyValue('--r')), rx: cs.getPropertyValue('--x').trim(), inline: l.getAttribute('style') || '', left: b.left, top: b.top };
}, sel);
const centreOff = (st, x, y) => Math.hypot(st.left + st.x - x, st.top + st.y - y);

(async () => {
  const srv = await start(PORT);
  const browser = await chromium.launch();
  console.log(`MODE ${MODE}: ${PAGE} , ${TRAIL}`);
  try {
    await check('recipe text: both headings, <= 1850 characters', async () => {
      const t = require('fs').readFileSync(require('path').join(__dirname, MODE === 'builder' ? 'recipe-builder.txt' : 'recipe-final.txt'), 'utf8').replace(/\n+$/, '');
      const n = [...t].length;
      ok(n <= 1850 && t.includes('## 1. Проявление под курсором') && t.includes('## 6. Ховеры и фон'), 'recipe text: both headings, <= 1850 characters', `${n} characters (${Buffer.byteLength(t)} bytes)`);
    });
    for (const [label, url] of [['reveal', PAGE], ['trail', TRAIL]]) await check(`a0 ${label}: «до» loads 1.5 s late — «после» not shown meanwhile`, async () => {
      const ctx = await browser.newContext({ viewport: { width: 1280, height: 800 } }); const page = await ctx.newPage();
      await page.route('**/before.webp', async route => { await new Promise(r => setTimeout(r, 1500)); await route.continue(); });
      await page.goto(url, { waitUntil: 'commit' }); const t0 = Date.now();
      // курсор — вне блока: headless Chromium на старте сам шлёт pointerover/иногда pointermove в (0,0), это угол блока
      await page.waitForLoadState('domcontentloaded'); await page.mouse.move(640, 790);
      await page.waitForTimeout(Math.max(0, 700 - (Date.now() - t0)));
      const loaded = await page.evaluate(() => [...document.images].map(i => i.src.split('/').pop() + (i.complete && i.naturalWidth ? ' loaded' : ' pending')).join(', '));
      const sat = async () => { const S = await grab(page); let k = 0, n = 0; for (let y = 4; y < 560; y += 4) for (let x = 4; x < 1276; x += 4) { const c = patch(S, x, y, 0); if (Math.max(...c) - Math.min(...c) > 80) k++; n++; } return 100 * k / n; };
      const early = await sat(); await page.waitForTimeout(1600); const late = await sat();
      ok(early < 1 && late < 1, `a0 ${label}: «до» loads 1.5 s late — «после» not shown meanwhile`, `at 0.7 s (${loaded}): ${early.toFixed(1)}% of the block shows «после» colours; after load ${late.toFixed(1)}%`);
      await ctx.close();
    });
    // ===== 1. Проявление под курсором, ПК =====
    {
      const { ctx, page } = await open(browser, PAGE);
      const H = '#hero .before';
      await check('a-1 both layers fill the block (cover)', async () => {
        const r = await page.evaluate(() => [...document.querySelectorAll('.reveal')].map(b => { const s = b.getBoundingClientRect(); return [...b.querySelectorAll('img')].map(i => { const q = i.getBoundingClientRect(); return Math.abs(q.width - s.width) + Math.abs(q.height - s.height) + Math.abs(q.left - s.left) + Math.abs(q.top - s.top); }); }).flat());
        ok(r.every(d => d < 1), 'a-1 both layers fill the block (cover)', `box mismatch px: ${r.map(d => d.toFixed(0)).join(', ')}`);
      });
      await check('a1 block at (0,0): cursor point shows «после», far point «до»', async () => {
        await page.mouse.move(900, 260, { steps: 12 }); await settle(page);
        const S = await grab(page); const { A, B } = await refs(page, H);
        const near = classify(S, A, B, ...pick(A, B, 900, 260)), far = classify(S, A, B, ...pick(A, B, 300, 180));
        ok(near === 'after' && far === 'before', 'a1 block at (0,0): cursor point shows «после», far point «до»', `near=${near} far=${far}`);
      });
      await check('a2 idle after convergence: no rAF', async () => {
        await page.waitForTimeout(300); const n = await rafDuring(page, 2000);
        ok(n === 0, 'a2 idle after convergence: no rAF', `${n} rAF in 2 s`);
      });
      await check('a3 wheel scroll 150px with a still mouse', async () => {
        await page.mouse.wheel(0, 150); await page.waitForTimeout(200); await settle(page);
        const v = await verdictAt(page, H, 900, 260);
        ok(v.cls === 'after', 'a3 wheel scroll 150px with a still mouse', `pixel under cursor -> ${v.cls}, scrollY=${await page.evaluate(() => scrollY)}`);
      });
      await check('a4 page scrolled 200px, then move', async () => {
        await page.mouse.move(900, 790, { steps: 4 }); await page.evaluate(() => scrollTo(0, 200)); await settle(page);
        await page.mouse.move(900, 300, { steps: 12 }); await settle(page);
        const v = await verdictAt(page, H, 900, 300);
        ok(v.cls === 'after', 'a4 page scrolled 200px, then move', `pixel under cursor -> ${v.cls}`);
      });
      await check('a5 block partly scrolled out (top 300px hidden)', async () => {
        await page.mouse.move(900, 790, { steps: 4 }); await page.evaluate(() => scrollTo(0, 300)); await settle(page);
        await page.mouse.move(640, 150, { steps: 12 }); await settle(page);
        const S = await grab(page); const { A, B } = await refs(page, H);
        const near = classify(S, A, B, ...pick(A, B, 640, 150)), far = classify(S, A, B, ...pick(A, B, 200, 60, 15));
        ok(near === 'after' && far === 'before', 'a5 block partly scrolled out (top 300px hidden)', `near=${near} far=${far}`);
      });
      await check('a6 mouse leaves: circle shrinks to 0, nothing revealed, loop stops', async () => {
        await page.evaluate(() => scrollTo(0, 0)); await page.mouse.move(900, 300, { steps: 6 }); await settle(page);
        await page.mouse.move(900, 700, { steps: 6 }); await settle(page);
        const st = await state(page, H); const S = await grab(page); const { A, B } = await refs(page, H);
        let after = 0, total = 0; for (let y = 10; y < 590; y += 12) for (let x = 10; x < 1270; x += 12) { const c = classify(S, A, B, x, y); if (c !== 'flat') total++; if (c === 'after') after++; }
        const n = await rafDuring(page, 1000);
        ok(st.r === 0 && after === 0 && n === 0, 'a6 mouse leaves: circle shrinks to 0, nothing revealed, loop stops', `--r=${st.r}px, after-points ${after}/${total}, rAF/s ${n}`);
      });
      await check('a7 re-entry: circle appears under the cursor, does not fly in', async () => {
        await page.mouse.move(1100, 150, { steps: 8 }); await settle(page);
        await page.mouse.move(1100, 700, { steps: 1 }); await page.waitForTimeout(150);
        await page.mouse.move(200, 300, { steps: 1 }); await frames(page, 3);
        const st = await state(page, H); const d = centreOff(st, 200, 300);
        ok(d < 2, 'a7 re-entry: circle appears under the cursor, does not fly in', `centre ${d.toFixed(1)} px from cursor (r=${st.r.toFixed(0)})`);
      });
      await check('a8 cursor over headline/CTA on top keeps the circle open', async () => {
        const b = await page.locator('#hero .roll').boundingBox();
        await page.mouse.move(b.x + b.width / 2, b.y + b.height / 2, { steps: 8 }); await settle(page);
        const st = await state(page, H);
        ok(st.r === R, 'a8 cursor over headline/CTA on top keeps the circle open', `--r=${st.r}px over the button`);
      });
      await check('a9 fast flicks ending outside the window: circle closes, loop stops', async () => {
        await page.mouse.move(600, 300, { steps: 2 });
        let s = 7; const rnd = () => (s = (s * 16807) % 2147483647) / 2147483647;
        for (let i = 0; i < 25; i++) await page.mouse.move(Math.round(rnd() * 1270), Math.round(rnd() * 590), { steps: 1 });
        await page.mouse.move(1300, 300, { steps: 1 }); await settle(page);
        const st = await state(page, H); const n = await rafDuring(page, 1000);
        ok(st.r === 0 && n === 0, 'a9 fast flicks ending outside the window: circle closes, loop stops', `--r=${st.r}px, rAF/s ${n}`);
      });
      await check('a10 fast flicks ending inside: circle settles under the cursor', async () => {
        let s = 11; const rnd = () => (s = (s * 16807) % 2147483647) / 2147483647;
        await page.mouse.move(600, 300, { steps: 2 });
        for (let i = 0; i < 25; i++) await page.mouse.move(Math.round(rnd() * 1270), Math.round(rnd() * 590), { steps: 1 });
        await page.mouse.move(1000, 200, { steps: 1 }); await settle(page);
        const st = await state(page, H);
        ok(centreOff(st, 1000, 200) < 1 && st.r === R, 'a10 fast flicks ending inside: circle settles under the cursor', `centre ${centreOff(st, 1000, 200).toFixed(2)} px, r=${st.r}`);
      });
      await check('a11 second block (centred, offset 320px, scrolled): own circle, first untouched', async () => {
        await page.mouse.move(1300, 300, { steps: 1 }); await settle(page);
        await page.evaluate(() => scrollTo(0, 1600)); await settle(page);
        await page.mouse.move(700, 300, { steps: 12 }); await settle(page);
        const S = await grab(page); const { A, B } = await refs(page, '#hero2 .before');
        const near = classify(S, A, B, ...pick(A, B, 700, 300)), far = classify(S, A, B, ...pick(A, B, 420, 150, 15));
        const st1 = await state(page, H), st2 = await state(page, '#hero2 .before');
        ok(near === 'after' && far === 'before' && st1.r === 0 && centreOff(st2, 700, 300) < 1,
          'a11 second block (centred, offset 320px, scrolled): own circle, first untouched',
          `near=${near} far=${far}, hero2 left=${st2.left}, first block --r=${st1.r}`);
      });
      await check('a12 window resize while hovering (centred block moves)', async () => {
        const before = await state(page, '#hero2 .before');
        await page.setViewportSize({ width: 1000, height: 800 }); await page.waitForTimeout(100); await settle(page);
        const st = await state(page, '#hero2 .before'); const d = centreOff(st, 700, 300);
        ok(d < 2, 'a12 window resize while hovering (centred block moves)', `block left ${before.left} -> ${st.left}, centre ${d.toFixed(1)} px from cursor`);
        await page.setViewportSize({ width: 1280, height: 800 }); await page.mouse.move(1300, 300); await settle(page);
      });
      await check('a13 page idle after all of the above (rAF, style, layout)', async () => {
        await page.evaluate(() => scrollTo(0, 0)); await page.waitForTimeout(300); await settle(page);
        const cdp = await ctx.newCDPSession(page); await cdp.send('Performance.enable');
        const m = async () => Object.fromEntries((await cdp.send('Performance.getMetrics')).metrics.map(x => [x.name, x.value]));
        const a = await m(); const n = await rafDuring(page, 2000); const b = await m();
        const rs = b.RecalcStyleCount - a.RecalcStyleCount, lc = b.LayoutCount - a.LayoutCount;
        ok(n === 0 && lc === 0, 'a13 page idle after all of the above (rAF, style, layout)', `rAF ${n}, RecalcStyle ${rs}, Layout ${lc} in 2 s`);
      });
      await ctx.close();
    }
    // ===== видео снизу =====
    await check('a16 video as the bottom «после» layer is revealed under the cursor', async () => {
      const { ctx, page } = await open(browser, PAGE);
      const st = await page.evaluate(() => new Promise(res => {
        const img = document.querySelector('#hero .after'), v = document.createElement('video');
        v.className = 'after'; v.style.visibility = 'visible'; v.muted = true; v.loop = true; v.playsInline = true; v.autoplay = true; v.src = 'after-video.webm';
        v.style.cssText = 'position:absolute;inset:0;width:100%;height:100%;object-fit:cover;display:block;visibility:visible';
        img.replaceWith(v);
        const go = () => { v.pause(); v.currentTime = 0.8; v.addEventListener('seeked', () => res([v.readyState, v.videoWidth]), { once: true }); };
        v.readyState >= 2 ? go() : v.addEventListener('loadeddata', go, { once: true });
      }));
      await page.mouse.move(900, 260, { steps: 12 }); await settle(page);
      const S = await grab(page); const { A, B } = await refs(page, '#hero .before');
      const near = classify(S, A, B, ...pick(A, B, 900, 260)), far = classify(S, A, B, ...pick(A, B, 300, 180));
      ok(near === 'after' && far === 'before', 'a16 video as the bottom «после» layer is revealed under the cursor', `video readyState ${st[0]}, ${st[1]}px wide; near=${near} far=${far}`);
      await ctx.close();
    });
    // ===== DPR 2 =====
    await check('a14 device pixel ratio 2', async () => {
      const { ctx, page } = await open(browser, PAGE, { deviceScaleFactor: 2 });
      await page.mouse.move(900, 260, { steps: 12 }); await settle(page);
      const S = await grab(page); const { A, B } = await refs(page, '#hero .before');
      const near = classify(S, A, B, ...pick(A, B, 900, 260)), far = classify(S, A, B, ...pick(A, B, 300, 180));
      ok(near === 'after' && far === 'before' && S.s === 2, 'a14 device pixel ratio 2', `near=${near} far=${far}, shot scale ${S.s}`);
      await ctx.close();
    });
    // ===== гибрид: тач + мышь (hover:hover). Playwright hasTouch включает (hover:none), поэтому тач — через CDP в обычном контексте =====
    await check('a15 hybrid laptop (hover:hover): touch tap, then the mouse still works, loop stops', async () => {
      const { ctx, page } = await open(browser, PAGE);
      const hoverNone = await page.evaluate(() => matchMedia('(hover: none)').matches);
      const cdp = await ctx.newCDPSession(page);
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: 900, y: 300 }] });
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
      await page.waitForTimeout(200); await settle(page);
      const afterTap = await state(page, '#hero .before');
      await page.mouse.move(400, 200, { steps: 10 }); await settle(page);
      const v = await verdictAt(page, '#hero .before', 400, 200); const st = await state(page, '#hero .before');
      const n = await rafDuring(page, 1000);
      ok(!hoverNone && v.cls === 'after' && centreOff(st, 400, 200) < 1 && n === 0, 'a15 hybrid laptop (hover:hover): touch tap, then the mouse still works, loop stops',
        `(hover:none)=${hoverNone}; after tap r=${afterTap.r}; mouse: pixel ${v.cls}, rAF/s ${n}`);
      await ctx.close();
    });
    // ===== телефон =====
    {
      const { ctx, page } = await open(browser, PAGE, { viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
      await check('p1 phone: (hover: none) matches, circle walks by itself (pixels)', async () => {
        const hn = await page.evaluate(() => matchMedia('(hover: none)').matches);
        await page.waitForTimeout(400);
        const s1 = await state(page, '#hero .before'); await page.waitForTimeout(800); const s2 = await state(page, '#hero .before');
        const moved = Math.hypot(s2.x - s1.x, s2.y - s1.y);
        const S = await grab(page); const s3 = await state(page, '#hero .before'); const { A, B } = await refs(page, '#hero .before');
        const c = classify(S, A, B, ...pick(A, B, s3.left + s3.x, s3.top + s3.y, 12));
        ok(hn && moved > 20 && c === 'after', 'p1 phone: (hover: none) matches, circle walks by itself (pixels)', `hover:none=${hn}, moved ${moved.toFixed(0)} px in 0.8 s, pixel at centre ${c}`);
      });
      await check('p2 phone: walk paused while blocks are off-screen', async () => {
        await page.evaluate(() => scrollTo(0, 700)); await page.waitForTimeout(500);
        const n = await rafDuring(page, 1000);
        ok(n === 0, 'p2 phone: walk paused while blocks are off-screen', `${n} rAF/s`);
        await page.evaluate(() => scrollTo(0, 0)); await page.waitForTimeout(300);
      });
      await check('p3 phone: :hover on the roll button does not roll it', async () => {
        const cdp = await ctx.newCDPSession(page);
        await cdp.send('DOM.enable'); await cdp.send('CSS.enable');
        const { root } = await cdp.send('DOM.getDocument'); const { nodeId } = await cdp.send('DOM.querySelector', { nodeId: root.nodeId, selector: '#hero .roll' });
        await cdp.send('CSS.forcePseudoState', { nodeId, forcedPseudoClasses: ['hover'] }); await page.waitForTimeout(600);
        const r = await page.evaluate(() => [document.querySelector('#hero .roll').matches(':hover'), getComputedStyle(document.querySelector('#hero .roll .in span')).transform]);
        ok(r[0] && r[1] === 'none', 'p3 phone: :hover on the roll button does not roll it', `:hover=${r[0]}, transform ${r[1]}`);
        await cdp.send('CSS.forcePseudoState', { nodeId, forcedPseudoClasses: [] });
      });
      await check('p4 phone: cursor glow not shown', async () => {
        await page.evaluate(() => document.getElementById('glowsec').scrollIntoView()); await page.waitForTimeout(300);
        const g = await page.evaluate(() => { const g = document.querySelector('.glow'); const cs = getComputedStyle(g); return { op: +cs.opacity, disp: cs.display, vis: cs.visibility }; });
        ok(g.op === 0 || g.disp === 'none' || g.vis === 'hidden', 'p4 phone: cursor glow not shown', `opacity ${g.op}, display ${g.disp}`);
      });
      await ctx.close();
    }
    // ===== reduced motion =====
    {
      const { ctx, page } = await open(browser, PAGE, { reducedMotion: 'reduce' });
      await check('r1 reduce, desktop: circle instantly full under the cursor', async () => {
        await page.mouse.move(900, 300, { steps: 1 }); await frames(page, 2);
        const st = await state(page, '#hero .before'); const v = await verdictAt(page, '#hero .before', 900, 300);
        ok(st.r === R && centreOff(st, 900, 300) < 1 && v.cls === 'after', 'r1 reduce, desktop: circle instantly full under the cursor', `r=${st.r}, centre ${centreOff(st, 900, 300).toFixed(1)} px, pixel ${v.cls}`);
      });
      await check('r2 reduce, desktop: no animation loop', async () => {
        await page.mouse.move(700, 200, { steps: 5 }); const n = await rafDuring(page, 1000);
        ok(n === 0, 'r2 reduce, desktop: no animation loop', `${n} rAF/s`);
      });
      await check('r3 reduce: live background stopped', async () => {
        const n = await page.evaluate(() => document.getAnimations().filter(a => a.playState === 'running').length);
        ok(n === 0, 'r3 reduce: live background stopped', `${n} running animations`);
      });
      await ctx.close();
      const ph = await open(browser, PAGE, { viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true, reducedMotion: 'reduce' });
      await check('r4 reduce, phone: no auto-walk', async () => {
        const n = await rafDuring(ph.page, 1000); const st = await state(ph.page, '#hero .before');
        ok(n === 0 && st.r === 0, 'r4 reduce, phone: no auto-walk', `${n} rAF/s, --r ${st.r}`);
      });
      await check('r5 reduce, phone: tap reveals at once', async () => {
        await ph.page.touchscreen.tap(200, 300); await frames(ph.page, 2);
        const st = await state(ph.page, '#hero .before'); const v = await verdictAt(ph.page, '#hero .before', 200, 300);
        ok(st.r === R && v.cls === 'after', 'r5 reduce, phone: tap reveals at once', `r=${st.r}, pixel ${v.cls}`);
      });
      await ph.ctx.close();
    }
    // ===== 6. Перекат =====
    {
      const { ctx, page } = await open(browser, PAGE);
      await ctx.grantPermissions(['clipboard-read', 'clipboard-write'], { origin: `http://127.0.0.1:${PORT}` });
      const roll = page.locator('#hero .roll');
      await check('b1 roll: copy hidden at rest (no text in the bottom padding)', async () => {
        await page.mouse.move(5, 790); await page.waitForTimeout(500);
        const bb = await roll.boundingBox(); const ib = await page.locator('#hero .roll .in').boundingBox();
        await page.evaluate(() => { const l = document.querySelector('#hero .before'); l.style.visibility = 'hidden'; });
        const S = await grab(page); let dark = 0;
        for (let y = Math.ceil(ib.y + ib.height + 1); y < bb.y + bb.height - 2; y++) for (let x = Math.ceil(ib.x); x < ib.x + ib.width; x++) { const c = patch(S, x, y, 0); if (c[0] + c[1] + c[2] < 300) dark++; }
        await page.evaluate(() => { document.querySelector('#hero .before').style.visibility = ''; });
        ok(dark === 0, 'b1 roll: copy hidden at rest (no text in the bottom padding)', `${dark} dark pixels`);
      });
      await check('b2 roll: hover rolls both lines by 100%', async () => {
        await roll.hover(); await page.waitForTimeout(600);
        const t = await page.evaluate(() => [...document.querySelectorAll('#hero .roll .in span')].map(s => getComputedStyle(s).transform));
        const h = await page.evaluate(() => document.querySelector('#hero .roll .in span').getBoundingClientRect().height);
        ok(t.every(x => x !== 'none' && Math.abs(parseFloat(x.split(',')[5]) + h) < 0.6), 'b2 roll: hover rolls both lines by 100%', `${t.join(' | ')} (line ${h.toFixed(1)} px)`);
        await page.mouse.move(5, 790); await page.waitForTimeout(500);
      });
      await check('b3 keyboard: roll on :focus-visible with a visible ring', async () => {
        await page.evaluate(() => document.activeElement && document.activeElement.blur());
        for (let i = 0; i < 3; i++) { await page.keyboard.press('Tab'); if (await page.evaluate(() => document.activeElement && document.activeElement.matches('#hero .roll'))) break; }
        await page.waitForTimeout(600);
        const r = await page.evaluate(() => { const a = document.activeElement, cs = getComputedStyle(a); return { fv: a.matches(':focus-visible'), t: getComputedStyle(a.querySelector('.in span')).transform, os: cs.outlineStyle, ow: cs.outlineWidth }; });
        ok(r.fv && r.t !== 'none' && r.os !== 'none' && parseFloat(r.ow) >= 2, 'b3 keyboard: roll on :focus-visible with a visible ring', JSON.stringify(r));
      });
      await check('b4 screen reader: label read once', async () => {
        const snap = await roll.ariaSnapshot();
        ok(/link "Записаться"/.test(snap) && !/Записаться Записаться/.test(snap), 'b4 screen reader: label read once', JSON.stringify(snap.split('\n')[0]));
      });
      await check('b5 copy-paste: label copied once (Ctrl+A, Ctrl+C)', async () => {
        await page.evaluate(() => document.activeElement && document.activeElement.blur());
        await page.keyboard.press('Control+A'); await page.keyboard.press('Control+C');
        const txt = await page.evaluate(() => navigator.clipboard.readText()); await page.evaluate(() => getSelection().removeAllRanges());
        const n = (txt.match(/Записаться/g) || []).length;
        ok(n === 1, 'b5 copy-paste: label copied once (Ctrl+A, Ctrl+C)', `"Записаться" x${n}`);
      });
      // ===== свечение =====
      await check('g1 glow at the right edge: no horizontal page scroll', async () => {
        await page.evaluate(() => document.getElementById('glowsec').scrollIntoView()); await page.waitForTimeout(200);
        await page.mouse.move(1000, 300, { steps: 4 }); await page.mouse.move(1275, 300, { steps: 6 }); await page.waitForTimeout(300);
        const w = await page.evaluate(() => [document.documentElement.scrollWidth, document.documentElement.clientWidth]);
        ok(w[0] <= w[1], 'g1 glow at the right edge: no horizontal page scroll', `scrollWidth ${w[0]} vs ${w[1]}`);
      });
      await check('g2 glow follows the cursor (transform), idle after', async () => {
        await page.mouse.move(640, 250, { steps: 6 }); await page.waitForTimeout(200);
        const r = await page.evaluate(() => { const g = document.querySelector('.glow').getBoundingClientRect(); return [g.left + g.width / 2, g.top + g.height / 2, getComputedStyle(document.querySelector('.glow')).opacity]; });
        const n = await rafDuring(page, 1000);
        ok(Math.hypot(r[0] - 640, r[1] - 250) < 2 && +r[2] > 0 && n === 0, 'g2 glow follows the cursor (transform), idle after', `centre ${r[0].toFixed(0)},${r[1].toFixed(0)}, opacity ${r[2]}, rAF/s ${n}`);
      });
      // ===== плашка =====
      await check('l1 glass plate: backdrop-filter + -webkit- prefix', async () => {
        const r = await page.evaluate(() => [getComputedStyle(document.querySelector('.plate')).backdropFilter, [...document.styleSheets].map(s => [...s.cssRules].map(x => x.cssText).join('\n')).join('\n'), document.documentElement.outerHTML.includes('-webkit-backdrop-filter')]);
        ok(/blur\(16px\)/.test(r[0]) && r[2], 'l1 glass plate: backdrop-filter + -webkit- prefix', `computed ${r[0]}, prefix in source ${r[2]}`);
      });
      await check('l2 glass plate: white text >= 4.5:1 on every frame of the live background', async () => {
        await page.evaluate(() => document.getElementById('live').scrollIntoView()); await page.mouse.move(5, 5);
        await page.addStyleTag({ content: '.plate, .plate * { color: transparent !important; text-shadow: none !important; }' });
        const boxes = await page.evaluate(() => [...document.querySelectorAll('.plate h2, .plate p')].map(e => { const b = e.getBoundingClientRect(); return [b.left, b.top, b.width, b.height]; }));
        let worst = 99, worstT = 0;
        for (let k = 0; k <= 12; k++) {
          await page.evaluate(k => document.getAnimations().forEach(a => { a.pause(); const d = a.effect.getComputedTiming().duration; a.currentTime = d * k / 12; }), k);
          await page.waitForTimeout(80); const S = await grab(page);
          for (const [bx, by, bw, bh] of boxes) for (let y = by; y < by + bh; y += 3) for (let x = bx; x < bx + bw; x += 3) { const c = contrastWhite(patch(S, x, y, 1)); if (c < worst) { worst = c; worstT = k; } }
        }
        ok(worst >= 4.5, 'l2 glass plate: white text >= 4.5:1 on every frame of the live background', `worst ${worst.toFixed(2)}:1 (frame ${worstT}/12)`);
      });
      await check('l3 glass plate on pure white: white text >= 4.5:1', async () => {
        await page.addStyleTag({ content: '#live { background: #fff !important; } #live .blob { display: none !important; }' }); await page.waitForTimeout(100);
        const boxes = await page.evaluate(() => [...document.querySelectorAll('.plate h2, .plate p')].map(e => { const b = e.getBoundingClientRect(); return [b.left, b.top, b.width, b.height]; }));
        const S = await grab(page); let worst = 99;
        for (const [bx, by, bw, bh] of boxes) for (let y = by; y < by + bh; y += 3) for (let x = bx; x < bx + bw; x += 3) worst = Math.min(worst, contrastWhite(patch(S, x, y, 1)));
        ok(worst >= 4.5, 'l3 glass plate on pure white: white text >= 4.5:1', `${worst.toFixed(2)}:1, plate background ${await page.evaluate(() => getComputedStyle(document.querySelector('.plate')).backgroundColor)}`);
      });
      await ctx.close();
    }
    // ===== свечение: цена (стенд) =====
    await check('g3 glow cost: transform layer vs background gradient', async () => {
      const res = {};
      for (const mode of ['bg', 'transform', 'nowc']) {
        const { ctx, page } = await open(browser, BASE + 'glow-bench.html?mode=' + mode);
        await page.mouse.move(100, 100); await page.waitForTimeout(300);
        const cdp = await ctx.newCDPSession(page); await cdp.send('Performance.enable');
        const m = async () => Object.fromEntries((await cdp.send('Performance.getMetrics')).metrics.map(x => [x.name, x.value]));
        await browser.startTracing(page, { categories: ['devtools.timeline', 'disabled-by-default-devtools.timeline'] });
        const a = await m();
        for (let i = 0; i < 120; i++) { await page.mouse.move(100 + (i * 9) % 1080, 100 + Math.round(300 + 250 * Math.sin(i / 8)), { steps: 1 }); await page.waitForTimeout(16); }
        await page.waitForTimeout(200); const b = await m();
        const tr = JSON.parse((await browser.stopTracing()).toString()); const ev = tr.traceEvents || tr;
        const cnt = n => ev.filter(e => e.name === n && e.ph !== 'E').length;
        const dur = n => ev.filter(e => e.name === n && e.dur).reduce((s, e) => s + e.dur, 0) / 1000;
        res[mode] = { Paint: cnt('Paint'), RasterTask: cnt('RasterTask'), rasterMs: Math.round(dur('RasterTask')), Layout: b.LayoutCount - a.LayoutCount, RecalcStyle: b.RecalcStyleCount - a.RecalcStyleCount };
        await ctx.close();
      }
      info('g3 numbers', JSON.stringify(res));
      ok(res.transform.Paint * 10 < res.bg.Paint && res.transform.RasterTask * 10 < res.bg.RasterTask, 'g3 glow cost: transform layer vs background gradient',
        `bg Paint ${res.bg.Paint}/Raster ${res.bg.RasterTask}; transform Paint ${res.transform.Paint}/Raster ${res.transform.RasterTask}`);
      ok(res.nowc.RasterTask > 10 * Math.max(1, res.transform.RasterTask), 'g4 will-change:transform matters for the moved glow',
        `same div without will-change: RasterTask ${res.nowc.RasterTask} vs ${res.transform.RasterTask} with it`);
    });

    // ===== След на canvas =====
    {
      const { ctx, page } = await open(browser, TRAIL);
      await page.waitForTimeout(300);
      const restB = await grab(page);
      await page.evaluate(() => { document.querySelector('#trail canvas').style.visibility = 'hidden'; });
      const A = await grab(page);
      await page.evaluate(() => { document.querySelector('#trail canvas').style.visibility = ''; });
      // эталон «до» той же кадровкой, что object-fit: cover
      await page.evaluate(() => { const i = document.createElement('img'); i.id = 'refB'; i.src = '../img/before.webp'; i.style.cssText = 'position:absolute;inset:0;width:100%;height:100%;object-fit:cover;z-index:5;visibility:visible'; document.getElementById('trail').append(i); return i.decode(); }); await frames(page, 3);
      const B = await grab(page);
      await page.evaluate(() => document.getElementById('refB').remove());
      await check('t1 canvas «до» lines up with «после» (same cover crop)', async () => {
        const d = structDiff(restB, B, 0, 0, 1280, 600), shown = blockDiff(B, A, 0, 0, 1280, 600);   // shown: эталон действительно на экране
        ok(d < 0.6 && shown > 20, 't1 canvas «до» lines up with «после» (same cover crop)', `structure diff canvas vs CSS cover ${d.toFixed(3)} (stretched draw gives ~1.4); reference vs «после» ${shown.toFixed(1)}`);
      });
      await check('t2 brush reveals «после» under the stroke', async () => {
        await page.mouse.move(300, 300); for (let i = 0; i <= 40; i++) await page.mouse.move(300 + i * 15, 300 + Math.round(60 * Math.sin(i / 6)), { steps: 1 });
        const al = await alphaAt(page, 900, 300 + Math.round(60 * Math.sin(40 / 6)));
        const S = await grab(page); const c = classify(S, A, B, ...pick(A, B, 900, 300 + Math.round(60 * Math.sin(40 / 6)), 15));
        // снимок экрана под нагрузкой бывает позже затухания следа, поэтому главное — альфа canvas сразу после движения
        ok(al < 128 || c === 'after', 't2 brush reveals «после» under the stroke', `canvas alpha at the stroke end ${al} (255 = «до» untouched), screenshot -> ${c}`);
      });
      await check('t3 trail fully gone 3 s after the stroke, loop stopped', async () => {
        await page.waitForTimeout(3000);
        const S = await grab(page); let worst = 0;
        for (let i = 0; i <= 40; i += 2) { const x = 300 + i * 15, y = 300 + Math.round(60 * Math.sin(i / 6)); const ab = dist(patch(A, x, y), patch(B, x, y)); if (ab > 60) worst = Math.max(worst, dist(patch(S, x, y), patch(restB, x, y)) / ab); }
        const alpha = await page.evaluate(() => { const c = document.querySelector('#trail canvas'); const d = c.getContext('2d').getImageData(0, 0, c.width, c.height).data; let m = 255; for (let i = 3; i < d.length; i += 4) if (d[i] < m) m = d[i]; return m; });
        const n = await rafDuring(page, 1000);
        // canvas с alpha 255 везде показывает только «до» (в canvas попадает лишь «до»), значит призрака нет; пиксельный остаток — справочно
        ok(alpha === 255 && n === 0, 't3 trail fully gone 3 s after the stroke, loop stopped', `canvas min alpha ${alpha} (whole canvas), rAF/s ${n}; pixel residual ${(worst * 100).toFixed(1)}%, band structure diff ${structDiff(S, restB, 260, 180, 700, 260).toFixed(3)}`);
      });
      await ctx.close();
    }
    await check('t4 trail at DPR 2: canvas ×DPR, as sharp as the image, brush under the cursor', async () => {
      const { ctx, page } = await open(browser, TRAIL, { deviceScaleFactor: 2 });
      await page.waitForTimeout(300); const C = await grab(page);
      await page.evaluate(() => { document.querySelector('#trail canvas').style.visibility = 'hidden'; });
      const A = await grab(page);
      await page.evaluate(() => { document.querySelector('#trail canvas').style.visibility = ''; });
      await page.evaluate(() => { const i = document.createElement('img'); i.id = 'refB'; i.src = '../img/before.webp'; i.style.cssText = 'position:absolute;inset:0;width:100%;height:100%;object-fit:cover;z-index:5;visibility:visible'; document.getElementById('trail').append(i); return i.decode(); }); await frames(page, 3);
      const B = await grab(page);
      await page.evaluate(() => document.getElementById('refB').remove()); await frames(page, 2);
      const cw = await page.evaluate(() => document.querySelector('#trail canvas').width);
      const ratio = sharpness(C, 0, 0, 1280, 600) / sharpness(B, 0, 0, 1280, 600);
      await page.mouse.move(300, 300); for (let i = 0; i <= 40; i++) await page.mouse.move(300 + i * 15, 300 + Math.round(60 * Math.sin(i / 6)), { steps: 1 });
      const al = await alphaAt(page, 900, 300 + Math.round(60 * Math.sin(40 / 6)));
      const S = await grab(page); const c = classify(S, A, B, ...pick(A, B, 900, 300 + Math.round(60 * Math.sin(40 / 6)), 15));
      ok(cw === 2560 && ratio > 0.9 && (al < 128 || c === 'after'), 't4 trail at DPR 2: canvas ×DPR, as sharp as the image, brush under the cursor',
        `canvas.width ${cw} for 1280 CSS px, sharpness canvas/img ${ratio.toFixed(2)} (canvas without ×DPR: ~0.80, see alt ?dpr=0), canvas alpha at the stroke end ${al}, screenshot -> ${c}`);
      await ctx.close();
    });
    // ===== другие прочтения текста сборщика (только в режиме builder, строки INFO) =====
    if (MODE === 'builder') {
      ALT = true;
      await check('alt literal CSS from the text: absolute; inset:0; object-fit:cover (no width/height)', async () => {
        const { ctx, page } = await open(browser, BASE + 'index.html');
        await page.addStyleTag({ content: '.reveal > img { width: auto !important; height: auto !important; }' });
        const r = await page.evaluate(() => { const s = document.getElementById('hero').getBoundingClientRect(), i = document.querySelector('#hero .after').getBoundingClientRect(); return [s.width, s.height, i.width, i.height]; });
        ok(r[0] === r[2] && r[1] === r[3], 'alt literal CSS from the text: absolute; inset:0; object-fit:cover (no width/height)', `section ${r[0]}x${r[1]}, image ${r[2]}x${r[3]} (natural size, not fitted)`);
        await ctx.close();
      });
      await check('alt listen=layer: cursor over headline/CTA keeps the circle open', async () => {
        const { ctx, page } = await open(browser, BASE + 'index.html?listen=layer');
        await page.mouse.move(600, 200, { steps: 8 }); await settle(page);
        const b = await page.locator('#hero .roll').boundingBox();
        await page.mouse.move(b.x + b.width / 2, b.y + b.height / 2, { steps: 8 }); await settle(page);
        const st = await state(page, '#hero .before');
        ok(st.r === R, 'alt listen=layer: cursor over headline/CTA keeps the circle open', `--r=${st.r}px over the button (events on the masked layer)`);
        await ctx.close();
      });
      for (const q of ['?fit=stretch', '?dpr=0']) await check('alt trail' + q, async () => {
        const { ctx, page } = await open(browser, BASE + 'trail.html' + q, { deviceScaleFactor: q === '?dpr=0' ? 2 : 1 });
        await page.waitForTimeout(300); const C = await grab(page);
        await page.evaluate(() => { const i = document.createElement('img'); i.id = 'refB'; i.src = '../img/before.webp'; i.style.cssText = 'position:absolute;inset:0;width:100%;height:100%;object-fit:cover;z-index:5;visibility:visible'; document.getElementById('trail').append(i); return i.decode(); }); await frames(page, 3);
        const B = await grab(page);
        const d = structDiff(C, B, 0, 0, 1280, 600), ratio = sharpness(C, 0, 0, 1280, 600) / sharpness(B, 0, 0, 1280, 600);
        ok(d < 0.6 && ratio > 0.9, 'alt trail' + q + ': canvas «до» matches CSS cover image', `structure diff ${d.toFixed(3)}, sharpness canvas/img ${ratio.toFixed(2)}`);
        await ctx.close();
      });
      ALT = false;
    }
  } finally {
    await browser.close(); srv.close();
  }
  console.log(fails ? `${fails} FAIL` : 'all checks passed');
  process.exit(fails ? 1 : 0);
})();
