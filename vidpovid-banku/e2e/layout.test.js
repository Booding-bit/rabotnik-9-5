// Вигляд: кожна сторінка сайту на телефоні й на комп'ютері, у світлій і темній темі.
// Перевіряємо три речі: сторінка не ширша за вікно, у консолі немає помилок, текст достатньо контрастний.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { startSite, openBrowser, newPage, seedCase, layoutIssues, cutWordIssues, keyHash, TODAY } from './helpers.mjs';
import { CONFIG } from '../src/js/config.js';
import { demoCase } from '../src/js/demo.js';
import { addExtraRow, setField, addOp, importRows } from '../src/js/edit.js';

const PHONE = { width: 360, height: 740 };
const DESKTOP = { width: 1280, height: 900 };
// Найвужчий телефон, який ще трапляється. Розміщення від теми не залежить, тому тут досить світлої.
const NARROW = { width: 320, height: 568 };
const WINDOWS = [
  ['phone', PHONE, 'light'],
  ['phone', PHONE, 'dark'],
  ['desktop', DESKTOP, 'light'],
  ['desktop', DESKTOP, 'dark'],
  ['narrowest phone', NARROW, 'light'],
];

// Сайт із увімкненою оплатою: на ньому є екрани, яких немає під час тестового запуску.
const KEY_LETTER = 'lyst-kluch-3Hd8Wq';
const KEY_PACKAGE = 'paket-kluch-7Q2fA9';
const LINKS = Object.fromEntries(['letter', 'package', 'extended', 'letter-package', 'letter-extended', 'package-extended'].map((id) => [id, `https://pay.example.test/${id}`]));
const PAID = {
  ...CONFIG,
  mode: 'paid',
  seller: { name: 'ФОП Продавець Тестовий', taxId: '1234567890', address: 'м. Київ, вул. Прикладна, 1' },
  contact: { email: 'hello@example.com', telegram: 'vidpovid_banku' },
  pay: { provider: 'link', links: LINKS },
  keyHashes: { letter: [keyHash(KEY_LETTER)], package: [keyHash(KEY_PACKAGE)], extended: [keyHash('rozshyrenyi-kluch-X41mB8')] },
};

// Той самий сайт з оплатою через банк: у нього свої відповіді про оплату.
const BY_BANK = { ...PAID, pay: { provider: 'mono' }, keyHashes: {} };

let site;
let paidSite;
let bankSite;
let browser;

before(async () => {
  site = await startSite();
  paidSite = await startSite({ config: PAID });
  bankSite = await startSite({ config: BY_BANK, api: () => new Response('{}', { status: 503 }) });
  browser = await openBrowser();
});

after(async () => {
  await browser.close();
  await site.close();
  await paidSite.close();
  await bankSite.close();
});

function pagePaths(dir, prefix = '/') {
  const paths = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    if (entry.isDirectory()) {
      if (entry.name !== 'assets') paths.push(...pagePaths(path.join(dir, entry.name), `${prefix}${entry.name}/`));
    } else if (entry.name === 'index.html') {
      paths.push(prefix);
    } else if (entry.name === '404.html') {
      paths.push(`${prefix}nemaie-takoi-storinky/`);
    }
  }
  return paths.sort();
}

// Справа без відмов: за таку сервіс приймає оплату. Заповнено серію, імпорт і рядки запитань.
function payableCase(who) {
  let c = demoCase(who, TODAY);
  c = addExtraRow(c, 'followup', 'items');
  c = setField(c, 'extra.followup.items.0.question', 'Звідки кошти на переказ?');
  c = setField(c, 'extra.followup.items.0.answer', 'Це допомога від матері.');
  return c;
}

// Справа, у якій є все, що може з'явитися на екранах, разом з операцією, яку сервіс не розбирає.
function fullCase(who) {
  return addOp(payableCase(who), 'crypto').next;
}

// Люди вписують у поля довгі «слова» без пробілів: рахунок IBAN, адресу пошти, посилання на оголошення.
// Жодне з них не має розсунути сторінку вшир.
const LONG = 'UA213223130000026007233566001UA213223130000026007233566001';

function longWordsCase(who) {
  let c = fullCase(who);
  c = importRows(c, [{ date: '2026-11-05', amount: 10000, dir: 'in', text: `05.11.2026 ${LONG}${LONG} 10 000,00` }], who === 'fop' ? 'fop_clients' : 'family').next;
  const first = c.ops[0];
  c = setField(c, 'profile.name', 'Коваленко-Нечуй-Левицька Олександра-Вікторія Володимирівна');
  c = setField(c, 'profile.bank', `АТ «${LONG}»`);
  c = setField(c, 'profile.account', LONG);
  c = setField(c, 'profile.address', `м. Київ, ${LONG}`);
  c = setField(c, 'profile.email', `duzhe.dovha.adresa.poshty.${LONG.toLowerCase()}@example.com`);
  c = setField(c, 'profile.occupationDetails', LONG);
  c = setField(c, 'profile.fop.activity', LONG);
  c = setField(c, `ops.${first.id}.party`, `ТОВ «${LONG}»`);
  c = setField(c, `ops.${first.id}.relation`, LONG);
  c = setField(c, `ops.${first.id}.note`, `оплата за посиланням https://example.com/${LONG}/${LONG}`);
  c = setField(c, `ops.${first.id}.docsText.${Object.keys(first.docs)[0]}`, LONG + LONG);
  c = setField(c, 'extraNote', `Додаткові відомості: ${LONG}${LONG}`);
  c = setField(c, 'extra.followup.items.0.question', LONG + LONG);
  c = setField(c, 'extra.followup.items.0.answer', LONG + LONG);
  c = setField(c, 'extra.followup.attachments', LONG + LONG);
  c = setField(c, 'extra.complaint.problem', LONG + LONG);
  c = setField(c, 'extra.balance.toBank', LONG + LONG);
  c = setField(c, 'extra.balance.toAccount', LONG + LONG);
  c = setField(c, 'extra.extension.reason', LONG + LONG);
  return c;
}

// Перехід між якорями однієї сторінки не перезавантажує її, тому кожен екран відкриваємо з чистого аркуша.
async function openFresh(page, address) {
  await page.goto('about:blank');
  await page.goto(`${site.base}${address}`);
  await page.waitForSelector('[data-mount] > *');
}

const SCREENS = ['/', '/rozbir/', '/servis/', '/servis/#operatsii', '/servis/#dokumenty', '/servis/#lyst', '/paket/', '/paket/lyst/', '/lysty/#reason', '/lysty/#extension', '/lysty/#followup', '/lysty/#complaint', '/lysty/#balance', '/lysty/#secrecy'];

for (const [device, viewport, scheme] of WINDOWS) {
  test(`every page fits the ${device} and is readable in the ${scheme} theme`, async () => {
    const { context, page, problems } = await newPage(browser, { viewport, colorScheme: scheme });
    const issues = [];
    const paths = pagePaths(site.outDir);
    assert.equal(paths.length, 48);
    for (const pagePath of paths) {
      const response = await page.goto(`${site.base}${pagePath}`);
      assert.equal(response.status(), pagePath.includes('nemaie-takoi') ? 404 : 200, pagePath);
      issues.push(...await layoutIssues(page, pagePath));
    }
    assert.deepEqual(issues, []);
    // Сторінка «не знайдено» відповідає кодом 404, і браузер пише про це в консоль: це очікувано.
    assert.deepEqual(problems.filter((line) => !line.includes('404')), []);
    await context.close();
  });

  test(`the screens of the service with a filled case fit the ${device} and are readable in the ${scheme} theme`, async () => {
    const { context, page, problems } = await newPage(browser, { viewport, colorScheme: scheme });
    const issues = [];
    const cases = [
      // Без відмов: сторінка пакета показує, чого бракує. З довгими словами йде справа з відмовою.
      ['person', payableCase('person')],
      ['fop', payableCase('fop')],
      ['person with long words', longWordsCase('person')],
      ['fop with long words', longWordsCase('fop')],
    ];
    for (const [name, savedCase] of cases) {
      await seedCase(page, site.base, savedCase);
      for (const address of SCREENS) {
        await openFresh(page, address);
        issues.push(...await layoutIssues(page, `${name} ${address}`));
      }

      // Розбір рядків виписки: таблиця з описами, які банк пише без пробілів.
      await openFresh(page, '/servis/#operatsii');
      await page.click('#import-box summary');
      await page.fill('#import-text', `05.11.2026 Переказ від Марія К. +10 000,00 грн\n07.11.2026 ${LONG}${LONG} 2 500,00`);
      await page.click('#import-parse');
      await page.waitForSelector('#import-preview');
      issues.push(...await layoutIssues(page, `${name} statement import`));
    }

    // Готова справа: документи відкрито, усі блоки пакета розгорнуто.
    // Справа власна, не приклад: для прикладу кнопки «Стерти дані» немає, його прибирає смуга вгорі.
    const ready = { ...setField(demoCase('person', TODAY), 'truthConfirmed', true), demo: false };
    await seedCase(page, site.base, ready);
    await page.goto(`${site.base}/paket/`);
    await page.waitForSelector('#dl-letter');
    for (const summary of await page.locator('[data-mount] details > summary').all()) await summary.click();
    await page.click('#wipe');
    await page.waitForSelector('#wipe-ask');
    issues.push(...await layoutIssues(page, 'ready /paket/'));

    assert.deepEqual(issues, []);
    assert.deepEqual(problems, []);
    await context.close();
  });
}

// Заголовки йдуть сходинками: після заголовка першого рівня не стоїть одразу третій. За рівнями програма
// екранного доступу показує людині, що чому підпорядковано, і дає перейти до потрібної частини сторінки.
function headingIssues(page, label) {
  return page.evaluate((name) => {
    const levels = Array.from(document.querySelectorAll('h1, h2, h3, h4, h5, h6'))
      .filter((element) => element.getClientRects().length > 0)
      .map((element) => ({ level: Number(element.localName[1]), text: element.textContent.trim().replace(/\s+/g, ' ').slice(0, 40) }));
    const issues = [];
    const first = levels.filter((item) => item.level === 1).length;
    if (first !== 1) issues.push(`${name}: ${first} headings of the first level`);
    let previous = 0;
    for (const item of levels) {
      if (item.level > previous + 1) issues.push(`${name}: «${item.text}» is h${item.level} right after h${previous}`);
      previous = item.level;
    }
    return issues;
  }, label);
}

test('on every page and screen the headings go down one level at a time', async () => {
  const { context, page, problems } = await newPage(browser);
  const issues = [];
  const unfold = () => page.evaluate(() => {
    for (const block of document.querySelectorAll('details')) block.open = true;
  });
  for (const pagePath of pagePaths(site.outDir)) {
    await page.goto(`${site.base}${pagePath}`);
    await unfold();
    issues.push(...await headingIssues(page, pagePath));
  }
  // Екрани сервісу: порожні, якими їх бачить новий відвідувач, і з заповненою справою.
  for (const address of ['/rozbir/', '/servis/', '/paket/', '/lysty/']) {
    await openFresh(page, address);
    await unfold();
    issues.push(...await headingIssues(page, `empty ${address}`));
  }
  for (const who of ['person', 'fop']) {
    await seedCase(page, site.base, payableCase(who));
    for (const address of SCREENS) {
      await openFresh(page, address);
      await unfold();
      issues.push(...await headingIssues(page, `${who} ${address}`));
    }
    await seedCase(page, site.base, fullCase(who));
    for (const address of ['/servis/#lyst', '/paket/', '/paket/lyst/']) {
      await openFresh(page, address);
      await unfold();
      issues.push(...await headingIssues(page, `${who} refused ${address}`));
    }
  }
  // Платний режим: екран оплати й закритий лист.
  await seedCase(page, paidSite.base, payableCase('person'));
  for (const address of ['/paket/', '/paket/lyst/', '/lysty/#reason']) {
    await page.goto('about:blank');
    await page.goto(`${paidSite.base}${address}`);
    await page.waitForSelector('[data-mount] > *');
    await unfold();
    issues.push(...await headingIssues(page, `paid ${address}`));
  }
  assert.deepEqual(issues, []);
  // Сторінка «не знайдено» відповідає кодом 404, і браузер пише про це в консоль: це очікувано.
  assert.deepEqual(problems.filter((line) => !line.includes('404')), []);
  await context.close();
});

// Платний режим: екран оплати, пропозиція доплати, закритий лист і сторінки з умовами продавця.
for (const [device, viewport, scheme] of WINDOWS) {
  test(`the screens of the paid mode fit the ${device} and are readable in the ${scheme} theme`, async () => {
    const { context, page, problems } = await newPage(browser, { viewport, colorScheme: scheme });
    const issues = [];
    const open = async (address) => {
      await page.goto('about:blank');
      await page.goto(`${paidSite.base}${address}`);
      await page.waitForSelector('[data-mount] > *');
    };

    // Тексти з даними продавця: оферта, конфіденційність, відповіді на запитання та решта сторінок.
    const paths = pagePaths(paidSite.outDir);
    assert.equal(paths.length, 48);
    for (const pagePath of paths) {
      await page.goto(`${paidSite.base}${pagePath}`);
      issues.push(...await layoutIssues(page, `paid ${pagePath}`));
    }

    // Справа з операцією, яку сервіс не розбирає: замість оплати стоїть відмова.
    await seedCase(page, paidSite.base, fullCase('person'));
    await open('/paket/');
    await page.waitForSelector('#package-refused');
    assert.equal(await page.locator('#gate').count(), 0);
    issues.push(...await layoutIssues(page, 'refused case instead of the gate'));

    // Людина ще не платила: три варіанти з цінами, поле для ключа й повідомлення про хибний ключ.
    await seedCase(page, paidSite.base, payableCase('person'));
    await open('/paket/');
    await page.click('#key-box summary');
    await page.fill('#key-input', `не-той-ключ-${LONG}`);
    await page.click('#key-apply');
    await page.waitForSelector('#pay-status');
    issues.push(...await layoutIssues(page, 'gate with a wrong key'));
    await open('/lysty/#extension');
    await page.waitForSelector('#extra-gate');
    issues.push(...await layoutIssues(page, 'letter behind the gate'));

    // Останній крок конструктора: поруч із пакетом стоїть дешевший варіант, лист показано частково.
    await open('/servis/#lyst');
    await page.waitForSelector('#to-letter');
    issues.push(...await layoutIssues(page, 'last step with both prices'));

    // Власник самого листа: лист відкрито, під ним два пакети з доплатою, власний ключ пояснено.
    await page.evaluate(() => window.localStorage.setItem('vb.unlock.v1', JSON.stringify({ tier: 'letter' })));
    await open('/paket/');
    await page.click('#upgrade #key-box summary');
    await page.fill('#key-input', KEY_LETTER);
    await page.click('#key-apply');
    await page.waitForSelector('#pay-status');
    assert.equal(await page.locator('#upgrade .plan').count(), 2);
    issues.push(...await layoutIssues(page, 'letter of an owner with two offers'));
    await open('/servis/#lyst');
    await page.waitForSelector('#package-pitch');
    issues.push(...await layoutIssues(page, 'last step of the owner of the letter'));
    await open('/lysty/#complaint');
    await page.waitForSelector('#extra-gate');
    issues.push(...await layoutIssues(page, 'letter behind the gate for the owner of the letter'));

    // Власник пакета відповіді: документи, під ними пропозиція доплати, ключ того самого пакета пояснено.
    await page.evaluate(() => window.localStorage.setItem('vb.unlock.v1', JSON.stringify({ tier: 'package' })));
    await open('/paket/');
    await page.click('#upgrade #key-box summary');
    await page.fill('#key-input', KEY_PACKAGE);
    await page.click('#key-apply');
    await page.waitForSelector('#pay-status');
    issues.push(...await layoutIssues(page, 'package of an owner with the offer'));
    await open('/lysty/#complaint');
    await page.waitForSelector('#extra-gate');
    issues.push(...await layoutIssues(page, 'letter behind the gate for an owner'));

    // Власник розширеного пакета: усе відкрито.
    await page.evaluate(() => window.localStorage.setItem('vb.unlock.v1', JSON.stringify({ tier: 'extended' })));
    await open('/paket/');
    await page.waitForSelector('#paid-note');
    issues.push(...await layoutIssues(page, 'extended package'));
    await open('/lysty/#complaint');
    await page.waitForSelector('#extra-preview');
    issues.push(...await layoutIssues(page, 'letter of the extended package'));

    assert.deepEqual(issues, []);
    assert.deepEqual(problems.filter((line) => !line.includes('404')), []);
    await context.close();
  });
}

// Оплата через банк: відповідь про оплату стоїть під натиснутою кнопкою (і на синій картці, і на звичайній),
// на початку сторінки з двома кнопками та в блоці коду оплати.
for (const [device, viewport, scheme] of WINDOWS) {
  test(`the answers about a payment through the bank fit the ${device} and are readable in the ${scheme} theme`, async () => {
    const { context, page, problems } = await newPage(browser, { viewport, colorScheme: scheme });
    const issues = [];
    const json = (body, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });

    bankSite.setApi(() => json({ error: 'too_many' }, 429));
    await seedCase(page, bankSite.base, payableCase('person'));
    await page.goto(`${bankSite.base}/paket/`);
    await page.waitForSelector('#gate');
    for (const tier of ['package', 'letter']) {
      await page.click(`#pay-${tier}`);
      await page.waitForSelector(`#plan-${tier} #pay-status.notice--warn`);
      issues.push(...await layoutIssues(page, `refusal under the button of the ${tier}`));
    }

    // Рахунок чекає на гроші: повідомлення з двома кнопками на початку сторінки.
    await page.evaluate(() => window.localStorage.setItem('vb.pay.v1', JSON.stringify([{ invoiceId: 'inv1', tier: 'package', pageUrl: 'https://pay.example.test/inv1' }])));
    bankSite.setApi(() => json({ status: 'unpaid' }));
    await page.goto('about:blank');
    await page.goto(`${bankSite.base}/paket/`);
    await page.waitForSelector('#pay-continue');
    issues.push(...await layoutIssues(page, 'invoice that waits for the money'));

    await page.click('#code-box summary');
    await page.fill('#code-input', 'nema-takoho');
    await page.click('#code-apply');
    await page.waitForSelector('#code-box #pay-status.notice--warn');
    issues.push(...await layoutIssues(page, 'answer about a payment code'));

    assert.deepEqual(issues, []);
    assert.deepEqual(problems.filter((line) => !line.includes('429')), []);
    await context.close();
  });
}

// Картки з цінами стоять у ряд лише там, де кожній вистачає місця: перевіряємо проміжні ширини між телефоном і комп'ютером.
test('the cards with prices fit every width between a phone and a desktop', async () => {
  const issues = [];
  for (const width of [480, 719, 720, 768, 899, 900, 1039, 1040]) {
    const { context, page, problems } = await newPage(browser, { viewport: { width, height: 900 } });
    await page.goto(`${paidSite.base}/`);
    await page.waitForSelector('#plans');
    issues.push(...await layoutIssues(page, `home plans at ${width}`));
    const planColumns = await page.evaluate(() => getComputedStyle(document.querySelector('#plans')).gridTemplateColumns.split(' ').length);
    assert.equal(planColumns, width >= 1040 ? 4 : width >= 720 ? 2 : 1, `home plan columns at ${width}`);
    await seedCase(page, paidSite.base, payableCase('person'));
    await page.goto(`${paidSite.base}/paket/`);
    await page.waitForSelector('#gate');
    issues.push(...await layoutIssues(page, `gate at ${width}`));
    if (width >= 900) {
      // У ряд кнопки оплати стоять на одній лінії, хоч переліки в картках різної довжини.
      const bottoms = await page.evaluate(() => [...document.querySelectorAll('#gate .plan > .btn')].map((button) => Math.round(button.getBoundingClientRect().bottom)));
      // Рамка головної картки на піксель товща, тож допускаємо різницю у два пікселі.
      assert.ok(Math.max(...bottoms) - Math.min(...bottoms) <= 2, `pay buttons at ${width}: ${bottoms.join(', ')}`);
    }
    const columns = await page.evaluate(() => getComputedStyle(document.querySelector('#gate .grid')).gridTemplateColumns.split(' ').length);
    assert.equal(columns, width >= 900 ? 3 : 1, `gate columns at ${width}`);
    await page.evaluate(() => window.localStorage.setItem('vb.unlock.v1', JSON.stringify({ tier: 'letter' })));
    await page.goto(`${paidSite.base}/paket/`);
    await page.waitForSelector('#upgrade');
    issues.push(...await layoutIssues(page, `offers at ${width}`));
    assert.deepEqual(problems, []);
    await context.close();
  }
  assert.deepEqual(issues, []);
});

// Шапка, приклеєна до верху вікна, не повинна забирати помітну частину екрана.
test('the header stays at the top of the window only where it takes one row and the window is tall enough', async () => {
  const windows = [
    { name: 'phone', viewport: PHONE, stays: false },
    { name: 'small tablet, where the header takes two rows', viewport: { width: 600, height: 800 }, stays: false },
    { name: 'phone on its side', viewport: { width: 667, height: 375 }, stays: false },
    { name: 'large phone on its side', viewport: { width: 844, height: 390 }, stays: false },
    { name: 'tablet', viewport: { width: 768, height: 1024 }, stays: true },
    { name: 'desktop', viewport: DESKTOP, stays: true },
  ];
  const found = [];
  for (const item of windows) {
    const { context, page } = await newPage(browser, { viewport: item.viewport });
    await page.goto(`${site.base}/paket/`);
    await page.waitForSelector('#todo');
    const header = await page.evaluate(() => {
      const element = document.querySelector('.site-header');
      return { position: getComputedStyle(element).position, height: Math.round(element.getBoundingClientRect().height) };
    });
    if ((header.position === 'sticky') !== item.stays) found.push(`${item.name}: the header is ${header.position}`);
    if (header.position === 'sticky' && header.height > 64) found.push(`${item.name}: the sticky header is ${header.height}px tall`);
    await context.close();
  }
  assert.deepEqual(found, []);
});

// Назва сервісу й головна кнопка стоять у шапці поруч на будь-якій ширині. На найвужчих телефонах кнопка лишає одне слово.
test('the name of the service and the main button share the first row of the header at every width', async () => {
  const found = [];
  for (const width of [320, 340, 359, 360, 390, 480, 600, 719, 720, 768, 899, 999, 1000, 1280]) {
    const { context, page } = await newPage(browser, { viewport: { width, height: 800 } });
    await page.goto(`${site.base}/dlia-koho/`);
    await page.waitForSelector('.site-header__cta');
    found.push(...await layoutIssues(page, `header at ${width}`));
    const header = await page.evaluate(() => {
      // Міряємо сам напис, а не блок: блок може стиснутися, а напис вилізти з нього.
      const textBox = (element) => {
        const range = document.createRange();
        range.selectNodeContents(element);
        return range.getBoundingClientRect();
      };
      const name = textBox(document.querySelector('.site-header .brand__text strong'));
      const brand = document.querySelector('.site-header .brand').getBoundingClientRect();
      const button = document.querySelector('.site-header__cta');
      const box = button.getBoundingClientRect();
      const words = textBox(button);
      return {
        label: button.innerText.trim(),
        gap: Math.round(box.left - name.right),
        sameRow: Math.abs((brand.top + brand.bottom) / 2 - (box.top + box.bottom) / 2) < 8,
        wordsInside: words.left >= box.left + 8 && words.right <= box.right - 8,
        oneLine: words.height < 30,
      };
    });
    if (header.label !== (width < 360 ? 'Розібрати' : 'Розібрати запит')) found.push(`${width}: the button reads «${header.label}»`);
    if (!header.sameRow) found.push(`${width}: the button left the row of the name`);
    if (header.gap < 8) found.push(`${width}: ${header.gap}px between the name and the button`);
    if (!header.wordsInside || !header.oneLine) found.push(`${width}: the words of the button do not fit into it`);
    await context.close();
  }
  assert.deepEqual(found, []);
});

// Люди зі слабшим зором збільшують шрифт у налаштуваннях браузера. Сторінки мають перебудуватися під більший текст:
// нічого не вилазить за край вікна й не наїжджає одне на одне, а шапка лишається вгорі вікна тільки тоді, коли вміщається в один рядок.
const TABLET = { width: 768, height: 1024 };
const LARGE_TEXT = [
  [20, 'phone', PHONE],
  [24, 'phone', PHONE],
  [24, 'narrowest phone', NARROW],
  [20, 'tablet', TABLET],
  [24, 'tablet', TABLET],
  [24, 'desktop', DESKTOP],
  // Удвічі більший текст: до такого збільшення сторінка має лишатися придатною за правилами доступності.
  [32, 'desktop', DESKTOP],
];

for (const [font, device, viewport] of LARGE_TEXT) {
  test(`with the text enlarged to ${font}px every page and screen still fits the ${device}`, async () => {
    const { context, page, problems } = await newPage(browser, { viewport });
    const session = await context.newCDPSession(page);
    await session.send('Page.setFontSizes', { fontSizes: { standard: font, fixed: Math.round(font * 0.8125) } });
    const issues = [];
    await seedCase(page, site.base, fullCase('person'));
    for (const address of [...pagePaths(site.outDir), ...SCREENS.filter((screen) => screen.includes('#') || screen === '/paket/lyst/')]) {
      await page.goto('about:blank');
      await page.goto(`${site.base}${address}`);
      if (address === '/') assert.equal(await page.evaluate(() => getComputedStyle(document.documentElement).fontSize), `${font}px`);
      issues.push(...await layoutIssues(page, address));
    }
    // Шапка, що зайняла більше одного рядка, не має висіти над сторінкою й забирати екран.
    const header = await page.evaluate(() => {
      const middle = (selector) => {
        const rect = document.querySelector(selector).getBoundingClientRect();
        return (rect.top + rect.bottom) / 2;
      };
      return {
        position: getComputedStyle(document.querySelector('.site-header')).position,
        oneRow: Math.abs(middle('.site-header .brand') - middle('.site-header__cta')) < 8 && Math.abs(middle('.site-header .site-nav') - middle('.site-header__cta')) < 8,
      };
    });
    if (header.position === 'sticky' && !header.oneRow) issues.push('the header takes more than one row and still stays at the top of the window');
    assert.deepEqual(issues, []);
    assert.deepEqual(problems.filter((line) => !line.includes('404')), []);
    await context.close();
  });
}

// Межі розкладки задано в розмірах шрифту, тому вдвічі більший текст перебудовує сторінку так само, як удвічі вужче вікно:
// колонок стає менше, шапка переходить у два рядки, і словам не тісно.
test('text twice as large rebuilds a page the way a window half as wide does', async () => {
  const shape = async (font, viewport) => {
    const { context, page } = await newPage(browser, { viewport });
    const session = await context.newCDPSession(page);
    await session.send('Page.setFontSizes', { fontSizes: { standard: font, fixed: 13 } });
    await page.goto(`${site.base}/`);
    await page.waitForSelector('#plans');
    const found = await page.evaluate(() => {
      const columns = (selector) => getComputedStyle(document.querySelector(selector)).gridTemplateColumns.split(' ').length;
      return {
        header: getComputedStyle(document.querySelector('.site-header')).position,
        lineUnderName: getComputedStyle(document.querySelector('.site-header .brand__text span')).display !== 'none',
        firstScreen: columns('.hero__grid'),
        facts: columns('.hero__facts'),
        steps: columns('.numbered'),
        plans: columns('#plans'),
        situations: columns('.group .link-cards'),
        audiences: columns('.audience-groups'),
      };
    });
    await context.close();
    return found;
  };
  for (const [wide, narrow] of [[1280, 640], [1600, 800], [2000, 1000], [2400, 1200]]) {
    const large = await shape(32, { width: wide, height: 1200 });
    const usual = await shape(16, { width: narrow, height: 600 });
    assert.deepEqual(large, usual, `${wide}px with the text of 32px against ${narrow}px with the text of 16px`);
  }
  // Щоб порівняння не було порожнім: у найширшому з вікон сторінка справді стоїть у кілька колонок.
  const widest = await shape(16, { width: 1200, height: 600 });
  assert.deepEqual(widest, { header: 'sticky', lineUnderName: true, firstScreen: 2, facts: 4, steps: 3, plans: 4, situations: 3, audiences: 3 });
});

// Знахідка перевірки: назву кроку «Документи» на телефоні розірвано посеред слова («Докумен» і «ти»).
// Звичайне слово має або вміститися в рядок, або перейти на наступний цілим.
test('on a phone no word of a page or a screen is cut in the middle', async () => {
  for (const [name, viewport] of [['phone', PHONE], ['narrowest phone', NARROW]]) {
    const { context, page } = await newPage(browser, { viewport, colorScheme: 'light' });
    const issues = [];
    for (const pagePath of pagePaths(site.outDir)) {
      await page.goto(`${site.base}${pagePath}`);
      issues.push(...await cutWordIssues(page, `${name} ${pagePath}`));
    }
    for (const who of ['person', 'fop']) {
      await seedCase(page, site.base, { ...fullCase(who), demo: false });
      for (const address of [...SCREENS, '/lysty/#secrecy']) {
        await openFresh(page, address);
        await page.evaluate(() => { for (const block of document.querySelectorAll('[data-mount] details')) block.open = true; });
        issues.push(...await cutWordIssues(page, `${name} ${who} ${address}`));
      }
    }
    assert.deepEqual(issues, []);
    await context.close();
  }
});

// Знахідка перевірки: реєстр операцій на телефоні гортався лише разом з усім аркушем, і з клавіатури до нього не дійти.
test('on a phone the register of operations scrolls on its own and can be reached from the keyboard', async () => {
  const { context, page, problems } = await newPage(browser, { viewport: PHONE, colorScheme: 'light' });
  const ready = { ...setField(setField(demoCase('person', TODAY), 'withTable', true), 'truthConfirmed', true), demo: false };
  await seedCase(page, site.base, ready);
  await openFresh(page, '/servis/#lyst');

  const measure = () => page.evaluate(() => {
    const scroller = document.querySelector('#letter-preview .doc-scroll');
    const paper = document.querySelector('#letter-preview');
    return {
      table: scroller.scrollWidth - scroller.clientWidth,
      paper: paper.scrollWidth - paper.clientWidth,
      left: scroller.scrollLeft,
      tabIndex: scroller.tabIndex,
      role: scroller.getAttribute('role'),
      label: scroller.getAttribute('aria-label'),
    };
  });
  const before = await measure();
  assert.equal(before.table > 0, true, 'the table is wider than its block and scrolls inside it');
  assert.equal(before.paper, 0, 'the sheet itself does not move sideways');
  assert.deepEqual([before.tabIndex, before.role, before.label], [0, 'region', 'Таблиця: якщо не вміщується, гортайте її вбік']);

  await page.focus('#letter-preview .doc-scroll');
  await page.keyboard.press('ArrowRight');
  await page.waitForFunction(() => document.querySelector('#letter-preview .doc-scroll').scrollLeft > 0);
  assert.deepEqual(await layoutIssues(page, 'letter with the register'), []);
  assert.deepEqual(problems, []);
  await context.close();
});

// Посилання «до змісту» для клавіатури сховане над сторінкою, доки на нього не стане фокус.
// Зі збільшеним шрифтом воно вище й ширше: і тоді має ховатися цілком, а з фокусом лишатися в межах вікна.
test('the link that skips to the content stays out of sight until the keyboard reaches it, with any text size', async () => {
  for (const standard of [16, 32]) {
    const { context, page } = await newPage(browser, { viewport: NARROW, colorScheme: 'light' });
    const session = await context.newCDPSession(page);
    await session.send('Page.setFontSizes', { fontSizes: { standard, fixed: 13 } });
    await page.goto(`${site.base}/`);
    const box = () => page.evaluate(() => {
      const rect = document.querySelector('a.skip').getBoundingClientRect();
      return { top: rect.top, bottom: rect.bottom, left: rect.left, right: rect.right, width: document.documentElement.clientWidth };
    });
    const hidden = await box();
    assert.equal(hidden.bottom <= 0, true, `text ${standard}px: the link is above the window, its bottom is at ${hidden.bottom}`);
    await page.keyboard.press('Tab');
    assert.equal(await page.evaluate(() => document.activeElement.className), 'skip');
    const shown = await box();
    assert.equal(shown.top >= 0 && shown.left >= 0 && shown.right <= shown.width, true, `text ${standard}px: the focused link is inside the window: ${JSON.stringify(shown)}`);
    await context.close();
  }
});

// Знахідка перевірки: на телефоні зі шрифтом 150–200% слова рвалися посеред рядка без дефіса
// («фінмонітори/нгу», «Криптовал/юта»), а в шапці листа рвалися номер телефону й податковий номер.
// Слово, якому тісно, має переноситися за правилами мови, а номер стояти цілим.
test('with enlarged text on a phone a word that does not fit is carried over by the rules of the language, and the numbers in the header of the letter stay whole', async () => {
  for (const [name, viewport, standard] of [['phone 150%', PHONE, 24], ['phone 200%', PHONE, 32], ['narrowest phone 150%', NARROW, 24], ['narrowest phone 200%', NARROW, 32]]) {
    const { context, page } = await newPage(browser, { viewport, colorScheme: 'light' });
    const session = await context.newCDPSession(page);
    await session.send('Page.setFontSizes', { fontSizes: { standard, fixed: 13 } });
    const issues = [];
    for (const pagePath of ['/', '/rozbir/', '/sytuatsii/', '/dlia-koho/', '/pytannia/', '/sytuatsii/honorar-advokata/']) {
      await page.goto(`${site.base}${pagePath}`);
      issues.push(...await cutWordIssues(page, `${name} ${pagePath}`));
    }

    let c = { ...payableCase('person'), demo: false };
    c = setField(c, 'profile.taxId', '1234567890');
    c = setField(c, 'profile.phone', '+380501234567');
    await seedCase(page, site.base, c);
    await openFresh(page, '/servis/#lyst');
    issues.push(...await cutWordIssues(page, `${name} the last step`));
    // Номер у шапці листа не переноситься посеред цифр: кожен стоїть в одному рядку.
    const torn = await page.evaluate(() => {
      const found = [];
      const range = document.createRange();
      for (const line of document.querySelectorAll('#letter-preview .doc-right p')) {
        const node = line.firstChild;
        if (!node || node.nodeType !== Node.TEXT_NODE) continue;
        for (const match of node.data.matchAll(/[+\d][\d*]{5,}/g)) {
          range.setStart(node, match.index);
          range.setEnd(node, match.index + match[0].length);
          const rows = new Set([...range.getClientRects()].filter((rect) => rect.width > 0).map((rect) => Math.round(rect.top)));
          if (rows.size > 1) found.push(match[0]);
        }
      }
      return found;
    });
    assert.deepEqual(torn, [], `${name}: numbers in the header of the letter`);
    assert.deepEqual(issues, []);
    await context.close();
  }
});

// Знахідка перевірки: на телефоні 320 px зі шрифтом 200% картки розбору й рядки документів виїжджали вбік.
// Людина зі слабким зором збільшує шрифт у налаштуваннях браузера: сторінка має лишатися в межах екрана.
test('with the text twice as large every page and screen still fits the narrowest phone', async () => {
  const { context, page, problems } = await newPage(browser, { viewport: NARROW, colorScheme: 'light' });
  const session = await context.newCDPSession(page);
  await session.send('Page.setFontSizes', { fontSizes: { standard: 32, fixed: 26 } });
  const issues = [];
  const check = async (label) => { issues.push(...await layoutIssues(page, label)); };

  for (const pagePath of pagePaths(site.outDir)) {
    await page.goto(`${site.base}${pagePath}`);
    await check(pagePath);
  }
  for (const who of ['person', 'fop']) {
    // Справа власна, не приклад: унизу екранів є кнопка стирання.
    await seedCase(page, site.base, { ...longWordsCase(who), demo: false });
    for (const address of [...SCREENS, '/lysty/#secrecy']) {
      await openFresh(page, address);
      await page.evaluate(() => { for (const block of document.querySelectorAll('[data-mount] details')) block.open = true; });
      await check(`${who} ${address}`);
    }
  }
  assert.deepEqual(issues, []);
  assert.deepEqual(problems.filter((line) => !line.includes('404')), []);
  await context.close();
});
