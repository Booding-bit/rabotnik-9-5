// Эксперимент: когда стартовать import() three, чтобы запрос шёл после первой отрисовки (FCP).
// node exp-paint.cjs [runs]
const { chromium } = require('playwright');
const { start } = require('./server.cjs');

const PORT = +process.env.PORT || 8631;
const BASE = `http://127.0.0.1:${PORT}/`;
const head = `const box = document.querySelector('.model3d');
const posterOnly = matchMedia('(prefers-reduced-motion: reduce), (max-width: 767px)').matches;
const start = () => import('./model3d.js').then((m) => m.mountModel(box)).catch((e) => console.warn(e));
`;
const variants = {
  onload: head + `if (!posterOnly) { if (document.readyState === 'complete') start(); else addEventListener('load', start, { once: true }); }`,
  rafTimeout: head + `const go = () => requestAnimationFrame(() => setTimeout(start));
if (!posterOnly) { if (document.readyState === 'complete') go(); else addEventListener('load', go, { once: true }); }`,
  doubleRaf: head + `const go = () => requestAnimationFrame(() => requestAnimationFrame(() => setTimeout(start)));
if (!posterOnly) { if (document.readyState === 'complete') go(); else addEventListener('load', go, { once: true }); }`,
  fcpObserver: head + `function afterPaint(fn) {
  if (!PerformanceObserver.supportedEntryTypes?.includes('paint')) return requestAnimationFrame(() => setTimeout(fn));
  new PerformanceObserver((l, o) => { if (l.getEntriesByName('first-contentful-paint').length) { o.disconnect(); fn(); } }).observe({ type: 'paint', buffered: true });
}
const go = () => afterPaint(start);
if (!posterOnly) { if (document.readyState === 'complete') go(); else addEventListener('load', go, { once: true }); }`,
};

(async () => {
  const runs = +process.argv[2] || 10;
  const server = await start(PORT);
  const browser = await chromium.launch();
  try {
    for (const [name, code] of Object.entries(variants)) {
      const rows = [];
      for (let i = 0; i < runs; i++) {
        const ctx = await browser.newContext({ viewport: { width: 1280, height: 800 } });
        const page = await ctx.newPage();
        await page.route('**/main.js', (r) => r.fulfill({ contentType: 'text/javascript', body: code }));
        await page.goto(BASE + 'index.html');
        await page.waitForSelector('.model3d.is-3d', { timeout: 30000 });
        const t = await page.evaluate(() => {
          const nav = performance.getEntriesByType('navigation')[0];
          const r = performance.getEntriesByType('resource');
          const first = (re) => (r.find((e) => re.test(e.name)) || {}).startTime;
          const fcp = (performance.getEntriesByName('first-contentful-paint')[0] || {}).startTime;
          return { load: nav.loadEventStart, fcp, three: first(/three\.module\.js/), glb: first(/\.glb/) };
        });
        rows.push(t);
        await ctx.close();
      }
      const ok = rows.filter((t) => t.three >= t.fcp && t.three >= t.load).length;
      const med = (k) => { const v = rows.map((t) => t[k]).sort((a, b) => a - b); return Math.round(v[v.length >> 1]); };
      const minGap = Math.round(Math.min(...rows.map((t) => t.three - t.fcp)));
      console.log(name.padEnd(12), `after FCP+load ${ok}/${runs}`, `median FCP ${med('fcp')} load ${med('load')} three ${med('three')} glb ${med('glb')}`, `min(three-FCP) ${minGap} ms`);
    }
  } finally {
    await browser.close();
    server.close();
  }
})();
