// Проверка варианта «Vite» из рецепта: та же страница через Vite (dev и build), с setDecoderPath('/draco/') и без него.
// Нужен Vite: cd work/vite && npm install (package.json там). Запуск: node vite-check.cjs  (порт 8632 или PORT)
const path = require('path');
const fs = require('fs');
const http = require('http');
const { spawn, spawnSync } = require('child_process');
const { chromium } = require('playwright');

const PORT = +process.env.PORT || 8632;
const W = path.join(__dirname, 'work');
const VITE = path.join(W, 'vite');
const VDEF = path.join(W, 'vite-default');
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.wasm': 'application/wasm', '.glb': 'model/gltf-binary', '.webp': 'image/webp' };
let fails = 0;
const say = (ok, name, d) => { if (!ok) fails++; console.log(ok ? `PASS ${name} — ${d}` : `FAIL ${name}: ${d}`); };

function prepare() {
  if (!fs.existsSync(path.join(VITE, 'node_modules/vite'))) throw new Error('run: cd work/vite && npm install');
  // проект Vite = страница из рецепта без import map; draco, модель и постер — в public/
  const R = __dirname;
  fs.mkdirSync(path.join(VITE, 'src'), { recursive: true });
  fs.mkdirSync(path.join(VITE, 'public/draco'), { recursive: true });
  for (const f of ['app.js', '3d.js', 'style.css']) fs.copyFileSync(path.join(R, f), path.join(VITE, 'src', f));
  for (const f of fs.readdirSync(path.join(R, 'draco'))) fs.copyFileSync(path.join(R, 'draco', f), path.join(VITE, 'public/draco', f));
  for (const f of ['model.glb', 'poster.webp']) fs.copyFileSync(path.join(R, f), path.join(VITE, 'public', f));
  const html = fs.readFileSync(path.join(R, 'index.html'), 'utf8')
    .replace('<link rel="stylesheet" href="style.css">', '<link rel="stylesheet" href="/src/style.css">')
    .replace(/<script type="importmap">[\s\S]*?<\/script>\n/, '')
    .replace('<script type="module" src="app.js"></script>', '<script type="module" src="/src/app.js"></script>');
  fs.writeFileSync(path.join(VITE, 'index.html'), html);
  // вариант без setDecoderPath: копия проекта, папки public/draco нет
  fs.rmSync(VDEF, { recursive: true, force: true });
  fs.mkdirSync(path.join(VDEF, 'src'), { recursive: true });
  fs.mkdirSync(path.join(VDEF, 'public'), { recursive: true });
  for (const f of ['index.html', 'package.json']) fs.copyFileSync(path.join(VITE, f), path.join(VDEF, f));
  for (const f of ['app.js', 'style.css']) fs.copyFileSync(path.join(VITE, 'src', f), path.join(VDEF, 'src', f));
  for (const f of ['model.glb', 'poster.webp']) fs.copyFileSync(path.join(VITE, 'public', f), path.join(VDEF, 'public', f));
  const src = fs.readFileSync(path.join(VITE, 'src/3d.js'), 'utf8').replace('.setDRACOLoader(new DRACOLoader().setDecoderPath(DECODER))', '.setDRACOLoader(new DRACOLoader())');
  fs.writeFileSync(path.join(VDEF, 'src/3d.js'), src);
  fs.symlinkSync(path.join(VITE, 'node_modules'), path.join(VDEF, 'node_modules'));
  for (const dir of [VITE, VDEF]) {
    const r = spawnSync(process.execPath, [path.join(VITE, 'node_modules/vite/bin/vite.js'), 'build', '--outDir', 'dist', '--emptyOutDir'], { cwd: dir, encoding: 'utf8' });
    if (r.status !== 0) throw new Error('vite build failed in ' + dir + ': ' + r.stderr);
  }
}

function staticServer(root) {
  const s = http.createServer((req, res) => {
    const u = new URL(req.url, 'http://x');
    let p = decodeURIComponent(u.pathname); if (p.endsWith('/')) p += 'index.html';
    const f = path.join(root, p);
    fs.readFile(f, (e, b) => {
      if (e) { res.writeHead(404); return res.end('404'); }
      const h = { 'Content-Type': TYPES[path.extname(f)] || 'application/octet-stream' };
      if (u.searchParams.get('csp') && p.endsWith('.html')) h['Content-Security-Policy'] = u.searchParams.get('csp');
      res.writeHead(200, h); res.end(b);
    });
  });
  return new Promise((r) => s.listen(PORT, '127.0.0.1', () => r(s)));
}
function devServer(dir) {
  const p = spawn(process.execPath, [path.join(VITE, 'node_modules/vite/bin/vite.js'), '--port', String(PORT), '--strictPort', '--host', '127.0.0.1'], { cwd: dir, stdio: ['ignore', 'pipe', 'pipe'] });
  return new Promise((r, j) => {
    let out = '';
    const t = setTimeout(() => j(new Error('vite dev did not start: ' + out)), 20000);
    p.stdout.on('data', (d) => { out += d; if (/Local:/.test(out)) { clearTimeout(t); r(p); } });
    p.stderr.on('data', (d) => { out += d; });
  });
}

async function visit(browser, url) {
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 800 } });
  const page = await ctx.newPage();
  const msgs = [], draco = [];
  page.on('console', (m) => { if (['error', 'warning'].includes(m.type()) && !/GPU stall/.test(m.text())) msgs.push(m.text().slice(0, 140)); });
  page.on('pageerror', (e) => msgs.push('pageerror ' + e.message.slice(0, 140)));
  page.on('response', (r) => { if (/draco/.test(r.url())) draco.push(`${r.status()} ${new URL(r.url()).pathname}`); });
  await page.goto(url);
  const shown = await page.waitForSelector('.model3d.is-3d', { timeout: 15000 }).then(() => true, () => false);
  await ctx.close();
  return { shown, draco, msgs };
}

(async () => {
  prepare();
  const browser = await chromium.launch();
  const cspNoHash = "default-src 'self'; script-src 'self' 'wasm-unsafe-eval'; worker-src blob:; connect-src 'self' blob:; img-src 'self' blob:";
  try {
    for (const [name, dir, wantShown] of [['build + setDecoderPath', VITE, true], ['build, default decoder path', VDEF, null]]) {
      const s = await staticServer(path.join(dir, 'dist'));
      const r = await visit(browser, `http://127.0.0.1:${PORT}/`);
      say(wantShown === null ? true : r.shown === wantShown, `vite ${name}`, `3D ${r.shown}; draco requests ${JSON.stringify(r.draco)}; console ${JSON.stringify(r.msgs)}`);
      if (dir === VITE) {
        const c = await visit(browser, `http://127.0.0.1:${PORT}/index.html?csp=${encodeURIComponent(cspNoHash)}`);
        say(c.shown && c.msgs.length === 0, 'vite build under the recipe CSP without the import-map hash', `3D ${c.shown}; console ${JSON.stringify(c.msgs)}`);
      }
      await new Promise((r) => s.close(r));
    }
    for (const [name, dir, wantShown] of [['dev + setDecoderPath', VITE, true], ['dev, default decoder path', VDEF, null]]) {
      const p = await devServer(dir);
      const r = await visit(browser, `http://127.0.0.1:${PORT}/`);
      say(wantShown === null ? true : r.shown === wantShown, `vite ${name}`, `3D ${r.shown}; draco requests ${JSON.stringify(r.draco)}; console ${JSON.stringify(r.msgs)}`);
      p.kill();
      await new Promise((r) => p.on('exit', r));
    }
  } finally {
    await browser.close();
    console.log(fails ? `${fails} FAIL` : 'all PASS');
    process.exitCode = fails ? 1 : 0;
  }
})().catch((e) => { console.error(e); process.exit(1); });
