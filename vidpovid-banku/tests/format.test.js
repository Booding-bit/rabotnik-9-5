import { test } from 'node:test';
import { capitalFirst } from '../src/js/format.js';
import assert from 'node:assert/strict';
import { parseDate, formatDate, formatDateLong, parseAmount, formatMoney, plural, addDays, weekday, orList, andList, fileStem } from '../src/js/format.js';

test('parseDate reads the Ukrainian day.month.year form', () => {
  assert.equal(parseDate('05.11.2026'), '2026-11-05');
});

test('parseDate reads a short year and single digits', () => {
  assert.equal(parseDate('5.1.26'), '2026-01-05');
});

test('parseDate reads ISO and slash forms', () => {
  assert.equal(parseDate('2026-11-05'), '2026-11-05');
  assert.equal(parseDate('05/11/2026'), '2026-11-05');
});

test('parseDate rejects dates that do not exist', () => {
  assert.equal(parseDate('31.02.2026'), null);
  assert.equal(parseDate('00.11.2026'), null);
  assert.equal(parseDate('не дата'), null);
  assert.equal(parseDate(''), null);
});

test('formatDate prints day.month.year', () => {
  assert.equal(formatDate('2026-11-05'), '05.11.2026');
});

test('formatDateLong prints the month name in the genitive case', () => {
  assert.equal(formatDateLong('2026-11-05'), '5 листопада 2026 року');
  assert.equal(formatDateLong('2027-01-31'), '31 січня 2027 року');
});

test('parseAmount understands spaces, comma decimals and currency words', () => {
  assert.equal(parseAmount('1 500,50 грн'), 1500.5);
  assert.equal(parseAmount('+15 000.00 UAH'), 15000);
  assert.equal(parseAmount('2500'), 2500);
});

test('parseAmount understands thousands separators of both styles', () => {
  assert.equal(parseAmount('1,500.25'), 1500.25);
  assert.equal(parseAmount('1.500,25'), 1500.25);
  assert.equal(parseAmount('12 345,6'), 12345.6);
});

test('parseAmount reads three digits after a separator as thousands only when the whole sum is in groups of three', () => {
  assert.equal(parseAmount('1,234'), 1234);
  assert.equal(parseAmount('12.500'), 12500);
  assert.equal(parseAmount('1,234,567'), 1234567);
  assert.equal(parseAmount('1.234.567'), 1234567);
  assert.equal(parseAmount('1,234,567.89'), 1234567.89);
  assert.equal(parseAmount('450 000,00'), 450000);
  assert.equal(parseAmount('2100000,5'), 2100000.5);
});

test('parseAmount does not guess a sum whose separators can be read two ways', () => {
  // «450 000,000» може бути й 450 тисячами з трьома цифрами після коми, і 450 мільйонами.
  assert.equal(parseAmount('450 000,000'), null);
  assert.equal(parseAmount('2100000,505'), null);
  assert.equal(parseAmount('1234.567'), null);
  assert.equal(parseAmount('1.234,567'), null);
  assert.equal(parseAmount('1,234.567'), null);
  assert.equal(parseAmount('0,1234'), null);
  assert.equal(parseAmount('12,3456'), null);
});

test('parseAmount keeps the sign of an outgoing sum', () => {
  assert.equal(parseAmount('-300,00'), -300);
  assert.equal(parseAmount('−300,00'), -300);
});

test('parseAmount returns null for text without a number', () => {
  assert.equal(parseAmount('гривень'), null);
  assert.equal(parseAmount(''), null);
});

test('formatMoney groups thousands and always shows kopecks', () => {
  assert.equal(formatMoney(1500), '1 500,00');
  assert.equal(formatMoney(1234567.5), '1 234 567,50');
  assert.equal(formatMoney(0.07), '0,07');
});

test('formatMoney rounds to kopecks without float noise', () => {
  assert.equal(formatMoney(1.005), '1,01');
  assert.equal(formatMoney(349), '349,00');
});

test('plural picks the Ukrainian form by number', () => {
  const forms = ['день', 'дні', 'днів'];
  assert.equal(plural(1, forms), 'день');
  assert.equal(plural(2, forms), 'дні');
  assert.equal(plural(5, forms), 'днів');
  assert.equal(plural(11, forms), 'днів');
  assert.equal(plural(21, forms), 'день');
  assert.equal(plural(24, forms), 'дні');
  assert.equal(plural(112, forms), 'днів');
  assert.equal(plural(0, forms), 'днів');
});

test('addDays moves across month and year borders', () => {
  assert.equal(addDays('2026-12-30', 3), '2027-01-02');
  assert.equal(addDays('2026-03-01', -1), '2026-02-28');
});

test('weekday numbers Monday as 1 and Sunday as 7', () => {
  assert.equal(weekday('2026-11-23'), 1);
  assert.equal(weekday('2026-11-28'), 6);
  assert.equal(weekday('2026-11-29'), 7);
});

// Знахідка перевірки: три способи відповіді зліплювалися в «… або … або …».
test('a list of choices reads as a sentence: commas first and one "or" before the last', () => {
  assert.equal(orList([]), '');
  assert.equal(orList(['у застосунку банку']), 'у застосунку банку');
  assert.equal(orList(['у застосунку банку', 'у відділенні']), 'у застосунку банку або у відділенні');
  assert.equal(orList(['у застосунку банку', 'у чаті підтримки', 'у відділенні', 'електронною поштою']), 'у застосунку банку, у чаті підтримки, у відділенні або електронною поштою');
});

// Пункт переліку починається з великої літери. Латинську назву на кшталт «eBay» і скорочення не чіпаємо.
test('a list item written from a small Ukrainian letter gets a capital one, and nothing else changes', () => {
  assert.equal(capitalFirst('книга обліку доходів'), 'Книга обліку доходів');
  assert.equal(capitalFirst('їжа'), 'Їжа');
  assert.equal(capitalFirst('ґрант'), 'Ґрант');
  assert.equal(capitalFirst('Декларація'), 'Декларація');
  assert.equal(capitalFirst('eBay: звіт'), 'eBay: звіт');
  assert.equal(capitalFirst('ОК-7'), 'ОК-7');
  assert.equal(capitalFirst('«книга»'), '«книга»');
  assert.equal(capitalFirst(''), '');
  assert.equal(capitalFirst(null), '');
});

// Прохання перевірки: файли різних справ мали однакові назви. Тепер назва файлу каже, чий це документ і коли його складено.
test('the name of a saved file carries the name of the person and the date', () => {
  assert.equal(fileStem('Лист-пояснення', 'Коваленко Марія Іванівна', '2026-11-28'), 'Лист-пояснення Коваленко Марія Іванівна 2026-11-28');
  // Апостроф і дефіс у прізвищі лишаються, зайві пробіли зникають.
  assert.equal(fileStem('Перелік документів', '  Д’яченко-Ніжинська   Мар’яна ', '2026-11-28'), 'Перелік документів Д’яченко-Ніжинська Мар’яна 2026-11-28');
  // Поки імені немає, у назві лише документ і дата.
  assert.equal(fileStem('Лист-пояснення', '', '2026-11-28'), 'Лист-пояснення 2026-11-28');
  assert.equal(fileStem('Лист-пояснення', null, '2026-11-28'), 'Лист-пояснення 2026-11-28');
  assert.equal(fileStem('Лист-пояснення', '   ', ''), 'Лист-пояснення');
});

test('the name of a saved file keeps only letters, digits, hyphens and apostrophes of what the person typed', () => {
  // Знаки, яких не дозволяють назви файлів у Windows, і знаки розмітки зникають.
  assert.equal(fileStem('Лист', 'Ко/ва\\ле:н*ко? "Марія" <Іванівна>|', '2026-11-28'), 'Лист Коваленко Марія Іванівна 2026-11-28');
  assert.equal(fileStem('Лист', '<img src=x onerror=alert(1)>', '2026-11-28'), 'Лист img srcx onerroralert1 2026-11-28');
  // Крапки, переведення рядка, невидимі знаки й знаки зміни напрямку тексту теж.
  assert.equal(fileStem('Лист', '..\u202eКоваленко\n\tМарія\u200b.exe', '2026-11-28'), 'Лист Коваленко Маріяexe 2026-11-28');
  // Слово без жодної літери чи цифри в назву не йде, а літера, набрана двома знаками, лишається собою.
  assert.equal(fileStem('Лист', '--- Коваленко ’', '2026-11-28'), 'Лист Коваленко 2026-11-28');
  assert.equal(fileStem('Лист', 'Андрі\u0438\u0306', '2026-11-28'), 'Лист Андрій 2026-11-28');
  // Довге ім'я обрізається на межі слова.
  const long = fileStem('Лист', 'Коваленко-Петренко-Шевченко Марія-Вікторія-Олександра Олександрівна Додаткова', '2026-11-28');
  assert.equal(long, 'Лист Коваленко-Петренко-Шевченко 2026-11-28');
  const endless = 'Дужедовгепрізвищебезпробілівякенемаєкінцяікраюзовсім';
  assert.ok(endless.length > 40);
  assert.equal(fileStem('Лист', `${endless} Ім’я`, '2026-11-28'), `Лист ${endless.slice(0, 40)} 2026-11-28`);
  // Дата потрапляє в назву лише у вигляді рік-місяць-день.
  assert.equal(fileStem('Лист', 'Коваленко', '28.11.2026'), 'Лист Коваленко');
  assert.equal(fileStem('Лист', 'Коваленко', '../../x'), 'Лист Коваленко');
});

test('a list of things that are all meant is joined with «і»', () => {
  assert.equal(andList([]), '');
  assert.equal(andList(['«Виписка»']), '«Виписка»');
  assert.equal(andList(['«Виписка»', '«Розписка»']), '«Виписка» і «Розписка»');
  assert.equal(andList(['«Виписка»', '«Вклад»', '«Розписка»']), '«Виписка», «Вклад» і «Розписка»');
});
