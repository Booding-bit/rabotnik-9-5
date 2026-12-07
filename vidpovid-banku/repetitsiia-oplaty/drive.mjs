// Репетиція оплати: платний сайт у локальному середовищі Cloudflare (wrangler pages dev, workerd),
// вигаданий банк і справжній браузер. Запуск: node drive.mjs <project> <site dir> <wrangler bin>
import path from 'node:path';
import { spawn } from 'node:child_process';
import { pathToFileURL } from 'node:url';
import { startBank } from './bank.mjs';

const [project, siteDir, wranglerBin] = process.argv.slice(2).map((item) => path.resolve(item));
const helpers = await import(pathToFileURL(path.join(project, 'e2e/helpers.mjs')).href);

const results = [];
function check(name, ok, detail = '') {
  results.push({ name, ok: Boolean(ok), detail });
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? `  [${detail}]` : ''}`);
}

function startWrangler(port, bindings) {
  const args = ['pages', 'dev', siteDir, '--port', String(port), '--ip', '127.0.0.1', '--inspector-port', String(port + 1000), '--persist-to', path.join(path.dirname(siteDir), `state-${port}`), '--compatibility-date', '2026-11-01', '--show-interactive-dev-session', 'false'];
  for (const [key, value] of Object.entries(bindings)) args.push('--binding', `${key}=${value}`);
  const child = spawn(wranglerBin, args, { cwd: path.dirname(siteDir), env: { ...process.env, WRANGLER_SEND_METRICS: 'false', CI: '1', NO_COLOR: '1' }, stdio: ['ignore', 'pipe', 'pipe'], detached: true });
  let output = '';
  child.stdout.on('data', (chunk) => { output += chunk; });
  child.stderr.on('data', (chunk) => { output += chunk; });
  return { child, base: `http://127.0.0.1:${port}`, output: () => output, stop: () => { try { process.kill(-child.pid, 'SIGTERM'); } catch { /* уже зупинено */ } } };
}

async function waitUp(base) {
  for (let attempt = 0; attempt < 60; attempt += 1) {
    try {
      const response = await fetch(`${base}/robots.txt`);
      if (response.ok) return true;
    } catch { /* ще не піднявся */ }
    await new Promise((resolve) => setTimeout(resolve, 500));
  }
  return false;
}

const bank = await startBank();
// Адресу підставного банку функція бере лише разом із прапорцем репетиції MONO_REHEARSAL=1.
const live = startWrangler(8801, { MONO_TOKEN: 'test-token', MONO_API: bank.base, MONO_REHEARSAL: '1' });
const noToken = startWrangler(8802, { MONO_API: bank.base, MONO_REHEARSAL: '1' });
const badToken = startWrangler(8803, { MONO_TOKEN: 'wrong-token', MONO_API: bank.base, MONO_REHEARSAL: '1' });
const limited = startWrangler(8804, { MONO_TOKEN: 'test-token', MONO_API: bank.base, MONO_REHEARSAL: '1' });
let browser;
try {
  check('the local Cloudflare runtime starts the paid site', await waitUp(live.base) && await waitUp(noToken.base) && await waitUp(badToken.base) && await waitUp(limited.base));
  check('the runtime compiled _worker.js and parsed _headers', /Compiled Worker successfully/.test(live.output()) && /Parsed \d+ valid header rule/.test(live.output()), (live.output().match(/Parsed \d+ valid header rules?/) || [''])[0]);

  // A. Сторінки й заголовки захисту.
  const home = await fetch(`${live.base}/`);
  const csp = home.headers.get('content-security-policy') || '';
  check('a page comes with the content policy, HSTS and the other protective headers', home.status === 200 && csp.includes("default-src 'self'") && csp.includes("object-src 'none'") && home.headers.get('strict-transport-security') === 'max-age=31536000' && home.headers.get('x-frame-options') === 'DENY' && home.headers.get('x-content-type-options') === 'nosniff' && home.headers.get('referrer-policy') === 'no-referrer' && home.headers.get('cross-origin-opener-policy') === 'same-origin', `status ${home.status}`);
  const missing = await fetch(`${live.base}/nema-takoi-storinky/`);
  const missingText = await missing.text();
  check('an unknown address gives the 404 page with status 404', missing.status === 404 && missingText.includes('Сторінку не знайдено'), `status ${missing.status}`);
  // Службові файли: локальний сервер віддає їх не так, як хостинг, тому це лише довідка, а не перевірка.
  for (const file of ['/_worker.js', '/_routes.json', '/_headers']) {
    const response = await fetch(`${live.base}${file}`);
    const text = await response.text();
    console.log(`NOTE  ${file} locally: status ${response.status}, ${text.length} bytes${/MONO_TOKEN\s*[:=]\s*['"]/.test(text) ? ', HOLDS A TOKEN' : ''}`);
  }

  // B. Функція оплати: адреси й методи.
  const unknown = await fetch(`${live.base}/api/pay?invoiceId=test`);
  check('GET /api/pay?invoiceId=test answers {"status":"failed"} when the bank knows no such invoice', unknown.status === 200 && (await unknown.text()) === '{"status":"failed"}' && unknown.headers.get('cache-control') === 'no-store' && unknown.headers.get('x-content-type-options') === 'nosniff');
  const noId = await fetch(`${live.base}/api/pay`);
  check('GET /api/pay without a number answers 400', noId.status === 400, await noId.text());
  const put = await fetch(`${live.base}/api/pay`, { method: 'PUT' });
  check('another method answers 405', put.status === 405, await put.text());
  const other = await fetch(`${live.base}/api/other`);
  check('another address under /api/ gives the usual 404 page', other.status === 404 && (await other.text()).includes('Сторінку не знайдено'), `status ${other.status}`);
  const unset = await fetch(`${noToken.base}/api/pay?invoiceId=test`);
  check('without the secret the function says not_configured (503)', unset.status === 503 && (await unset.text()) === '{"error":"not_configured"}');
  const wrong = await fetch(`${badToken.base}/api/pay?invoiceId=test`);
  check('with a wrong token an unknown number stays "pending" (the bank refused the token)', wrong.status === 200 && (await wrong.text()) === '{"status":"pending"}');
  const wrongCreate = await fetch(`${badToken.base}/api/pay`, { method: 'POST', headers: { 'content-type': 'application/json', origin: badToken.base }, body: JSON.stringify({ tier: 'letter' }) });
  check('with a wrong token an invoice is not created (502 bank_error)', wrongCreate.status === 502 && (await wrongCreate.text()) === '{"error":"bank_error"}');
  // Адресу повернення видно в запиті до банку, навіть коли банк відмовив. Тому дивимось на неї на стенді з хибним
  // токеном: ліміт рахунків робочого стенда лишається для повного шляху в браузері.
  const marks = bank.log.length;
  for (const page of ['lyst', 'https://evil.example/']) {
    await fetch(`${badToken.base}/api/pay`, { method: 'POST', headers: { 'content-type': 'application/json', origin: badToken.base }, body: JSON.stringify({ tier: 'letter', page }) });
  }
  const backs = bank.log.slice(marks).filter((entry) => entry.method === 'POST').map((entry) => entry.body && entry.body.redirectUrl);
  check('an invoice asked from the page of the letter alone names that page for the return, and a foreign address changes nothing', backs.length === 2 && backs[0] === `${badToken.base}/paket/lyst/` && backs[1] === `${badToken.base}/paket/`, JSON.stringify(backs));

  // C. Створення рахунку поза браузером.
  const post = (body, headers = {}) => fetch(`${live.base}/api/pay`, { method: 'POST', headers: { 'content-type': 'application/json', origin: live.base, ...headers }, body: typeof body === 'string' ? body : JSON.stringify(body) });
  const foreign = await post({ tier: 'letter' }, { origin: 'https://evil.example' });
  check('a request from another site is refused (403)', foreign.status === 403, await foreign.text());
  const crossSite = await post({ tier: 'letter' }, { 'sec-fetch-site': 'cross-site' });
  check('a request marked by the browser as cross-site is refused (403)', crossSite.status === 403, await crossSite.text());
  const large = await post(JSON.stringify({ tier: 'letter', pad: 'x'.repeat(5000) }));
  check('an oversized body is refused (413)', large.status === 413, await large.text());
  const badTier = await post({ tier: 'free' });
  check('an unknown purchase is refused (400)', badTier.status === 400, await badTier.text());
  const noBase = await post({ tier: 'letter-package' });
  check('a surcharge without a paid cheaper purchase is refused (409)', noBase.status === 409, await noBase.text());
  const before = bank.log.length;
  const created = await post({ tier: 'letter' });
  const createdBody = await created.json();
  const sent = bank.log.slice(before).find((entry) => entry.method === 'POST');
  check('an invoice for the letter is created for 100 UAH with one basket line, the return address and a one-hour life', created.status === 200 && /^p2_rehearsal\d+$/.test(createdBody.invoiceId) && createdBody.pageUrl === `https://pay.example.test/${createdBody.invoiceId}` && sent && sent.token === 'test-token' && sent.body.amount === 10000 && sent.body.ccy === 980 && sent.body.validity === 3600 && sent.body.redirectUrl === `${live.base}/paket/` && /^vb-letter-[a-z0-9]{12}$/.test(sent.body.merchantPaymInfo.reference) && sent.body.merchantPaymInfo.basketOrder.length === 1 && sent.body.merchantPaymInfo.basketOrder[0].sum === 10000, JSON.stringify(sent && sent.body));
  const waiting = await fetch(`${live.base}/api/pay?invoiceId=${createdBody.invoiceId}`);
  check('an invoice that nobody has paid yet is "unpaid"', (await waiting.text()) === '{"status":"unpaid"}');

  // D. Повний шлях у браузері.
  browser = await helpers.openBrowser();
  const { context, page, problems } = await helpers.newPage(browser);
  const requests = [];
  page.on('request', (request) => { if (request.url().includes('/api/pay')) requests.push(`${request.method()} ${new URL(request.url()).pathname}${new URL(request.url()).search}`); });
  let outcome = 'pay';
  await page.route('https://pay.example.test/**', async (route) => {
    const invoiceId = new URL(route.request().url()).pathname.slice(1);
    await fetch(`${bank.base}/control/${outcome}?invoiceId=${invoiceId}`, { method: 'POST' });
    await route.fulfill({ status: 200, contentType: 'text/html; charset=utf-8', body: `<!doctype html><title>Банк</title><a id="back" href="${bank.invoices.get(invoiceId).redirectUrl}">Повернутися на сайт</a>` });
  });
  await helpers.seedCase(page, live.base, helpers.readyCase());
  await page.goto(`${live.base}/paket/`);
  await page.waitForSelector('#gate');
  check('before the payment the documents are closed and the three prices are on the buttons', await page.locator('#dl-letter:not([disabled])').count() === 0 && (await helpers.textOf(page, '#pay-letter')).includes('100') && (await helpers.textOf(page, '#pay-package')).includes('349') && (await helpers.textOf(page, '#pay-extended')).includes('690'), [await helpers.textOf(page, '#pay-letter'), await helpers.textOf(page, '#pay-package'), await helpers.textOf(page, '#pay-extended')].join(' | '));

  // Людина дійшла до банку, нічого не заплатила й повернулася: рахунок лишається дійсним.
  outcome = 'leave';
  await page.click('#pay-letter');
  await page.waitForURL('https://pay.example.test/**');
  const leftInvoice = new URL(page.url()).pathname.slice(1);
  await page.click('#back');
  await page.waitForSelector('#pay-continue');
  check('a person who left the bank without paying is told so and is given the way back to the same invoice', (await page.getAttribute('#pay-continue', 'href')) === `https://pay.example.test/${leftInvoice}` && await page.locator('#gate').count() === 1 && await page.locator('#paid-note').count() === 0, await helpers.textOf(page, '#pay-status p'));
  const invoicesBefore = bank.invoices.size;
  await page.click('#pay-letter');
  await page.waitForURL('https://pay.example.test/**');
  check('the same button leads to the same invoice, a second one is not created', new URL(page.url()).pathname.slice(1) === leftInvoice && bank.invoices.size === invoicesBefore, `${bank.invoices.size} invoices in the bank`);
  await page.click('#back');
  await page.waitForSelector('#pay-continue');

  // Невдала оплата нічого не відкриває.
  outcome = 'fail';
  await page.click('#pay-letter');
  await page.waitForURL('https://pay.example.test/**');
  await page.click('#back');
  await page.waitForSelector('#pay-status');
  await page.waitForFunction(() => !/Перевіряємо|Створюємо/.test(document.querySelector('#pay-status').textContent));
  check('a failed payment opens nothing and is explained in words', await page.locator('#gate').count() === 1 && await page.locator('#paid-note').count() === 0, await helpers.textOf(page, '#pay-status'));

  // Оплата листа.
  outcome = 'pay';
  await page.click('#pay-letter');
  await page.waitForURL('https://pay.example.test/**');
  const letterInvoice = new URL(page.url()).pathname.slice(1);
  await page.click('#back');
  await page.waitForSelector('#paid-note');
  // Документи сервіс видає після підтвердження, що відомості правдиві: людина ставить цю позначку сама.
  await page.check('#truth');
  check('after a paid invoice the letter opens and the payment code is shown', await page.locator('#dl-letter:not([disabled])').count() === 1 && (await helpers.textOf(page, '#pay-code')) === letterInvoice, await helpers.textOf(page, '#paid-note'));
  const letterFile = await Promise.all([page.waitForEvent('download'), page.click('#dl-letter')]).then(([download]) => download.suggestedFilename());
  check('the paid letter downloads as a Word file', /\.docx$/.test(letterFile), letterFile);
  check('the checklist stays closed after buying only the letter', await page.locator('#dl-checklist:not([disabled])').count() === 0);

  // Доплата до пакета.
  const beforeUpgrade = bank.log.length;
  await page.click('#pay-package');
  await page.waitForURL('https://pay.example.test/**');
  const packageInvoice = new URL(page.url()).pathname.slice(1);
  const upgradeSent = bank.log.slice(beforeUpgrade).filter((entry) => entry.method === 'POST').pop();
  await page.click('#back');
  await page.waitForFunction(() => document.querySelector('#dl-checklist:not([disabled])'));
  check('the surcharge to the package costs the difference (249 UAH) and opens the package', upgradeSent && upgradeSent.body.amount === 24900 && /^vb-letter-package-/.test(upgradeSent.body.merchantPaymInfo.reference) && await page.locator('#dl-checklist:not([disabled])').count() === 1, `amount ${upgradeSent && upgradeSent.body.amount}, code ${await helpers.textOf(page, '#pay-code')}`);
  check('the browser made no requests to the function other than creating invoices and checking them', requests.every((entry) => /^(POST \/api\/pay|GET \/api\/pay\?invoiceId=p2_rehearsal\d+)$/.test(entry)), requests.join(', '));
  check('the browser reported no errors during the payments', problems.length === 0, problems.join(' | '));
  await context.close();

  // E. Код оплати в іншому браузері, повернення грошей і давній код.
  async function tryCode(code) {
    const fresh = await helpers.newPage(browser);
    await helpers.seedCase(fresh.page, live.base, helpers.readyCase());
    await fresh.page.goto(`${live.base}/paket/`);
    await fresh.page.waitForSelector('#gate');
    await fresh.page.click('#code-box summary');
    await fresh.page.fill('#code-input', code);
    await fresh.page.click('#code-apply');
    await fresh.page.waitForFunction(() => document.querySelector('#paid-note') || (document.querySelector('#code-status') && document.querySelector('#code-status').textContent.trim() && !/Перевіряємо/.test(document.querySelector('#code-status').textContent)) || (document.querySelector('#pay-status') && document.querySelector('#pay-status').textContent.trim() && !/Перевіряємо/.test(document.querySelector('#pay-status').textContent)), null, { timeout: 15000 });
    const opened = await fresh.page.locator('#paid-note').count() === 1;
    const words = opened ? await helpers.textOf(fresh.page, '#paid-note') : await fresh.page.evaluate(() => (document.querySelector('#code-status') || document.querySelector('#pay-status')).textContent.trim());
    await fresh.context.close();
    return { opened, words };
  }
  const restored = await tryCode(packageInvoice);
  check('the payment code opens the purchase in a fresh browser', restored.opened, restored.words);
  await fetch(`${bank.base}/control/refund?invoiceId=${packageInvoice}&left=0`, { method: 'POST' });
  const refunded = await tryCode(packageInvoice);
  check('after a refund the same code opens nothing', !refunded.opened, refunded.words);
  await fetch(`${bank.base}/control/age?invoiceId=${letterInvoice}&days=31`, { method: 'POST' });
  const old = await tryCode(letterInvoice);
  check('a code older than 30 days opens nothing and says so', !old.opened, old.words);
  const guessed = await tryCode('p2_rehearsal999');
  check('a guessed code opens nothing', !guessed.opened, guessed.words);

  // F. Межа частоти рахунків. Справжній хостинг називає функції адресу відвідувача; локальне середовище може її не назвати,
  // і тоді діє лише загальна межа. Обидві перевірки йдуть на окремому примірнику сайту.
  const order = (headers = {}) => fetch(`${limited.base}/api/pay`, { method: 'POST', headers: { 'content-type': 'application/json', origin: limited.base, ...headers }, body: JSON.stringify({ tier: 'letter' }) });
  const perAddress = [];
  for (let i = 0; i < 7; i += 1) perAddress.push((await order()).status);
  const named = perAddress[6] === 429;
  console.log(`NOTE  the local runtime ${named ? 'names' : 'does not name'} the visitor's address to the function (cf-connecting-ip): ${perAddress.join(' ')}`);
  if (named) {
    check('the seventh invoice from one address within a minute is refused (429)', perAddress.slice(0, 6).every((status) => status === 200) && perAddress[6] === 429, perAddress.join(' '));
  } else {
    const overall = [...perAddress];
    while (overall.length < 61) overall.push((await order()).status);
    const refused = await order();
    check('after sixty invoices within a minute the next one is refused (429) with a retry-after header', overall.every((status) => status === 200) && refused.status === 429 && refused.headers.get('retry-after') === '60' && (await refused.text()) === '{"error":"too_many"}', `${overall.filter((status) => status === 200).length} accepted, then ${refused.status}`);
  }
} catch (error) {
  check('the rehearsal ran to the end', false, String(error && error.stack || error).slice(0, 1500));
} finally {
  if (browser) await browser.close();
  live.stop();
  noToken.stop();
  badToken.stop();
  limited.stop();
  await bank.close();
}
const failed = results.filter((item) => !item.ok);
console.log(`\n${results.length - failed.length} of ${results.length} checks passed`);
process.exitCode = failed.length ? 1 : 0;
