#!/usr/bin/env node
'use strict';
/*
  Трудные фикстуры для qa-shots: ловушки ложных срабатываний и пропусков.
  Поднимает сервер на 127.0.0.1:8642 (папка fixtures-hard/ плюс /__sse, /__stream,
  /__longpoll, /__hang и SVG без расширения /img/logo), прогоняет qa-shots.cjs и сверяет:
    want  — что обязано найтись (check, sev, rule, widths, itemHas, detailHas);
    not   — чего быть не должно (check, itemHas, width);
    noSev — уровни, которых на странице быть не должно;
    maxMs — предел времени на одну ширину.
    node test-hard.cjs [--port 8642] [--out out-hard] [--only a.html,b.html] [-- доп. флаги qa-shots]
*/
const http = require('http');
const fs = require('fs');
const path = require('path');
const { spawn } = require('child_process');

const argv = process.argv.slice(2);
const dd = argv.indexOf('--');
const args = dd >= 0 ? argv.slice(0, dd) : argv;
const extra = dd >= 0 ? argv.slice(dd + 1) : [];
const opt = (name, def) => { const i = args.indexOf(name); return i >= 0 ? args[i + 1] : def; };
const PORT = parseInt(opt('--port', '8642'), 10);
const OUT = path.resolve(opt('--out', path.join(__dirname, 'out-hard')));
const DIR = path.join(__dirname, 'fixtures-hard');
const BASE = `http://127.0.0.1:${PORT}/`;
const TYPES = { '.html': 'text/html; charset=utf-8', '.css': 'text/css', '.js': 'text/javascript', '.svg': 'image/svg+xml', '.png': 'image/png', '.jpg': 'image/jpeg', '.webp': 'image/webp', '.webm': 'video/webm' };
const LOGO = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 40"><rect width="100" height="40" rx="6" fill="#0b57d0"/><text x="50" y="26" font-size="16" text-anchor="middle" fill="#fff">ЛОГО</text></svg>';

function serve() {
  const open = new Set();
  const keep = (req, res) => { open.add(res); req.on('close', () => open.delete(res)); };
  const server = http.createServer((req, res) => {
    const u = new URL(req.url, BASE);
    if (u.pathname === '/__hang') return keep(req, res);
    if (u.pathname === '/__sse') {
      keep(req, res);
      res.writeHead(200, { 'content-type': 'text/event-stream', 'cache-control': 'no-store', connection: 'keep-alive' });
      let n = 0;
      const t = setInterval(() => { try { res.write(`data: ${n++}\n\n`); } catch (e) { clearInterval(t); } }, 100);
      req.on('close', () => clearInterval(t));
      return;
    }
    if (u.pathname === '/__stream') {
      keep(req, res);
      res.writeHead(200, { 'content-type': 'text/plain; charset=utf-8', 'cache-control': 'no-store' });
      const t = setInterval(() => { try { res.write('chunk ' + Date.now() + '\n'); } catch (e) { clearInterval(t); } }, 100);
      req.on('close', () => clearInterval(t));
      return;
    }
    if (u.pathname === '/__longpoll') {
      keep(req, res);
      const t = setTimeout(() => { res.writeHead(200, { 'content-type': 'application/json', 'cache-control': 'no-store' }); res.end(JSON.stringify({ t: Date.now() })); }, 2000);
      req.on('close', () => clearTimeout(t));
      return;
    }
    if (u.pathname === '/img/logo') { res.writeHead(200, { 'content-type': 'image/svg+xml', 'cache-control': 'no-store' }); return res.end(LOGO); }
    const file = path.join(DIR, decodeURIComponent(u.pathname));
    if (!file.startsWith(DIR + path.sep) || !fs.existsSync(file) || fs.statSync(file).isDirectory()) { res.writeHead(404, { 'content-type': 'text/plain' }); return res.end('not found'); }
    const st = fs.statSync(file);
    const type = TYPES[path.extname(file)] || 'application/octet-stream';
    const range = req.headers.range && /^bytes=(\d*)-(\d*)$/.exec(req.headers.range);
    if (range && type.startsWith('video/')) {
      const start = range[1] ? +range[1] : 0, end = range[2] ? +range[2] : st.size - 1;
      res.writeHead(206, { 'content-type': type, 'content-range': `bytes ${start}-${end}/${st.size}`, 'accept-ranges': 'bytes', 'content-length': end - start + 1 });
      return fs.createReadStream(file, { start, end }).pipe(res);
    }
    res.writeHead(200, { 'content-type': type, 'cache-control': 'no-store', 'accept-ranges': 'bytes' });
    fs.createReadStream(file).pipe(res);
  });
  return new Promise(resolve => server.listen(PORT, '127.0.0.1', () => resolve({ server, open })));
}

const ALL = ['blocker', 'major', 'minor'];
const EXPECT = {
  'carousel-scroll.html':   { noSev: ALL, not: [{ check: 'overflow' }, { check: 'overflow-hidden' }, { check: 'focus-hidden' }] },
  'transform-clipped.html': { noSev: ALL, not: [{ check: 'overflow' }, { check: 'overflow-hidden' }] },
  'abs-escape.html':        { want: [{ check: 'overflow', sev: 'blocker', widths: [375, 768, 1024], detailHas: 'badge' }], not: [{ check: 'overflow', itemHas: '100vw' }] },
  'body-clip.html':         { want: [{ check: 'overflow-hidden', sev: 'major', detailHas: 'terms' }], not: [{ check: 'overflow' }] },
  'html-hidden-decor.html': { want: [{ check: 'overflow-hidden', sev: 'minor' }], not: [{ check: 'overflow' }], noSev: ['blocker', 'major'] },
  'offcanvas-clip.html':    { want: [{ check: 'focus-scroll', sev: 'major', itemHas: 'drawer' }], not: [{ check: 'overflow' }, { check: 'focus' }] },
  'offcanvas-ok.html':      { noSev: ALL, not: [{ check: 'focus-hidden' }, { check: 'overflow' }] },
  'focus-tricky.html':      {
    want: [{ check: 'focus', itemHas: '#white-ring' }, { check: 'focus', itemHas: '#tile-link' }],
    not: [{ check: 'focus', itemHas: '#ring-offset' }, { check: 'focus', itemHas: '#ring-shadow' }, { check: 'focus', itemHas: '#card-link' }, { check: 'focus', itemHas: '#underline-link' }],
  },
  'reduced-motion-ok.html': { noSev: ALL, not: [{ check: 'motion' }, { check: 'motion-video' }, { check: 'motion-pixels' }] },
  'streaming.html':         { noSev: ['blocker'], not: [{ check: 'load' }, { check: 'tool' }, { check: 'console' }, { check: 'request' }], maxMs: 45000 },
  'lazy-images.html':       {
    want: [{ check: 'img-dims', itemHas: 'nodims' }],
    not: [{ check: 'img-dims', itemHas: 'photo-800' }, { check: 'img-dims', itemHas: '/img/logo' }, { check: 'img-oversized', itemHas: '/img/logo' }, { check: 'img-broken' }],
    noSev: ['blocker', 'major'],
  },
  'sticky-header.html':     { noSev: ALL, not: [{ check: 'focus-obscured' }, { check: 'cover' }] },
  'cookie-banner.html':     { want: [{ check: 'focus-obscured' }, { check: 'cover', widths: [375] }], not: [{ check: 'focus' }, { check: 'cover', width: 1440 }] },
  'app-shell.html':         { want: [{ check: 'overflow', sev: 'blocker', widths: [375] }] },
  'beforeunload.html':      { want: [{ check: 'motion', sev: 'major' }], not: [{ check: 'tool' }] },
  'accordion.html':         {
    want: [{ check: ['focus-hidden', 'focus-scroll'], itemHas: '#hidden-link-1' }, { check: ['focus-hidden', 'focus-scroll'], itemHas: '#hidden-link-2' }],
    not: [{ check: 'focus', itemHas: 'hidden-link' }, { check: 'focus-hidden', itemHas: 'after' }, { check: 'focus-hidden', itemHas: 'details' }, { check: 'overflow' }],
  },
  'vw-scrollbar.html':      { want: [{ check: 'overflow', sev: 'blocker', widths: [1024, 1440] }], not: [{ check: 'overflow', width: 375 }, { check: 'overflow', width: 768 }] },
  // axe не считает контраст на градиенте («проверить глазами») — проверка меряет по пикселям:
  // норму не показывает вовсе, ниже нормы — важная находка
  'gradient-contrast.html': {
    want: [{ check: 'contrast-px', sev: 'major', itemHas: '#bad-fade', widths: [375, 768, 1024, 1440] }],
    not: [{ check: 'contrast-px', itemHas: '#ok-' }, { check: 'contrast-px', itemHas: '#clip-ok' }, { check: 'axe-review', itemHas: '#ok-' }, { check: 'axe-review', itemHas: '#clip-ok' }, { check: 'axe-review', itemHas: '#bad-fade' }],
  },
};

(async () => {
  const only = opt('--only', '');
  const pages = only ? only.split(',') : Object.keys(EXPECT);
  const { server, open } = await serve();
  const t0 = Date.now();
  const qaArgs = [path.join(__dirname, 'qa-shots.cjs'), ...pages.map(p => BASE + p), '--out', OUT, '--jobs', '3', '--timeout', '8000', ...extra];
  const code = await new Promise(resolve => {
    const ch = spawn(process.execPath, qaArgs, { stdio: ['ignore', 'pipe', 'inherit'] });
    ch.stdout.on('data', d => process.stdout.write(d));
    ch.on('close', resolve);
  });
  const secs = Math.round((Date.now() - t0) / 1000);
  for (const r of open) { try { r.destroy(); } catch (e) { /* ignore */ } }
  server.close();
  const rep = JSON.parse(fs.readFileSync(path.join(OUT, 'report.json'), 'utf8'));
  const text = i => [i.detail || '', ...(i.items || []).map(x => x.text)].join(' | ');
  const hasItem = (i, s) => (i.items || []).some(x => x.text.includes(s)) || String(i.detail || '').includes(s);
  let ok = true;
  const rows = [];
  for (const p of pages) {
    const e = EXPECT[p] || {};
    const mine = rep.issues.filter(i => i.pages.includes('/' + p));
    const lines = [];
    for (const w of e.want || []) {
      const hit = mine.filter(i => [].concat(w.check).includes(i.check) && (!w.sev || i.sev === w.sev) && (!w.rule || (i.axe && i.axe.id === w.rule)) &&
        (!w.itemHas || hasItem(i, w.itemHas)) && (!w.detailHas || text(i).includes(w.detailHas)));
      const widths = Array.from(new Set(hit.flatMap(i => i.widths))).sort((a, b) => a - b);
      const good = hit.length > 0 && (!w.widths || w.widths.every(x => widths.includes(x)));
      if (!good) ok = false;
      lines.push(`${good ? 'OK ' : 'НЕТ'} нужно ${w.check}${w.sev ? ' [' + w.sev + ']' : ''}${w.itemHas ? ' ~' + w.itemHas : ''}${w.detailHas ? ' ~' + w.detailHas : ''}${w.widths ? ' @' + w.widths.join(',') : ''} → ${hit.length ? hit.map(i => i.sev + '@' + i.widths.join(',')).join('; ') : 'не найдено'}`);
    }
    for (const n of e.not || []) {
      const bad = mine.filter(i => i.check === n.check && (!n.itemHas || hasItem(i, n.itemHas)) && (!n.width || i.widths.includes(n.width)));
      if (bad.length) ok = false;
      lines.push(`${bad.length ? 'НЕТ' : 'OK '} не должно быть ${n.check}${n.itemHas ? ' ~' + n.itemHas : ''}${n.width ? ' @' + n.width : ''}${bad.length ? ' → ' + bad.map(i => i.sev + '@' + i.widths.join(',') + ' ' + text(i).slice(0, 160)).join('; ') : ''}`);
    }
    if (e.noSev) {
      const bad = mine.filter(i => e.noSev.includes(i.sev));
      if (bad.length) ok = false;
      lines.push(`${bad.length ? 'НЕТ' : 'OK '} без ${e.noSev.join('/')}${bad.length ? ' → ' + bad.map(i => `${i.sev}:${i.check}${i.axe ? ':' + i.axe.id : ''}@${i.widths.join(',')} ${text(i).slice(0, 140)}`).join('; ') : ''}`);
    }
    const runs = rep.results.filter(r => r.url === BASE + p);
    const maxMs = Math.max(0, ...runs.map(r => r.ms || 0));
    if (e.maxMs) {
      const good = maxMs <= e.maxMs;
      if (!good) ok = false;
      lines.push(`${good ? 'OK ' : 'НЕТ'} время на ширину ≤ ${e.maxMs / 1000} с (было до ${Math.round(maxMs / 1000)} с)`);
    }
    const other = mine.filter(i => !(e.want || []).some(w => [].concat(w.check).includes(i.check))).map(i => `${i.sev}:${i.check}${i.axe ? ':' + i.axe.id : ''}@${i.widths.join(',')}`);
    rows.push({ page: p, lines, other, maxMs });
  }
  console.log(`\nqa-shots exit code: ${code}; прогон ${secs} с\n`);
  for (const r of rows) {
    console.log(`${r.page}  (до ${Math.round(r.maxMs / 1000)} с на ширину)`);
    for (const l of r.lines) console.log('   ' + l);
    if (r.other.length) console.log('   прочее: ' + r.other.join(', '));
  }
  console.log(ok ? '\nВСЕ ОЖИДАНИЯ ВЫПОЛНЕНЫ' : '\nЕСТЬ РАСХОЖДЕНИЯ');
  fs.writeFileSync(path.join(OUT, 'fixtures-hard-check.json'), JSON.stringify({ ok, qaExitCode: code, seconds: secs, rows }, null, 2));
  process.exit(ok ? 0 : 1);
})().catch(e => { console.error(e); process.exit(2); });
