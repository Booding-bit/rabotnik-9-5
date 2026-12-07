import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildPayerRequests, isOrganisation } from '../src/js/payer.js';
import { demoCase } from '../src/js/demo.js';
import { newOp } from '../src/js/case.js';

const TODAY = '2026-11-28';
const N = ' ';

function person() {
  return demoCase('person', TODAY);
}

test('a request is prepared only for payers who can reasonably confirm a transfer', () => {
  const requests = buildPayerRequests(person());
  assert.equal(requests.length, 1);
  assert.equal(requests[0].party, 'Коваленко Марія Іванівна');
  assert.deepEqual(requests[0].ops, [1]);
});

test('the message to the payer names the transfer and asks for a bank receipt', () => {
  assert.equal(
    buildPayerRequests(person())[0].message,
    `Добрий день! Мій банк перевіряє операції за рахунком і просить підтвердити переказ від вас: 05.10.2026, 10${N}000,00 грн. `
      + 'Будь ласка, надішліть мені квитанцію про цей переказ із вашого банківського застосунку (файл PDF) і, якщо можете, підпишіть коротке підтвердження: текст додаю. '
      + 'Якщо в тексті щось не так, виправте: у ньому має бути лише те, що було насправді. '
      + 'Документи потрібні лише для відповіді банку. Дякую!',
  );
});

test('several transfers of one payer go into one message', () => {
  const c = person();
  c.ops.push({ ...newOp('family'), date: '2026-10-30', amount: 2500, party: ' коваленко марія іванівна ', note: 'допомога' });
  const requests = buildPayerRequests(c);
  assert.equal(requests.length, 1);
  assert.deepEqual(requests[0].ops, [1, 4]);
  assert.match(requests[0].message, new RegExp(`підтвердити перекази від вас: 05\\.10\\.2026, 10${N}000,00 грн; 30\\.10\\.2026, 2${N}500,00 грн\\. `));
  assert.match(requests[0].message, /надішліть мені квитанції про ці перекази із вашого банківського застосунку \(файли PDF\)/);
});

test('a series of transfers is named with its period and number', () => {
  const c = person();
  c.ops = [{ ...newOp('shared'), date: '2026-10-01', dateTo: '2026-10-20', count: 3, amount: 9000, party: 'Сидоренко Ігор', note: 'частка за оренду будинку' }];
  assert.match(buildPayerRequests(c)[0].message, new RegExp(`підтвердити перекази від вас: з 01\\.10\\.2026 по 20\\.10\\.2026, 3 перекази на загальну суму 9${N}000,00 грн\\. `));
});

test('different payers get separate requests in the order of operations', () => {
  const c = person();
  c.ops.push({ ...newOp('debt_back'), date: '2026-10-22', amount: 4000, party: 'Іваненко Петро', relation: 'друг', note: 'повернення боргу' });
  const requests = buildPayerRequests(c);
  assert.deepEqual(requests.map((r) => r.party), ['Коваленко Марія Іванівна', 'Іваненко Петро']);
  assert.deepEqual(requests[1].ops, [4]);
});

test('outgoing operations, unnamed payers and refused cases get no request', () => {
  const c = person();
  c.ops = [
    { ...newOp('family'), dir: 'out', date: '2026-10-22', amount: 4000, party: 'Іваненко Петро', note: 'допомога' },
    { ...newOp('family'), date: '2026-10-22', amount: 4000, party: '  ', note: 'допомога' },
    { ...newOp('crypto'), date: '2026-10-22', amount: 4000, party: 'обмін', note: 'продаж' },
  ];
  assert.deepEqual(buildPayerRequests(c), []);
});

test('the confirmation for the payer to sign states only the transfer itself', () => {
  assert.deepEqual(buildPayerRequests(person())[0].blocks, [
    { t: 'title', text: 'ПІДТВЕРДЖЕННЯ', sub: 'переказу коштів' },
    { t: 'p', text: 'Я, Коваленко Марія Іванівна, підтверджую, що з мого рахунку на рахунок отримувача було переказано кошти.' },
    { t: 'p', text: 'Отримувач: Коваленко Олена Петрівна.' },
    { t: 'list', ordered: true, items: [`05.10.2026, 10${N}000,00 грн. Призначення переказу: ____________________ (наприклад, фінансова допомога чи подарунок).`] },
    { t: 'p', text: 'Ким я доводжуся отримувачу: мати.' },
    { t: 'p', text: 'Джерело цих коштів: ____________________ (наприклад, зарплата, пенсія, заощадження).' },
    { t: 'p', text: 'Банк і рахунок, з якого зроблено переказ: ____________________.' },
    { t: 'sign', date: 'Дата: ____________', name: 'Коваленко Марія Іванівна' },
  ]);
});

test('an unknown relation is left for the payer to fill in, and is not asked where it does not matter', () => {
  const c = person();
  c.ops[0].relation = '';
  assert.ok(buildPayerRequests(c)[0].blocks.some((b) => b.text === 'Ким я доводжуся отримувачу: ____________________.'));
  c.ops = [{ ...newOp('shared'), date: '2026-10-01', amount: 900, party: 'Сидоренко Ігор', note: 'частка за вечерю' }];
  assert.ok(!buildPayerRequests(c)[0].blocks.some((b) => b.t === 'p' && b.text.startsWith('Ким я доводжуся')));
});

test('a transfer in a foreign currency is named in that currency', () => {
  const c = person();
  c.ops = [{ ...newOp('family'), date: '2026-10-30', amount: 500, ccy: 'EUR', party: 'Коваленко Іван', relation: 'брат', note: 'допомога' }];
  const [request] = buildPayerRequests(c);
  assert.match(request.message, /підтвердити переказ від вас: 30\.10\.2026, 500,00 EUR\. /);
  assert.match(request.blocks.find((b) => b.t === 'list').items[0], /^30\.10\.2026, 500,00 EUR\./);
});

// Бланк підписує платник, тож у ньому не може бути слів, які людина написала від себе.
test('the confirmation never repeats the description the person wrote in the first person', () => {
  const c = person();
  c.ops[0].note = 'мама продала дачу і передала мені частину грошей';
  const [request] = buildPayerRequests(c);
  const text = JSON.stringify(request.blocks);
  assert.ok(!text.includes('мама продала'), text);
  assert.ok(!text.includes('передала мені'), text);
  assert.ok(!request.message.includes('мама продала'), request.message);
});

test('the payer names the transfer in the payer\'s own words, which depend on what the transfer was', () => {
  const purposeOf = (situation, extra = {}) => {
    const c = person();
    c.ops = [{ ...newOp(situation), date: '2026-10-22', amount: 4000, party: 'Іваненко Петро', relation: 'друг', note: 'повернення боргу, який я позичила', ...extra }];
    return buildPayerRequests(c)[0].blocks.find((b) => b.t === 'list').items[0];
  };
  // Знахідка перевірки: у документі на підпис стояло «фінансова допомога або подарунок», два варіанти одразу.
  // Що це було, знає платник: він вписує сам, а сервіс лише підказує, якими словами це називають.
  assert.equal(purposeOf('family'), `22.10.2026, 4${N}000,00 грн. Призначення переказу: ____________________ (наприклад, фінансова допомога чи подарунок).`);
  assert.equal(purposeOf('abroad_family'), `22.10.2026, 4${N}000,00 грн. Призначення переказу: ____________________ (наприклад, фінансова допомога чи подарунок).`);
  assert.equal(
    purposeOf('family', { dateTo: '2026-10-30', count: 3 }),
    `З 22.10.2026 по 30.10.2026, 3 перекази на загальну суму 4${N}000,00 грн. Призначення переказів: ____________________ (наприклад, фінансова допомога чи подарунок).`,
  );
  assert.equal(purposeOf('debt_back'), `22.10.2026, 4${N}000,00 грн. Призначення переказу: повернення боргу.`);
  assert.equal(purposeOf('loan'), `22.10.2026, 4${N}000,00 грн. Призначення переказу: позика.`);
  assert.equal(purposeOf('shared'), `22.10.2026, 4${N}000,00 грн. Призначення переказу: моя частка спільної витрати.`);
  // Про довільну операцію сервіс нічого не знає: призначення платник впише сам.
  assert.equal(purposeOf('other'), `22.10.2026, 4${N}000,00 грн. Призначення переказу: ____________________.`);
  assert.equal(
    purposeOf('shared', { dateTo: '2026-10-30', count: 3 }),
    `З 22.10.2026 по 30.10.2026, 3 перекази на загальну суму 4${N}000,00 грн. Призначення переказів: моя частка спільної витрати.`,
  );
});

test('a bank or a company is not asked to sign a confirmation written for a person', () => {
  for (const party of ['АТ «Ощадбанк»', 'Ощадбанк', 'АТ КБ "ПриватБанк"', 'monobank', 'Сенс Банк', 'ТОВ «Ромашка»', 'ПП Вектор', 'БФ «Добро»', 'Страхова компанія «Арсенал»', 'Wise', 'Acme LLC', 'Кредитна спілка «Довіра»']) {
    assert.equal(isOrganisation(party), true, party);
    const c = person();
    c.ops = [{ ...newOp('loan'), date: '2026-10-22', amount: 400000, party, note: 'кредит на квартиру' }];
    assert.deepEqual(buildPayerRequests(c), [], party);
  }
});

test('a person is still asked, whatever the surname and however the name is written', () => {
  for (const party of ['Коваленко Марія Іванівна', 'Іваненко П.П.', 'ФОП Петренко Олег', 'Компанієць Іван', 'Банківський Олег', 'Фондорко Ірина', 'мама', 'John Smith', 'Товстоліс Андрій']) {
    assert.equal(isOrganisation(party), false, party);
    const c = person();
    c.ops = [{ ...newOp('loan'), date: '2026-10-22', amount: 4000, party, note: 'позика' }];
    assert.equal(buildPayerRequests(c).length, 1, party);
  }
});

// ---------- Запити клієнтам підприємця ----------

function entrepreneur(ops) {
  const c = demoCase('fop', TODAY);
  c.ops = ops;
  return c;
}

function clientOp(fields) {
  return { ...newOp('fop_clients'), date: '2026-10-05', amount: 12000, party: 'ТОВ «Приклад»', note: 'оплата за розробку сайту', ...fields };
}

test('an entrepreneur gets a message that asks the client for the document still to be collected', () => {
  const requests = buildPayerRequests(entrepreneur([clientOp({ docs: { fop_contract: 'have', fop_act: 'will' } })]));
  assert.deepEqual(requests, [{
    kind: 'client',
    party: 'ТОВ «Приклад»',
    ops: [1],
    message: `Добрий день! Мій банк перевіряє операції за рахунком ФОП і просить документи за вашою оплатою: 05.10.2026, 12${N}000,00 грн. `
      + 'Будь ласка, надішліть мені підписаний з вашого боку примірник документа: акт наданих послуг або видаткову накладну. '
      + 'Документи потрібні лише для відповіді банку. Дякую!',
    // Фірма не підписує бланк, написаний для людини: клієнтові йде лише повідомлення.
    blocks: null,
  }]);
});

test('several documents and several payments of one client go into one message', () => {
  const [request, ...rest] = buildPayerRequests(entrepreneur([
    clientOp({ docs: { fop_contract: 'will', fop_act: 'will' } }),
    { ...newOp('fop_new'), date: '2026-10-01', dateTo: '2026-10-20', count: 3, amount: 9000, party: 'тов «приклад»', note: 'перші оплати', docs: { fop_contract: 'will' } },
  ]));
  assert.deepEqual(rest, []);
  assert.deepEqual(request.ops, [1, 2]);
  assert.equal(
    request.message,
    `Добрий день! Мій банк перевіряє операції за рахунком ФОП і просить документи за вашими оплатами: 05.10.2026, 12${N}000,00 грн; з 01.10.2026 по 20.10.2026, 3 оплати на загальну суму 9${N}000,00 грн. `
      + 'Будь ласка, надішліть мені підписані з вашого боку примірники документів: договір; акт наданих послуг або видаткову накладну. '
      + 'Документи потрібні лише для відповіді банку. Дякую!',
  );
});

// Знахідка перевірки: рядок «покупці — фізичні особи» (112 оплат на 150 000 грн) давав повідомлення,
// яке одному покупцеві називало кількість і суму оплат усіх покупців.
test('a series under a name that is not a firm may come from many buyers, so the message names the period and neither the count nor the total', () => {
  const series = (fields) => buildPayerRequests(entrepreneur([
    clientOp({ party: 'покупці — фізичні особи', date: '2026-10-01', dateTo: '2026-10-31', count: 112, amount: 150000, docs: { fop_act: 'will' }, ...fields }),
  ]))[0].message;
  const lead = 'Добрий день! Мій банк перевіряє операції за рахунком ФОП і просить документи за вашими оплатами';
  const tail = ' Будь ласка, надішліть мені підписаний з вашого боку примірник документа: акт наданих послуг або видаткову накладну. Документи потрібні лише для відповіді банку. Дякую!';
  assert.equal(series({}), `${lead}: з 01.10.2026 по 31.10.2026.${tail}`);
  assert.equal(series({ dateTo: '' }), `${lead}: 01.10.2026.${tail}`);
  assert.equal(series({ date: '', dateTo: '' }), `${lead}.${tail}`);
  // Людина, названа на ім'я, теж не фірма: скільки за цим рядком платників, сервіс не знає.
  assert.equal(series({ party: 'Іваненко Петро Іванович' }), `${lead}: з 01.10.2026 по 31.10.2026.${tail}`);
  // Фірма є одним клієнтом: свої оплати вона знає, а кількість і сума допомагають їх знайти.
  assert.equal(series({ party: 'ТОВ «Приклад»' }), `${lead}: з 01.10.2026 по 31.10.2026, 112 оплат на загальну суму 150${N}000,00 грн.${tail}`);
  // Одна оплата належить саме тому, кому йде повідомлення: її дата й сума лишаються.
  assert.equal(
    series({ dateTo: '', count: 1, amount: 1350 }),
    `Добрий день! Мій банк перевіряє операції за рахунком ФОП і просить документи за вашою оплатою: 01.10.2026, 1${N}350,00 грн.${tail}`,
  );
});

test('nothing is asked from a client when every document is at hand, absent or not marked', () => {
  assert.deepEqual(buildPayerRequests(entrepreneur([
    clientOp({ docs: { fop_contract: 'have', fop_act: 'have' } }),
    clientOp({ party: 'ТОВ «Друге»', docs: { fop_contract: 'none' } }),
    clientOp({ party: 'ТОВ «Третє»', docs: {} }),
    // Рахунок підприємець виставляє сам: у клієнта його не просять.
    clientOp({ party: 'ТОВ «Четверте»', docs: { fop_invoice: 'will' } }),
    // Списання й оплати без названого клієнта теж без запиту.
    clientOp({ party: 'ТОВ «П’яте»', dir: 'out', docs: { fop_act: 'will' } }),
    clientOp({ party: ' ', docs: { fop_act: 'will' } }),
  ])), []);
});

test('a request to a person is marked as such and keeps its form to sign', () => {
  const [request] = buildPayerRequests(person());
  assert.equal(request.kind, 'payer');
  assert.ok(Array.isArray(request.blocks) && request.blocks.length > 0);
});

test('a son who sends money from abroad gets a form in the currency of the transfer, and neither a bank that gave a credit nor an inheritance asks anybody', () => {
  const c = person();
  c.ops = [
    { ...newOp('abroad_family'), date: '2026-10-14', amount: 800, ccy: 'EUR', party: 'Коваленко Андрій Петрович', relation: 'син', note: 'допомога від сина, який працює в Польщі' },
    { ...newOp('credit'), date: '2026-10-08', amount: 250000, party: 'Кредитна спілка Добробут', note: 'споживчий кредит' },
    { ...newOp('inherited'), date: '2026-10-16', amount: 180000, party: 'Петренко Іван Іванович', note: 'спадщина' },
  ];
  const requests = buildPayerRequests(c);
  assert.equal(requests.length, 1);
  assert.equal(requests[0].kind, 'payer');
  assert.equal(requests[0].party, 'Коваленко Андрій Петрович');
  assert.match(requests[0].message, /14\.10\.2026, 800,00 EUR/);
  const text = JSON.stringify(requests[0].blocks);
  assert.match(text, /Призначення переказу: _{20} \(наприклад, фінансова допомога чи подарунок\)\./);
  assert.doesNotMatch(text, /допомога або подарунок/);
  assert.match(text, /Ким я доводжуся отримувачу/);
  assert.doesNotMatch(text, /працює в Польщі/);
});
