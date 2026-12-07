import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { startSite, openBrowser, newPage, textOf, seedCase, analysedCase as analysed, caseWithOperation as withOperation, TODAY } from './helpers.mjs';
import { setField, addOp } from '../src/js/edit.js';
import { demoCase } from '../src/js/demo.js';
import { SOURCES } from '../src/js/sources.js';

let site;
let browser;

before(async () => {
  site = await startSite();
  browser = await openBrowser();
});

after(async () => {
  await browser.close();
  await site.close();
});

async function open(page, savedCase, step = '') {
  await seedCase(page, site.base, savedCase);
  await page.goto(`${site.base}/servis/${step ? `#${step}` : ''}`);
  await page.waitForSelector('#step-title');
}

// Елемент видно у вікні, і його не закриває шапка, що тримається вгорі.
const seenBelowHeader = (page, id) => page.waitForFunction((target) => {
  const box = document.getElementById(target);
  if (!box) return false;
  const header = document.querySelector('.site-header');
  const top = header && getComputedStyle(header).position === 'sticky' ? header.getBoundingClientRect().bottom : 0;
  const rect = box.getBoundingClientRect();
  return rect.top >= top - 1 && rect.top < window.innerHeight;
}, id);

function moneyValue(value) {
  return value.replace(/\s/g, ' ');
}

test('the builder has four steps with their own addresses', async () => {
  const { context, page, problems } = await newPage(browser);
  await open(page, analysed());

  assert.equal(await page.getAttribute('#step-link-dani', 'aria-current'), 'step');
  assert.equal(await textOf(page, '#step-title'), 'Хто відповідає банку');
  await page.fill('#p-name', 'Коваленко Олена Петрівна');
  await page.fill('#p-bank', 'АТ КБ «ПриватБанк»');
  await page.selectOption('#p-occupation', 'employed');
  await page.fill('#p-occupation-details', 'бухгалтер, ТОВ «Приклад»');

  await page.click('#step-next');
  await page.waitForURL(`${site.base}/servis/#operatsii`);
  await page.waitForFunction(() => document.querySelector('#step-title').textContent.includes('Операції'));
  assert.equal(await page.getAttribute('#step-link-operatsii', 'aria-current'), 'step');
  assert.equal(await page.getAttribute('#step-link-dani', 'aria-current'), null);
  assert.equal(await textOf(page, '#step-title'), 'Операції, про які питає банк');

  await page.goBack();
  await page.waitForFunction(() => document.querySelector('#step-title').textContent.includes('Хто'));
  assert.equal(await page.inputValue('#p-name'), 'Коваленко Олена Петрівна');
  assert.equal(await page.inputValue('#p-occupation'), 'employed');

  await page.click('#step-link-lyst');
  await page.waitForURL(`${site.base}/servis/#lyst`);
  await page.waitForFunction(() => document.querySelector('#step-title').textContent.includes('Лист'));
  assert.equal(await textOf(page, '#step-title'), 'Лист-пояснення');
  assert.equal(await page.locator('#step-next').count(), 0);
  assert.deepEqual(problems, []);
  await context.close();
});

test('an entrepreneur is asked about the business instead of the occupation', async () => {
  const { context, page, problems } = await newPage(browser);
  await open(page, analysed('fop', 'fop_clients'));

  assert.equal(await page.locator('#p-occupation').count(), 0);
  await page.selectOption('#f-group', '3');
  await page.fill('#f-activity', 'розробка сайтів');
  await page.selectOption('#f-staff', 'none');

  // Перемикання на особистий рахунок показує запитання для фізичної особи.
  await page.check('#b-who-person');
  assert.equal(await page.locator('#p-occupation').count(), 1);
  assert.equal(await page.locator('#f-group').count(), 0);
  assert.deepEqual(problems, []);
  await context.close();
});

test('switching the account type by mistake loses nothing: the kind and the document marks come back', async () => {
  const { context, page, problems } = await newPage(browser);
  let c = withOperation();
  c = setField(c, `ops.${c.ops[0].id}.docs.kinship`, 'have');
  await open(page, c);
  assert.equal(await page.locator('#switch-note').count(), 0);

  await page.check('#b-who-fop');
  const note = 'Після перемикання типу рахунку вид 1 операції став «Інше», а позначки документів до неї приховано. Нічого не втрачено: поверніть перемикач, і все відновиться. Якщо тип рахунку тепер правильний, оберіть вид кожної операції заново на кроці «Операції».';
  assert.equal(await textOf(page, '#switch-note'), note);
  await page.click('#step-link-operatsii');
  await page.waitForSelector('.op');
  assert.equal(await page.inputValue('.op [data-field="situation"]'), 'fop_other');
  assert.equal(await textOf(page, '#switch-note'), note);

  await page.click('#step-link-dani');
  await page.waitForSelector('#b-who-person');
  await page.check('#b-who-person');
  assert.equal(await page.locator('#switch-note').count(), 0);
  await page.click('#step-link-operatsii');
  await page.waitForSelector('.op');
  assert.equal(await page.inputValue('.op [data-field="situation"]'), 'family');
  await page.click('#step-link-dokumenty');
  await page.waitForSelector('.mark-row');
  assert.equal(await page.isChecked(`#doc-${c.ops[0].id}-kinship-have`), true);
  assert.deepEqual(problems, []);
  await context.close();
});

test('an operation is added, described and survives a reload', async () => {
  const { context, page, problems } = await newPage(browser);
  await open(page, analysed(), 'operatsii');

  assert.equal(await page.locator('.op').count(), 0);
  assert.equal(await page.inputValue('#op-add-situation'), 'family');
  await page.click('#op-add');
  assert.equal(await page.locator('.op').count(), 1);
  assert.equal(await page.evaluate(() => document.activeElement.dataset.field), 'date');

  const op = page.locator('.op').first();
  await op.locator('[data-field="date"]').fill('2026-11-05');
  await op.locator('[data-field="amount"]').fill('10000');
  await op.locator('[data-field="party"]').fill('Коваленко Марія Іванівна');
  await op.locator('[data-field="relation"]').fill('мати');
  await op.locator('[data-field="note"]').fill('допомога на ремонт квартири');
  assert.equal(await textOf(page, '.op__title'), '1. 05.11.2026 · 10 000,00 грн · Коваленко Марія Іванівна');
  // Після введення сума показана так, як піде в лист.
  assert.equal(moneyValue(await op.locator('[data-field="amount"]').inputValue()), '10 000,00');

  await page.reload();
  await page.waitForSelector('.op');
  const again = page.locator('.op').first();
  assert.equal(await again.locator('[data-field="date"]').inputValue(), '2026-11-05');
  assert.equal(moneyValue(await again.locator('[data-field="amount"]').inputValue()), '10 000,00');
  assert.equal(await again.locator('[data-field="party"]').inputValue(), 'Коваленко Марія Іванівна');
  assert.equal(await again.locator('[data-field="relation"]').inputValue(), 'мати');
  assert.equal(await again.locator('[data-field="note"]').inputValue(), 'допомога на ремонт квартири');
  assert.deepEqual(problems, []);
  await context.close();
});

test('an operation is removed only after a second click', async () => {
  const { context, page, problems } = await newPage(browser);
  await open(page, withOperation(), 'operatsii');

  assert.equal(await page.locator('.op').count(), 1);
  await page.click('[data-action="remove-op"]');
  assert.equal(await page.locator('.op').count(), 1);
  await page.click('[data-action="remove-op-no"]');
  assert.equal(await page.locator('[data-action="remove-op-yes"]').count(), 0);
  await page.click('[data-action="remove-op"]');
  await page.click('[data-action="remove-op-yes"]');
  assert.equal(await page.locator('.op').count(), 0);
  assert.deepEqual(problems, []);
  await context.close();
});

test('several operations of one kind are described as a series', async () => {
  const { context, page, problems } = await newPage(browser);
  await open(page, analysed('person', 'services'), 'operatsii');

  await page.click('#op-add');
  const op = page.locator('.op').first();
  assert.equal(await op.locator('[data-field="dateTo"]').count(), 0);
  await op.locator('input[data-field="series"][value="1"]').check();
  assert.equal(await op.locator('[data-field="count"]').inputValue(), '2');
  await op.locator('[data-field="date"]').fill('2026-11-01');
  await op.locator('[data-field="dateTo"]').fill('2026-11-20');
  await op.locator('[data-field="count"]').fill('9');
  await op.locator('[data-field="amount"]').fill('13500');
  await op.locator('[data-field="party"]').fill('учні');
  assert.equal(await textOf(page, '.op__title'), '1. 01.11.2026–20.11.2026 · 9 операцій · 13 500,00 грн · учні');

  await op.locator('input[data-field="series"][value="0"]').check();
  assert.equal(await op.locator('[data-field="dateTo"]').count(), 0);
  assert.equal(await textOf(page, '.op__title'), '1. 01.11.2026 · 13 500,00 грн · учні');

  // Знахідка перевірки: перемикач стирав дату останньої операції та кількість. Тепер їх відкладено,
  // і після повернення до серії вони на місці, навіть якщо сторінку тим часом оновили.
  await page.reload();
  await page.waitForSelector('.op');
  await page.locator('.op').first().locator('input[data-field="series"][value="1"]').check();
  assert.equal(await page.locator('.op').first().locator('[data-field="dateTo"]').inputValue(), '2026-11-20');
  assert.equal(await page.locator('.op').first().locator('[data-field="count"]').inputValue(), '9');
  assert.equal(await textOf(page, '.op__title'), '1. 01.11.2026–20.11.2026 · 9 операцій · 13 500,00 грн · учні');
  // Те саме стрілками на перемикачі: туди й назад.
  await page.locator('.op').first().locator('input[data-field="series"][value="1"]').focus();
  await page.keyboard.press('ArrowLeft');
  assert.equal(await page.locator('.op').first().locator('[data-field="dateTo"]').count(), 0);
  await page.keyboard.press('ArrowRight');
  assert.equal(await page.locator('.op').first().locator('[data-field="count"]').inputValue(), '9');
  assert.equal(await page.locator('.op').first().locator('[data-field="dateTo"]').inputValue(), '2026-11-20');
  assert.deepEqual(problems, []);
  await context.close();
});

test('the fields of an operation follow its kind and direction', async () => {
  const { context, page, problems } = await newPage(browser);
  await open(page, withOperation(), 'operatsii');

  const op = page.locator('.op').first();
  assert.equal(await textOf(page, 'label[for$="-party"]'), 'Хто переказав');
  assert.equal(await op.locator('[data-field="relation"]').count(), 1);

  await op.locator('input[data-field="dir"][value="out"]').check();
  assert.equal(await textOf(page, 'label[for$="-party"]'), 'Отримувач');

  await op.locator('[data-field="situation"]').selectOption('sale_items');
  await op.locator('input[data-field="dir"][value="in"]').check();
  assert.equal(await textOf(page, 'label[for$="-party"]'), 'Покупець');
  assert.equal(await op.locator('[data-field="relation"]').count(), 0);
  // Те, що людина вже ввела, не губиться.
  assert.equal(await op.locator('[data-field="party"]').inputValue(), 'Коваленко Марія Іванівна');

  // Операції, які сервіс не розбирає, не описуються.
  await op.locator('[data-field="situation"]').selectOption('crypto');
  assert.ok(await op.locator('.notice--warn').count());
  assert.equal(await op.locator('[data-field="note"]').count(), 0);
  assert.deepEqual(problems, []);
  await context.close();
});

// Знахідка перевірки: ФОП, якій заплатили на особисту картку, описала це як операції «рахунку ФОП».
test('the form says to choose the account the bank asks about, and the card of an operation carries the advice of its kind', async () => {
  const { context, page, problems } = await newPage(browser);
  let saved = analysed('fop', 'fop_clients');
  saved = addOp(saved, 'fop_clients').next;
  await open(page, saved);
  assert.match(await textOf(page, '#who-hint'), /Якщо ви ФОП, але банк питає про особисту картку, оберіть «Особистий»/);
  // Знахідка перевірки: адвокат шукала свій тип рахунку. Третього типу немає, тож форма каже, що обрати.
  assert.match(await textOf(page, '#who-hint'), /Адвокати, нотаріуси та інші самозайняті особи без ФОП обирають «Особистий» і рід занять «Проваджу незалежну професійну діяльність»\./);

  await page.click('#step-link-operatsii');
  await page.waitForSelector('.op');
  const op = page.locator('.op').first();
  assert.match(await op.locator('.op__tip').textContent(), /це окрема відповідь: рахунок «Особистий», вид операції «Оплата за мої послуги чи товари на особисту картку»/);
  // Порада належить до виду операції: у «Власні кошти підприємця» її немає.
  await op.locator('[data-field="situation"]').selectOption('fop_own');
  assert.equal(await op.locator('.op__tip').count(), 0);
  assert.deepEqual(problems, []);
  await context.close();
});

test('lines pasted from a statement become operations', async () => {
  const { context, page, problems } = await newPage(browser);
  await open(page, analysed(), 'operatsii');

  await page.click('#import-box summary');
  await page.fill('#import-text', '05.11.2026 Переказ від Марія К. +10 000,00 грн\n07.11.2026 Зарахування переказу 2 500,00\nрядок без дати');
  await page.click('#import-parse');
  assert.equal(await page.locator('#import-preview tbody tr').count(), 2);
  assert.equal(await textOf(page, '#import-status'), 'Розпізнано рядків: 2. Не розпізнано: 1.');
  // На телефоні таблиця гортається вбік у власному блоці: до нього можна дійти з клавіатури, і він названий.
  assert.equal(await page.locator('.table-scroll:has(#import-preview)[tabindex="0"][role="region"]').getAttribute('aria-label'), 'Розпізнані рядки виписки: якщо таблиця не вміщується, гортайте її вбік');

  await page.selectOption('#import-situation', 'family');
  await page.click('#import-add');
  assert.equal(await page.locator('.op').count(), 2);
  const first = page.locator('.op').first();
  assert.equal(await textOf(page, '.op__imported'), 'З виписки: Переказ від Марія К.');
  assert.equal(await first.locator('[data-field="date"]').inputValue(), '2026-11-05');
  assert.equal(moneyValue(await first.locator('[data-field="amount"]').inputValue()), '10 000,00');
  // Платника й суть операції сервіс не вгадує.
  assert.equal(await first.locator('[data-field="party"]').inputValue(), '');
  assert.equal(await first.locator('[data-field="note"]').inputValue(), '');
  assert.equal(await page.locator('#import-preview').count(), 0);
  assert.deepEqual(problems, []);
  await context.close();
});

test('a sum typed with a currency becomes an operation in that currency, not in hryvnias', async () => {
  const { context, page, problems } = await newPage(browser);
  const c = withOperation();
  const id = c.ops[0].id;
  await open(page, c, 'operatsii');

  const op = page.locator('.op').first();
  assert.equal(await op.locator('[data-field="ccy"]').inputValue(), 'UAH');
  assert.equal(await page.locator(`#op-${id}-uah-field`).isHidden(), true);

  await op.locator('[data-field="amount"]').fill('12000$');
  assert.equal(await op.locator('[data-field="ccy"]').inputValue(), 'USD');
  assert.equal(await page.locator(`#op-${id}-uah-field`).isHidden(), false);
  await op.locator('[data-field="amount"]').press('Tab');
  assert.equal(moneyValue(await op.locator('[data-field="amount"]').inputValue()), '12 000,00');
  assert.equal(await textOf(page, '.op__title'), '1. 05.11.2026 · 12 000,00 USD · Коваленко Марія Іванівна');

  await op.locator('[data-field="uah"]').fill('498000');
  await op.locator('[data-field="uah"]').press('Tab');
  assert.equal(moneyValue(await op.locator('[data-field="uah"]').inputValue()), '498 000,00');
  await page.click('#step-link-lyst');
  await page.waitForSelector('#letter-preview');
  assert.match(await textOf(page, '#letter-preview'), /05\.11\.2026, надходження 12 000,00 USD \(у гривневому еквіваленті 498 000,00 грн\)\./);
  assert.match(await textOf(page, '#letter-preview'), /на рахунок надійшло 12 000,00 USD \(1 операція\)/);

  // Валюту можна обрати й зі списку; для гривні еквівалент не потрібен.
  await page.click('#step-link-operatsii');
  await page.waitForSelector('.op');
  await page.locator('.op [data-field="ccy"]').selectOption('EUR');
  assert.equal(await textOf(page, '.op__title'), '1. 05.11.2026 · 12 000,00 EUR · Коваленко Марія Іванівна');
  assert.equal(await page.locator(`#op-${id}-uah-field`).isHidden(), false);
  await page.locator('.op [data-field="ccy"]').selectOption('UAH');
  assert.equal(await page.locator(`#op-${id}-uah-field`).isHidden(), true);
  assert.equal(await textOf(page, '.op__title'), '1. 05.11.2026 · 12 000,00 грн · Коваленко Марія Іванівна');
  assert.deepEqual(problems, []);
  await context.close();
});

test('the number and the date of the request named by the bank are offered and never filled in silently', async () => {
  const { context, page, problems } = await newPage(browser);
  let c = withOperation();
  c = setField(c, 'request.text', 'Запит № 45/12 від 20.11.2026. Просимо протягом 3 робочих днів надати документи щодо походження коштів.');
  await open(page, c);
  assert.equal(await page.inputValue('#r-number'), '');
  assert.equal(await page.inputValue('#r-date'), '');
  assert.equal(await textOf(page, '#request-found'), 'У повідомленні банку названо запит. Натисніть, щоб підставити: № 45/12 від 20.11.2026');

  await page.click('#request-found button');
  assert.equal(await page.inputValue('#r-number'), '45/12');
  assert.equal(await page.inputValue('#r-date'), '2026-11-20');
  assert.equal(await page.locator('#request-found').count(), 0);
  assert.equal(await page.evaluate(() => document.activeElement.id), 'r-number');
  await page.click('#step-link-lyst');
  await page.waitForSelector('#letter-preview');
  assert.match(await textOf(page, '#letter-preview'), /На запит банку від 20\.11\.2026 № 45\/12 надаю пояснення/);

  // Те, що людина вписала сама, сервіс не пропонує замінити: підказка лишається тільки для порожнього поля.
  await page.click('#step-link-dani');
  await page.waitForSelector('#r-number');
  await page.fill('#r-date', '');
  assert.equal(await textOf(page, '#request-found'), 'У повідомленні банку названо запит. Натисніть, щоб підставити: від 20.11.2026');
  await page.fill('#r-number', '99');
  await page.click('#request-found button');
  assert.equal(await page.inputValue('#r-number'), '99');
  assert.equal(await page.inputValue('#r-date'), '2026-11-20');
  assert.deepEqual(problems, []);
  await context.close();
});

test('a date that has not come yet is pointed out under the field and on the last step', async () => {
  const { context, page, problems } = await newPage(browser);
  const c = withOperation();
  const id = c.ops[0].id;
  await open(page, c, 'operatsii');
  const remark = `#op-${id}-date-error`;
  assert.equal(await page.locator(remark).isHidden(), true);
  // Календар браузера не пропонує днів, яких ще не було.
  assert.equal(await page.getAttribute(`#op-${id}-date`, 'max'), TODAY);

  await page.fill(`#op-${id}-date`, '2026-12-15');
  assert.equal(await textOf(page, remark), 'Ця дата ще не настала. Перевірте день, місяць і рік.');
  assert.equal(await page.getAttribute(`#op-${id}-date`, 'aria-invalid'), 'true');

  await page.click('#step-link-lyst');
  await page.waitForSelector('#todo');
  const item = page.locator('#todo li', { hasText: 'Операція 1: дата ще не настала.' });
  assert.equal(await item.count(), 1);
  await item.getByRole('link', { name: 'Виправити' }).click();
  await page.waitForFunction((field) => document.activeElement && document.activeElement.id === field, `op-${id}-date`);
  // Зауваження під полем лишається й після повернення на крок.
  assert.equal(await textOf(page, remark), 'Ця дата ще не настала. Перевірте день, місяць і рік.');

  // Сьогоднішній день не є майбутнім.
  await page.fill(`#op-${id}-date`, TODAY);
  assert.equal(await page.locator(remark).isHidden(), true);
  assert.equal(await page.getAttribute(`#op-${id}-date`, 'aria-invalid'), null);

  // Те саме з датою запиту на першому кроці.
  await page.click('#step-link-dani');
  await page.waitForSelector('#r-date');
  assert.equal(await page.getAttribute('#r-date', 'max'), TODAY);
  await page.fill('#r-date', '2027-11-27');
  assert.equal(await textOf(page, '#r-date-error'), 'Ця дата ще не настала. Перевірте день, місяць і рік.');
  await page.click('#step-link-lyst');
  await page.waitForSelector('#todo');
  assert.equal(await page.locator('#todo li', { hasText: 'Операція 1: дата ще не настала.' }).count(), 0);
  await page.locator('#todo li', { hasText: 'Дата запиту банку ще не настала.' }).getByRole('link', { name: 'Виправити' }).click();
  await page.waitForFunction(() => document.activeElement && document.activeElement.id === 'r-date');
  assert.deepEqual(problems, []);
  await context.close();
});

test('a sum that cannot be read is pointed out and never guessed', async () => {
  const { context, page, problems } = await newPage(browser);
  const c = withOperation();
  const id = c.ops[0].id;
  await open(page, c, 'operatsii');
  const amount = page.locator(`#op-${id}-amount`);
  const error = page.locator(`#op-${id}-amount-error`);
  assert.equal(await error.isHidden(), true);

  await amount.fill('1e6');
  await amount.press('Tab');
  assert.equal(await error.isHidden(), false);
  assert.equal(await textOf(page, `#op-${id}-amount-error`), 'Не вдалося прочитати суму. Введіть число, наприклад 12 500,50.');
  assert.equal(await amount.inputValue(), '1e6');
  assert.equal(await amount.getAttribute('aria-invalid'), 'true');
  assert.equal(await textOf(page, '.op__title'), '1. 05.11.2026 · Коваленко Марія Іванівна');

  // Після перемальовування екрана (обрано інший напрям) зауваження і введений текст лишаються на місці.
  await page.check(`#op-${id}-dir-out`);
  assert.equal(await page.locator(`#op-${id}-amount`).inputValue(), '1e6');
  assert.equal(await textOf(page, `#op-${id}-amount-error`), 'Не вдалося прочитати суму. Введіть число, наприклад 12 500,50.');

  await page.locator(`#op-${id}-amount`).fill('-5');
  await page.locator(`#op-${id}-amount`).press('Tab');
  assert.equal(await textOf(page, `#op-${id}-amount-error`), 'Сума має бути більшою за нуль. Напрям операції обирається окремо: «Надходження» або «Списання».');
  await page.locator(`#op-${id}-amount`).fill('0');
  await page.locator(`#op-${id}-amount`).press('Tab');
  assert.equal(await textOf(page, `#op-${id}-amount-error`), 'Сума має бути більшою за нуль.');

  // Суму, яку можна прочитати двояко, сервіс не робить ні тисячами, ні мільйонами.
  await page.locator(`#op-${id}-amount`).fill('450 000,000');
  await page.locator(`#op-${id}-amount`).press('Tab');
  assert.equal(await textOf(page, `#op-${id}-amount-error`), 'Не зрозуміло, де в цій сумі копійки: після коми чи крапки має бути щонайбільше дві цифри. Запишіть суму, наприклад, так: 450 000,00.');
  assert.equal(await page.locator(`#op-${id}-amount`).inputValue(), '450 000,000');
  assert.equal((await textOf(page, '.op__title')).includes('450'), false);

  await page.locator(`#op-${id}-amount`).fill('250');
  assert.equal(await page.locator(`#op-${id}-amount-error`).isHidden(), true);
  assert.equal(await page.locator(`#op-${id}-amount`).getAttribute('aria-invalid'), null);
  await page.locator(`#op-${id}-amount`).press('Tab');
  assert.equal(moneyValue(await page.locator(`#op-${id}-amount`).inputValue()), '250,00');
  assert.deepEqual(problems, []);
  await context.close();
});

test('lines of a statement in a foreign currency stay in that currency', async () => {
  const { context, page, problems } = await newPage(browser);
  await open(page, analysed('person', 'abroad'), 'operatsii');

  await page.click('#import-box summary');
  await page.fill('#import-text', '05.11.2026 SWIFT від ACME Inc. +1 200,00 USD\n07.11.2026 Зарахування переказу 2 500,00');
  await page.click('#import-parse');
  assert.deepEqual(
    (await page.locator('#import-preview tbody tr td:nth-child(2)').allTextContents()).map(moneyValue),
    ['+1 200,00 USD', '+2 500,00 грн'],
  );
  assert.equal(await textOf(page, '#import-status'), 'Розпізнано рядків: 2. Не розпізнано: 0.');
  assert.equal(await textOf(page, '#import-ccy-note'), 'Суми без позначки валюти вважаються гривневими: валюту можна змінити в кожній операції.');
  await page.click('#import-add');
  assert.deepEqual(await page.locator('.op [data-field="ccy"]').evaluateAll((list) => list.map((item) => item.value)), ['USD', 'UAH']);
  assert.deepEqual(problems, []);
  await context.close();
});

test('documents are marked for every operation and counted', async () => {
  const { context, page, problems } = await newPage(browser);
  await open(page, withOperation(), 'dokumenty');

  const row = page.locator('.mark-row').first();
  assert.match(await row.textContent(), /Документи про родинний зв’язок із платником/);
  assert.equal(await textOf(page, '#docs-summary'), 'Є: 0. Надам пізніше: 0. Немає: 0. Не позначено: 4.');
  await row.locator('input[value="have"]').check();
  await page.locator('.mark-row').nth(1).locator('input[value="will"]').check();
  await page.locator('.mark-row').nth(2).locator('input[value="have"]').check();
  assert.equal(await textOf(page, '#docs-summary'), 'Є: 2. Надам пізніше: 1. Немає: 0. Не позначено: 1.');
  await page.locator('.mark-row').nth(3).locator('input[value="none"]').check();
  assert.equal(await textOf(page, '#docs-summary'), 'Є: 2. Надам пізніше: 1. Немає: 1. Не позначено: 0.');

  // Назву документа для листа підібрано за тим, ким доводиться платник; її можна уточнити.
  const wording = page.locator('.mark-row').first().locator('[data-field="attach"]');
  assert.equal(await wording.inputValue(), 'Копія мого свідоцтва про народження');
  await wording.fill('Копія мого свідоцтва про народження та свідоцтва про шлюб');

  await page.reload();
  await page.waitForSelector('.mark-row');
  assert.equal(await page.locator('.mark-row').first().locator('input[value="have"]').isChecked(), true);
  assert.equal(await page.locator('.mark-row').first().locator('[data-field="attach"]').inputValue(), 'Копія мого свідоцтва про народження та свідоцтва про шлюб');
  assert.deepEqual(problems, []);
  await context.close();
});

// Знахідка перевірки: позначено «договір або публічна оферта», а лист писав «Копія договору з клієнтом».
test('a document that can be one of several kinds is named by the person with one tap, and the letter says exactly that', async () => {
  const { context, page, problems } = await newPage(browser);
  let saved = analysed('fop', 'fop_clients');
  saved = addOp(saved, 'fop_clients').next;
  const id = saved.ops[0].id;
  saved = setField(saved, `ops.${id}.date`, '2026-11-10');
  saved = setField(saved, `ops.${id}.amount`, '48000');
  saved = setField(saved, `ops.${id}.party`, 'покупці інтернет-магазину');
  saved = setField(saved, `ops.${id}.note`, 'оплата за товар на сайті');
  await open(page, saved, 'dokumenty');

  const row = page.locator('.mark-row', { hasText: 'Договір із клієнтом або публічна оферта' });
  assert.equal(await row.locator('[data-field="attach"]').count(), 0);
  await row.locator('input[value="have"]').check();
  const wording = row.locator('[data-field="attach"]');
  assert.equal(await wording.inputValue(), '');
  // Це прохання, а не помилка: людина ще нічого не зробила не так.
  assert.equal(await wording.getAttribute('aria-required'), 'true');
  assert.equal(await wording.getAttribute('aria-invalid'), null);
  assert.match(await row.locator('.field__ask').textContent(), /Оберіть нижче, який саме документ у вас є, або впишіть його назву/);
  assert.deepEqual(await row.locator('[data-action="doc-name"]').allTextContents(), ['Копія договору з клієнтом', 'Роздруківка публічної оферти']);

  // Поки назви немає, перевірка на останньому кроці веде сюди, а лист цього документа не згадує.
  await page.click('#step-link-lyst');
  await page.waitForSelector('#todo');
  assert.match(await textOf(page, '#todo'), /Операція 1: вкажіть, який саме документ у вас є: «Договір із клієнтом або публічна оферта»\. Виправити/);
  assert.doesNotMatch(await textOf(page, '#letter-preview'), /Підтвердження|договору з клієнтом|оферт/);
  await page.locator('#todo li', { hasText: 'який саме документ' }).getByRole('link', { name: 'Виправити' }).click();
  await page.waitForSelector('.mark-row');

  await row.getByRole('button', { name: 'Роздруківка публічної оферти' }).click();
  assert.equal(await wording.inputValue(), 'Роздруківка публічної оферти');
  assert.equal(await row.locator('.field__ask').isHidden(), true);

  // Власну назву теж можна вписати; поки поле порожнє, прохання повертається без перемальовування екрана.
  await wording.fill('');
  assert.equal(await row.locator('.field__ask').isVisible(), true);
  await wording.pressSequentially('Роздруківка публічної оферти з мого сайту');
  assert.equal(await row.locator('.field__ask').isHidden(), true);
  assert.equal(await row.getByRole('button', { name: 'Роздруківка публічної оферти' }).getAttribute('aria-pressed'), 'false');
  await row.getByRole('button', { name: 'Роздруківка публічної оферти' }).click();
  assert.equal(await row.getByRole('button', { name: 'Роздруківка публічної оферти' }).getAttribute('aria-pressed'), 'true');

  await page.click('#step-link-lyst');
  await page.waitForSelector('#letter-preview');
  const letter = await textOf(page, '#letter-preview');
  assert.match(letter, /Підтвердження: роздруківка публічної оферти\./);
  assert.doesNotMatch(letter, /договору з клієнтом/);
  assert.doesNotMatch(await textOf(page, '#todo'), /який саме документ/);
  assert.deepEqual(problems, []);
  await context.close();
});

test('a document with a ready name offers more exact ones, and the person may type an own name', async () => {
  const { context, page, problems } = await newPage(browser);
  let saved = analysed('person', 'salary');
  saved = addOp(saved, 'salary').next;
  await open(page, saved, 'dokumenty');

  const row = page.locator('.mark-row', { hasText: 'Декларація про майновий стан і доходи' });
  await row.locator('input[value="will"]').check();
  const wording = row.locator('[data-field="attach"]');
  assert.equal(await wording.inputValue(), 'Декларація про майновий стан і доходи');
  assert.equal(await row.locator('.field__ask').count(), 0);
  await row.getByRole('button', { name: 'Декларація про майновий стан і доходи з квитанцією про прийняття' }).click();
  assert.equal(await wording.inputValue(), 'Декларація про майновий стан і доходи з квитанцією про прийняття');

  // Довідка з роботи буває лише одна: вибирати там нема з чого.
  const plain = page.locator('.mark-row', { hasText: 'Довідка з місця роботи про доходи за період' });
  await plain.locator('input[value="have"]').check();
  assert.equal(await plain.locator('[data-action="doc-name"]').count(), 0);
  await plain.locator('[data-field="attach"]').fill('Довідка про доходи від ТОВ «Приклад»');

  await page.reload();
  await page.waitForSelector('.mark-row');
  assert.equal(await wording.inputValue(), 'Декларація про майновий стан і доходи з квитанцією про прийняття');
  assert.equal(await plain.locator('[data-field="attach"]').inputValue(), 'Довідка про доходи від ТОВ «Приклад»');
  assert.deepEqual(problems, []);
  await context.close();
});

test('the letter is shown as it is being composed', async () => {
  const { context, page, problems } = await newPage(browser);
  await open(page, withOperation(), 'lyst');

  const preview = () => textOf(page, '#letter-preview');
  assert.match(await preview(), /ЛИСТ-ПОЯСНЕННЯ/);
  assert.match(await preview(), /Клієнт: Коваленко Олена Петрівна/);
  assert.match(await preview(), /05\.11\.2026, надходження 10 000,00 грн\. Платник: Коваленко Марія Іванівна \(мати\)\. Суть операції: допомога на ремонт квартири\./);

  await page.check('#as-lawful');
  assert.match(await preview(), /Підтверджую, що кошти на моїх рахунках мають законне походження\./);
  // Запевнень, які для цієї справи правдою бути не можуть, сервіс не пропонує: тут немає ні оплати за послуги, ні гонорарів.
  assert.equal(await page.locator('#as-no_business').count(), 1);
  assert.equal(await page.locator('#as-fop_account').count(), 0);
  assert.equal(await page.locator('#as-advocate_secret').count(), 0);

  await page.fill('#extra-note', 'Переказ був разовим.');
  await page.waitForFunction(() => document.querySelector('#letter-preview').textContent.includes('Переказ був разовим.'));
  assert.equal(await page.evaluate(() => document.activeElement.id), 'extra-note');

  assert.equal(/РЕЄСТР ОПЕРАЦІЙ/.test(await preview()), false);
  await page.check('#with-table');
  assert.match(await preview(), /РЕЄСТР ОПЕРАЦІЙ/);

  // Без документів сервіс попереджає, але не забороняє йти далі.
  assert.match(await textOf(page, '#todo'), /Операція 1: немає жодного підтвердження/);
  assert.match(await textOf(page, '#todo'), /Обов’язкове заповнено\. Перечитайте лист і переходьте до пакета\./);
  assert.equal(await textOf(page, '#to-package'), 'Отримати пакет відповіді за 349 грн');
  // Поруч стоїть дешевший варіант. Під час тестового запуску в нього своя адреса: за нею лічильник відвідувань показує, що обрали саме лист.
  assert.equal(await textOf(page, '#to-letter'), 'Лише лист за 100 грн');
  assert.equal(await page.getAttribute('#to-letter', 'href'), '../paket/lyst/');
  assert.equal(await textOf(page, '#package-pitch'), 'У пакеті: лист-пояснення у Word, перелік документів під ваші операції та запити до платників.');
  assert.equal(await page.locator('#clip-note').count(), 0);
  await page.click('#to-package');
  await page.waitForURL(`${site.base}/paket/`);
  assert.deepEqual(problems, []);
  await context.close();
});

test('the last step promises requests to payers only when the case has somebody to ask', async () => {
  const { context, page, problems } = await newPage(browser);
  let c = withOperation();
  c = setField(c, `ops.${c.ops[0].id}.situation`, 'salary');
  await open(page, c, 'lyst');

  assert.equal(await textOf(page, '#package-pitch'), 'У пакеті: лист-пояснення у Word і перелік документів під ваші операції. Запитів до платників у цій справі немає: сервіс складає їх для названої людини, яка переказала вам гроші (рідні, друзі, позикодавець), і для документів, які підприємець ще має отримати від клієнта.');
  assert.deepEqual(problems, []);
  await context.close();
});

test('the last step names what is still missing and leads to the right step', async () => {
  const { context, page, problems } = await newPage(browser);
  await open(page, analysed(), 'lyst');

  const todo = await textOf(page, '#todo');
  assert.match(todo, /Вкажіть прізвище, ім’я та по батькові\./);
  assert.match(todo, /Додайте хоча б одну операцію\./);
  assert.equal(/Підтвердьте, що всі відомості/.test(todo), false);
  assert.equal(/Обов’язкове заповнено/.test(todo), false);
  await page.click('#todo a[href$="#operatsii"]');
  await page.waitForURL(`${site.base}/servis/#operatsii`);
  await page.waitForFunction(() => document.querySelector('#step-title').textContent.includes('Операції'));
  assert.deepEqual(problems, []);
  await context.close();
});

test('a new operation never starts as a kind the service refuses', async () => {
  const { context, page, problems } = await newPage(browser);
  // Підприємець без позначених ситуацій: раніше першою в списку стояла криптовалюта, і нова операція ставала відмовою.
  let c = setField(analysed('person', 'abroad'), 'who', 'fop');
  await open(page, c, 'operatsii');
  assert.equal(await page.inputValue('#op-add-situation'), 'fop_clients');
  await page.click('#op-add');
  assert.equal(await page.inputValue('.op [data-field="situation"]'), 'fop_clients');
  assert.equal(await page.locator('.op .notice--warn').count(), 0);
  // Рядки з виписки теж за замовчуванням стають оплатою від клієнтів.
  await page.click('#import-box summary');
  await page.fill('#import-text', '05.11.2026 Оплата за послуги +10 000,00 грн');
  await page.click('#import-parse');
  assert.equal(await page.inputValue('#import-situation'), 'fop_clients');

  // У розборі позначено лише криптовалюту: вид нової операції все одно той, з яким сервіс працює.
  c = setField(setField(analysed('fop', 'fop_clients'), 'situations.fop_clients', false), 'situations.crypto', true);
  await open(page, c, 'operatsii');
  assert.equal(await page.inputValue('#op-add-situation'), 'fop_clients');
  c = setField(setField(analysed('person', 'family'), 'situations.family', false), 'situations.crypto', true);
  await open(page, c, 'operatsii');
  assert.equal(await page.inputValue('#op-add-situation'), 'salary');
  assert.deepEqual(problems, []);
  await context.close();
});

test('on a phone an amount left in hryvnias beside a named currency is questioned at once', async () => {
  // Знахідка перевірки: цифрова клавіатура телефона не має «$», тож «12000» лишалося гривнями, хоча в описі стояли долари.
  const { context, page, problems } = await newPage(browser, { viewport: { width: 375, height: 740 } });
  await open(page, analysed('person', 'services'), 'operatsii');
  await page.click('#op-add');
  const op = page.locator('.op').first();
  const note = op.locator('[data-live="op-ccy"]');
  assert.equal(await op.locator('[data-field="amount"]').getAttribute('inputmode'), 'decimal');
  await op.locator('[data-field="amount"]').fill('12000');
  assert.equal((await note.textContent()).trim(), '');
  await op.locator('[data-field="note"]').fill('оплата за розробку сайту, 12 000 доларів');
  await page.waitForFunction(() => document.querySelector('.op [data-live="op-ccy"]').textContent.includes('долар США'));
  assert.equal((await note.textContent()).trim(), 'В описі названо іншу валюту (долар США), а суму записано в гривнях. Якщо операція була у валюті, змініть поле «Валюта».');
  // Те саме зауваження стоїть у перевірці на кроці листа.
  await op.locator('[data-field="ccy"]').selectOption('USD');
  await page.waitForFunction(() => document.querySelector('.op [data-live="op-ccy"]').textContent.trim() === '');
  assert.equal(await textOf(page, '.op__title'), '1. 12 000,00 USD');

  // Оплата з-за кордону: про валюту сервіс питає, щойно з'явилася сума.
  await open(page, analysed('fop', 'fop_abroad'), 'operatsii');
  await page.click('#op-add');
  await page.locator('.op [data-field="amount"]').fill('3500');
  await page.waitForFunction(() => document.querySelector('.op [data-live="op-ccy"]').textContent.includes('з-за кордону'));
  assert.equal((await page.locator('.op [data-live="op-ccy"]').textContent()).trim(), 'Надходження з-за кордону записано в гривнях. Якщо гроші надійшли в доларах, євро чи іншій валюті, змініть поле «Валюта».');
  await page.locator('.op [data-field="ccy"]').selectOption('EUR');
  await page.waitForFunction(() => document.querySelector('.op [data-live="op-ccy"]').textContent.trim() === '');
  assert.deepEqual(problems, []);
  await context.close();
});

test('a purchase is always a payment to the seller, so the direction is not asked', async () => {
  const { context, page, problems } = await newPage(browser);
  await open(page, analysed('person', 'purchase'), 'operatsii');

  assert.equal(await page.inputValue('#op-add-situation'), 'purchase');
  await page.click('#op-add');
  const op = page.locator('.op').first();
  assert.equal(await op.locator('[data-field="dir"]').count(), 0);
  assert.equal(await textOf(page, 'label[for$="-party"]'), 'Продавець');
  await op.locator('[data-field="date"]').fill('2026-10-14');
  await op.locator('[data-field="amount"]').fill('2400000');
  await op.locator('[data-field="party"]').fill('Мельничук Оксана Василівна');
  await op.locator('[data-field="note"]').fill('оплата за квартиру за договором купівлі-продажу');

  await page.click('#step-link-dokumenty');
  await page.waitForFunction(() => document.querySelector('#step-title').textContent.includes('Документи'));
  assert.match(await page.locator('.mark-row').first().textContent(), /Договір купівлі-продажу майна, за яке ви платите.*головний/s);

  await page.click('#step-link-lyst');
  await page.waitForFunction(() => document.querySelector('#step-title').textContent.includes('Лист'));
  assert.match(await textOf(page, '#letter-preview'), /14\.10\.2026, списання 2 400 000,00 грн\. Продавець: Мельничук Оксана Василівна\. Суть операції: оплата за квартиру за договором купівлі-продажу\./);
  assert.deepEqual(problems, []);
  await context.close();
});

// Знахідка другої повторної перевірки: сайт сам каже «якщо банк питає ще до угоди», але платіж, якого ще не було,
// не можна було описати чесно: майбутня дата давала зауваження, а лист казав «списання» і «з рахунку списано».
test('a payment that is not made yet is marked so, takes a future date and is worded as planned in the letter', async () => {
  const { context, page, problems } = await newPage(browser);
  const { saved, id } = caseWith('person', 'purchase', { amount: '700000', party: 'ТОВ «Забудовник»', note: 'оплата за квартиру за попереднім договором від 20.11.2026' });
  await open(page, saved, 'operatsii');
  const date = page.locator(`#op-${id}-date`);
  const mark = page.locator(`#op-${id}-planned`);
  assert.equal(await textOf(page, `label[for="op-${id}-date"]`), 'Дата');
  assert.equal(await page.locator(`label:has(#op-${id}-planned)`).textContent(), 'Платіж ще не проведено');
  assert.equal(await mark.isChecked(), false);

  // Майбутня дата без позначки: зауваження під полем каже, що робити, якщо платіж справді попереду.
  await date.fill('2026-12-05');
  await date.blur();
  assert.equal(await textOf(page, `#op-${id}-date-error`), 'Ця дата ще не настала. Перевірте день, місяць і рік. Якщо платіж ще попереду, позначте «Платіж ще не проведено».');
  await mark.check();
  await page.waitForFunction((target) => document.querySelector(`label[for="${target}"]`).textContent.includes('Запланована дата'), `op-${id}-date`);
  assert.equal(await page.inputValue(`#op-${id}-date`), '2026-12-05');
  assert.equal(await page.getAttribute(`#op-${id}-date`, 'aria-invalid'), null);
  assert.equal(await page.getAttribute(`#op-${id}-date`, 'max'), '2099-12-31');
  assert.equal(await page.locator(`#op-${id}-date-error`).count(), 0);
  // Фокус після перемальовування лишився на позначці.
  assert.equal(await page.evaluate(() => document.activeElement.id), `op-${id}-planned`);

  await toStep(page, 'lyst', 'Лист');
  await page.waitForSelector('#todo');
  assert.equal(await page.locator('#todo li', { hasText: 'дата ще не настала' }).count(), 0);
  const letter = moneyValue(await textOf(page, '#letter-preview'));
  assert.ok(letter.includes('Заплановане списання 700 000,00 грн, орієнтовно 05.12.2026: платіж ще не проведено. Продавець: ТОВ «Забудовник».'), letter);
  assert.ok(letter.includes('Заплановані платежі, яких ще не проведено: 700 000,00 грн (1 операція), з них:'), letter);
  assert.equal(letter.includes('з рахунку списано'), false);

  // Позначку знято: дата знову має бути минулою, і перевірка каже про це разом із підказкою.
  await toStep(page, 'operatsii', 'Операції');
  await page.locator(`#op-${id}-planned`).uncheck();
  await page.waitForFunction((target) => document.querySelector(`label[for="${target}"]`).textContent.trim() === 'Дата', `op-${id}-date`);
  assert.equal(await textOf(page, `#op-${id}-date-error`), 'Ця дата ще не настала. Перевірте день, місяць і рік. Якщо платіж ще попереду, позначте «Платіж ще не проведено».');
  await toStep(page, 'lyst', 'Лист');
  await page.waitForSelector('#todo');
  assert.equal(await page.locator('#todo li', { hasText: 'Операція 1: дата ще не настала. Перевірте день, місяць і рік. Якщо платіж ще попереду, позначте в операції «Платіж ще не проведено».' }).count(), 1);

  // У надходження такої позначки немає: воно або було, або його ще нема про що пояснювати.
  await open(page, withOperation(), 'operatsii');
  assert.equal(await page.locator('.op [data-field="planned"]').count(), 0);
  assert.deepEqual(problems, []);
  await context.close();
});

test('an advocate may leave the client unnamed, and the form says why', async () => {
  const { context, page, problems } = await newPage(browser);
  let saved = analysed('person', 'advocate');
  saved = setField(saved, 'profile.name', 'Савченко Ірина Миколаївна');
  saved = setField(saved, 'profile.bank', 'АТ «Ощадбанк»');
  await open(page, saved);

  // Адвокат обирає свій рід занять, і підказка до уточнення стає про свідоцтво.
  await page.selectOption('#p-occupation', 'independent');
  assert.equal(await textOf(page, '#p-occupation-details-hint'), 'Наприклад: адвокат, свідоцтво № 1234 від 12.03.2015');
  await page.fill('#p-occupation-details', 'адвокат, свідоцтво № 1234 від 12.03.2015');

  await page.click('#step-link-operatsii');
  await page.waitForFunction(() => document.querySelector('#step-title').textContent.includes('Операції'));
  await page.click('#op-add');
  const op = page.locator('.op').first();
  const party = op.locator('[data-field="party"]');
  assert.equal(await textOf(page, 'label[for$="-party"]'), 'Платник (необов’язково)');
  const hintId = await party.getAttribute('aria-describedby');
  assert.match(hintId, /-party-hint$/);
  assert.equal(await textOf(page, `#${hintId}`), 'Клієнта можна не називати: відомості про нього Рада адвокатів України відносить до адвокатської таємниці.');
  await op.locator('[data-field="date"]').fill('2026-11-05');
  await op.locator('[data-field="amount"]').fill('20000');
  await op.locator('[data-field="note"]').fill('гонорар за правничу допомогу');

  await page.click('#step-link-lyst');
  await page.waitForFunction(() => document.querySelector('#step-title').textContent.includes('Лист'));
  const letter = await textOf(page, '#letter-preview');
  assert.match(letter, /Я, Савченко Ірина Миколаївна, проваджу незалежну професійну діяльність: адвокат, свідоцтво № 1234 від 12\.03\.2015\./);
  assert.match(letter, /05\.11\.2026, надходження 20 000,00 грн\. Суть операції: гонорар за правничу допомогу\./);
  assert.equal(/Платник:/.test(letter), false);
  // Адвокатові не пропонують слів підприємця, зате є речення про таємницю: позначене, воно стає в лист.
  assert.equal(await page.locator('#as-fop_account').count(), 0);
  assert.equal(await page.locator('#as-no_business').count(), 0);
  assert.equal(await page.locator('#as-independent_taxes').count(), 1);
  await page.check('#as-advocate_secret');
  await page.check('#as-advocate_notice');
  await page.waitForFunction(() => document.querySelector('#letter-preview').textContent.includes('адвокатську таємницю відповідно до статей 21–23'));
  // Кожне запевнення стоїть у листі окремим абзацом.
  assert.match(await textOf(page, '#letter-preview'), /тому до відповіді їх не додаю\.Щодо таких документів надаю окреме повідомлення про адвокатську таємницю\./);
  // Порожнє поле платника тут не помилка, а про ризики сказано прямо.
  const todo = await textOf(page, '#todo');
  assert.equal(/заповніть поле/.test(todo), false);
  assert.match(todo, /Обов’язкове заповнено\. Перечитайте лист і переходьте до пакета\./);
  assert.match(todo, /Поради для цієї ситуації є позицією Ради адвокатів України, а не банку\./);
  assert.deepEqual(problems, []);
  await context.close();
});

// Знахідка перевірки: речення про таємницю стояли серед запевнень, а про те, що саме повідомлення
// входить лише до розширеного пакета, на цьому кроці не було ні слова.
test('the words about advocate secrecy have a block of their own, which says where the notice itself is', async () => {
  const { context, page, problems } = await newPage(browser);
  let saved = analysed('person', 'advocate');
  saved = setField(saved, 'profile.name', 'Савченко Ірина Миколаївна');
  saved = setField(saved, 'profile.bank', 'АТ «Ощадбанк»');
  saved = addOp(saved, 'advocate').next;
  const id = saved.ops[0].id;
  saved = setField(saved, `ops.${id}.date`, '2026-11-05');
  saved = setField(saved, `ops.${id}.amount`, '20000');
  saved = setField(saved, `ops.${id}.note`, 'гонорар за правничу допомогу');
  await open(page, saved, 'lyst');

  assert.equal(await textOf(page, '#secrecy-card h3'), 'Адвокатська таємниця');
  assert.equal(await page.locator('#secrecy-card #as-advocate_secret').count(), 1);
  assert.equal(await page.locator('#secrecy-card #as-advocate_notice').count(), 1);
  assert.equal(await page.locator('#assurances-card #as-advocate_secret').count(), 0);
  assert.equal(await page.locator('#assurances-card #as-lawful').count(), 1);
  // Адвокатові з самими гонорарами не пропонують другого речення про податки.
  assert.equal(await page.locator('#as-declare').count(), 0);
  assert.equal(await page.locator('#as-independent_taxes').count(), 1);
  const hint = await textOf(page, '#secrecy-hint');
  assert.match(hint, /Якщо позначаєте друге речення, додайте до відповіді саме повідомлення: лист назве його серед додатків\./);
  assert.match(hint, /Сервіс складає його в розділі «Листи»/);
  assert.equal(await textOf(page, '#secrecy-hint .tag'), 'розширений пакет, зараз безкоштовно');
  assert.equal(await page.getAttribute('#secrecy-hint a', 'href'), '../lysty/#secrecy');

  await page.check('#as-advocate_secret');
  await page.check('#as-advocate_notice');
  await page.waitForFunction(() => document.querySelector('#letter-preview').textContent.includes('Повідомлення про адвокатську таємницю.'));
  const letter = await textOf(page, '#letter-preview');
  assert.match(letter, /3\. Адвокатська таємниця.*рахунки та інші документи, пов’язані з наданням правничої допомоги клієнтам.*4\. Додатки.*Повідомлення про адвокатську таємницю\./s);
  assert.equal(/Запевнення/.test(letter), false);

  // Посилання веде до самого повідомлення на сторінці листів.
  await page.click('#secrecy-hint a');
  await page.waitForURL(`${site.base}/lysty/#secrecy`);
  await page.waitForFunction(() => document.querySelector('h1, h2') !== null);
  assert.match(await textOf(page, 'main'), /Повідомлення про адвокатську таємницю/);
  assert.deepEqual(problems, []);
  await context.close();
});

// У справі без гонорарів окремого блоку про таємницю немає.
test('a case without an advocate fee shows no block about advocate secrecy', async () => {
  const { context, page, problems } = await newPage(browser);
  await open(page, withOperation(), 'lyst');
  assert.equal(await page.locator('#secrecy-card').count(), 0);
  assert.equal(await page.locator('#assurances-card #as-lawful').count(), 1);
  // Переказ від матері: обіцянки задекларувати дохід серед запевнень немає.
  assert.equal(await page.locator('#as-declare').count(), 0);
  assert.deepEqual(problems, []);
  await context.close();
});

test('where the other party must be named, the field is not marked as optional', async () => {
  const { context, page, problems } = await newPage(browser);
  await open(page, withOperation(), 'operatsii');

  assert.equal(await textOf(page, 'label[for$="-party"]'), 'Хто переказав');
  assert.equal(await page.locator('.op [data-field="party"]').getAttribute('aria-describedby'), null);
  assert.equal(await page.locator('[id$="-party-hint"]').count(), 0);
  assert.deepEqual(problems, []);
  await context.close();
});

test('a description that names cryptocurrency is refused on the spot, whatever kind was chosen', async () => {
  const { context, page, problems } = await newPage(browser);
  const c = withOperation();
  const id = c.ops[0].id;
  await open(page, c, 'operatsii');

  assert.equal(await page.locator(`#op-${id}-guard .notice`).count(), 0);
  await page.fill(`#op-${id}-note`, 'продаж USDT через P2P на Binance');
  await page.waitForSelector(`#op-${id}-guard .notice`);
  assert.match(await textOf(page, `#op-${id}-guard`), /^Сервіс не розбирає такі випадки\s*В описі згадано «usdt», «binance»\. Пояснень щодо криптовалюти та P2P-обміну сервіс не складає: для таких операцій потрібен юрист, який працює з банками\. Приберіть цю операцію з пакета: решту сервіс оформить\. Не прибирайте слово лише заради листа: за неправдиві відомості банк зобов’язаний відмовити в обслуговуванні\. Якщо ж операція з криптовалютою не пов’язана, виправте опис: слова про криптовалюту сервіс приймає лише в реченні, яке прямо заперечує зв’язок із нею, як-от «Операція не пов’язана з криптовалютою\.»$/);
  // Знахідка повторної перевірки: слова «без» чи «жодних» поруч зі згадкою вимикали відмову.
  for (const text of ['Продав без посередників свої USDT покупцям на Binance P2P', 'Жодних інших надходжень крім оплати за USDT на Binance не було', 'Надходження за USDT - не пов’язані з підприємницькою діяльністю', 'продав 7000USDT', 'оплата від покупців на P2P']) {
    await page.fill(`#op-${id}-note`, text);
    await page.waitForFunction((opId) => document.querySelector(`#op-${opId}-guard .notice`) !== null, id);
  }
  // Чесне заперечення окремим реченням відмови не дає.
  await page.fill(`#op-${id}-note`, 'Повернення боргу від брата. Операція не пов’язана з криптовалютою.');
  await page.waitForFunction((opId) => document.querySelector(`#op-${opId}-guard .notice`) === null, id);
  await page.fill(`#op-${id}-note`, 'продаж USDT через P2P на Binance');
  await page.waitForSelector(`#op-${id}-guard .notice`);
  // Екран не перемальовано: курсор лишився в полі, де людина друкує.
  assert.equal(await page.evaluate(() => document.activeElement.id), `op-${id}-note`);

  // На останньому кроці листа немає: замість нього відмова, перевірка каже, де згадка, а кнопки до пакета немає.
  await page.click('#step-link-lyst');
  await page.waitForSelector('#letter-refused');
  assert.equal(await page.locator('#letter-preview').count(), 0);
  assert.match(await textOf(page, '#letter-refused'), /^Лист не складено\s*У справі згадано криптовалюту або P2P-обмін\. Таких пояснень сервіс не складає: для них потрібен юрист, який працює з банками\. Перевірка нижче показує, де саме згадка і що з нею зробити\.\s*Адвоката можна шукати в Єдиному реєстрі адвокатів України на сайті Національної асоціації адвокатів України\. У розширеному пошуку є область і юридичні практики, серед них «Банківське та фінансове право», а ще позначки «Pro bono» і «Надає БПД» \(безоплатну правничу допомогу\)\. Джерело: Національна асоціація адвокатів України\.\s*Право на безоплатну вторинну правничу допомогу мають визначені категорії громадян\. Чи належите ви до них і які документи потрібні, можна з’ясувати за номером системи безоплатної правничої допомоги 0 800 213 103 \(безкоштовно, у будні з 8:00 до 18:00\)\. Джерело: Судова влада України, 21\.08\.2026\.\s*Поки шукаєте юриста, можна письмово попросити банк продовжити строк відповіді: «Клопотання про продовження строку»\.$/);
  // Знахідка другої повторної перевірки: банк у цій справі сам назвав, яких документів чекає, тож лист
  // «Запит про причину обмеження» («переліку… банк не надіслав») був би неправдою, і екран його не радить.
  assert.deepEqual(await page.locator('#letter-refused a').evaluateAll((links) => links.map((link) => link.getAttribute('href'))), [SOURCES.erau.url, SOURCES.legal_aid.url, '../lysty/#extension']);
  assert.match(await textOf(page, '#todo'), /Операція 1: в описі згадано «usdt», «binance»\. Приберіть цю операцію з пакета\. Якщо вона з криптовалютою не пов’язана, виправте опис: слова про криптовалюту сервіс приймає лише в реченні, яке прямо заперечує зв’язок із нею, як-от «Операція не пов’язана з криптовалютою\.»/);
  // Чому сервіс відмовляє, сказано один раз, у повідомленні над переліком.
  assert.equal(/не складає|юрист/.test(await textOf(page, '#todo')), false);
  assert.equal(await page.locator('#to-package').count(), 0);
  assert.equal(await page.locator('#to-letter').count(), 0);
  assert.equal(/ЛИСТ-ПОЯСНЕННЯ|продаж USDT/.test(await textOf(page, 'main')), false);

  // Згадку прибрано: лист і дорога до пакета повертаються.
  await page.click('#todo a[href$="#operatsii"]');
  await page.waitForSelector(`#op-${id}-note`);
  await page.fill(`#op-${id}-note`, 'допомога на ремонт квартири');
  await page.waitForFunction((opId) => !document.querySelector(`#op-${opId}-guard .notice`), id);
  await page.click('#step-link-lyst');
  await page.waitForSelector('#letter-preview');
  assert.match(await textOf(page, '#letter-preview'), /Суть операції: допомога на ремонт квартири\./);
  assert.equal(await page.locator('#letter-refused').count(), 0);
  assert.equal(await page.locator('#to-package').count(), 1);
  assert.deepEqual(problems, []);
  await context.close();
});

// Знахідка другої повторної перевірки: «Оплата за групові TRX-тренування. Операція не пов’язана з криптовалютою.»
// все одно давало відмову, тож тренер не міг ні прибрати слово, ні заперечити його.
test('a word that only looks like a coin asks for one sentence of denial and then lets the letter through', async () => {
  const { context, page, problems } = await newPage(browser);
  const c = withOperation();
  const id = c.ops[0].id;
  await open(page, c, 'operatsii');

  await page.fill(`#op-${id}-note`, 'Оплата за групові TRX-тренування');
  await page.waitForSelector(`#op-${id}-guard .notice`);
  assert.match(await textOf(page, `#op-${id}-guard`), /^Уточніть, чи це про криптовалюту\s*В описі згадано «trx»: це слово буває й про криптовалюту\. Пояснень щодо криптовалюти та P2P-обміну сервіс не складає: для таких операцій потрібен юрист, який працює з банками\. Якщо операція з криптовалютою не пов’язана, допишіть до опису окреме речення: «Операція не пов’язана з криптовалютою\.» Якщо пов’язана, приберіть її з пакета: решту сервіс оформить\. Неправдивого речення не дописуйте: за неправдиві відомості банк зобов’язаний відмовити в обслуговуванні\.$/);
  // Саме це речення зауваження й знімає, а без нього воно повертається.
  await page.fill(`#op-${id}-note`, 'Оплата за групові TRX-тренування. Операція не пов’язана з криптовалютою.');
  await page.waitForFunction((opId) => document.querySelector(`#op-${opId}-guard .notice`) === null, id);
  await page.fill(`#op-${id}-note`, 'Оплата за групові TRX-тренування');
  await page.waitForSelector(`#op-${id}-guard .notice`);

  // На останньому кроці листа ще немає, але екран каже не «шукайте юриста», а чого бракує.
  await page.click('#step-link-lyst');
  await page.waitForSelector('#letter-refused');
  assert.match(await textOf(page, '#letter-refused'), /^Лист не складено\s*У справі є слово, яке буває й про криптовалюту чи P2P-обмін, а таких пояснень сервіс не складає: для них потрібен юрист, який працює з банками\. Якщо ваші операції з криптовалютою не пов’язані, досить одного речення: перевірка нижче показує, де це слово і що дописати\.$/);
  assert.equal(await page.locator('#letter-refused a').count(), 0);
  assert.match(await textOf(page, '#todo'), /Операція 1: в описі згадано «trx»: це слово буває й про криптовалюту\. Якщо операція з криптовалютою не пов’язана, допишіть до опису окреме речення: «Операція не пов’язана з криптовалютою\.» Якщо пов’язана, приберіть її з пакета\./);
  assert.equal(await page.locator('#to-package').count(), 0);

  // Речення про всі операції в полі «Що ще варто знати банку» повертає лист, не сходячи з кроку.
  await page.fill('#extra-note', 'Операції не пов’язані з криптовалютою.');
  await page.waitForSelector('#letter-preview');
  assert.match(await textOf(page, '#letter-preview'), /Суть операції: Оплата за групові TRX-тренування\./);
  assert.match(await textOf(page, '#letter-preview'), /Операції не пов’язані з криптовалютою\./);
  await page.waitForSelector('#to-package');
  // І картка операції про це речення знає: зауваження в ній немає.
  await page.click('#step-link-operatsii');
  await page.waitForSelector(`#op-${id}-note`);
  assert.equal(await page.locator(`#op-${id}-guard .notice`).count(), 0);
  assert.deepEqual(problems, []);
  await context.close();
});

// Знахідка другої повторної перевірки: банк писав про «ознаки P2P-обміну віртуальних активів», а перевірка
// казала «Обов’язкове заповнено», про криптовалюту ні слова.
test('when the bank asks about cryptocurrency the last step reminds to answer it and offers the sentence', async () => {
  const { context, page, problems } = await newPage(browser);
  let c = withOperation();
  c = setField(c, 'request.text', 'Просимо пояснити надходження, які мають ознаки P2P-обміну віртуальних активів.');
  await open(page, c, 'lyst');

  await page.waitForSelector('#letter-preview');
  assert.match(await textOf(page, '#todo'), /Банк у запиті згадує криптовалюту або P2P-обмін, а у вашій відповіді про це нічого немає\. Якщо ваші операції з ними не пов’язані, напишіть у полі «Що ще варто знати банку» окреме речення: «Операції не пов’язані з криптовалютою чи P2P-обміном\.» Якщо пов’язані, такої відповіді сервіс не складає: потрібен юрист, який працює з банками\./);
  // Третя повторна перевірка: без відповіді на питання банку це вже не нагадування, а те, що треба виправити.
  assert.match(await textOf(page, '#todo'), /Треба виправити: Банк у запиті згадує криптовалюту/);
  await page.fill('#extra-note', 'Операції не пов’язані з криптовалютою.');
  await page.waitForFunction(() => !document.querySelector('#todo').textContent.includes('Банк у запиті згадує криптовалюту'));
  assert.match(await textOf(page, '#letter-preview'), /Операції не пов’язані з криптовалютою\./);
  assert.deepEqual(problems, []);
  await context.close();
});

test('cryptocurrency named in the additional note takes the letter away while it is being typed', async () => {
  const { context, page, problems } = await newPage(browser);
  await open(page, withOperation(), 'lyst');

  await page.waitForSelector('#letter-preview');
  await page.fill('#extra-note', 'Решту коштів отримав від продажу USDT.');
  await page.waitForSelector('#letter-refused');
  assert.equal(await page.locator('#letter-preview').count(), 0);
  assert.equal(await page.evaluate(() => document.activeElement.id), 'extra-note');
  await page.waitForFunction(() => document.querySelector('#todo').textContent.includes('У полі «Що ще варто знати банку» згадано «usdt».'));
  assert.equal(await page.locator('#to-package').count(), 0);

  // Чесне заперечення відмовою не є: банк міг прямо запитати про криптовалюту.
  await page.fill('#extra-note', 'З криптовалютою операції не пов’язані.');
  await page.waitForSelector('#letter-preview');
  assert.match(await textOf(page, '#letter-preview'), /З криптовалютою операції не пов’язані\./);
  await page.waitForSelector('#to-package');
  assert.deepEqual(problems, []);
  await context.close();
});

test('a statement line that names a crypto exchange marks the operation as refused', async () => {
  const { context, page, problems } = await newPage(browser);
  await open(page, analysed(), 'operatsii');

  await page.click('#import-box summary');
  await page.fill('#import-text', '11.10.2026 BINANCE P2P +20 000,00 грн');
  await page.click('#import-parse');
  await page.click('#import-add');
  await page.waitForSelector('.op');
  assert.match(await textOf(page, '.op [data-live="op-guard"]'), /У рядку виписки згадано «binance»\..*Якщо рядок не про криптовалюту, видаліть операцію й додайте її вручну, без рядка виписки\. Не робіть цього лише заради листа: за неправдиві відомості банк зобов’язаний відмовити в обслуговуванні\.$/);
  assert.deepEqual(problems, []);
  await context.close();
});

// Знахідка перевірки: клієнти мали документи, яких немає в переліку («Звіт про оцінку», «Декларація НАЗК»).
test('a document the list does not have is named in own words and stands among the attachments of the letter', async () => {
  const { context, page, problems } = await newPage(browser);
  const saved = withOperation();
  await open(page, saved, 'dokumenty');

  const id = `own-${saved.ops[0].id}`;
  const own = page.locator(`#${id}`);
  assert.equal(await textOf(page, `label[for="${id}"]`), 'Інші документи, яких немає в переліку (необов’язково)');
  assert.match(await textOf(page, `#${id}-hint`), /Кожен документ з нового рядка/);
  // Поле приймає рівно стільки, скільки збереже справа: зайвого браузер не дасть набрати.
  assert.equal(await own.getAttribute('maxlength'), '600');
  await own.click();
  await page.keyboard.type('Звіт про оцінку майна');
  await page.keyboard.press('Enter');
  await page.keyboard.type('Декларація НАЗК');
  // Підсумок оновлюється, поки людина друкує, а курсор лишається в полі.
  await page.waitForFunction(() => document.querySelector('#docs-summary').textContent.startsWith('Є: 2.'));
  assert.equal(await textOf(page, '#docs-summary'), 'Є: 2. Надам пізніше: 0. Немає: 0. Не позначено: 4.');
  assert.equal(await page.evaluate(() => document.activeElement.id), id);

  await page.reload();
  await page.waitForSelector('.mark-row');
  assert.equal(await own.inputValue(), 'Звіт про оцінку майна\nДекларація НАЗК');

  await page.click('#step-next');
  await page.waitForSelector('#letter-preview');
  const letter = await textOf(page, '#letter-preview');
  assert.match(letter, /Підтвердження: звіт про оцінку майна; декларація НАЗК\./);
  assert.match(letter, /Додатки.*Звіт про оцінку майна.*Декларація НАЗК/s);
  // Власний документ є підтвердженням: зауваження про те, що їх немає, зникає.
  assert.doesNotMatch(await textOf(page, '#todo'), /немає жодного підтвердження/);
  assert.deepEqual(problems, []);
  await context.close();
});

// Знахідка перевірки: клієнти просили готову фразу «прошу зняти обмеження».
test('a ready phrase is added to the note with one tap and taken back with the second', async () => {
  const { context, page, problems } = await newPage(browser);
  // Банк лише просить документи: про обмеження в його тексті ні слова, тож і фрази «зняти обмеження» немає.
  await open(page, withOperation(), 'lyst');
  assert.equal(await page.locator('#phrase-unblock').count(), 0);

  const restricted = 'Операції за Вашим рахунком обмежено. Просимо протягом 3 робочих днів надати документи, що підтверджують джерела походження коштів.';
  await open(page, setField(withOperation(), 'request.text', restricted), 'lyst');
  const unblock = page.locator('#phrase-unblock');
  assert.equal(await unblock.textContent(), 'Прохання зняти обмеження');
  assert.equal(await unblock.getAttribute('aria-pressed'), 'false');
  // На особистому рахунку фрази про покупців і накладні немає.
  assert.equal(await page.locator('#phrase-retail').count(), 0);

  await page.fill('#extra-note', 'Переказ був разовим.');
  await unblock.click();
  const phrase = 'Прошу врахувати надані пояснення й документи та зняти обмеження з мого рахунку.';
  assert.equal(await page.inputValue('#extra-note'), `Переказ був разовим.\n${phrase}`);
  assert.equal(await unblock.getAttribute('aria-pressed'), 'true');
  assert.equal((await textOf(page, '#letter-preview')).includes(`Переказ був разовим.${phrase}`), true);
  // Фокус лишається на кнопці, тож друге натискання прибирає фразу.
  assert.equal(await page.evaluate(() => document.activeElement.id), 'phrase-unblock');
  await page.keyboard.press('Enter');
  assert.equal(await page.inputValue('#extra-note'), 'Переказ був разовим.');
  assert.equal(await unblock.getAttribute('aria-pressed'), 'false');
  assert.equal((await textOf(page, '#letter-preview')).includes(phrase), false);

  // Фразу, яку людина дописала сама, кнопка теж бачить.
  await page.fill('#extra-note', phrase);
  await page.waitForFunction(() => document.querySelector('#phrase-unblock').getAttribute('aria-pressed') === 'true');

  // Якщо фраза не вміщується, текст лишається, як був, і сервіс каже чому.
  await page.fill('#extra-note', 'я'.repeat(950));
  await unblock.click();
  assert.equal(await page.inputValue('#extra-note'), 'я'.repeat(950));
  assert.equal(await textOf(page, '#toast'), 'Фраза не вміщується: спершу скоротіть текст у полі.');
  assert.deepEqual(problems, []);
  await context.close();
});

// Знахідка перевірки: продавчиня просила фразу, чому в неї немає накладних.
test('a seller to people is offered a sentence that explains why there are no contracts and invoices', async () => {
  const { context, page, problems } = await newPage(browser);
  let saved = analysed('fop', 'fop_clients');
  saved = setField(saved, 'profile.name', 'Шевченко Оксана Миколаївна');
  saved = setField(saved, 'profile.bank', 'АТ «Універсал Банк» (monobank)');
  saved = addOp(saved, 'fop_clients').next;
  const id = saved.ops[0].id;
  saved = setField(saved, `ops.${id}.date`, '2026-11-10');
  saved = setField(saved, `ops.${id}.amount`, '48000');
  saved = setField(saved, `ops.${id}.party`, 'покупці інтернет-магазину');
  saved = setField(saved, `ops.${id}.note`, 'оплата за товар на сайті');
  await open(page, saved, 'lyst');

  assert.deepEqual(await page.locator('[data-action="phrase"]').allTextContents(), ['Чому немає договорів і накладних']);
  await page.click('#phrase-retail');
  const retail = 'Мої покупці переважно фізичні особи, тому письмових договорів і накладних із ними я не складаю. Оплати підтверджує виписка з рахунку.';
  assert.equal(await page.inputValue('#extra-note'), retail);
  assert.equal((await textOf(page, '#letter-preview')).includes(retail), true);
  // Готове речення можна змінити під себе: поле лишається звичайним текстом.
  assert.match(await textOf(page, '#phrases-hint'), /Готове речення можна змінити/);
  assert.deepEqual(problems, []);
  await context.close();
});

// Знахідка перевірки: довгий текст обрізався до 1000 знаків мовчки.
test('a long text field warns before it is full and says when no more text fits', async () => {
  const { context, page, problems } = await newPage(browser);
  await open(page, withOperation(), 'lyst');

  const note = page.locator('#extra-note');
  assert.equal(await page.locator('#extra-note-count').isHidden(), true);
  assert.equal(await textOf(page, '#extra-note-full'), '');
  await note.fill('я'.repeat(940));
  assert.equal(await page.locator('#extra-note-count').isVisible(), true);
  assert.equal(await textOf(page, '#extra-note-count'), 'Залишилося 60 знаків із 1000.');
  await note.press('End');
  await page.keyboard.type('ще');
  assert.equal(await textOf(page, '#extra-note-count'), 'Залишилося 58 знаків із 1000.');

  // Вставляємо більше, ніж поле вміщує: браузер бере лише те, що вмістилося, і поле каже про це.
  await page.keyboard.insertText('ю'.repeat(200));
  await page.waitForFunction(() => document.querySelector('#extra-note-full').textContent !== '');
  assert.equal((await note.inputValue()).length, 1000);
  assert.equal(await page.locator('#extra-note-count').isHidden(), true);
  assert.match(await textOf(page, '#extra-note-full'), /Поле заповнене: більше тексту воно не вмістить\. Якщо ви вставляли довший текст, перевірте, чи він не обірвався\./);
  assert.equal(await page.getAttribute('#extra-note-full', 'role'), 'status');

  // Після скорочення повідомлення зникає, а залишок знову видно.
  await note.press('Backspace');
  assert.equal(await textOf(page, '#extra-note-full'), '');
  assert.equal(await textOf(page, '#extra-note-count'), 'Залишився 1 знак із 1000.');

  // Після перезавантаження сторінки поле пам'ятає, скільки місця лишилося.
  await page.reload();
  await page.waitForSelector('#extra-note');
  assert.equal(await textOf(page, '#extra-note-count'), 'Залишився 1 знак із 1000.');
  assert.deepEqual(problems, []);
  await context.close();
});

// Знахідка перевірки: поле РНОКПП приймало будь-що.
test('a tax number that is not ten digits is pointed out when the field is left, and the last step repeats it', async () => {
  const { context, page, problems } = await newPage(browser);
  await open(page, withOperation());

  const field = page.locator('#p-taxid');
  await field.click();
  await page.keyboard.type('30123');
  // Поки людина друкує, зауваження немає: номер ще не дописано.
  assert.equal(await page.locator('#p-taxid-error').isHidden(), true);
  await page.keyboard.press('Tab');
  assert.equal(await textOf(page, '#p-taxid-error'), 'У РНОКПП має бути 10 цифр. Перевірте номер або залиште поле порожнім.');
  assert.equal(await page.locator('#p-taxid-error').isVisible(), true);
  assert.equal(await field.getAttribute('aria-invalid'), 'true');

  // Зауваження не забороняє йти далі, але останній крок про нього нагадує й веде назад.
  await page.click('#step-link-lyst');
  await page.waitForSelector('#todo');
  assert.match(await textOf(page, '#todo'), /У РНОКПП має бути 10 цифр\. Перевірте номер або залиште поле порожнім\. Виправити/);
  await page.locator('#todo li', { hasText: 'РНОКПП' }).getByRole('link', { name: 'Виправити' }).click();
  await page.waitForSelector('#p-taxid');
  // Посилання веде просто в поле, яке треба виправити.
  await page.waitForFunction(() => document.activeElement && document.activeElement.id === 'p-taxid');
  // Збережений неправильний номер позначено й після повернення.
  assert.equal(await page.locator('#p-taxid-error').isVisible(), true);

  // Щойно номер став правильним, зауваження зникає, не чекаючи, поки поле залишать.
  await page.locator('#p-taxid').click();
  await page.keyboard.press('End');
  await page.keyboard.type('45678');
  assert.equal(await page.locator('#p-taxid-error').isHidden(), true);
  assert.equal(await page.locator('#p-taxid').getAttribute('aria-invalid'), null);
  await page.click('#step-link-lyst');
  await page.waitForSelector('#todo');
  assert.doesNotMatch(await textOf(page, '#todo'), /РНОКПП/);
  assert.deepEqual(problems, []);
  await context.close();
});

// Знахідка перевірки: кнопки «Нова справа» не було, стерти дані можна було лише внизу сторінки пакета,
// і ніде не сказано, що на чужому комп'ютері дані треба прибрати.
test('every screen of the service lets the person erase the data and start a new case', async () => {
  const { context, page, problems } = await newPage(browser);
  await open(page, withOperation());

  assert.match(await textOf(page, '#wipe-box'), /В одному браузері сервіс тримає одну справу/);
  assert.match(await textOf(page, '#wipe-box'), /На чужому чи спільному комп’ютері зітріть дані після роботи/);
  assert.equal(await textOf(page, '#wipe'), 'Стерти дані й почати нову справу');
  // Там, де людина вписує ім'я й адресу, про чужий комп'ютер сказано ще раз.
  assert.match(await textOf(page, '#profile-note'), /На чужому комп’ютері зітріть їх після роботи: кнопка є внизу сторінки\./);

  await page.click('#wipe');
  // Питання стоїть на самій сторінці: вікон підтвердження браузера сервіс не відкриває.
  assert.match(await textOf(page, '#wipe-box'), /Стерти все, що ви ввели\? Завантажені файли лишаться на вашому пристрої\./);
  assert.equal(await page.evaluate(() => document.activeElement.id), 'wipe-yes');
  // Нічого не оплачено, тож про оплачений доступ сервіс не питає.
  assert.equal(await page.locator('#wipe-access').count(), 0);
  await page.click('#wipe-no');
  assert.equal(await page.inputValue('#p-name'), 'Коваленко Олена Петрівна');
  assert.equal(await page.evaluate(() => document.activeElement.id), 'wipe');

  await page.click('#wipe');
  await page.click('#wipe-yes');
  assert.equal(await textOf(page, '#wiped-note'), 'Ваші дані стерто з цього браузера. Почати нову справу');
  assert.equal(await page.getAttribute('#wiped-note a', 'href'), '../rozbir/');
  assert.equal(await page.evaluate(() => document.activeElement.id), 'wiped-note');
  assert.equal(await page.inputValue('#p-name'), '');
  assert.equal(await page.evaluate(() => window.localStorage.getItem('vb.case.v1')), null);

  // Коли стирати нічого, кнопки немає, а пояснення лишається.
  await page.reload();
  await page.waitForSelector('#wipe-box');
  assert.equal(await page.locator('#wipe').count(), 0);
  assert.equal(await page.locator('#wiped-note').count(), 0);
  assert.match(await textOf(page, '#wipe-box'), /зберігається тільки в цьому браузері/);

  // Те саме є на розборі запиту й на сторінці додаткових листів.
  for (const path of ['rozbir/', 'lysty/', 'paket/']) {
    await seedCase(page, site.base, withOperation());
    await page.goto(`${site.base}/${path}`);
    await page.waitForSelector('#wipe');
    await page.click('#wipe');
    await page.click('#wipe-yes');
    await page.waitForSelector('#wiped-note');
    assert.equal(await page.evaluate(() => window.localStorage.getItem('vb.case.v1')), null, path);
  }

  // Після стирання людина починає нову справу просто тут: повідомлення про стерте зникає, кнопка повертається.
  await open(page, withOperation());
  await page.click('#wipe');
  await page.click('#wipe-yes');
  await page.waitForSelector('#wiped-note');
  await page.fill('#p-name', 'Шевченко Тарас Григорович');
  await page.selectOption('#p-occupation', 'employed');
  await page.waitForSelector('#wipe');
  assert.equal(await page.locator('#wiped-note').count(), 0);

  // Приклад із вигаданими даними прибирає смуга вгорі сторінки, тож другої кнопки для нього немає.
  await open(page, demoCase('person', TODAY));
  assert.equal(await page.locator('#demo-clear').count(), 1);
  assert.equal(await page.locator('#wipe-box').count(), 1);
  assert.equal(await page.locator('#wipe').count(), 0);
  assert.deepEqual(problems, []);
  await context.close();
});

// Знахідка перевірки: розбір не переносив у конструктор банк із тексту, дату запиту й позначені ситуації.
test('the builder takes over what the analysis already knows: the bank, the date and the ticked situations', async () => {
  const { context, page, problems } = await newPage(browser);
  let saved = analysed();
  saved = setField(saved, 'request.text', 'Шановний клієнте! АТ КБ «ПриватБанк» просить протягом 3 робочих днів надати документи, що підтверджують джерела походження коштів.');
  saved = setField(saved, 'situations.sale_car', true);
  await open(page, saved);

  // Банк названо в тексті запиту: його можна підставити одним натисканням, сам сервіс поля не заповнює.
  assert.equal(await page.inputValue('#p-bank'), '');
  assert.match(await textOf(page, '#bank-found'), /У тексті запиту названо банк/);
  assert.deepEqual(await page.locator('[data-action="bank-pick"]').allTextContents(), ['АТ КБ «ПриватБанк»']);
  // Людина вписує банк сама: підказка зникає одразу, а з порожнім полем повертається.
  await page.fill('#p-bank', 'А');
  assert.equal(await page.locator('#bank-found').count(), 0);
  await page.fill('#p-bank', '');
  await page.waitForSelector('#bank-found');
  await page.click('[data-action="bank-pick"]');
  assert.equal(await page.inputValue('#p-bank'), 'АТ КБ «ПриватБанк»');
  // Коли банк уже вписано, підказки немає.
  assert.equal(await page.locator('#bank-found').count(), 0);

  // Дата запиту порожня, але лист без дати не лишиться: поле каже, яку дату він візьме.
  assert.equal(await page.inputValue('#r-date'), '');
  assert.equal(await textOf(page, '#r-date-hint'), 'Якщо не вказати, у листі буде дата, коли ви отримали запит: 27.11.2026.');

  // Ситуації, позначені під час розбору, чекають на другому кроці: одна кнопка додає операцію такого виду.
  await page.click('#step-next');
  await page.waitForSelector('#ticked');
  assert.match(await textOf(page, '#ticked-hint'), /У розборі позначено ситуації, для яких ще немає операцій/);
  assert.deepEqual(await page.locator('#ticked [data-action="add-op"]').allTextContents(), ['Переказ від близьких', 'Продаж авто']);
  await page.locator('#ticked [data-action="add-op"]', { hasText: 'Продаж авто' }).click();
  await page.waitForSelector('.op');
  assert.equal(await page.locator('.op').first().locator('[data-field="situation"]').inputValue(), 'sale_car');
  // Для доданої ситуації кнопки вже немає, друга лишається.
  assert.deepEqual(await page.locator('#ticked [data-action="add-op"]').allTextContents(), ['Переказ від близьких']);
  await page.locator('#ticked [data-action="add-op"]').click();
  await page.waitForFunction(() => document.querySelectorAll('.op').length === 2);
  assert.equal(await page.locator('#ticked').count(), 0);
  assert.deepEqual(problems, []);
  await context.close();
});

// Знахідка перевірки: у шапці листа стояло «Рахунок: 4321», хоча людина вписала картку.
test('a card typed into the account field is called a card in the letter, with its last four digits only', async () => {
  const { context, page, problems } = await newPage(browser);
  await open(page, withOperation());

  assert.equal(await textOf(page, '#p-account-hint'), 'Для картки досить останніх чотирьох цифр: у листі буде «Картка: ****1234», навіть якщо вписати весь номер. Кілька рахунків чи карток впишіть через кому.');
  await page.fill('#p-account', '5168 7422 1234 4321');
  await page.click('#step-link-lyst');
  await page.waitForSelector('#letter-preview');
  const preview = await textOf(page, '#letter-preview');
  assert.match(preview, /Картка: \*\*\*\*4321/);
  assert.equal(preview.includes('5168'), false);
  assert.equal(preview.includes('Рахунок:'), false);

  // Те саме поле на сторінці додаткових листів має ту саму підказку.
  await page.goto(`${site.base}/lysty/#reason`);
  await page.waitForSelector('#lp-account');
  assert.match(await textOf(page, '#lp-account-hint'), /у листі буде «Картка: \*\*\*\*1234»/);
  assert.match(await textOf(page, '#extra-preview, [data-live="preview"]'), /Картка: \*\*\*\*4321/);
  assert.deepEqual(problems, []);
  await context.close();
});

// Знахідка перевірки: теги HTML із вставленого тексту потрапляли у Word як звичайний текст.
test('an HTML tag in the description of an operation is pointed out on the last step and never becomes markup', async () => {
  const { context, page, problems } = await newPage(browser);
  const saved = withOperation();
  await open(page, setField(saved, `ops.${saved.ops[0].id}.note`, 'допомога на <b>ремонт</b> квартири'), 'lyst');

  assert.match(await textOf(page, '#todo'), /Операція 1: в описі є тег HTML «<b>»\. У листі він лишиться звичайним текстом: приберіть його\./);
  assert.match(await textOf(page, '#letter-preview'), /допомога на <b>ремонт<\/b> квартири/);
  assert.equal(await page.locator('#letter-preview b').count(), 0);
  // Зауваження не забороняє йти далі.
  assert.match(await textOf(page, '#todo'), /Обов’язкове заповнено/);
  assert.deepEqual(problems, []);
  await context.close();
});

// Справа з однією заповненою операцією потрібного виду: для сценаріїв про документи.
function caseWith(who, situation, fields) {
  let c = analysed(who, situation);
  c = setField(c, 'profile.name', 'Коваленко Олена Петрівна');
  c = setField(c, 'profile.bank', 'АТ КБ «ПриватБанк»');
  const added = addOp(c, situation);
  c = added.next;
  for (const [field, value] of Object.entries(fields)) c = setField(c, `ops.${added.id}.${field}`, value);
  return { saved: c, id: added.id };
}

async function toStep(page, step, title) {
  await page.click(`#step-link-${step}`);
  await page.waitForFunction((word) => document.querySelector('#step-title').textContent.includes(word), title);
}

function docTitles(page) {
  return page.locator('.mark-row .doc-item__title').evaluateAll((items) => items.map((item) => item.textContent.replace(/\s+/g, ' ').trim()));
}

// Знахідка перевірки: у покупці «доходи минулих років» стояли головним документом і тоді, коли гроші були подарунком і кредитом.
test('in a purchase the documents about the source of the money form a group, and the builder says which of them may not be enough', async () => {
  const { context, page, problems } = await newPage(browser);
  const { saved, id } = caseWith('person', 'purchase', { date: '2026-11-14', amount: '2400000', party: 'Мельничук Оксана Василівна', note: 'оплата за квартиру за договором купівлі-продажу, кошти подаровано батьками та взято в кредит' });
  await open(page, saved, 'dokumenty');
  await page.waitForSelector('.mark-row');

  // Головний документ один: договір. Решта одинадцять рядків про джерело коштів: усі одразу не потрібні,
  // але самої виписки, вкладу чи розписки може не вистачити, і сервіс каже про це ще до позначок.
  assert.equal(await page.locator('.mark-row .tag--accent').count(), 1);
  assert.match(await page.locator('.mark-row').first().textContent(), /Договір купівлі-продажу майна, за яке ви платите.*головний/s);
  assert.equal(await page.locator('.mark-row .tag', { hasText: 'джерело коштів' }).count(), 11);
  assert.equal(await textOf(page, `#docs-${id}-source`), 'Джерело коштів підтверджують документи з позначкою «джерело коштів». Позначте ті, що у вас є: усі одразу не потрібні. Самої виписки з іншого банку, документів про вклад чи розписки може не вистачити: додайте до них документ про те, звідки ці гроші взялися.');
  assert.equal((await docTitles(page))[1], 'Документи про доходи минулих років, з яких складалися заощадження джерело коштів');

  // З договором, але без жодного документа про джерело перевірка каже про це один раз і веде до документів.
  await page.check(`#doc-${id}-purchase_contract-have`);
  await toStep(page, 'lyst', 'Лист');
  await page.waitForSelector('#todo');
  assert.match(await textOf(page, '#todo'), /Операція 1: не позначено жодного документа про джерело коштів\. Банк хоче бачити, звідки гроші на покупку: позначте те, що у вас є\. Виправити/);
  await page.locator('#todo li', { hasText: 'джерело коштів' }).getByRole('link', { name: 'Виправити' }).click();
  await page.waitForSelector('.mark-row');

  // Знахідка другої повторної перевірки: джерело зараховувалося й за самою випискою з іншого банку.
  // Тепер перевірка каже, що цього може не вистачити, і знову веде до документів.
  await page.check(`#doc-${id}-other_bank-have`);
  await toStep(page, 'lyst', 'Лист');
  await page.waitForSelector('#todo');
  assert.match(await textOf(page, '#todo'), /Операція 1: про джерело коштів позначено лише «Виписка з рахунку в іншому банку»\. Цього банку може не вистачити: він захоче побачити, звідки гроші взялися спочатку\. Додайте, якщо можете, документ про доходи, продаж майна, подарунок чи спадщину\. Виправити/);
  assert.doesNotMatch(await textOf(page, '#todo'), /не позначено жодного документа про джерело коштів/);
  await page.locator('#todo li', { hasText: 'джерело коштів' }).getByRole('link', { name: 'Виправити' }).click();
  await page.waitForSelector('.mark-row');
  await page.check(`#doc-${id}-other_bank-none`);

  // Подарунок і кредит підтверджують джерело. «Немає» для доходів минулих років нічого не псує.
  await page.check(`#doc-${id}-gift_contract-have`);
  await page.check(`#doc-${id}-credit_contract-have`);
  await page.check(`#doc-${id}-savings_origin-none`);
  await toStep(page, 'lyst', 'Лист');
  await page.waitForSelector('#todo');
  assert.doesNotMatch(await textOf(page, '#todo'), /джерело коштів/);
  assert.match(await textOf(page, '#letter-preview'), /Підтвердження: копія договору купівлі-продажу придбаного майна; копія договору дарування; копія кредитного договору\./);
  assert.deepEqual(problems, []);
  await context.close();
});

// Знахідка другої повторної перевірки: людині, яка розміщує вклад, сервіс пропонував «виписку про повернення вкладу»,
// а в полі «Отримувач» вона написала, звідки гроші.
test('own funds that leave the account ask for the documents of a transfer, and the recipient field says what to write', async () => {
  const { context, page, problems } = await newPage(browser);
  const { saved, id } = caseWith('person', 'own', { dir: 'out', date: '2026-11-20', amount: '300000', party: 'вклад у цьому банку', note: 'розміщення вкладу за депозитним договором від 20.11.2026, кошти з власних заощаджень' });
  await open(page, saved, 'operatsii');
  await page.waitForSelector(`#op-${id}-party`);
  assert.equal(await textOf(page, `label[for="op-${id}-party"]`), 'Отримувач');
  assert.equal(await textOf(page, `#op-${id}-party-hint`), 'Куди пішли гроші: наприклад, «мій рахунок в іншому банку» або «вклад у цьому банку». Звідки вони взялися, напишіть у полі «Суть операції».');
  assert.match(await textOf(page, `#op-${id}-note-hint`), /розміщення вкладу за депозитним договором/);

  await toStep(page, 'dokumenty', 'Документи');
  await page.waitForSelector('.mark-row');
  assert.deepEqual(await docTitles(page), [
    'Документи про доходи минулих років, з яких складалися заощадження головний',
    'Депозитний договір, за яким розміщено вклад',
    'Виписка з рахунку в іншому банку',
    'Документи про доходи чоловіка чи дружини, якщо це спільні кошти сім’ї',
  ]);
  await page.check(`#doc-${id}-deposit_contract-have`);
  await page.check(`#doc-${id}-savings_origin-have`);
  await toStep(page, 'lyst', 'Лист');
  const letter = await textOf(page, '#letter-preview');
  assert.match(letter, /20\.11\.2026, списання 300 000,00 грн\. Отримувач: вклад у цьому банку\./);
  assert.match(letter, /Підтвердження: документи про доходи за попередні роки; копія депозитного договору\./);
  assert.match(letter, /переказ власних коштів: 300 000,00 грн/);
  assert.doesNotMatch(letter, /повернення вкладу/);

  // Для надходження поле зветься інакше, підказки про отримувача немає, а перелік документів свій.
  await toStep(page, 'operatsii', 'Операції');
  await page.check(`#op-${id}-dir-in`);
  await page.waitForFunction((target) => document.querySelector(`label[for="${target}"]`).textContent.trim().startsWith('Звідки кошти'), `op-${id}-party`);
  assert.equal(await page.locator(`#op-${id}-party-hint`).count(), 0);
  assert.deepEqual(problems, []);
  await context.close();
});

// Знахідка перевірки: «Власні кошти підприємця» просили декларацію і квитанції про податки і при поповненні, і при переказі собі.
test('own funds of an entrepreneur ask for documents by the direction of the operation, and a switch keeps the marks', async () => {
  const { context, page, problems } = await newPage(browser);
  const { saved, id } = caseWith('fop', 'fop_own', { date: '2026-11-10', amount: '40000', party: 'моя особиста картка', note: 'поповнення рахунку власними коштами' });
  await open(page, saved, 'operatsii');

  // Поповнення: приклад опису про поповнення, головний документ — виписка з особистої картки, слів «в іншому банку» немає.
  assert.equal(await textOf(page, `#op-${id}-note-hint`), 'Наприклад: поповнення рахунку ФОП власними коштами з моєї особистої картки');
  await toStep(page, 'dokumenty', 'Документи');
  await page.waitForSelector('.mark-row');
  assert.deepEqual(await docTitles(page), [
    'Виписка з особистого рахунку чи картки, з якої надійшли кошти головний',
    'Документи про доходи минулих років, з яких складалися заощадження',
    'Виписка з рахунку ФОП',
  ]);
  assert.doesNotMatch(await textOf(page, '[data-mount="builder"]'), /в іншому банку/);
  await page.check(`#doc-${id}-personal_statement-have`);
  assert.equal(await textOf(page, '#docs-summary'), 'Є: 1. Надам пізніше: 0. Немає: 0. Не позначено: 2.');

  // Переказ собі: інший перелік. Декларація не головна, і новому підприємцеві сказано, що її ще може не бути.
  await toStep(page, 'operatsii', 'Операції');
  await page.check(`#op-${id}-dir-out`);
  await page.waitForFunction((selector) => document.querySelector(selector).textContent.includes('переказ власного доходу'), `#op-${id}-note-hint`);
  assert.equal(await textOf(page, `#op-${id}-note-hint`), 'Наприклад: переказ власного доходу після сплати єдиного податку');
  await toStep(page, 'dokumenty', 'Документи');
  await page.waitForSelector('.mark-row');
  assert.deepEqual(await docTitles(page), [
    'Виписка з рахунку ФОП головний',
    'Квитанції про сплату єдиного податку та ЄСВ',
    'Декларація платника єдиного податку з квитанцією № 2',
  ]);
  assert.match(await page.locator('.mark-row').nth(2).textContent(), /Якщо ФОП зареєстровано нещодавно і першої декларації ще не подавали, позначте «Немає»: цього документа у вас поки не може бути\./);
  // Позначку виписки з особистої картки тут не видно й не пораховано.
  assert.equal(await textOf(page, '#docs-summary'), 'Є: 0. Надам пізніше: 0. Немає: 0. Не позначено: 3.');
  await page.check(`#doc-${id}-fop_statement-have`);
  await page.check(`#doc-${id}-fop_declaration-none`);
  await toStep(page, 'lyst', 'Лист');
  await page.waitForSelector('#todo');
  assert.match(await textOf(page, '#letter-preview'), /списання 40 000,00 грн\. Отримувач: моя особиста картка\. Суть операції: поповнення рахунку власними коштами\. Підтвердження: виписка з рахунку ФОП за період\./);

  // Назад до поповнення: позначка, поставлена на початку, на місці.
  await toStep(page, 'operatsii', 'Операції');
  await page.check(`#op-${id}-dir-in`);
  await page.waitForFunction((selector) => document.querySelector(selector).textContent.includes('поповнення рахунку ФОП'), `#op-${id}-note-hint`);
  await toStep(page, 'dokumenty', 'Документи');
  await page.waitForSelector('.mark-row');
  assert.equal(await page.isChecked(`#doc-${id}-personal_statement-have`), true);
  assert.equal(await page.isChecked(`#doc-${id}-fop_statement-have`), true);
  assert.deepEqual(problems, []);
  await context.close();
});

// Знахідка перевірки: волонтер не знаходив виду операції для оплати з зібраних коштів.
test('a payment from the collected money is a part of the collection with its own documents and its own words in the letter', async () => {
  const { context, page, problems } = await newPage(browser);
  const { saved, id } = caseWith('person', 'fundraising', { dir: 'out', date: '2026-11-12', amount: '540000', party: 'ТОВ «Приклад Авто»', note: 'оплата автомобіля, на який оголошено збір' });
  await open(page, saved, 'operatsii');

  assert.equal(await textOf(page, `label[for="op-${id}-party"]`), 'Отримувач');
  assert.equal(await textOf(page, `#op-${id}-note-hint`), 'Наприклад: оплата магазину за подарунок учителю з коштів, зібраних батьками 7-Б класу');
  assert.match(await page.locator(`#op-${id}-situation option:checked`).textContent(), /Збір коштів/);
  await toStep(page, 'dokumenty', 'Документи');
  await page.waitForSelector('.mark-row');
  assert.deepEqual((await docTitles(page)).slice(0, 2), ['Документи про витрачання зібраного головний', 'Оголошення про збір із датою головний']);
  assert.doesNotMatch(await textOf(page, '[data-mount="builder"]'), /Підтвердження від учасників збору/);
  await toStep(page, 'lyst', 'Лист');
  await page.waitForSelector('#todo');
  assert.match(await textOf(page, '#letter-preview'), /з рахунку списано 540 000,00 грн \(1 операція\), з них:\s*витрати зібраних коштів за метою збору: 540 000,00 грн \(1 операція\)\./);
  assert.deepEqual(problems, []);
  await context.close();
});

// Знахідка перевірки: у справі ФОП оплата «на особисту картку» мовчки входила до надходжень на рахунок ФОП.
test('an entrepreneur who describes a payment received on a personal card is asked about it at once', async () => {
  const { context, page, problems } = await newPage(browser);
  const { saved, id } = caseWith('fop', 'fop_other', { date: '2026-11-10', amount: '30000', party: 'Іваненко Петро' });
  await open(page, saved, 'operatsii');
  const note = `#op-${id}-personal`;
  const field = page.locator(`#op-${id}-note`);
  // Порада каже, у якому порядку діяти: перемикач «Особистий / ФОП» у цій самій справі зробив би вид усіх операцій «Інше».
  const advice = 'Цей лист пояснює операції за рахунком ФОП, і сума входить до надходжень на нього. Якщо гроші справді надійшли на особисту картку, спершу приберіть цю операцію з пакета й завантажте лист щодо рахунку ФОП. Потім зітріть дані внизу сторінки й складіть окрему відповідь щодо картки: у розборі оберіть рахунок «Особистий». Тип рахунку в цій справі не перемикайте.';
  const remark = `В описі сказано, що гроші надійшли на особисту картку. ${advice}`;

  assert.equal(await textOf(page, note), '');
  await field.fill('оплата за консультацію на мою особисту картку');
  await page.waitForFunction((selector) => document.querySelector(selector).textContent.trim() !== '', note);
  assert.equal(await textOf(page, note), remark);
  // Зауваження з'явилося, поки людина друкує: форма не перемальовувалася, курсор у полі.
  assert.equal(await page.evaluate(() => document.activeElement.dataset.field), 'note');
  assert.equal(await page.getAttribute(note, 'aria-live'), 'polite');

  // Перевірка перед листом каже те саме й веде до операції.
  await toStep(page, 'lyst', 'Лист');
  await page.waitForSelector('#todo');
  assert.match(await textOf(page, '#todo'), /Операція 1: в описі сказано, що гроші надійшли на особисту картку\. Цей лист пояснює операції за рахунком ФОП/);
  await page.locator('#todo li', { hasText: 'особисту картку' }).getByRole('link', { name: 'Виправити' }).click();
  await page.waitForFunction(() => document.querySelector('#step-title').textContent.includes('Операції'));

  // Гроші, що пішли на особисту картку, і поповнення з неї запитань не викликають.
  await page.check(`#op-${id}-dir-out`);
  await page.waitForFunction((selector) => document.querySelector(selector).textContent.trim() === '', note);
  await page.check(`#op-${id}-dir-in`);
  await page.waitForFunction((selector) => document.querySelector(selector).textContent.trim() !== '', note);
  await page.locator(`#op-${id}-note`).fill('поповнення з моєї особистої картки');
  await page.waitForFunction((selector) => document.querySelector(selector).textContent.trim() === '', note);

  // Знахідка другої повторної перевірки: картку названо інакше або про неї сказано в полі платника.
  await page.locator(`#op-${id}-note`).fill('оплата від клієнтів на мою чорну картку monobank, а не на рахунок ФОП');
  await page.waitForFunction((selector) => document.querySelector(selector).textContent.trim() !== '', note);
  assert.equal(await textOf(page, note), remark);
  await page.locator(`#op-${id}-note`).fill('оплата за консультації');
  await page.waitForFunction((selector) => document.querySelector(selector).textContent.trim() === '', note);
  await page.locator(`#op-${id}-party`).fill('Іваненко Петро, платив на картку фізособи');
  await page.waitForFunction((selector) => document.querySelector(selector).textContent.trim() !== '', note);
  assert.equal(await textOf(page, note), `У полі «Платник або отримувач» сказано, що гроші надійшли на особисту картку. ${advice}`);
  await toStep(page, 'lyst', 'Лист');
  await page.waitForSelector('#todo');
  await page.locator('#todo li', { hasText: 'особисту картку' }).getByRole('link', { name: 'Виправити' }).click();
  await page.waitForFunction((target) => document.activeElement && document.activeElement.id === target, `op-${id}-party`);
  assert.deepEqual(problems, []);
  await context.close();
});

// Знахідка повторної перевірки: «Виправити» вело на початок кроку, і поле доводилося шукати самому.
test('the link «Виправити» leads to the very field that needs the fix', async () => {
  const { context, page, problems } = await newPage(browser);
  let saved = withOperation();
  const id = saved.ops[0].id;
  saved = setField(saved, 'profile.name', '');
  saved = setField(saved, `ops.${id}.amount`, '');
  await open(page, saved, 'lyst');

  await page.locator('#todo li', { hasText: 'вкажіть суму' }).getByRole('link', { name: 'Виправити' }).click();
  await page.waitForFunction((field) => document.activeElement && document.activeElement.id === field, `op-${id}-amount`);
  await seenBelowHeader(page, `op-${id}-amount`);
  assert.equal(await textOf(page, '#step-title'), 'Операції, про які питає банк');

  await page.click('#step-link-lyst');
  await page.waitForSelector('#todo');
  await page.locator('#todo li', { hasText: 'прізвище' }).getByRole('link', { name: 'Виправити' }).click();
  await page.waitForFunction(() => document.activeElement && document.activeElement.id === 'p-name');

  // Зауваження до документів веде до картки цієї операції на кроці «Документи».
  await page.click('#step-link-lyst');
  await page.waitForSelector('#todo');
  await page.locator('#todo li', { hasText: 'немає жодного підтвердження' }).getByRole('link', { name: 'Виправити' }).click();
  // Картку видно з її заголовка: шапка сайту, що тримається вгорі, його не закриває.
  await seenBelowHeader(page, `docs-${id}`);
  assert.equal(await textOf(page, '#step-title'), 'Документи до кожної операції');

  // Звичайний перехід між кроками, як і раніше, ставить фокус на заголовок кроку.
  await page.click('#step-link-operatsii');
  await page.waitForFunction(() => document.activeElement && document.activeElement.id === 'step-title');
  assert.deepEqual(problems, []);
  await context.close();
});

// Знахідка повторної перевірки: обмеження в десять знаків обрізало номер, вставлений із пробілами по краях.
test('every link «Виправити» on the last step names a place that exists on the step it opens', async () => {
  const { context, page, problems } = await newPage(browser);
  let saved = withOperation();
  const first = saved.ops[0].id;
  saved = setField(saved, 'profile.name', '');
  saved = setField(saved, 'profile.bank', '');
  saved = setField(saved, 'profile.taxId', '12345');
  for (const field of ['date', 'amount', 'party', 'note']) saved = setField(saved, `ops.${first}.${field}`, '');
  const added = addOp(saved, 'family');
  const second = added.id;
  saved = added.next;
  saved = setField(saved, `ops.${second}.date`, '2026-11-05');
  saved = setField(saved, `ops.${second}.dateTo`, '2026-11-01');
  saved = setField(saved, `ops.${second}.amount`, '5000');
  saved = setField(saved, `ops.${second}.party`, 'Петренко Іван Іванович');
  saved = setField(saved, `ops.${second}.note`, 'переказ 500 доларів від знайомого');
  saved = setField(saved, `ops.${second}.docs.kinship`, 'have');
  // Третя операція: кілька переказів, останній із яких датовано майбутнім.
  const more = addOp(saved, 'family');
  const third = more.id;
  saved = more.next;
  saved = setField(saved, `ops.${third}.date`, '2026-11-01');
  saved = setField(saved, `ops.${third}.dateTo`, '2027-01-15');
  saved = setField(saved, `ops.${third}.amount`, '7000');
  saved = setField(saved, `ops.${third}.party`, 'Коваленко Марія Іванівна');
  saved = setField(saved, `ops.${third}.relation`, 'мати');
  saved = setField(saved, `ops.${third}.note`, 'допомога на навчання');
  saved = setField(saved, 'request.date', '2026-12-20');
  await open(page, saved, 'lyst');

  const links = await page.$$eval('#todo a[data-focus]', (found) => found.map((link) => ({ focus: link.dataset.focus, step: link.getAttribute('href').split('#')[1] })));
  assert.deepEqual(links.map((link) => `${link.step}:${link.focus}`).sort(), [
    'dani:p-name',
    'dani:p-bank',
    'dani:p-taxid',
    'dani:r-date',
    `operatsii:op-${first}-date`,
    `operatsii:op-${first}-amount`,
    `operatsii:op-${first}-party`,
    `operatsii:op-${first}-note`,
    `operatsii:op-${second}-dateto`,
    `operatsii:op-${second}-ccy`,
    `dokumenty:docs-${first}`,
    `dokumenty:doc-${second}-kinship-attach`,
    `operatsii:op-${third}-dateto`,
    `dokumenty:docs-${third}`,
  ].sort());

  for (const [index, link] of links.entries()) {
    await page.locator('#todo a[data-focus]').nth(index).click();
    await page.waitForFunction((step) => window.location.hash === `#${step}`, link.step);
    await page.waitForFunction((target) => Boolean(document.getElementById(target)), link.focus);
    // Поле отримує курсор, картка операції лишає фокус на заголовку кроку.
    const field = !link.focus.startsWith('docs-');
    await page.waitForFunction((target) => document.activeElement && document.activeElement.id === target, field ? link.focus : 'step-title');
    await page.click('#step-link-lyst');
    await page.waitForSelector('#todo');
  }
  assert.deepEqual(problems, []);
  await context.close();
});

// Знахідка другої повторної перевірки: банк назвав «12 000,00 USD», а зауваження казало лише «перевірте поле «Валюта» в операціях»
// і зникало, щойно людина міняла валюту будь-якої операції. Тепер воно називає операцію на цю суму й веде до її валюти.
test('a sum that the bank names in another currency leads to the currency of the operation of this very sum', async () => {
  const { context, page, problems } = await newPage(browser);
  let saved = withOperation();
  const flat = saved.ops[0].id;
  saved = setField(saved, `ops.${flat}.amount`, '2100000');
  const added = addOp(saved, 'sale_car');
  const car = added.id;
  saved = added.next;
  saved = setField(saved, `ops.${car}.date`, '2026-10-07');
  saved = setField(saved, `ops.${car}.amount`, '12000');
  saved = setField(saved, `ops.${car}.party`, 'Петренко Іван Васильович');
  saved = setField(saved, `ops.${car}.note`, 'продаж автомобіля Skoda');
  saved = setField(saved, 'request.text', 'Просимо надати пояснення та документи щодо надходження 12 000,00 USD від 07.10.2026.');
  await open(page, saved, 'lyst');

  const remark = 'Банк у запиті називає суму 12 000,00 USD, а в цій операції її записано як 12 000,00 грн. Якщо це та сама операція, змініть у ній поле «Валюта».';
  const item = page.locator('#todo li', { hasText: 'Банк у запиті називає суму' });
  assert.equal(await item.count(), 1);
  assert.ok(moneyValue(await item.textContent()).includes(`Операція 2: б${remark.slice(1)}`), await item.textContent());
  assert.equal(await page.locator('#todo li', { hasText: 'серед описаних операцій такої немає' }).count(), 0);
  assert.equal(await item.locator('a').getAttribute('data-focus'), `op-${car}-ccy`);
  await item.locator('a').click();
  await page.waitForFunction((target) => document.activeElement && document.activeElement.id === target, `op-${car}-ccy`);

  // Те саме стоїть під сумою цієї операції, а в сусідній нічого.
  const notes = page.locator('.op [data-live="op-ccy"]');
  assert.equal(moneyValue((await notes.nth(1).textContent()).trim()), remark);
  assert.equal((await notes.nth(0).textContent()).trim(), '');
  // Людина міняє валюту не тієї операції: запитання лишається там, де було.
  await page.locator(`#op-${flat}-ccy`).selectOption('USD');
  await page.waitForFunction((id) => document.querySelector(`#op-${id} .op__title`).textContent.includes('USD'), flat);
  assert.equal(moneyValue((await notes.nth(1).textContent()).trim()), remark);
  // Міняє ту: запитання зникає.
  await page.locator(`#op-${flat}-ccy`).selectOption('UAH');
  await page.locator(`#op-${car}-ccy`).selectOption('USD');
  await page.waitForFunction(() => document.querySelectorAll('.op [data-live="op-ccy"]')[1].textContent.trim() === '');
  await page.click('#step-link-lyst');
  await page.waitForSelector('#todo');
  assert.equal(await page.locator('#todo li', { hasText: 'Банк у запиті називає суму' }).count(), 0);
  assert.deepEqual(problems, []);
  await context.close();
});

// Знахідка другої повторної перевірки: описка в році дня отримання («01.12.2027») пересувала строк на рік,
// а зауваження зникало, щойно людина вписувала дату запиту.
test('a day of receiving the request that has not come yet stays pointed out and the link leads to the analysis', async () => {
  const { context, page, problems } = await newPage(browser);
  let saved = withOperation();
  saved = setField(saved, 'request.date', '2026-11-20');
  saved = setField(saved, 'request.received', '2027-11-27');
  await open(page, saved, 'lyst');

  const item = page.locator('#todo li', { hasText: 'День, коли ви отримали запит, ще не настав' });
  assert.equal(await item.count(), 1);
  assert.ok((await item.textContent()).includes('День, коли ви отримали запит, ще не настав (27.11.2027). Перевірте день, місяць і рік: від цього дня сервіс рахує строк відповіді.'));
  // На сторінці пакета строку «не пізніше … 2027» немає, а зауваження є.
  await page.goto(`${site.base}/paket/`);
  await page.waitForSelector('#todo');
  assert.equal(await page.locator('#package-deadline').count(), 0);
  const onPackage = page.locator('#todo li', { hasText: 'День, коли ви отримали запит, ще не настав' });
  assert.equal(await onPackage.count(), 1);
  // «Виправити» веде до розбору запиту, просто до поля з цим днем.
  await onPackage.getByRole('link', { name: 'Виправити' }).click();
  await page.waitForURL(`${site.base}/rozbir/`);
  await page.waitForFunction(() => document.activeElement && document.activeElement.id === 'req-received');
  assert.equal(await textOf(page, '.deadline--none'), 'День, коли ви отримали запит, ще не настав: виправте дату, і сервіс порахує строк відповіді.');
  await page.fill('#req-received', '2026-11-27');
  await page.waitForFunction(() => document.querySelector('.deadline--none') === null);
  assert.deepEqual(problems, []);
  await context.close();
});

test('a tax number pasted with spaces around it is kept whole', async () => {
  const { context, page, problems } = await newPage(browser);
  await open(page, withOperation());
  const field = page.locator('#p-taxid');
  await field.click();
  // Друк із клавіатури, як і вставка, підкоряється обмеженню довжини поля.
  await page.keyboard.type(' 3012345678 ');
  await page.keyboard.press('Tab');
  assert.equal(await page.locator('#p-taxid-error').isHidden(), true);
  await page.click('#step-link-lyst');
  await page.waitForSelector('#letter-preview');
  assert.match(await textOf(page, '#letter-preview'), /РНОКПП: 3012345678/);
  assert.doesNotMatch(await textOf(page, '#todo'), /РНОКПП/);
  assert.deepEqual(problems, []);
  await context.close();
});
