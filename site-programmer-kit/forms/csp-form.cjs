// Форма заявки (premium-site-build, п. 9) на странице со строгой CSP (web-motion-effects, п. 4).
// Apps Script отвечает редиректом: POST на script.google.com -> 302 на script.googleusercontent.com,
// поэтому в connect-src нужны оба хоста. Здесь оба хоста имитируются локально (script.google.test,
// googleusercontent.test), fetch и CSP берутся дословно из текстов навыков.
//   node csp-form.cjs <SKILL.md premium-site-build> <SKILL.md web-motion-effects>
// A: CSP как в п. 4 — запрос не уходит (заявка потеряна).
// B: добавлен только script.google — строка в таблицу пишется, но посетитель видит ошибку (и шлёт ещё раз).
// C: оба хоста из строки premium-site-build — ответ 200 {"ok":true}.
const fs = require('fs');
const http = require('http');
const { chromium } = require('playwright');

const psb = fs.readFileSync(process.argv[2], 'utf8');
const wme = fs.readFileSync(process.argv[3], 'utf8');
const snippet = (psb.match(/`(fetch\(GAS_URL[^`]*)`/) || [])[1];
const cspTail = ((wme.match(/CSP к `default-src 'self'`: `([^`]*)`/) || [])[1] || '').replace('<хэш import map>', 'A'.repeat(43) + '=');
const hosts = ((psb.match(/в `connect-src` оба хоста: `([^`]+)`/) || [])[1] || '').split(/\s+/).filter(Boolean);
let fails = 0;
const check = (name, ok, info) => { console.log(`${ok ? 'PASS' : 'FAIL'} ${name}${info ? ` [${info}]` : ''}`); if (!ok) fails++; };
check('texts: fetch from premium-site-build, CSP from web-motion-effects, two hosts in the form line',
  !!snippet && cspTail.includes("connect-src 'self' blob:") && hosts.length === 2, `${hosts.join(' ')}`);
if (fails) process.exit(1);

const seen = [];
let csp = '';
const server = http.createServer((req, res) => {
  const host = req.headers.host.split(':')[0], port = server.address().port;
  let body = ''; req.on('data', c => body += c);
  req.on('end', () => {
    if (host !== 'site.test') seen.push(`${req.method} ${host}${req.url}`);
    if (host === 'site.test') {
      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Content-Security-Policy': csp });
      return res.end('<form id="f"><input name="name" value="Тест"><input name="phone" value="+380501112233"><input name="website" value=""></form>');
    }
    if (host === 'script.google.test' && req.method === 'POST') { res.writeHead(302, { Location: `http://googleusercontent.test:${port}/echo`, 'Access-Control-Allow-Origin': '*' }); return res.end(); }
    if (host === 'googleusercontent.test') { res.writeHead(200, { 'Content-Type': 'application/json', 'Access-Control-Allow-Origin': '*' }); return res.end('{"ok":true}'); }
    res.writeHead(404); res.end();
  });
});

server.listen(0, '127.0.0.1', async () => {
  const port = server.address().port;
  const local = h => h.replace('https://script.googleusercontent.com', `http://googleusercontent.test:${port}`).replace('https://script.google.com', `http://script.google.test:${port}`);
  const variants = [
    ['A CSP from web-motion-effects as written', `default-src 'self'; ${cspTail}`],
    ['B + script.google.com only', `default-src 'self'; ${cspTail.replace("connect-src 'self' blob:", `connect-src 'self' blob: ${local(hosts[0])}`)}`],
    ['C + both hosts from premium-site-build', `default-src 'self'; ${cspTail.replace("connect-src 'self' blob:", `connect-src 'self' blob: ${hosts.map(local).join(' ')}`)}`],
  ];
  const browser = await chromium.launch({ args: ['--no-proxy-server', '--host-resolver-rules=MAP site.test 127.0.0.1, MAP script.google.test 127.0.0.1, MAP googleusercontent.test 127.0.0.1'] });
  const out = {};
  try {
    for (const [name, policy] of variants) {
      csp = policy; seen.length = 0;
      const page = await browser.newPage();
      await page.goto(`http://site.test:${port}/`);
      out[name[0]] = await page.evaluate(async ({ snippet, port }) => {
        const GAS_URL = `http://script.google.test:${port}/exec`;
        const form = document.getElementById('f');
        try { const res = await eval(snippet); return { status: res.status, json: await res.json() }; }
        catch (e) { return { error: String(e) }; }
      }, { snippet, port });
      out[name[0]].seen = seen.slice();
      console.log(`INFO ${name}: ${JSON.stringify(out[name[0]])}`);
      await page.close();
    }
  } finally { await browser.close(); server.close(); }
  const A = out.A, B = out.B, C = out.C;
  check('A: CSP as in web-motion-effects п. 4 blocks the form (request never leaves the page)', !!A.error && A.seen.length === 0, A.error || 'not blocked');
  check('B: only script.google.com allowed: the lead is written, but the visitor sees an error', !!B.error && B.seen.some(s => s.startsWith('POST script.google.test')), B.error || 'no error');
  check('C: both hosts from premium-site-build п. 9: 200 {"ok":true}', C.status === 200 && C.json && C.json.ok === true, JSON.stringify(C));
  console.log(fails ? `\n${fails} FAIL` : '\nall checks passed');
  process.exit(fails ? 1 : 0);
});
