import { test } from 'node:test';
import assert from 'node:assert/strict';
import { setField, addOp, removeOp, importRows, addExtraRow, removeExtraRow, isSeries, togglePhrase } from '../src/js/edit.js';
import { emptyCase, normalizeCase } from '../src/js/case.js';
import { demoCase } from '../src/js/demo.js';

const TODAY = '2026-11-28';

test('a text field is changed in a copy, the original case stays as it was', () => {
  const before = emptyCase();
  const after = setField(before, 'profile.name', 'Коваленко Олена Петрівна');
  assert.equal(after.profile.name, 'Коваленко Олена Петрівна');
  assert.equal(before.profile.name, '');
  assert.notEqual(after, before);
  assert.equal(setField(before, 'profile.fop.activity', 'розробка сайтів').profile.fop.activity, 'розробка сайтів');
  assert.equal(setField(before, 'request.text', 'Просимо надати документи').request.text, 'Просимо надати документи');
  assert.equal(setField(before, 'extraNote', 'Додаткові відомості').extraNote, 'Додаткові відомості');
});

test('dates, numbers and switches are brought to their types', () => {
  let c = emptyCase();
  c = setField(c, 'request.received', '2026-11-27');
  assert.equal(c.request.received, '2026-11-27');
  assert.equal(setField(c, 'request.received', 'завтра').request.received, '');
  c = setField(c, 'request.deadlineMode', 'workdays');
  c = setField(c, 'request.deadlineDays', '3');
  assert.equal(c.request.deadlineMode, 'workdays');
  assert.equal(c.request.deadlineDays, 3);
  assert.equal(setField(c, 'request.deadlineDays', 'три').request.deadlineDays, null);
  assert.equal(setField(c, 'withTable', true).withTable, true);
  assert.equal(setField(c, 'truthConfirmed', true).truthConfirmed, true);
  assert.equal(setField(setField(c, 'truthConfirmed', true), 'truthConfirmed', false).truthConfirmed, false);
});

test('assurances are switched on and off', () => {
  let c = setField(emptyCase(), 'assurances.lawful', true);
  assert.deepEqual(c.assurances, { lawful: true });
  c = setField(c, 'assurances.lawful', false);
  assert.deepEqual(c.assurances, {});
});

test('situations are switched on and off and keep the order of the catalogue', () => {
  let c = setField(emptyCase(), 'situations.services', true);
  c = setField(c, 'situations.family', true);
  assert.deepEqual(c.situations, ['family', 'services']);
  c = setField(c, 'situations.family', true);
  assert.deepEqual(c.situations, ['family', 'services']);
  c = setField(c, 'situations.services', false);
  assert.deepEqual(c.situations, ['family']);
  assert.deepEqual(setField(c, 'situations.fop_clients', true).situations, ['family']);
});

test('switching between a person and an entrepreneur keeps only what fits', () => {
  const person = demoCase('person', TODAY);
  const fop = setField(person, 'who', 'fop');
  assert.equal(fop.who, 'fop');
  assert.deepEqual(fop.situations, []);
  assert.deepEqual(fop.ops.map((op) => op.situation), ['fop_other', 'fop_other', 'fop_other']);
  assert.deepEqual(fop.assurances, { lawful: true, personal: true, cooperate: true });
  assert.deepEqual(setField(setField(person, 'assurances.no_business', true), 'who', 'fop').assurances, { lawful: true, personal: true, cooperate: true });
  assert.equal(setField(person, 'who', 'robot').who, 'person');
});

test('switching the account type and back restores the situations, the document marks and the assurances', () => {
  let person = demoCase('person', TODAY);
  person = setField(person, 'assurances.no_business', true);
  person = setField(person, 'ops.demo1.docsText.kinship', 'Копія мого свідоцтва про народження');
  const back = setField(setField(person, 'who', 'fop'), 'who', 'person');
  assert.deepEqual(back.ops.map((op) => op.situation), person.ops.map((op) => op.situation));
  assert.deepEqual(back.ops.map((op) => op.docs), person.ops.map((op) => op.docs));
  assert.deepEqual(back.ops.map((op) => op.docsText), person.ops.map((op) => op.docsText));
  assert.deepEqual(back.situations, person.situations);
  assert.deepEqual(back.assurances, person.assurances);
  assert.notDeepEqual(person.situations, []);
  assert.notDeepEqual(person.ops[0].docs, {});
});

test('what was chosen for the other account type survives the way there and back as well', () => {
  let c = demoCase('person', TODAY);
  c = setField(c, 'who', 'fop');
  c = setField(c, 'ops.demo1.situation', 'fop_clients');
  c = setField(c, 'ops.demo1.docs.fop_contract', 'have');
  c = setField(c, 'situations.fop_new', true);
  c = setField(c, 'assurances.fop_taxes', true);
  const person = setField(c, 'who', 'person');
  assert.equal(person.ops[0].situation, 'family');
  assert.equal(person.ops[0].docs.fop_contract, undefined);
  assert.equal(person.situations.includes('fop_new'), false);
  assert.equal(person.assurances.fop_taxes, undefined);
  const fop = setField(person, 'who', 'fop');
  assert.equal(fop.ops[0].situation, 'fop_clients');
  assert.equal(fop.ops[0].docs.fop_contract, 'have');
  assert.deepEqual(fop.situations, ['fop_clients', 'fop_new']);
  assert.equal(fop.assurances.fop_taxes, true);
});

test('an operation added for an entrepreneur becomes free-form for a person and returns to its kind afterwards', () => {
  let c = setField(emptyCase(), 'who', 'fop');
  c = addOp(c, 'fop_cash').next;
  const id = c.ops[0].id;
  c = setField(c, `ops.${id}.docs.fop_expenses`, 'have');
  const person = setField(c, 'who', 'person');
  assert.equal(person.ops[0].situation, 'other');
  assert.equal(person.ops[0].dir, 'out');
  const fop = setField(person, 'who', 'fop');
  assert.equal(fop.ops[0].situation, 'fop_cash');
  assert.deepEqual(fop.ops[0].docs, { fop_expenses: 'have' });
});

test('the fields of an operation are edited by its id', () => {
  let c = demoCase('person', TODAY);
  c = setField(c, 'ops.demo1.amount', '12 500,50');
  assert.equal(c.ops[0].amount, 12500.5);
  assert.equal(setField(c, 'ops.demo1.amount', '').ops[0].amount, 0);
  assert.equal(setField(c, 'ops.demo1.amount', '-5').ops[0].amount, 0);
  c = setField(c, 'ops.demo1.party', 'Коваленко М. І.');
  c = setField(c, 'ops.demo1.dir', 'out');
  c = setField(c, 'ops.demo1.date', '2026-10-06');
  c = setField(c, 'ops.demo1.note', 'допомога');
  c = setField(c, 'ops.demo1.relation', 'батько');
  assert.deepEqual(
    [c.ops[0].party, c.ops[0].dir, c.ops[0].date, c.ops[0].note, c.ops[0].relation],
    ['Коваленко М. І.', 'out', '2026-10-06', 'допомога', 'батько'],
  );
  assert.equal(c.ops[1].amount, 13500);
});

test('document marks are set and removed, a custom wording is kept', () => {
  let c = demoCase('person', TODAY);
  c = setField(c, 'ops.demo1.docs.gift_contract', 'will');
  assert.equal(c.ops[0].docs.gift_contract, 'will');
  c = setField(c, 'ops.demo1.docs.kinship', '');
  assert.equal('kinship' in c.ops[0].docs, false);
  c = setField(c, 'ops.demo1.docsText.sender_receipt', 'Квитанція ПриватБанку від 05.10.2026');
  assert.equal(c.ops[0].docsText.sender_receipt, 'Квитанція ПриватБанку від 05.10.2026');
  assert.equal(setField(c, 'ops.demo1.docs.lease', 'have').ops[0].docs.lease, undefined);
});

test('changing the kind of an operation drops the marks of documents that no longer apply', () => {
  let c = demoCase('person', TODAY);
  c = setField(c, 'ops.demo1.situation', 'loan');
  assert.equal(c.ops[0].situation, 'loan');
  assert.deepEqual(c.ops[0].docs, { kinship: 'have', sender_receipt: 'will', donor_income: 'will' });
  assert.deepEqual(c.situations, ['family', 'loan', 'services', 'sale_items']);
  c = setField(c, 'ops.demo1.situation', 'sale_items');
  assert.deepEqual(c.ops[0].docs, {});
});

test('a series of operations is switched on and off', () => {
  let c = demoCase('person', TODAY);
  assert.equal(isSeries(c.ops[0]), false);
  assert.equal(isSeries(c.ops[1]), true);
  c = setField(c, 'ops.demo1.series', true);
  assert.equal(isSeries(c.ops[0]), true);
  assert.equal(c.ops[0].count, 2);
  c = setField(c, 'ops.demo1.count', '5');
  c = setField(c, 'ops.demo1.dateTo', '2026-10-20');
  c = setField(c, 'ops.demo1.series', false);
  assert.equal(c.ops[0].count, 1);
  assert.equal(c.ops[0].dateTo, '');
  assert.equal(isSeries(c.ops[0]), false);
});

// Знахідка другої повторної перевірки: платіж, якого ще не було (банк питає до угоди), не можна було описати чесно.
test('the mark of a payment that is not made yet lives only on a single outgoing operation', () => {
  let c = normalizeCase(demoCase('person', TODAY));
  assert.equal(c.ops[0].planned, false);
  // На надходженні позначка не тримається: воно або було, або його ще нема про що пояснювати.
  c = setField(c, 'ops.demo1.planned', true);
  assert.equal(c.ops[0].planned, false);
  c = setField(c, 'ops.demo1.dir', 'out');
  c = setField(c, 'ops.demo1.planned', true);
  assert.equal(c.ops[0].planned, true);
  // Серія операцій запланованою не буває.
  const series = setField(c, 'ops.demo1.series', true);
  assert.equal(series.ops[0].planned, false);
  // Напрям змінено на надходження: позначка знімається.
  assert.equal(setField(c, 'ops.demo1.dir', 'in').ops[0].planned, false);
  assert.equal(setField(c, 'ops.demo1.planned', false).ops[0].planned, false);
  // Зі збережених даних читається лише справжнє «так».
  const saved = JSON.parse(JSON.stringify(c));
  saved.ops[0].planned = 'yes';
  assert.equal(normalizeCase(saved).ops[0].planned, false);
});

test('switching a series to one operation and back returns the last date and the number of operations', () => {
  // Знахідка перевірки: перемикач (і стрілки на ньому) стирав дату останньої операції й скидав кількість на 2,
  // тож лист називав дві операції замість трьох, а перевірка цього не помічала.
  let c = demoCase('person', TODAY);
  c = setField(c, 'ops.demo1.series', true);
  c = setField(c, 'ops.demo1.count', '3');
  c = setField(c, 'ops.demo1.dateTo', '2026-10-20');
  c = setField(c, 'ops.demo1.series', false);
  assert.equal(c.ops[0].count, 1);
  assert.equal(c.ops[0].dateTo, '');

  // Відкладене переживає збереження в браузері.
  c = normalizeCase(JSON.parse(JSON.stringify(c)));
  c = setField(c, 'ops.demo1.series', true);
  assert.equal(c.ops[0].count, 3);
  assert.equal(c.ops[0].dateTo, '2026-10-20');
  assert.equal(isSeries(c.ops[0]), true);

  // Нова серія без відкладеного починається з двох операцій, як і раніше.
  c = setField(c, 'ops.demo1.series', false);
  c = normalizeCase({ ...c, ops: c.ops.map((op) => ({ ...op, kept: null })) });
  c = setField(c, 'ops.demo1.series', true);
  assert.equal(c.ops[0].count, 2);
  assert.equal(c.ops[0].dateTo, '');
});

test('what is set aside from a series is checked like any saved data', () => {
  const c = demoCase('person', TODAY);
  const saved = (kept) => normalizeCase({ ...c, ops: [{ ...c.ops[0], count: 1, dateTo: '', kept }] }).ops[0].kept;
  assert.deepEqual(saved({ count: 3, dateTo: '2026-10-20' }), { count: 3, dateTo: '2026-10-20' });
  assert.deepEqual(saved({ count: 70000, dateTo: 'завтра' }), { count: 9999, dateTo: '' });
  assert.equal(saved({ count: 1, dateTo: '' }), null);
  assert.equal(saved('<script>'), null);
  assert.equal(saved(undefined), null);
  // У серії відкладати нічого: її числа й так на місці.
  assert.equal(normalizeCase({ ...c, ops: [{ ...c.ops[0], count: 4, dateTo: '2026-10-20', kept: { count: 3, dateTo: '2026-10-19' } }] }).ops[0].kept, null);
});

test('an unknown operation changes nothing and an unknown field is a programming error', () => {
  const c = demoCase('person', TODAY);
  assert.deepEqual(setField(c, 'ops.nope.amount', '5'), c);
  assert.throws(() => setField(c, 'profile.shoeSize', '42'), /profile\.shoeSize/);
  assert.throws(() => setField(c, 'ops.demo1.colour', 'red'), /colour/);
  assert.throws(() => setField(c, 'teleport', '1'), /teleport/);
});

test('an operation is added with its kind and can be removed', () => {
  const start = emptyCase();
  const { next, id } = addOp(start, 'family');
  assert.equal(next.ops.length, 1);
  assert.equal(next.ops[0].id, id);
  assert.equal(next.ops[0].situation, 'family');
  assert.deepEqual(next.situations, ['family']);
  assert.equal(start.ops.length, 0);
  const second = addOp(next, 'services');
  assert.deepEqual(second.next.situations, ['family', 'services']);
  assert.notEqual(second.id, id);
  const removed = removeOp(second.next, id);
  assert.deepEqual(removed.ops.map((op) => op.id), [second.id]);
  assert.deepEqual(removed.situations, ['family', 'services']);
  assert.deepEqual(removeOp(removed, 'nope'), removed);
});

test('an operation of a kind that does not fit the audience is added as the general kind', () => {
  const { next } = addOp(emptyCase(), 'fop_clients');
  assert.equal(next.ops[0].situation, 'other');
});

test('rows of a statement become operations that remember their source line', () => {
  const rows = [
    { date: '2026-10-05', amount: 10000, dir: 'in', text: 'Переказ від Коваленко М.І.' },
    { date: '2026-10-17', amount: 8200, dir: 'out', text: 'Оплата в магазині' },
  ];
  const { next, added } = importRows(emptyCase(), rows, 'family');
  assert.equal(added, 2);
  assert.deepEqual(
    next.ops.map((op) => [op.situation, op.date, op.amount, op.dir, op.imported, op.party, op.note]),
    [
      ['family', '2026-10-05', 10000, 'in', 'Переказ від Коваленко М.І.', '', ''],
      ['family', '2026-10-17', 8200, 'out', 'Оплата в магазині', '', ''],
    ],
  );
  assert.deepEqual(next.situations, ['family']);
});

test('an import cannot push the case over the limit of operations', () => {
  const rows = Array.from({ length: 250 }, (_, i) => ({ date: '2026-10-05', amount: i + 1, dir: 'in', text: '' }));
  const { next, added } = importRows(demoCase('person', TODAY), rows, 'family');
  assert.equal(next.ops.length, 200);
  assert.equal(added, 197);
  const full = addOp(next, 'family');
  assert.equal(full.id, null);
  assert.equal(full.next.ops.length, 200);
});

test('the fields of an additional letter are edited', () => {
  let c = emptyCase();
  c = setField(c, 'extra.reason.blockedSince', '2026-11-25');
  assert.deepEqual(c.extra, { reason: { blockedSince: '2026-11-25' } });
  c = setField(c, 'extra.extension.partial', true);
  c = setField(c, 'extra.extension.reason', 'довідку ще не сформовано');
  assert.deepEqual(c.extra.extension, { until: '', reason: 'довідку ще не сформовано', partial: true });
  c = setField(c, 'extra.followup.attachments', 'Довідка про доходи\nКвитанція');
  assert.deepEqual(c.extra.followup.attachments, ['Довідка про доходи', 'Квитанція']);
  assert.throws(() => setField(c, 'extra.reason.colour', 'red'), /colour/);
  assert.throws(() => setField(c, 'extra.nope.x', '1'), /nope/);
});

test('questions of a repeated request are added, edited and removed', () => {
  let c = addExtraRow(emptyCase(), 'followup', 'items');
  c = addExtraRow(c, 'followup', 'items');
  assert.deepEqual(c.extra.followup.items, [{ question: '', answer: '' }, { question: '', answer: '' }]);
  c = setField(c, 'extra.followup.items.1.question', 'Чому перекази щомісяця?');
  c = setField(c, 'extra.followup.items.1.answer', 'Це допомога від матері.');
  assert.deepEqual(c.extra.followup.items[1], { question: 'Чому перекази щомісяця?', answer: 'Це допомога від матері.' });
  c = removeExtraRow(c, 'followup', 'items', 0);
  assert.deepEqual(c.extra.followup.items, [{ question: 'Чому перекази щомісяця?', answer: 'Це допомога від матері.' }]);
  assert.deepEqual(setField(c, 'extra.followup.items.7.question', 'x'), c);
  assert.throws(() => addExtraRow(c, 'reason', 'blockedSince'), /blockedSince/);
});

test('every edit leaves a case that is already in its saved shape', () => {
  let c = demoCase('person', TODAY);
  c = setField(c, 'ops.demo2.count', '12');
  c = addOp(c, 'own').next;
  c = setField(c, 'extra.complaint.sentHow', 'у чаті підтримки');
  assert.deepEqual(normalizeCase(c), c);
});

test('the confirmation of truth is withdrawn when the case changes after it', () => {
  let c = setField(emptyCase(), 'profile.name', 'Коваленко Олена Петрівна');
  const added = addOp(c, 'family');
  c = setField(added.next, 'truthConfirmed', true);
  assert.equal(c.truthConfirmed, true);

  assert.equal(setField(c, 'profile.name', 'Коваленко Олена').truthConfirmed, false);
  assert.equal(setField(c, 'who', 'fop').truthConfirmed, false);
  assert.equal(setField(c, 'request.date', '2026-11-27').truthConfirmed, false);
  assert.equal(setField(c, `ops.${added.id}.note`, 'подарунок').truthConfirmed, false);
  assert.equal(setField(c, `ops.${added.id}.docs.kinship`, 'have').truthConfirmed, false);
  assert.equal(setField(c, 'assurances.lawful', true).truthConfirmed, false);
  assert.equal(setField(c, 'extraNote', 'додатково').truthConfirmed, false);
  assert.equal(setField(c, 'withTable', true).truthConfirmed, false);
  assert.equal(addOp(c, 'family').next.truthConfirmed, false);
  assert.equal(removeOp(c, added.id).truthConfirmed, false);
  assert.equal(importRows(c, [{ date: '2026-11-05', amount: 100, dir: 'in', text: 'Переказ' }], 'family').next.truthConfirmed, false);
});

test('the fields of the additional letters do not withdraw the confirmation of truth', () => {
  let c = setField(emptyCase(), 'truthConfirmed', true);
  c = setField(c, 'extra.reason.blockedSince', '2026-11-20');
  assert.equal(c.truthConfirmed, true);
  c = addExtraRow(c, 'followup', 'items');
  assert.equal(c.truthConfirmed, true);
  c = setField(c, 'extra.followup.items.0.question', 'Звідки кошти?');
  assert.equal(c.truthConfirmed, true);
  assert.equal(removeExtraRow(c, 'followup', 'items', 0).truthConfirmed, true);
});

test('a currency typed into the sum field sets the currency of the operation', () => {
  let c = demoCase('person', TODAY);
  c = setField(c, 'ops.demo1.amount', '12000$');
  assert.equal(c.ops[0].amount, 12000);
  assert.equal(c.ops[0].ccy, 'USD');
  c = setField(c, 'ops.demo1.amount', '12 500,50');
  assert.equal(c.ops[0].amount, 12500.5);
  assert.equal(c.ops[0].ccy, 'USD');
  c = setField(c, 'ops.demo1.amount', '4 000 грн');
  assert.equal(c.ops[0].ccy, 'UAH');
  assert.equal(setField(c, 'ops.demo1.amount', '1e6').ops[0].amount, 0);
  assert.equal(setField(c, 'ops.demo1.amount', 'abc').ops[0].amount, 0);
  assert.equal(setField(c, 'ops.demo1.amount', '0').ops[0].amount, 0);
  assert.equal(setField(c, 'ops.demo1.amount', 'abc').ops[0].ccy, 'UAH');
});

test('the currency and the hryvnia equivalent of an operation are edited', () => {
  let c = demoCase('person', TODAY);
  c = setField(c, 'ops.demo1.ccy', 'EUR');
  assert.equal(c.ops[0].ccy, 'EUR');
  assert.equal(c.ops[0].amount, 10000);
  c = setField(c, 'ops.demo1.uah', '498 000,50 грн');
  assert.equal(c.ops[0].uah, 498000.5);
  assert.equal(setField(c, 'ops.demo1.uah', '100 USD').ops[0].uah, 0);
  assert.equal(setField(c, 'ops.demo1.uah', '').ops[0].uah, 0);
  assert.equal(setField(c, 'ops.demo1.ccy', 'UAH').ops[0].uah, 0);
  assert.equal(setField(c, 'ops.demo1.ccy', 'RUB').ops[0].ccy, 'UAH');
  assert.equal(setField(setField(c, 'truthConfirmed', true), 'ops.demo1.ccy', 'USD').truthConfirmed, false);
});

test('rows of a statement keep their currency when they become operations', () => {
  const rows = [
    { date: '2026-11-05', amount: 1200, dir: 'in', ccy: 'USD', text: 'SWIFT' },
    { date: '2026-11-06', amount: 500, dir: 'in', ccy: 'UAH', text: 'Переказ' },
    { date: '2026-11-07', amount: 700, dir: 'in', text: 'Без валюти' },
  ];
  const { next } = importRows(emptyCase(), rows, 'abroad');
  assert.deepEqual(next.ops.map((op) => [op.amount, op.ccy]), [[1200, 'USD'], [500, 'UAH'], [700, 'UAH']]);
});

test('own documents come from the lines of a text field, and the confirmation of truth is asked again', () => {
  let c = demoCase('person', TODAY);
  c = setField(c, 'truthConfirmed', true);
  const id = c.ops[0].id;
  c = setField(c, `ops.${id}.own`, 'Звіт про оцінку майна\r\nДекларація НАЗК\n');
  assert.deepEqual(c.ops[0].own, ['Звіт про оцінку майна', 'Декларація НАЗК']);
  assert.equal(c.truthConfirmed, false);
  assert.deepEqual(setField(c, `ops.${id}.own`, '').ops[0].own, []);
});

// Готову фразу людина додає одним натисканням, а другим прибирає. Решту свого тексту вона бачить такою, якою написала.
test('a ready phrase is added to the note as a new line and taken back by the second tap', () => {
  const phrase = 'Прошу врахувати надані пояснення й документи та зняти обмеження з мого рахунку.';
  const empty = emptyCase();
  const added = togglePhrase(empty, phrase);
  assert.equal(added.extraNote, phrase);
  assert.equal(empty.extraNote, '');
  assert.equal(togglePhrase(added, phrase).extraNote, '');

  const own = setField(emptyCase(), 'extraNote', 'Переказ був разовим.  Більше таких не буде.\n\n');
  const both = togglePhrase(own, phrase);
  assert.equal(both.extraNote, `Переказ був разовим.  Більше таких не буде.\n${phrase}`);
  // Прибирається лише сама фраза: текст людини лишається, як був.
  assert.equal(togglePhrase(both, phrase).extraNote, 'Переказ був разовим.  Більше таких не буде.');
  // Фразу могли перенести всередину рядка: тоді зникає вона сама, а сусідні речення зсуваються.
  const inside = setField(emptyCase(), 'extraNote', `Перше. ${phrase} Друге.\nТретє.`);
  assert.equal(togglePhrase(inside, phrase).extraNote, 'Перше. Друге.\nТретє.');
  const first = setField(emptyCase(), 'extraNote', `${phrase}\nДруге.`);
  assert.equal(togglePhrase(first, phrase).extraNote, 'Друге.');
});

test('a ready phrase asks for the confirmation of truth again and never pushes the note over its limit', () => {
  const phrase = 'Прошу врахувати надані пояснення й документи та зняти обмеження з мого рахунку.';
  const confirmed = setField(emptyCase(), 'truthConfirmed', true);
  assert.equal(togglePhrase(confirmed, phrase).truthConfirmed, false);
  // Якщо фраза не вміщується, справа не змінюється зовсім: обрізаної фрази в листі не буде.
  const full = setField(emptyCase(), 'extraNote', 'я'.repeat(950));
  assert.equal(togglePhrase(full, phrase), full);
  const fits = setField(emptyCase(), 'extraNote', 'я'.repeat(1000 - phrase.length - 1));
  assert.equal(togglePhrase(fits, phrase).extraNote.length, 1000);
  assert.equal(togglePhrase(fits, phrase).extraNote.endsWith(`\n${phrase}`), true);
});
