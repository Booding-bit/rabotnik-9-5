// Simulates how a browser talks to a Google Apps Script web app (/exec):
// POST /exec -> 302 to another origin (like script.googleusercontent.com) -> JSON.
// Server side mimics what sources describe: Access-Control-Allow-Origin: * on the
// 302 and on the final response, and no CORS preflight (OPTIONS) support.
// The point is to check the BROWSER side: which fetch() shapes work.
const http = require('http');
const { chromium } = require('playwright');

const log = [];
let last = null;

const server = http.createServer((req, res) => {
  const host = (req.headers.host || '').split(':')[0];
  let body = '';
  req.on('data', (c) => (body += c));
  req.on('end', () => {
    log.push(`${req.method} ${host}${req.url} ct=${req.headers['content-type'] || '-'}`);
    const port = server.address().port;
    if (host === 'site.test') {
      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
      res.end(`<!doctype html><meta charset="utf-8"><form id="f">
        <input name="name" value="Иван"><input name="phone" value="+380501112233">
        <input name="website" value="" tabindex="-1" autocomplete="off" style="position:absolute;left:-9999px"></form>`);
      return;
    }
    if (host === 'script.google.test' && req.url.startsWith('/exec')) {
      if (req.method === 'OPTIONS') { res.writeHead(405); res.end(); return; } // no preflight support
      if (req.method === 'POST') {
        last = { ct: req.headers['content-type'], body };
        res.writeHead(302, {
          Location: `http://googleusercontent.test:${port}/echo?id=1`,
          'Access-Control-Allow-Origin': '*',
        });
        res.end();
        return;
      }
    }
    if (host === 'googleusercontent.test' && req.url.startsWith('/echo')) {
      if (req.url.includes('broken')) { // like an Apps Script error page: no CORS header
        res.writeHead(200, { 'Content-Type': 'text/html' });
        res.end('<p>Error</p>');
        return;
      }
      res.writeHead(200, { 'Content-Type': 'application/json', 'Access-Control-Allow-Origin': '*' });
      res.end(JSON.stringify({ ok: true, seen: last }));
      return;
    }
    res.writeHead(404); res.end();
  });
});

server.listen(0, '127.0.0.1', async () => {
  const port = server.address().port;
  const browser = await chromium.launch({
    args: [
      '--no-proxy-server',
      '--host-resolver-rules=MAP site.test 127.0.0.1, MAP script.google.test 127.0.0.1, MAP googleusercontent.test 127.0.0.1',
    ],
  });
  try {
    const page = await browser.newPage();
    await page.goto(`http://site.test:${port}/`);
    const EXEC = `http://script.google.test:${port}/exec`;
    const cases = {
      'A urlencoded: body new URLSearchParams(new FormData(form))':
        `fetch(EXEC, {method:'POST', body: new URLSearchParams(new FormData(document.getElementById('f')))})`,
      'B multipart: body new FormData(form)':
        `fetch(EXEC, {method:'POST', body: new FormData(document.getElementById('f'))})`,
      'C text/plain: body JSON.stringify(obj), no header':
        `fetch(EXEC, {method:'POST', body: JSON.stringify({name:'Иван'})})`,
      'D application/json header':
        `fetch(EXEC, {method:'POST', headers:{'Content-Type':'application/json'}, body: JSON.stringify({name:'Иван'})})`,
      'E mode no-cors':
        `fetch(EXEC, {method:'POST', mode:'no-cors', body: new URLSearchParams(new FormData(document.getElementById('f')))})`,
    };
    for (const [name, expr] of Object.entries(cases)) {
      log.length = 0; last = null;
      const r = await page.evaluate(async ({ expr, EXEC }) => {
        try {
          const res = await eval(expr);
          let json = null;
          try { json = await res.clone().json(); } catch (e) { json = 'unreadable: ' + e.name; }
          return { type: res.type, status: res.status, redirected: res.redirected, json };
        } catch (e) {
          return { error: e.name + ': ' + e.message };
        }
      }, { expr, EXEC });
      console.log(`\n[${name}]\n  result: ${JSON.stringify(r)}\n  server saw: ${log.join(' | ')}`);
    }
  } finally {
    await browser.close();
    server.close();
  }
});
