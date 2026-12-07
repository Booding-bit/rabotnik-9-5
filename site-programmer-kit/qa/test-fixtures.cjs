#!/usr/bin/env node
'use strict';
/*
  Самопроверка qa-shots на фикстурах: поднимает статический сервер на 127.0.0.1:8641
  (плюс /__ping и «вечные» /__hang, /__hang-img для проверки зависаний), прогоняет
  qa-shots.cjs по всем страницам fixtures/ и сверяет найденное с ожидаемым.
    node test-fixtures.cjs [--port 8641] [--out out-fixtures]
*/
const http = require('http');
const fs = require('fs');
const path = require('path');
const { spawn } = require('child_process');

const args = process.argv.slice(2);
const opt = (name, def) => { const i = args.indexOf(name); return i >= 0 ? args[i + 1] : def; };
const PORT = parseInt(opt('--port', '8641'), 10);
const OUT = path.resolve(opt('--out', path.join(__dirname, 'out-fixtures')));
const DIR = path.join(__dirname, 'fixtures');
const BASE = `http://127.0.0.1:${PORT}/`;

const TYPES = { '.html': 'text/html; charset=utf-8', '.css': 'text/css', '.js': 'text/javascript', '.svg': 'image/svg+xml', '.png': 'image/png', '.jpg': 'image/jpeg', '.json': 'application/json' };

function serve() {
  const hanging = new Set();
  const server = http.createServer((req, res) => {
    const u = new URL(req.url, BASE);
    if (u.pathname === '/__ping') { res.writeHead(200, { 'content-type': 'text/plain', 'cache-control': 'no-store' }); return res.end('ok'); }
    if (u.pathname === '/__hang' || u.pathname === '/__hang-img') { hanging.add(res); req.on('close', () => hanging.delete(res)); return; } // никогда не отвечает
    const file = path.join(DIR, decodeURIComponent(u.pathname === '/' ? '/good.html' : u.pathname));
    if (!file.startsWith(DIR + path.sep) || !fs.existsSync(file) || fs.statSync(file).isDirectory()) { res.writeHead(404, { 'content-type': 'text/plain' }); return res.end('not found'); }
    res.writeHead(200, { 'content-type': TYPES[path.extname(file)] || 'application/octet-stream', 'cache-control': 'no-store' });
    fs.createReadStream(file).pipe(res);
  });
  return new Promise(resolve => server.listen(PORT, '127.0.0.1', () => resolve({ server, hanging })));
}

// fixture → что должно найтись
const EXPECT = {
  'overflow.html':           { want: [{ check: 'overflow', sev: 'blocker' }] },
  'low-contrast.html':       { want: [{ check: 'axe', rule: 'color-contrast', sev: 'blocker' }] },
  'img-no-alt.html':         { want: [{ check: 'axe', rule: 'image-alt', sev: 'blocker' }] },
  'icon-button.html':        { want: [{ check: 'axe', rule: 'button-name', sev: 'blocker' }] },
  'console-error.html':      { want: [{ check: 'console', sev: 'blocker' }] },
  'js-exception.html':       { want: [{ check: 'pageerror', sev: 'blocker' }] },
  'missing-asset.html':      { want: [{ check: 'request', sev: 'blocker' }] },
  'tiny-targets.html':       { want: [{ check: 'touch', sev: 'major' }] },
  'no-focus.html':           { want: [{ check: 'focus', sev: 'major' }] },
  'infinite-animation.html': { want: [{ check: 'motion', sev: 'major' }] },
  'img-no-dims.html':        { want: [{ check: 'img-dims', sev: 'minor' }] },
  'hidden-overflow.html':    { want: [{ check: 'overflow-hidden', sev: 'major' }] },
  'focus-offscreen.html':    { want: [{ check: 'focus-hidden', sev: 'major' }] },
  'heavy-image.html':        { want: [{ check: 'img-heavy' }, { check: 'img-oversized' }] },
  'hanging-load.html':       { want: [{ check: 'load', sev: 'major' }] },
  'layout-shift.html':       { want: [{ check: 'perf-cls' }] },
  'busy-network.html':       { want: [], noBlockers: true },
  'good.html':               { want: [], clean: true },
};

(async () => {
  const pages = Object.keys(EXPECT);
  const { server, hanging } = await serve();
  const t0 = Date.now();
  const argv = [path.join(__dirname, 'qa-shots.cjs'), ...pages.map(p => BASE + p), '--out', OUT, '--jobs', '3', '--timeout', '8000'];
  const code = await new Promise(resolve => {
    const ch = spawn(process.execPath, argv, { stdio: ['ignore', 'pipe', 'inherit'] });
    ch.stdout.on('data', d => process.stdout.write(d));
    ch.on('close', resolve);
  });
  const secs = Math.round((Date.now() - t0) / 1000);
  for (const r of hanging) r.destroy();
  server.close();
  const rep = JSON.parse(fs.readFileSync(path.join(OUT, 'report.json'), 'utf8'));
  const rows = [];
  let ok = true;
  for (const p of pages) {
    const e = EXPECT[p];
    const mine = rep.issues.filter(i => i.pages.includes('/' + p));
    const found = [];
    for (const w of e.want) {
      const hit = mine.find(i => i.check === w.check && (!w.rule || (i.axe && i.axe.id === w.rule)) && (!w.sev || i.sev === w.sev));
      found.push({ ...w, hit: !!hit, widths: hit ? hit.widths : [], sevGot: hit ? hit.sev : null });
      if (!hit) ok = false;
    }
    const wantKeys = e.want.map(w => w.check + (w.rule ? ':' + w.rule : ''));
    const extras = mine.filter(i => i.sev !== 'info' && !wantKeys.includes(i.check + (i.axe ? ':' + i.axe.id : '')) && !wantKeys.includes(i.check))
      .map(i => `${i.sev}:${i.check}${i.axe ? ':' + i.axe.id : ''}`);
    const info = mine.filter(i => i.sev === 'info').map(i => i.check);
    if (e.clean && (extras.length || info.length)) ok = false;
    if (e.noBlockers && mine.some(i => i.sev === 'blocker')) ok = false;
    rows.push({ page: p, found, extras, info });
  }
  console.log(`\nqa-shots exit code: ${code}; время прогона: ${secs} с\n`);
  for (const r of rows) {
    const f = r.found.map(x => `${x.hit ? 'OK ' : 'НЕТ'} ${x.check}${x.rule ? ':' + x.rule : ''}${x.sevGot ? ' [' + x.sevGot + ']' : ''}${x.widths.length ? ' @' + x.widths.join(',') : ''}`).join('; ') || (EXPECT[r.page].clean ? (r.extras.length || r.info.length ? 'НЕТ: есть находки' : 'OK: находок нет') : 'OK: блокеров нет');
    console.log(`${r.page.padEnd(24)} ${f}${r.extras.length ? '   | ещё: ' + r.extras.join(', ') : ''}${r.info.length ? '   | info: ' + r.info.join(', ') : ''}`);
  }
  console.log(ok ? '\nВСЕ ОЖИДАНИЯ ВЫПОЛНЕНЫ' : '\nЕСТЬ РАСХОЖДЕНИЯ');
  fs.writeFileSync(path.join(OUT, 'fixtures-check.json'), JSON.stringify({ ok, qaExitCode: code, seconds: secs, rows }, null, 2));
  process.exit(ok ? 0 : 1);
})().catch(e => { console.error(e); process.exit(2); });
