import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import http from 'node:http';
import { createSiteServer, parseHeadersFile } from '../tools/serve.mjs';

function makeSite() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'vb-serve-'));
  const put = (file, content) => {
    fs.mkdirSync(path.dirname(path.join(dir, file)), { recursive: true });
    fs.writeFileSync(path.join(dir, file), content);
  };
  put('index.html', '<h1>home</h1>');
  put('rozbir/index.html', '<h1>rozbir</h1>');
  put('404.html', '<h1>not found</h1>');
  put('assets/app.123.js', 'console.log(1)');
  put('assets/app.123.css', 'body{}');
  put('favicon.svg', '<svg xmlns="http://www.w3.org/2000/svg"/>');
  put('_headers', "/*\n  Content-Security-Policy: default-src 'self'\n  X-Frame-Options: DENY\n\n/assets/*\n  Cache-Control: public, max-age=31536000, immutable\n");
  fs.writeFileSync(path.join(dir, '..', 'secret.txt'), 'outside');
  return dir;
}

async function withServer(options, run) {
  const server = createSiteServer(options);
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const base = `http://127.0.0.1:${server.address().port}`;
  try {
    await run(base);
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
}

test('the headers file is read into rules', () => {
  const rules = parseHeadersFile("/*\n  A: one\n  B: two: three\n\n/assets/*\n  C: four\n");
  assert.deepEqual(rules, [
    { pattern: '/*', headers: [['A', 'one'], ['B', 'two: three']] },
    { pattern: '/assets/*', headers: [['C', 'four']] },
  ]);
});

test('pages, folders and files are served with the right type', async () => {
  await withServer({ dir: makeSite() }, async (base) => {
    let response = await fetch(`${base}/`);
    assert.equal(response.status, 200);
    assert.equal(response.headers.get('content-type'), 'text/html; charset=utf-8');
    assert.equal(await response.text(), '<h1>home</h1>');

    response = await fetch(`${base}/rozbir/`);
    assert.equal(await response.text(), '<h1>rozbir</h1>');

    response = await fetch(`${base}/assets/app.123.js`);
    assert.equal(response.headers.get('content-type'), 'text/javascript; charset=utf-8');

    response = await fetch(`${base}/assets/app.123.css`);
    assert.equal(response.headers.get('content-type'), 'text/css; charset=utf-8');

    response = await fetch(`${base}/favicon.svg`);
    assert.equal(response.headers.get('content-type'), 'image/svg+xml');
  });
});

test('a folder address without the final slash is redirected, as the hosting does', async () => {
  await withServer({ dir: makeSite() }, async (base) => {
    const response = await fetch(`${base}/rozbir?k=abc`, { redirect: 'manual' });
    assert.equal(response.status, 308);
    assert.equal(response.headers.get('location'), '/rozbir/?k=abc');
  });
});

test('an unknown address gets the not-found page with the 404 status', async () => {
  await withServer({ dir: makeSite() }, async (base) => {
    const response = await fetch(`${base}/nema/takoi/`);
    assert.equal(response.status, 404);
    assert.equal(await response.text(), '<h1>not found</h1>');
  });
});

test('files outside the site folder are never served', async () => {
  const dir = makeSite();
  await withServer({ dir }, async (base) => {
    for (const address of ['/../secret.txt', '/%2e%2e/secret.txt', '/..%2fsecret.txt', '/assets/../../secret.txt']) {
      const response = await fetch(`${base}${address}`);
      assert.equal(response.status, 404, address);
      assert.notEqual(await response.text(), 'outside');
    }
    const headers = await fetch(`${base}/_headers`);
    assert.equal(headers.status, 404);
    // Службові файли хостингу (серверна функція та її маршрути) теж не віддаються як сторінки.
    for (const name of ['_worker.js', '_routes.json']) {
      fs.writeFileSync(path.join(dir, name), 'service file');
      assert.equal((await fetch(`${base}/${name}`)).status, 404, name);
    }
    // Та сама адреса, записана кодами символів, веде до того самого файлу: її теж не віддаємо.
    for (const address of ['/%5Fworker.js', '/%5froutes.json', '/%5Fheaders', '/_worker%2Ejs', '/%5F%77orker.js']) {
      const response = await fetch(`${base}${address}`);
      assert.equal(response.status, 404, address);
      assert.notEqual(await response.text(), 'service file', address);
    }

    // Те саме без «допомоги» клієнта, який сам прибирає крапки з адреси.
    const raw = await new Promise((resolve, reject) => {
      const { hostname, port } = new URL(base);
      http.get({ hostname, port, path: '/assets/../../secret.txt' }, (response) => {
        let body = '';
        response.on('data', (chunk) => { body += chunk; });
        response.on('end', () => resolve({ status: response.statusCode, body }));
      }).on('error', reject);
    });
    assert.equal(raw.status, 404);
    assert.notEqual(raw.body, 'outside');
  });
});

test('rules from the headers file are applied by address', async () => {
  await withServer({ dir: makeSite() }, async (base) => {
    const page = await fetch(`${base}/rozbir/`);
    assert.equal(page.headers.get('content-security-policy'), "default-src 'self'");
    assert.equal(page.headers.get('x-frame-options'), 'DENY');
    assert.equal(page.headers.get('cache-control'), 'no-cache');

    const asset = await fetch(`${base}/assets/app.123.js`);
    assert.equal(asset.headers.get('cache-control'), 'public, max-age=31536000, immutable');
    assert.equal(asset.headers.get('x-frame-options'), 'DENY');
  });
});

test('the payment address is handed to the server function with the request as the hosting gives it', async () => {
  const seen = [];
  const api = async (request) => {
    seen.push({ method: request.method, url: request.url, origin: request.headers.get('origin'), body: request.method === 'POST' ? await request.json() : null });
    return new Response(JSON.stringify({ ok: true }), { status: 201, headers: { 'content-type': 'application/json', 'cache-control': 'no-store' } });
  };
  await withServer({ dir: makeSite(), api }, async (base) => {
    const response = await fetch(`${base}/api/pay`, { method: 'POST', headers: { 'content-type': 'application/json', origin: base }, body: JSON.stringify({ tier: 'package' }) });
    assert.equal(response.status, 201);
    assert.deepEqual(await response.json(), { ok: true });
    assert.equal(response.headers.get('cache-control'), 'no-store');

    await fetch(`${base}/api/pay?invoiceId=abc`);
    assert.deepEqual(seen, [
      { method: 'POST', url: `${base}/api/pay`, origin: base, body: { tier: 'package' } },
      { method: 'GET', url: `${base}/api/pay?invoiceId=abc`, origin: null, body: null },
    ]);
  });
});

test('without a server function the payment address does not exist', async () => {
  await withServer({ dir: makeSite() }, async (base) => {
    const response = await fetch(`${base}/api/pay`, { method: 'POST', body: '{}' });
    assert.equal(response.status, 404);
  });
});
