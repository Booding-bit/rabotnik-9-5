import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseStatement, amountsIn, MAX_IMPORT_ROWS } from '../src/js/importer.js';

test('rows copied from a table are read and the header is skipped', () => {
  const result = parseStatement([
    'Дата\tОпис\tСума',
    '05.11.2026\tПереказ від Коваленко М.І.\t+10 000,00',
    '17.10.2026\tОплата в магазині\t-8 200,00',
  ].join('\n'));
  assert.deepEqual(result.rows, [
    { date: '2026-11-05', amount: 10000, dir: 'in', ccy: 'UAH', text: 'Переказ від Коваленко М.І.' },
    { date: '2026-10-17', amount: 8200, dir: 'out', ccy: 'UAH', text: 'Оплата в магазині' },
  ]);
  assert.equal(result.skipped, 1);
  assert.equal(result.truncated, false);
});

test('a line of free text with time and currency is read', () => {
  const result = parseStatement('05.11.2026 12:31 Зарахування переказу. Відправник: Коваленко Марія Іванівна 10 000.00 UAH');
  assert.deepEqual(result.rows, [
    { date: '2026-11-05', amount: 10000, dir: 'in', ccy: 'UAH', text: 'Зарахування переказу. Відправник: Коваленко Марія Іванівна' },
  ]);
});

test('an ISO date and semicolons are understood', () => {
  assert.deepEqual(parseStatement('2026-11-05;Зарахування переказу;1500.50').rows, [
    { date: '2026-11-05', amount: 1500.5, dir: 'in', ccy: 'UAH', text: 'Зарахування переказу' },
  ]);
});

test('the sum of the operation is taken, not the balance after it', () => {
  assert.deepEqual(parseStatement('05.11.2026 Переказ від клієнта 1 500,00 25 430,15').rows, [
    { date: '2026-11-05', amount: 1500, dir: 'in', ccy: 'UAH', text: 'Переказ від клієнта' },
  ]);
});

test('masked card digits are not mistaken for the sum', () => {
  assert.deepEqual(parseStatement('05.11.2026 Переказ з картки 5168****1234 2 000,00 грн').rows, [
    { date: '2026-11-05', amount: 2000, dir: 'in', ccy: 'UAH', text: 'Переказ з картки 5168****1234' },
  ]);
});

test('a whole number is a sum when it carries a currency or nothing better is found', () => {
  assert.deepEqual(parseStatement('07.11.2026 Поповнення 500 грн').rows, [{ date: '2026-11-07', amount: 500, dir: 'in', ccy: 'UAH', text: 'Поповнення' }]);
  assert.deepEqual(parseStatement('07.11.2026 Поповнення 500').rows, [{ date: '2026-11-07', amount: 500, dir: 'in', ccy: 'UAH', text: 'Поповнення' }]);
});

test('a number of a contract is not taken for the sum when a real sum is present', () => {
  assert.deepEqual(parseStatement('12.10.2026 Оплата за договором №12-45 від клієнта 48 000,00').rows, [
    { date: '2026-10-12', amount: 48000, dir: 'in', ccy: 'UAH', text: 'Оплата за договором №12-45 від клієнта' },
  ]);
});

test('a typographic minus marks an outgoing operation', () => {
  assert.deepEqual(parseStatement('17.10.2026 Оплата −8 200,00').rows, [{ date: '2026-10-17', amount: 8200, dir: 'out', ccy: 'UAH', text: 'Оплата' }]);
});

test('two dates in a line and a short year are handled', () => {
  assert.deepEqual(parseStatement('05.11.26 06.11.26 Зарахування 300,00').rows, [{ date: '2026-11-05', amount: 300, dir: 'in', ccy: 'UAH', text: 'Зарахування' }]);
  assert.deepEqual(parseStatement('05/11/2026 Зарахування 300,00').rows, [{ date: '2026-11-05', amount: 300, dir: 'in', ccy: 'UAH', text: 'Зарахування' }]);
});

test('lines without a date or without a sum are counted as skipped, empty lines are ignored', () => {
  const result = parseStatement(['', 'Виписка за жовтень', '07.11.2026 Поповнення', '   ', '31.02.2026 Помилкова дата 100,00', '08.11.2026 Зарахування 100,00'].join('\n'));
  assert.equal(result.rows.length, 1);
  assert.equal(result.skipped, 3);
});

test('empty input gives nothing', () => {
  assert.deepEqual(parseStatement(''), { rows: [], skipped: 0, truncated: false });
  assert.deepEqual(parseStatement(null), { rows: [], skipped: 0, truncated: false });
});

test('a very long statement is cut to a sane number of rows', () => {
  const lines = Array.from({ length: MAX_IMPORT_ROWS + 50 }, (_, i) => `05.11.2026 Зарахування ${i + 1},00`);
  const result = parseStatement(lines.join('\n'));
  assert.equal(result.rows.length, MAX_IMPORT_ROWS);
  assert.equal(result.truncated, true);
  assert.equal(result.rows[0].amount, 1);
});

test('windows line endings do not leave stray characters', () => {
  assert.deepEqual(parseStatement('05.11.2026\tЗарахування\t300,00\r\n06.11.2026\tЗарахування\t400,00\r\n').rows.map((r) => [r.text, r.amount]), [['Зарахування', 300], ['Зарахування', 400]]);
});

test('a foreign currency next to the sum is kept instead of turning the sum into hryvnias', () => {
  const rows = parseStatement([
    '05.11.2026 SWIFT від ACME Inc. +1 200,00 USD',
    '06.11.2026 Переказ від сина 500 €',
    '07.11.2026 Зарахування $300.50',
    '08.11.2026 Виплата 2 000 zł',
    '09.11.2026 Переказ 1500грн',
    '10.11.2026 Надходження 250EUR',
    '11.11.2026 Payment from Upwork 1,250.00 дол. США',
    '12.11.2026 Списання -£40,00',
    '13.11.2026 Переказ 70 CHF',
    '14.11.2026 Зарахування 1.250,00 євро',
  ].join('\n')).rows;
  assert.deepEqual(rows.map((row) => [row.amount, row.ccy, row.dir]), [
    [1200, 'USD', 'in'],
    [500, 'EUR', 'in'],
    [300.5, 'USD', 'in'],
    [2000, 'PLN', 'in'],
    [1500, 'UAH', 'in'],
    [250, 'EUR', 'in'],
    [1250, 'USD', 'in'],
    [40, 'GBP', 'out'],
    [70, 'CHF', 'in'],
    [1250, 'EUR', 'in'],
  ]);
  assert.deepEqual(rows.map((row) => row.text), [
    'SWIFT від ACME Inc.',
    'Переказ від сина',
    'Зарахування',
    'Виплата',
    'Переказ',
    'Надходження',
    'Payment from Upwork',
    'Списання',
    'Переказ',
    'Зарахування',
  ]);
});

test('a sum without a currency is taken as hryvnias, and a word that only looks like a currency is left alone', () => {
  const rows = parseStatement('05.11.2026 Зарахування 300,00\n06.11.2026 Оплата за 2 долини 150,00').rows;
  assert.deepEqual(rows.map((row) => [row.amount, row.ccy]), [[300, 'UAH'], [150, 'UAH']]);
});

test('a long line of digits and separators is read quickly', () => {
  const started = Date.now();
  parseStatement(`05.11.2026 ${'1 234 '.repeat(3000)}x`);
  parseStatement(`05.11.2026 ${'1,234'.repeat(3000)}x`);
  parseStatement(`05.11.2026 ${'9'.repeat(20000)}x`);
  assert.ok(Date.now() - started < 1500, `took ${Date.now() - started} ms`);
});

// Знахідка другої повторної перевірки: «USD₮» читалося як долар, знак валюти зникав з опису разом із сумою,
// і рядок про USDT доходив до листа без зауваження.
test('the sign of a stablecoin next to the letters of a currency is not read as that currency and stays in the text', () => {
  const sale = parseStatement('11.10.2026 Продаж 500 USD₮ +20 000,00 грн').rows[0];
  assert.deepEqual(sale, { date: '2026-10-11', amount: 20000, dir: 'in', ccy: 'UAH', text: 'Продаж 500 USD₮' });
  const only = parseStatement('11.10.2026 Надходження 500 USD₮').rows[0];
  assert.equal(only.ccy, 'UAH');
  assert.match(only.text, /USD₮/);
  // Справжній долар поруч із сумою читається, як і раніше.
  assert.deepEqual(parseStatement('11.10.2026 Надходження 500 USD').rows[0], { date: '2026-10-11', amount: 500, dir: 'in', ccy: 'USD', text: 'Надходження' });
});

// Суми з валютою в тексті банку: за ними перевірка знаходить операцію, у якій забули змінити поле «Валюта».
test('sums named together with a currency are found in a free text', () => {
  assert.deepEqual(amountsIn('Просимо пояснити надходження 12 000,00 USD від 05.11.2026 та списання 2 100 000 грн.'), [{ amount: 12000, ccy: 'USD' }, { amount: 2100000, ccy: 'UAH' }]);
  assert.deepEqual(amountsIn('на суму $1,250.00 і ще 300 євро'), [{ amount: 1250, ccy: 'USD' }, { amount: 300, ccy: 'EUR' }]);
  // Число без валюти сумою не вважається: це може бути номер запиту, рік чи кількість днів.
  assert.deepEqual(amountsIn('запит № 12000 від 01.12.2026, відповідь протягом 5 днів'), []);
  // Позначка криптовалюти доларом не стає.
  assert.deepEqual(amountsIn('Продаж 500 USD₮'), []);
  assert.deepEqual(amountsIn(''), []);
  assert.deepEqual(amountsIn(null), []);
});
