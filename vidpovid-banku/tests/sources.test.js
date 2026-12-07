// Джерела: коли кожну сторінку востаннє перечитували і як ці дати показано людині.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { SOURCES, sourceLabel, checkedDates, checkedText, checkedSpan, checkedSpanText } from '../src/js/sources.js';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');

test('every source says when its page was last read', () => {
  for (const [id, s] of Object.entries(SOURCES)) {
    assert.match(s.checked || '', /^\d{2}\.\d{2}\.\d{4}$/, `source ${id} does not say when it was read`);
  }
});

test('the dates of reading are listed once each, the earliest first', () => {
  // Простий порядок рядків поставив би 01.12 перед 28.11: дати треба порівнювати як дати.
  assert.deepEqual(checkedDates(['liga_rau', 'pb_request', 'dtkt_ok']), ['28.11.2026', '01.12.2026']);
  assert.deepEqual(checkedDates(['pb_request', 'dtkt_ok']), ['28.11.2026']);
  assert.deepEqual(checkedDates(['nope']), []);
  const across = { a: { checked: '05.01.2027' }, b: { checked: '28.11.2026' }, c: { checked: '01.12.2026' }, d: { checked: '28.11.2026' } };
  assert.deepEqual(checkedDates(['a', 'b', 'c', 'd'], across), ['28.11.2026', '01.12.2026', '05.01.2027']);
});

test('the dates of reading are written as a phrase for a page', () => {
  assert.equal(checkedText(['pb_request']), '28.11.2026');
  assert.equal(checkedText(['pb_request', 'liga_rau']), '28.11.2026 і 01.12.2026');
  assert.equal(checkedText([]), '');
  const across = { a: { checked: '05.01.2027' }, b: { checked: '28.11.2026' }, c: { checked: '01.12.2026' } };
  assert.equal(checkedText(['a', 'b', 'c'], across), '28.11.2026, 01.12.2026 і 05.01.2027');
});

test('the whole list of sources was read between two dates, and the footer says so', () => {
  assert.deepEqual(checkedSpan(), { from: '28.11.2026', to: '03.12.2026' });
  assert.equal(checkedSpanText(), 'з 28.11.2026 по 03.12.2026');
  const one = { a: { checked: '28.11.2026' }, b: { checked: '28.11.2026' } };
  assert.deepEqual(checkedSpan(one), { from: '28.11.2026', to: '28.11.2026' });
  assert.equal(checkedSpanText(one), '28.11.2026');
  assert.equal(checkedSpanText({}), '');
});

test('the pages read for the sections by client group are in the list with their own dates', () => {
  const added = {
    finance_flat: ['Finance.ua', '06.08.2025'],
    dtkt_notary: ['Дебет-Кредит', '04.12.2025'],
    dtkt_cash_limit: ['Дебет-Кредит', '06.05.2026'],
    dtkt_relatives: ['Дебет-Кредит', '08.05.2026'],
    dtkt_pep: ['Дебет-Кредит', '17.04.2026'],
    minfin_pep: ['Мінфін', '15.04.2026'],
    rau_64: ['Рада адвокатів України', '18.08.2026'],
    liga_rau: ['Бухгалтер.UA (ЛІГА:ЗАКОН)', '14.09.2026'],
    dtkt_adv_bank: ['Дебет-Кредит', '29.09.2026'],
    dtkt_adv_monitoring: ['Дебет-Кредит', '11.12.2025'],
    liga_decl: ['Бухгалтер.UA (ЛІГА:ЗАКОН)', '12.02.2026'],
    dtkt_decl: ['Дебет-Кредит', '03.02.2026'],
    buh_decl: ['Головбух', '15.01.2026'],
    finance_decl: ['Finance.ua', '24.04.2026'],
    yankiv_currency: ['YANKIV', 'оновлено 08.10.2026'],
    novyny_fop: ['Новини.LIVE', '28.08.2026'],
    seminar_platform: ['7eminar', '08.10.2025'],
  };
  for (const [id, [publisher, date]] of Object.entries(added)) {
    assert.ok(SOURCES[id], `source ${id} is missing`);
    assert.equal(SOURCES[id].publisher, publisher, `publisher of ${id}`);
    assert.equal(SOURCES[id].date, date, `date of ${id}`);
    // Сторінки про декларацію, про перекази між родичами й про купівлю квартири перечитано ще раз 02.12.2026.
    const reread = ['liga_decl', 'finance_decl', 'dtkt_relatives', 'finance_flat', 'rau_64'].includes(id);
    assert.equal(SOURCES[id].checked, reread ? '02.12.2026' : '01.12.2026', `reading date of ${id}`);
  }
  assert.equal(sourceLabel('rau_64'), 'Рада адвокатів України, 18.08.2026');
  // Перелік ПриватБанку перечитано 03.12.2026: за ним виправлено сторінку для публічних службовців і підказки про джерело коштів.
  assert.equal(SOURCES.pb_list.checked, '03.12.2026');
});

test('pages that were read again before the launch carry the date of that reading', () => {
  // 02.12.2026 звіряли спірні твердження: поріг, строк відповіді, готівку, скаргу, декларацію, цитати.
  for (const id of ['finance_income', 'dtkt_guide', 'seminar_fop', 'dtkt_relatives', 'unba', 'finance_tips', 'dtkt_signs', 'liga_decl', 'finance_decl', 'yankiv_structure', 'yankiv_request', 'law_adv_21', 'finance_flat', 'pb_limits', 'seminar_person', 'dtkt_limits_nov']) {
    assert.equal(SOURCES[id].checked, '02.12.2026', id);
  }
});

test('three documents of the National Bank that were read on 02.12.2026 are in the list', () => {
  const letter = SOURCES.nbu_threshold;
  assert.ok(letter, 'nbu_threshold');
  assert.equal(letter.publisher, 'Національний банк України');
  assert.equal(letter.url, 'https://bank.gov.ua/admin_uploads/law/L_31122025_100509.pdf');
  assert.match(letter.title, /Про розгляд листа/);
  assert.match(letter.title, /Асоціації українських банків/);
  // Власної дати на листі не видно, тому її не названо.
  assert.equal(letter.date, '');
  assert.equal(letter.checked, '02.12.2026');

  // Правило про готівку на поточному рахунку беремо з чинної постанови: вона діє з 01.01.2025.
  const rule = SOURCES.nbu_153;
  assert.ok(rule, 'nbu_153');
  assert.equal(rule.publisher, 'Національний банк України');
  assert.equal(rule.url, 'https://bank.gov.ua/admin_uploads/law/20122024_153.pdf');
  assert.match(rule.title, /^Постанова Правління Національного банку України від 20\.12\.2024 № 153/);
  // Друга повторна перевірка: назву було переказано своїми словами. Тепер вона така, як надрукована в самій постанові.
  assert.equal(rule.title, 'Постанова Правління Національного банку України від 20.12.2024 № 153 «Про затвердження Положення про порядок організації виконання окремих вимог законодавства у сфері фінансового моніторингу, валютного нагляду, нагляду у сфері реалізації спеціальних економічних та інших обмежувальних заходів (санкцій) протягом дії воєнного стану та внесення змін до деяких нормативно-правових актів Національного банку України» (первісна редакція)');
  // Прочитано текст, ухвалений 20.12.2024, без пізніших змін: це сказано в самій назві.
  assert.match(rule.title, /первісна редакція/);
  assert.equal(rule.date, '20.12.2024');
  assert.equal(rule.checked, '02.12.2026');

  // Лист про політично значущих осіб прочитано на сайті регулятора. Дати й номера в його тексті немає.
  const pep = SOURCES.nbu_pep;
  assert.ok(pep, 'nbu_pep');
  assert.equal(pep.publisher, 'Національний банк України');
  assert.equal(pep.url, 'https://bank.gov.ua/admin_uploads/law/L_14042026_33646.pdf');
  assert.match(pep.title, /Про взаємовідносини з політично значущими особами/);
  assert.equal(pep.date, '');
  assert.equal(pep.checked, '02.12.2026');
});

// Для переліку документів адвоката 02.12.2026 прочитано ще дві сторінки: про облік доходів і про реєстр адвокатів.
test('the page about the record of income of independent professionals is in the list with its date', () => {
  const record = SOURCES.dtkt_record;
  assert.ok(record, 'dtkt_record');
  assert.equal(record.publisher, 'Дебет-Кредит');
  assert.equal(record.title, 'За якою формою фізособи, що провадять незалежну професійну діяльність, ведуть облік доходів і витрат?');
  assert.equal(record.date, '04.09.2025');
  assert.equal(record.url, 'https://news.dtkt.ua/simple/common/102794-za-iakoiu-formoiu-fizosobi-shho-provadiat-nezaleznu-profesiinu-diialnist-vedut-oblik-doxodiv-i-vitrat');
  assert.equal(record.checked, '02.12.2026');
  assert.match(SOURCES.law_adv_17.title, /стаття 17 «Єдиний реєстр адвокатів України»$/);
});

test('an act that lost force and the retellings replaced by the document itself are out of the list', () => {
  // Постанова № 60 втратила чинність 01.01.2025: її названо в переліку до постанови № 153.
  assert.equal(SOURCES.nbu_60, undefined);
  // Умови з листа про політично значущих осіб тепер наведено за самим листом, а не за переказами.
  assert.equal(SOURCES.dtkt_pep2, undefined);
  assert.equal(SOURCES.mind_pep, undefined);
});

test('a page that moved is listed under the address that answers now', () => {
  assert.equal(SOURCES.yankiv_structure.url, 'https://yankiv.ua/lyst-poyasnennya-do-banku-pohodzhennya-koshtiv/');
  assert.equal(SOURCES.yankiv_request.url, 'https://yankiv.ua/bank-nadislav-zapyt-pro-pohodzhennya-koshtiv/');
  for (const [id, s] of Object.entries(SOURCES)) assert.equal(/\/\/yankiv\.com\//.test(s.url), false, id);
});

// Друга повторна перевірка: три сторінки прочитано 03.12.2026. З ними відмова каже, де шукати адвоката
// і як дізнатися про безоплатну правничу допомогу, а сторінка для службовців — де декларант бачить подане.
test('the register of advocates, the consultation on free legal aid and the order of the register of declarations are in the list', () => {
  assert.deepEqual(SOURCES.erau, {
    publisher: 'Національна асоціація адвокатів України',
    title: 'Єдиний реєстр адвокатів України: пошук адвоката',
    date: '',
    url: 'https://erau.unba.org.ua/',
    checked: '03.12.2026',
  });
  assert.deepEqual(SOURCES.legal_aid, {
    publisher: 'Судова влада України',
    title: 'Як отримати безоплатну правничу допомогу дистанційно: консультація Міністерства юстиції України',
    date: '21.08.2026',
    url: 'https://court.gov.ua/press/news/2084499/',
    checked: '03.12.2026',
  });
  assert.equal(SOURCES.nazk_order.publisher, 'Національне агентство з питань запобігання корупції');
  assert.equal(SOURCES.nazk_order.url, 'https://nazk.gov.ua/wp-content/uploads/2023/02/Poryadok-zi-zminamy_11.11.2022_257_22.pdf');
  assert.equal(SOURCES.nazk_order.checked, '03.12.2026');
  // Копія на сайті НАЗК містить зміни від 11.11.2022: пізніших ми не читали, тож редакцію названо в самій назві.
  assert.equal(SOURCES.nazk_order.title, 'Порядок формування, ведення та оприлюднення (надання) інформації Єдиного державного реєстру декларацій осіб, уповноважених на виконання функцій держави або місцевого самоврядування (наказ від 23.07.2021, зі змінами від 11.11.2022)');
  assert.equal(SOURCES.nazk_order.date, '11.11.2022');
});

test('every source in the list is cited by a text of the site, so the list holds no page that proves nothing', () => {
  const files = [];
  const walk = (dir) => {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) walk(full);
      else if (/\.m?js$/.test(entry.name) && entry.name !== 'sources.js') files.push(full);
    }
  };
  walk(path.join(ROOT, 'src'));
  const code = files.map((file) => fs.readFileSync(file, 'utf8')).join('\n');
  for (const id of Object.keys(SOURCES)) {
    assert.match(code, new RegExp(`['"]${id}['"]|SOURCES\\.${id}\\b`), `source ${id} is cited nowhere`);
  }
  // Сторінки, які нічого не підтверджували або були лише дописом на форумі, зі списку прибрано.
  for (const id of ['telegraf_limits', 'nbu_consumer', 'nbu_faq', 'reddit_tutor']) assert.equal(SOURCES[id], undefined, id);
});

test('no two sources point to the same page', () => {
  const urls = Object.values(SOURCES).map((s) => s.url);
  assert.equal(new Set(urls).size, urls.length);
});

test('the articles of the law on advocacy are cited from the copy that was really opened, and it is called unofficial', () => {
  for (const [id, article] of [['law_adv_17', 'стаття 17'], ['law_adv_21', 'стаття 21'], ['law_adv_22', 'стаття 22'], ['law_adv_23', 'стаття 23']]) {
    assert.ok(SOURCES[id], `source ${id} is missing`);
    assert.equal(SOURCES[id].publisher, 'Кодекси України (неофіційна копія закону)');
    assert.ok(SOURCES[id].title.startsWith('Закон України «Про адвокатуру та адвокатську діяльність» від 05.07.2012 № 5076-VI'), id);
    assert.ok(SOURCES[id].title.includes(article), id);
    // Дати редакції на сторінці немає, тому й ми її не називаємо.
    assert.equal(SOURCES[id].date, '');
    assert.equal(SOURCES[id].checked, ['law_adv_17', 'law_adv_21'].includes(id) ? '02.12.2026' : '01.12.2026');
    assert.match(SOURCES[id].url, /^https:\/\/kodeksy\.com\.ua\/pro_advokaturu_ta_advokats_ku_diyal_nist\/(?:17|2[123])\.htm$/);
  }
  assert.equal(sourceLabel('law_adv_22'), 'Кодекси України (неофіційна копія закону)');
});
