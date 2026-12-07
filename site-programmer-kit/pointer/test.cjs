'use strict';
// Проверка рецептов «1. Проявление под курсором» и «6. Ховеры и фон» в headless Chromium.
//   node test.cjs            — исправленная версия (index.html); код выхода 0 = все PASS
//   node test.cjs asis       — версия «как написано в рецепте» (asis.html, координаты clientX)
//   node test.cjs asis page  — то же, координаты из pageX
// Сервер статики поднимается здесь же на 127.0.0.1:PORT (по умолчанию 8601) и гасится в конце.
// Нужен Node 22 и playwright (require('playwright')). Строки INFO — справочные замеры, не проверки. ~80 с.
// Страницы: index.html (исправлено), asis.html (как в рецепте), glow.html?mode=bg|transform|blur, trail.html[?naive].
// Сборка только по финальному тексту рецепта и её проверки — в from-recipe/ (node from-recipe/test.cjs).
const http = require('http');
const fs = require('fs');
const path = require('path');
const zlib = require('zlib');
const { chromium } = require('playwright');

const ROOT = __dirname;
const PORT = Number(process.env.PORT) || 8601;
const ASIS = process.argv[2] === 'asis';
const PAGE_FILE = ASIS ? 'asis.html' : 'index.html';
const PAGE = PAGE_FILE + (ASIS && process.argv[3] === 'page' ? '?coords=page' : '');
const BASE = `http://127.0.0.1:${PORT}/`;
const URL_ = BASE + PAGE;
const R = 170; // радиус круга в обеих версиях, px

let failed = 0;
function log(ok, name, details = '') {
  if (!ok) failed++;
  console.log(ok ? `PASS ${name}${details ? ` (${details})` : ''}` : `FAIL ${name}: ${details}`);
}

// ---------- статика ----------
const TYPES = { '.html': 'text/html; charset=utf-8', '.webp': 'image/webp', '.js': 'text/javascript', '.css': 'text/css', '.png': 'image/png' };
function serve() {
  const srv = http.createServer((req, res) => {
    const rel = decodeURIComponent(new URL(req.url, BASE).pathname).replace(/^\/+/, '') || 'index.html';
    const file = path.join(ROOT, rel);
    if (!file.startsWith(ROOT + path.sep)) { res.writeHead(403); return res.end(); }
    fs.readFile(file, (err, buf) => {
      if (err) { res.writeHead(404); return res.end(); }
      res.writeHead(200, { 'content-type': TYPES[path.extname(file)] || 'application/octet-stream' });
      res.end(buf);
    });
  });
  return new Promise((ok, bad) => { srv.once('error', bad); srv.listen(PORT, '127.0.0.1', () => ok(srv)); });
}

// ---------- PNG → пиксели (8 бит, RGB/RGBA, без чересстрочности) ----------
function decodePNG(buf) {
  let pos = 8, w = 0, h = 0, ct = 0; const idat = [];
  while (pos < buf.length) {
    const len = buf.readUInt32BE(pos), type = buf.toString('ascii', pos + 4, pos + 8), data = buf.subarray(pos + 8, pos + 8 + len);
    if (type === 'IHDR') { w = data.readUInt32BE(0); h = data.readUInt32BE(4); ct = data[9]; if (data[8] !== 8 || data[12]) throw new Error('PNG: нужен 8 бит без interlace'); }
    else if (type === 'IDAT') idat.push(data);
    else if (type === 'IEND') break;
    pos += 12 + len;
  }
  const bpp = ct === 6 ? 4 : ct === 2 ? 3 : 0;
  if (!bpp) throw new Error('PNG color type ' + ct);
  const raw = zlib.inflateSync(Buffer.concat(idat)), stride = w * bpp, out = Buffer.alloc(h * stride);
  for (let y = 0; y < h; y++) {
    const f = raw[y * (stride + 1)], line = raw.subarray(y * (stride + 1) + 1, (y + 1) * (stride + 1));
    const cur = out.subarray(y * stride, (y + 1) * stride), prev = y ? out.subarray((y - 1) * stride, y * stride) : null;
    for (let i = 0; i < stride; i++) {
      const a = i >= bpp ? cur[i - bpp] : 0, b = prev ? prev[i] : 0, c = prev && i >= bpp ? prev[i - bpp] : 0;
      let v = line[i];
      if (f === 1) v += a; else if (f === 2) v += b; else if (f === 3) v += (a + b) >> 1;
      else if (f === 4) { const p = a + b - c, pa = Math.abs(p - a), pb = Math.abs(p - b), pc = Math.abs(p - c); v += pa <= pb && pa <= pc ? a : pb <= pc ? b : c; }
      cur[i] = v & 255;
    }
  }
  return { w, h, at(x, y) { const i = (Math.round(y) * w + Math.round(x)) * bpp; return [out[i], out[i + 1], out[i + 2]]; } };
}

// ---------- пиксели: «до» или «после» ----------
const dist = (a, b) => Math.abs(a[0] - b[0]) + Math.abs(a[1] - b[1]) + Math.abs(a[2] - b[2]);
function state(S, ref, x, y) {
  const s = S.at(x, y), b = ref.before.at(x, y), a = ref.after.at(x, y), ba = dist(a, b);
  if (ba < 90) return 'same';
  if (dist(s, a) < ba * 0.25) return 'after';
  if (dist(s, b) < ba * 0.25) return 'before';
  return 'mixed';
}
// точка рядом с (x0, y0), где кадры «до» и «после» сильно различаются (с запасом ±4px)
function pick(ref, x0, y0) {
  for (let rad = 0; rad <= 60; rad += 2) {
    const n = Math.max(1, rad * 3);
    for (let k = 0; k < n; k++) {
      const ang = (k / n) * Math.PI * 2, x = Math.round(x0 + Math.cos(ang) * rad), y = Math.round(y0 + Math.sin(ang) * rad);
      let ok = x > 5 && y > 5 && x < ref.before.w - 5 && y < ref.before.h - 5;
      for (let dy = -4; ok && dy <= 4; dy += 2) for (let dx = -4; ok && dx <= 4; dx += 2) ok = dist(ref.before.at(x + dx, y + dy), ref.after.at(x + dx, y + dy)) >= 150;
      if (ok) return { x, y };
    }
  }
  throw new Error(`нет различающейся точки около ${x0},${y0}`);
}
// сколько точек сетки внутри box показывают «после»
function revealed(S, ref, box, step = 6) {
  let n = 0;
  for (let y = Math.max(2, Math.ceil(box.top)); y < Math.min(S.h - 2, box.bottom); y += step)
    for (let x = Math.max(2, Math.ceil(box.left)); x < Math.min(S.w - 2, box.right); x += step)
      if (state(S, ref, x, y) === 'after') n++;
  return n;
}
const lin = c => { c /= 255; return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4; };
const relLum = ([r, g, b]) => 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b);

// ---------- страница ----------
const RAF_COUNTER = () => {
  const raf = window.requestAnimationFrame.bind(window);
  window.__raf = 0;
  window.requestAnimationFrame = cb => raf(t => { window.__raf++; cb(t); });
};
async function open(ctx, css, url = URL_) {
  const p = await ctx.newPage();
  await p.goto(url);
  if (css) await p.addStyleTag({ content: css });
  await p.waitForFunction(() => [...document.images].every(i => i.complete && i.naturalWidth > 0), null, { polling: 50 });
  await p.waitForTimeout(300);
  return p;
}
const shot = async p => decodePNG(await p.screenshot());
async function refs(p) { // эталоны: только «до» (маска снята) и только «после» (верхний слой скрыт)
  await p.evaluate(() => { const s = document.querySelector('.layer--before').style; s.setProperty('mask-image', 'none', 'important'); s.setProperty('-webkit-mask-image', 'none', 'important'); });
  const before = await shot(p);
  await p.evaluate(() => { const s = document.querySelector('.layer--before').style; s.removeProperty('mask-image'); s.removeProperty('-webkit-mask-image'); s.visibility = 'hidden'; });
  const after = await shot(p);
  await p.evaluate(() => { document.querySelector('.layer--before').style.visibility = ''; });
  return { before, after };
}
const vars = p => p.evaluate(() => {
  const el = document.querySelector('.layer--before'), s = el.style, b = el.getBoundingClientRect();
  return { x: parseFloat(s.getPropertyValue('--x')), y: parseFloat(s.getPropertyValue('--y')), r: parseFloat(s.getPropertyValue('--r')), left: b.left, top: b.top };
});
async function rafDuring(p, ms) { const a = await p.evaluate(() => window.__raf); await p.waitForTimeout(ms); return (await p.evaluate(() => window.__raf)) - a; }
const frames = (p, n) => p.evaluate(n => new Promise(res => { const f = () => (--n ? requestAnimationFrame(f) : res()); requestAnimationFrame(f); }), n);
const labelInfo = p => p.evaluate(() => {
  const roll = document.querySelector('.roll'), s = [...roll.querySelectorAll('span')].find(e => !e.children.length), cs = getComputedStyle(roll);
  const a = roll.getBoundingClientRect(), b = s.getBoundingClientRect();
  return { tr: getComputedStyle(s).transform, hover: roll.matches(':hover'), focused: document.activeElement === roll, fv: roll.matches(':focus-visible'),
           os: cs.outlineStyle, ow: cs.outlineWidth, roll: { l: a.left, r: a.right, t: a.top, b: a.bottom }, label: { l: b.left, r: b.right, b: b.bottom } };
});
const shiftY = tr => { const m = /matrix\(1, 0, 0, 1, 0, (-?[\d.]+)\)/.exec(tr); return m ? parseFloat(m[1]) : 0; };
async function metrics(cdp) { const m = {}; for (const { name, value } of (await cdp.send('Performance.getMetrics')).metrics) m[name] = value; return m; }

// ---------- a, b: координаты, остановка цикла ----------
async function testCoords(desk) {
  const cases = [
    { name: 'слой в (0,0), без скролла', css: '', scroll: 0, p: [900, 260], q: [300, 180] },
    { name: 'страница прокручена на 200px', css: '', scroll: 200, p: [900, 300], q: [300, 120] },
    { name: 'слой смещён на (80, 300)', css: '.hero{margin:300px 80px 0}', scroll: 0, p: [900, 520], q: [320, 380] },
    { name: 'слой смещён и страница прокручена', css: '.hero{margin:300px 80px 0}', scroll: 100, p: [900, 500], q: [320, 300] },
  ];
  for (const [i, c] of cases.entries()) {
    const p = await open(desk, c.css);
    if (c.scroll) { await p.evaluate(y => scrollTo(0, y), c.scroll); await p.waitForTimeout(200); }
    const ref = await refs(p);
    const P = pick(ref, ...c.p), Q = pick(ref, ...c.q);
    await p.mouse.move(P.x, P.y, { steps: 12 });
    await p.waitForTimeout(1500);
    const S = await shot(p);
    const sp = state(S, ref, P.x, P.y), sq = state(S, ref, Q.x, Q.y);
    log(sp === 'after' && sq === 'before', `a${i + 1} ${c.name}: под курсором «после», вдали «до»`, `курсор ${P.x},${P.y} → ${sp}; точка ${Q.x},${Q.y} → ${sq}`);
    if (i === 0) { // b: в покое цикл должен стоять
      const cdp = await p.context().newCDPSession(p); await cdp.send('Performance.enable');
      const browser = p.context().browser();
      await browser.startTracing(p, { categories: ['devtools.timeline', 'disabled-by-default-devtools.timeline'] });
      const m0 = await metrics(cdp); const idle = await rafDuring(p, 2000); const m1 = await metrics(cdp);
      const ev = JSON.parse((await browser.stopTracing()).toString()).traceEvents;
      const repaint = ev.filter(e => e.name === 'PaintImage' && (e.ph === 'X' || e.ph === 'B')).length;
      log(idle <= 2 && repaint === 0, 'b) курсор стоит 2 с: цикл rAF остановлен, перерисовок нет', `${idle} вызовов rAF, пересчётов стиля ${m1.RecalcStyleCount - m0.RecalcStyleCount}, перерисовок картинки ${repaint} (окно 1.5–3.5 с после остановки)`);
    }
    await p.close();
  }
  // колесо при неподвижной мыши
  const p = await open(desk);
  let ref = await refs(p);
  const P = pick(ref, 900, 300);
  await p.mouse.move(P.x, P.y, { steps: 12 });
  await p.waitForTimeout(1200);
  await p.mouse.wheel(0, 150);
  await p.waitForTimeout(1200);
  const sy = await p.evaluate(() => scrollY);
  ref = await refs(p);
  const P2 = pick(ref, P.x, P.y), S = await shot(p), s2 = state(S, ref, P2.x, P2.y);
  log(sy > 0 && s2 === 'after', 'a5 прокрутка колесом без движения мыши: круг остаётся под курсором', `scrollY=${sy}; точка ${P2.x},${P2.y} → ${s2}`);
  await p.close();
}

// ---------- вход и c: уход курсора ----------
async function testEnterLeave(desk) {
  const p = await open(desk, '.hero{height:600px}');   // ниже героя есть куда увести мышь
  const ref = await refs(p);
  await p.mouse.move(1000, 200, { steps: 8 });          // круг открыт справа вверху
  await p.waitForTimeout(1200);
  await p.mouse.move(640, 700);                         // ушли вниз
  await p.waitForTimeout(150);
  const P = pick(ref, 300, 300);
  await p.mouse.move(P.x, P.y);                         // вернулись слева одним шагом
  await frames(p, 3);
  const v = await vars(p), d = Math.hypot(v.left + v.x - P.x, v.top + v.y - P.y);
  log(d < 10, 'вход: круг появляется под курсором, а не летит через сцену', `центр через 3 кадра в ${d.toFixed(0)}px от курсора`);
  await p.waitForTimeout(1200);
  await p.mouse.move(640, 700, { steps: 10 });          // уход вниз
  await p.waitForTimeout(1500);
  const S = await shot(p), v2 = await vars(p), n = revealed(S, ref, { left: 0, top: 0, right: 1280, bottom: 600 });
  log(n === 0 && v2.r < 1, 'c) уход курсора: круг сжимается и исчезает', `открытых точек ${n}, --r=${v2.r.toFixed(1)}px`);
  const idle = await rafDuring(p, 1000);
  log(idle <= 2, 'c) после ухода цикл остановлен', `${idle} вызовов rAF за 1 с`);
  await p.close();
}

// среда: сразу после загрузки Chromium шлёт мышиный pointermove в (0,0), даже в эмуляции телефона
async function infoFakeMove(ctx, label) {
  const p = await ctx.newPage();
  await p.addInitScript(() => { window.__pm = []; addEventListener('pointermove', e => __pm.push(`${e.pointerType}@${e.clientX},${e.clientY}`), true); });
  await p.goto(URL_);
  await p.waitForTimeout(500);
  console.log(`INFO ${label}: pointermove сразу после загрузки без действий: ${JSON.stringify(await p.evaluate(() => window.__pm))}`);
  await p.close();
}

// ---------- d: телефон ----------
async function testPhone(phone) {
  const p = await open(phone);
  await p.waitForTimeout(600);
  const ref = await refs(p);
  const box = { left: 0, top: 0, right: 390, bottom: 844 };
  const v1 = await vars(p), S1 = await shot(p), n1 = revealed(S1, ref, box);
  let centerOk = false, detail = 'круга нет';
  if (v1.r > 20) {
    const C = pick(ref, v1.left + v1.x, v1.top + v1.y), sc = state(S1, ref, C.x, C.y);
    centerOk = sc === 'after'; detail = `у центра ${C.x},${C.y} → ${sc}`;
  }
  await p.waitForTimeout(800);
  const v2 = await vars(p), S2 = await shot(p), n2 = revealed(S2, ref, box);
  const moved = Math.hypot(v2.x - v1.x, v2.y - v1.y) || 0;
  log(centerOk && n1 > 0 && n2 > 0 && moved > 20, 'd) телефон: круг сам ходит по сцене (пиксели)', `${detail}; открыто точек ${n1} и ${n2}; сдвиг за 0.8 с ${moved.toFixed(0)}px`);
  await p.evaluate(() => scrollTo(0, 1800));
  await p.waitForTimeout(400);
  const off = await rafDuring(p, 1000);
  log(off <= 2, 'd) телефон: первый экран вне вида — анимация на паузе', `${off} вызовов rAF за 1 с`);
  await p.evaluate(() => scrollTo(0, 0));
  await p.waitForTimeout(300);
  // на телефоне :hover после тапа остаётся на кнопке; здесь держим его принудительно (как DevTools → :hov)
  const cdp = await p.context().newCDPSession(p);
  await cdp.send('DOM.enable'); await cdp.send('CSS.enable');
  const { root } = await cdp.send('DOM.getDocument');
  const { nodeId } = await cdp.send('DOM.querySelector', { nodeId: root.nodeId, selector: '.roll' });
  await cdp.send('CSS.forcePseudoState', { nodeId, forcedPseudoClasses: ['hover'] });
  await p.waitForTimeout(700);
  const t = await labelInfo(p);
  log(t.hover && Math.abs(shiftY(t.tr)) < 1, 'd) телефон: :hover после тапа не перекатывает кнопку', `:hover=${t.hover}, transform подписи=${t.tr}`);
  await p.close();
}

// среда: в эмуляции касаний после тапа :hover остаётся на элементе (статичная страница)
async function infoStickyHover(phone) {
  const p = await phone.newPage();
  await p.setContent('<a href="#x" style="display:inline-block;margin:80px;padding:20px">Кнопка</a>');
  await p.tap('a');
  await p.waitForTimeout(500);
  console.log(`INFO эмуляция телефона: после тапа по ссылке :hover=${await p.evaluate(() => document.querySelector('a').matches(':hover'))}`);
  await p.close();
}

// ---------- e: prefers-reduced-motion ----------
async function testReduce(deskR, phoneR) {
  let p = await open(deskR, '.hero{height:600px}');
  let ref = await refs(p);
  await p.mouse.move(640, 700);
  await p.waitForTimeout(300);
  const P = pick(ref, 900, 260);
  await p.mouse.move(P.x, P.y);
  await frames(p, 2);
  const v = await vars(p), S = await shot(p), sp = state(S, ref, P.x, P.y), d = Math.hypot(v.left + v.x - P.x, v.top + v.y - P.y);
  log(Math.abs(v.r - R) < 1 && d < 2 && sp === 'after', 'e) reduce, ПК: круг сразу полный и под курсором, без lerp', `через 2 кадра --r=${v.r.toFixed(1)}px из ${R}, центр в ${d.toFixed(0)}px от курсора; точка → ${sp}`);
  const busy = await rafDuring(p, 1000);
  log(busy <= 2, 'e) reduce, ПК: нет анимационного цикла', `${busy} вызовов rAF за 1 с после движения`);
  const anims = await p.evaluate(() => document.getAnimations().length);
  log(anims === 0, 'e) reduce: живой фон стоит', `CSS-анимаций: ${anims}`);
  await p.close();

  p = await open(phoneR);
  await p.waitForTimeout(500);
  const a = await vars(p), quiet = await rafDuring(p, 1000), b = await vars(p);
  const still = (Number.isNaN(a.x) && Number.isNaN(b.x)) || (a.x === b.x && a.y === b.y);
  log(still && quiet <= 2, 'e) reduce, телефон: круг сам не ходит', `rAF за 1 с: ${quiet}; --x ${a.x} → ${b.x}`);
  ref = await refs(p);
  const T = pick(ref, 200, 300);
  await p.touchscreen.tap(T.x, T.y);
  await frames(p, 2);
  const S2 = await shot(p), st = state(S2, ref, T.x, T.y);
  log(st === 'after', 'e) reduce, телефон: тап сразу открывает круг', `точка тапа ${T.x},${T.y} → ${st}`);
  await p.close();
}

// ---------- f: клавиатура, скринридер, копия в покое ----------
async function testKeyboard(desk) {
  let p = await open(desk);
  const rest = await labelInfo(p), S = await shot(p);
  let ink = 0;
  for (let y = Math.ceil(rest.label.b) + 1; y < rest.roll.b - 1; y++)
    for (let x = Math.ceil(rest.label.l); x < rest.label.r; x++) { const c = S.at(x, y); if (c[0] + c[1] + c[2] < 300) ink++; }
  log(ink === 0, 'f) в покое копия подписи не выглядывает из кнопки', `тёмных пикселей между подписью и нижним краем кнопки: ${ink}`);
  await p.keyboard.press('Tab');
  await p.waitForTimeout(600);
  const k = await labelInfo(p);
  log(k.focused && k.fv && shiftY(k.tr) < -5, 'f) Tab: перекат срабатывает на :focus-visible', `focus-visible=${k.fv}, transform подписи=${k.tr}`);
  log(k.os !== 'none' && parseFloat(k.ow) > 0, 'f) видно кольцо фокуса', `outline: ${k.os} ${k.ow}`);
  const snap = await p.locator('.roll').ariaSnapshot();
  const times = (snap.match(/Записаться/g) || []).length;
  log(times === 1, 'f) подпись читается один раз', snap.split('\n')[0]);
  await p.close();
}

// ---------- плашка ----------
async function testGlass(desk) {
  const p = await open(desk);
  await p.evaluate(() => document.querySelector('#live').scrollIntoView());
  await p.waitForTimeout(300);
  const src = fs.readFileSync(path.join(ROOT, PAGE_FILE), 'utf8');
  const bf = await p.evaluate(() => getComputedStyle(document.querySelector('.glass')).backdropFilter);
  const pref = /-webkit-backdrop-filter\s*:/.test(src);
  log(/blur/.test(bf) && pref, 'плашка: backdrop-filter и -webkit-backdrop-filter', `computed=${bf}; префикс в коде: ${pref}`);
  const boxes = await p.evaluate(() => [...document.querySelectorAll('.glass h2, .glass p')].map(e => { const b = e.getBoundingClientRect(); return { l: b.left, t: b.top, r: b.right, b: b.bottom }; }));
  await p.addStyleTag({ content: '.glass h2, .glass p { color: transparent !important }' });
  let worst = Infinity, worstT = 0;
  for (let t = 0; t <= 10500; t += 1500) { // 8 кадров живого фона
    await p.evaluate(t => document.getAnimations().forEach(a => { a.pause(); a.currentTime = t; }), t);
    await p.waitForTimeout(80);
    const S = await shot(p);
    let maxL = 0;
    for (const bx of boxes) for (let y = Math.ceil(bx.t); y < bx.b; y += 2) for (let x = Math.ceil(bx.l); x < bx.r; x += 2) maxL = Math.max(maxL, relLum(S.at(x, y)));
    const cr = 1.05 / (maxL + 0.05);
    if (cr < worst) { worst = cr; worstT = t; }
  }
  log(worst >= 4.5, 'плашка: белый текст ≥ 4.5:1 на любом кадре живого фона', `худший контраст ${worst.toFixed(2)}:1 (кадр t=${worstT / 1000} с)`);
  const gb = await p.evaluate(() => { const b = document.querySelector('.glass').getBoundingClientRect(); return { l: b.left + 24, t: b.top + 24, r: b.right - 24, b: b.bottom - 24 }; });
  const hf = S => { let n = 0, s = 0; for (let y = Math.ceil(gb.t); y < gb.b; y++) for (let x = Math.ceil(gb.l); x < gb.r; x++) { const L = relLum(S.at(x, y)); s += Math.abs(L - relLum(S.at(x + 1, y))) + Math.abs(L - relLum(S.at(x, y + 1))); n++; } return s / n; };
  const withPlate = hf(await shot(p));
  await p.addStyleTag({ content: '.glass { visibility: hidden !important }' });
  const noPlate = hf(await shot(p));
  log(withPlate < noPlate * 0.3, 'плашка размывает мелкую фактуру фона', `перепад яркости соседних пикселей под плашкой ${withPlate.toFixed(4)} против ${noPlate.toFixed(4)} без неё`);
  await p.close();
}

// ---------- вариант со следом (canvas) ----------
async function testTrail(desk) {
  const p = await open(desk, null, BASE + (ASIS ? 'trail.html?naive' : 'trail.html'));
  const before = await shot(p);
  await p.evaluate(() => { document.querySelector('.trail').style.visibility = 'hidden'; });
  const after = await shot(p);
  await p.evaluate(() => { document.querySelector('.trail').style.visibility = ''; });
  const ref = { before, after }, E = pick(ref, 980, 400);
  await p.mouse.move(200, E.y);
  await p.mouse.move(E.x, E.y, { steps: 40 });           // мазок слева направо
  await frames(p, 2);
  const S1 = await shot(p), c = S1.at(E.x, E.y);
  log(dist(c, ref.after.at(E.x, E.y)) < dist(c, ref.before.at(E.x, E.y)), 'след: кисть открывает «после»', `конец мазка ${E.x},${E.y}`);
  await p.waitForTimeout(3000);
  const S2 = await shot(p);
  let ghost = 0;
  for (let x = 220; x <= E.x; x += 4) {
    const ba = dist(ref.before.at(x, E.y), ref.after.at(x, E.y));
    if (ba >= 150) ghost = Math.max(ghost, dist(S2.at(x, E.y), ref.before.at(x, E.y)) / ba);
  }
  const alpha = await p.evaluate(y => { const g = document.querySelector('.trail').getContext('2d'); let m = 255; for (let x = 240; x <= 960; x += 40) m = Math.min(m, g.getImageData(x, y, 1, 1).data[3]); return m; }, E.y);
  log(ghost <= 0.02, 'след: через 3 с исчез полностью', `остаток «после» на пути мазка до ${(ghost * 100).toFixed(1)}%, мин. альфа canvas ${alpha}`);
  const idle = await rafDuring(p, 1000);
  log(idle <= 2, 'след: в покое цикл стоит', `${idle} вызовов rAF за 1 с`);
  await p.close();
}

// ---------- справка (INFO): плотность подложки и цена маски ----------
async function infoMeasures(browser) {
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 800 }, deviceScaleFactor: 1 });
  // белый текст на плашке над самым светлым пятном фона при разной подложке
  const rows = [];
  for (const bg of ['rgba(255,255,255,.12)', 'rgba(10,12,20,.35)', 'rgba(10,12,20,.45)', 'rgba(10,12,20,.55)', 'rgba(10,12,20,.65)']) {
    const p = await ctx.newPage();
    await p.goto(BASE + 'index.html');
    await p.addStyleTag({ content: `.glass{background:${bg} !important} .glass h2,.glass p{color:transparent !important}` });
    await p.evaluate(() => document.querySelector('#live').scrollIntoView());
    await p.waitForTimeout(300);
    const boxes = await p.evaluate(() => [...document.querySelectorAll('.glass h2, .glass p')].map(e => { const b = e.getBoundingClientRect(); return [b.left, b.top, b.right, b.bottom]; }));
    let worst = 99;
    for (let t = 0; t <= 10500; t += 750) {
      await p.evaluate(t => document.getAnimations().forEach(a => { a.pause(); a.currentTime = t; }), t);
      await p.waitForTimeout(50);
      const S = await shot(p); let maxL = 0;
      for (const [l, tp, r, bt] of boxes) for (let y = Math.ceil(tp); y < bt; y += 2) for (let x = Math.ceil(l); x < r; x += 2) maxL = Math.max(maxL, relLum(S.at(x, y)));
      worst = Math.min(worst, 1.05 / (maxL + 0.05));
    }
    rows.push(`${bg} → ${worst.toFixed(2)}:1`);
    await p.close();
  }
  console.log(`INFO плашка, худший контраст белого текста за 15 кадров фона: ${rows.join('; ')}`);
  // маска перерисовывает слой на каждом кадре движения; will-change это не убирает
  for (const [name, css] of [['маска как есть', ''], ['маска + will-change на слоях', '.layer{will-change:transform}']]) {
    const p = await ctx.newPage();
    await p.goto(BASE + 'index.html');
    if (css) await p.addStyleTag({ content: css });
    await p.waitForTimeout(600); await p.mouse.move(640, 400); await p.waitForTimeout(800);
    await browser.startTracing(p, { categories: ['devtools.timeline', 'disabled-by-default-devtools.timeline'] });
    for (let i = 0; i < 120; i++) { const a = i / 20; await p.mouse.move(640 + 420 * Math.cos(a), 400 + 260 * Math.sin(a)); await p.waitForTimeout(16); }
    const ev = JSON.parse((await browser.stopTracing()).toString()).traceEvents;
    const n = nm => ev.filter(e => e.name === nm && (e.ph === 'X' || e.ph === 'B')).length;
    console.log(`INFO ${name}: 120 движений мыши → PaintImage ${n('PaintImage')}, RasterTask ${n('RasterTask')}`);
    await p.close();
  }
  await ctx.close();
}

// ---------- g: цена свечения ----------
async function testGlowCost(browser) {
  const out = {};
  for (const mode of ['bg', 'transform', 'blur']) {
    const ctx = await browser.newContext({ viewport: { width: 1280, height: 800 } });
    const p = await ctx.newPage();
    await p.goto(BASE + 'glow.html?mode=' + mode);
    await p.waitForTimeout(400);
    await p.mouse.move(1060, 400);
    await p.waitForTimeout(300);
    const cdp = await ctx.newCDPSession(p);
    await cdp.send('Performance.enable');
    const m0 = await metrics(cdp);
    await browser.startTracing(p, { categories: ['devtools.timeline', 'disabled-by-default-devtools.timeline'] });
    const t0 = Date.now(); let i = 0;
    for (; i < 120; i++) { const a = i / 20; await p.mouse.move(640 + 420 * Math.cos(a), 400 + 260 * Math.sin(a)); await p.waitForTimeout(16); }
    const trace = JSON.parse((await browser.stopTracing()).toString());
    const m1 = await metrics(cdp);
    const ev = trace.traceEvents || trace;
    const count = name => ev.filter(e => e.name === name && (e.ph === 'X' || e.ph === 'B')).length;
    const ms = name => ev.filter(e => e.name === name && e.ph === 'X').reduce((s, e) => s + (e.dur || 0), 0) / 1000;
    out[mode] = { moves: i, sec: (Date.now() - t0) / 1000, layout: m1.LayoutCount - m0.LayoutCount, style: m1.RecalcStyleCount - m0.RecalcStyleCount,
                  paint: count('Paint'), raster: count('RasterTask'), rasterMs: ms('RasterTask'), taskMs: (m1.TaskDuration - m0.TaskDuration) * 1000 };
    await ctx.close();
  }
  const f = o => `${o.moves} движений за ${o.sec.toFixed(1)} с, Layout ${o.layout}, RecalcStyle ${o.style}, Paint ${o.paint}, RasterTask ${o.raster} (${o.rasterMs.toFixed(0)} мс), TaskDuration ${o.taskMs.toFixed(0)} мс`;
  console.log(`  bg:        ${f(out.bg)}\n  transform: ${f(out.transform)}\n  blur:      ${f(out.blur)}`);
  const cheaper = out.transform.paint <= out.bg.paint / 10 && out.transform.raster <= out.bg.raster / 10 && out.transform.layout === 0;
  log(cheaper, 'g) свечение transform-слоем дешевле перерисовки фона', `Paint ${out.transform.paint} против ${out.bg.paint}, RasterTask ${out.transform.raster} против ${out.bg.raster} за 120 движений`);
  const blurOk = out.blur.paint <= out.bg.paint / 10 && out.blur.raster <= out.bg.raster / 10;
  log(blurOk, 'g) размытый круг на transform тоже без перерисовки', `Paint ${out.blur.paint}, RasterTask ${out.blur.raster}`);
}

// ---------- после проверки: загрузка «до», копирование подписи, свечение у края ----------
async function testExtras(browser) {
  const sat = S => { let k = 0, n = 0; for (let y = 4; y < 760; y += 8) for (let x = 4; x < 1276; x += 8) { const c = S.at(x, y); if (Math.max(...c) - Math.min(...c) > 80) k++; n++; } return 100 * k / n; };
  for (const url of [URL_, BASE + (ASIS ? 'trail.html?naive' : 'trail.html')]) {
    const ctx = await browser.newContext({ viewport: { width: 1280, height: 800 } }); const p = await ctx.newPage();
    await p.route('**/before.webp', async route => { await new Promise(r => setTimeout(r, 1500)); await route.continue(); });
    await p.goto(url, { waitUntil: 'commit' }); await p.waitForTimeout(700);
    const early = sat(decodePNG(await p.screenshot()));
    log(early < 1, `«до» грузится на 1.5 с дольше: «после» не мелькает (${url.replace(BASE, '')})`, `цвета «после» на ${early.toFixed(1)}% первого экрана через 0.7 с`);
    await ctx.close();
  }
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 800 } });
  await ctx.grantPermissions(['clipboard-read', 'clipboard-write'], { origin: BASE.slice(0, -1) });
  const p = await open(ctx, null);
  await p.keyboard.press('Control+A'); await p.keyboard.press('Control+C');
  const n = ((await p.evaluate(() => navigator.clipboard.readText())).match(/Записаться/g) || []).length;
  log(n === 1, 'f) Ctrl+A, Ctrl+C: подпись кнопки копируется один раз', `«Записаться» ×${n}`);
  await p.evaluate(() => { getSelection().removeAllRanges(); document.getElementById('live').scrollIntoView(); });
  await p.mouse.move(1000, 300, { steps: 4 }); await p.mouse.move(1275, 300, { steps: 6 }); await p.waitForTimeout(300);
  const w = await p.evaluate(() => [document.documentElement.scrollWidth, document.documentElement.clientWidth]);
  log(w[0] <= w[1], 'свечение у правого края: нет горизонтальной прокрутки', `scrollWidth ${w[0]} при ширине ${w[1]}`);
  await ctx.close();
}

(async () => {
  const srv = await serve();
  const browser = await chromium.launch();
  const mk = async opts => { const c = await browser.newContext({ deviceScaleFactor: 1, ...opts }); await c.addInitScript(RAF_COUNTER); return c; };
  const desk = await mk({ viewport: { width: 1280, height: 800 } });
  const deskR = await mk({ viewport: { width: 1280, height: 800 }, reducedMotion: 'reduce' });
  const phone = await mk({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
  const phoneR = await mk({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, reducedMotion: 'reduce' });
  console.log(`Страница: ${URL_}`);
  const steps = [() => testCoords(desk), () => testEnterLeave(desk), () => infoFakeMove(phone, 'эмуляция телефона'), () => infoStickyHover(phone), () => testPhone(phone), () => testReduce(deskR, phoneR),
                 () => testKeyboard(desk), () => testGlass(desk), () => testTrail(desk), () => testGlowCost(browser), () => testExtras(browser)];
  if (!ASIS) steps.push(() => infoMeasures(browser));
  for (const s of steps) { try { await s(); } catch (e) { log(false, 'ошибка теста', e.message.split('\n')[0]); } }
  await browser.close();
  srv.close();
  console.log(failed ? `Итог: ${failed} FAIL` : 'Итог: всё PASS');
  process.exit(failed ? 1 : 0);
})();
