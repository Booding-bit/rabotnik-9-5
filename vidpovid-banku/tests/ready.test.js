// Готовность к запуску: что владельцу сайта осталось сделать перед публикацией и перед приёмом оплаты.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readiness, readinessReport, blocksLaunch } from '../tools/ready-lib.mjs';
import { CONFIG } from '../src/js/config.js';

const sha256 = (text) => createHash('sha256').update(text).digest('hex');
const SELLER = { name: 'ФОП Приклад Іван Іванович', taxId: '1234567890', address: 'м. Київ, вул. Прикладна, 1' };
const CONTACT = { email: 'hello@example.com', telegram: 'vidpovid_banku' };
const EMPTY = { ...CONFIG, mode: 'prelaunch', domain: '', seller: { name: '', taxId: '', address: '' }, contact: { email: '', telegram: '' } };
const LINKS = Object.fromEntries(['letter', 'package', 'extended', 'letter-package', 'letter-extended', 'package-extended'].map((id) => [id, `https://pay.example.com/${id}`]));

const item = (config, id) => readiness(config).find((entry) => entry.id === id);

test('a site without contacts is not ready to be published, and the reason is named', () => {
  const contact = item(EMPTY, 'contact');
  assert.equal(contact.stage, 'publish');
  assert.equal(contact.level, 'need');
  assert.equal(contact.ok, false);
  assert.match(contact.text, /contact\.email/);
  assert.equal(blocksLaunch(EMPTY), true);
  // Хватит одного способа связи, но почта понадобится для приёма оплаты.
  assert.equal(item({ ...EMPTY, contact: { email: '', telegram: 'vidpovid_banku' } }, 'contact').ok, true);
  assert.equal(blocksLaunch({ ...EMPTY, contact: { email: '', telegram: 'vidpovid_banku' } }), false);
  assert.equal(item({ ...EMPTY, contact: CONTACT }, 'contact').ok, true);
});

test('the domain and the counter are advice, not obstacles', () => {
  const domain = item(EMPTY, 'domain');
  assert.equal(domain.level, 'advice');
  assert.equal(domain.ok, false);
  assert.match(domain.text, /pages\.dev/);
  assert.equal(item({ ...EMPTY, domain: 'vidpovid-banku.com.ua' }, 'domain').ok, true);
  const counter = item({ ...EMPTY, analytics: 'none' }, 'analytics');
  assert.equal(counter.level, 'advice');
  assert.equal(counter.ok, false);
  assert.equal(item({ ...EMPTY, analytics: 'cloudflare' }, 'analytics').ok, true);
  assert.equal(blocksLaunch({ ...EMPTY, contact: CONTACT, analytics: 'none' }), false);
});

test('before taking payments the list asks for the seller, the mail and the way of payment', () => {
  const testing = { ...EMPTY, contact: { email: '', telegram: 'vidpovid_banku' }, pay: { provider: 'mono' } };
  assert.deepEqual(readiness(testing).filter((entry) => entry.stage === 'paid' && entry.level === 'need' && !entry.ok).map((entry) => entry.id), ['seller', 'email', 'mode']);
  // Во время проверки спроса это не мешает публикации.
  assert.equal(blocksLaunch(testing), false);
  const ready = { ...EMPTY, mode: 'paid', seller: SELLER, contact: CONTACT, pay: { provider: 'mono' } };
  assert.deepEqual(readiness(ready).filter((entry) => entry.stage === 'paid' && entry.level === 'need' && !entry.ok), []);
  assert.equal(blocksLaunch(ready), false);
  // Токен банка в настройках сайта не хранится: о нём список напоминает всегда.
  assert.match(item(ready, 'token').text, /MONO_TOKEN/);
  assert.equal(item(ready, 'token').level, 'advice');
});

// Вторая повторная проверка: правило Cloudflare об ограничении частоты создаётся для своего домена,
// а функция оплаты отвечает только на нём, если он указан в настройках.
test('with payments through the bank the list says what the own domain gives, as advice', () => {
  const bank = { ...EMPTY, mode: 'paid', seller: SELLER, contact: CONTACT, pay: { provider: 'mono' } };
  const without = item(bank, 'pay_domain');
  assert.equal(without.stage, 'paid');
  assert.equal(without.level, 'advice');
  assert.equal(without.ok, false);
  assert.match(without.text, /правило ограничения частоты/i);
  assert.match(without.text, /pages\.dev/);
  assert.equal(blocksLaunch(bank), false);
  const withDomain = item({ ...bank, domain: 'vidpovid-banku.com.ua' }, 'pay_domain');
  assert.equal(withDomain.ok, true);
  assert.match(withDomain.text, /только на адресе vidpovid-banku\.com\.ua/);
  assert.match(withDomain.text, /pages\.dev/);
  // С оплатой по постоянным ссылкам функции нет, и пункта о ней тоже.
  assert.equal(item({ ...bank, pay: { provider: 'link', links: LINKS } }, 'pay_domain'), undefined);
});

test('payment by permanent links is allowed but the list says why the bank way is safer, and catches test keys', () => {
  const byLink = {
    ...EMPTY, mode: 'paid', seller: SELLER, contact: CONTACT,
    pay: { provider: 'link', links: LINKS },
    keyHashes: { letter: [sha256('lyst-kluch-3Hd8Wq')], package: [sha256('a-real-long-secret-key-1')], extended: [sha256('abc')] },
  };
  const provider = item(byLink, 'provider');
  assert.equal(provider.level, 'advice');
  assert.equal(provider.ok, false);
  assert.match(provider.text, /mono/);
  const keys = item(byLink, 'keys');
  assert.equal(keys.level, 'need');
  assert.equal(keys.ok, false);
  assert.match(keys.text, /letter, extended/);
  assert.equal(blocksLaunch(byLink), true);
  const fine = { ...byLink, keyHashes: { letter: [sha256('a-real-long-secret-key-0')], package: [sha256('a-real-long-secret-key-1')], extended: [sha256('a-real-long-secret-key-2')] } };
  assert.equal(item(fine, 'keys').ok, true);
  assert.equal(blocksLaunch(fine), false);
  // Тестовый ключ ловится и тогда, когда его отпечаток посчитан новым способом (без дефисов, заглавными буквами).
  const disguised = { ...fine, keyHashes: { ...fine.keyHashes, package: [sha256('PAKETKLUCH7Q2FA9')] } };
  assert.equal(item(disguised, 'keys').ok, false);
  assert.match(item(disguised, 'keys').text, /package/);
  // С оплатой через банк ключей нет, и пункта о них тоже.
  assert.equal(item({ ...fine, pay: { provider: 'mono' } }, 'keys'), undefined);
});

test('the report is a short text in Russian with a mark at every line', () => {
  const report = readinessReport(EMPTY);
  assert.match(report, /^Готовность сайта «Відповідь банку», режим prelaunch/);
  assert.match(report, /\nПеред публикацией:\n/);
  assert.match(report, /\nПеред приёмом оплаты:\n/);
  assert.match(report, /\n {2}✗ /);
  assert.match(report, /\n {2}• /);
  assert.match(report, /Публиковать рано/);
  const ready = readinessReport({ ...EMPTY, contact: CONTACT, domain: 'vidpovid-banku.com.ua' });
  assert.match(ready, /\n {2}✓ /);
  assert.match(ready, /Публиковать можно/);
});
