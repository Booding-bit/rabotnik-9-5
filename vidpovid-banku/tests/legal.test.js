// Хто надає сервіс і як йому написати: сторінка «Про сервіс», оферта, політика конфіденційності.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildPages } from '../src/pages/content.mjs';
import { CONFIG } from '../src/js/config.js';

const TODAY = '2026-11-28';
const SELLER = { name: 'ФОП Приклад Іван Іванович', taxId: '1234567890', address: 'м. Київ, вул. Прикладна, 1' };
const CONTACT = { email: 'hello@example.com', telegram: 'vidpovid_banku' };
const EMPTY = { ...CONFIG, mode: 'prelaunch', seller: { name: '', taxId: '', address: '' }, contact: { email: '', telegram: '' } };
const TESTING = { ...EMPTY, contact: CONTACT };
const PAID = { ...CONFIG, mode: 'paid', seller: SELLER, contact: CONTACT, pay: { provider: 'mono' } };
const OPEN = { ...EMPTY, mode: 'open' };

const pages = (config) => buildPages(config, { today: TODAY });
const body = (config, path) => pages(config).find((page) => page.path === path).body;
const shown = (html) => html.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ');
const MAIL = '<a href="mailto:hello@example.com">hello@example.com</a>';
const TELEGRAM = '<a href="https://t.me/vidpovid_banku" rel="noopener noreferrer" target="_blank">Telegram: @vidpovid_banku</a>';

test('no page shows a placeholder in square brackets, whatever is missing in the settings', () => {
  for (const config of [EMPTY, TESTING, PAID, OPEN]) {
    for (const page of pages(config)) {
      assert.doesNotMatch(shown(page.body), /\[[^\]]*(?:дані|адрес|контакт|продавц)[^\]]*\]/i, `${config.mode}: ${page.path}`);
    }
  }
});

test('without the seller the offer and the policy say plainly that the service takes no payments yet', () => {
  for (const path of ['oferta/', 'konfidentsiinist/']) {
    const text = shown(body(EMPTY, path));
    assert.ok(text.includes('Сервіс працює в тестовому режимі й оплати не приймає. Дані продавця (ім’я, РНОКПП, адреса) буде вказано тут до того, як сервіс почне приймати оплату.'), path);
    assert.ok(text.includes('Адресу для звернень ще не вказано.'), path);
    assert.ok(text.includes('Чернетка'), path);
    // Обіцянок від імені власника («текст перевірить юрист») на сторінці немає.
    assert.equal(/юрист/.test(text.slice(text.indexOf('Чернетка'), text.indexOf('Чернетка') + 300)), false, path);
  }
  // Сервіс, у якому все безкоштовно, оплати не обіцяє.
  const open = shown(body(OPEN, 'oferta/'));
  assert.ok(open.includes('Сервіс безкоштовний і оплати не приймає.'));
  assert.equal(open.includes('почне приймати оплату'), false);
});

test('during the test the pages already say how to write, though the seller is not named yet', () => {
  for (const path of ['oferta/', 'konfidentsiinist/']) {
    const html = body(TESTING, path);
    assert.ok(html.includes(`<p>Звернення: ${MAIL} або ${TELEGRAM}.</p>`), path);
    assert.ok(shown(html).includes('Дані продавця (ім’я, РНОКПП, адреса) буде вказано тут'), path);
  }
});

test('with the seller in the settings the offer and the policy name the person, the tax number and the address', () => {
  for (const path of ['oferta/', 'konfidentsiinist/']) {
    const html = body(PAID, path);
    assert.ok(html.includes('<p>ФОП Приклад Іван Іванович, РНОКПП 1234567890, адреса: м. Київ, вул. Прикладна, 1.</p>'), path);
    assert.ok(html.includes(`<p>Звернення: ${MAIL} або ${TELEGRAM}.</p>`), path);
    assert.equal(shown(html).includes('Чернетка'), false, path);
  }
});

test('the page about the service tells how to write, or says honestly that the address is not set', () => {
  const withContacts = body(TESTING, 'pro-servis/');
  assert.ok(withContacts.includes(`<h2 id="kontakty">Контакти</h2>\n<p>Напишіть нам: ${MAIL} або ${TELEGRAM}. Документів і особистих даних у листі не надсилайте: для відповіді вони не потрібні.</p>`));
  const without = shown(body(EMPTY, 'pro-servis/'));
  assert.ok(without.includes('Контакти Адресу для звернень ще не вказано: сервіс готується до запуску.'));
  assert.equal(without.includes('з’являться'), false);
});

// ---------- Оферта платного режиму ----------

const BY_LINK = {
  ...PAID,
  pay: { provider: 'link', links: Object.fromEntries(['letter', 'package', 'extended', 'letter-package', 'letter-extended', 'package-extended'].map((id) => [id, `https://pay.example.com/${id}`])) },
};

test('the paid offer says when the contract is made, that the price includes taxes and that the service is provided at once', () => {
  const text = shown(body(PAID, 'oferta/'));
  assert.ok(text.includes('Ціна остаточна й включає всі податки, оплата разова, підписки немає.'));
  assert.ok(text.includes('Договір укладається в момент оплати: оплачуючи, ви приймаєте ці умови.'));
  assert.ok(text.includes('Доступ до оплачених документів відкривається одразу після підтвердження оплати. Послуга вважається наданою, коли доступ відкрито.'));
  // Згода на негайне надання послуги: після неї права відмовитися протягом 14 днів уже немає, і оферта каже про це прямо.
  assert.ok(text.includes('Оплачуючи, ви погоджуєтеся, що послуга надається одразу, до закінчення 14 днів, протягом яких споживач може відмовитися від договору, укладеного на відстані. Тому після того, як доступ відкрито, відмовитися від послуги й повернути кошти за неї не можна.'));
});

test('the paid offer names the cases of a refund and where to write', () => {
  const html = body(PAID, 'oferta/');
  assert.ok(html.includes(`<p>Кошти повертаємо повністю, якщо після оплати доступ не відкрився і ми не змогли цього виправити, або якщо документи не вдалося сформувати з технічних причин на нашому боці. Напишіть нам: ${MAIL} або ${TELEGRAM}. Назвіть час і суму оплати; номер картки надсилати не потрібно. На звернення відповідаємо протягом трьох робочих днів. Якщо підстава для повернення підтвердилася, повертаємо кошти протягом семи днів від звернення; коли вони надійдуть на картку, залежить від банку. Кошти повертаються на картку, з якої платили.</p>`));
  assert.ok(shown(html).includes('За справи, яких сервіс не оформлює (операції з криптовалютою, P2P-обмін), оплата не береться: кнопки оплати для них вимкнено.'));
});

test('the paid offer says where the access lives and how to open it in another browser', () => {
  const mono = shown(body(PAID, 'oferta/'));
  assert.ok(mono.includes('Оплачене відкривається в тому браузері, з якого ви платили.'));
  assert.ok(mono.includes('Після оплати сервіс показує код оплати: протягом 30 днів від оплати за ним можна відкрити куплене в іншому браузері або після очищення даних. Коли строк минув або коду немає, напишіть нам.'));
  assert.ok(mono.includes('Документів сервіс не зберігає: вони складаються у вашому браузері з того, що ви ввели.'));
  // Оплата за постійним посиланням кодів не дає: тут допомагає лише звернення.
  const link = shown(body(BY_LINK, 'oferta/'));
  assert.equal(link.includes('код оплати'), false);
  assert.ok(link.includes('Щоб відкрити оплачене в іншому браузері або після очищення даних, напишіть нам.'));
  // Поки оплата не приймається, цих правил в оферті немає.
  for (const config of [EMPTY, TESTING, OPEN]) {
    const text = shown(body(config, 'oferta/'));
    assert.equal(text.includes('код оплати'), false, config.mode);
    assert.equal(text.includes('Кошти повертаємо'), false, config.mode);
  }
});

test('the privacy page says what the payment leaves in the browser', () => {
  const mono = shown(body(PAID, 'konfidentsiinist/'));
  assert.ok(mono.includes('Оплата відбувається на платіжній сторінці банку. Дані картки ви вводите там, сервіс їх не отримує. Ми бачимо лише факт оплати, суму й номер рахунку на оплату.'));
  assert.ok(mono.includes('У вашому браузері зберігається позначка про те, що оплачено, і код оплати (номер оплаченого рахунку).'));
  const link = shown(body(BY_LINK, 'konfidentsiinist/'));
  assert.ok(link.includes('У вашому браузері зберігається позначка про те, що оплачено.'));
  assert.equal(link.includes('код оплати'), false);
  assert.equal(shown(body(TESTING, 'konfidentsiinist/')).includes('позначка про те, що оплачено'), false);
});


// Запити до платників є не в кожній справі: сторінки обіцяють їх лише там, де є кого просити.
test('the pages promise requests to payers only where there is somebody to ask', () => {
  const home = shown(body(TESTING, ''));
  assert.ok(home.includes('Сервіс складе лист-пояснення, перелік документів і, якщо є кого просити, запити до платників.'), 'home steps');
  assert.ok(home.includes('Запити до платників. Готове повідомлення і бланк підтвердження для людини, яка переказала вам гроші. Підприємцям: повідомлення клієнтові з проханням надіслати підписаний документ.'), 'home package');
  assert.ok(home.includes('Запити до платників (якщо у справі є кого просити)'), 'plan card');
  assert.ok(home.includes('Запити до платників сервіс складає тоді, коли є кого просити: для переказів від людей (рідних, друзів, позикодавців) і для документів, які підприємець ще має отримати від клієнта. Якщо таких операцій у справі немає, у пакеті буде лист, реєстр і перелік документів.'), 'plans note');
  const about = shown(body(TESTING, 'pro-servis/'));
  assert.ok(about.includes('лист-пояснення, реєстр операцій, перелік документів і, якщо є кого просити, запити до платників.'), 'about');
  // Сервіс без цін цін не показує, тож і примітки до них немає.
  assert.equal(shown(body(OPEN, '')).includes('Запити до платників сервіс складає тоді'), false);
});

// Кнопку стирання перейменовано й перенесено на всі екрани сервісу: сторінки називають її так, як вона підписана.
test('static pages name the erase button as it is labelled and warn about a shared computer', () => {
  for (const config of [EMPTY, PAID]) {
    const faq = shown(body(config, 'pytannia/'));
    const policy = shown(body(config, 'konfidentsiinist/'));
    assert.equal(`${faq} ${policy}`.includes('Стерти мої дані'), false, config.mode);
    assert.match(faq, /їх можна стерти кнопкою «Стерти дані й почати нову справу» внизу будь-якого екрана сервісу\./, config.mode);
    assert.match(policy, /Стерти їх можна кнопкою «Стерти дані й почати нову справу» внизу будь-якого екрана сервісу або очищенням даних сайту в налаштуваннях браузера\./, config.mode);
    assert.match(policy, /На чужому чи спільному комп’ютері зітріть дані після роботи: інакше їх побачить наступна людина за цим комп’ютером\./, config.mode);
  }
});
