#!/usr/bin/env node
'use strict';
// Локальный сервер для проверки статического сайта: раздаёт папку и, если есть файл _headers
// (формат Cloudflare Pages: строка-путь, под ней заголовки с отступом), применяет его,
// чтобы CSP и прочие заголовки были как на хостинге.
//   node serve-headers.cjs <папка сайта> [порт, по умолчанию 8080]
// Затем: node qa-shots.cjs http://127.0.0.1:<порт>/ --crawl 20
const http = require('http'), fs = require('fs'), path = require('path');

const dir = path.resolve(process.argv[2] || '.');
const port = +(process.argv[3] || 8080);
if (!fs.existsSync(path.join(dir, 'index.html'))) {
  console.error(`serve-headers: в «${dir}» нет index.html`);
  process.exit(2);
}

const rules = [];
const headersFile = path.join(dir, '_headers');
if (fs.existsSync(headersFile)) {
  let cur = null;
  for (const line of fs.readFileSync(headersFile, 'utf8').split('\n')) {
    if (!line.trim() || line.trim().startsWith('#')) continue;
    if (!/^\s/.test(line)) { cur = { pat: line.trim(), h: [] }; rules.push(cur); continue; }
    const i = line.indexOf(':');
    if (cur && i > 0) cur.h.push([line.slice(0, i).trim(), line.slice(i + 1).trim()]);
  }
}
const match = (pat, p) => pat.endsWith('*') ? p.startsWith(pat.slice(0, -1)) : p === pat;
const T = {
  '.html': 'text/html; charset=utf-8', '.css': 'text/css', '.js': 'text/javascript', '.mjs': 'text/javascript',
  '.json': 'application/json', '.svg': 'image/svg+xml', '.png': 'image/png', '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg', '.webp': 'image/webp', '.avif': 'image/avif', '.gif': 'image/gif', '.ico': 'image/x-icon',
  '.woff2': 'font/woff2', '.woff': 'font/woff', '.txt': 'text/plain; charset=utf-8', '.xml': 'application/xml',
  '.mp4': 'video/mp4', '.webm': 'video/webm', '.glb': 'model/gltf-binary', '.wasm': 'application/wasm',
};

http.createServer((req, res) => {
  let p;
  try { p = decodeURIComponent(new URL(req.url, 'http://x').pathname); } catch (e) { res.writeHead(400); return res.end(); }
  let f = path.join(dir, p);
  if (f !== dir && !f.startsWith(dir + path.sep)) { res.writeHead(400); return res.end(); }
  if (fs.existsSync(f) && fs.statSync(f).isDirectory()) f = path.join(f, 'index.html');
  let status = 200;
  if (!fs.existsSync(f)) {
    const notFound = path.join(dir, '404.html');
    if (!fs.existsSync(notFound)) { res.writeHead(404, { 'content-type': 'text/plain; charset=utf-8' }); return res.end('404'); }
    f = notFound; status = 404;
  }
  const h = { 'content-type': T[path.extname(f).toLowerCase()] || 'application/octet-stream' };
  for (const r of rules) if (match(r.pat, p)) for (const [k, v] of r.h) h[k] = v;
  res.writeHead(status, h);
  fs.createReadStream(f).pipe(res);
}).listen(port, '127.0.0.1', () => {
  console.log(`serve-headers: http://127.0.0.1:${port}/ ← ${dir}` + (rules.length ? ` (_headers: ${rules.length} правил)` : ' (без _headers)'));
});
