import { test } from 'node:test';
import assert from 'node:assert/strict';
import { CONFIG } from '../src/js/config.js';
import {
  validateConfig, featureTier, canUse, sha256Hex, matchKey, keyDigest, normalizeKey,
  loadUnlock, loadUnlockInfo, saveUnlock, clearUnlock, priceLabel, UNLOCK_KEY,
} from '../src/js/access.js';
import { TIERS, PLANS, findPlan, plansFrom, planPrice } from '../src/js/plans.js';

function memoryStorage(initial = {}) {
  const data = new Map(Object.entries(initial));
  return {
    data,
    getItem: (key) => (data.has(key) ? data.get(key) : null),
    setItem: (key, value) => { data.set(key, String(value)); },
    removeItem: (key) => { data.delete(key); },
  };
}

const ABC_HASH = 'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad';

const LINKS = {
  letter: 'https://pay.example.com/l',
  package: 'https://pay.example.com/a',
  extended: 'https://pay.example.com/b',
  'letter-package': 'https://pay.example.com/lp',
  'letter-extended': 'https://pay.example.com/le',
  'package-extended': 'https://pay.example.com/c',
};
const MONO = { pay: { provider: 'mono' }, keyHashes: { letter: [], package: [], extended: [] } };

function paidConfig(overrides = {}) {
  return {
    ...CONFIG,
    mode: 'paid',
    domain: 'example.com',
    contact: { email: 'help@example.com', telegram: '' },
    seller: { name: 'ФОП Приклад Іван Іванович', taxId: '1234567890', address: 'м. Київ' },
    pay: { provider: 'link', links: LINKS },
    keyHashes: { letter: [ABC_HASH.replace(/^ba/, 'cd')], package: [ABC_HASH], extended: [ABC_HASH.replace(/^ba/, 'ab')] },
    ...overrides,
  };
}

test('the shipped settings are valid and safe: the service starts in the test mode', () => {
  assert.deepEqual(validateConfig(CONFIG), []);
  assert.equal(CONFIG.mode, 'prelaunch');
  assert.deepEqual(CONFIG.prices, { letter: 100, package: 349, extended: 690 });
  assert.equal(CONFIG.brand, 'Відповідь банку');
});

test('a complete paid setup is valid', () => {
  assert.deepEqual(validateConfig(paidConfig()), []);
});

test('the paid mode is refused without the seller, a contact, payment links and keys', () => {
  const problems = validateConfig(paidConfig({
    seller: { name: '', taxId: '', address: '' },
    contact: { email: '', telegram: '' },
    pay: { provider: 'link', links: { package: '', extended: 'http://pay.example.com/b' } },
    keyHashes: { package: [], extended: ['short'] },
  }));
  assert.deepEqual(problems, [
    'seller.name: для платного режима нужно имя продавца (ФОП)',
    'seller.taxId: для платного режима нужен РНОКПП продавца',
    'seller.address: для платного режима нужен адрес регистрации продавца (его требует закон об электронной коммерции)',
    'contact.email: для платного режима нужен адрес для обращений',
    'pay.links.letter: нужна ссылка на оплату, которая начинается с https://',
    'pay.links.package: нужна ссылка на оплату, которая начинается с https://',
    'pay.links.extended: нужна ссылка на оплату, которая начинается с https://',
    "pay.links['letter-package']: нужна ссылка на доплату, которая начинается с https://",
    "pay.links['letter-extended']: нужна ссылка на доплату, которая начинается с https://",
    "pay.links['package-extended']: нужна ссылка на доплату, которая начинается с https://",
    'keyHashes.letter: нужен хотя бы один ключ (SHA-256, 64 шестнадцатеричных знака)',
    'keyHashes.package: нужен хотя бы один ключ (SHA-256, 64 шестнадцатеричных знака)',
    'keyHashes.extended: нужен хотя бы один ключ (SHA-256, 64 шестнадцатеричных знака)',
  ]);
});

test('settings of the paid mode without the list of links are reported, not crashed on', () => {
  const problems = validateConfig(paidConfig({ pay: { provider: 'link' }, keyHashes: undefined }));
  assert.equal(problems.length, 9);
  assert.equal(problems[0], 'pay.links.letter: нужна ссылка на оплату, которая начинается с https://');
  assert.equal(problems[8], 'keyHashes.extended: нужен хотя бы один ключ (SHA-256, 64 шестнадцатеричных знака)');
});

test('one missing link of a top-up is named on its own', () => {
  const problems = validateConfig(paidConfig({ pay: { provider: 'link', links: { ...LINKS, 'letter-extended': '' } } }));
  assert.deepEqual(problems, ["pay.links['letter-extended']: нужна ссылка на доплату, которая начинается с https://"]);
});

test('payment through the bank API needs no links and keys in the settings', () => {
  assert.deepEqual(validateConfig(paidConfig(MONO)), []);
});

test('wrong basic settings are named', () => {
  assert.deepEqual(validateConfig({ ...CONFIG, mode: 'free' }), ['mode: допустимы prelaunch, paid или open']);
  assert.deepEqual(validateConfig({ ...CONFIG, prices: { letter: 100, package: 0, extended: 690 } }), ['prices.package: цена должна быть целым числом больше нуля']);
  assert.deepEqual(validateConfig({ ...CONFIG, prices: { letter: 100, package: 349, extended: 300 } }), ['prices.extended: расширенный пакет должен стоить больше обычного']);
  assert.deepEqual(validateConfig({ ...CONFIG, prices: { package: 349, extended: 690 } }), ['prices.letter: цена должна быть целым числом больше нуля']);
  assert.deepEqual(validateConfig({ ...CONFIG, prices: { letter: 99.5, package: 349, extended: 690 } }), ['prices.letter: цена должна быть целым числом больше нуля']);
  assert.deepEqual(validateConfig({ ...CONFIG, prices: { letter: 349, package: 349, extended: 690 } }), ['prices.package: пакет должен стоить больше, чем одно письмо']);
  assert.deepEqual(validateConfig({ ...CONFIG, prices: { letter: 400, package: 349, extended: 300 } }), [
    'prices.package: пакет должен стоить больше, чем одно письмо',
    'prices.extended: расширенный пакет должен стоить больше обычного',
  ]);
  assert.deepEqual(validateConfig({ ...CONFIG, prices: undefined }), [
    'prices.letter: цена должна быть целым числом больше нуля',
    'prices.package: цена должна быть целым числом больше нуля',
    'prices.extended: цена должна быть целым числом больше нуля',
  ]);
  assert.deepEqual(validateConfig({ ...CONFIG, domain: 'https://example.com/' }), ['domain: укажите только домен, без https:// и без косой черты']);
  assert.deepEqual(validateConfig({ ...CONFIG, pay: { provider: 'paypal' } }), ['pay.provider: допустимы link или mono']);
  assert.deepEqual(validateConfig({ ...CONFIG, brand: ' ' }), ['brand: название не может быть пустым']);
});

test('the visit counter is either the Cloudflare one or switched off', () => {
  assert.equal(CONFIG.analytics, 'cloudflare');
  assert.deepEqual(validateConfig({ ...CONFIG, analytics: 'none' }), []);
  assert.deepEqual(validateConfig({ ...CONFIG, analytics: 'google' }), ['analytics: допустимы none или cloudflare']);
  const { analytics, ...without } = CONFIG;
  assert.deepEqual(validateConfig(without), ['analytics: допустимы none или cloudflare']);
});

test('every feature belongs to a tier', () => {
  assert.equal(featureTier('analysis'), 'free');
  assert.equal(featureTier('letter'), 'letter');
  assert.equal(featureTier('checklist'), 'package');
  assert.equal(featureTier('payer'), 'package');
  assert.equal(featureTier('extra:reason'), 'free');
  assert.equal(featureTier('extra:extension'), 'extended');
  assert.equal(featureTier('extra:balance'), 'extended');
  assert.throws(() => featureTier('extra:nope'), /nope/);
  assert.throws(() => featureTier('teleport'), /teleport/);
});

test('before the launch and in the open mode everything is available', () => {
  for (const mode of ['prelaunch', 'open']) {
    assert.equal(canUse('letter', { mode, unlocked: null }), true);
    assert.equal(canUse('extra:complaint', { mode, unlocked: null }), true);
  }
});

test('in the paid mode a tier opens its own features and everything below', () => {
  const paid = (feature, unlocked) => canUse(feature, { mode: 'paid', unlocked });
  assert.equal(paid('analysis', null), true);
  assert.equal(paid('extra:reason', null), true);
  assert.equal(paid('letter', null), false);
  assert.equal(paid('letter', 'package'), true);
  assert.equal(paid('extra:extension', 'package'), false);
  assert.equal(paid('extra:extension', 'extended'), true);
  assert.equal(paid('letter', 'extended'), true);
  assert.equal(paid('letter', 'gold'), false);
});

test('the one-letter tier opens the explanation letter and nothing else of the package', () => {
  const paid = (feature, unlocked) => canUse(feature, { mode: 'paid', unlocked });
  assert.equal(paid('letter', 'letter'), true);
  assert.equal(paid('checklist', 'letter'), false);
  assert.equal(paid('payer', 'letter'), false);
  assert.equal(paid('extra:extension', 'letter'), false);
  assert.equal(paid('extra:reason', 'letter'), true);
  assert.equal(paid('checklist', null), false);
  assert.equal(paid('checklist', 'package'), true);
  assert.equal(paid('payer', 'package'), true);
  assert.equal(paid('payer', 'extended'), true);
});

test('the paid tiers go from the cheapest to the dearest', () => {
  assert.deepEqual(TIERS, ['letter', 'package', 'extended']);
});

test('one can buy every tier from scratch or top up from a cheaper tier to a dearer one', () => {
  assert.deepEqual(PLANS, [
    { id: 'letter', from: null, tier: 'letter' },
    { id: 'package', from: null, tier: 'package' },
    { id: 'extended', from: null, tier: 'extended' },
    { id: 'letter-package', from: 'letter', tier: 'package' },
    { id: 'letter-extended', from: 'letter', tier: 'extended' },
    { id: 'package-extended', from: 'package', tier: 'extended' },
  ]);
  assert.deepEqual(findPlan('package'), { id: 'package', from: null, tier: 'package' });
  assert.deepEqual(findPlan('extended', 'letter'), { id: 'letter-extended', from: 'letter', tier: 'extended' });
  assert.equal(findPlan('letter', 'package'), null);
  assert.equal(findPlan('package', 'package'), null);
  assert.equal(findPlan('gold'), null);
});

test('what is offered depends on what is already paid', () => {
  const ids = (unlocked) => plansFrom(unlocked).map((plan) => plan.id);
  assert.deepEqual(ids(null), ['letter', 'package', 'extended']);
  assert.deepEqual(ids('letter'), ['letter-package', 'letter-extended']);
  assert.deepEqual(ids('package'), ['package-extended']);
  assert.deepEqual(ids('extended'), []);
  assert.deepEqual(ids('gold'), ['letter', 'package', 'extended']);
});

test('a top-up costs the difference between the two tiers', () => {
  const prices = { letter: 100, package: 349, extended: 690 };
  const price = (id) => planPrice(prices, PLANS.find((plan) => plan.id === id));
  assert.equal(price('letter'), 100);
  assert.equal(price('package'), 349);
  assert.equal(price('extended'), 690);
  assert.equal(price('letter-package'), 249);
  assert.equal(price('letter-extended'), 590);
  assert.equal(price('package-extended'), 341);
  assert.equal(planPrice({ letter: 50, package: 200, extended: 500 }, findPlan('extended', 'package')), 300);
});

test('the digest of a key is computed in the browser way', async () => {
  assert.equal(await sha256Hex('abc'), ABC_HASH);
  assert.equal(await sha256Hex(''), 'e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855');
});

test('a key opens the tier whose digest it matches, the higher tier first', async () => {
  const ABC = await keyDigest('abc');
  const hashes = { letter: [await keyDigest('ключ-листа')], package: [ABC], extended: [await keyDigest('розширений-ключ')] };
  assert.equal(await matchKey('ключ-листа', hashes), 'letter');
  assert.equal(await matchKey('abc', { letter: [ABC], package: [ABC], extended: [] }), 'package');
  assert.equal(await matchKey('abc', hashes), 'package');
  assert.equal(await matchKey(' abc ', hashes), 'package');
  assert.equal(await matchKey('розширений-ключ', hashes), 'extended');
  assert.equal(await matchKey('wrong', hashes), null);
  assert.equal(await matchKey('', hashes), null);
  assert.equal(await matchKey(null, hashes), null);
  assert.equal(await matchKey('abc', { package: [ABC], extended: [ABC] }), 'extended');
  assert.equal(await matchKey('abc', { package: [ABC.toUpperCase()], extended: [] }), 'package');
});

test('a key fits however it is typed: in small letters, without dashes, with spaces', async () => {
  const KEY = 'K7M2P-9QXRT-4WZ8H-B3NDV';
  const hashes = { letter: [], package: [await keyDigest(KEY)], extended: [] };
  for (const typed of [KEY, 'k7m2p-9qxrt-4wz8h-b3ndv', 'K7M2P9QXRT4WZ8HB3NDV', '  k7m2p 9qxrt 4wz8h b3ndv\n', 'K7M2P–9QXRT—4WZ8H‑B3NDV']) {
    assert.equal(await matchKey(typed, hashes), 'package', typed);
  }
  assert.equal(await matchKey('K7M2P-9QXRT-4WZ8H-B3NDX', hashes), null);
  // Відбиток рахується від ключа в нормальному вигляді: великими літерами, без пробілів і дефісів.
  assert.equal(normalizeKey(' a-b c '), 'ABC');
  assert.equal(normalizeKey('ключ-листа'), 'КЛЮЧЛИСТА');
  assert.equal(normalizeKey(null), '');
  assert.equal(normalizeKey(5), '');
  assert.equal(await keyDigest('a-b c'), await sha256Hex('ABC'));
  // Самі дефіси й пробіли ключем не є, навіть якщо хтось уписав у налаштування відбиток порожнього рядка.
  assert.equal(await matchKey(' - ', { letter: [await sha256Hex('')], package: [], extended: [] }), null);
});

test('the payment code is kept together with the tier it opened', () => {
  const storage = memoryStorage();
  assert.deepEqual(loadUnlockInfo(storage), { tier: null, code: '' });
  assert.equal(saveUnlock(storage, 'letter', { code: 'l1' }), 'letter');
  assert.deepEqual(loadUnlockInfo(storage), { tier: 'letter', code: 'l1' });
  // Вищий рівень приходить зі своїм кодом.
  assert.equal(saveUnlock(storage, 'package', { code: 'p1' }), 'package');
  assert.deepEqual(loadUnlockInfo(storage), { tier: 'package', code: 'p1' });
  // Код дешевшої покупки нічого не міняє, і другий код того самого рівня теж.
  saveUnlock(storage, 'letter', { code: 'l2' });
  saveUnlock(storage, 'package', { code: 'p2' });
  assert.deepEqual(loadUnlockInfo(storage), { tier: 'package', code: 'p1' });
  // Вищий рівень відкрито без коду (ключем): старий код уже не описує відкритого, тож його прибрано.
  assert.equal(saveUnlock(storage, 'extended'), 'extended');
  assert.deepEqual(loadUnlockInfo(storage), { tier: 'extended', code: '' });
  assert.equal(storage.getItem(UNLOCK_KEY), '{"tier":"extended"}');
  // Код того самого рівня, якого ще не було, запам'ятовується.
  saveUnlock(storage, 'extended', { code: 'e1' });
  assert.deepEqual(loadUnlockInfo(storage), { tier: 'extended', code: 'e1' });
  assert.equal(loadUnlock(storage), 'extended');
});

test('something that does not look like a payment code is neither saved nor read', () => {
  const storage = memoryStorage();
  saveUnlock(storage, 'letter', { code: '../x' });
  assert.deepEqual(loadUnlockInfo(storage), { tier: 'letter', code: '' });
  assert.equal(storage.getItem(UNLOCK_KEY), '{"tier":"letter"}');
  saveUnlock(storage, 'package', { code: 5 });
  assert.deepEqual(loadUnlockInfo(storage), { tier: 'package', code: '' });
  assert.equal(storage.getItem(UNLOCK_KEY), '{"tier":"package"}');
  assert.deepEqual(loadUnlockInfo(memoryStorage({ [UNLOCK_KEY]: '{"tier":"package","code":"<b>x</b>"}' })), { tier: 'package', code: '' });
  assert.deepEqual(loadUnlockInfo(memoryStorage({ [UNLOCK_KEY]: '{"tier":"package","code":5}' })), { tier: 'package', code: '' });
  // Запис, зроблений до появи кодів, читається як раніше.
  assert.deepEqual(loadUnlockInfo(memoryStorage({ [UNLOCK_KEY]: '{"tier":"package"}' })), { tier: 'package', code: '' });
  assert.deepEqual(loadUnlockInfo(memoryStorage({ [UNLOCK_KEY]: '{"tier":"gold","code":"p1"}' })), { tier: null, code: '' });
  assert.deepEqual(loadUnlockInfo(null), { tier: null, code: '' });
});

test('an unlocked tier is remembered and never downgraded', () => {
  const storage = memoryStorage();
  assert.equal(loadUnlock(storage), null);
  assert.equal(saveUnlock(storage, 'package'), 'package');
  assert.equal(loadUnlock(storage), 'package');
  assert.equal(saveUnlock(storage, 'extended'), 'extended');
  assert.equal(saveUnlock(storage, 'package'), 'extended');
  assert.equal(loadUnlock(storage), 'extended');
  clearUnlock(storage);
  assert.equal(loadUnlock(storage), null);
});

test('the one-letter tier is remembered, grows into a package and is never put back over it', () => {
  const storage = memoryStorage();
  assert.equal(saveUnlock(storage, 'letter'), 'letter');
  assert.equal(loadUnlock(storage), 'letter');
  assert.equal(saveUnlock(storage, 'package'), 'package');
  assert.equal(saveUnlock(storage, 'letter'), 'package');
  assert.equal(loadUnlock(storage), 'package');
  assert.equal(saveUnlock(storage, 'extended'), 'extended');
  assert.equal(saveUnlock(storage, 'letter'), 'extended');
});

test('damaged or foreign unlock data is ignored and a refusing storage does not break anything', () => {
  assert.equal(loadUnlock(memoryStorage({ [UNLOCK_KEY]: '{oops' })), null);
  assert.equal(loadUnlock(memoryStorage({ [UNLOCK_KEY]: '{"tier":"gold"}' })), null);
  assert.equal(loadUnlock(null), null);
  const broken = { getItem() { throw new Error('denied'); }, setItem() { throw new Error('denied'); }, removeItem() { throw new Error('denied'); } };
  assert.equal(loadUnlock(broken), null);
  assert.equal(saveUnlock(broken, 'package'), 'package');
  assert.doesNotThrow(() => clearUnlock(broken));
  assert.equal(saveUnlock(memoryStorage(), 'gold'), null);
});

test('a price is written with the currency', () => {
  assert.equal(priceLabel(349), '349 грн');
  assert.equal(priceLabel(1290), '1 290 грн');
});

test('with the bank API two purchases may cost the same: the server tells them apart by the order number', () => {
  const mono = paidConfig(MONO);
  assert.deepEqual(validateConfig({ ...mono, prices: { letter: 100, package: 349, extended: 690 } }), []);
  // «Пакет» і «доплата з пакета до розширеного» по 345 грн; «лист» і «доплата з листа до пакета» по 100 грн.
  assert.deepEqual(validateConfig({ ...mono, prices: { letter: 100, package: 345, extended: 690 } }), []);
  assert.deepEqual(validateConfig({ ...mono, prices: { letter: 100, package: 200, extended: 690 } }), []);
  assert.deepEqual(validateConfig({ ...mono, prices: { letter: 100, package: 300, extended: 500 } }), []);
});
