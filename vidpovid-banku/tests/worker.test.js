// Серверна частина сайту на Cloudflare Pages: файл _worker.js, який складає збирання, і файл _routes.json поруч.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { build } from '../tools/build-lib.mjs';
import { bundle } from '../tools/bundle.mjs';
import { CONFIG } from '../src/js/config.js';

const TODAY = '2026-11-28';
const PAID = {
  ...CONFIG,
  mode: 'paid',
  seller: { name: 'ФОП Приклад Іван Іванович', taxId: '1234567890', address: 'м. Київ' },
  contact: { email: 'help@example.com', telegram: '' },
  pay: { provider: 'mono' },
  prices: { letter: 120, package: 400, extended: 750 },
};
const LINKS = Object.fromEntries(['letter', 'package', 'extended', 'letter-package', 'letter-extended', 'package-extended'].map((id) => [id, `https://pay.example.com/${id}`]));
const HASH = 'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad';

function buildInto(config) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'vb-worker-'));
  const outDir = path.join(dir, 'site');
  build({ config, outDir, previewFile: path.join(dir, 'preview.html'), today: TODAY });
  return outDir;
}

// Завантажує складений файл так, як це зробить Cloudflare: як окремий модуль без сусідів.
async function loadWorker(outDir) {
  const copy = path.join(path.dirname(outDir), `worker-${Date.now()}.mjs`);
  fs.copyFileSync(path.join(outDir, '_worker.js'), copy);
  return (await import(pathToFileURL(copy).href)).default;
}

const ASSETS = { fetch: async (request) => new Response(`asset ${new URL(request.url).pathname}`, { status: 200 }) };

test('a site that takes no payments has no server part at all', () => {
  for (const config of [CONFIG, { ...CONFIG, mode: 'open' }, { ...PAID, pay: { provider: 'link', links: LINKS }, keyHashes: { letter: [HASH.replace(/^ba/, 'cd')], package: [HASH], extended: [HASH.replace(/^ba/, 'ab')] } }]) {
    const outDir = buildInto(config);
    assert.equal(fs.existsSync(path.join(outDir, '_worker.js')), false, config.mode);
    assert.equal(fs.existsSync(path.join(outDir, '_routes.json')), false, config.mode);
    assert.equal(fs.existsSync(path.join(outDir, 'functions')), false, config.mode);
  }
});

test('with payments through the bank the build adds the worker and sends only the payment address to it', async () => {
  const outDir = buildInto(PAID);
  // Сторінки, стилі й шрифти віддає сховище Cloudflare без запуску функції: вона працює лише для /api/*.
  assert.deepEqual(JSON.parse(fs.readFileSync(path.join(outDir, '_routes.json'), 'utf8')), { version: 1, include: ['/api/*'], exclude: [] });
  const source = fs.readFileSync(path.join(outDir, '_worker.js'), 'utf8');
  // Один самодостатній модуль: без імпортів, які хостинг не зміг би знайти.
  assert.doesNotMatch(source, /^\s*import\s/m);
  assert.match(source, /^export default \{/m);
  assert.equal((source.match(/^export /gm) || []).length, 1);
  // У файл не потрапляє інтерфейс сайту: лише оплата й налаштування.
  assert.ok(source.length < 40000, `the worker is ${source.length} bytes`);
  assert.equal(source.includes('document.'), false);

  const worker = await loadWorker(outDir);
  assert.equal(typeof worker.fetch, 'function');
});

test('the built worker answers at the payment address and passes everything else to the pages', async () => {
  const worker = await loadWorker(buildInto(PAID));
  // Без токена банку оплата вимкнена, і функція каже про це ясно.
  const off = await worker.fetch(new Request('https://site.example/api/pay?invoiceId=test'), { ASSETS });
  assert.equal(off.status, 503);
  assert.deepEqual(await off.json(), { error: 'not_configured' });
  assert.equal(off.headers.get('cache-control'), 'no-store');
  const wrong = await worker.fetch(new Request('https://site.example/api/pay', { method: 'PUT' }), { ASSETS });
  assert.equal(wrong.status, 405);
  // Решта адрес, і сусідні з оплатою теж, іде до сторінок сайту.
  for (const address of ['/', '/paket/', '/api/', '/api/pay/', '/api/other', '/api/pay.js']) {
    const response = await worker.fetch(new Request(`https://site.example${address}`), { ASSETS });
    assert.equal(await response.text(), `asset ${address}`, address);
  }
});

test('the built worker creates an invoice for the price from the settings it was built with', async () => {
  const worker = await loadWorker(buildInto(PAID));
  const calls = [];
  const realFetch = globalThis.fetch;
  globalThis.fetch = async (url, init = {}) => {
    calls.push({ url: String(url), token: init.headers && init.headers['X-Token'], body: init.body ? JSON.parse(init.body) : null });
    return new Response(JSON.stringify({ invoiceId: 'p1', pageUrl: 'https://pay.mbnk.biz/p1' }), { status: 200 });
  };
  try {
    const request = new Request('https://site.example/api/pay', { method: 'POST', headers: { 'content-type': 'application/json', origin: 'https://site.example' }, body: JSON.stringify({ tier: 'package' }) });
    const response = await worker.fetch(request, { ASSETS, MONO_TOKEN: 'secret-token' });
    assert.equal(response.status, 200);
    assert.deepEqual(await response.json(), { invoiceId: 'p1', pageUrl: 'https://pay.mbnk.biz/p1' });
  } finally {
    globalThis.fetch = realFetch;
  }
  assert.equal(calls.length, 1);
  assert.equal(calls[0].url, 'https://api.monobank.ua/api/merchant/invoice/create');
  assert.equal(calls[0].token, 'secret-token');
  assert.equal(calls[0].body.amount, 40000);
  assert.equal(calls[0].body.redirectUrl, 'https://site.example/paket/');
});

test('the token of the bank is never written into the built files', () => {
  const outDir = buildInto(PAID);
  const source = fs.readFileSync(path.join(outDir, '_worker.js'), 'utf8');
  // Токен приходить лише з налаштувань проєкту Cloudflare (env.MONO_TOKEN).
  assert.ok(source.includes('env.MONO_TOKEN'));
  assert.equal(/MONO_TOKEN\s*[:=]\s*['"]/.test(source), false);
});

test('the bundler can hand out what the entry module exports', () => {
  const files = { 'main.js': "import { two } from './two.js';\nexport function sum() { return two + 1; }\nexport const NAME = 'x';\n", 'two.js': 'export const two = 2;\n' };
  const code = bundle('main.js', (file) => files[file], { expose: 'lib' });
  const lib = new Function(`${code}\nreturn lib;`)();
  assert.equal(lib.sum(), 3);
  assert.equal(lib.NAME, 'x');
  assert.equal('two' in lib, false);
  // Без цієї настанови збирач, як і раніше, дає звичайний скрипт, який нічого назовні не віддає.
  assert.match(bundle('main.js', (file) => files[file]), /^\(function \(\) \{/);
  assert.throws(() => bundle('main.js', (file) => files[file], { expose: 'not a name' }), /expose/);
});

// Вторая повторна перевірка: адреса вигляду назва.pages.dev лишається доступною й після підключення домену,
// а правило Cloudflare про частоту запитів діє лише у власній зоні. Тож складений файл знає домен із налаштувань.
test('the built worker of a site with a domain of its own takes payments only at that domain', async () => {
  const worker = await loadWorker(buildInto({ ...PAID, domain: 'vidpovid.example' }));
  const foreign = await worker.fetch(new Request('https://vidpovid-banku.pages.dev/api/pay?invoiceId=test'), { ASSETS });
  assert.equal(foreign.status, 403);
  assert.deepEqual(await foreign.json(), { error: 'wrong_host' });
  assert.equal(foreign.headers.get('cache-control'), 'no-store');
  // За власною адресою функція відповідає як завжди: без токена банку оплата вимкнена.
  for (const host of ['vidpovid.example', 'www.vidpovid.example']) {
    const own = await worker.fetch(new Request(`https://${host}/api/pay?invoiceId=test`), { ASSETS });
    assert.equal(own.status, 503, host);
  }
  // Сторінок сайту це не стосується.
  const page = await worker.fetch(new Request('https://vidpovid-banku.pages.dev/paket/'), { ASSETS });
  assert.equal(await page.text(), 'asset /paket/');
});

