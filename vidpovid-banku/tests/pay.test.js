import { test } from 'node:test';
import assert from 'node:assert/strict';
import { CONFIG } from '../src/js/config.js';
import { handlePay, createLimiter, LOOKUP_LIMITS, MONO_API } from '../src/js/pay-server.js';
import { startPayment, confirmPayment, restoreByCode, pendingPayment, pendingPayments, payLink, unlockFromAddress, keyInAddress, PENDING_KEY } from '../src/js/pay.js';
import { loadUnlock, loadUnlockInfo, saveUnlock, keyDigest } from '../src/js/access.js';

const MONO_CONFIG = { ...CONFIG, mode: 'paid', pay: { provider: 'mono' } };
const ENV = { MONO_TOKEN: 'test-token' };

function memoryStorage(initial = {}) {
  const data = new Map(Object.entries(initial));
  return {
    data,
    getItem: (key) => (data.has(key) ? data.get(key) : null),
    setItem: (key, value) => { data.set(key, String(value)); },
    removeItem: (key) => { data.delete(key); },
  };
}

// Підставний банк: запам'ятовує запити й відповідає тим, що йому задали.
function fakeBank(reply) {
  const calls = [];
  const fetch = async (url, init = {}) => {
    calls.push({ url: String(url), method: init.method || 'GET', headers: init.headers || {}, body: init.body ? JSON.parse(init.body) : null });
    const { status = 200, json = {} } = typeof reply === 'function' ? reply(String(url), init) : reply;
    return new Response(JSON.stringify(json), { status, headers: { 'content-type': 'application/json' } });
  };
  return { fetch, calls };
}

function post(body, headers = {}) {
  return new Request('https://site.example/api/pay', { method: 'POST', headers: { 'content-type': 'application/json', ...headers }, body: JSON.stringify(body) });
}

function get(query) {
  return new Request(`https://site.example/api/pay${query}`);
}

// Годинник функції стоїть: 2 грудня 2026 року, полудень за Гринвічем.
const NOW = Date.parse('2026-12-02T12:00:00Z');

// Оплачений рахунок, який створив цей сайт: банк повертає наш номер замовлення (reference).
function paidInvoice(plan, amount, extra = {}) {
  return { invoiceId: 'inv1', status: 'success', amount, ccy: 980, finalAmount: amount, reference: `vb-${plan}-k3j9x0q2ab1c`, createdDate: '2026-12-02T11:50:00Z', modifiedDate: '2026-12-02T11:51:00Z', ...extra };
}

async function call(request, bank, overrides = {}) {
  // Кожен виклик у перевірках — окремий відвідувач: спільного ліку запитів у них немає, якщо перевірка не дасть свого.
  const response = await handlePay(request, { env: ENV, config: MONO_CONFIG, fetch: bank.fetch, now: NOW, limiter: createLimiter(), lookups: createLimiter(LOOKUP_LIMITS), ...overrides });
  return { status: response.status, json: await response.json(), headers: response.headers };
}

test('the bank brings the person back to the page the payment was started on, and only to a page of this site', async () => {
  const back = async (body) => {
    const bank = fakeBank({ json: { invoiceId: 'p2_1', pageUrl: 'https://pay.mbnk.biz/p2_1' } });
    const result = await call(post(body), bank);
    assert.equal(result.status, 200, JSON.stringify(body));
    return bank.calls[0].body.redirectUrl;
  };
  assert.equal(await back({ tier: 'letter', page: 'lyst' }), 'https://site.example/paket/lyst/');
  assert.equal(await back({ tier: 'package', page: 'lyst' }), 'https://site.example/paket/lyst/');
  assert.equal(await back({ tier: 'letter' }), 'https://site.example/paket/');
  // Адресу повернення складає сама функція: чужа адреса, шлях чи не рядок у запиті нічого не змінюють.
  for (const page of ['https://evil.example/', '//evil.example', '../', 'LYST', 'lyst/', '', 7, null, ['lyst'], { lyst: 1 }, '__proto__', 'constructor']) {
    assert.equal(await back({ tier: 'letter', page }), 'https://site.example/paket/', JSON.stringify(page));
  }
});

test('an invoice is created for the price from the settings, not from the browser', async () => {
  const bank = fakeBank({ json: { invoiceId: 'p2_9ZgpZVsl3', pageUrl: 'https://pay.mbnk.biz/p2_9ZgpZVsl3' } });
  const result = await call(post({ tier: 'package', amount: 1 }), bank);
  assert.equal(result.status, 200);
  assert.deepEqual(result.json, { invoiceId: 'p2_9ZgpZVsl3', pageUrl: 'https://pay.mbnk.biz/p2_9ZgpZVsl3' });
  assert.equal(bank.calls.length, 1);
  const sent = bank.calls[0];
  assert.equal(sent.url, `${MONO_API}/api/merchant/invoice/create`);
  assert.equal(sent.method, 'POST');
  assert.equal(sent.headers['X-Token'], 'test-token');
  assert.equal(sent.body.amount, 34900);
  assert.equal(sent.body.ccy, 980);
  assert.equal(sent.body.redirectUrl, 'https://site.example/paket/');
  assert.match(sent.body.merchantPaymInfo.reference, /^vb-package-[a-z0-9]{8,}$/);
  assert.equal(sent.body.merchantPaymInfo.destination, 'Сервіс «Відповідь банку»: пакет відповіді');
  assert.equal(result.headers.get('cache-control'), 'no-store');
});

test('the extended package costs its own price', async () => {
  const bank = fakeBank({ json: { invoiceId: 'a1', pageUrl: 'https://pay.mbnk.biz/a1' } });
  await call(post({ tier: 'extended' }), bank);
  assert.equal(bank.calls[0].body.amount, 69000);
  assert.equal(bank.calls[0].body.merchantPaymInfo.destination, 'Сервіс «Відповідь банку»: розширений пакет');
});

test('one explanation letter costs its own price', async () => {
  const bank = fakeBank({ json: { invoiceId: 'l1', pageUrl: 'https://pay.mbnk.biz/l1' } });
  const result = await call(post({ tier: 'letter' }), bank);
  assert.equal(result.status, 200);
  assert.equal(bank.calls[0].body.amount, 10000);
  assert.match(bank.calls[0].body.merchantPaymInfo.reference, /^vb-letter-[a-z0-9]{8,}$/);
  assert.equal(bank.calls[0].body.merchantPaymInfo.destination, 'Сервіс «Відповідь банку»: лист-пояснення');
});

// Банк, який знає оплачені рахунки (за їхнім номером) і створює нові.
function bankWith(invoices) {
  return fakeBank((url) => {
    if (url.includes('/invoice/status')) {
      const found = invoices[new URL(url).searchParams.get('invoiceId')];
      return found ? { json: found } : { status: 404, json: { errCode: 'NOT_FOUND' } };
    }
    return { json: { invoiceId: 'u1', pageUrl: 'https://pay.mbnk.biz/u1' } };
  });
}

test('the owner of the package pays only the difference for the extended package, after the first payment is checked', async () => {
  const bank = bankWith({ p1: paidInvoice('package', 34900) });
  const result = await call(post({ tier: 'package-extended', have: 'p1' }), bank);
  assert.equal(result.status, 200);
  assert.deepEqual(result.json, { invoiceId: 'u1', pageUrl: 'https://pay.mbnk.biz/u1' });
  // Спершу функція питає банк про перший платіж і лише потім створює рахунок на доплату.
  assert.deepEqual(bank.calls.map((item) => item.url.replace(MONO_API, '')), ['/api/merchant/invoice/status?invoiceId=p1', '/api/merchant/invoice/create']);
  assert.equal(bank.calls[1].body.amount, 34100);
  assert.match(bank.calls[1].body.merchantPaymInfo.reference, /^vb-package-extended-[a-z0-9]{8,}$/);
  assert.equal(bank.calls[1].body.merchantPaymInfo.destination, 'Сервіс «Відповідь банку»: доплата за розширений пакет');
});

test('the owner of the letter pays only the difference for either package', async () => {
  const bank = bankWith({ l1: paidInvoice('letter', 10000) });
  assert.equal((await call(post({ tier: 'letter-package', have: 'l1' }), bank)).status, 200);
  assert.equal(bank.calls[1].body.amount, 24900);
  assert.match(bank.calls[1].body.merchantPaymInfo.reference, /^vb-letter-package-[a-z0-9]{8,}$/);
  assert.equal(bank.calls[1].body.merchantPaymInfo.destination, 'Сервіс «Відповідь банку»: доплата за пакет відповіді');
  assert.equal((await call(post({ tier: 'letter-extended', have: 'l1' }), bank)).status, 200);
  assert.equal(bank.calls[3].body.amount, 59000);
  assert.equal(bank.calls[3].body.merchantPaymInfo.destination, 'Сервіс «Відповідь банку»: доплата за розширений пакет');
});

test('a difference paid earlier counts as the tier it opened: the next difference starts from it', async () => {
  const bank = bankWith({ u7: paidInvoice('letter-package', 24900) });
  assert.equal((await call(post({ tier: 'package-extended', have: 'u7' }), bank)).status, 200);
  assert.equal(bank.calls[1].body.amount, 34100);
});

test('nobody pays only the difference without a paid cheaper option', async () => {
  const refused = async (body, invoices = {}) => {
    const bank = bankWith(invoices);
    const result = await call(post(body), bank);
    // Рахунок на доплату не створюється.
    assert.equal(bank.calls.some((item) => item.url.endsWith('/invoice/create')), false, JSON.stringify(body));
    return [result.status, result.json];
  };
  const NEED = [409, { error: 'need_base' }];
  // Без номера першого платежу.
  assert.deepEqual(await refused({ tier: 'letter-package' }), NEED);
  assert.deepEqual(await refused({ tier: 'package-extended', have: '' }), NEED);
  // Номер є, але такого рахунку немає, він не оплачений, повернений, чужий або не того рівня.
  assert.deepEqual(await refused({ tier: 'letter-package', have: 'nope' }), NEED);
  assert.deepEqual(await refused({ tier: 'letter-package', have: 'l1' }, { l1: paidInvoice('letter', 10000, { status: 'created' }) }), NEED);
  assert.deepEqual(await refused({ tier: 'letter-package', have: 'l1' }, { l1: paidInvoice('letter', 10000, { status: 'reversed' }) }), NEED);
  assert.deepEqual(await refused({ tier: 'letter-package', have: 'l1' }, { l1: paidInvoice('letter', 10000, { finalAmount: 0 }) }), NEED);
  assert.deepEqual(await refused({ tier: 'letter-package', have: 'l1' }, { l1: { ...paidInvoice('letter', 10000), reference: 'shop-1' } }), NEED);
  assert.deepEqual(await refused({ tier: 'package-extended', have: 'l1' }, { l1: paidInvoice('letter', 10000) }), NEED);
  assert.deepEqual(await refused({ tier: 'letter-package', have: 'p1' }, { p1: paidInvoice('package', 34900) }), NEED);
  // Давність першого платежу доплаті не заважає: людина платила, і це головне.
  const bank = bankWith({ l1: paidInvoice('letter', 10000, { modifiedDate: '2026-01-10T10:00:00Z' }) });
  assert.equal((await call(post({ tier: 'letter-package', have: 'l1' }), bank)).status, 200);
  // Зламаний номер до банку не доходить.
  const broken = bankWith({});
  assert.equal((await call(post({ tier: 'letter-package', have: '../../etc' }), broken)).status, 400);
  assert.equal((await call(post({ tier: 'letter-package', have: 5 }), broken)).status, 400);
  assert.equal(broken.calls.length, 0);
  // Коли банк не відповів про перший платіж, людину просять спробувати пізніше, а не платити повну ціну.
  const down = fakeBank({ status: 500, json: {} });
  const later = await call(post({ tier: 'letter-package', have: 'l1' }), down);
  assert.equal(later.status, 502);
  assert.deepEqual(later.json, { error: 'bank_error' });
});

test('a purchase from scratch needs no proof, and a proof sent with it is not even looked at', async () => {
  const bank = bankWith({});
  assert.equal((await call(post({ tier: 'package', have: 'whatever' }), bank)).status, 200);
  assert.deepEqual(bank.calls.map((item) => item.url.replace(MONO_API, '')), ['/api/merchant/invoice/create']);
});

test('the invoice carries one line of goods, so that the bank can issue a fiscal receipt', async () => {
  const bank = fakeBank({ json: { invoiceId: 'p1', pageUrl: 'https://pay.mbnk.biz/p1' } });
  await call(post({ tier: 'package' }), bank);
  assert.deepEqual(bank.calls[0].body.merchantPaymInfo.basketOrder, [
    { name: 'Сервіс «Відповідь банку»: пакет відповіді', qty: 1, sum: 34900, total: 34900, unit: 'послуга', code: 'package' },
  ]);
  const upgrade = bankWith({ l1: paidInvoice('letter', 10000) });
  await call(post({ tier: 'letter-extended', have: 'l1' }), upgrade);
  assert.deepEqual(upgrade.calls[1].body.merchantPaymInfo.basketOrder, [
    { name: 'Сервіс «Відповідь банку»: доплата за розширений пакет', qty: 1, sum: 59000, total: 59000, unit: 'послуга', code: 'letter-extended' },
  ]);
  // Рахунок живе годину: неоплачені рахунки не накопичуються в кабінеті.
  assert.equal(bank.calls[0].body.validity, 3600);
});

test('answers of the function carry their own protective headers', async () => {
  // Файл _headers на відповіді функцій не діє, тому функція ставить заголовки сама.
  const bank = fakeBank({ json: paidInvoice('package', 34900) });
  for (const result of [await call(get('?invoiceId=p1'), bank), await call(get(''), bank), await call(new Request('https://site.example/api/pay', { method: 'PUT' }), bank)]) {
    assert.equal(result.headers.get('cache-control'), 'no-store');
    assert.equal(result.headers.get('x-content-type-options'), 'nosniff');
    assert.equal(result.headers.get('referrer-policy'), 'no-referrer');
    assert.equal(result.headers.get('content-type'), 'application/json; charset=utf-8');
  }
});

test('an unknown tier, a broken body and a foreign site are refused before the bank is called', async () => {
  const bank = fakeBank({ json: {} });
  assert.equal((await call(post({ tier: 'gold' }), bank)).status, 400);
  for (const tier of ['upgrade', 'extended-package', 'package-package', 'toString', '__proto__', '', 5, null]) {
    assert.equal((await call(post({ tier }), bank)).status, 400, String(tier));
  }
  assert.equal((await call(new Request('https://site.example/api/pay', { method: 'POST', body: '{oops' }), bank)).status, 400);
  assert.equal((await call(post({ tier: 'package' }, { origin: 'https://evil.example' }), bank)).status, 403);
  // Браузер сам позначає, звідки запит: чужий сайт видно й без заголовка origin.
  assert.equal((await call(post({ tier: 'package' }, { 'sec-fetch-site': 'cross-site' }), bank)).status, 403);
  assert.equal((await call(post({ tier: 'package' }, { 'sec-fetch-site': 'same-site' }), bank)).status, 403);
  assert.equal((await call(new Request('https://site.example/api/pay', { method: 'DELETE' }), bank)).status, 405);
  assert.equal(bank.calls.length, 0);
});

test('without a token or outside the paid mode the function says that payments are off', async () => {
  const bank = fakeBank({ json: {} });
  const noToken = await call(post({ tier: 'package' }), bank, { env: {} });
  assert.equal(noToken.status, 503);
  assert.deepEqual(noToken.json, { error: 'not_configured' });
  const prelaunch = await call(post({ tier: 'package' }), bank, { config: CONFIG });
  assert.equal(prelaunch.status, 503);
  assert.equal(bank.calls.length, 0);
});

test('a refusal or a strange answer of the bank becomes a clear error, the token never leaks', async () => {
  const refused = await call(post({ tier: 'package' }), fakeBank({ status: 403, json: { errCode: 'FORBIDDEN', errText: 'invalid token test-token' } }));
  assert.equal(refused.status, 502);
  assert.deepEqual(refused.json, { error: 'bank_error' });
  const strange = await call(post({ tier: 'package' }), fakeBank({ json: { invoiceId: 'x1' } }));
  assert.equal(strange.status, 502);
  const offline = await call(post({ tier: 'package' }), { fetch: async () => { throw new Error('offline'); } });
  assert.equal(offline.status, 502);
});

// Номер рахунку стає кодом оплати: за ним браузер потім питає про оплату, а ця функція приймає лише номери
// з латинських літер, цифр, дефіса й підкреслення. Рахунок з іншим номером людина оплатила б і не змогла б підтвердити.
test('an invoice whose number or address is not what the function can check later is not handed to the browser', async () => {
  const page = 'https://pay.mbnk.biz/p2_1';
  const answers = [
    { invoiceId: 'p2_1', pageUrl: [page] },
    { invoiceId: 'p2_1', pageUrl: { href: page } },
    { invoiceId: ['p2_1'], pageUrl: page },
    { invoiceId: '"><img src=x>', pageUrl: page },
    { invoiceId: 'p2 1', pageUrl: page },
    { invoiceId: 'x', pageUrl: page },
    { invoiceId: 'a'.repeat(65), pageUrl: page },
  ];
  for (const json of answers) {
    const result = await call(post({ tier: 'package' }), fakeBank({ json }));
    assert.equal(result.status, 502, JSON.stringify(json));
    assert.deepEqual(result.json, { error: 'bank_error' });
  }
  const usual = await call(post({ tier: 'package' }), fakeBank({ json: { invoiceId: 'p2_9ZgpZVsl3', pageUrl: page } }));
  assert.deepEqual([usual.status, usual.json], [200, { invoiceId: 'p2_9ZgpZVsl3', pageUrl: page }]);
});

test('a paid invoice opens the tier named in the order number this site gave it', async () => {
  const bank = fakeBank({ json: paidInvoice('package', 34900) });
  const result = await call(get('?invoiceId=p2_9ZgpZVsl3'), bank);
  assert.equal(result.status, 200);
  assert.deepEqual(result.json, { status: 'paid', tier: 'package' });
  assert.equal(bank.calls[0].url, `${MONO_API}/api/merchant/invoice/status?invoiceId=p2_9ZgpZVsl3`);
  assert.equal(bank.calls[0].headers['X-Token'], 'test-token');
  const extended = await call(get('?invoiceId=a1'), fakeBank({ json: paidInvoice('extended', 69000) }));
  assert.deepEqual(extended.json, { status: 'paid', tier: 'extended' });
  const letter = await call(get('?invoiceId=l1'), fakeBank({ json: paidInvoice('letter', 10000) }));
  assert.deepEqual(letter.json, { status: 'paid', tier: 'letter' });
});

test('a paid difference opens the tier it was paid up to', async () => {
  const paid = async (plan, amount) => (await call(get('?invoiceId=u9'), fakeBank({ json: paidInvoice(plan, amount) }))).json;
  assert.deepEqual(await paid('letter-package', 24900), { status: 'paid', tier: 'package' });
  assert.deepEqual(await paid('letter-extended', 59000), { status: 'paid', tier: 'extended' });
  assert.deepEqual(await paid('package-extended', 34100), { status: 'paid', tier: 'extended' });
});

test('a payment made before a change of prices stays valid', async () => {
  // Рівень береться з номера замовлення, який дав сайт, а не із суми: нова ціна не забирає вже оплачене.
  const otherPrices = { ...MONO_CONFIG, prices: { letter: 150, package: 399, extended: 790 } };
  const old = await call(get('?invoiceId=p1'), fakeBank({ json: paidInvoice('package', 34900) }), { config: otherPrices });
  assert.deepEqual(old.json, { status: 'paid', tier: 'package' });
});

test('only an invoice created by this site opens anything', async () => {
  const state = async (json) => (await call(get('?invoiceId=a1'), fakeBank({ json }))).json;
  // Чужий рахунок того самого торговця: інший сайт, банка, ручний рахунок із кабінету.
  assert.deepEqual(await state({ ...paidInvoice('package', 34900), reference: undefined }), { status: 'failed' });
  assert.deepEqual(await state({ ...paidInvoice('package', 34900), reference: '' }), { status: 'failed' });
  assert.deepEqual(await state({ ...paidInvoice('package', 34900), reference: 'shop-package-k3j9x0q2ab1c' }), { status: 'failed' });
  assert.deepEqual(await state({ ...paidInvoice('package', 34900), reference: 'vb-gold-k3j9x0q2ab1c' }), { status: 'failed' });
  assert.deepEqual(await state({ ...paidInvoice('package', 34900), reference: 'vb-extended-package-k3j9x0q2ab1c' }), { status: 'failed' });
  assert.deepEqual(await state({ ...paidInvoice('package', 34900), reference: 'vb-package-' }), { status: 'failed' });
  assert.deepEqual(await state({ ...paidInvoice('package', 34900), reference: 'xvb-package-k3j9x0q2ab1c' }), { status: 'failed' });
  assert.deepEqual(await state({ ...paidInvoice('package', 34900), reference: 5 }), { status: 'failed' });
});

test('an invoice that is not paid yet, failed, returned or paid in another currency opens nothing', async () => {
  const state = async (json, status = 200) => (await call(get('?invoiceId=a1'), fakeBank({ status, json }))).json;
  // Рахунок створено, але грошей банк ще не отримав: це не те саме, що «банк обробляє оплату».
  // Знахідка перевірки: людині, яка пішла з банку без оплати, сайт казав «Банк ще обробляє оплату».
  assert.deepEqual(await state(paidInvoice('package', 34900, { status: 'created' })), { status: 'unpaid' });
  assert.deepEqual(await state(paidInvoice('package', 34900, { status: 'processing' })), { status: 'pending' });
  assert.deepEqual(await state(paidInvoice('package', 34900, { status: 'hold' })), { status: 'pending' });
  assert.deepEqual(await state(paidInvoice('package', 34900, { status: 'failure' })), { status: 'failed' });
  assert.deepEqual(await state(paidInvoice('package', 34900, { status: 'expired' })), { status: 'failed' });
  assert.deepEqual(await state(paidInvoice('package', 34900, { ccy: 840 })), { status: 'failed' });
  // Гроші повернули повністю або частково: підсумкова сума менша за оплачену. Про повернення сайт каже окремо.
  assert.deepEqual(await state(paidInvoice('package', 34900, { status: 'reversed' })), { status: 'refunded' });
  assert.deepEqual(await state(paidInvoice('package', 34900, { finalAmount: 0 })), { status: 'refunded' });
  assert.deepEqual(await state(paidInvoice('package', 34900, { finalAmount: 10000 })), { status: 'refunded' });
  // Суми рядком читаються так само, як числом: «0» не стає оплатою.
  assert.deepEqual(await state(paidInvoice('package', 34900, { finalAmount: '0' })), { status: 'refunded' });
  assert.deepEqual(await state(paidInvoice('package', 34900, { finalAmount: '10000', amount: '34900' })), { status: 'refunded' });
  assert.deepEqual(await state(paidInvoice('package', 34900, { finalAmount: '34900', amount: '34900' })), { status: 'paid', tier: 'package' });
  assert.deepEqual(await state(paidInvoice('package', 34900, { finalAmount: null })), { status: 'paid', tier: 'package' });
  // Банк може й не прислати підсумкової суми: тоді досить статусу.
  assert.deepEqual(await state(paidInvoice('package', 34900, { finalAmount: undefined })), { status: 'paid', tier: 'package' });
  assert.deepEqual(await state({ errCode: 'NOT_FOUND' }, 404), { status: 'failed' });
  // Тимчасовий збій банку нічого не вирішує: браузер спитає ще раз.
  assert.deepEqual(await state({}, 500), { status: 'pending' });
  assert.deepEqual(await state({}, 429), { status: 'pending' });
});

test('a payment opens access on a new device for thirty days, and then the code is too old', async () => {
  const state = async (extra) => (await call(get('?invoiceId=a1'), fakeBank({ json: paidInvoice('package', 34900, extra) }))).json;
  assert.deepEqual(await state({ modifiedDate: '2026-11-03T12:00:00Z' }), { status: 'paid', tier: 'package' });
  assert.deepEqual(await state({ modifiedDate: '2026-11-02T11:59:00Z' }), { status: 'expired' });
  assert.deepEqual(await state({ modifiedDate: '2025-12-02T12:00:00Z' }), { status: 'expired' });
  // Немає дати зміни: рахуємо від дати створення. Немає жодної дати або вона нечитабельна: строк порахувати нема з чого, тож код працює.
  assert.deepEqual(await state({ modifiedDate: undefined, createdDate: '2026-10-01T10:00:00Z' }), { status: 'expired' });
  assert.deepEqual(await state({ modifiedDate: undefined, createdDate: undefined }), { status: 'paid', tier: 'package' });
  assert.deepEqual(await state({ modifiedDate: 'yesterday' }), { status: 'paid', tier: 'package' });
});

test('a malformed invoice id never reaches the bank', async () => {
  const bank = fakeBank({ json: {} });
  assert.equal((await call(get('?invoiceId=../../etc'), bank)).status, 400);
  assert.equal((await call(get(''), bank)).status, 400);
  assert.equal(bank.calls.length, 0);
});

// Знахідка другої повторної перевірки: адреса вигляду назва.pages.dev лишається доступною й після підключення
// власного домену, а правило Cloudflare про частоту запитів створюється для власної зони. Через адресу pages.dev
// його можна було б обійти, тож оплата відповідає лише на адресі, названій у налаштуваннях.
function postAt(host, body) {
  return new Request(`https://${host}/api/pay`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
}

test('once the site has a domain of its own, payments answer only at that domain', async () => {
  const bank = fakeBank({ json: { invoiceId: 'p2_9ZgpZVsl3', pageUrl: 'https://pay.mbnk.biz/p2_9ZgpZVsl3' } });
  const config = { ...MONO_CONFIG, domain: 'Vidpovid.example' };
  for (const host of ['vidpovid.example', 'www.vidpovid.example']) {
    assert.equal((await call(postAt(host, { tier: 'package' }), bank, { config })).status, 200, host);
    assert.equal((await call(new Request(`https://${host}/api/pay?invoiceId=p2_1`), bank, { config })).status, 200, host);
  }
  // Банк повертає людину на ту саму власну адресу.
  assert.equal(bank.calls[0].body.redirectUrl, 'https://vidpovid.example/paket/');
  assert.equal(bank.calls.length, 4);
  for (const host of ['vidpovid-banku.pages.dev', 'a1b2c3d4.vidpovid-banku.pages.dev', 'shop.vidpovid.example', 'evil-vidpovid.example', 'vidpovid.example.evil.test']) {
    const created = await call(postAt(host, { tier: 'package' }), bank, { config });
    assert.equal(created.status, 403, host);
    assert.deepEqual(created.json, { error: 'wrong_host' });
    assert.equal(created.headers.get('cache-control'), 'no-store');
    const checked = await call(new Request(`https://${host}/api/pay?invoiceId=p2_1`), bank, { config });
    assert.equal(checked.status, 403, host);
    assert.deepEqual(checked.json, { error: 'wrong_host' });
    // І будь-який інший метод там отримує ту саму відмову.
    assert.equal((await call(new Request(`https://${host}/api/pay`, { method: 'PUT' }), bank, { config })).status, 403, host);
  }
  // До банку такі запити не доходять.
  assert.equal(bank.calls.length, 4);
});

test('a domain written with www in the settings serves the address without www as well', async () => {
  const bank = fakeBank({ json: { invoiceId: 'p2_9ZgpZVsl3', pageUrl: 'https://pay.mbnk.biz/p2_9ZgpZVsl3' } });
  const config = { ...MONO_CONFIG, domain: 'www.vidpovid.example' };
  for (const host of ['vidpovid.example', 'www.vidpovid.example']) {
    assert.equal((await call(postAt(host, { tier: 'package' }), bank, { config })).status, 200, host);
  }
  assert.equal((await call(postAt('www.www.vidpovid.example', { tier: 'package' }), bank, { config })).status, 403);
  assert.equal((await call(postAt('vidpovid-banku.pages.dev', { tier: 'package' }), bank, { config })).status, 403);
});

test('while the site has no domain of its own, payments answer at the address the site is opened at', async () => {
  const bank = fakeBank({ json: { invoiceId: 'p2_9ZgpZVsl3', pageUrl: 'https://pay.mbnk.biz/p2_9ZgpZVsl3' } });
  assert.equal(MONO_CONFIG.domain, '');
  const served = await call(postAt('vidpovid-banku.pages.dev', { tier: 'package' }), bank);
  assert.equal(served.status, 200);
  assert.equal(bank.calls[0].body.redirectUrl, 'https://vidpovid-banku.pages.dev/paket/');
});

// Репетиція оплати й перевірка сайту перед викладанням ідуть на своєму комп'ютері: там домену бути не може.
test('on the own computer payments answer whatever domain the settings name', async () => {
  const bank = fakeBank({ json: { invoiceId: 'p2_9ZgpZVsl3', pageUrl: 'https://pay.mbnk.biz/p2_9ZgpZVsl3' } });
  const config = { ...MONO_CONFIG, domain: 'vidpovid.example' };
  for (const host of ['127.0.0.1:8788', 'localhost:8788', '[::1]:8788']) {
    const request = new Request(`http://${host}/api/pay`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ tier: 'package' }) });
    assert.equal((await call(request, bank, { config })).status, 200, host);
  }
  // Адреса, що лише схожа на місцеву, місцевою не є.
  for (const host of ['127.0.0.1.evil.test', 'localhost.evil.test', '127.0.0.2']) {
    assert.equal((await call(postAt(host, { tier: 'package' }), bank, { config })).status, 403, host);
  }
});

// ---------- У браузері ----------

function siteFetch(handler) {
  return async (url, init = {}) => handler(String(url), init);
}

test('the browser asks for an invoice, remembers it and gets the address of the payment page', async () => {
  const storage = memoryStorage();
  const seen = [];
  const fetch = siteFetch(async (url, init) => {
    seen.push({ url, method: init.method, body: JSON.parse(init.body) });
    return new Response(JSON.stringify({ invoiceId: 'p2_1', pageUrl: 'https://pay.mbnk.biz/p2_1' }), { status: 200 });
  });
  const result = await startPayment('package', { fetch, storage, endpoint: '/api/pay' });
  assert.deepEqual(result, { pageUrl: 'https://pay.mbnk.biz/p2_1' });
  assert.deepEqual(seen, [{ url: '/api/pay', method: 'POST', body: { tier: 'package' } }]);
  assert.deepEqual(pendingPayment(storage), { invoiceId: 'p2_1', tier: 'package' });
});

test('a payment started on the page of the letter alone says so, and nothing else is sent as the page', async () => {
  const seen = [];
  const fetch = siteFetch(async (url, init) => {
    seen.push(JSON.parse(init.body));
    return new Response(JSON.stringify({ invoiceId: `p2_${seen.length}`, pageUrl: `https://pay.mbnk.biz/p2_${seen.length}` }), { status: 200 });
  });
  await startPayment('letter', { fetch, storage: memoryStorage(), endpoint: '/api/pay', page: 'lyst' });
  await startPayment('letter', { fetch, storage: memoryStorage(), endpoint: '/api/pay', page: '' });
  await startPayment('letter', { fetch, storage: memoryStorage(), endpoint: '/api/pay', page: 'https://evil.example/' });
  assert.deepEqual(seen, [{ tier: 'letter', page: 'lyst' }, { tier: 'letter' }, { tier: 'letter' }]);
});

test('a payment page outside https is not trusted', async () => {
  const fetch = siteFetch(async () => new Response(JSON.stringify({ invoiceId: 'p2_1', pageUrl: 'javascript:alert(1)' }), { status: 200 }));
  await assert.rejects(startPayment('package', { fetch, storage: memoryStorage(), endpoint: '/api/pay' }), /payment/);
});

// Браузер перевіряє відповідь сервера так само суворо: адреса має бути рядком, а номер рахунку таким,
// за яким потім можна спитати про оплату.
test('an answer with an address that is not a plain string or with a strange invoice number is not trusted', async () => {
  const page = 'https://pay.mbnk.biz/p2_1';
  const answers = [
    { invoiceId: 'p2_1', pageUrl: [page] },
    { invoiceId: 'p2_1', pageUrl: { href: page } },
    { invoiceId: 'p2_1', pageUrl: ` ${page}` },
    { invoiceId: '"><img src=x>', pageUrl: page },
    { invoiceId: 'p2 1', pageUrl: page },
    { invoiceId: 'x', pageUrl: page },
    { invoiceId: 'a'.repeat(65), pageUrl: page },
  ];
  for (const json of answers) {
    const storage = memoryStorage();
    const fetch = siteFetch(async () => new Response(JSON.stringify(json), { status: 200 }));
    await assert.rejects(startPayment('package', { fetch, storage, endpoint: '/api/pay' }), /payment: answer/, JSON.stringify(json));
    assert.equal(pendingPayment(storage), null, JSON.stringify(json));
  }
});

test('a failed start leaves nothing behind', async () => {
  const storage = memoryStorage();
  const fetch = siteFetch(async () => new Response(JSON.stringify({ error: 'bank_error' }), { status: 502 }));
  await assert.rejects(startPayment('package', { fetch, storage, endpoint: '/api/pay' }), /payment/);
  assert.equal(pendingPayment(storage), null);
  await assert.rejects(startPayment('package', { fetch: async () => { throw new Error('offline'); }, storage, endpoint: '/api/pay' }), /payment/);
});

test('after the return from the bank a paid invoice opens the package and is forgotten', async () => {
  const storage = memoryStorage({ [PENDING_KEY]: JSON.stringify({ invoiceId: 'p2_1', tier: 'package' }) });
  const seen = [];
  const fetch = siteFetch(async (url) => {
    seen.push(url);
    return new Response(JSON.stringify({ status: 'paid', tier: 'package' }), { status: 200 });
  });
  assert.deepEqual(await confirmPayment({ fetch, storage, endpoint: '/api/pay' }), { status: 'paid', tier: 'package' });
  assert.deepEqual(seen, ['/api/pay?invoiceId=p2_1']);
  assert.equal(loadUnlock(storage), 'package');
  // Номер оплаченого рахунку лишається кодом оплати: за ним купівлю можна відкрити в іншому браузері.
  assert.deepEqual(loadUnlockInfo(storage), { tier: 'package', code: 'p2_1' });
  assert.equal(pendingPayment(storage), null);
});

test('a refusal to take the difference without a proved first payment has its own name', async () => {
  const storage = memoryStorage();
  const fetch = siteFetch(async () => new Response(JSON.stringify({ error: 'need_base' }), { status: 409 }));
  await assert.rejects(startPayment('letter-package', { fetch, storage, endpoint: '/api/pay' }), (error) => error.code === 'base');
  assert.equal(pendingPayment(storage), null);
});

test('a payment code opens the purchase in another browser', async () => {
  const storage = memoryStorage();
  const seen = [];
  const answer = (json) => siteFetch(async (url) => {
    seen.push(url);
    return new Response(JSON.stringify(json), { status: 200 });
  });
  assert.deepEqual(await restoreByCode('  p2_9ZgpZVsl3 ', { fetch: answer({ status: 'paid', tier: 'package' }), storage, endpoint: '/api/pay' }), { status: 'paid', tier: 'package' });
  assert.deepEqual(seen, ['/api/pay?invoiceId=p2_9ZgpZVsl3']);
  assert.deepEqual(loadUnlockInfo(storage), { tier: 'package', code: 'p2_9ZgpZVsl3' });
  // Код дешевшої покупки не знижує вже відкритого й не підміняє його код.
  assert.deepEqual(await restoreByCode('l1', { fetch: answer({ status: 'paid', tier: 'letter' }), storage, endpoint: '/api/pay' }), { status: 'paid', tier: 'package' });
  assert.deepEqual(loadUnlockInfo(storage), { tier: 'package', code: 'p2_9ZgpZVsl3' });
});

test('a payment code that is old, unknown, unpaid or mistyped opens nothing and says why', async () => {
  const answer = (json, status = 200) => siteFetch(async () => new Response(JSON.stringify(json), { status }));
  const tried = async (code, fetch) => {
    const storage = memoryStorage();
    const result = await restoreByCode(code, { fetch, storage, endpoint: '/api/pay' });
    assert.equal(loadUnlock(storage), null);
    return result;
  };
  assert.deepEqual(await tried('p1', answer({ status: 'expired' })), { status: 'expired' });
  assert.deepEqual(await tried('p1', answer({ status: 'failed' })), { status: 'failed' });
  assert.deepEqual(await tried('p1', answer({ status: 'pending' })), { status: 'pending' });
  assert.deepEqual(await tried('p1', answer({ status: 'paid', tier: 'gold' })), { status: 'failed' });
  assert.deepEqual(await tried('p1', answer({ error: 'not_configured' }, 503)), { status: 'error' });
  // Відповідь із помилкою сервера не є відповіддю про оплату, що б у ній не стояло.
  assert.deepEqual(await tried('p1', answer({ status: 'failed' }, 500)), { status: 'error' });
  assert.deepEqual(await tried('p1', async () => { throw new Error('offline'); }), { status: 'error' });
  // Те, що не схоже на код, до сервера не йде.
  const never = async () => { throw new Error('must not be called'); };
  assert.deepEqual(await tried('', never), { status: 'failed' });
  assert.deepEqual(await tried('два слова', never), { status: 'failed' });
  assert.deepEqual(await tried('../../etc', never), { status: 'failed' });
});

test('a payment of the difference is remembered as an upgrade and opens the extended package', async () => {
  const storage = memoryStorage();
  saveUnlock(storage, 'package', { code: 'p1' });
  const seen = [];
  const fetch = siteFetch(async (url, init) => {
    seen.push(init.method === 'POST' ? JSON.parse(init.body) : url);
    return init.method === 'POST'
      ? new Response(JSON.stringify({ invoiceId: 'u1', pageUrl: 'https://pay.mbnk.biz/u1' }), { status: 200 })
      : new Response(JSON.stringify({ status: 'paid', tier: 'extended' }), { status: 200 });
  });
  assert.deepEqual(await startPayment('package-extended', { fetch, storage, endpoint: '/api/pay' }), { pageUrl: 'https://pay.mbnk.biz/u1' });
  assert.deepEqual(pendingPayment(storage), { invoiceId: 'u1', tier: 'package-extended' });
  assert.equal(loadUnlock(storage), 'package');
  assert.deepEqual(await confirmPayment({ fetch, storage, endpoint: '/api/pay' }), { status: 'paid', tier: 'extended' });
  // Разом із доплатою браузер називає номер першого платежу: сервер перевіряє його в банку.
  assert.deepEqual(seen, [{ tier: 'package-extended', have: 'p1' }, '/api/pay?invoiceId=u1']);
  assert.equal(loadUnlock(storage), 'extended');
  // Тепер кодом оплати є номер доплати: саме він відкриває розширений пакет.
  assert.deepEqual(loadUnlockInfo(storage), { tier: 'extended', code: 'u1' });
  assert.equal(pendingPayment(storage), null);
});

test('a paid letter opens the letter, and a later top-up opens the package', async () => {
  const storage = memoryStorage({ [PENDING_KEY]: JSON.stringify({ invoiceId: 'l1', tier: 'letter' }) });
  const answer = (tier) => siteFetch(async () => new Response(JSON.stringify({ status: 'paid', tier }), { status: 200 }));
  assert.deepEqual(await confirmPayment({ fetch: answer('letter'), storage, endpoint: '/api/pay' }), { status: 'paid', tier: 'letter' });
  assert.equal(loadUnlock(storage), 'letter');
  storage.setItem(PENDING_KEY, JSON.stringify({ invoiceId: 'u2', tier: 'letter-package' }));
  assert.deepEqual(pendingPayment(storage), { invoiceId: 'u2', tier: 'letter-package' });
  assert.deepEqual(await confirmPayment({ fetch: answer('package'), storage, endpoint: '/api/pay' }), { status: 'paid', tier: 'package' });
  assert.equal(loadUnlock(storage), 'package');
});

test('a pending invoice is kept for the next check, a failed one is dropped', async () => {
  const storage = memoryStorage({ [PENDING_KEY]: JSON.stringify({ invoiceId: 'p2_1', tier: 'package' }) });
  const answer = (json, status = 200) => siteFetch(async () => new Response(JSON.stringify(json), { status }));
  assert.deepEqual(await confirmPayment({ fetch: answer({ status: 'pending' }), storage, endpoint: '/api/pay' }), { status: 'pending' });
  assert.deepEqual(pendingPayment(storage), { invoiceId: 'p2_1', tier: 'package' });
  assert.deepEqual(await confirmPayment({ fetch: async () => { throw new Error('offline'); }, storage, endpoint: '/api/pay' }), { status: 'pending' });
  assert.deepEqual(pendingPayment(storage), { invoiceId: 'p2_1', tier: 'package' });
  assert.deepEqual(await confirmPayment({ fetch: answer({ status: 'failed' }), storage, endpoint: '/api/pay' }), { status: 'failed' });
  assert.equal(pendingPayment(storage), null);
  assert.equal(loadUnlock(storage), null);
});

test('without a remembered invoice there is nothing to confirm', async () => {
  const fetch = async () => { throw new Error('must not be called'); };
  assert.deepEqual(await confirmPayment({ fetch, storage: memoryStorage(), endpoint: '/api/pay' }), { status: 'none' });
  assert.equal(pendingPayment(memoryStorage({ [PENDING_KEY]: '{oops' })), null);
  assert.equal(pendingPayment(memoryStorage({ [PENDING_KEY]: '{"invoiceId":5}' })), null);
  assert.equal(pendingPayment(memoryStorage({ [PENDING_KEY]: '{"invoiceId":"p2_1","tier":"gold"}' })), null);
  assert.equal(pendingPayment(memoryStorage({ [PENDING_KEY]: '{"invoiceId":"p2_1","tier":"upgrade"}' })), null);
  assert.equal(pendingPayment(memoryStorage({ [PENDING_KEY]: '{"invoiceId":"p2_1","tier":"extended-letter"}' })), null);
});

test('the server may not claim a tier the browser did not ask to pay for', async () => {
  const storage = memoryStorage({ [PENDING_KEY]: JSON.stringify({ invoiceId: 'p2_1', tier: 'package' }) });
  const fetch = siteFetch(async () => new Response(JSON.stringify({ status: 'paid', tier: 'gold' }), { status: 200 }));
  assert.deepEqual(await confirmPayment({ fetch, storage, endpoint: '/api/pay' }), { status: 'failed' });
  assert.equal(loadUnlock(storage), null);
});

test('a permanent payment link is taken from the settings', () => {
  const links = { letter: 'https://pay.example.com/l', package: 'https://pay.example.com/a', extended: 'https://pay.example.com/b', 'letter-package': 'https://pay.example.com/lp', 'package-extended': 'https://pay.example.com/c' };
  const config = { ...CONFIG, pay: { provider: 'link', links } };
  assert.equal(payLink('letter', config), 'https://pay.example.com/l');
  assert.equal(payLink('package', config), 'https://pay.example.com/a');
  assert.equal(payLink('extended', config), 'https://pay.example.com/b');
  assert.equal(payLink('letter-package', config), 'https://pay.example.com/lp');
  assert.equal(payLink('package-extended', config), 'https://pay.example.com/c');
  assert.equal(payLink('letter-extended', config), '');
  assert.equal(payLink('package', CONFIG), '');
  assert.equal(payLink('package-extended', CONFIG), '');
  assert.equal(payLink('package', { ...CONFIG, pay: { provider: 'mono' } }), '');
  assert.equal(payLink('constructor', config), '');
});

test('a key in the return address opens the tier and is reported once', async () => {
  const storage = memoryStorage();
  const hashes = { letter: [await keyDigest('secret-zero-0001')], package: [await keyDigest('secret-one-00002')], extended: [] };
  // Ключ стоїть після знака #: ця частина адреси не йде на сервер і не лишається в його журналах.
  assert.equal(await unlockFromAddress({ search: '', hash: '#k=secret-zero-0001' }, hashes, storage), 'letter');
  assert.equal(loadUnlock(storage), 'letter');
  assert.equal(await unlockFromAddress({ search: '', hash: '#k=secret-one-00002' }, hashes, storage), 'package');
  assert.equal(loadUnlock(storage), 'package');
  // Ключ дешевшого рівня не знижує вже відкритий: повертається рівень, що діє.
  assert.equal(await unlockFromAddress({ search: '', hash: '#k=secret-zero-0001' }, hashes, storage), 'package');
  assert.equal(await unlockFromAddress({ search: '', hash: '#k=wrong' }, hashes, memoryStorage()), null);
  assert.equal(await unlockFromAddress({ search: '', hash: '' }, hashes, memoryStorage()), null);
  assert.equal(await unlockFromAddress({ search: '?utm_source=x', hash: '#upgrade' }, hashes, memoryStorage()), null);
  // Платіжна сторінка могла повернути людину за старим зразком, із ключем після знака питання: так теж працює.
  assert.equal(await unlockFromAddress({ search: '?k=secret-one-00002', hash: '' }, hashes, memoryStorage()), 'package');
  assert.equal(await unlockFromAddress({ search: '?utm_source=x&k=secret-zero-0001', hash: '#upgrade' }, hashes, memoryStorage()), 'letter');
});

test('the address tells whether it carries a key at all', () => {
  assert.equal(keyInAddress({ search: '', hash: '#k=abc' }), 'abc');
  assert.equal(keyInAddress({ search: '?k=abc', hash: '' }), 'abc');
  assert.equal(keyInAddress({ search: '?k=old', hash: '#k=new' }), 'new');
  assert.equal(keyInAddress({ search: '', hash: '#k=a%20b' }), 'a b');
  assert.equal(keyInAddress({ search: '?utm_source=x', hash: '#upgrade' }), '');
  assert.equal(keyInAddress({ search: '', hash: '#k=' }), '');
  // Зіпсований запис ключа не ламає сторінку: це просто ключ, який не підійде.
  assert.doesNotThrow(() => keyInAddress({ search: '', hash: '#k=%E0%A4%A' }));
});

test('a body far larger than a request for an invoice can be is refused before it is read as data', async () => {
  const bank = fakeBank({ json: { invoiceId: 'p2_9ZgpZVsl3', pageUrl: 'https://pay.mbnk.biz/p2_9ZgpZVsl3' } });
  // Справжній запит — це кілька десятків знаків: {"tier":"letter-extended","have":"..."}.
  const huge = await call(post({ tier: 'package', padding: 'x'.repeat(5000) }), bank);
  assert.equal(huge.status, 413);
  assert.deepEqual(huge.json, { error: 'too_large' });
  // Коли розмір названо в заголовку, тіло навіть не читається.
  const declared = await call(post({ tier: 'package' }, { 'content-length': '900000' }), bank);
  assert.equal(declared.status, 413);
  assert.equal(bank.calls.length, 0);
  // Звичайний запит із доплатою в межу вкладається.
  const usual = await call(post({ tier: 'package' }), bank);
  assert.equal(usual.status, 200);
});

test('an invoice that waits for the money or was refunded is no proof for paying only the difference', async () => {
  for (const extra of [{ status: 'created' }, { status: 'reversed' }, { finalAmount: 0 }]) {
    const bank = fakeBank({ json: paidInvoice('letter', 10000, extra) });
    const result = await call(post({ tier: 'letter-package', have: 'inv1' }), bank);
    assert.equal(result.status, 409, JSON.stringify(extra));
    assert.deepEqual(result.json, { error: 'need_base' });
    assert.equal(bank.calls.length, 1); // рахунку на доплату не створено
  }
});

// Знахідка перевірки: тіло запиту читалося цілком і лише потім мірялося.
test('a body that grows past the limit is dropped while it is still being read', async () => {
  const bank = fakeBank({ json: { invoiceId: 'p2_9ZgpZVsl3', pageUrl: 'https://pay.mbnk.biz/p2_9ZgpZVsl3' } });
  let pulled = 0;
  const chunk = new TextEncoder().encode('x'.repeat(600));
  const body = new ReadableStream({
    pull(controller) {
      pulled += 1;
      if (pulled > 50) controller.close();
      else controller.enqueue(chunk);
    },
  }, { highWaterMark: 0 });
  const request = new Request('https://site.example/api/pay', { method: 'POST', headers: { 'content-type': 'application/json' }, body, duplex: 'half' });
  const result = await call(request, bank);
  assert.equal(result.status, 413);
  assert.deepEqual(result.json, { error: 'too_large' });
  // 30 кілобайтів ніхто не дочитував: читання зупинилося, щойно межу перейдено.
  assert.ok(pulled <= 4, `chunks read: ${pulled}`);
  assert.equal(bank.calls.length, 0);
});

// Знахідка перевірки: адресу банку міняла одна змінна середовища. Забута після репетиції, вона відкривала б усе «оплаченим».
test('the address of the bank changes only in a rehearsal that is switched on explicitly', async () => {
  const bank = fakeBank({ json: { invoiceId: 'p2_9ZgpZVsl3', pageUrl: 'https://pay.mbnk.biz/p2_9ZgpZVsl3' } });
  await call(post({ tier: 'package' }), bank, { env: { ...ENV, MONO_API: 'http://127.0.0.1:9' } });
  assert.equal(bank.calls[0].url, `${MONO_API}/api/merchant/invoice/create`);
  await call(post({ tier: 'package' }), bank, { env: { ...ENV, MONO_API: 'http://127.0.0.1:9', MONO_REHEARSAL: '1' } });
  assert.equal(bank.calls[1].url, 'http://127.0.0.1:9/api/merchant/invoice/create');
  // Сам прапорець без адреси нічого не міняє.
  await call(post({ tier: 'package' }), bank, { env: { ...ENV, MONO_REHEARSAL: '1' } });
  assert.equal(bank.calls[2].url, `${MONO_API}/api/merchant/invoice/create`);
});

// Знахідка перевірки: 300 запитів поспіль створювали 300 рахунків у банку.
test('too many invoices in a minute from one address are refused before the bank is called', async () => {
  const bank = fakeBank({ json: { invoiceId: 'p2_9ZgpZVsl3', pageUrl: 'https://pay.mbnk.biz/p2_9ZgpZVsl3' } });
  const limiter = createLimiter();
  const from = (ip, now) => call(post({ tier: 'package' }, { 'cf-connecting-ip': ip }), bank, { limiter, now });
  for (let i = 0; i < 6; i += 1) assert.equal((await from('203.0.113.7', NOW + i * 1000)).status, 200, `request ${i + 1}`);
  const refused = await from('203.0.113.7', NOW + 7000);
  assert.equal(refused.status, 429);
  assert.deepEqual(refused.json, { error: 'too_many' });
  assert.equal(refused.headers.get('retry-after'), '60');
  assert.equal(bank.calls.length, 6);
  // Інша адреса платить як звичайно, а за хвилину й ця знову може.
  assert.equal((await from('203.0.113.8', NOW + 8000)).status, 200);
  assert.equal((await from('203.0.113.7', NOW + 61000)).status, 200);
  // Перевірка рахунку під цю межу не підпадає: за нею людина повертається з банку.
  for (let i = 0; i < 30; i += 1) {
    const checked = await call(new Request('https://site.example/api/pay?invoiceId=a1', { headers: { 'cf-connecting-ip': '203.0.113.7' } }), fakeBank({ json: paidInvoice('package', 34900) }), { limiter, now: NOW + 62000 });
    assert.equal(checked.status, 200);
  }
});

test('all addresses together cannot create more than a set number of invoices in a minute', async () => {
  const bank = fakeBank({ json: { invoiceId: 'p2_9ZgpZVsl3', pageUrl: 'https://pay.mbnk.biz/p2_9ZgpZVsl3' } });
  const limiter = createLimiter();
  let refusedAt = 0;
  for (let i = 1; i <= 400 && !refusedAt; i += 1) {
    const result = await call(post({ tier: 'package' }, { 'cf-connecting-ip': `198.51.${Math.floor(i / 200)}.${i % 200}` }), bank, { limiter, now: NOW + i });
    if (result.status === 429) refusedAt = i;
  }
  // Знахідка другої повторної перевірки: за межі 60 десяти адрес вистачало, щоб хвилину ніхто не міг заплатити.
  // Межа лишається запобіжником від потоку рахунків у банку, але тепер вона уп'ятеро вища.
  assert.equal(refusedAt, 301);
  assert.equal(bank.calls.length, 300);
  // Без адреси відвідувача (так буває лише на локальному стенді) діє сама загальна межа.
  const local = createLimiter();
  for (let i = 0; i < 10; i += 1) assert.equal((await call(post({ tier: 'package' }), bank, { limiter: local, now: NOW })).status, 200);
  // Запит, який і так не дійшов би до банку, місця в ліку не займає.
  const bad = await call(post({ tier: 'gold' }, { 'cf-connecting-ip': '198.51.100.200' }), bank, { limiter: createLimiter(), now: NOW });
  assert.equal(bad.status, 400);
});

// Знахідка другої повторної перевірки: 15 адрес однієї мережі IPv6 /64 по 6 запитів вичерпували загальну межу.
// Мережу /64 зазвичай має один абонент, і адрес у ній скільки завгодно, тож лік ведеться за мережею, а не за адресою.
test('addresses of one IPv6 network share one count of invoices, however they are written', async () => {
  const bank = fakeBank({ json: { invoiceId: 'p2_9ZgpZVsl3', pageUrl: 'https://pay.mbnk.biz/p2_9ZgpZVsl3' } });
  const limiter = createLimiter();
  const from = (ip) => call(post({ tier: 'package' }, { 'cf-connecting-ip': ip }), bank, { limiter, now: NOW });
  const same = ['2001:db8:1:2::1', '2001:db8:1:2::2', '2001:DB8:1:2:aaaa:bbbb:cccc:dddd', '2001:0db8:0001:0002:0000:0000:0000:0009', '2001:db8:1:2:ffff:ffff:ffff:ffff', '2001:db8:1:2:0:1::'];
  for (const ip of same) assert.equal((await from(ip)).status, 200, ip);
  assert.equal((await from('2001:db8:1:2::77')).status, 429);
  assert.equal(bank.calls.length, 6);
  // Сусідня мережа й адреса IPv4 мають власний лік.
  assert.equal((await from('2001:db8:1:3::1')).status, 200);
  assert.equal((await from('203.0.113.7')).status, 200);
  // Скорочення «::» стоїть і на початку адреси, і посередині: мережу визначають перші чотири групи після розгортання.
  const short = createLimiter();
  const local = (ip) => call(post({ tier: 'package' }, { 'cf-connecting-ip': ip }), bank, { limiter: short, now: NOW });
  for (const ip of ['::1', '::2', '0:0:0:0:5::', '::ffff:1:2:3', '0::9', '::']) assert.equal((await local(ip)).status, 200, ip);
  assert.equal((await local('::abcd')).status, 429);
  assert.equal((await local('0:0:0:1::1')).status, 200);
});

test('an IPv4 address written inside an IPv6 one is counted as that IPv4 address', async () => {
  const bank = fakeBank({ json: { invoiceId: 'p2_9ZgpZVsl3', pageUrl: 'https://pay.mbnk.biz/p2_9ZgpZVsl3' } });
  const limiter = createLimiter();
  const from = (ip) => call(post({ tier: 'package' }, { 'cf-connecting-ip': ip }), bank, { limiter, now: NOW });
  for (const ip of ['203.0.113.9', '::ffff:203.0.113.9', '::FFFF:203.0.113.9', '::ffff:cb00:7109', '0:0:0:0:0:ffff:cb00:7109', '203.0.113.9']) assert.equal((await from(ip)).status, 200, ip);
  assert.equal((await from('::ffff:203.0.113.9')).status, 429);
  assert.equal((await from('203.0.113.9')).status, 429);
  // Інша адреса IPv4 у такому записі має свій лік.
  assert.equal((await from('::ffff:203.0.113.10')).status, 200);
});

test('an address that is not an address is still counted, by its own text', async () => {
  const bank = fakeBank({ json: { invoiceId: 'p2_9ZgpZVsl3', pageUrl: 'https://pay.mbnk.biz/p2_9ZgpZVsl3' } });
  const limiter = createLimiter();
  const from = (ip) => call(post({ tier: 'package' }, { 'cf-connecting-ip': ip }), bank, { limiter, now: NOW });
  for (const odd of ['1:2:3', 'zz::1', '1::2::3', '2001:db8:1:2:3:4:5:6:7', '12345::1']) {
    for (let i = 0; i < 6; i += 1) assert.equal((await from(odd)).status, 200, odd);
    assert.equal((await from(odd)).status, 429, odd);
  }
});

// Знахідка другої повторної перевірки: перевірку рахунку ніщо не обмежувало, а кожна така перевірка йде в банк із токеном.
test('too many checks of an invoice in a minute from one address are refused before the bank is called', async () => {
  const bank = fakeBank({ json: paidInvoice('package', 34900) });
  const lookups = createLimiter(LOOKUP_LIMITS);
  const limiter = createLimiter();
  const check = (ip, now) => call(new Request('https://site.example/api/pay?invoiceId=a1', { headers: { 'cf-connecting-ip': ip } }), bank, { lookups, limiter, now });
  for (let i = 0; i < 60; i += 1) assert.equal((await check('203.0.113.7', NOW + i)).status, 200, `check ${i + 1}`);
  const refused = await check('203.0.113.7', NOW + 100);
  assert.equal(refused.status, 429);
  assert.deepEqual(refused.json, { error: 'too_many' });
  assert.equal(refused.headers.get('retry-after'), '60');
  assert.equal(refused.headers.get('cache-control'), 'no-store');
  assert.equal(bank.calls.length, 60);
  // Інша адреса перевіряє як звичайно, а за хвилину й ця знову може.
  assert.equal((await check('203.0.113.8', NOW + 200)).status, 200);
  assert.equal((await check('203.0.113.7', NOW + 61000)).status, 200);
  // Перевірки не займають місця в ліку рахунків: після них людина все ще може створити рахунок.
  const created = await call(post({ tier: 'package' }, { 'cf-connecting-ip': '203.0.113.7' }), fakeBank({ json: { invoiceId: 'p2_1', pageUrl: 'https://pay.mbnk.biz/p2_1' } }), { lookups, limiter, now: NOW + 300 });
  assert.equal(created.status, 200);
  // Запит із хибним номером рахунку до банку не йде й місця в ліку не займає.
  const quiet = createLimiter(LOOKUP_LIMITS);
  for (let i = 0; i < 70; i += 1) {
    const bad = await call(new Request('https://site.example/api/pay?invoiceId=!', { headers: { 'cf-connecting-ip': '203.0.113.9' } }), bank, { lookups: quiet, now: NOW });
    assert.equal(bad.status, 400);
  }
  assert.equal((await call(new Request('https://site.example/api/pay?invoiceId=a1', { headers: { 'cf-connecting-ip': '203.0.113.9' } }), bank, { lookups: quiet, now: NOW })).status, 200);
});

test('the checks of invoices have limits of their own, wider than the limits for new invoices', () => {
  assert.deepEqual(LOOKUP_LIMITS, { perAddress: 60, total: 600 });
  const lookups = createLimiter(LOOKUP_LIMITS);
  let allowed = 0;
  for (let i = 0; i < 700; i += 1) if (lookups.allow(`198.51.${Math.floor(i / 200)}.${i % 200}`, NOW)) allowed += 1;
  assert.equal(allowed, 600);
});

// ---------- Кілька рахунків у браузері ----------
// Знахідка перевірки: людина пішла до банку, не заплатила, повернулася й натиснула «Оплатити» ще раз.
// Новий рахунок затирав перший; якщо перший потім оплачували, сайт цього вже не бачив.

const PAGE = (id) => `https://pay.mbnk.biz/${id}`;
const waiting = (...items) => memoryStorage({ [PENDING_KEY]: JSON.stringify(items.map(([invoiceId, tier]) => ({ invoiceId, tier, pageUrl: PAGE(invoiceId) }))) });

// Сайт із підставною серверною функцією: states каже, що відповісти про кожен рахунок; нові рахунки нумеруються.
function fakeSite(states = {}) {
  const seen = [];
  let created = 0;
  const fetch = async (url, init = {}) => {
    const method = init.method || 'GET';
    seen.push(`${method} ${url}`);
    if (method === 'POST') {
      created += 1;
      const invoiceId = `new${created}`;
      return new Response(JSON.stringify({ invoiceId, pageUrl: PAGE(invoiceId) }), { status: 200 });
    }
    const invoiceId = new URL(url, 'https://site.example').searchParams.get('invoiceId');
    const answer = states[invoiceId];
    if (answer === 'offline') throw new Error('offline');
    return new Response(JSON.stringify(typeof answer === 'string' ? { status: answer } : answer), { status: 200 });
  };
  return { fetch, seen };
}

test('the browser remembers the page of the bank together with the invoice', async () => {
  const storage = memoryStorage();
  const site = fakeSite();
  await startPayment('package', { fetch: site.fetch, storage, endpoint: '/api/pay' });
  assert.deepEqual(pendingPayments(storage), [{ invoiceId: 'new1', tier: 'package', pageUrl: PAGE('new1') }]);
  // Запис старого вигляду (один рахунок, без адреси) читається так само, а дивна адреса не береться на віру.
  assert.deepEqual(pendingPayments(memoryStorage({ [PENDING_KEY]: '{"invoiceId":"p2_1","tier":"package"}' })), [{ invoiceId: 'p2_1', tier: 'package', pageUrl: '' }]);
  assert.deepEqual(pendingPayments(memoryStorage({ [PENDING_KEY]: '[{"invoiceId":"p2_1","tier":"package","pageUrl":"javascript:alert(1)"},{"invoiceId":"p2_1","tier":"letter"},null,5,{"invoiceId":"x","tier":"gold"}]' })), [{ invoiceId: 'p2_1', tier: 'package', pageUrl: '' }]);
  assert.deepEqual(pendingPayments(memoryStorage()), []);
});

test('a second press for the same purchase returns to the invoice that still waits for the money', async () => {
  const storage = waiting(['p2_1', 'package']);
  const site = fakeSite({ p2_1: 'unpaid' });
  assert.deepEqual(await startPayment('package', { fetch: site.fetch, storage, endpoint: '/api/pay' }), { pageUrl: PAGE('p2_1') });
  // Нового рахунку не створено: серверну функцію спитали лише про перший.
  assert.deepEqual(site.seen, ['GET /api/pay?invoiceId=p2_1']);
  assert.deepEqual(pendingPayments(storage), [{ invoiceId: 'p2_1', tier: 'package', pageUrl: PAGE('p2_1') }]);
});

test('no second invoice is created while the bank is processing the first one', async () => {
  const storage = waiting(['p2_1', 'package']);
  const site = fakeSite({ p2_1: 'pending' });
  await assert.rejects(startPayment('package', { fetch: site.fetch, storage, endpoint: '/api/pay' }), (error) => error.code === 'busy');
  assert.deepEqual(site.seen, ['GET /api/pay?invoiceId=p2_1']);
  assert.equal(pendingPayments(storage).length, 1);
  // Про перший рахунок спитати не вдалося: другого теж не створюємо, щоб не взяти гроші двічі.
  const offline = fakeSite({ p2_1: 'offline' });
  await assert.rejects(startPayment('package', { fetch: offline.fetch, storage, endpoint: '/api/pay' }), (error) => error.code === 'network');
  assert.deepEqual(offline.seen, ['GET /api/pay?invoiceId=p2_1']);
});

test('a second press finds the first invoice paid and opens the purchase instead of charging again', async () => {
  const storage = waiting(['p2_1', 'package']);
  const site = fakeSite({ p2_1: { status: 'paid', tier: 'package' } });
  assert.deepEqual(await startPayment('package', { fetch: site.fetch, storage, endpoint: '/api/pay' }), { paid: true, tier: 'package' });
  assert.deepEqual(site.seen, ['GET /api/pay?invoiceId=p2_1']);
  assert.deepEqual(loadUnlockInfo(storage), { tier: 'package', code: 'p2_1' });
  assert.deepEqual(pendingPayments(storage), []);
});

test('after a failed or expired invoice a second press starts a new one', async () => {
  for (const state of ['failed', 'expired', 'refunded']) {
    const storage = waiting(['p2_1', 'package']);
    const site = fakeSite({ p2_1: state });
    assert.deepEqual(await startPayment('package', { fetch: site.fetch, storage, endpoint: '/api/pay' }), { pageUrl: PAGE('new1') }, state);
    assert.deepEqual(site.seen, ['GET /api/pay?invoiceId=p2_1', 'POST /api/pay'], state);
    assert.deepEqual(pendingPayments(storage), [{ invoiceId: 'new1', tier: 'package', pageUrl: PAGE('new1') }], state);
  }
});

test('an invoice for another purchase is remembered beside the first, and both are checked after the return', async () => {
  const storage = waiting(['p2_1', 'letter']);
  const site = fakeSite({ p2_1: { status: 'paid', tier: 'letter' }, new1: 'unpaid' });
  await startPayment('package', { fetch: site.fetch, storage, endpoint: '/api/pay' });
  // Про рахунок за іншу покупку перед створенням нового не питаємо: він лишається в пам'яті поруч.
  assert.deepEqual(site.seen, ['POST /api/pay']);
  assert.deepEqual(pendingPayments(storage).map((item) => item.invoiceId), ['new1', 'p2_1']);

  // Людина заплатила за першим рахунком (він лишився відкритим в іншій вкладці): сайт це бачить.
  assert.deepEqual(await confirmPayment({ fetch: site.fetch, storage, endpoint: '/api/pay' }), { status: 'paid', tier: 'letter' });
  assert.deepEqual(loadUnlockInfo(storage), { tier: 'letter', code: 'p2_1' });
  // Рахунок за дорожчу покупку ще може бути оплачено: його пам'ятаємо далі.
  assert.deepEqual(pendingPayments(storage).map((item) => item.invoiceId), ['new1']);
});

test('after a payment the invoices that could add nothing are forgotten', async () => {
  const storage = waiting(['a2', 'package'], ['a1', 'letter'], ['a3', 'letter-package']);
  const site = fakeSite({ a2: { status: 'paid', tier: 'package' }, a1: 'unpaid', a3: 'unpaid' });
  assert.deepEqual(await confirmPayment({ fetch: site.fetch, storage, endpoint: '/api/pay' }), { status: 'paid', tier: 'package' });
  assert.deepEqual(pendingPayments(storage), []);
  // А рахунок, який банк саме обробляє, лишається: треба дізнатися, чим він скінчився.
  const busy = waiting(['a2', 'package'], ['a1', 'letter']);
  const other = fakeSite({ a2: { status: 'paid', tier: 'package' }, a1: 'pending' });
  assert.deepEqual(await confirmPayment({ fetch: other.fetch, storage: busy, endpoint: '/api/pay' }), { status: 'paid', tier: 'package' });
  assert.deepEqual(pendingPayments(busy).map((item) => item.invoiceId), ['a1']);
});

test('an invoice that still waits for the money is reported as not paid, with the page to return to', async () => {
  const storage = waiting(['p2_1', 'package']);
  assert.deepEqual(await confirmPayment({ fetch: fakeSite({ p2_1: 'unpaid' }).fetch, storage, endpoint: '/api/pay' }), { status: 'unpaid', pageUrl: PAGE('p2_1') });
  assert.equal(pendingPayments(storage).length, 1);
  assert.equal(loadUnlock(storage), null);

  // Один рахунок банк обробляє, другий чекає: головне, що оплата в дорозі.
  const two = waiting(['b2', 'package'], ['b1', 'letter']);
  assert.deepEqual(await confirmPayment({ fetch: fakeSite({ b2: 'unpaid', b1: 'pending' }).fetch, storage: two, endpoint: '/api/pay' }), { status: 'pending' });
  assert.equal(pendingPayments(two).length, 2);

  // Один рахунок закрито відмовою, другий чекає: відмову забуваємо, про другий кажемо.
  const mixed = waiting(['c2', 'package'], ['c1', 'letter']);
  assert.deepEqual(await confirmPayment({ fetch: fakeSite({ c2: 'failed', c1: 'unpaid' }).fetch, storage: mixed, endpoint: '/api/pay' }), { status: 'unpaid', pageUrl: PAGE('c1') });
  assert.deepEqual(pendingPayments(mixed).map((item) => item.invoiceId), ['c1']);
});

test('at most five invoices are remembered, the newest first', async () => {
  const storage = waiting(['o1', 'letter'], ['o2', 'package'], ['o3', 'extended'], ['o4', 'letter-package'], ['o5', 'letter-extended']);
  await startPayment('package-extended', { fetch: fakeSite().fetch, storage, endpoint: '/api/pay' });
  assert.deepEqual(pendingPayments(storage).map((item) => item.invoiceId), ['new1', 'o1', 'o2', 'o3', 'o4']);
});

test('a code of an invoice that was never paid or was refunded says so', async () => {
  const answer = (json) => siteFetch(async () => new Response(JSON.stringify(json), { status: 200 }));
  const storage = memoryStorage();
  assert.deepEqual(await restoreByCode('p1', { fetch: answer({ status: 'unpaid' }), storage, endpoint: '/api/pay' }), { status: 'failed' });
  assert.deepEqual(await restoreByCode('p1', { fetch: answer({ status: 'refunded' }), storage, endpoint: '/api/pay' }), { status: 'refunded' });
  assert.equal(loadUnlock(storage), null);
});

test('a refusal for too many invoices has its own name', async () => {
  const storage = memoryStorage();
  const fetch = siteFetch(async () => new Response(JSON.stringify({ error: 'too_many' }), { status: 429 }));
  await assert.rejects(startPayment('package', { fetch, storage, endpoint: '/api/pay' }), (error) => error.code === 'limit');
  assert.deepEqual(pendingPayments(storage), []);
});

// Знахідка другої повторної перевірки: правило Cloudflare відповідає на зайві запити сторінкою HTML з кодом 429.
// Сайт читав це як «банк ще обробляє оплату» або «перевірте інтернет», хоча людині треба просто зачекати хвилину.
const tooMany = () => new Response('<!doctype html><title>Too many requests</title>', { status: 429, headers: { 'content-type': 'text/html' } });

test('a refusal for too many checks is told apart from a bank that is still working', async () => {
  const storage = waiting(['p2_1', 'package']);
  assert.deepEqual(await confirmPayment({ fetch: siteFetch(async () => tooMany()), storage, endpoint: '/api/pay' }), { status: 'limit' });
  // Рахунок лишається в пам'яті: про нього ще нічого не відомо.
  assert.deepEqual(pendingPayments(storage).map((item) => item.invoiceId), ['p2_1']);
  // Те саме каже й відповідь самої функції сайту: вона повертає JSON з тим самим кодом.
  const own = siteFetch(async () => new Response(JSON.stringify({ error: 'too_many' }), { status: 429 }));
  assert.deepEqual(await confirmPayment({ fetch: own, storage, endpoint: '/api/pay' }), { status: 'limit' });
  // Оплачений рахунок важить більше за відмову щодо іншого.
  const two = waiting(['p2_2', 'package'], ['p2_1', 'letter']);
  const mixed = siteFetch(async (url) => (url.includes('p2_2') ? tooMany() : new Response(JSON.stringify({ status: 'paid', tier: 'letter' }), { status: 200 })));
  assert.deepEqual(await confirmPayment({ fetch: mixed, storage: two, endpoint: '/api/pay' }), { status: 'paid', tier: 'letter' });
  assert.deepEqual(pendingPayments(two).map((item) => item.invoiceId), ['p2_2']);
});

test('a code of payment that could not be checked for too many requests says so', async () => {
  const storage = memoryStorage();
  assert.deepEqual(await restoreByCode('p1', { fetch: siteFetch(async () => tooMany()), storage, endpoint: '/api/pay' }), { status: 'limit' });
  assert.equal(loadUnlock(storage), null);
});

test('a new invoice is not created while the earlier one could not be checked for too many requests', async () => {
  const storage = waiting(['p2_1', 'package']);
  const seen = [];
  const fetch = siteFetch(async (url, init) => { seen.push(`${init.method || 'GET'} ${url}`); return tooMany(); });
  await assert.rejects(startPayment('package', { fetch, storage, endpoint: '/api/pay' }), (error) => error.code === 'limit');
  assert.deepEqual(seen, ['GET /api/pay?invoiceId=p2_1']);
  assert.deepEqual(pendingPayments(storage).map((item) => item.invoiceId), ['p2_1']);
});

// Сайт відкрито не за власною адресою (наприклад, за адресою назва.pages.dev): оплата там не відповідає.
// Людині треба сказати саме це, а не «сервер не відповів» чи «банк ще обробляє оплату».
const wrongHost = () => new Response(JSON.stringify({ error: 'wrong_host' }), { status: 403 });

test('a refusal to take payments at a foreign address has its own name', async () => {
  const storage = memoryStorage();
  await assert.rejects(startPayment('package', { fetch: siteFetch(async () => wrongHost()), storage, endpoint: '/api/pay' }), (error) => error.code === 'host');
  assert.deepEqual(pendingPayments(storage), []);
  // Інша відмова з тим самим кодом (чужий сайт, сторінка захисту Cloudflare) лишається помилкою сервера.
  const forbidden = siteFetch(async () => new Response(JSON.stringify({ error: 'forbidden' }), { status: 403 }));
  await assert.rejects(startPayment('package', { fetch: forbidden, storage, endpoint: '/api/pay' }), (error) => error.code === 'server');
  const page = siteFetch(async () => new Response('<!doctype html><title>Forbidden</title>', { status: 403 }));
  await assert.rejects(startPayment('package', { fetch: page, storage, endpoint: '/api/pay' }), (error) => error.code === 'server');
});

test('a check of an invoice at a foreign address says so and keeps the invoice', async () => {
  const storage = waiting(['p2_1', 'package']);
  assert.deepEqual(await confirmPayment({ fetch: siteFetch(async () => wrongHost()), storage, endpoint: '/api/pay' }), { status: 'host' });
  assert.deepEqual(pendingPayments(storage).map((item) => item.invoiceId), ['p2_1']);
  // Нового рахунку за таких умов сайт теж не просить.
  const seen = [];
  const fetch = siteFetch(async (url, init) => { seen.push(`${init.method || 'GET'} ${url}`); return wrongHost(); });
  await assert.rejects(startPayment('package', { fetch, storage, endpoint: '/api/pay' }), (error) => error.code === 'host');
  assert.deepEqual(seen, ['GET /api/pay?invoiceId=p2_1']);
  assert.deepEqual(pendingPayments(storage).map((item) => item.invoiceId), ['p2_1']);
});

test('a code of payment entered at a foreign address is not called wrong', async () => {
  const storage = memoryStorage();
  assert.deepEqual(await restoreByCode('p1', { fetch: siteFetch(async () => wrongHost()), storage, endpoint: '/api/pay' }), { status: 'host' });
  assert.equal(loadUnlock(storage), null);
  // Інша відмова з кодом 403 лишається «не вдалося перевірити».
  const forbidden = siteFetch(async () => new Response(JSON.stringify({ error: 'forbidden' }), { status: 403 }));
  assert.deepEqual(await restoreByCode('p1', { fetch: forbidden, storage, endpoint: '/api/pay' }), { status: 'error' });
});

// Знахідка другої повторної перевірки: рахунок на пакет, покинутий до купівлі листа, сайт кликав оплатити повністю:
// 349 грн замість доплати 249. А коли такий рахунок спливав, сайт казав «оплата не пройшла» над уже оплаченим листом.
test('an unpaid invoice for the full price is not offered again once a cheaper purchase is paid', async () => {
  const storage = waiting(['p2_9', 'package']);
  saveUnlock(storage, 'letter', { code: 'p2_8' });
  // Про рахунок сайт пам'ятає (його ще можуть оплатити з відкритої вкладки банку), але повертатися до нього не кличе.
  assert.deepEqual(await confirmPayment({ fetch: fakeSite({ p2_9: 'unpaid' }).fetch, storage, endpoint: '/api/pay' }), { status: 'none' });
  assert.deepEqual(pendingPayments(storage).map((item) => item.invoiceId), ['p2_9']);
  // Якщо за ним усе ж заплатили, пакет відкривається.
  assert.deepEqual(await confirmPayment({ fetch: fakeSite({ p2_9: { status: 'paid', tier: 'package' } }).fetch, storage, endpoint: '/api/pay' }), { status: 'paid', tier: 'package' });
  assert.deepEqual(pendingPayments(storage), []);

  // Рахунок сплив: про невдалу оплату сайт не каже, бо платити за ним людина вже й не мала.
  const expired = waiting(['p2_9', 'package']);
  saveUnlock(expired, 'letter', { code: 'p2_8' });
  assert.deepEqual(await confirmPayment({ fetch: fakeSite({ p2_9: 'expired' }).fetch, storage: expired, endpoint: '/api/pay' }), { status: 'none' });
  assert.deepEqual(pendingPayments(expired), []);

  // Те саме, коли лист оплачено щойно: наступна перевірка до повного рахунку вже не кличе.
  const both = waiting(['p2_9', 'package'], ['p2_8', 'letter']);
  assert.deepEqual(await confirmPayment({ fetch: fakeSite({ p2_9: 'unpaid', p2_8: { status: 'paid', tier: 'letter' } }).fetch, storage: both, endpoint: '/api/pay' }), { status: 'paid', tier: 'letter' });
  assert.deepEqual(await confirmPayment({ fetch: fakeSite({ p2_9: 'unpaid' }).fetch, storage: both, endpoint: '/api/pay' }), { status: 'none' });

  // Доплата від оплаченого рівня лишається звичайним рахунком: до неї можна повернутися, а її невдача є невдалою оплатою.
  const upgrade = waiting(['p2_7', 'letter-package']);
  saveUnlock(upgrade, 'letter', { code: 'p2_8' });
  assert.deepEqual(await confirmPayment({ fetch: fakeSite({ p2_7: 'unpaid' }).fetch, storage: upgrade, endpoint: '/api/pay' }), { status: 'unpaid', pageUrl: PAGE('p2_7') });
  assert.deepEqual(await confirmPayment({ fetch: fakeSite({ p2_7: 'failed' }).fetch, storage: upgrade, endpoint: '/api/pay' }), { status: 'failed' });
  // Доплата від нижчого рівня, ніж уже оплачено, теж застаріла: правильна ціна тепер інша.
  const old = waiting(['p2_6', 'letter-extended']);
  saveUnlock(old, 'package', { code: 'p2_5' });
  assert.deepEqual(await confirmPayment({ fetch: fakeSite({ p2_6: 'unpaid' }).fetch, storage: old, endpoint: '/api/pay' }), { status: 'none' });
});
