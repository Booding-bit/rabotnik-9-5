import { test } from 'node:test';
import assert from 'node:assert/strict';
import { SOURCES } from '../src/js/sources.js';
import { DOCS, SITUATIONS, DONTS, DOS, KIND_TEXT, TOPIC_TEXT, ASSURANCES, OCCUPATIONS, PHRASES, BANKS, FALLBACK_SITUATION, LAWYER_SEARCH, LEGAL_AID, situationById, situationsFor, assurancesFor, phrasesFor, banksInText, docLists, allDocIds, letterLabel, noteHint, partyHint, docSections } from '../src/js/kb.js';
import { emptyCase, newOp } from '../src/js/case.js';
import { TOPICS, KINDS } from '../src/js/request.js';

test('every source has a title and an https address', () => {
  const ids = Object.keys(SOURCES);
  assert.ok(ids.length >= 20, `expected at least 20 sources, got ${ids.length}`);
  for (const id of ids) {
    const s = SOURCES[id];
    assert.ok(s.title && s.title.length > 5, `source ${id} has no title`);
    assert.ok(s.publisher, `source ${id} has no publisher`);
    assert.match(s.url, /^https:\/\//, `source ${id} has a bad url`);
    assert.ok('date' in s, `source ${id} has no date field`);
  }
});

test('every document names where to get it and cites existing sources', () => {
  for (const [id, doc] of Object.entries(DOCS)) {
    assert.ok(doc.title && doc.title.length > 5, `document ${id} has no title`);
    assert.ok(doc.where && doc.where.length > 5, `document ${id} does not say where to get it`);
    assert.ok(Array.isArray(doc.src), `document ${id} has no sources list`);
    for (const src of doc.src) assert.ok(SOURCES[src], `document ${id} cites unknown source ${src}`);
  }
});

test('situation ids are unique', () => {
  const ids = SITUATIONS.map((s) => s.id);
  assert.equal(new Set(ids).size, ids.length);
});

test('every supported situation lists existing documents and the texts the forms need', () => {
  for (const s of SITUATIONS) {
    assert.ok(s.title && s.hint && s.summary, `situation ${s.id} lacks title, hint or summary`);
    assert.ok(s.who.length > 0 && s.who.every((w) => w === 'person' || w === 'fop'), `situation ${s.id} has a bad audience`);
    if (s.supported === false) {
      assert.ok(s.refusal && s.refusal.length > 20, `unsupported situation ${s.id} must explain the refusal`);
      // Відмову показано під заголовком «Сервіс не розбирає такі випадки»: сам текст цих слів не повторює.
      assert.equal(/не розбирає/i.test(s.refusal), false, `the refusal of ${s.id} repeats its title`);
      assert.deepEqual(s.main, []);
      continue;
    }
    assert.ok(s.main.length >= 1, `situation ${s.id} has no main documents`);
    for (const docId of [...s.main, ...s.extra]) assert.ok(DOCS[docId], `situation ${s.id} lists unknown document ${docId}`);
    assert.equal(new Set([...s.main, ...s.extra]).size, s.main.length + s.extra.length, `situation ${s.id} repeats a document`);
    // Власний перелік для списання: ті самі вимоги, і лише там, де операція буває в обидва боки.
    if (s.out) {
      // Операція, яка буває лише списанням, другого переліку не потребує: її перший перелік уже про списання.
      assert.ok(!s.onlyOut, `situation ${s.id} is always outgoing and still has a second list`);
      assert.ok(s.out.main.length >= 1, `situation ${s.id} has no main documents for an outgoing operation`);
      for (const docId of [...s.out.main, ...s.out.extra]) assert.ok(DOCS[docId], `situation ${s.id} lists unknown document ${docId}`);
      assert.equal(new Set([...s.out.main, ...s.out.extra]).size, s.out.main.length + s.out.extra.length, `situation ${s.id} repeats a document`);
      // Сторінка ситуації та розбір запиту показують обидва переліки, тож кожен має назву.
      assert.ok(s.inLabel && s.out.label, `situation ${s.id} does not say when each of its two lists applies`);
      assert.ok(s.out.noteHint, `situation ${s.id} has no example of a description for an outgoing operation`);
      // Прохання до клієнта надіслати документ складається за позначками операції. Документ, який підписує клієнт,
      // не може стояти лише в одному з двох переліків: інакше позначка, якої людина вже не бачить, потрапила б у прохання.
      for (const docId of allDocIds(s).filter((id) => DOCS[id].ask)) {
        assert.ok([...s.main, ...s.extra].includes(docId) && [...s.out.main, ...s.out.extra].includes(docId), `situation ${s.id}: ${docId} is asked from a client in one direction only`);
      }
    }
    // Документи про джерело коштів: будь-який із них відповідає на те саме питання, тож головним не є жоден.
    if (s.source) {
      assert.ok(s.source.title && s.source.where, `situation ${s.id} does not name its group of documents`);
      assert.ok(s.source.ids.length >= 2);
      for (const docId of s.source.ids) {
        assert.ok(s.extra.includes(docId), `situation ${s.id}: ${docId} of the group is not among the additional documents`);
      }
    }
    assert.ok(s.partyLabel, `situation ${s.id} has no label for the other party`);
    assert.ok(s.noteHint, `situation ${s.id} has no hint for the description`);
    assert.ok(s.letterLabel, `situation ${s.id} has no wording for the letter`);
    for (const src of s.src) assert.ok(SOURCES[src], `situation ${s.id} cites unknown source ${src}`);
  }
});

test('both audiences have situations, including a free-form one', () => {
  const person = situationsFor('person');
  const fop = situationsFor('fop');
  assert.ok(person.length >= 10, `person situations: ${person.length}`);
  assert.ok(fop.length >= 5, `fop situations: ${fop.length}`);
  assert.ok(person.some((s) => s.id === 'other'));
  assert.ok(fop.some((s) => s.id === 'fop_other'));
  assert.ok(person.every((s) => s.who.includes('person')));
  assert.ok(fop.every((s) => s.who.includes('fop')));
});

test('what the service does not handle never opens the list of situations', () => {
  // Знахідка перевірки: для ФОП список відкривала криптовалюта, і нова операція за замовчуванням ставала відмовою.
  for (const who of ['person', 'fop']) {
    const list = situationsFor(who);
    assert.notEqual(list[0].supported, false, who);
    // Такі ситуації стоять у кінці, перед вільним «Інше».
    const refused = list.map((s, index) => (s.supported === false ? index : -1)).filter((index) => index >= 0);
    assert.deepEqual(refused, [list.length - 2], who);
    assert.equal(list[list.length - 1].id, FALLBACK_SITUATION[who], who);
  }
  assert.deepEqual(situationsFor('fop').map((s) => s.id), ['fop_clients', 'fop_abroad', 'fop_new', 'fop_own', 'fop_cash', 'fop_costs', 'crypto', 'fop_other']);
});

test('situationById finds a situation and returns null for an unknown id', () => {
  assert.equal(situationById('family').title, 'Переказ від близьких');
  assert.equal(situationById('nope'), null);
});

test('cryptocurrency cases are refused, not explained', () => {
  const crypto = situationById('crypto');
  assert.equal(crypto.supported, false);
});

test('situations with undeclared income carry an honest notice', () => {
  for (const id of ['services', 'rent']) {
    assert.ok(situationById(id).honest.length > 40, `situation ${id} must carry an honest notice`);
  }
});

test('an honest notice reads the same wherever it is shown, so it never points at what is above or below', () => {
  // Те саме речення стоїть на сторінці ситуації, у розборі запиту й у перевірці перед пакетом.
  for (const s of SITUATIONS) {
    if (s.honest) assert.equal(/нижче|вище|далі на сторінці/.test(s.honest), false, `situation ${s.id}`);
  }
  assert.match(situationById('advocate').honest, /^Поради для цієї ситуації є позицією Ради адвокатів України, а не банку\./);
});

test('every topic and kind the analysis can return has a text for the reader', () => {
  for (const topic of TOPICS) assert.ok(TOPIC_TEXT[topic], `no text for topic ${topic}`);
  for (const kind of KINDS) {
    assert.ok(KIND_TEXT[kind]?.title, `no title for kind ${kind}`);
    assert.ok(KIND_TEXT[kind]?.text, `no text for kind ${kind}`);
    assert.ok(Array.isArray(KIND_TEXT[kind]?.steps) && KIND_TEXT[kind].steps.length >= 1, `no steps for kind ${kind}`);
  }
});

test('general advice cites existing sources', () => {
  assert.ok(DONTS.length >= 6);
  assert.ok(DOS.length >= 4);
  for (const item of [...DONTS, ...DOS]) {
    assert.ok(item.text.length > 10);
    for (const src of item.src) assert.ok(SOURCES[src], `advice cites unknown source ${src}`);
  }
});

test('assurances are split by audience and have unique ids', () => {
  const ids = ASSURANCES.map((a) => a.id);
  assert.equal(new Set(ids).size, ids.length);
  assert.ok(ASSURANCES.some((a) => a.who.includes('person')));
  assert.ok(ASSURANCES.some((a) => a.who.includes('fop')));
  for (const a of ASSURANCES) assert.ok(a.text.endsWith('.'), `assurance ${a.id} must be a full sentence`);
});

test('every document has a wording for the list of attachments or the kinds to choose from', () => {
  for (const [id, doc] of Object.entries(DOCS)) {
    const wordings = [doc.attach, ...(doc.variants || []), ...Object.values(doc.byRelation || {})].filter(Boolean);
    assert.ok(wordings.length > 0, `document ${id} has no attachment wording`);
    for (const wording of wordings) {
      assert.ok(wording.length > 5, `attachment wording «${wording}» of ${id} is too short`);
      assert.ok(!wording.endsWith('.'), `attachment wording «${wording}» of ${id} must not end with a full stop`);
    }
    if (!doc.attach) assert.ok((doc.variants || []).length >= 2, `document ${id} has neither a name nor kinds to choose from`);
  }
});

// Назва в листі не має стверджувати більше, ніж людина позначила: «договір або оферта» не стає «договором».
test('a wording for the letter never leaves a choice open', () => {
  const open = /(^|[\s,])(або|чи)\s/;
  for (const [id, doc] of Object.entries(DOCS)) {
    for (const wording of [doc.attach, ...(doc.variants || []), ...Object.values(doc.byRelation || {})]) {
      assert.doesNotMatch(wording, open, `attachment wording «${wording}» of ${id} leaves a choice open`);
    }
  }
});

test('a document whose title offers alternatives lets the person pick one of them', () => {
  for (const [id, doc] of Object.entries(DOCS)) {
    if (/\sабо\s/.test(doc.title)) assert.ok((doc.variants || []).length >= 2, `document ${id} offers no kinds to choose from`);
  }
});

test('a payment document says nothing about a contract the person may not have', () => {
  assert.equal(DOCS.payment_proof.attach, 'Платіжний документ про отримання оплати');
  for (const doc of Object.values(DOCS)) {
    if (/Платіжний документ/.test(doc.title)) assert.doesNotMatch(doc.attach, /договор/);
  }
});

test('every document is used by at least one situation', () => {
  const used = new Set(SITUATIONS.flatMap((s) => allDocIds(s)));
  for (const id of Object.keys(DOCS)) assert.ok(used.has(id), `document ${id} is not used anywhere`);
});

// Знахідка перевірки: на сторінці «Спадщина» не було ні слова про декларацію й податок.
test('the inheritance situation repeats what an opened page says about the declaration and names no tax rates', () => {
  const s = situationById('inherited');
  assert.deepEqual(s.facts, [
    { text: 'Серед тих, хто подає декларацію про майновий стан і доходи, податкова називає людей, які отримали спадщину не від родичів першого та другого ступеня споріднення.', src: 'buh_decl' },
  ]);
  // Ставок податку відкрита сторінка не називає, тож не називає їх і сервіс. Питання про податок він відсилає туди, де на нього відповідають.
  assert.equal(s.tip, 'Чи треба подавати декларацію й сплачувати податок саме з вашої спадщини, уточніть у нотаріуса, який вів спадкову справу, або в податковій: податкових порад сервіс не дає.');
  const said = [s.summary, s.hint, s.tip, ...s.facts.map((fact) => fact.text)].join(' ');
  assert.equal(/нульов|\d\s*%|відсотк|військов/i.test(said), false, said);
  // Обіцянку задекларувати дохід сервіс спадкоємцеві не пропонує: чи є що декларувати, він не знає.
  const ids = offered('person', '', ['inherited']);
  assert.equal(ids.includes('lawful'), true, ids.join(', '));
  assert.equal(ids.includes('declare'), false, ids.join(', '));
});

// Знахідка перевірки: відмова казала «потрібен юрист» і не казала, де його шукати.
// Друга повторна перевірка: сторінку пошуку в реєстрі відкрито, тож відмова веде просто на неї.
test('the refusal says where advocates can be looked up, in the words of the page it has opened, and recommends no one', () => {
  assert.equal(LAWYER_SEARCH.text, 'Адвоката можна шукати в Єдиному реєстрі адвокатів України на сайті Національної асоціації адвокатів України. У розширеному пошуку є область і юридичні практики, серед них «Банківське та фінансове право», а ще позначки «Pro bono» і «Надає БПД» (безоплатну правничу допомогу).');
  assert.equal(LAWYER_SEARCH.src, 'erau');
  assert.ok(SOURCES[LAWYER_SEARCH.src]);
  // Адреса сайту стоїть у джерелі, а не в тексті.
  assert.equal(/https?:|www\.|\.ua\b|\.org\b/i.test(LAWYER_SEARCH.text), false);
});

// Прохання другої повторної перевірки: людині, якій сервіс відмовив, юрист може бути не по кишені.
test('the refusal says how to find out about free legal aid, in the words of the page it has opened', () => {
  assert.equal(LEGAL_AID.text, 'Право на безоплатну вторинну правничу допомогу мають визначені категорії громадян. Чи належите ви до них і які документи потрібні, можна з’ясувати за номером системи безоплатної правничої допомоги 0 800 213 103 (безкоштовно, у будні з 8:00 до 18:00).');
  assert.equal(LEGAL_AID.src, 'legal_aid');
  assert.ok(SOURCES[LEGAL_AID.src]);
});

// Знахідка другої повторної перевірки: тема про статус публічного діяча не вела на сторінку, написану саме для таких клієнтів.
test('the topic about a public figure points to the page for public servants', () => {
  assert.deepEqual(TOPIC_TEXT.pep.page, { path: 'dlia-koho/derzhsluzhbovtsi/', label: 'Що банк має право питати в публічних службовців' });
  for (const [id, topic] of Object.entries(TOPIC_TEXT)) {
    if (id !== 'pep') assert.equal(topic.page, undefined, id);
  }
});

test('facts attached to situations cite an existing source', () => {
  for (const s of SITUATIONS) {
    for (const fact of s.facts || []) {
      assert.ok(fact.text.length > 20, `situation ${s.id} has an empty fact`);
      assert.ok(SOURCES[fact.src], `a fact of situation ${s.id} cites unknown source ${fact.src}`);
    }
  }
});

test('texts about kinds of bank messages cite existing sources', () => {
  for (const kind of KINDS) {
    for (const src of KIND_TEXT[kind].src) assert.ok(SOURCES[src], `kind ${kind} cites unknown source ${src}`);
  }
});

test('a situation that is not supported lists no documents at all', () => {
  for (const s of SITUATIONS.filter((x) => x.supported === false)) assert.deepEqual(s.extra, []);
});

test('a purchase of property is always a payment to the seller and asks where the money came from', () => {
  const s = situationById('purchase');
  assert.equal(s.title, 'Купівля житла, авто чи іншого майна');
  assert.deepEqual(s.who, ['person']);
  assert.equal(s.onlyOut, true);
  assert.equal(s.partyOut, 'Продавець');
  assert.equal(s.partyLabel, 'Продавець');
  // Знахідка перевірки: «доходи минулих років» стояли головним документом і тоді, коли квартиру купували за подарунок і кредит.
  // Головний документ один, договір; джерело коштів підтверджує будь-який документ із окремої групи.
  assert.deepEqual(s.main, ['purchase_contract']);
  assert.deepEqual(s.extra, ['savings_origin', 'other_bank', 'deposit_docs', 'prior_sale', 'gift_contract', 'inheritance', 'donor_income', 'family_income', 'credit_contract', 'loan_paper', 'declaration']);
  assert.deepEqual(s.source.ids, s.extra);
  assert.equal(s.source.title, 'Документ про джерело коштів на покупку');
  assert.equal(s.payerRequest, false);
  // Гроші, внесені на рахунок перед угодою, описують окремою операцією: про це каже підказка.
  assert.match(s.tip, /«Власні кошти та заощадження»/);
  assert.deepEqual(s.facts.map((fact) => fact.src), ['dtkt_notary', 'dtkt_cash_limit', 'finance_flat']);
  assert.match(s.facts[0].text, /дорівнює чи перевищує 400 тисяч гривень/);
  // Сторінка Мін'юсту не каже, чиї саме кошти перевіряє нотаріус, тож і ми цього не стверджуємо.
  assert.equal(/покупц/i.test(s.facts[0].text), false);
  assert.match(s.facts[1].text, /50 тисяч гривень за одним договором/);
  assert.deepEqual(s.src, ['finance_flat', 'dtkt_notary', 'dtkt_cash_limit', 'finance_income']);
});

test('the documents of a purchase say what each of them proves', () => {
  assert.equal(DOCS.purchase_contract.attach, 'Копія договору купівлі-продажу придбаного майна');
  assert.equal(DOCS.prior_sale.attach, 'Копія договору купівлі-продажу проданого майна');
  assert.deepEqual(DOCS.prior_sale.src, ['finance_flat', 'finance_income', 'dtkt_notary']);
  assert.equal(DOCS.credit_contract.title, 'Кредитний договір');
  assert.deepEqual(DOCS.credit_contract.src, ['finance_flat', 'dtkt_notary']);
});

test('an advocate is asked for documents about own income, and the client may stay unnamed', () => {
  const s = situationById('advocate');
  assert.equal(s.title, 'Гонорар адвоката');
  assert.deepEqual(s.who, ['person']);
  assert.equal(s.partyOptional, true);
  assert.equal(s.partyLabel, 'Платник');
  assert.match(s.partyHint, /можна не називати/);
  assert.deepEqual(s.main, ['declaration', 'tax_income']);
  assert.deepEqual(s.extra, ['income_record', 'advocate_license', 'advocate_extract', 'taxes_paid', 'other_bank']);
  assert.equal(DOCS.advocate_license.attach, 'Копія свідоцтва про право на заняття адвокатською діяльністю');
  // Це позиція адвокатського самоврядування, а банк у тій справі закрив рахунки: про це сказано прямо.
  assert.match(s.honest, /позицією Ради адвокатів України, а не банку/);
  assert.match(s.honest, /закрив рахунки адвоката/);
  assert.match(s.tip, /«Повідомлення про адвокатську таємницю»/);
  // Що повідомлення входить лише до розширеного пакета, людина дізнається вже на кроці операцій, а не перед оплатою.
  assert.match(s.tip, /воно входить до розширеного пакета/);
  // Підказка каже й про те, що в самому листі можна написати про таємницю.
  assert.match(s.tip, /на останньому кроці позначте речення про адвокатську таємницю/);
  assert.deepEqual(s.facts.map((fact) => fact.src), ['rau_64', 'rau_64', 'rau_64', 'dtkt_decl', 'dtkt_record']);
  assert.match(s.facts[2].text, /не пізніше десяти робочих днів/);
  assert.deepEqual(s.src, ['rau_64', 'liga_rau', 'dtkt_decl', 'dtkt_record', 'law_adv_17']);
  // Від адвоката не чекають відмови в документах про власні доходи.
  assert.ok(s.avoid.some((line) => /власні доходи/.test(line)));
});

// Знахідка перевірки: у переліку адвоката не було жодного документа про доходи поточного року.
// Декларацію за рік подають наступного року, а облік доходів і витрат ведуть щодня: його названо за сторінкою «Дебет-Кредиту».
test('an advocate is offered a document about the income of the current year, with a caution about clients', () => {
  const record = DOCS.income_record;
  assert.equal(record.title, 'Облік доходів і витрат від незалежної професійної діяльності за поточний рік');
  assert.equal(record.attach, 'Копія обліку доходів і витрат від незалежної професійної діяльності');
  assert.match(record.where, /на папері або в електронному вигляді, зокрема в Електронному кабінеті платника податків/);
  assert.match(record.note, /доходи поточного року, яких у декларації ще немає/);
  // Що розкривати банку, вирішує адвокат: у записах можуть бути відомості про клієнтів.
  assert.match(record.note, /перевірте, чи немає в записах відомостей про клієнтів/);
  assert.deepEqual(record.src, ['dtkt_record']);
  const fact = situationById('advocate').facts[4];
  assert.match(fact.text, /зобов’язані вести облік доходів і витрат за типовою формою/);
  assert.match(fact.text, /наказом від 13\.05\.2021 № 261/);
  // Старої назви «книга обліку» на прочитаній сторінці немає, тож і сервіс її не вживає.
  assert.doesNotMatch(JSON.stringify([record, fact]), /[Кк]нига обліку/);
  // Крім адвоката, цього документа ніхто не бачить: застереження про клієнтів написано для нього.
  const users = SITUATIONS.filter((s) => allDocIds(s).includes('income_record')).map((s) => s.id);
  assert.deepEqual(users, ['advocate']);
});

test('an extract from the register of advocates is named with the place to get it, by the article of the law that was read', () => {
  const extract = DOCS.advocate_extract;
  assert.equal(extract.title, 'Витяг з Єдиного реєстру адвокатів України');
  assert.equal(extract.attach, 'Витяг з Єдиного реєстру адвокатів України');
  assert.match(extract.where, /Рада адвокатів вашого регіону або Рада адвокатів України: витяг надають за зверненням адвоката/);
  assert.match(extract.where, /відкриті на сайті Національної асоціації адвокатів України/);
  assert.deepEqual(extract.src, ['law_adv_17']);
});

// Знахідка перевірки: адвокатові, орендодавцеві й репетиторові перелік радив «податкову декларацію, подану в іншій країні».
test('a declaration filed in another country is named only for income from abroad', () => {
  assert.equal(DOCS.taxes_paid.where, 'Банківський застосунок або Електронний кабінет платника податків.');
  // «Документи про сплату податків» названо на сторінці «Дебет-Кредиту»; на сторінці Finance.ua їх немає.
  assert.deepEqual(DOCS.taxes_paid.src, ['dtkt_guide']);
  const foreign = DOCS.foreign_declaration;
  assert.equal(foreign.title, 'Податкова декларація з країни, у якій отримано дохід');
  assert.equal(foreign.attach, foreign.title);
  assert.deepEqual(foreign.src, ['finance_income']);
  assert.deepEqual(SITUATIONS.filter((s) => allDocIds(s).includes('foreign_declaration')).map((s) => s.id), ['abroad']);
  assert.deepEqual(situationById('abroad').extra, ['taxes_paid', 'declaration', 'foreign_declaration']);
  for (const doc of Object.values(DOCS)) {
    if (doc !== foreign) assert.doesNotMatch(`${doc.where} ${doc.note || ''}`, /іншій країні|тій країні/, doc.title);
  }
});

// Знахідка перевірки: «Декларація» стояла в переліку без року. За який рік вона, сервіс не знає,
// але каже, чому доходів поточного року в ній немає, і просить дописати рік у назві.
test('the declaration says which year it cannot cover and asks to name the year', () => {
  assert.equal(DOCS.declaration.note, 'Декларацію за рік подають наступного року, тож доходів поточного року в ній ще немає. У назві для листа допишіть рік, за який її подано.');
  assert.ok(DOCS.declaration.src.includes('liga_decl'));
});

test('only the advocate situation lets the other party stay unnamed', () => {
  assert.deepEqual(SITUATIONS.filter((s) => s.partyOptional).map((s) => s.id), ['advocate']);
});

test('people in public service and in independent professions can say so about themselves', () => {
  const byId = Object.fromEntries(OCCUPATIONS.map((item) => [item.id, item]));
  assert.deepEqual(OCCUPATIONS.map((item) => item.id), ['employed', 'public', 'self', 'independent', 'student', 'pensioner', 'care', 'none']);
  assert.equal(byId.public.title, 'Працюю на публічній службі');
  assert.equal(byId.public.letter, 'перебуваю на публічній службі');
  assert.equal(byId.independent.title, 'Проваджу незалежну професійну діяльність');
  assert.equal(byId.independent.letter, 'проваджу незалежну професійну діяльність');
  assert.match(byId.independent.hint, /адвокат/);
  for (const item of OCCUPATIONS) assert.ok(item.title && item.letter && item.hint, `occupation ${item.id} lacks a text`);
});

test('the topic about a politically exposed person is explained to the reader', () => {
  assert.ok(TOPICS.includes('pep'));
  // Знахідка перевірки: про часткове обмеження розбір казав «Банк призупинив операції».
  assert.equal(TOPIC_TEXT.block.text, 'Банк пише, що обмежив або призупинив операції за рахунком чи карткою.');
  assert.equal(TOPIC_TEXT.pep.title, 'Статус публічного діяча');
  assert.match(TOPIC_TEXT.pep.text, /політично значущу особу, члена її сім’ї або пов’язану особу/);
});

// Знахідка перевірки: ФОП, якій клієнти заплатили на особисту картку, отримала лист про «рахунок ФОП».
test('payments for services that came to a personal card have one honest path, with or without a registered business', () => {
  const services = situationById('services');
  assert.equal(services.title, 'Оплата за мої послуги чи товари на особисту картку');
  assert.match(services.hint, /ви ФОП, а клієнт заплатив на особисту картку/);
  assert.ok(services.extra.includes('fop_declaration'));
  assert.ok(services.extra.includes('fop_extract'));
  // Порада не кличе перемикати тип рахунку в справі, де вже описано операції за рахунком ФОП: спершу один лист, потім нова справа.
  assert.equal(situationById('fop_clients').tip, 'Тут ідеться про оплати на рахунок ФОП. Якщо клієнт заплатив на вашу особисту картку і банк питає саме про неї, це окрема відповідь: рахунок «Особистий», вид операції «Оплата за мої послуги чи товари на особисту картку». Якщо в цій справі вже описано операції за рахунком ФОП, спершу завантажте лист щодо них, а відповідь про картку почніть після цього як нову справу.');
  // Знахідка другої повторної перевірки: підприємцеві, який уже має ФОП, сервіс казав про «реєстрацію ФОП заднім числом».
  assert.match(services.honest, /Якщо ФОП у вас ще немає, його реєстрація заднім числом минулих операцій не легалізує\. Якщо ФОП уже є, покажіть банку його документи: вони стоять серед додаткових\.$/);
  assert.deepEqual(services.avoid, [
    'Не просіть клієнтів писати розписки чи називати оплату подарунком.',
    'Не обіцяйте банку того, чого не зробите: якщо пишете, що зареєструєте ФОП або надалі прийматимете оплату лише на рахунок ФОП, зробіть це.',
  ]);
  assert.match(situationById('sale_items').tip, /«Оплата за мої послуги чи товари на особисту картку»/);
});

test('the limits for new sole proprietors are those in force since 14.11.2026, and the site says whose rule it is', () => {
  const s = situationById('fop_new');
  const all = s.facts.map((fact) => fact.text).join(' ');
  assert.match(all, /З 14\.11\.2026/);
  assert.match(all, /до 400 тисяч гривень на місяць для першої групи/);
  assert.match(all, /до 1 мільйона для другої та третьої/);
  // Попередні ліміти (600 тисяч і 3 мільйони) діяли лише з 14.08 до 14.11.2026.
  assert.doesNotMatch(all, /600 тисяч|3 мільйон/);
  // Це домовленість банків, а не закон; понад ліміт платити можна, але з документами.
  assert.match(all, /меморандум/);
  assert.match(all, /не закон/);
  assert.match(all, /понад ліміт/);
  // «Нового» підприємця кожен банк визначає за власними правилами: публікації називають різні строки.
  assert.match(all, /за власними правилами/);
  assert.match(all, /від 6 до 12 місяців/);
  const limit = s.facts.find((fact) => /400 тисяч/.test(fact.text));
  assert.equal(limit.src, 'dtkt_limits_nov');
  assert.equal(SOURCES.dtkt_limits_nov.publisher, 'Дебет-Кредит');
  assert.equal(SOURCES.dtkt_limits_nov.date, '11.11.2026');
  assert.equal(SOURCES.dtkt_limits_nov.checked, '02.12.2026');
  const who = s.facts.find((fact) => /від 6 до 12 місяців/.test(fact.text));
  assert.equal(who.src, 'seminar_limits_nov');
  assert.equal(SOURCES.seminar_limits_nov.date, '16.11.2026');
  assert.ok(s.src.includes('dtkt_limits_nov'));
});

test('the advice against backdated receipts cites only pages that say so', () => {
  // Стаття 7eminar від 24.11.2026 навпаки допускає «доробити заднім числом»: посилатися на неї тут не можна,
  // а більше ніде вона не цитувалася, тому її немає й у списку джерел.
  assert.equal(SOURCES.seminar_letter, undefined);
  const dont = DONTS.find((item) => /заднім числом/.test(item.text));
  assert.deepEqual(dont.src, ['seminar_person', 'dtkt_art15']);
  for (const id of ['debt_back', 'loan']) {
    const s = situationById(id);
    assert.deepEqual(s.src.filter((src) => src.startsWith('seminar')), ['seminar_person'], id);
    assert.ok(s.src.includes('dtkt_art15'), id);
    // Юридичної оцінки («підробка») сервіс не дає: він каже лише те, що є в джерелах.
    assert.doesNotMatch(s.avoid.join(' '), /підробк/, id);
    assert.match(s.avoid.join(' '), /заднім числом/, id);
  }
  assert.deepEqual(DOCS.loan_paper.src, ['seminar_person', 'minjust_loan']);
  // Чесний вихід, коли письмового договору не було: підтвердження, складене сьогоднішньою датою.
  assert.match(situationById('loan').avoid.join(' '), /сьогоднішньою датою/);
});

// Запевнення потрапляють у лист, який людина підписує. Сервіс пропонує лише ті, що можуть бути правдою для цієї справи.
function offered(who, occupation, situations) {
  const c = emptyCase();
  c.who = who;
  c.profile.occupation = occupation;
  c.ops = situations.map((id) => newOp(id));
  return assurancesFor(c).map((item) => item.id);
}

test('a person with ordinary transfers is not offered promises about an entrepreneur\'s account', () => {
  const ids = offered('person', 'employed', ['family', 'salary']);
  assert.deepEqual(ids, ['lawful', 'personal', 'no_third', 'no_business', 'cooperate', 'update', 'purpose']);
});

// Знахідка перевірки: пенсіонерці з подарунками від дітей сервіс пропонував пообіцяти «задекларую і сплачу податки».
// Обіцянку пропонуємо лише там, де сервіс сам каже про декларування: оплата за послуги, оренда, дохід з-за кордону,
// і там, де про операцію він нічого не знає («Інше»).
test('the promise to declare the income is offered only where the service itself speaks of declaring', () => {
  for (const id of ['services', 'rent', 'abroad', 'other']) assert.ok(offered('person', 'employed', [id]).includes('declare'), id);
  for (const id of ['family', 'abroad_family', 'shared', 'salary', 'own', 'inherited', 'debt_back', 'credit']) {
    assert.ok(!offered('person', 'pensioner', [id]).includes('declare'), id);
  }
  assert.ok(!offered('person', 'pensioner', []).includes('declare'));
  // Адвокатові досить речення про доходи від професійної діяльності: два схожі речення про податки в листі не потрібні.
  assert.ok(!offered('person', 'independent', ['advocate']).includes('declare'));
  assert.ok(offered('person', 'independent', ['advocate']).includes('independent_taxes'));
  // Якщо, крім гонорарів, є ще й оренда, обіцянка стосується її.
  assert.ok(offered('person', 'independent', ['advocate', 'rent']).includes('declare'));
});

// Знахідка перевірки: гонорар разом з оплатою за послуги й родом занять «за наймом» знову давав слова про рахунок ФОП.
test('a case with an advocate fee is never offered the promise about an entrepreneur\'s account', () => {
  for (const occupation of ['', 'employed', 'self', 'independent', 'pensioner']) {
    assert.ok(!offered('person', occupation, ['advocate', 'services']).includes('fop_account'), occupation);
  }
  assert.ok(offered('person', 'employed', ['services']).includes('fop_account'));
});

test('who was paid for services on a personal card may promise an entrepreneur\'s account but cannot deny the business use', () => {
  const ids = offered('person', 'self', ['services']);
  assert.ok(ids.includes('fop_account'));
  assert.ok(!ids.includes('no_business'));
});

test('a public servant is never offered to take payments as an entrepreneur', () => {
  assert.ok(!offered('person', 'public', ['services']).includes('fop_account'));
  assert.ok(offered('person', 'public', ['family']).includes('no_business'));
});

test('an advocate is offered the words of an independent professional, not of an entrepreneur', () => {
  const ids = offered('person', 'independent', ['advocate']);
  assert.ok(!ids.includes('fop_account'));
  assert.ok(!ids.includes('no_business'));
  assert.ok(ids.includes('independent_taxes'));
  assert.ok(ids.includes('advocate_secret'));
  assert.ok(ids.includes('advocate_notice'));
  // Гонорар може пояснювати й людина, яка не вказала рід занять: слова про таємницю їй теж потрібні.
  assert.ok(offered('person', '', ['advocate']).includes('advocate_secret'));
  assert.ok(offered('person', '', ['advocate']).includes('independent_taxes'));
  assert.ok(!offered('person', '', ['advocate']).includes('no_business'));
  // Без гонорарів про таємницю не йдеться, а податки з професійної діяльності лишаються.
  const other = offered('person', 'independent', ['family']);
  assert.ok(other.includes('independent_taxes'));
  assert.ok(!other.includes('no_business'));
  assert.ok(!other.includes('advocate_secret'));
  assert.ok(!other.includes('advocate_notice'));
  assert.ok(!offered('person', 'employed', ['family']).includes('independent_taxes'));
});

// Знахідка другої повторної перевірки: волонтерові, який збирає на бригаду, сервіс пропонував запевнити банк,
// що операцій в інтересах третіх осіб він не проводить. Збір і спільна витрата якраз і є операціями для інших людей.
test('a person who collects money for others is not offered to say that no operation serves a third party', () => {
  assert.ok(offered('person', 'employed', ['family']).includes('no_third'));
  assert.ok(!offered('person', 'employed', ['fundraising']).includes('no_third'));
  assert.ok(!offered('person', 'employed', ['family', 'fundraising']).includes('no_third'));
  assert.ok(!offered('person', 'employed', ['shared']).includes('no_third'));
  // Решта запевнень лишається.
  assert.deepEqual(offered('person', 'employed', ['fundraising']), ['lawful', 'personal', 'no_business', 'cooperate', 'update', 'purpose']);
});

test('an entrepreneur\'s account keeps its own assurances whatever the operations are', () => {
  assert.deepEqual(offered('fop', '', ['fop_clients']), ['lawful', 'personal', 'no_third', 'fop_real', 'fop_taxes', 'fop_docs', 'cooperate', 'update', 'purpose']);
  // Рід занять заповнюють лише для особистого рахунку: старе значення на рахунок ФОП не впливає.
  assert.deepEqual(offered('fop', 'independent', ['fop_clients']), offered('fop', '', ['fop_clients']));
});

test('the words about advocate secrecy name the same articles as the separate notice', () => {
  const secret = ASSURANCES.find((item) => item.id === 'advocate_secret');
  // Банк просить і рахунки: їх названо поруч із договорами й актами. Власне свідоцтво адвоката сюди не входить.
  assert.equal(secret.text, 'Договори про надання правничої допомоги, акти наданих послуг, рахунки та інші документи, пов’язані з наданням правничої допомоги клієнтам, а також відомості про клієнтів становлять адвокатську таємницю відповідно до статей 21–23 Закону України «Про адвокатуру та адвокатську діяльність», тому до відповіді їх не додаю.');
  assert.equal(secret.section, 'secrecy');
  assert.equal(ASSURANCES.find((item) => item.id === 'advocate_notice').attach, 'Повідомлення про адвокатську таємницю');
  assert.deepEqual(ASSURANCES.filter((item) => item.section).map((item) => item.id), ['advocate_secret', 'advocate_notice']);
  assert.equal(ASSURANCES.find((item) => item.id === 'advocate_notice').text, 'Щодо таких документів надаю окреме повідомлення про адвокатську таємницю.');
});

// ---- Ситуації, яких бракувало клієнтам під час перевірки перед запуском ----

test('inheritance has its own situation, apart from insurance payouts and refunds', () => {
  const inherited = situationById('inherited');
  assert.deepEqual(inherited.who, ['person']);
  assert.equal(inherited.title, 'Спадщина');
  assert.deepEqual(inherited.main, ['inheritance', 'inflow_proof']);
  assert.equal(inherited.payerRequest, false);
  assert.equal(inherited.letterLabel, 'спадщина');
  const payout = situationById('official_other');
  assert.equal(payout.title, 'Страхова виплата, відшкодування, повернення коштів');
  assert.deepEqual(payout.main, ['insurance_docs', 'basis_doc']);
  assert.doesNotMatch([payout.title, payout.hint, payout.letterLabel, payout.noteHint].join(' '), /спадщин/i);
  for (const s of [inherited, payout]) {
    const docs = [...s.main, ...s.extra];
    // Ні спадщина, ні виплата не є оплатою: документ про зарахування коштів про оплату не каже.
    assert.ok(!docs.includes('payment_proof'), s.id);
    assert.ok(docs.includes('inflow_proof'), s.id);
  }
  assert.ok(![...payout.main, ...payout.extra].includes('inheritance'));
  assert.doesNotMatch(`${DOCS.inflow_proof.title} ${DOCS.inflow_proof.attach}`, /оплат|договор/i);
});

test('money lent by a bank is a credit, not a loan from an acquaintance', () => {
  const credit = situationById('credit');
  assert.deepEqual(credit.who, ['person']);
  assert.equal(credit.title, 'Кредит від банку чи фінансової компанії');
  assert.deepEqual(credit.main, ['credit_contract', 'inflow_proof']);
  assert.equal(credit.payerRequest, false); // банк бланка підтвердження не підписує
  assert.equal(credit.askRelation, undefined);
  assert.match(situationById('loan').tip, /«Кредит від банку чи фінансової компанії»/);
});

test('a transfer from relatives abroad is not treated as income from a foreign customer', () => {
  const family = situationById('abroad_family');
  assert.equal(family.title, 'Переказ від рідних з-за кордону');
  assert.equal(family.askRelation, true);
  assert.deepEqual(family.main, ['kinship', 'foreign_statement', 'donor_income']);
  assert.equal(family.payerRequest, true);
  // Допомога це чи подарунок, знає лише платник: у бланку на підпис він впише це сам, сервіс дає тільки приклад.
  assert.equal(family.payerPurpose, undefined);
  assert.equal(family.payerPurposeHint, 'фінансова допомога чи подарунок');
  assert.equal(situationById('family').payerPurpose, undefined);
  assert.equal(situationById('family').payerPurposeHint, 'фінансова допомога чи подарунок');
  // Тут ніхто не радить подавати декларацію і не обіцяє нульового податку: про податки сервіс не консультує.
  assert.equal(family.honest, undefined);
  const said = [family.summary, family.hint, ...(family.facts || []).map((fact) => fact.text), ...family.avoid].join(' ');
  assert.doesNotMatch(said, /деклараці[юї] подайте|подайте декларацію|нульов/i);
  assert.ok(![...family.main, ...family.extra].includes('foreign_contract'));
  assert.deepEqual(family.facts.map((fact) => fact.src), ['dtkt_relatives']);
  const income = situationById('abroad');
  assert.equal(income.title, 'Дохід з-за кордону');
  assert.doesNotMatch(income.hint, /рідн/);
  assert.ok(!income.extra.includes('kinship') && !income.extra.includes('donor_income'));
  assert.match(income.tip, /«Переказ від рідних з-за кордону»/);
});

test('every situation that sends a form to the payer words the purpose for the payer, except the free-form one', () => {
  for (const s of SITUATIONS) {
    if (s.payerRequest !== true || s.id === 'other') continue;
    // Або готове призначення, або приклад до порожнього рядка, але не обидва й не два варіанти через «або».
    assert.equal(Boolean(s.payerPurpose) !== Boolean(s.payerPurposeHint), true, s.id);
    assert.doesNotMatch(s.payerPurpose || '', / або | чи /, s.id);
  }
});

test('an entrepreneur paid from abroad shows the contract or invoice and the document about the international transfer', () => {
  const s = situationById('fop_abroad');
  assert.deepEqual(s.who, ['fop']);
  assert.equal(s.title, 'Оплата від іноземного замовника чи платформи');
  assert.deepEqual(s.main, ['fop_contract', 'fop_invoice', 'foreign_statement']);
  assert.ok(s.extra.includes('fop_act'));
  assert.ok(s.extra.includes('platform_report'));
  assert.equal(s.payerRequest, false); // іноземному замовникові повідомлення українською не допоможе
  assert.deepEqual(s.facts.map((fact) => fact.src), ['yankiv_currency', 'yankiv_currency', 'seminar_platform']);
  assert.ok(DOCS.fop_invoice.variants.includes('Копія інвойсу'));
  assert.ok(DOCS.foreign_statement.variants.includes('Звіт платіжного сервісу про виплати'));
  assert.deepEqual(DOCS.platform_report.src, ['seminar_platform', 'pb_limits']);
});

// Знахідка перевірки: крок «Документи» радив знімки з кабінету платформи, а перелік казав «не надсилайте знімки екрана».
test('the advice to show the platform account says what such pictures are for and that they do not replace a bank statement', () => {
  assert.equal(DOCS.platform_report.note, 'Знімки з кабінету платформи показують ваш профіль і замовлення. Виписки з рахунку вони не замінюють: виписку формує банк.');
  // Загальна порада говорить саме про виписки й довідки, тож одне одному не суперечить.
  assert.ok(DONTS.some((item) => item.text === 'Не надсилайте фото чи знімки екрана виписок з інших банків: ПриватБанк, наприклад, таких до розгляду не бере. Вимоги свого банку уточніть у нього.'));
});

// Знахідки другої повторної перевірки щодо джерел, звірені з перечитаними 03.12.2026 сторінками.
test('the advice about photos repeats what the page of the bank says: documents may be photographed, statements of other banks may not', () => {
  const step = KIND_TEXT.limit.steps.find((item) => /фото/.test(item));
  assert.equal(step, 'Скановані копії або фото документів ПриватБанк, наприклад, приймає, а фото чи знімки екрана виписок з інших банків до розгляду не бере. Вимоги свого банку уточніть у нього.');
  for (const text of [...KIND_TEXT.limit.steps, ...DONTS.map((item) => item.text)]) {
    assert.equal(/а не його фото|сформовані банком чи установою/.test(text), false, text);
  }
});

test('the income of family members has the publication that names it as its source', () => {
  assert.deepEqual(DOCS.family_income.src, ['seminar_person']);
});

test('the proof of services says which examples come from the publication and which are the site\'s own', () => {
  assert.deepEqual(DOCS.services_proof.src, ['seminar_person']);
  assert.equal(DOCS.services_proof.note, 'За 7eminar, характер операції можна підтверджувати й нестандартними документами; тим, хто працює з іноземними клієнтами, він радить зберігати листування, інвойси й знімки екрана замовлень. Оголошення й розклад занять у публікації не названо: це наші приклади.');
});

test('the jar of a bank app is named where people look for it', () => {
  assert.match(situationById('fundraising').hint, /«банк/);
  assert.match(situationById('own').hint, /«банк/);
  assert.ok(situationById('fundraising').extra.includes('fund_statement'));
});

// Прохання перевірки: волонтер купував авто за зібрані гроші й обрав «Купівлю…», де документів про збір немає,
// а гроші зі спільної «банки» описав як власні. Підказки називають вид і напрям так, як вони звуться в сервісі.
test('a purchase paid from collected money and a jar filled by other people are sent to the kind for collections', () => {
  const purchase = situationById('purchase').tip;
  assert.match(purchase, / Якщо платите зібраними коштами \(збір, «банка»\), оберіть «Збір коштів» і напрям «Списання»: там документи про збір і про витрати\.$/);
  // Попередня порада про гроші, внесені перед угодою, лишилася першою.
  assert.match(purchase, /^Якщо перед угодою ви вносили на рахунок готівку/);
  assert.equal(situationById('own').tip, 'Якщо «банку» поповнювали інші люди, це збір, а не власні кошти: оберіть «Збір коштів».');
  // Вид справді так зветься і має окремий перелік документів для оплат.
  const fundraising = situationById('fundraising');
  assert.equal(fundraising.title, 'Збір коштів');
  assert.deepEqual(fundraising.out.main, ['fund_report', 'fund_post']);
});

test('a collection can be confirmed by a letter of the one who received the help', () => {
  assert.ok(situationById('fundraising').extra.includes('fund_request'));
  assert.ok(DOCS.fund_request.variants.includes('Копія запиту від військової частини'));
  assert.ok(DOCS.fund_report.variants.includes('Акт приймання-передачі закупленого'));
});

test('the income of a husband or a wife can be shown where the money belongs to the family', () => {
  assert.ok(situationById('own').extra.includes('family_income'));
  assert.ok(situationById('purchase').extra.includes('family_income'));
  // Назву обирає людина: чоловік чи дружина, довідка чи декларація.
  assert.equal(DOCS.family_income.attach, '');
  assert.ok(DOCS.family_income.variants.length >= 2);
});

test('an entrepreneur who sells to people can show receipts instead of contracts and invoices', () => {
  assert.ok(situationById('fop_clients').extra.includes('fop_receipts'));
  assert.ok(situationById('fop_new').extra.includes('fop_receipts'));
  assert.match(DOCS.fop_receipts.title, /чеки/i);
});

test('a rule of one bank is shown as an example, and the reader is sent to the own bank', () => {
  const texts = [
    ...Object.values(DOCS).flatMap((doc) => [doc.where, doc.note || '']),
    ...SITUATIONS.flatMap((s) => [...(s.facts || []).map((fact) => fact.text), s.tip || '', s.honest || '', ...(s.avoid || [])]),
    ...Object.values(KIND_TEXT).flatMap((kind) => [kind.text, ...kind.steps]),
  ];
  const withBank = texts.filter((text) => /ПриватБанк/.test(text));
  assert.ok(withBank.length >= 4);
  for (const text of withBank) assert.match(text, /свого банку|у своєму банку|своєму банку|ваш банк/i, text);
});

test('the text about a limit tells an entrepreneur about the limits for new sole proprietors', () => {
  const said = [KIND_TEXT.limit.text, ...KIND_TEXT.limit.steps].join(' ');
  assert.match(said, /новостворених ФОП/);
  assert.match(said, /400 тисяч гривень на місяць для першої групи/);
  assert.match(said, /1 мільйона для другої та третьої/);
  assert.ok(KIND_TEXT.limit.src.includes('dtkt_limits_nov'));
});

// Готові речення для поля «Що ще варто знати банку». Обидва просили клієнти під час перевірки:
// прохання зняти обмеження й пояснення, чому в продавця немає накладних.
test('ready phrases fit the case: anyone may ask to lift the restriction, a seller explains why there are no invoices', () => {
  const ids = (c) => phrasesFor(c).map((phrase) => phrase.id);
  assert.deepEqual(ids(emptyCase()), ['unblock']);
  // Знахідка перевірки: прохання зняти обмеження сервіс пропонував і тоді, коли банк лише попереджав.
  // Якщо текст банку є і про обмеження чи ліміт у ньому не сказано, фрази немає; без тексту сервіс цього не знає.
  const asked = (text) => ({ ...emptyCase(), request: { ...emptyCase().request, text } });
  assert.deepEqual(ids(asked('Просимо надати документи про джерела походження коштів. У разі ненадання банк може обмежити операції.')), []);
  assert.deepEqual(ids(asked('Операції за вашим рахунком обмежено. Просимо надати документи про джерела походження коштів.')), ['unblock']);
  assert.deepEqual(ids(asked('Для вашої картки встановлено ліміт на перекази. Надайте документи про доходи.')), ['unblock']);
  assert.deepEqual(ids(asked('   ')), ['unblock']);
  const fop = { ...emptyCase(), who: 'fop' };
  assert.deepEqual(ids(fop), ['unblock']);
  assert.deepEqual(ids({ ...fop, ops: [newOp('fop_clients')] }), ['unblock', 'retail']);
  assert.deepEqual(ids({ ...fop, ops: [newOp('fop_new')] }), ['unblock', 'retail']);
  assert.deepEqual(ids({ ...fop, ops: [newOp('fop_abroad')] }), ['unblock']);
  // На особистому рахунку про покупців і накладні не йдеться.
  assert.deepEqual(ids({ ...emptyCase(), ops: [newOp('services')] }), ['unblock']);
  assert.deepEqual(ids({ ...emptyCase(), ops: [newOp('fop_clients')] }), ['unblock']);

  const byId = Object.fromEntries(PHRASES.map((phrase) => [phrase.id, phrase]));
  assert.equal(byId.unblock.text, 'Прошу врахувати надані пояснення й документи та зняти обмеження з мого рахунку.');
  assert.match(byId.retail.text, /накладних/);
  // Чеки є лише в тих, хто користується реєстратором: вигадувати їх за людину сервіс не буде.
  assert.match(byId.retail.text, /Оплати підтверджує виписка з рахунку\.$/);
  assert.doesNotMatch(byId.retail.text, /чеки/);
  for (const phrase of PHRASES) {
    assert.ok(phrase.label.length > 5 && phrase.label.length <= 40, `label of ${phrase.id}`);
    assert.match(phrase.text, /\.$/, `text of ${phrase.id}`);
    assert.equal(phrase.text.includes('\n'), false, `one line in ${phrase.id}`);
    // Готове речення говорить від імені людини про неї саму й не посилається на норми, яких сервіс не перевіряв.
    assert.equal(/закон|постанов|кодекс|зобов’язан/i.test(phrase.text), false, `no legal claims in ${phrase.id}`);
  }
});

// Знахідка перевірки: банк, названий у тексті запиту, доводилося вписувати в конструкторі ще раз.
test('the bank is suggested from the words of its own message', () => {
  assert.deepEqual(banksInText('Шановний клієнте! АТ КБ «ПриватБанк» просить надати документи. Відповідь надішліть у Приват24.'), ['АТ КБ «ПриватБанк»']);
  assert.deepEqual(banksInText('monobank | Universal Bank просить підтвердити джерела походження коштів'), ['АТ «Універсал Банк» (monobank)']);
  assert.deepEqual(banksInText('АТ «УНІВЕРСАЛ БАНК» повідомляє про ліміт'), ['АТ «Універсал Банк» (monobank)']);
  // Кілька банків у тексті: сервіс не вгадує, якому з них людина відповідає, а показує всі в порядку переліку.
  assert.deepEqual(
    banksInText('Просимо пояснити перекази з вашого рахунку в Ощадбанку на картку ПриватБанку.'),
    ['АТ КБ «ПриватБанк»', 'АТ «Ощадбанк»'],
  );
  // Слова, що лише схожі на назву банку, підказки не дають.
  assert.deepEqual(banksInText('Ви приватний підприємець? Надайте дані про ощадний рахунок, універсальну картку і кредит.'), []);
  assert.deepEqual(banksInText('Послуга «Приват банкінг» для клієнтів Альфа-Банку та банків південного регіону.'), []);
  // Назви у відмінках і без лапок теж впізнаються.
  assert.deepEqual(banksInText('Рахунок відкрито в ПУМБі, картка А-Банку, депозит у банку «Південний».'), ['АТ «ПУМБ»', 'АТ «А-Банк»', 'АБ «Південний»']);
  assert.deepEqual(banksInText('Банк Південний повідомляє'), ['АБ «Південний»']);
  assert.deepEqual(banksInText(''), []);
  assert.deepEqual(banksInText(null), []);
  // Кожен банк із переліку впізнається за власною назвою, і підказка завжди є назвою з переліку.
  for (const bank of BANKS) {
    assert.deepEqual(banksInText(`Вас вітає ${bank}. Просимо надати документи.`), [bank], bank);
  }
});

test('an operation of 400 thousand is called a threshold one only together with the signs the law names', () => {
  const facts = situationById('own').facts;
  // Сума сама не робить операцію пороговою: і публікація, і лист регулятора називають дві умови разом.
  assert.equal(facts[0].text, 'Пороговою закон називає операцію на 400 тисяч гривень і більше, яка до того ж має хоча б одну з визначених ним ознак. Проте банк може перевірити й менші суми, а кілька невеликих переказів розглянути разом.');
  assert.equal(facts[0].src, 'finance_income');
  const fromRegulator = facts.find((fact) => fact.src === 'nbu_threshold');
  assert.ok(fromRegulator);
  assert.match(fromRegulator.text, /дорівнює чи перевищує 400 тисяч гривень/);
  assert.match(fromRegulator.text, /має одну або більше ознак/);
  assert.match(fromRegulator.text, /пов’язан/);
  for (const fact of facts) assert.equal(/є пороговою, але/.test(fact.text), false, fact.text);
});

test('payments for services rest on publications, not on a forum post', () => {
  assert.deepEqual(situationById('services').src, ['seminar_person', 'finance_income', 'dtkt_fop']);
});

test('the signs of hidden business are given as a draft of the regulator, not as a rule in force', () => {
  const sale = situationById('sale_items');
  const fact = sale.facts.find((item) => item.src === 'dtkt_signs');
  assert.ok(fact);
  assert.match(fact.text, /проєкт/);
  assert.match(fact.text, /липні 2026 року/);
  assert.match(fact.text, /прихован\S+ підприємницьк\S+ діяльн\S+/);
  // Чи ухвалено постанову, на прочитаній сторінці не сказано, і сайт цього не приховує.
  assert.match(fact.text, /Чи ухвалено/);
});

test('after a refusal the next steps are a written complaint to the bank, then the regulator and the court, as the cited page says', () => {
  const termination = KIND_TEXT.termination;
  assert.ok(termination.steps.includes('Якщо вважаєте рішення безпідставним, подайте до банку письмову скаргу. Наступними кроками можуть бути звернення до Національного банку і позов до суду.'));
  assert.deepEqual(termination.src, ['pb_refusal', 'dtkt_court', 'finance_tips']);
  assert.equal(termination.steps.join(' ').includes('керівництву банку'), false);
});

// Знахідка перевірки: у «Власних коштах підприємця» головними стояли декларація і квитанції про податки, і коли людина
// поповнює рахунок власними грошима, і коли новий підприємець, який декларації ще не подавав, переказує дохід собі.
test('own funds of an entrepreneur ask for different documents when money comes in and when it goes out', () => {
  const s = situationById('fop_own');
  assert.deepEqual(docLists(s, 'in'), { main: ['personal_statement'], extra: ['savings_origin', 'fop_statement'] });
  assert.deepEqual(docLists(s, 'out'), { main: ['fop_statement'], extra: ['fop_taxes', 'fop_declaration'] });
  // Особиста картка буває в тому самому банку, тож слів «в іншому банку» тут немає.
  assert.equal(allDocIds(s).includes('other_bank'), false);
  assert.equal(DOCS.personal_statement.title, 'Виписка з особистого рахунку чи картки, з якої надійшли кошти');
  assert.equal(DOCS.personal_statement.attach, 'Виписка з особистого рахунку за період');
  assert.equal(/іншому банку/.test(DOCS.personal_statement.title + DOCS.personal_statement.where), false);
  // Хто щойно зареєстрував ФОП, декларації ще не має: перелік каже про це прямо.
  assert.match(DOCS.fop_declaration.note, /першої декларації ще не подавали/);
  assert.deepEqual(allDocIds(s), ['personal_statement', 'savings_origin', 'fop_statement', 'fop_taxes', 'fop_declaration']);
  assert.equal(noteHint(s, 'in'), 'Наприклад: поповнення рахунку ФОП власними коштами з моєї особистої картки');
  assert.equal(noteHint(s, 'out'), 'Наприклад: переказ власного доходу після сплати єдиного податку');
});

test('a situation without documents of its own for outgoing operations gives the same lists both ways', () => {
  const s = situationById('family');
  assert.deepEqual(docLists(s, 'out'), docLists(s, 'in'));
  assert.deepEqual(docLists(s, 'in'), { main: s.main, extra: s.extra });
  assert.deepEqual(allDocIds(s), [...s.main, ...s.extra]);
  assert.equal(letterLabel(s, 'out'), s.letterLabel);
});

// Знахідка перевірки: волонтер, який купує на зібрані гроші, не знаходив своєї ситуації. Витрати зі збору описує той самий «Збір коштів».
test('spending the collected money is a part of the collection with its own documents and its own name in the letter', () => {
  const s = situationById('fundraising');
  assert.deepEqual(docLists(s, 'in'), { main: ['fund_post', 'fund_report'], extra: ['fund_statement', 'fund_request', 'fund_list', 'volunteer_doc'] });
  assert.deepEqual(docLists(s, 'out'), { main: ['fund_report', 'fund_post'], extra: ['fund_request', 'fund_statement', 'volunteer_doc'] });
  assert.equal(letterLabel(s, 'in'), 'збір коштів');
  assert.equal(letterLabel(s, 'out'), 'витрати зібраних коштів за метою збору');
  assert.match(s.hint, /оплата з зібраних коштів/);
  assert.equal(noteHint(s, 'in'), s.noteHint);
  assert.equal(noteHint(s, 'out'), 'Наприклад: оплата магазину за подарунок учителю з коштів, зібраних батьками 7-Б класу');
  // «Батьківський комітет» пасує шкільному збору, а не збору для військових: назва джерела списку загальна.
  assert.doesNotMatch(DOCS.fund_list.where, /Батьківський комітет/);
});

// Сторінка ситуації та розбір запиту показують переліки так, як їх бачить людина в конструкторі.
test('the lists of documents are shown by direction, and the documents about the source of the money stand apart', () => {
  assert.deepEqual(docSections(situationById('family')), [{ label: '', main: ['kinship', 'sender_receipt', 'donor_income'], source: [], extra: ['gift_contract'] }]);
  assert.deepEqual(docSections(situationById('fop_own')), [
    { label: 'Коли ви поповнюєте рахунок ФОП своїми грошима', main: ['personal_statement'], source: [], extra: ['savings_origin', 'fop_statement'] },
    { label: 'Коли ви переказуєте гроші з рахунку ФОП собі', main: ['fop_statement'], source: [], extra: ['fop_taxes', 'fop_declaration'] },
  ]);
  const purchase = situationById('purchase');
  assert.deepEqual(docSections(purchase), [{ label: '', main: ['purchase_contract'], source: purchase.source.ids, extra: [] }]);
  // Знахідка другої повторної перевірки: «підтверджує будь-який із цих документів» було сильніше за джерела.
  // Виписка з іншого банку показує рух грошей, вклад у переліку ПриватБанку названо з умовою, розписка є слабким доказом.
  assert.equal(purchase.source.lead, 'Джерело коштів підтверджують документи про те, звідки гроші взялися спочатку. Візьміть ті, що відповідають вашому випадку:');
  assert.equal(purchase.source.pick, 'Джерело коштів підтверджують документи з позначкою «джерело коштів». Позначте ті, що у вас є: усі одразу не потрібні. Самої виписки з іншого банку, документів про вклад чи розписки може не вистачити: додайте до них документ про те, звідки ці гроші взялися.');
  assert.deepEqual(purchase.source.thin, ['other_bank', 'deposit_docs', 'loan_paper']);
  for (const id of purchase.source.thin) assert.ok(purchase.source.ids.includes(id), id);
  assert.equal(/будь-як/.test(`${purchase.source.lead} ${purchase.source.pick} ${purchase.source.where}`), false);
  const fund = docSections(situationById('fundraising'));
  assert.deepEqual(fund.map((section) => section.label), ['Для внесків, що надійшли на рахунок', 'Для оплат із зібраних коштів']);
});

// ---------- Уточнення за сторінками, перечитаними 02.12.2026 ----------

test('the text about a limit says which transfers it covers and whose rule it is', () => {
  const text = KIND_TEXT.limit.text;
  assert.match(text, /переказів між фізичними особами/);
  assert.match(text, /100 тисяч гривень на місяць для клієнтів із низьким і середнім ризиком/);
  assert.match(text, /50 тисяч для клієнтів із високим ризиком/);
  assert.match(text, /меморандум/);
  assert.match(text, /не закон/);
  assert.match(text, /підтвердьте доходи документами/);
  // Про перекази за реквізитами рахунку прочитані сторінки кажуть по-різному, тому текст відсилає до свого банку.
  assert.match(text, /прочитані сторінки кажуть по-різному: уточніть у своєму банку/);
});

test('the memorandum on limits is joined by banks and some other financial institutions, and each term for a new entrepreneur has its own page', () => {
  const facts = situationById('fop_new').facts;
  const memo = facts.find((fact) => /меморандум/.test(fact.text));
  assert.match(memo.text, /приєдналися банки й деякі небанківські фінансові установи/);
  assert.equal(memo.src, 'dtkt_limits_nov');
  const six = facts.find((fact) => /до шести місяців/.test(fact.text));
  assert.ok(six);
  assert.equal(six.src, 'dtkt_limits_nov');
  const range = facts.find((fact) => /від 6 до 12 місяців/.test(fact.text));
  assert.equal(range.src, 'seminar_limits_nov');
  assert.doesNotMatch(range.text, /одні публікації/);
});

test('receipts and loan agreements are described the way the read page puts it: they are not on the list', () => {
  const dont = DONTS.find((item) => /заднім числом/.test(item.text));
  assert.doesNotMatch(dont.text, /неохоче/);
  // Друга повторна перевірка: у публікації сказано саме про папери «у простій письмовій формі», і сайт це повторює.
  assert.match(dont.text, /розписок і договорів позики у простій письмовій формі немає в переліку/);
  assert.doesNotMatch(DOCS.loan_paper.note, /неохоче/);
  assert.equal(DOCS.loan_paper.note, 'Слабкий доказ: розписок і договорів позики у простій письмовій формі немає в переліку документів, якими, за 7eminar, підтверджують походження коштів. Складати їх заднім числом не можна.');
  assert.equal(DOCS.loan_paper.weak, true);
});

test('documents are tied to the pages that really name them', () => {
  // Про листування й знімки замовлень пише 7eminar; у статті про лист регулятора таких документів немає.
  assert.deepEqual(DOCS.services_proof.src, ['seminar_person']);
  // Свідоцтва про народження і шлюб як підтвердження родинного зв'язку називає стаття про перекази між родичами.
  assert.ok(DOCS.kinship.src.includes('dtkt_relatives'));
  // Чи дає банк виписку саме за «банкою», ми не перевіряли: текст цього не обіцяє.
  assert.match(DOCS.fund_statement.where, /ваш банк/);
});

// Перелік ПриватБанку перечитано 03.12.2026: вклад і подарунок названо в ньому з умовами, і сайт каже про них там,
// де людина позначає ці документи.
test('the documents about a deposit and a gift carry the conditions of the list of PrivatBank', () => {
  assert.equal(DOCS.deposit_docs.note, 'У переліку ПриватБанку документи про депозит названо з двома умовами: первинне походження цих коштів підтверджено, а зняли їх не пізніше ніж за 30 днів до операції. Додайте й документ про те, звідки гроші на вклад; вимоги свого банку уточніть у нього.');
  assert.ok(DOCS.deposit_docs.src.includes('pb_list'));
  assert.equal(DOCS.gift_contract.note, 'У переліку ПриватБанку сказано, що банк може додатково перевірити походження коштів у дарувальника. Якщо можете, додайте документ про його доходи; вимоги свого банку уточніть у нього.');
  assert.ok(DOCS.gift_contract.src.includes('pb_list'));
});

// Знахідка другої повторної перевірки: людина розміщує вклад (списання власних коштів), а сервіс пропонував їй
// «виписку про повернення вкладу» і «виписки про зняття готівки, яку ви тепер вносите». У полі «Отримувач»
// вона написала, звідки гроші, бо для надходження це поле так і зветься.
test('own funds that leave the account have documents and hints of their own', () => {
  const own = situationById('own');
  assert.deepEqual(docLists(own, 'in'), { main: ['other_bank', 'savings_origin'], extra: ['cash_history', 'deposit_docs', 'family_income'] });
  assert.deepEqual(docLists(own, 'out'), { main: ['savings_origin'], extra: ['deposit_contract', 'other_bank', 'family_income'] });
  assert.equal(own.inLabel, 'Коли гроші надходять на рахунок');
  assert.equal(own.out.label, 'Коли ви переказуєте гроші з рахунку: на свій рахунок в іншому банку чи на вклад');
  assert.deepEqual(docSections(own).map((section) => section.label), [own.inLabel, own.out.label]);
  assert.equal(DOCS.deposit_contract.title, 'Депозитний договір, за яким розміщено вклад');
  assert.equal(DOCS.deposit_contract.attach, 'Копія депозитного договору');
  assert.equal(DOCS.deposit_contract.where, 'Банк, у якому відкрито вклад.');
  assert.equal(letterLabel(own, 'in'), 'власні кошти та заощадження');
  assert.equal(letterLabel(own, 'out'), 'переказ власних коштів');
  assert.equal(noteHint(own, 'in'), 'Наприклад: переказ власних коштів із мого рахунку в іншому банку');
  assert.equal(noteHint(own, 'out'), 'Наприклад: розміщення вкладу за депозитним договором від 01.12.2026, кошти з власних заощаджень');
  assert.match(own.hint, /розміщення вкладу/);
  // Поле «Отримувач» у списанні: куди пішли гроші. Звідки вони взялися, людина пише в описі.
  assert.equal(partyHint(own, 'out'), 'Куди пішли гроші: наприклад, «мій рахунок в іншому банку» або «вклад у цьому банку». Звідки вони взялися, напишіть у полі «Суть операції».');
  assert.equal(partyHint(own, 'in'), '');
  // Підказка, яка не залежить від напрямку, лишається для обох.
  const advocate = situationById('advocate');
  assert.match(partyHint(advocate, 'in'), /можна не називати/);
  assert.equal(partyHint(situationById('family'), 'out'), '');
});

// Третя повторна перевірка: на сторінці ПриватБанку про ліміти є розділ про документи волонтера, де названо
// листи від військових частин і фондів та посилання на публікації. Сторінку перечитано 07.12.2026.
test('the announcement and the letter from the recipient of a fundraiser cite the bank page that names them', () => {
  for (const id of ['fund_post', 'fund_request']) {
    assert.deepEqual(DOCS[id].src, ['pb_limits'], id);
    assert.match(DOCS[id].note, /волонтерськ/, id);
  }
});
