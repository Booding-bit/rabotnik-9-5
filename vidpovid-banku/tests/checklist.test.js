import { test } from 'node:test';
import assert from 'node:assert/strict';
import { docsForOp, opTitle, docsSummary, gatherList, completeness, partyFieldLabel, switchedOps, refusals, cryptoRemarks, opCryptoNote, opCurrencyRemark, opAskedCurrencyRemark, opPersonalRemark, ownDocs, taxIdProblem, futureDateProblem } from '../src/js/checklist.js';
import { setField, addOp } from '../src/js/edit.js';
import { todoTarget } from '../src/js/ui/parts.js';
import { demoCase } from '../src/js/demo.js';
import { newOp } from '../src/js/case.js';

const TODAY = '2026-11-28';
const NBSP = ' ';

function person() {
  return demoCase('person', TODAY);
}

function codes(result) {
  return result.items.map((item) => item.code);
}

test('documents of an operation come in order: main first, then additional', () => {
  const docs = docsForOp(person().ops[0]);
  assert.deepEqual(docs.map((d) => d.id), ['kinship', 'sender_receipt', 'donor_income', 'gift_contract']);
  assert.deepEqual(docs.map((d) => d.main), [true, true, true, false]);
  assert.deepEqual(docs.map((d) => d.mark), ['have', 'will', 'will', '']);
  assert.equal(docs[0].title, 'Документи про родинний зв’язок із платником');
  assert.equal(docs[0].attach, 'Копія мого свідоцтва про народження');
  assert.ok(docs[0].where.length > 10);
});

// Лист називає лише те, що людина підтвердила. Де в переліку стоїть «договір або оферта», сервіс не вгадує, що саме в неї є.
test('a document that can be one of several kinds has no name until the person says which one it is', () => {
  const op = { ...newOp('fop_clients'), docs: { fop_contract: 'have' } };
  const doc = docsForOp(op).find((item) => item.id === 'fop_contract');
  assert.equal(doc.attach, '');
  assert.deepEqual(doc.variants, ['Копія договору з клієнтом', 'Роздруківка публічної оферти']);
  op.docsText.fop_contract = 'Роздруківка публічної оферти';
  assert.equal(docsForOp(op).find((item) => item.id === 'fop_contract').attach, 'Роздруківка публічної оферти');
});

test('a document with one natural name keeps it and offers nothing to choose from', () => {
  const doc = docsForOp({ ...newOp('salary') }).find((item) => item.id === 'employer');
  assert.equal(doc.attach, 'Довідка з місця роботи про доходи');
  assert.deepEqual(doc.variants, []);
});

test('the place of work has no document by default: a person who works at home has nothing to attach', () => {
  const doc = docsForOp({ ...newOp('fop_new') }).find((item) => item.id === 'fop_premises');
  assert.equal(doc.attach, '');
  assert.deepEqual(doc.variants, ['Копія договору оренди приміщення', 'Копія документа про право власності на приміщення']);
  assert.match(doc.where, /вдома чи онлайн/);
});

test('the document about kinship is named after the relative the money came from', () => {
  const named = (relation) => docsForOp({ ...newOp('family'), relation })[0].attach;
  assert.equal(named('мати'), 'Копія мого свідоцтва про народження');
  assert.equal(named('Батько '), 'Копія мого свідоцтва про народження');
  assert.equal(named('мама'), 'Копія мого свідоцтва про народження');
  assert.equal(named('дружина'), 'Копія свідоцтва про шлюб');
  assert.equal(named('чоловік'), 'Копія свідоцтва про шлюб');
  assert.equal(named('син'), 'Копія свідоцтва про народження сина');
  assert.equal(named('донька'), 'Копія свідоцтва про народження доньки');
  assert.equal(named('брат'), 'Копії свідоцтв про народження: мого та брата');
  assert.equal(named('сестра'), 'Копії свідоцтв про народження: мого та сестри');
  assert.equal(named('бабуся'), 'Копії свідоцтв про народження: мого та одного з моїх батьків');
  assert.equal(named('онук'), 'Копії свідоцтв про народження: онука та одного з його батьків');
  assert.equal(named('онука'), 'Копії свідоцтв про народження: онуки та одного з її батьків');
});

test('for a relative the service does not know, the person names the document', () => {
  const doc = (relation) => docsForOp({ ...newOp('family'), relation })[0];
  assert.equal(doc('інший родич').attach, '');
  assert.equal(doc('').attach, '');
  // «Чоловік сестри» не є чоловіком самої людини: свідоцтво про шлюб тут нічого не доводить.
  assert.equal(doc('чоловік сестри').attach, '');
  assert.deepEqual(doc('').variants, ['Копія мого свідоцтва про народження', 'Копія свідоцтва про шлюб', 'Копія свідоцтва про народження дитини']);
});

// Знахідка перевірки: «доня», «синок», «мій син», «рідний брат» сервіс не впізнавав і назви документа не підказував.
test('a relative is recognised when named tenderly or with «мій» or «рідний» before the word', () => {
  const named = (relation) => docsForOp({ ...newOp('family'), relation })[0].attach;
  const all = (words, expected) => {
    for (const word of words) assert.equal(named(word), expected, word);
  };
  all(['доня', 'Донечка', 'доця', 'дочка', 'моя донька', 'рідна донька', 'Моя рідна донька', 'старша донька'], 'Копія свідоцтва про народження доньки');
  all(['синок', 'синочок', 'мій син', 'рідний син', 'Мій син.', 'молодший син', 'єдиний син'], 'Копія свідоцтва про народження сина');
  all(['рідний брат', 'мій брат', 'братик', 'старший брат'], 'Копії свідоцтв про народження: мого та брата');
  all(['рідна сестра', 'сестричка', 'молодша сестра'], 'Копії свідоцтв про народження: мого та сестри');
  all(['матуся', 'мамуся', 'моя мама', 'тато', 'татко', 'татусь', 'мій батько', 'рідна мати', 'батьки', 'мої батьки'], 'Копія мого свідоцтва про народження');
  all(['моя дружина', 'мій чоловік'], 'Копія свідоцтва про шлюб');
  all(['бабуня', 'дідо', 'моя бабуся', 'рідний дід'], 'Копії свідоцтв про народження: мого та одного з моїх батьків');
  all(['онучок', 'внук', 'мій онук'], 'Копії свідоцтв про народження: онука та одного з його батьків');
  all(['внучка', 'моя онука', 'онучка'], 'Копії свідоцтв про народження: онуки та одного з її батьків');
});

test('words that change who the relative is are not dropped: such kinship these documents do not prove', () => {
  const named = (relation) => docsForOp({ ...newOp('family'), relation })[0].attach;
  for (const relation of [
    'двоюрідний брат', 'двоюрідна сестра', 'чоловік сестри', 'брат дружини', 'син друга', 'колишній чоловік', 'колишня дружина',
    'цивільна дружина', 'цивільний чоловік', 'хрещений батько', 'хрещена мати', 'зведений брат', 'названий брат', 'прийомний син',
    'мій', 'рідний', 'моя рідна', 'мати чоловіка', 'син, Коваленко Андрій', 'брат і сестра', 'мій двоюрідний брат',
  ]) {
    assert.equal(named(relation), '', relation);
  }
});

test('a marked document without a name stops the package and tells which one to name', () => {
  let c = demoCase('fop', TODAY);
  assert.deepEqual(codes(completeness(c, { deadline: null })).filter((code) => code === 'op_docname'), []);
  c = setField(c, 'ops.demo1.docsText.fop_contract', '');
  const item = completeness(c, { deadline: null }).items.find((entry) => entry.code === 'op_docname');
  assert.deepEqual(
    { level: item.level, step: item.step, opId: item.opId, text: item.text },
    { level: 'error', step: 'docs', opId: 'demo1', text: 'Операція 1: вкажіть, який саме документ у вас є: «Договір із клієнтом або публічна оферта».' },
  );
});

test('a document the person promised to bring later needs a name too', () => {
  let c = demoCase('fop', TODAY);
  c = setField(c, 'ops.demo1.docs.fop_act', 'will');
  c = setField(c, 'ops.demo1.docsText.fop_act', '');
  const item = completeness(c, { deadline: null }).items.find((entry) => entry.code === 'op_docname');
  assert.equal(item.text, 'Операція 1: вкажіть, який саме документ надасте: «Акт наданих послуг або видаткова накладна».');
});

test('a document marked as absent or not marked at all needs no name', () => {
  let c = demoCase('fop', TODAY);
  c = setField(c, 'ops.demo1.docs.fop_contract', 'none');
  c = setField(c, 'ops.demo1.docsText.fop_contract', '');
  c = setField(c, 'ops.demo1.docs.fop_act', '');
  c = setField(c, 'ops.demo1.docsText.fop_act', '');
  assert.deepEqual(codes(completeness(c, { deadline: null })).filter((code) => code === 'op_docname'), []);
});

test('a wording of an attachment changed by the user replaces the default one', () => {
  const op = person().ops[0];
  op.docsText.kinship = 'Копія мого свідоцтва про народження';
  assert.equal(docsForOp(op)[0].attach, 'Копія мого свідоцтва про народження');
});

test('an operation of an unsupported kind has no documents', () => {
  assert.deepEqual(docsForOp({ ...newOp('crypto') }), []);
});

test('the title of a single operation shows date, sum and the other party', () => {
  assert.equal(opTitle(person().ops[0]), `05.10.2026 · 10${NBSP}000,00 грн · Коваленко Марія Іванівна`);
});

test('the title of a series shows the period and the number of operations', () => {
  assert.equal(opTitle(person().ops[1]), `01.10.2026–28.10.2026 · 9 операцій · 13${NBSP}500,00 грн · учні та їхні батьки`);
});

test('an operation that is not filled in yet is called a new one', () => {
  assert.equal(opTitle(newOp('family')), 'Нова операція');
});

test('marks are counted over all operations', () => {
  assert.deepEqual(docsSummary(person()), { have: 4, will: 2, none: 1, unset: 5 });
});

test('the list to gather groups documents by their state and names the operations', () => {
  const list = gatherList(person());
  assert.deepEqual(list.have.map((d) => [d.id, d.ops]), [['kinship', [1]], ['services_proof', [2]], ['listing_proof', [3]], ['delivery_proof', [3]]]);
  assert.deepEqual(list.will.map((d) => [d.id, d.ops]), [['sender_receipt', [1]], ['donor_income', [1]]]);
  assert.deepEqual(list.missing.map((d) => [d.id, d.ops]), [['declaration', [2]]]);
  assert.ok(list.will[0].where.length > 10);
});

test('the same document needed for several operations is listed once', () => {
  const c = person();
  const second = { ...newOp('family'), date: '2026-10-20', amount: 5000, party: 'Коваленко Марія Іванівна', note: 'допомога', docs: { kinship: 'have' } };
  c.ops.push(second);
  const list = gatherList(c);
  assert.deepEqual(list.have[0].ops, [1, 4]);
  assert.deepEqual(list.missing.map((d) => [d.id, d.ops]), [['declaration', [2]], ['sender_receipt', [4]], ['donor_income', [4]]]);
});

test('main documents without any mark count as missing, additional ones do not', () => {
  const c = person();
  c.ops = [{ ...newOp('family'), date: '2026-10-20', amount: 5000, party: 'Мати', note: 'допомога' }];
  const list = gatherList(c);
  assert.deepEqual(list.missing.map((d) => d.id), ['kinship', 'sender_receipt', 'donor_income']);
  assert.deepEqual(list.have, []);
  assert.deepEqual(list.will, []);
});

test('the example is complete except for the confirmation that everything is true', () => {
  const result = completeness(person(), { deadline: null });
  assert.deepEqual(codes(result), ['honest', 'truth']);
  assert.equal(result.ready, false);
  assert.equal(result.items[0].level, 'info');
  assert.match(result.items[0].text, /задекларувати дохід/);
  assert.equal(result.items[1].level, 'error');
});

test('a confirmed example is ready', () => {
  const c = person();
  c.truthConfirmed = true;
  const result = completeness(c, { deadline: null });
  assert.equal(result.ready, true);
  assert.deepEqual(codes(result), ['honest']);
});

test('a case without name, bank and operations lists what is missing', () => {
  const c = person();
  c.profile.name = '  ';
  c.profile.bank = '';
  c.ops = [];
  const result = completeness(c, { deadline: null });
  assert.deepEqual(codes(result), ['name', 'bank', 'ops', 'truth']);
  assert.deepEqual(result.items.map((i) => i.step), ['profile', 'profile', 'ops', 'final']);
  assert.equal(result.ready, false);
});

test('an operation without date, sum, party or description is reported with its number', () => {
  const c = person();
  c.ops[1] = { ...newOp('services') };
  const result = completeness(c, { deadline: null });
  const forOp = result.items.filter((i) => i.opId === c.ops[1].id);
  assert.deepEqual(forOp.map((i) => i.code), ['op_date', 'op_amount', 'op_party', 'op_note', 'op_nodocs']);
  assert.ok(forOp.every((i) => i.text.startsWith('Операція 2:')));
  assert.deepEqual(forOp.map((i) => i.level), ['error', 'error', 'error', 'error', 'warn']);
  assert.match(forOp[2].text, /«Хто заплатив»/);
});

test('a series that ends before it starts is an error', () => {
  const c = person();
  c.ops[1].dateTo = '2026-09-30';
  assert.ok(codes(completeness(c, { deadline: null })).includes('op_range'));
});

test('a date that has not come yet gets a remark, today and the past do not', () => {
  assert.equal(futureDateProblem('2026-11-29', TODAY), 'Ця дата ще не настала. Перевірте день, місяць і рік.');
  assert.equal(futureDateProblem('2027-11-05', TODAY), 'Ця дата ще не настала. Перевірте день, місяць і рік.');
  assert.equal(futureDateProblem(TODAY, TODAY), '');
  assert.equal(futureDateProblem('2026-11-05', TODAY), '');
  assert.equal(futureDateProblem('', TODAY), '');
  // Якого сьогодні дня, сервіс не знає: зауваження немає.
  assert.equal(futureDateProblem('2027-11-05', ''), '');
});

test('an operation dated in the future is pointed out, and the remark names the field', () => {
  const c = person();
  c.ops[0].date = '2026-11-29';
  c.ops[1].dateTo = '2027-10-28';
  const result = completeness(c, { deadline: null, today: TODAY });
  const future = result.items.filter((item) => item.code === 'op_future');
  assert.deepEqual(future.map((item) => [item.level, item.step, item.opId, item.field]), [
    ['warn', 'ops', 'demo1', 'date'],
    ['warn', 'ops', 'demo2', 'dateTo'],
  ]);
  assert.equal(future[0].text, 'Операція 1: дата ще не настала. Перевірте день, місяць і рік.');
  assert.equal(future[1].text, 'Операція 2: дата останньої операції ще не настала. Перевірте день, місяць і рік.');
  // Годинник на пристрої може помилятися, тому це зауваження, а не заборона.
  assert.equal(result.items.some((item) => item.level === 'error' && item.code !== 'truth'), false);

  // Операція сьогоднішнім днем зауваження не дає.
  c.ops[0].date = TODAY;
  c.ops[1].dateTo = TODAY;
  assert.deepEqual(codes(completeness(c, { deadline: null, today: TODAY })).filter((code) => code === 'op_future'), []);
  // Поки сервіс не знає сьогоднішнього дня, він про дати мовчить.
  c.ops[0].date = '2027-01-01';
  assert.deepEqual(codes(completeness(c, { deadline: null })).filter((code) => code === 'op_future'), []);
});

// Знахідка другої повторної перевірки: сайт сам каже «якщо банк питає ще до угоди», але майбутня дата давала зауваження,
// а лист казав «з рахунку списано». Позначка «Платіж ще не проведено» робить майбутню дату чесною.
test('a payment marked as not made yet may carry a future date or none, and a date in the past is questioned', () => {
  const c = person();
  c.ops = [{ ...newOp('purchase'), id: 'buy1', dir: 'out', date: '2026-12-05', amount: 700000, party: 'ТОВ «Забудовник»', note: 'оплата за квартиру за попереднім договором', docs: { purchase_contract: 'have', savings_origin: 'have' } }];
  const found = (value, code) => completeness(value, { deadline: null, today: TODAY }).items.filter((item) => item.code === code);
  // Без позначки майбутня дата списання дає зауваження з підказкою про позначку.
  assert.equal(found(c, 'op_future').length, 1);
  assert.equal(found(c, 'op_future')[0].text, 'Операція 1: дата ще не настала. Перевірте день, місяць і рік. Якщо платіж ще попереду, позначте в операції «Платіж ще не проведено».');
  // Надходженню такої підказки не дають.
  const incoming = { ...c, ops: [{ ...newOp('family'), id: 'in1', date: '2026-12-05', amount: 5000, party: 'Коваленко Марія Іванівна', relation: 'мати', note: 'допомога' }] };
  assert.equal(found(incoming, 'op_future')[0].text, 'Операція 1: дата ще не настала. Перевірте день, місяць і рік.');

  const planned = { ...c, ops: [{ ...c.ops[0], planned: true }] };
  assert.equal(found(planned, 'op_future').length, 0);
  assert.equal(found(planned, 'op_planned_past').length, 0);
  // Дати запланованого платежу людина може ще не знати.
  const undated = { ...c, ops: [{ ...c.ops[0], planned: true, date: '' }] };
  assert.equal(found(undated, 'op_date').length, 0);
  assert.equal(found({ ...c, ops: [{ ...c.ops[0], date: '' }] }, 'op_date').length, 1);
  // Позначка стоїть, а дата вже минула: одне з двох неправда.
  const past = { ...c, ops: [{ ...c.ops[0], planned: true, date: '2026-11-20' }] };
  const [item] = found(past, 'op_planned_past');
  assert.deepEqual([item.level, item.step, item.opId, item.field], ['warn', 'ops', 'buy1', 'date']);
  assert.equal(item.text, 'Операція 1: позначено, що платіж ще не проведено, а його дата вже минула. Якщо платіж проведено, зніміть позначку; якщо ні, виправте дату.');
  // Сьогоднішній день минулим не є.
  assert.equal(found({ ...c, ops: [{ ...c.ops[0], planned: true, date: TODAY }] }, 'op_planned_past').length, 0);
});

test('a request dated in the future is pointed out with the field that fixes it', () => {
  const c = person();
  c.request.date = '2026-12-05';
  let item = completeness(c, { deadline: null, today: TODAY }).items.find((entry) => entry.code === 'request_future');
  assert.deepEqual([item.level, item.step], ['warn', 'profile']);
  assert.equal(item.text, 'Дата запиту банку ще не настала. Перевірте день, місяць і рік.');

  c.request.date = '2026-11-27';
  assert.equal(completeness(c, { deadline: null, today: TODAY }).items.some((entry) => entry.code === 'request_future'), false);
});

// Знахідка другої повторної перевірки: зауваження про майбутній день отримання було лише доти, доки не вписано дату запиту,
// і радило вписати її. Щойно людина так робила, зауваження зникало, а строк і далі рахувався від дня через рік.
test('a day of receiving the request that has not come yet is pointed out whether or not the date of the request is filled', () => {
  const c = person();
  const found = (value) => completeness(value, { deadline: null, today: TODAY }).items.filter((entry) => entry.code === 'received_future');
  c.request.received = '2027-11-27';
  assert.equal(found(c).length, 1);
  // Виправляється воно в розборі запиту, а не на кроці конструктора.
  assert.deepEqual([found(c)[0].level, found(c)[0].step], ['warn', 'request']);
  assert.equal(found(c)[0].text, 'День, коли ви отримали запит, ще не настав (27.11.2027). Перевірте день, місяць і рік: від цього дня сервіс рахує строк відповіді.');
  // Дату запиту не вказано: у листі стоятиме день, коли людина отримала запит.
  c.request.date = '';
  assert.equal(found(c)[0].text, 'День, коли ви отримали запит, ще не настав (27.11.2027), а в листі стоятиме саме він. Перевірте день, місяць і рік: від цього дня сервіс рахує й строк відповіді.');
  // Обидві дати в майбутньому: два зауваження, кожне про своє поле.
  c.request.date = '2027-11-26';
  const both = completeness(c, { deadline: null, today: TODAY }).items.map((entry) => entry.code).filter((code) => code.endsWith('_future'));
  assert.deepEqual(both, ['request_future', 'received_future']);

  c.request.received = '2026-11-27';
  assert.equal(found(c).length, 0);
  // Поки сервіс не знає сьогоднішнього дня, він про дати мовчить.
  c.request.received = '2027-11-27';
  assert.equal(completeness(c, { deadline: null }).items.some((entry) => entry.code === 'received_future'), false);
});

test('an operation the service refuses to explain blocks the package', () => {
  const c = person();
  c.truthConfirmed = true;
  c.ops.push({ ...newOp('crypto'), date: '2026-10-11', amount: 20000, party: 'обмін', note: 'продаж' });
  const result = completeness(c, { deadline: null });
  const item = result.items.find((i) => i.code === 'op_unsupported');
  assert.equal(item.level, 'error');
  assert.match(item.text, /^Операція 4:/);
  assert.equal(result.ready, false);
  assert.ok(!codes(result).includes('op_nodocs'));
});

test('only weak evidence gives a warning, not an error', () => {
  const c = person();
  c.truthConfirmed = true;
  c.ops = [{ ...newOp('loan'), date: '2026-10-11', amount: 20000, party: 'Іваненко Петро', note: 'позика на лікування', docs: { loan_paper: 'have' }, docsText: { loan_paper: 'Копія розписки' } }];
  const result = completeness(c, { deadline: null });
  assert.deepEqual(codes(result), ['op_weak']);
  assert.equal(result.items[0].level, 'warn');
  assert.equal(result.ready, true);
});

test('documents promised for later are not treated as missing evidence', () => {
  const c = person();
  c.truthConfirmed = true;
  c.ops = [{ ...newOp('family'), date: '2026-10-11', amount: 20000, party: 'Мати', note: 'допомога', docs: { sender_receipt: 'will' } }];
  assert.deepEqual(codes(completeness(c, { deadline: null })), []);
});

test('a missed or closing deadline is mentioned', () => {
  const c = person();
  c.truthConfirmed = true;
  const overdue = completeness(c, { deadline: { status: 'overdue', deadline: '2026-11-20' } });
  assert.ok(codes(overdue).includes('deadline_overdue'));
  assert.equal(overdue.ready, true);
  const today = completeness(c, { deadline: { status: 'today', deadline: TODAY } });
  assert.ok(codes(today).includes('deadline_today'));
  const fine = completeness(c, { deadline: { status: 'ok', deadline: '2026-12-02' } });
  assert.ok(!codes(fine).some((code) => code.startsWith('deadline')));
});

// Коли банк строку не назвав, сервіс рахує за найкоротшим звичним строком. Це не строк банку,
// тож і зауваження каже саме про звичний строк, а не «строк відповіді минув».
test('an assumed deadline that has passed is not called the deadline of the bank', () => {
  const c = person();
  const text = (deadline, code) => completeness(c, { deadline }).items.find((item) => item.code === code).text;
  assert.equal(
    text({ status: 'overdue', deadline: '2026-11-20', latest: '2026-11-25', assumed: true }, 'deadline_overdue'),
    'Банк не назвав строку, а найкоротший звичний строк відповіді минув 20.11.2026. Надішліть відповідь якнайшвидше й уточніть строк у банку.',
  );
  assert.equal(
    text({ status: 'today', deadline: TODAY, latest: '2026-12-03', assumed: true }, 'deadline_today'),
    'Банк не назвав строку, а найкоротший звичний строк відповіді спливає сьогодні. Уточніть строк у банку.',
  );
  // Названий банком строк звучить як і раніше.
  assert.equal(text({ status: 'overdue', deadline: '2026-11-20', assumed: false }, 'deadline_overdue'), 'Строк відповіді минув 20.11.2026. Надішліть відповідь якнайшвидше.');
  assert.equal(text({ status: 'today', deadline: TODAY, assumed: false }, 'deadline_today'), 'Строк відповіді спливає сьогодні.');
});

test('the honest notice of a situation is shown once even for several operations', () => {
  const c = person();
  c.ops.push({ ...c.ops[1], id: 'again' });
  assert.equal(codes(completeness(c, { deadline: null })).filter((code) => code === 'honest').length, 1);
});

test('the label of the other party follows the kind and the direction of the operation', () => {
  assert.equal(partyFieldLabel({ ...newOp('family'), dir: 'in' }), 'Хто переказав');
  assert.equal(partyFieldLabel({ ...newOp('family'), dir: 'out' }), 'Отримувач');
  assert.equal(partyFieldLabel({ ...newOp('sale_car'), dir: 'in' }), 'Покупець');
  // Назви, які годяться для обох напрямів, лишаються як є.
  assert.equal(partyFieldLabel({ ...newOp('fop_own'), dir: 'out' }), 'Звідки або куди кошти');
  assert.equal(partyFieldLabel({ ...newOp('fop_other'), dir: 'out' }), 'Платник або отримувач');
  assert.equal(partyFieldLabel({ ...newOp('other'), dir: 'out' }), 'Отримувач');
  // Операції, які завжди є платежем, мають власну назву поля.
  assert.equal(partyFieldLabel({ ...newOp('fop_cash'), dir: 'out' }), 'На що знято кошти');
  assert.equal(partyFieldLabel({ ...newOp('fop_costs'), dir: 'out' }), 'Отримувач');
});

test('a missing party is reported under the label the form shows', () => {
  const c = person();
  c.ops = [{ ...c.ops[0], dir: 'out', party: '' }];
  const item = completeness(c, { deadline: null }).items.find((entry) => entry.code === 'op_party');
  assert.equal(item.text, 'Операція 1: заповніть поле «Отримувач».');
});

test('an operation of a kind where the other party may stay unnamed is complete without it', () => {
  const c = person();
  c.truthConfirmed = true;
  c.ops = [{ ...newOp('advocate'), date: '2026-10-05', amount: 20000, party: '  ', note: 'гонорар за правничу допомогу', docs: { declaration: 'have' } }];
  const result = completeness(c, { deadline: null });
  assert.deepEqual(codes(result), ['honest']);
  assert.equal(result.ready, true);
  assert.equal(opTitle(c.ops[0]), `05.10.2026 · 20${NBSP}000,00 грн`);
  // В інших ситуаціях поле лишається обов'язковим і називається так, як у формі.
  c.ops.push({ ...newOp('purchase'), dir: 'out', date: '2026-10-14', amount: 2400000, party: '', note: 'оплата за квартиру', docs: { purchase_contract: 'have' } });
  const item = completeness(c, { deadline: null }).items.find((entry) => entry.code === 'op_party');
  assert.equal(item.text, 'Операція 2: заповніть поле «Продавець».');
  assert.equal(completeness(c, { deadline: null }).ready, false);
});

test('the party of a purchase is the seller and the party of a fee is the payer', () => {
  assert.equal(partyFieldLabel({ ...newOp('purchase'), dir: 'out' }), 'Продавець');
  assert.equal(partyFieldLabel({ ...newOp('advocate'), dir: 'in' }), 'Платник');
  assert.equal(partyFieldLabel({ ...newOp('advocate'), dir: 'out' }), 'Отримувач');
});

test('the documents of a purchase start with the contract, and the origin of the savings opens the documents about the source', () => {
  const docs = docsForOp({ ...newOp('purchase'), dir: 'out' });
  assert.deepEqual(docs.slice(0, 2).map((d) => [d.id, d.main, d.source]), [['purchase_contract', true, false], ['savings_origin', false, true]]);
  assert.equal(docs.length, 12);
  // Розписка лишається слабким доказом і тут.
  assert.equal(docs.find((d) => d.id === 'loan_paper').weak, true);
});

test('operations whose kind was lost when the account type was switched are pointed out until the kind is chosen again', () => {
  const c = setField(person(), 'who', 'fop');
  assert.deepEqual(switchedOps(c).map((op) => op.id), ['demo1', 'demo2', 'demo3']);
  const items = completeness(c, { deadline: null }).items.filter((item) => item.code === 'op_switched');
  assert.deepEqual(items.map((item) => item.opId), ['demo1', 'demo2', 'demo3']);
  assert.deepEqual(items.map((item) => item.level), ['warn', 'warn', 'warn']);
  assert.deepEqual(items.map((item) => item.step), ['ops', 'ops', 'ops']);
  assert.equal(items[0].text, 'Операція 1: після перемикання типу рахунку її вид став «Інше». Оберіть вид заново або поверніть перемикач «Особистий / ФОП»: попередній вид і позначки документів відновляться.');

  const picked = setField(c, 'ops.demo1.situation', 'fop_clients');
  assert.deepEqual(switchedOps(picked).map((op) => op.id), ['demo2', 'demo3']);
  assert.deepEqual(switchedOps(setField(c, 'who', 'person')), []);
  assert.deepEqual(switchedOps(person()), []);
});

test('the title of an operation names its currency', () => {
  assert.equal(opTitle({ ...newOp('abroad'), date: '2026-10-07', amount: 1200, ccy: 'USD', party: 'ACME Inc.' }), `07.10.2026 · 1${NBSP}200,00 USD · ACME Inc.`);
});

test('an operation described as a sale of cryptocurrency blocks the package whatever kind was chosen for it', () => {
  const c = person();
  c.truthConfirmed = true;
  c.ops.push({ ...newOp('other'), date: '2026-10-11', amount: 20000, party: 'Іваненко Петро', note: 'продаж USDT через P2P на Binance', docs: { basis_doc: 'have' } });
  const result = completeness(c, { deadline: null });
  const item = result.items.find((i) => i.code === 'op_crypto');
  assert.equal(item.level, 'error');
  assert.equal(item.step, 'ops');
  assert.equal(item.opId, c.ops[3].id);
  // Чому сервіс відмовляє, екран каже один раз, над переліком; рядок переліку лише показує місце й що з ним зробити.
  // Знахідка другої повторної перевірки: порада «напишіть це окремим реченням» такого слова не знімала. Тепер рядок каже, як є.
  assert.equal(item.text, 'Операція 4: в описі згадано «usdt», «binance». Приберіть цю операцію з пакета. Якщо вона з криптовалютою не пов’язана, виправте опис: слова про криптовалюту сервіс приймає лише в реченні, яке прямо заперечує зв’язок із нею, як-от «Операція не пов’язана з криптовалютою.»');
  assert.equal(item.soft, false);
  assert.equal(result.ready, false);

  c.ops[3].note = 'повернення боргу';
  assert.equal(completeness(c, { deadline: null }).ready, true);
  c.ops[3].imported = 'BINANCE*P2P';
  // Знахідка другої повторної перевірки: порада додати операцію вручну стояла без застереження про правду.
  assert.equal(completeness(c, { deadline: null }).items.find((i) => i.code === 'op_crypto').text, 'Операція 4: у рядку виписки згадано «binance». Приберіть цю операцію з пакета. Якщо рядок не про криптовалюту, видаліть операцію й додайте її вручну, без рядка виписки. Не робіть цього лише заради листа: за неправдиві відомості банк зобов’язаний відмовити в обслуговуванні.');
});

// Знахідка другої повторної перевірки: «Оплата за групові TRX-тренування. Операція не пов’язана з криптовалютою.»
// все одно давало відмову, тож тренер не міг ні прибрати слово, ні заперечити його.
test('a word that also has an ordinary meaning gets advice that works: one sentence of denial lifts the refusal', () => {
  const c = person();
  c.truthConfirmed = true;
  c.ops.push({ ...newOp('other'), date: '2026-10-11', amount: 2000, party: 'Іваненко Петро', note: 'Оплата за групові TRX-тренування', docs: { basis_doc: 'have' } });
  const found = () => completeness(c, { deadline: null }).items.find((i) => i.code === 'op_crypto');
  assert.equal(found().level, 'error');
  assert.equal(found().soft, true);
  assert.equal(found().text, 'Операція 4: в описі згадано «trx»: це слово буває й про криптовалюту. Якщо операція з криптовалютою не пов’язана, допишіть до опису окреме речення: «Операція не пов’язана з криптовалютою.» Якщо пов’язана, приберіть її з пакета.');
  // Саме це речення відмову й знімає.
  c.ops[3].note = 'Оплата за групові TRX-тренування. Операція не пов’язана з криптовалютою.';
  assert.equal(completeness(c, { deadline: null }).ready, true);
  // Речення про всі операції в полі «Що ще варто знати банку» стосується кожної з них.
  c.ops[3].note = 'Оплата за групові TRX-тренування';
  c.extraNote = 'Операції не пов’язані з криптовалютою.';
  assert.equal(completeness(c, { deadline: null }).ready, true);
  assert.deepEqual(refusals(c), []);
  // Слово, яке означає лише криптовалюту, таке речення не знімає.
  c.ops[3].note = 'Продаж USDT';
  assert.equal(found().soft, false);
  // Кілька слів.
  c.extraNote = '';
  c.ops[3].note = 'Оплата за футболки з колекцій «Kraken» і «Solana»';
  assert.equal(found().text, 'Операція 4: в описі згадано «kraken», «solana»: ці слова бувають і про криптовалюту. Якщо операція з криптовалютою не пов’язана, допишіть до опису окреме речення: «Операція не пов’язана з криптовалютою.» Якщо пов’язана, приберіть її з пакета.');
  // Рядок виписки людина змінити не може, але речення в описі знімає й слово з нього.
  c.ops[3].note = 'Переказ від сестри';
  c.ops[3].imported = 'Переказ від KUNA OLENA';
  assert.equal(found().text, 'Операція 4: у рядку виписки згадано «kuna»: це слово буває й про криптовалюту. Якщо операція з криптовалютою не пов’язана, допишіть до опису окреме речення: «Операція не пов’язана з криптовалютою.» Якщо пов’язана, приберіть її з пакета.');
  c.ops[3].note = 'Переказ від сестри. Операція не пов’язана з криптовалютою.';
  assert.equal(completeness(c, { deadline: null }).ready, true);
});

test('an operation the service refuses for its wording gets no other remarks: there is nothing to fill in', () => {
  const c = person();
  c.ops.push({ ...newOp('other'), note: 'продаж USDT' });
  const own = completeness(c, { deadline: null }).items.filter((i) => i.opId === c.ops[3].id);
  assert.deepEqual(own.map((i) => i.code), ['op_crypto']);
});

test('a kind the service refuses is not reported twice for its wording', () => {
  const c = person();
  c.ops.push({ ...newOp('crypto'), date: '2026-10-11', amount: 20000, party: 'Binance', note: 'продаж USDT' });
  assert.deepEqual(codes(completeness(c, { deadline: null })).filter((code) => code.startsWith('op_') && code !== 'op_nodocs'), ['op_unsupported']);
});

test('cryptocurrency in the other free texts of the case blocks the package too', () => {
  const c = person();
  c.truthConfirmed = true;
  c.extraNote = 'Решта коштів від продажу USDT.';
  c.profile.occupationDetails = 'трейдер на Binance';
  const result = completeness(c, { deadline: null });
  const items = result.items.filter((i) => i.code === 'crypto_text');
  assert.deepEqual(items.map((i) => [i.level, i.step]), [['error', 'final'], ['error', 'profile']]);
  assert.equal(items[0].text, 'У полі «Що ще варто знати банку» згадано «usdt». Якщо ваші операції з криптовалютою не пов’язані, виправте текст: слова про криптовалюту сервіс приймає лише в реченні, яке прямо заперечує зв’язок із нею, як-от «Операції не пов’язані з криптовалютою.»');
  assert.equal(items[1].text, 'У полі «Уточнення» згадано «binance». Якщо ваші операції з криптовалютою не пов’язані, виправте текст: слова про криптовалюту сервіс приймає лише в реченні, яке прямо заперечує зв’язок із нею, як-от «Операції не пов’язані з криптовалютою.»');
  // Знахідка перевірки: пояснення про юриста стояло і в повідомленні над переліком, і в кожному його рядку.
  for (const one of items) assert.equal(/не складає|юрист/.test(one.text), false, one.text);
  assert.equal(result.ready, false);
  c.extraNote = 'З криптовалютою операції не пов’язані.';
  c.profile.occupationDetails = 'викладаю математику';
  assert.equal(completeness(c, { deadline: null }).ready, true);
});

test('a look-alike word in a field of the profile is lifted by one sentence in the closing note, and the remark says so', () => {
  const c = person();
  c.truthConfirmed = true;
  c.profile.occupationDetails = 'тренер, веду групові TRX-тренування';
  const items = completeness(c, { deadline: null }).items.filter((i) => i.code === 'crypto_text');
  assert.deepEqual(items.map((i) => [i.level, i.step, i.soft]), [['error', 'profile', true]]);
  assert.equal(items[0].text, 'У полі «Уточнення» згадано «trx»: це слово буває й про криптовалюту. Якщо ваші операції з криптовалютою не пов’язані, напишіть у полі «Що ще варто знати банку» окреме речення: «Операції не пов’язані з криптовалютою.»');
  c.extraNote = 'Операції не пов’язані з криптовалютою.';
  assert.equal(completeness(c, { deadline: null }).ready, true);
  // Прізвище, схоже на назву біржі, зауваження не дає зовсім.
  c.extraNote = '';
  c.profile.occupationDetails = 'викладаю математику';
  c.profile.name = 'Куна Олена Петрівна';
  assert.equal(completeness(c, { deadline: null }).ready, true);
});

// Знахідка другої повторної перевірки: банк писав про «ознаки P2P-обміну віртуальних активів», операцію описано
// як «Надходження від фізичних осіб», і перевірка казала «Обов’язкове заповнено», про криптовалюту ні слова.
test('when the bank asks about cryptocurrency and the answer is silent about it, the check reminds to answer', () => {
  const c = person();
  c.truthConfirmed = true;
  assert.equal(codes(completeness(c, { deadline: null })).includes('crypto_asked'), false);
  c.request.text = 'Просимо пояснити надходження на рахунок, які мають ознаки P2P-обміну віртуальних активів.';
  const result = completeness(c, { deadline: null });
  const item = result.items.find((i) => i.code === 'crypto_asked');
  // Знахідка третьої повторної перевірки: поки відповіді на питання банку немає, лист не готовий. Чесній людині це одне речення,
  // а продавцеві криптовалюти довелося б написати пряму неправду.
  assert.deepEqual([item.level, item.step], ['error', 'final']);
  assert.equal(item.text, 'Банк у запиті згадує криптовалюту або P2P-обмін, а у вашій відповіді про це нічого немає. Якщо ваші операції з ними не пов’язані, напишіть у полі «Що ще варто знати банку» окреме речення: «Операції не пов’язані з криптовалютою чи P2P-обміном.» Якщо пов’язані, такої відповіді сервіс не складає: потрібен юрист, який працює з банками.');
  assert.equal(result.ready, false);
  assert.deepEqual(refusals(c), []);
  c.extraNote = 'Операції не пов’язані з криптовалютою чи P2P-обміном.';
  assert.equal(completeness(c, { deadline: null }).ready, true);
  // Заперечення в полі «Що ще варто знати банку» або в описі операції і є відповіддю.
  c.extraNote = 'Операції не пов’язані з криптовалютою.';
  assert.equal(codes(completeness(c, { deadline: null })).includes('crypto_asked'), false);
  c.extraNote = '';
  c.ops[0].note = 'Допомога від мами. Операція не пов’язана з P2P-обміном.';
  assert.equal(codes(completeness(c, { deadline: null })).includes('crypto_asked'), false);
  // Коли у справі вже є відмова через криптовалюту, нагадування зайве: екран і так каже про неї.
  c.ops[0].note = 'Продаж USDT';
  assert.deepEqual(codes(completeness(c, { deadline: null })).filter((code) => code.startsWith('crypto') || code === 'op_crypto'), ['op_crypto']);
});

test('a word about cryptocurrency in a field of the header gets a remark that fits such a field', () => {
  const c = person();
  c.truthConfirmed = true;
  c.profile.bank = 'Binance';
  const items = completeness(c, { deadline: null }).items.filter((i) => i.code === 'crypto_text');
  assert.deepEqual(items.map((i) => [i.level, i.step, i.text]), [['error', 'profile', 'У полі «Банк, якому відповідаєте» згадано «binance». Якщо слово потрапило сюди помилково, виправте поле.']]);
});

test('refusals are the remarks no filling in can fix: such a case the service does not take', () => {
  const c = person();
  assert.deepEqual(refusals(c), []);
  assert.deepEqual(cryptoRemarks(c), []);
  c.profile.name = '';
  assert.deepEqual(refusals(c), []);

  c.ops.push({ ...newOp('crypto') });
  assert.deepEqual(refusals(c).map((i) => i.code), ['op_unsupported']);
  // Операцію відмовного виду лист просто оминає, тому до згадок у текстах вона не належить.
  assert.deepEqual(cryptoRemarks(c), []);

  c.ops.push({ ...newOp('other'), note: 'продаж USDT' });
  c.extraNote = 'маю гаманець на Binance';
  assert.deepEqual(refusals(c).map((i) => i.code), ['op_unsupported', 'op_crypto', 'crypto_text']);
  assert.deepEqual(cryptoRemarks(c).map((i) => i.code), ['op_crypto', 'crypto_text']);
});

test('the remark for the card of an operation says what was found, why the service refuses and what to do', () => {
  assert.equal(opCryptoNote({ ...newOp('other'), note: 'повернення боргу' }), null);
  assert.deepEqual(opCryptoNote({ ...newOp('other'), note: 'продаж USDT' }), {
    soft: false,
    text: 'В описі згадано «usdt». Пояснень щодо криптовалюти та P2P-обміну сервіс не складає: для таких операцій потрібен юрист, який працює з банками. Приберіть цю операцію з пакета: решту сервіс оформить. Не прибирайте слово лише заради листа: за неправдиві відомості банк зобов’язаний відмовити в обслуговуванні. Якщо ж операція з криптовалютою не пов’язана, виправте опис: слова про криптовалюту сервіс приймає лише в реченні, яке прямо заперечує зв’язок із нею, як-от «Операція не пов’язана з криптовалютою.»',
  });
  assert.deepEqual(opCryptoNote({ ...newOp('other'), imported: 'BYBIT FIAT' }), {
    soft: false,
    text: 'У рядку виписки згадано «bybit». Пояснень щодо криптовалюти та P2P-обміну сервіс не складає: для таких операцій потрібен юрист, який працює з банками. Приберіть цю операцію з пакета: решту сервіс оформить. Якщо рядок не про криптовалюту, видаліть операцію й додайте її вручну, без рядка виписки. Не робіть цього лише заради листа: за неправдиві відомості банк зобов’язаний відмовити в обслуговуванні.',
  });
  // Слово, яке буває і не про криптовалюту: одне речення-заперечення знімає відмову, і зауваження каже саме це.
  const soft = 'Пояснень щодо криптовалюти та P2P-обміну сервіс не складає: для таких операцій потрібен юрист, який працює з банками. Якщо операція з криптовалютою не пов’язана, допишіть до опису окреме речення: «Операція не пов’язана з криптовалютою.» Якщо пов’язана, приберіть її з пакета: решту сервіс оформить. Неправдивого речення не дописуйте: за неправдиві відомості банк зобов’язаний відмовити в обслуговуванні.';
  assert.deepEqual(opCryptoNote({ ...newOp('other'), note: 'Оплата за групові TRX-тренування' }), { soft: true, text: `В описі згадано «trx»: це слово буває й про криптовалюту. ${soft}` });
  assert.deepEqual(opCryptoNote({ ...newOp('other'), note: 'Переказ від сестри', imported: 'Переказ від KUNA OLENA' }), { soft: true, text: `У рядку виписки згадано «kuna»: це слово буває й про криптовалюту. ${soft}` });
  assert.equal(opCryptoNote({ ...newOp('other'), note: 'Оплата за групові TRX-тренування. Операція не пов’язана з криптовалютою.' }), null);
  // Заперечення в полі «Що ще варто знати банку» картка операції теж бачить: їй передано справу.
  const c = person();
  c.extraNote = 'Операції не пов’язані з криптовалютою.';
  assert.equal(opCryptoNote({ ...newOp('other'), note: 'Оплата за групові TRX-тренування' }, c), null);
  assert.equal(opCryptoNote({ ...newOp('other'), note: 'продаж USDT' }, c).soft, false);
  // Знахідка повторної перевірки: порада «приберіть згадку» читалася як підказка, як обійти відмову.
  assert.equal(/приберіть згадку/i.test(opCryptoNote({ ...newOp('other'), note: 'продаж USDT' }).text), false);
  // Для виду, який сервіс і так не розбирає, окремого зауваження немає: відмову вже показано.
  assert.equal(opCryptoNote({ ...newOp('crypto'), note: 'продаж USDT' }), null);
});

// Документ, якого немає в переліку: людина назвала його сама.
test('a document named in own words counts as a confirmation the person has', () => {
  const c = person();
  const op = { ...newOp('own'), date: '2026-10-07', amount: 90000, party: 'мій рахунок в іншому банку', note: 'переказ власних коштів', own: ['Звіт про оцінку майна'] };
  c.ops = [op];
  assert.equal(docsSummary(c).have, 1);
  assert.equal(codes(completeness(c, { deadline: null })).includes('op_nodocs'), false);
  const have = gatherList(c).have;
  assert.deepEqual(have, [{ id: 'own:звіт про оцінку майна', title: 'Звіт про оцінку майна', where: 'Документ, який ви назвали самі.', note: '', weak: false, ops: [1] }]);
  // Без жодного документа зауваження лишається.
  c.ops = [{ ...op, own: [] }];
  assert.equal(codes(completeness(c, { deadline: null })).includes('op_nodocs'), true);
});

test('the same own document of two operations is listed once', () => {
  const c = person();
  const op = { ...newOp('own'), date: '2026-10-07', amount: 90000, party: 'мій рахунок', note: 'переказ власних коштів', own: ['Декларація НАЗК'] };
  c.ops = [op, { ...op, id: 'second', own: ['декларація НАЗК'] }];
  assert.deepEqual(gatherList(c).have.map((doc) => doc.ops), [[1, 2]]);
});

// Операцію, якої сервіс не розбирає, він не оформлює: названі до неї документи не рахуються й нікуди не йдуть.
test('own documents of an operation the service does not handle are not counted', () => {
  const c = person();
  c.ops = [{ ...newOp('crypto'), own: ['Виписка з рахунку'] }];
  assert.deepEqual(ownDocs(c.ops[0]), []);
  assert.equal(docsSummary(c).have, 0);
  assert.deepEqual(gatherList(c).have, []);
  assert.deepEqual(ownDocs({ ...newOp('own'), own: [' Виписка з рахунку ', ''] }), ['Виписка з рахунку']);
});

// Знахідка перевірки: поле РНОКПП приймало будь-що. Зауваження не забороняє йти далі: це підказка, а не помилка.
test('a tax number that is not ten digits gets a remark, an empty one does not', () => {
  const remark = 'У РНОКПП має бути 10 цифр. Перевірте номер або залиште поле порожнім.';
  assert.equal(taxIdProblem(''), '');
  assert.equal(taxIdProblem('   '), '');
  assert.equal(taxIdProblem('3012345678'), '');
  assert.equal(taxIdProblem(' 3012345678 '), '');
  // Десять цифр, записаних із пробілами, є правильним номером: у лист він піде без пробілів.
  assert.equal(taxIdProblem('30123 45678'), '');
  assert.equal(taxIdProblem('3012 345 678'), '');
  assert.notEqual(taxIdProblem('30123 456789'), '');
  assert.equal(taxIdProblem('301234567'), remark);
  assert.equal(taxIdProblem('30123456ab'), remark);
  assert.equal(taxIdProblem('30123 4567'), remark);
  const c = person();
  c.profile.taxId = '12345';
  const result = completeness({ ...c, truthConfirmed: true }, { deadline: null });
  assert.deepEqual(result.items.find((item) => item.code === 'taxid'), { level: 'warn', code: 'taxid', step: 'profile', text: remark });
  assert.equal(result.ready, true);
  c.profile.taxId = '3012345678';
  assert.equal(codes(completeness(c, { deadline: null })).includes('taxid'), false);
  c.profile.taxId = '';
  assert.equal(codes(completeness(c, { deadline: null })).includes('taxid'), false);
});

// Знахідка перевірки: теги HTML із вставленого тексту потрапляли у Word як звичайний текст.
test('an HTML tag in the texts of the letter is pointed out with its place, and the letter is not held back', () => {
  const c = person();
  c.truthConfirmed = true;
  assert.deepEqual(completeness(c, { deadline: null }).items.filter((i) => i.code === 'html'), []);

  c.profile.address = 'м. Київ, <i>вул. Садова</i>, 10';
  c.ops[1].note = 'оплата за <b>заняття</b>';
  c.ops[2].own = ['Звіт <br> про оцінку'];
  c.extraNote = 'Додаю <span style="color:red">пояснення</span>.';
  const result = completeness(c, { deadline: null });
  const items = result.items.filter((i) => i.code === 'html');
  assert.deepEqual(items.map((i) => [i.level, i.step, i.text]), [
    ['warn', 'profile', 'У даних про вас є тег HTML «<i>». У листі він лишиться звичайним текстом: приберіть його.'],
    ['warn', 'ops', 'Операція 2: в описі є тег HTML «<b>». У листі він лишиться звичайним текстом: приберіть його.'],
    ['warn', 'docs', 'Операція 3: у назвах документів є тег HTML «<br>». У листі він лишиться звичайним текстом: приберіть його.'],
    ['warn', 'final', 'У полі «Що ще варто знати банку» є тег HTML «<span style="color:red">». У листі він лишиться звичайним текстом: приберіть його.'],
  ]);
  assert.equal(items[1].opId, c.ops[1].id);
  // Це зауваження, а не заборона: що писати у своєму листі, вирішує людина.
  assert.equal(result.ready, true);
  // Текст банку в лист не потрапляє, тож теги в ньому нікого не турбують.
  const quiet = person();
  quiet.request.text = '<p>Шановний клієнте!</p>';
  assert.deepEqual(completeness(quiet, { deadline: null }).items.filter((i) => i.code === 'html'), []);
});

// Знахідка перевірки: «12000» із валютою «грн» і описом «за 12 000 доларів» ішло в лист як 12 000,00 грн без жодного слова.
test('an amount in hryvnias with a foreign currency named beside it gets a remark', () => {
  const op = { ...newOp('services'), date: '2026-10-07', amount: 12000, party: 'ACME Inc.', note: 'оплата за розробку сайту, 12 000 доларів' };
  assert.equal(opCurrencyRemark(op), 'В описі названо іншу валюту (долар США), а суму записано в гривнях. Якщо операція була у валюті, змініть поле «Валюта».');
  assert.equal(opCurrencyRemark({ ...op, ccy: 'USD' }), '');
  assert.equal(opCurrencyRemark({ ...op, note: 'оплата за розробку сайту' }), '');
  // Рядок виписки теж читається.
  assert.equal(opCurrencyRemark({ ...op, note: 'оплата за розробку', imported: 'Зарахування 5 000,00 EUR' }), 'У рядку виписки названо іншу валюту (євро), а суму записано в гривнях. Якщо операція була у валюті, змініть поле «Валюта».');
  // Дві валюти названо обидві.
  assert.equal(opCurrencyRemark({ ...op, note: 'частина в доларах, частина 300 євро' }), 'В описі названо іншу валюту (долар США, євро), а суму записано в гривнях. Якщо операція була у валюті, змініть поле «Валюта».');

  let c = person();
  c = setField(c, 'ops.demo1.note', 'допомога від мами, 500 доларів');
  const found = completeness(c, { deadline: null }).items.filter((item) => item.code === 'op_ccy');
  assert.equal(found.length, 1);
  assert.equal(found[0].level, 'warn');
  assert.equal(found[0].step, 'ops');
  assert.equal(found[0].opId, 'demo1');
  assert.equal(found[0].text, 'Операція 1: в описі названо іншу валюту (долар США), а суму записано в гривнях. Якщо операція була у валюті, змініть поле «Валюта».');
  // Зауваження не зупиняє справу: гроші справді могли прийти гривнею.
  assert.equal(completeness(setField(c, 'truthConfirmed', true), { deadline: null }).ready, true);
});

test('money from abroad written in hryvnias gets a remark even when no currency is named', () => {
  for (const situation of ['abroad', 'abroad_family', 'fop_abroad']) {
    const op = { ...newOp(situation), date: '2026-10-07', amount: 12000, party: 'ACME Inc.', note: 'оплата за розробку сайту' };
    assert.equal(opCurrencyRemark(op), 'Надходження з-за кордону записано в гривнях. Якщо гроші надійшли в доларах, євро чи іншій валюті, змініть поле «Валюта».', situation);
    assert.equal(opCurrencyRemark({ ...op, ccy: 'EUR' }), '', situation);
    // Поки суми немає, питати про валюту зарано.
    assert.equal(opCurrencyRemark({ ...op, amount: 0 }), '', situation);
  }
  assert.equal(opCurrencyRemark({ ...newOp('family'), amount: 12000, note: 'допомога' }), '');
});

test('a currency that the bank names and no operation carries gets a remark', () => {
  let c = person();
  c = setField(c, 'request.text', 'Просимо пояснити надходження 12 000,00 USD від 07.10.2026.');
  const found = (value) => completeness(value, { deadline: null }).items.filter((item) => item.code === 'ccy_request');
  assert.equal(found(c).length, 1);
  assert.equal(found(c)[0].level, 'warn');
  assert.equal(found(c)[0].step, 'ops');
  assert.equal(found(c)[0].text, 'Банк у запиті називає суму у валюті (долар США), а серед описаних операцій такої немає. Перевірте поле «Валюта» в операціях.');
  // Є операція в цій валюті: зауваження зникає.
  assert.equal(found(setField(c, 'ops.demo1.ccy', 'USD')).length, 0);
  // Операцій ще немає: зарано.
  assert.equal(found({ ...c, ops: [] }).length, 0);
  // Банк валюти не називав.
  assert.equal(found(person()).length, 0);
});

// Знахідка другої повторної перевірки: банк назвав «12 000,00 USD», у справі були квартира на 2 100 000 грн і авто на «12000» у гривнях.
// Зауваження казало лише «перевірте поле «Валюта» в операціях», людина змінила валюту квартири, і зауваження зникло:
// у лист пішло «2 100 000,00 USD». Тепер сума з тексту банку зіставляється з сумами операцій.
function flatAndCar() {
  let c = person();
  c = setField(c, 'ops.demo1.amount', '2100000');
  const added = addOp(c, 'sale_car');
  c = added.next;
  c = setField(c, `ops.${added.id}.date`, '2026-10-07');
  c = setField(c, `ops.${added.id}.amount`, '12000');
  c = setField(c, `ops.${added.id}.party`, 'Петренко Іван Васильович');
  c = setField(c, `ops.${added.id}.note`, 'продаж автомобіля Skoda');
  c = setField(c, 'request.text', 'Просимо пояснити надходження 12 000,00 USD від 07.10.2026.');
  return { c, car: added.id };
}

test('a sum that the bank names in another currency is matched with the operation of this very sum', () => {
  const { c, car } = flatAndCar();
  const of = (value, code) => completeness(value, { deadline: null }).items.filter((item) => item.code === code);
  const text = `Банк у запиті називає суму 12${NBSP}000,00 USD, а в цій операції її записано як 12${NBSP}000,00 грн. Якщо це та сама операція, змініть у ній поле «Валюта».`;
  const carOf = (value) => value.ops.find((op) => op.id === car);
  assert.equal(opAskedCurrencyRemark(carOf(c), c), text);
  assert.equal(opAskedCurrencyRemark(c.ops[0], c), '');
  const found = of(c, 'op_ccy_asked');
  assert.equal(found.length, 1);
  assert.equal(found[0].level, 'warn');
  assert.equal(found[0].step, 'ops');
  assert.equal(found[0].opId, car);
  assert.equal(found[0].text, `Операція ${c.ops.length}: ${text.charAt(0).toLowerCase()}${text.slice(1)}`);
  // Загального зауваження про ту саму валюту поруч немає: операцію вже названо.
  assert.equal(of(c, 'ccy_request').length, 0);

  // Людина змінила валюту не тієї операції: зауваження лишається й далі називає ту, про яку питає банк.
  const wrong = setField(c, 'ops.demo1.ccy', 'USD');
  assert.equal(of(wrong, 'op_ccy_asked').length, 1);
  assert.equal(of(wrong, 'op_ccy_asked')[0].opId, car);
  // Змінила ту: питати більше нема про що.
  const right = setField(c, `ops.${car}.ccy`, 'USD');
  assert.equal(of(right, 'op_ccy_asked').length, 0);
  assert.equal(of(right, 'ccy_request').length, 0);
});

test('the remark about the sum of the bank does not touch an operation when another one already carries this sum in this currency', () => {
  const { c, car } = flatAndCar();
  // Дві операції на 12 000: одна в доларах, як у банку, друга в гривнях. Банк питає про першу, друга тут ні до чого.
  let two = setField(c, 'ops.demo1.amount', '12000');
  two = setField(two, 'ops.demo1.ccy', 'USD');
  assert.equal(opAskedCurrencyRemark(two.ops.find((op) => op.id === car), two), '');
  assert.deepEqual(completeness(two, { deadline: null }).items.filter((item) => item.code === 'op_ccy_asked'), []);
  // Банк назвав суму в гривнях, а в операції стоять долари: це теж варто перевірити.
  let back = setField(c, 'request.text', 'Просимо пояснити надходження 12 000,00 грн від 07.10.2026.');
  back = setField(back, `ops.${car}.ccy`, 'USD');
  assert.equal(opAskedCurrencyRemark(back.ops.find((op) => op.id === car), back), `Банк у запиті називає суму 12${NBSP}000,00 грн, а в цій операції її записано як 12${NBSP}000,00 USD. Якщо це та сама операція, змініть у ній поле «Валюта».`);
  // Суми не збігаються: лишається загальне зауваження про валюту, якої немає серед операцій.
  const other = setField(c, `ops.${car}.amount`, '11950');
  assert.equal(opAskedCurrencyRemark(other.ops.find((op) => op.id === car), other), '');
  assert.equal(completeness(other, { deadline: null }).items.filter((item) => item.code === 'ccy_request').length, 1);
});

// ---------- Документи за напрямком операції ----------

function fopCase(ops) {
  const c = demoCase('fop', TODAY);
  return { ...c, ops };
}

test('an entrepreneur who tops up the account with own money is asked for the statement of the personal account', () => {
  const op = { ...newOp('fop_own'), dir: 'in' };
  const docs = docsForOp(op);
  assert.deepEqual(docs.map((d) => d.id), ['personal_statement', 'savings_origin', 'fop_statement']);
  assert.deepEqual(docs.map((d) => d.main), [true, false, false]);
});

test('an entrepreneur who moves income to an own card is asked for the statement of the business account, and the declaration is not the main document', () => {
  const op = { ...newOp('fop_own'), dir: 'out' };
  const docs = docsForOp(op);
  assert.deepEqual(docs.map((d) => d.id), ['fop_statement', 'fop_taxes', 'fop_declaration']);
  assert.deepEqual(docs.map((d) => d.main), [true, false, false]);
});

// Новий підприємець декларації ще не подавав: перелік для нього не каже, що головного документа бракує.
test('a new entrepreneur who has no declaration yet is not told that a main document is missing', () => {
  const op = { ...newOp('fop_own'), dir: 'out', date: '2026-11-20', amount: 30000, party: 'моя особиста картка', note: 'переказ власного доходу', docs: { fop_statement: 'have', fop_declaration: 'none', fop_taxes: 'none' } };
  const list = gatherList(fopCase([op]));
  assert.deepEqual(list.have.map((doc) => doc.id), ['fop_statement']);
  assert.deepEqual(list.missing, []);
});

test('the marks of documents survive a change of the direction and come back with it', () => {
  let c = fopCase([{ ...newOp('fop_own'), dir: 'in', docs: { personal_statement: 'have' } }]);
  const id = c.ops[0].id;
  c = setField(c, `ops.${id}.dir`, 'out');
  c = setField(c, `ops.${id}.docs.fop_statement`, 'will');
  c = setField(c, `ops.${id}.docs.fop_taxes`, 'have');
  assert.deepEqual(docsForOp(c.ops[0]).map((d) => d.mark), ['will', 'have', '']);
  c = setField(c, `ops.${id}.dir`, 'in');
  assert.deepEqual(docsForOp(c.ops[0]).map((d) => d.mark), ['have', '', 'will']);
  // Квитанції про податки є лише в переліку для списання: їхня позначка чекає, доки людина повернеться.
  c = setField(c, `ops.${id}.dir`, 'out');
  assert.deepEqual(docsForOp(c.ops[0]).map((d) => d.mark), ['will', 'have', '']);
});

// ---------- Джерело коштів на покупку ----------

function purchaseCase(docs) {
  const c = person();
  const op = { ...newOp('purchase'), dir: 'out', date: '2026-11-14', amount: 2400000, party: 'Мельничук Оксана Василівна', note: 'оплата за квартиру за договором купівлі-продажу', docs };
  return { ...c, ops: [op] };
}

test('in a purchase only the contract is a main document, and the documents about the source of the money form a group', () => {
  const docs = docsForOp(purchaseCase({}).ops[0]);
  assert.deepEqual(docs.filter((d) => d.main).map((d) => d.id), ['purchase_contract']);
  assert.deepEqual(docs.filter((d) => d.source).map((d) => d.id), ['savings_origin', 'other_bank', 'deposit_docs', 'prior_sale', 'gift_contract', 'inheritance', 'donor_income', 'family_income', 'credit_contract', 'loan_paper', 'declaration']);
  assert.equal(docs.find((d) => d.id === 'purchase_contract').source, false);
});

// Знахідка перевірки: квартиру куплено за подарунок і кредит, а перелік писав «немає» про доходи минулих років.
test('a flat bought with a gift and a credit lacks nothing when both are documented', () => {
  const c = purchaseCase({ purchase_contract: 'have', gift_contract: 'have', credit_contract: 'have', savings_origin: 'none' });
  assert.deepEqual(gatherList(c).missing, []);
  assert.equal(codes(completeness(c, { deadline: null })).includes('op_nosource'), false);
});

test('a purchase with the contract alone is told once that the source of the money is not documented', () => {
  const c = purchaseCase({ purchase_contract: 'have' });
  const { missing } = gatherList(c);
  assert.deepEqual(missing.map((doc) => [doc.id, doc.title, doc.ops]), [['source:purchase', 'Документ про джерело коштів на покупку', [1]]]);
  assert.match(missing[0].where, /заощадження, продаж майна, подарунок, спадщина, кредит чи позика/);
  const result = completeness(c, { deadline: null });
  const item = result.items.find((entry) => entry.code === 'op_nosource');
  assert.equal(item.level, 'warn');
  assert.equal(item.step, 'docs');
  assert.equal(item.text, 'Операція 1: не позначено жодного документа про джерело коштів. Банк хоче бачити, звідки гроші на покупку: позначте те, що у вас є.');
  // Позначка «Немає» джерела не підтверджує.
  const none = purchaseCase({ purchase_contract: 'have', savings_origin: 'none', credit_contract: 'none' });
  assert.deepEqual(gatherList(none).missing.map((doc) => doc.id), ['source:purchase']);
  assert.equal(codes(completeness(none, { deadline: null })).includes('op_nosource'), true);
  // А «Надам пізніше» підтверджує: документ названо, банк його отримає.
  const later = purchaseCase({ purchase_contract: 'have', prior_sale: 'will' });
  assert.deepEqual(gatherList(later).missing, []);
  assert.equal(codes(completeness(later, { deadline: null })).includes('op_nosource'), false);
});

test('a purchase without any document gets the general remark, not two remarks about the same', () => {
  const found = codes(completeness(purchaseCase({}), { deadline: null }));
  assert.equal(found.includes('op_nodocs'), true);
  assert.equal(found.includes('op_nosource'), false);
});

// Знахідка другої повторної перевірки: джерело коштів зараховувалося за однією позначкою, навіть коли це виписка
// з іншого банку, документи про вклад чи розписка. Такі документи показують рух грошей або є слабким доказом,
// а не кажуть, звідки гроші взялися спочатку.
const THIN_ADVICE = 'Цього банку може не вистачити: він захоче побачити, звідки гроші взялися спочатку. Додайте, якщо можете, документ про доходи, продаж майна, подарунок чи спадщину.';

function thinRemarks(c) {
  return completeness(c, { deadline: null }).items.filter((entry) => entry.code === 'op_thinsource');
}

test('a purchase whose source of the money rests on a statement, a deposit or a receipt alone is told that it may not be enough', () => {
  const [one] = thinRemarks(purchaseCase({ purchase_contract: 'have', other_bank: 'have' }));
  assert.equal(one.level, 'warn');
  assert.equal(one.step, 'docs');
  assert.equal(one.text, `Операція 1: про джерело коштів позначено лише «Виписка з рахунку в іншому банку». ${THIN_ADVICE}`);
  const [two] = thinRemarks(purchaseCase({ purchase_contract: 'have', deposit_docs: 'will', loan_paper: 'have' }));
  assert.equal(two.text, `Операція 1: про джерело коштів позначено лише «Депозитний договір і виписка про повернення вкладу» і «Договір позики або розписка, складені в день передачі грошей». ${THIN_ADVICE}`);
  // Разом із документом про походження грошей зауваження немає.
  assert.deepEqual(thinRemarks(purchaseCase({ purchase_contract: 'have', other_bank: 'have', savings_origin: 'have' })), []);
  assert.deepEqual(thinRemarks(purchaseCase({ purchase_contract: 'have', deposit_docs: 'have', prior_sale: 'will' })), []);
  assert.deepEqual(thinRemarks(purchaseCase({ purchase_contract: 'have', gift_contract: 'have' })), []);
  assert.deepEqual(thinRemarks(purchaseCase({ purchase_contract: 'have', credit_contract: 'have' })), []);
  // Позначка «Немає» біля документа про походження його не додає.
  assert.equal(thinRemarks(purchaseCase({ purchase_contract: 'have', other_bank: 'have', savings_origin: 'none' })).length, 1);
  // Коли про джерело не позначено нічого, діє зауваження про це, а не друге про те саме.
  const none = completeness(purchaseCase({ purchase_contract: 'have' }), { deadline: null }).items.map((entry) => entry.code);
  assert.equal(none.includes('op_nosource'), true);
  assert.equal(none.includes('op_thinsource'), false);
});

test('the remark about a thin source of the money gives way to a document of the person\'s own and to the remark about weak proof', () => {
  // Документ, який людина назвала сама, може бути й про походження грошей: сервіс цього не знає і каже про це.
  const c = purchaseCase({ purchase_contract: 'have', other_bank: 'have' });
  c.ops[0].own = ['Довідка про доходи чоловіка'];
  const [item] = thinRemarks(c);
  assert.equal(item.text, `Операція 1: про джерело коштів позначено лише «Виписка з рахунку в іншому банку». ${THIN_ADVICE} Якщо походження грошей показує документ, який ви назвали самі, це зауваження можна пропустити.`);
  // Позначено лише розписку: про слабкий доказ уже сказано, друге зауваження про те саме зайве.
  const weak = completeness(purchaseCase({ loan_paper: 'have' }), { deadline: null }).items.map((entry) => entry.code);
  assert.equal(weak.includes('op_weak'), true);
  assert.equal(weak.includes('op_thinsource'), false);
  // В операції без групи документів про джерело такого зауваження не буває.
  const mine = person();
  assert.deepEqual(thinRemarks({ ...mine, ops: [{ ...newOp('own'), date: '2026-10-07', amount: 90000, party: 'мій рахунок', note: 'переказ власних коштів', docs: { other_bank: 'have' } }] }), []);
});

// ---------- Гроші підприємця на особистій картці ----------

// Знахідка перевірки: у справі ФОП оплата, що прийшла на особисту картку, входила до «на рахунок надійшло…» без жодного слова.
const PERSONAL_ADVICE = 'Цей лист пояснює операції за рахунком ФОП, і сума входить до надходжень на нього. Якщо гроші справді надійшли на особисту картку, спершу приберіть цю операцію з пакета й завантажте лист щодо рахунку ФОП. Потім зітріть дані внизу сторінки й складіть окрему відповідь щодо картки: у розборі оберіть рахунок «Особистий». Тип рахунку в цій справі не перемикайте.';

function fopOp(note, extra = {}) {
  return { ...newOp('fop_other'), dir: 'in', date: '2026-11-10', amount: 30000, party: 'Іваненко Петро', note, docs: { basis_doc: 'have' }, docsText: { basis_doc: 'Копія рахунку' }, ...extra };
}

function personalRemarks(c) {
  return completeness(c, { deadline: null }).items.filter((item) => item.code === 'op_personal');
}

test('in a case of an entrepreneur an incoming payment described as received on a personal card is questioned', () => {
  const [item] = personalRemarks(fopCase([fopOp('оплата від клієнта на особисту картку')]));
  assert.equal(item.level, 'warn');
  assert.equal(item.step, 'ops');
  assert.equal(item.field, 'note');
  assert.equal(item.text, `Операція 1: в описі сказано, що гроші надійшли на особисту картку. ${PERSONAL_ADVICE}`);
  for (const note of ['оплата на мою особисту картку ПриватБанку', 'клієнт заплатив на приватну картку', 'оплата пришла на личную карту', 'надійшло на особистий рахунок']) {
    assert.equal(personalRemarks(fopCase([fopOp(note)])).length, 1, note);
  }
  // Гроші з особистої картки на рахунок ФОП, переказ доходу на власну картку і звичайні оплати питань не викликають.
  for (const note of ['поповнення з особистої картки', 'оплата за послуги за договором № 12', 'оплата карткою через термінал']) {
    assert.equal(personalRemarks(fopCase([fopOp(note)])).length, 0, note);
  }
  assert.equal(personalRemarks(fopCase([fopOp('переказ доходу на особисту картку', { dir: 'out' })])).length, 0);
  // В особистій справі рахунок і є особистою карткою.
  const mine = person();
  assert.equal(personalRemarks({ ...mine, ops: [{ ...mine.ops[0], note: 'переказ на особисту картку від мами' }] }).length, 0);
});

// Знахідка другої повторної перевірки: зауваження ловило лише «на особисту картку» одразу поруч, і лише в описі.
test('the question about a personal card is asked however the entrepreneur names that card', () => {
  const caught = [
    'оплата від клієнтів на мою картку monobank, а не на рахунок ФОП',
    'клієнти платили на мою чорну картку monobank',
    'оплата надійшла на особисту банківську картку monobank',
    'оплата на картку фізособи',
    'оплата на картку фізичної особи',
    'клієнт розрахувався через особисту картку',
    'частину оплат отримала на власну картку',
    'оплата на свою зарплатну картку',
    'оплата на мою карту Привата',
    'оплата на рахунок фізичної особи',
  ];
  for (const note of caught) assert.equal(personalRemarks(fopCase([fopOp(note)])).length, 1, note);
  const quiet = [
    'оплата на мою картку ФОП',
    'оплата на картку ФОП monobank',
    'оплата на мою бізнес-картку',
    'оплата на мій рахунок',
    'оплата на рахунок ФОП з моєї особистої картки клієнта',
    'оплата карткою на суму 30 000 грн',
    'клієнт оплатив з особистої картки',
    'оплата на корпоративну картку',
  ];
  for (const note of quiet) assert.equal(personalRemarks(fopCase([fopOp(note)])).length, 0, note);

  // Те саме в полі платника: зауваження називає поле й веде до нього.
  const [item] = personalRemarks(fopCase([fopOp('оплата за консультації', { party: 'Іваненко Петро, платив на мою особисту картку' })]));
  assert.equal(item.field, 'party');
  assert.equal(item.text, `Операція 1: у полі «Платник або отримувач» сказано, що гроші надійшли на особисту картку. ${PERSONAL_ADVICE}`);
  assert.equal(opPersonalRemark(fopOp('оплата на мою чорну картку'), 'fop'), `В описі сказано, що гроші надійшли на особисту картку. ${PERSONAL_ADVICE}`);
  assert.equal(opPersonalRemark(fopOp('оплата на мою чорну картку'), 'person'), '');
});

// Документ, який людина назвала сама, може бути й про джерело коштів: цього сервіс не знає, тож каже про це прямо.
test('a purchase with a document of the person\'s own is still asked about the source, and told when to skip the remark', () => {
  const c = purchaseCase({ purchase_contract: 'have' });
  c.ops[0].own = ['Довідка про доходи чоловіка'];
  const item = completeness(c, { deadline: null }).items.find((entry) => entry.code === 'op_nosource');
  assert.equal(item.text, 'Операція 1: не позначено жодного документа про джерело коштів. Банк хоче бачити, звідки гроші на покупку: позначте те, що у вас є. Якщо джерело підтверджує документ, який ви назвали самі, це зауваження можна пропустити.');
});

// Назву документа іншого напрямку людина вже не бачить, і в лист вона не потрапляє: відмова через неї була б пасткою.
test('a name of a document that belongs to the other direction is not read by the guard', () => {
  const op = { ...newOp('fop_own'), dir: 'in', date: '2026-11-10', amount: 20000, party: 'моя особиста картка', note: 'поповнення рахунку власними коштами', docs: { personal_statement: 'have' }, docsText: { personal_statement: 'Виписка з рахунку Binance' } };
  assert.match(opCryptoNote(op).text, /згадано «binance»/i);
  const moved = { ...op, dir: 'out' };
  assert.equal(opCryptoNote(moved), null);
  assert.equal(codes(completeness(fopCase([moved]), { deadline: null })).includes('op_crypto'), false);
});

// Позначки іншого напрямку не рахуються: підсумок показує те, що людина бачить на екрані.
test('the summary of marks counts only the documents of the current direction', () => {
  const op = { ...newOp('fop_own'), dir: 'out', docs: { personal_statement: 'have', fop_statement: 'will' } };
  assert.deepEqual(docsSummary(fopCase([op])), { have: 0, will: 1, none: 0, unset: 2 });
});

// Та сама знахідка: «Виправити» біля зауваження про запит банку вело на початок кроку, а поле стояло далеко нижче.
test('the remark about a bank that asks about cryptocurrency leads to the field where the sentence is written', () => {
  assert.equal(todoTarget({ code: 'crypto_asked', step: 'final' }), 'extra-note');
});

// Знахідка третьої повторної перевірки: чесний ФОП отримував пораду прибрати справжню операцію.
test('an entrepreneur whose money came to the business account is not asked about a personal card', () => {
  const quiet = [
    'Кошти надійшли на поточний рахунок фізичної особи – підприємця',
    'Кошти надійшли на рахунок фізичної особи-підприємця',
    'гроші надійшли на рахунок ФОП, а не на особисту картку',
    'Поповнення рахунку ФОП власними заощадженнями через мою картку ПриватБанку',
    'Оплата через свій інтернет-магазин на картку monobank',
    'оплата на мою фопівську картку',
    'оплата не на особисту картку, а на рахунок',
  ];
  for (const note of quiet) assert.equal(personalRemarks(fopCase([fopOp(note)])).length, 0, note);
  for (const note of ['оплата на картку фізичної особи', 'клієнт розрахувався через особисту картку', 'оплата на мою картку monobank']) {
    assert.equal(personalRemarks(fopCase([fopOp(note)])).length, 1, note);
  }
});

// Знахідка третьої повторної перевірки: зауваження казало «в описі», коли слово стояло в полі платника.
test('the crypto remark names the field where the word really stands', () => {
  const inParty = { ...newOp('other'), party: 'Kraken Digital Ltd', note: 'оплата за розробку сайту' };
  assert.ok(opCryptoNote(inParty).text.startsWith(`У полі «${partyFieldLabel(inParty)}» згадано «kraken»`), opCryptoNote(inParty).text);
  const inNote = { ...newOp('other'), party: 'Іваненко Петро', note: 'оплата від Kraken за розробку' };
  assert.ok(opCryptoNote(inNote).text.startsWith('В описі згадано «kraken»'));
  const inBoth = { ...newOp('other'), party: 'Kraken Digital Ltd', note: 'оплата від Kraken' };
  assert.ok(opCryptoNote(inBoth).text.startsWith('У полях операції згадано «kraken»'), opCryptoNote(inBoth).text);
});
