// Розділи «Для кого»: кожній групі клієнтів своя сторінка з фактами, документами й чесними межами.
// Перевіряємо головне правило сайту: кожен факт спирається на сторінку, яку справді відкрили й прочитали.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { AUDIENCES, AUDIENCE_GROUPS, audiencePath, audiencesFor, audiencePages } from '../src/pages/audiences.mjs';
import { SITUATION_PAGES } from '../src/pages/situation-pages.mjs';
import { exampleOp } from '../src/pages/content.mjs';
import { docsForOp } from '../src/js/checklist.js';
import { opStatement } from '../src/js/letter.js';
import { SOURCES } from '../src/js/sources.js';
import { DOCS, TOPIC_TEXT, situationById } from '../src/js/kb.js';

const byId = (id) => AUDIENCES.find((audience) => audience.id === id);
const words = (text) => text.trim().split(/\s+/).length;
const shown = (html) => html.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ');

test('the site speaks to nine groups of clients, each at its own address', () => {
  assert.deepEqual(AUDIENCES.map((audience) => audience.slug), [
    'fop', 'it-i-fryilans', 'advokaty-i-yurysty',
    'kupivlia-zhytla', 'prodazh-maina', 'deklaratsiia-pro-dokhody',
    'perekazy-vid-ridnykh', 'derzhsluzhbovtsi', 'volontery',
  ]);
  assert.equal(new Set(AUDIENCES.map((audience) => audience.id)).size, 9);
  assert.equal(audiencePath(byId('officials')), 'dlia-koho/derzhsluzhbovtsi/');
  // Групи зібрано по три, щоб на сторінці «Для кого» їх було легко охопити поглядом.
  assert.deepEqual(AUDIENCE_GROUPS.map((group) => group.id), ['self', 'deal', 'people']);
  for (const group of AUDIENCE_GROUPS) {
    assert.equal(AUDIENCES.filter((audience) => audience.group === group.id).length, 3, group.id);
    assert.ok(group.title.length > 5);
  }
  for (const audience of AUDIENCES) {
    for (const key of ['title', 'hint', 'h1', 'description', 'lead']) assert.ok(audience[key] && audience[key].length > 10, `${audience.id}.${key}`);
    assert.ok(audience.description.length <= 200, `${audience.id}: the description is too long for a search snippet`);
  }
});

test('every fact for a group cites a page that was opened and read', () => {
  for (const audience of AUDIENCES) {
    assert.ok(audience.facts.length >= 3, `${audience.id} has too few facts`);
    for (const fact of audience.facts) {
      assert.ok(SOURCES[fact.src], `${audience.id}: unknown source ${fact.src}`);
      assert.match(SOURCES[fact.src].checked, /^\d{2}\.\d{2}\.\d{4}$/);
      assert.match(fact.text, /[.»]$/, `${audience.id}: «${fact.text}» is not a finished sentence`);
    }
  }
});

test('a direct quote is shorter than fifteen words and stands in quotation marks', () => {
  const quotes = AUDIENCES.flatMap((audience) => audience.facts.filter((fact) => fact.quote));
  assert.ok(quotes.length >= 2);
  for (const fact of quotes) {
    assert.ok(words(fact.quote) < 15, `too long: ${fact.quote}`);
    assert.ok(fact.text.includes(`«${fact.quote}»`), `the quote is not shown as a quote: ${fact.quote}`);
  }
});

test('documents and situations named for a group exist, and every situation has its own page', () => {
  for (const audience of AUDIENCES) {
    assert.ok(audience.docs.main.length >= 2, `${audience.id} names too few documents`);
    const docs = [...audience.docs.main, ...audience.docs.extra];
    assert.equal(new Set(docs).size, docs.length, `${audience.id} repeats a document`);
    for (const id of docs) assert.ok(DOCS[id], `${audience.id}: unknown document ${id}`);
    assert.ok(audience.situations.length >= 2, `${audience.id} leads to too few situations`);
    for (const id of audience.situations) {
      const situation = situationById(id);
      assert.ok(situation && situation.supported !== false, `${audience.id}: situation ${id}`);
      assert.ok(SITUATION_PAGES[id], `${audience.id}: situation ${id} has no page`);
    }
  }
});

test('every group is told what the service helps with, what it does not do and what could not be checked', () => {
  for (const audience of AUDIENCES) {
    assert.ok(audience.mistakes.length >= 3, `${audience.id}: mistakes`);
    assert.ok(audience.help.length >= 2, `${audience.id}: help`);
    assert.ok(audience.limits.length >= 2, `${audience.id}: limits`);
    assert.ok(audience.unknown.length >= 1, `${audience.id}: unknown`);
    for (const line of [...audience.mistakes, ...audience.help, ...audience.limits, ...audience.unknown]) {
      assert.match(line, /\.$/, `${audience.id}: «${line}»`);
    }
    for (const line of audience.limits) assert.match(line, /^Не /, `${audience.id}: a limit must start with what the service does not do`);
  }
});

test('no page promises a result, speed or savings the service cannot answer for', () => {
  for (const page of audiencePages()) {
    // Назви чужих публікацій у переліку джерел не є словами сервісу (стаття закону так і зветься: «Гарантії адвокатської діяльності»),
    // тому перевіряємо текст сторінки до цього переліку.
    const text = shown(page.body.split('<h2>Джерела</h2>')[0]);
    assert.equal(/гарант|100\s?%|обов’язково зніме|точно розблок|без ризику/i.test(text), false, page.path);
  }
});

test('the page for officials keeps the nuances of the regulator letter', () => {
  const officials = byId('officials');
  const facts = officials.facts.map((fact) => fact.text).join(' ');
  // Дату й номер листа називає публікація: у самому тексті листа їх немає.
  const dated = officials.facts.find((fact) => /листом від 14\.04\.2026 № 25-0010\/33646/.test(fact.text));
  assert.ok(dated);
  assert.equal(dated.src, 'dtkt_pep');
  // Умови наведено за самим листом: три водночас, а всередині третьої стоїть «або».
  const conditions = officials.facts.find((fact) => /одночасно виконано три умови/.test(fact.text));
  assert.ok(conditions);
  assert.equal(conditions.src, 'nbu_pep');
  assert.match(conditions.text, /може не вживати заходів з установлення джерел статків і джерела коштів/);
  assert.match(conditions.text, /ризик ділових відносин низький/);
  assert.match(conditions.text, /підозри у відмиванні коштів чи фінансуванні тероризму немає/);
  assert.match(conditions.text, /переважно для отримання й використання зарплати та соціальних виплат або обсяг операцій за всіма рахунками особи в банку не перевищує 400 тисяч гривень \(в еквіваленті\) на місяць/);
  // Лист дає банку право, а не обов'язок: сторінка каже це прямо, щоб людина не вимагала від банку зайвого.
  assert.match(conditions.text, /Це право банку, а не його обов’язок/);
  // Правило дванадцяти місяців має умови: низький ризик операцій за цей час і жодних ознак властивих таким особам ризиків.
  const after = officials.facts.find((fact) => /понад дванадцять місяців/.test(fact.text));
  assert.ok(after);
  assert.equal(after.src, 'nbu_pep');
  assert.match(after.text, /щонайменше дванадцять місяців/);
  assert.match(after.text, /становили низький ризик/);
  assert.match(after.text, /дозвіл керівника/);
  assert.match(after.text, /членів сім’ї та пов’язаних осіб/);
  // Що саме лист називає невідповідним підходу, сказано його словами, а не словами переказу.
  const approach = officials.facts.find((fact) => /не відповідає ризик-орієнтованому підходу/.test(fact.text));
  assert.ok(approach);
  assert.equal(approach.src, 'nbu_pep');
  assert.match(approach.text, /усім без винятку/);
  assert.match(approach.text, /безпідставну відмову/);
  assert.ok(officials.facts.some((fact) => fact.src === 'nbu_pep' && /обов’язковими для врахування банками/.test(fact.text)));
  const unknown = officials.unknown.join(' ');
  // Лист тепер прочитано: сторінка більше не каже, що його не вдалося відкрити, і не посилається на неточний переказ.
  assert.equal(/відкрити не вдалося/.test(unknown), false);
  assert.equal(/Mind\.ua/.test(unknown), false);
  assert.match(unknown, /У тексті листа немає ні дати, ні номера/);
  assert.match(unknown, /якщо банк усе ж відмовив/);
  assert.match(unknown, /НАЗК/);
  assert.ok(officials.limits.includes('Не визначає, чи належите ви до політично значущих осіб.'));
  assert.deepEqual([...new Set(officials.facts.map((fact) => fact.src))].sort(), ['dtkt_pep', 'finance_income', 'minfin_pep', 'nazk_order', 'nbu_pep', 'pb_list'].sort());
  assert.equal(officials.src, undefined);
});

// Знахідка другої повторної перевірки: сторінка радила додати декларацію НАЗК і не казала, де декларант її бачить.
test('the page for officials says where a declarant sees the filed declaration, by the order of NAZK', () => {
  const officials = byId('officials');
  const fact = officials.facts.find((item) => item.src === 'nazk_order');
  assert.equal(fact.text, 'За порядком Національного агентства з питань запобігання корупції декларант може переглядати подані ним документи у своєму персональному електронному кабінеті Єдиного державного реєстру декларацій. Публічна частина Реєстру, за тим самим порядком, дає змогу шукати, переглядати, копіювати, роздруковувати й завантажувати документи.');
  // Чого ми не читали, сказано прямо.
  assert.ok(officials.unknown.includes('Порядок про Реєстр декларацій прочитано в копії на сайті НАЗК зі змінами від 11.11.2022. Пізніших змін, адреси Реєстру й того, чи відкрита зараз його публічна частина, ми не перевіряли.'));
  // Тема розбору веде саме на цю сторінку.
  assert.equal(TOPIC_TEXT.pep.page.path, audiencePath(officials));
});

// Прохання перевірки: публічний службовець хоче додати декларацію, подану до НАЗК, і шукає, де це зробити.
test('the page for officials says where the declaration filed to NAZK can be added', () => {
  const officials = byId('officials');
  const line = officials.help.find((item) => /НАЗК/.test(item));
  assert.equal(line, 'Декларацію, подану до НАЗК, можна додати власним рядком: на кроці «Документи» під кожною операцією є поле «Інші документи, яких немає в переліку», і лист назве її серед додатків.');
  // Поле на сторінці сервісу зветься саме так, і крок теж.
  const builder = fs.readFileSync(new URL('../src/js/ui/builder.js', import.meta.url), 'utf8');
  assert.ok(builder.includes("label: 'Інші документи, яких немає в переліку'"));
  assert.ok(builder.includes("{ key: 'dokumenty', label: 'Документи'"));
  assert.equal(/приймає|прийме|достатньо/.test(line), false);
});

// Знахідка другої повторної перевірки: сторінка казала, що про декларацію НАЗК на прочитаних сторінках не сказано,
// а перелік ПриватБанку, на який сайт посилається, називає її прямо. Сторінка каже те, що є в переліку, і не більше:
// це перелік одного банку, він сам називає себе невичерпним, а про інші банки сторінка нічого не стверджує.
test('the page for officials tells what the list of PrivatBank says about the declaration filed to NAZK', () => {
  const officials = byId('officials');
  const fact = officials.facts.find((item) => /НАЗК/.test(item.text));
  assert.deepEqual(fact, {
    text: 'ПриватБанк у своєму переліку документів, що підтверджують джерела походження коштів, для державних службовців і посадовців називає е-декларацію НАЗК за останній рік. Перелік, за його ж словами, не є вичерпним: за потреби банк може попросити додаткові документи.',
    src: 'pb_list',
  });
  const unknown = officials.unknown.filter((item) => /НАЗК/.test(item));
  assert.deepEqual(unknown, [
    'Декларацію, подану до НАЗК, серед прочитаних сторінок називає лише перелік ПриватБанку. У листі Національного банку про неї немає ні слова, і чи приймає її ваш банк, ми не перевіряли: уточніть у нього.',
    'Порядок про Реєстр декларацій прочитано в копії на сайті НАЗК зі змінами від 11.11.2022. Пізніших змін, адреси Реєстру й того, чи відкрита зараз його публічна частина, ми не перевіряли.',
  ]);
  assert.equal(officials.unknown.some((item) => /на прочитаних сторінках не сказано/.test(item) && /НАЗК/.test(item)), false);
});

test('the page for advocates says whose position it repeats and how the law was checked', () => {
  const advocates = byId('advocates');
  const sources = advocates.facts.map((fact) => fact.src);
  for (const id of ['rau_64', 'law_adv_22', 'law_adv_23', 'dtkt_adv_monitoring', 'dtkt_adv_bank', 'liga_rau']) assert.ok(sources.includes(id), id);
  const facts = advocates.facts.map((fact) => fact.text).join(' ');
  // Закон сам робить виняток для відомостей, які подають органу фінансового моніторингу: про нього сказано прямо.
  assert.match(facts, /не є порушенням адвокатської таємниці/);
  assert.match(facts, /стосується доступу детективів Бюро економічної безпеки, а не банків/);
  const unknown = advocates.unknown.join(' ');
  assert.match(unknown, /позицією адвокатського самоврядування/);
  assert.match(unknown, /неофіційною копією/);
  assert.match(unknown, /№ 361-IX/);
  // Де звірити чинну редакцію, сказано словами: офіційної сторінки сервіс сам не відкривав, тому посилання на неї немає.
  assert.match(unknown, /на сайті Верховної Ради \(zakon\.rada\.gov\.ua\), закон № 5076-VI/);
  assert.match(unknown, /сайт не дозволяє автоматичного читання/);
  // Лист-повідомлення посилається на статті 21–23, тож і сторінка каже, що саме забороняє стаття 21.
  const article21 = advocates.facts.find((fact) => fact.src === 'law_adv_21');
  assert.ok(article21);
  assert.match(article21.text, /Стаття 21 .*без згоди клієнта розголошувати відомості, що становлять адвокатську таємницю/);
  // Де взяти повідомлення про таємницю і до якого пакета воно входить, сказано ще до конструктора.
  assert.match(advocates.help.join(' '), /«Повідомлення про адвокатську таємницю»[^.]*\. Воно входить до розширеного пакета/);
  assert.match(advocates.help.join(' '), /У самому листі-поясненні можна позначити речення про те, що договори з клієнтами й акти ви не додаєте/);
  // Тим, хто готує відповіді для клієнтів, пояснено, як не змішати справи.
  const forClients = advocates.sections.find((section) => /для клієнта/.test(section.title));
  assert.ok(forClients);
  // Кнопка є внизу кожного екрана сервісу, і сторінка називає її так, як вона підписана.
  assert.match(forClients.items.join(' '), /натисніть «Стерти дані й почати нову справу» внизу будь-якого екрана сервісу/);
  assert.equal(forClients.items.join(' ').includes('Стерти мої дані'), false);
  assert.match(forClients.items.join(' '), /Окремого тарифу для фахівців немає/);
});

test('the page for buyers does not say whose money the notary checks, because the ministry does not', () => {
  const buyers = byId('buyers');
  for (const fact of buyers.facts.filter((item) => item.src === 'dtkt_notary')) {
    assert.equal(/покупц/.test(fact.text), false, fact.text);
  }
  assert.match(buyers.unknown.join(' '), /Чиї саме кошти перевіряє нотаріус/);
  const facts = buyers.facts.map((fact) => fact.text).join(' ');
  assert.match(facts, /50 тисяч гривень за одним договором/);
  assert.match(facts, /заблокувати платіж, відмовити в обслуговуванні й передати відомості до Держфінмоніторингу/);
});

test('the page about the tax declaration promises no filing and no tax advice', () => {
  const filers = byId('declaration');
  assert.equal(filers.limits[0], 'Не заповнює й не подає декларацію: це робите ви в Електронному кабінеті чи застосунку податкової.');
  assert.match(filers.limits.join(' '), /Не розраховує податки/);
  assert.match(filers.unknown.join(' '), /2027/);
  const facts = filers.facts.map((fact) => fact.text).join(' ');
  assert.match(facts, /до 1 травня наступного року/);
  assert.match(facts, /30 квітня 2026 року/);
  assert.match(facts, /на вихідний або святковий день/);
  // Одна сторінка називає граничною датою 1 травня, друга 30 квітня: розбіжність показано, а не згладжено.
  assert.match(filers.unknown.join(' '), /граничною датою 1 травня.*30 квітня/);
  assert.equal(/штраф/i.test(facts), false, 'penalties were not on the pages that were read');
});

test('the page about collections says that collections for the military fit too, without a word about weapons', () => {
  const volunteers = byId('volunteers');
  // Сама сторінка і все, що про неї показано в картках та в пошуку.
  const body = shown(audiencePages().find((page) => page.path === 'dlia-koho/volontery/').body);
  const text = [body, volunteers.title, volunteers.hint, volunteers.description].join(' ');
  assert.match(volunteers.hint, /потреби військових/);
  assert.match(volunteers.description, /потреби військових/);
  assert.match(body, /Збори на потреби військових сервіс описує так само/);
  assert.match(body, /Запит або лист від отримувача допомоги/);
  // Про те, що саме закуповують, сторінка не говорить.
  assert.equal(/збро|дрон|боєприпас|тепловізор/i.test(text), false);
});

test('groups are led to the situations made for them', () => {
  assert.ok(byId('relatives').situations.includes('abroad_family'));
  assert.ok(!byId('relatives').situations.includes('abroad'));
  assert.ok(byId('officials').situations.includes('inherited'));
  assert.ok(byId('it').situations.includes('fop_abroad'));
  assert.ok(byId('buyers').situations.includes('credit'));
});

test('a situation knows which groups it matters to', () => {
  assert.deepEqual(audiencesFor('purchase').map((audience) => audience.id), ['buyers']);
  assert.deepEqual(audiencesFor('advocate').map((audience) => audience.id), ['advocates', 'declaration']);
  assert.deepEqual(audiencesFor('fop_cash').map((audience) => audience.id), ['fop']);
  assert.deepEqual(audiencesFor('nope'), []);
});

test('the pages are built from the same parts: a way back, the facts with their sources, the limits and the reading dates', () => {
  const pages = audiencePages();
  assert.equal(pages.length, 10);
  const hub = pages[0];
  assert.equal(hub.path, 'dlia-koho/');
  for (const audience of AUDIENCES) {
    assert.ok(hub.body.includes(`{{link:${audiencePath(audience)}}}`), `the hub does not lead to ${audience.id}`);
    const page = pages.find((item) => item.path === audiencePath(audience));
    assert.ok(page, audience.id);
    assert.equal(page.title, audience.h1);
    assert.equal(page.description, audience.description);
    assert.ok(page.body.includes('<a href="{{link:dlia-koho/}}">Для кого</a>'));
    assert.ok(page.body.includes(`<h1>${audience.h1.replace(/&/g, '&amp;')}</h1>`));
    for (const heading of ['Що відомо з відкритих джерел', 'Які документи підготувати', 'Типові помилки', 'Як допоможе сервіс', 'Чого сервіс для вас не робить', 'Чого ми не знайшли або не змогли перевірити', 'Джерела']) {
      assert.ok(page.body.includes(`<h2>${heading}</h2>`), `${audience.id}: ${heading}`);
    }
    assert.ok(page.body.includes('{{link:rozbir/}}'));
    // Дати читання беруться з джерел самої сторінки: окремий тест збірки звіряє їх із переліком під сторінкою.
    assert.match(shown(page.body), /Сторінки перечитано \d{2}\.\d{2}\.\d{4}(?:(?:, | і )\d{2}\.\d{2}\.\d{4})*\. Вимоги банків змінюються/);
    // Кожне джерело факту є в переліку джерел унизу сторінки.
    for (const fact of audience.facts) assert.ok(page.body.includes(`href="${SOURCES[fact.src].url.replace(/&/g, '&amp;')}"`), `${audience.id}: ${fact.src}`);
    for (const id of audience.situations) assert.ok(page.body.includes(`{{link:sytuatsii/${SITUATION_PAGES[id].slug}/}}`), `${audience.id}: ${id}`);
  }
});

// Знахідка другої повторної перевірки: сторінка показує документи з порадами «де взяти», а джерел цих порад
// унизу не було. Так витяг з реєстру адвокатів спирався на статтю 17, якої в «Джерелах» сторінки не було.
test('every page for a group lists the sources of the documents it shows', () => {
  const pages = audiencePages();
  for (const audience of AUDIENCES) {
    const page = pages.find((item) => item.path === audiencePath(audience));
    for (const id of [...audience.docs.main, ...audience.docs.extra]) {
      for (const src of DOCS[id].src) assert.ok(page.body.includes(`href="${SOURCES[src].url.replace(/&/g, '&amp;')}"`), `${audience.id}: «${DOCS[id].title}» rests on ${src}`);
    }
  }
  const advocates = byId('advocates');
  assert.ok(advocates.unknown.some((item) => item.startsWith('Статті 17 і 21–23 закону про адвокатуру звірено за неофіційною копією без дати редакції')), advocates.unknown.join(' | '));
});

// Знахідка другої повторної перевірки: «найчастіше потрібні договір і документи про заощадження» суперечило
// конструктору, який просить договір і хоча б один документ про джерело коштів, у кожного свій.
test('the page for buyers asks for the contract and one document about where the money came from', () => {
  const buyers = byId('buyers');
  assert.deepEqual(buyers.docs.main, ['purchase_contract', 'savings_origin']);
  assert.deepEqual([buyers.docs.main[1], ...buyers.docs.extra], situationById('purchase').source.ids);
  const pages = audiencePages();
  const text = shown(pages.find((item) => item.path === audiencePath(buyers)).body);
  assert.match(text, /Банк чекає документів, а не усних пояснень\. Потрібні договір про покупку і хоча б один документ про те, звідки гроші\. Найчастіше це документи про доходи за роки, коли ви відкладали:/);
  assert.match(text, /Джерело коштів може бути й іншим\. Візьміть ті документи, що відповідають вашому випадку:/);
  assert.equal(/Найчастіше потрібні такі/.test(text), false);
  // Решта сторінок говорить, як і раніше.
  assert.match(shown(pages.find((item) => item.path === audiencePath(byId('fop'))).body), /Найчастіше потрібні такі:[\s\S]*Залежно від операції можуть знадобитися:/);
});

// Приклад на сторінці пише та сама функція, що й лист, тож документ без назви з нього просто зник би.
test('the example on every situation page names each document it relies on', () => {
  for (const [id, meta] of Object.entries(SITUATION_PAGES)) {
    if (situationById(id).supported === false) continue;
    const op = exampleOp(id, meta.example, '2026-11-28');
    const marked = docsForOp(op).filter((doc) => doc.mark === 'have' || doc.mark === 'will');
    assert.ok(marked.length > 0, `the example of ${id} relies on no document`);
    for (const doc of marked) assert.ok(doc.attach.trim(), `the example of ${id} marks «${doc.title}» and does not name it`);
    assert.match(opStatement(op), /Підтвердження: |Документи, які надам додатково: /, `the example of ${id} names no document`);
  }
});

test('an example in a foreign currency keeps its currency', () => {
  const op = exampleOp('abroad_family', SITUATION_PAGES.abroad_family.example, '2026-11-28');
  assert.equal(op.ccy, 'EUR');
  assert.match(opStatement(op), /надходження 800,00 EUR\. Платник: Коваленко Андрій Петрович \(син\)\./);
  assert.match(opStatement(op), /Підтвердження: копія свідоцтва про народження сина; підтвердження міжнародного переказу\./);
  // Приклад без валюти лишається гривневим.
  assert.equal(exampleOp('family', SITUATION_PAGES.family.example, '2026-11-28').ccy, 'UAH');
});

test('the words about a mother are quoted from the page they really stand on', () => {
  const relatives = byId('relatives');
  const quoted = relatives.facts.find((fact) => fact.quote);
  assert.equal(quoted.quote, 'Словесного пояснення „це моя мама“ недостатньо');
  assert.equal(quoted.src, 'dtkt_relatives');
  // Редакційний огляд того самого видання каже про це своїми словами, і в лапки їх не взято.
  const review = relatives.facts.find((fact) => fact.src === 'dtkt_guide');
  assert.ok(review);
  assert.equal(review.quote, undefined);
  assert.match(review.text, /родинний зв’язок і джерело коштів у батьків/);
});

test('the rule about cash on a current account is given from the resolution of the National Bank itself', () => {
  const buyers = byId('buyers');
  // Постанова № 60 втратила чинність 01.01.2025: правило наведено за постановою № 153, яка її замінила.
  assert.equal(buyers.facts.some((fact) => fact.src === 'nbu_60'), false);
  const rule = { text: buyers.facts.filter((fact) => fact.src === 'nbu_153').map((fact) => fact.text).join(' ') };
  assert.ok(rule.text);
  assert.match(rule.text, /постанові Національного банку від 20\.12\.2024 № 153/);
  assert.match(rule.text, /З 01\.01\.2025/);
  assert.match(rule.text, /замінила постанову від 23\.03\.2022 № 60/);
  assert.match(rule.text, /на поточний рахунок/);
  assert.match(rule.text, /заборонено проводити видаткові операції/);
  // Три винятки з заборони і попередження до внесення готівки: у переказах цього не було.
  assert.match(rule.text, /рахунки Збройних сил України/);
  assert.match(rule.text, /Міністерства соціальної політики/);
  assert.match(rule.text, /військових облігацій/);
  assert.match(rule.text, /попередити ще до внесення готівки/);
  assert.match(rule.text, /Заборона не діє, якщо клієнт надав/);
  // Суму називає публікація: у самій постанові сказано «порогова операція» без числа.
  const sum = buyers.facts.find((fact) => fact.src === 'finance_income' && /готівк/.test(fact.text));
  assert.ok(sum);
  assert.match(sum.text, /від 400 тисяч гривень/);
  // Точну межу порогової операції названо за листом регулятора, тож розбіжність у публікаціях більше не лишається відкритою.
  assert.ok(buyers.facts.some((fact) => fact.src === 'nbu_threshold'));
  const unknown = buyers.unknown.join(' ');
  assert.equal(unknown.includes('«перевищують»'), false);
  // Постанову прочитано в тому вигляді, в якому її ухвалили: копію зі змінами відкрити не вдалося, і сторінка це каже.
  assert.match(unknown, /Постанову Національного банку від 20\.12\.2024 № 153 прочитано в первісній редакції/);
  assert.match(unknown, /копію зі змінами .* відкрити не вдалося/);
  assert.equal(/11\.05\.2023/.test(unknown), false);
});

test('pages that could not rely on the text of the law say exactly why it was not read', () => {
  for (const id of ['fop', 'it', 'buyers', 'sellers']) {
    const unknown = byId(id).unknown.join(' ');
    assert.match(unknown, /Офіційний текст закону про фінансовий моніторинг \(№ 361-IX\) прочитати не вдалося: сайт Верховної Ради не дозволяє автоматичного читання/, id);
    // Сайт Національного банку тепер відкривається, і сторінка більше не каже протилежного.
    assert.equal(/сайт Національного банку відкрити не вдалося/.test(unknown), false, id);
  }
});

test('the limit on transfers between people is described by the bank page that sets it out', () => {
  const relatives = byId('relatives');
  const limit = relatives.facts.find((fact) => fact.src === 'pb_limits');
  assert.ok(limit);
  assert.match(limit.text, /лише на перекази між фізичними особами/);
  assert.match(limit.text, /100 тисяч гривень на місяць для клієнтів із низьким і середнім ризиком/);
  assert.match(limit.text, /50 тисяч для клієнтів із високим ризиком/);
  assert.match(limit.text, /підтвердив доходи/);
});
