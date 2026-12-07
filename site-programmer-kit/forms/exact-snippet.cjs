// Runs the exact fetch snippet copied from the final skill text against a simulated
// Apps Script /exec (POST -> 302 to another origin, ACAO * on both hops, no OPTIONS).
const fs = require('fs');
const http = require('http');
const { chromium } = require('playwright');
const skill = fs.readFileSync(process.argv[2], 'utf8');
const snippet = skill.match(/`(fetch\(GAS_URL[^`]*)`/)[1];
console.log('snippet from skill:', snippet);
const seen = [];
const server = http.createServer((req, res) => {
  const host = req.headers.host.split(':')[0];
  let body = ''; req.on('data', c => body += c);
  req.on('end', () => {
    seen.push(`${req.method} ${host}${req.url} ${req.headers['content-type'] || ''} ${body}`.trim());
    const port = server.address().port;
    if (host === 'site.test') { res.writeHead(200, {'Content-Type': 'text/html; charset=utf-8'});
      return res.end('<form id="f"><input name="name" value="Тест"><input name="phone" value="+380501112233"><input name="website" value=""></form>'); }
    if (host === 'script.google.test' && req.method === 'POST') { res.writeHead(302, {Location: `http://googleusercontent.test:${port}/echo`, 'Access-Control-Allow-Origin': '*'}); return res.end(); }
    if (host === 'script.google.test') { res.writeHead(405); return res.end(); }
    if (host === 'googleusercontent.test') { res.writeHead(200, {'Content-Type': 'application/json', 'Access-Control-Allow-Origin': '*'}); return res.end('{"ok":true}'); }
    res.writeHead(404); res.end();
  });
});
server.listen(0, '127.0.0.1', async () => {
  const port = server.address().port;
  const browser = await chromium.launch({ args: ['--no-proxy-server', '--host-resolver-rules=MAP site.test 127.0.0.1, MAP script.google.test 127.0.0.1, MAP googleusercontent.test 127.0.0.1'] });
  try {
    const page = await browser.newPage();
    await page.goto(`http://site.test:${port}/`);
    const r = await page.evaluate(async ({ snippet, port }) => {
      const GAS_URL = `http://script.google.test:${port}/exec`;
      const form = document.getElementById('f');
      const res = await eval(snippet);
      return { status: res.status, type: res.type, json: await res.json() };
    }, { snippet, port });
    console.log('result:', JSON.stringify(r));
    console.log('server saw:\n  ' + seen.join('\n  '));
  } finally { await browser.close(); server.close(); }
});
