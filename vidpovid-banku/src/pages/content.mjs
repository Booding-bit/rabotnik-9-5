// Тексти сторінок сайту. Сторінки ситуацій складаються з бази правил (kb.js),
// тому сайт і сервіс завжди кажуть одне й те саме. Приклади формулювань дає та сама функція, що пише листи.

import { SITUATIONS, DONTS, DOS, LAWYER_SEARCH, LEGAL_AID, EXTENSION_EXAMPLE, DOCS, docSections, allDocIds } from '../js/kb.js';
import { SOURCES, sourceLabel, checkedSpanText } from '../js/sources.js';
import { opStatement, buildLetter } from '../js/letter.js';
import { blocksToHtml, esc } from '../js/blocks.js';
import { demoCase } from '../js/demo.js';
import { priceLabel } from '../js/access.js';
import { plural, formatDate } from '../js/format.js';
import { EXTRA_LETTERS, extraLetterById } from '../js/extra.js';
import { contactHtml } from '../js/contact.js';
import { CODE_DAYS } from '../js/plans.js';
import { buildAnalysis } from '../js/analysis.js';
import { ASSUMED_MIN_WORKDAYS, ASSUMED_MAX_WORKDAYS } from '../js/deadline.js';
import { SITUATION_PAGES } from './situation-pages.mjs';
import { sourceItems, docItems, factItems, sourcesBlock, ctaCard } from './parts.mjs';
import { AUDIENCES, audiencePath, audiencesFor, audiencePages, audienceGroupsHtml } from './audiences.mjs';

// Посилання на джерело всередині речення: видання й дата, за якими людина впізнає сторінку.
function sourceLink(id) {
  return `<a href="${esc(SOURCES[id].url)}" rel="noopener noreferrer" target="_blank">${esc(sourceLabel(id))}</a>`;
}

const NOSCRIPT = '<noscript><div class="notice notice--warn"><p>Сервіс працює у вашому браузері, тому йому потрібен JavaScript. Увімкніть його в налаштуваннях браузера й оновіть сторінку.</p></div></noscript>';

// ---------- Сторінки ситуацій ----------

function previousMonthDay(today) {
  const [year, month] = today.split('-').map(Number);
  const y = month === 1 ? year - 1 : year;
  const m = month === 1 ? 12 : month - 1;
  return (day) => `${y}-${String(m).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
}

export function exampleOp(situationId, example, today) {
  const day = previousMonthDay(today);
  return {
    id: 'example', situation: situationId, dir: example.dir || 'in',
    date: day(example.d), dateTo: example.dTo ? day(example.dTo) : '', count: example.count || 1,
    amount: example.amount, ccy: example.ccy || 'UAH', uah: 0, party: example.party, relation: example.relation || '', note: example.note,
    imported: '', docs: example.docs || {}, docsText: example.docsText || {},
  };
}

// Кого названо в поясненні до операції: це залежить від того, хто друга сторона і чи можна її не називати.
function whoToName(s) {
  if (s.who.includes('fop')) return 'хто платник чи отримувач, за що';
  if (s.partyOptional) return 'за що надійшли гроші';
  if (s.onlyOut) return 'кому ви заплатили, за що';
  return 'хто переказав гроші, за що';
}

// Документи ситуації: ті самі переліки, які потім просить конструктор. Якщо перелік залежить від того,
// надійшли гроші чи списані, сторінка показує обидва; документи про джерело коштів стоять окремою групою.
function situationDocs(s) {
  const sections = docSections(s);
  const body = (section) => `<ul>${docItems(section.main)}</ul>
${section.source.length ? `<p>${esc(s.source.lead)}</p><ul>${docItems(section.source)}</ul>` : ''}
${section.extra.length ? `<p>Можуть знадобитися додатково:</p><ul>${docItems(section.extra)}</ul>` : ''}`;
  if (sections.length === 1) {
    return `<p>Банк чекає документів, а не усних пояснень. Для цієї ситуації ${sections[0].main.length > 1 ? 'головні такі' : 'головний такий'}:</p>
${body(sections[0])}`;
  }
  return `<p>Банк чекає документів, а не усних пояснень. Які саме, залежить від того, надійшли гроші на рахунок чи списані з нього.</p>
${sections.map((section) => `<h3>${esc(section.label)}</h3>
<p>${section.main.length > 1 ? 'Головні документи' : 'Головний документ'}:</p>
${body(section)}`).join('\n')}`;
}

function situationPage(s, today) {
  const meta = SITUATION_PAGES[s.id];
  // Унизу стоять і джерела порад «де взяти» для кожного документа, який сторінка показує.
  const docSources = s.supported === false ? [] : allDocIds(s).flatMap((id) => DOCS[id].src);
  const sources = [...new Set([...(s.src || []), ...(s.facts || []).map((fact) => fact.src), ...docSources])];
  const head = `<p class="small muted"><a href="{{link:sytuatsii/}}">Ситуації</a> / ${esc(s.title)}</p>
<h1>${esc(meta.h1)}</h1>
<p class="lead">${esc(s.summary)}</p>`;

  if (s.supported === false) {
    return {
      path: `sytuatsii/${meta.slug}/`,
      title: meta.h1,
      description: meta.description,
      body: `<article class="wrap wrap--narrow prose page-head">
${head}
<div class="notice notice--warn"><p class="notice__title">Сервіс не розбирає такі випадки</p><p>${esc(s.refusal)}</p></div>
<h2>Що можна зробити</h2>
<ul>
<li>Зверніться до юриста, який працює з банками й фінансовим моніторингом.</li>
${factItems([LAWYER_SEARCH, LEGAL_AID])}
<li>Поки шукаєте юриста, письмово попросіть банк продовжити строк відповіді. Наприклад: «${esc(EXTENSION_EXAMPLE)}». Якщо банк уже обмежив операції, спитайте про причину: «${esc(extraLetterById('reason').title)}» сервіс складає безкоштовно на сторінці <a href="{{link:lysty/}}">«Додаткові листи»</a>.</li>
<li>Не вигадуйте іншого пояснення для таких надходжень: за неправдиві відомості банк зобов’язаний відмовити в обслуговуванні (${sourceLink('dtkt_art15')}).</li>
<li>Якщо банк питає й про інші операції, для них сервіс працює як зазвичай.</li>
</ul>
<p><a class="btn btn--ghost" href="{{link:sytuatsii/}}">Усі ситуації</a></p>
${sourcesBlock([LAWYER_SEARCH.src, LEGAL_AID.src, 'dtkt_art15'])}
</article>`,
    };
  }

  const example = opStatement(exampleOp(s.id, meta.example, today));
  const facts = factItems(s.facts || []);
  const near = audiencesFor(s.id)
    .map((audience) => `<li><a href="{{link:${audiencePath(audience)}}}">${esc(audience.title)}</a></li>`)
    .join('');
  const avoid = [...(s.avoid || []), 'Не мовчіть і не тягніть час: відсутність відповіді банк сприймає як небажання співпрацювати.'];

  return {
    path: `sytuatsii/${meta.slug}/`,
    title: meta.h1,
    description: meta.description,
    body: `<article class="wrap wrap--narrow prose page-head">
${head}
${s.honest ? `<div class="notice notice--warn"><p class="notice__title">Чесно про цю ситуацію</p><p>${esc(s.honest)}</p></div>` : ''}
<h2>Які документи зібрати</h2>
${situationDocs(s)}
<h2>Як пояснити операцію в листі</h2>
<p>Пишіть від першої особи й тільки те, що було насправді: дата, сума, ${whoToName(s)} і чим це підтверджено. Ось приклад формулювання.</p>
<p class="example">${esc(example)}</p>
<p class="small muted">Це приклад: імена, дати й суми вигадані.</p>
<h2>Чого не варто робити</h2>
<ul>${avoid.map((item) => `<li>${esc(item)}</li>`).join('')}</ul>
${facts || s.tip ? `<h2>Варто знати</h2><ul>${facts}${s.tip ? `<li>${esc(s.tip)}</li>` : ''}</ul>` : ''}
${near ? `<h2>Кому це близько</h2><p>Для цих груп на сайті окремо зібрано факти з джерелами, документи й типові помилки:</p><ul>${near}</ul>` : ''}
${ctaCard(undefined, s.id)}
${sourcesBlock(sources)}
</article>`,
  };
}

function situationCards(who) {
  return SITUATIONS
    .filter((s) => s.who[0] === who && SITUATION_PAGES[s.id])
    .map((s) => `<li><a href="{{link:sytuatsii/${SITUATION_PAGES[s.id].slug}/}}"><strong>${esc(s.title)}</strong><span>${esc(s.hint)}</span></a></li>`)
    .join('');
}

// ---------- Питання й відповіді ----------

function faqItems(config) {
  // До запуску ціна показана так само, як після нього: про тестовий режим людина дізнається вже на сторінці пакета.
  const priceAnswer = config.mode === 'open'
    ? '<p>Сервіс безкоштовний.</p>'
    : `<p>Розбір запиту безкоштовний. Лише лист-пояснення коштує ${priceLabel(config.prices.letter)}, пакет відповіді ${priceLabel(config.prices.package)}, розширений пакет ${priceLabel(config.prices.extended)}. Це разовий платіж, підписки немає.</p><p>Почати можна з дешевшого варіанта: до дорожчого доплачують лише різницю в ціні.</p><p>Оплата відкриває обраний варіант у вашому браузері, а не одну справу: поки в браузері збережено дані сайту, тим самим доступом можна скласти й наступну відповідь банку.</p>`;
  return [
    ['Що таке запит фінансового моніторингу?',
      '<p>Банки зобов’язані перевіряти операції клієнтів. Коли рух коштів на рахунку не збігається з тим, що банк знає про ваші доходи, він просить пояснити, звідки гроші та в чому суть операцій, і надати документи.</p><p>Це ще не блокування і не звинувачення. Але від відповіді залежить, чи обслуговуватиме вас банк далі.</p>'],
    ['Скільки часу є на відповідь?',
      `<p>Строк банк називає у своєму повідомленні. Якщо строку там немає, уточніть його в банку: закон строку не встановлює, його визначають правила самого банку.</p><p>Редакція «Дебету-Кредиту» називає звичним строк від ${ASSUMED_MIN_WORKDAYS} до ${ASSUMED_MAX_WORKDAYS} робочих днів (${sourceLink('dtkt_guide')}), а в публікації на сайті адвокатури названо чотири робочі дні (${sourceLink('unba')}).</p><p>Сервіс знаходить строк у тексті банку й рахує, скільки днів лишилося. Якщо строку там немає, він рахує за найкоротшим звичним, щоб ви не спізнилися, і показує поруч найдовший.</p>`],
    ['Що буде, якщо не відповісти?',
      '<p>Відсутність відповіді банк сприймає як небажання співпрацювати і може обмежити або припинити обслуговування. Краще відповісти вчасно, навіть якщо частини документів ще немає: надішліть те, що вже є, і письмово попросіть продовжити строк.</p>'],
    ['Чи гарантує сервіс, що банк зніме обмеження?',
      '<p>Ні. Рішення ухвалює банк. Сервіс допомагає зрозуміти запит, зібрати потрібні документи й чітко викласти те, що було насправді.</p>'],
    ['Чи бачите ви мої дані?',
      '<p>Ні. Текст запиту, ваші дані, операції й листи обробляються у вашому браузері й на сервер не надсилаються. Вони зберігаються тільки на вашому пристрої, і їх можна стерти кнопкою «Стерти дані й почати нову справу» внизу будь-якого екрана сервісу.</p><p>Докладніше на сторінці <a href="{{link:konfidentsiinist/}}">«Конфіденційність»</a>.</p>'],
    ['Чи можна написати, що це подарунок або повернення боргу?',
      `<p>Лише якщо це правда. Сервіс оформлює те, що було насправді, і не допомагає назвати оплату за товари чи послуги подарунком або поверненням боргу. За неправдиві відомості банк зобов’язаний відмовити в обслуговуванні (${sourceLink('dtkt_art15')}).</p>`],
    ['Я отримую оплату за послуги на особисту картку. Сервіс допоможе?',
      `<p>${esc(SITUATIONS.find((s) => s.id === 'services').honest)}</p><p>Докладніше на сторінці <a href="{{link:sytuatsii/posluhy-bez-fop/}}">«Оплата за послуги на особисту картку»</a>.</p>`],
    ['Чи працює сервіс із криптовалютою і P2P-обміном?',
      `<p>${esc(SITUATIONS.find((s) => s.id === 'crypto').refusal)}</p>`],
    ['Які документи банк може не взяти до розгляду?',
      `<p>Розписок і договорів позики у простій письмовій формі немає в переліку документів, якими, за 7eminar, підтверджують походження коштів (${sourceLink('seminar_person')}). Скановані копії або фото документів ПриватБанк, наприклад, приймає, а фото чи знімки екрана виписок з інших банків до розгляду не бере (${sourceLink('pb_limits')}). Вимоги свого банку уточніть у нього.</p>`],
    ['Як надіслати відповідь банку?',
      '<p>Тим каналом, який банк назвав у повідомленні: зазвичай це чат підтримки, кнопка в застосунку або відділення. Збережіть копії всього, що надіслали, і всі відповіді банку.</p>'],
    ['У якому форматі я отримаю документи?',
      '<p>Це файли Word (.docx): їх можна відредагувати, роздрукувати або зберегти як PDF. Текст листа також можна скопіювати.</p>'],
    ['Що робити, якщо банк уже повідомив про відмову в обслуговуванні?',
      '<p>Це вже рішення, а не запит. У строк, названий банком, подайте заяву про перерахування залишку коштів на ваш рахунок в іншому банку і письмово попросіть назвати дату й підстави рішення. Якщо вважаєте рішення безпідставним, подайте скаргу керівництву банку, а далі до Національного банку.</p><p>Заяву про залишок коштів можна скласти на сторінці <a href="{{link:lysty/}}">«Додаткові листи»</a>.</p>'],
    ['Чи підходить сервіс для ФОП?',
      '<p>Так. Для підприємців є окремі ситуації: оплата від клієнтів, перші надходження нового ФОП, переказ доходу на власну картку, зняття готівки, оплата постачальникам.</p>'],
    ['Я купую квартиру чи авто. Чи допоможе сервіс підтвердити походження коштів?',
      '<p>Так, у частині відповіді банку. Сервіс складе пояснення до оплати продавцеві й підбере документи під ваше джерело коштів: заощадження, продаж попереднього майна, подарунок, спадщина, кредит. Документів для нотаріуса він не готує.</p><p>Докладніше на сторінці <a href="{{link:dlia-koho/kupivlia-zhytla/}}">«Тим, хто купує житло чи авто»</a>.</p>'],
    ['Я державний службовець. Що банк має право в мене питати?',
      `<p>Те саме, що й у будь-якого клієнта: звідки кошти й чим це підтверджено. Якщо ж ви маєте статус політично значущої особи, є членом сім’ї такої особи чи пов’язаною з нею особою, банк перевіряє глибше і з’ясовує джерела статків.</p><p>У квітні 2026 року Національний банк роз’яснив, що банк не може автоматично зараховувати таких клієнтів до високого ризику і відмовляти в обслуговуванні лише через статус (${sourceLink('dtkt_pep')}).</p><p>Докладніше на сторінці <a href="{{link:dlia-koho/derzhsluzhbovtsi/}}">«Державним службовцям і публічним діячам»</a>.</p>`],
    ['Чи заповнює сервіс декларацію про доходи?',
      '<p>Ні. Декларацію про майновий стан і доходи ви подаєте самі: через Електронний кабінет чи застосунок податкової. Сервіс допоможе послатися на подану декларацію у відповіді банку й назве її серед додатків.</p><p>Докладніше на сторінці <a href="{{link:dlia-koho/deklaratsiia-pro-dokhody/}}">«Тим, хто подає декларацію про доходи»</a>.</p>'],
    ['Я адвокат. Чи мушу я показувати банку договори з клієнтами?',
      `<p>Рада адвокатів України вважає, що ні: банк може перевіряти власні доходи адвоката, а договори й акти з клієнтами становлять адвокатську таємницю (${sourceLink('rau_64')}). Це позиція адвокатського самоврядування, а не банку: у справі, яку розглядала рада, банк закрив рахунки адвоката.</p><p>Докладніше на сторінці <a href="{{link:dlia-koho/advokaty-i-yurysty/}}">«Адвокатам, юристам і бухгалтерам»</a>.</p>`],
    ['Чи потрібно реєструватися?', '<p>Ні. Сервіс працює без облікового запису.</p>'],
    ['Скільки це коштує?', priceAnswer],
    ['Чи замінює сервіс юриста?',
      '<p>Ні. Сервіс не надає юридичних, податкових чи фінансових порад. Якщо йдеться про великі суми, рахунок бізнесу або рішення банку про відмову, зверніться до юриста.</p>'],
  ];
}

function faqHtml(items) {
  return items.map(([question, answer]) => `<details class="faq"><summary><span>${esc(question)}</span></summary><div>${answer}</div></details>`).join('\n');
}

// ---------- Ціни ----------

function plansHtml(config) {
  if (config.mode === 'open') return '';
  const extended = EXTRA_LETTERS.filter((letter) => letter.tier === 'extended').map((letter) => `<li>${esc(letter.title)}</li>`).join('');
  return `<section class="section section--alt" id="tsiny">
<div class="wrap">
<div class="section__head"><h2>Скільки це коштує</h2><p class="muted">Разовий платіж, без підписки. Почнете з дешевшого варіанта, і до дорожчого доплатите лише різницю в ціні.</p></div>
<div class="grid grid--4" id="plans">
<div class="card plan"><h3>Розбір запиту</h3><p class="plan__price">0 грн</p><ul><li>Строк відповіді й скільки днів лишилося</li><li>Що саме просить банк</li><li>Документи під кожну ситуацію і де їх узяти</li><li>Чого не варто робити</li><li>Запит про причину обмеження</li></ul></div>
<div class="card plan"><h3>Лише лист</h3><p class="plan__price">${priceLabel(config.prices.letter)}</p><ul><li>Лист-пояснення у Word</li><li>Реєстр операцій: аркуш-додаток у файлі листа</li></ul></div>
<div class="card plan plan--main"><p class="plan__badge">Рекомендуємо</p><h3>Пакет відповіді</h3><p class="plan__price">${priceLabel(config.prices.package)}</p><ul><li>Лист-пояснення у Word</li><li>Реєстр операцій: аркуш-додаток у файлі листа</li><li>Перелік документів під ваші операції</li><li>Запити до платників (якщо у справі є кого просити)</li></ul></div>
<div class="card plan"><h3>Розширений пакет</h3><p class="plan__price">${priceLabel(config.prices.extended)}</p><ul><li>Усе з пакета відповіді</li>${extended}</ul></div>
</div>
<p class="muted plans-note" id="plans-note">Запити до платників сервіс складає тоді, коли є кого просити: для переказів від людей (рідних, друзів, позикодавців) і для документів, які підприємець ще має отримати від клієнта. Якщо таких операцій у справі немає, у пакеті буде лист, реєстр і перелік документів.</p>
<div class="plans-next"><a class="btn" href="{{link:rozbir/}}">Почати з безкоштовного розбору</a><p class="muted">Оплата потрібна лише тоді, коли ви відкриваєте готові документи.</p></div>
</div>
</section>`;
}

// ---------- Сторінки ----------

// Що справді є на сайті, числами: рахуємо з тих самих даних, з яких складаються сторінки.
function heroFacts() {
  const withDocs = SITUATIONS.filter((s) => SITUATION_PAGES[s.id] && s.supported !== false).length;
  const facts = [
    [withDocs, `${plural(withDocs, ['ситуація', 'ситуації', 'ситуацій'])} з документами й прикладом формулювання`],
    [AUDIENCES.length, `${plural(AUDIENCES.length, ['група', 'групи', 'груп'])} клієнтів, для кожної своя сторінка`],
    [EXTRA_LETTERS.length, `${plural(EXTRA_LETTERS.length, ['лист', 'листи', 'листів'])} для ситуацій до й після основної відповіді`],
    [priceLabel(0), 'коштує розбір запиту'],
  ];
  return `<ul class="hero__facts">
${facts.map(([value, label]) => `<li><strong>${esc(value)}</strong> <span>${esc(label)}</span></li>`).join('\n')}
</ul>`;
}

// Приклад на головній: запит банку і те, що з нього покаже сервіс. Пише його той самий розбір, що працює на
// сторінці «Розбір запиту», тож блок не може обіцяти більше, ніж людина побачить насправді.
const EXAMPLE_MARKS = ['протягом 3 (трьох) робочих днів', 'джерела походження коштів'];

function exampleSection(today) {
  const demo = demoCase('person', today);
  const analysis = buildAnalysis(demo, today);
  const situation = analysis.situations[0];
  const message = EXAMPLE_MARKS.reduce((html, words) => html.replace(esc(words), `<mark>${esc(words)}</mark>`), esc(demo.request.text));
  return `<section class="section showcase" id="example">
<div class="wrap">
<div class="section__head"><h2>Що сервіс знайде у повідомленні банку</h2><p class="muted">Спершу повідомлення, яке банк надсилає в застосунку. За ним те, що покаже безкоштовний розбір.</p></div>
<div class="showcase__grid">
<figure class="showcase__msg">
<figcaption>Повідомлення банку, отримане ${esc(formatDate(demo.request.received))}</figcaption>
<blockquote><p>${message}</p></blockquote>
<p class="showcase__legend">Виділено слова, з яких сервіс бере строк і тему запиту.</p>
</figure>
<div class="showcase__result">
<p class="showcase__label">Розбір</p>
<p class="showcase__deadline">Відповісти треба не пізніше ${esc(formatDate(analysis.deadline.deadline))}</p>
<p class="showcase__basis">${esc(analysis.deadline.details[0])}</p>
<p class="showcase__kind"><strong>${esc(analysis.kindTitle)}.</strong> Про що він питає:</p>
<ul class="showcase__topics">${analysis.topics.map((topic) => `<li>${esc(topic.title)}</li>`).join('')}</ul>
<p class="showcase__kind"><strong>Документи для ситуації «${esc(situation.title)}»</strong></p>
<ul class="showcase__docs">${situation.sections[0].docs.map((doc) => `<li>${esc(doc.title)}</li>`).join('')}</ul>
</div>
</div>
<p class="small muted showcase__note">Це приклад: повідомлення, дати й обставини вигадані. Ситуацію «${esc(situation.title)}» у прикладі обрано вручну, як це робить людина на другому кроці.</p>
</div>
</section>`;
}

function homePage(config, today) {
  const demoLetter = blocksToHtml(buildLetter(demoCase('person', today), { today }));
  const teaser = faqItems(config).filter(([question]) => [
    'Чи бачите ви мої дані?',
    'Чи гарантує сервіс, що банк зніме обмеження?',
    'Скільки часу є на відповідь?',
    'Чи можна написати, що це подарунок або повернення боргу?',
  ].includes(question));
  return {
    path: '',
    title: `${config.brand}: розбір запиту фінмоніторингу і лист-пояснення банку`,
    description: 'Банк надіслав запит фінансового моніторингу? Вставте текст: сервіс покаже строк, пояснить, чого хоче банк, підкаже документи і складе лист-пояснення з ваших слів.',
    body: `<section class="hero">
<div class="wrap hero__grid">
<div class="hero__text">
<p class="eyebrow">Для фізичних осіб і підприємців</p>
<h1>Банк надіслав запит фінмоніторингу? <span class="hero__accent">Розберемо його і зберемо відповідь</span></h1>
<p class="lead">Вставте текст повідомлення банку. Сервіс покаже строк відповіді, пояснить, чого хоче банк, і підкаже, які документи зібрати. А потім складе лист-пояснення з ваших слів.</p>
<ul class="hero__points"><li>Розбір безкоштовний</li><li>Без реєстрації</li><li>Текст не залишає ваш браузер</li></ul>
</div>
<div class="card hero__card" data-mount="start">${NOSCRIPT}</div>
</div>
<div class="wrap">
${heroFacts()}
</div>
</section>

${exampleSection(today)}

<section class="section section--alt" id="audiences">
<div class="wrap">
<div class="section__head"><h2>Кому допоможе сервіс</h2><p class="muted">Різних людей банк питає про різне. Оберіть свій випадок: на сторінці є факти з джерелами, документи й типові помилки.</p></div>
${audienceGroupsHtml('h3')}
</div>
</section>

<section class="section">
<div class="wrap">
<div class="section__head"><h2>Як це працює</h2></div>
<ol class="numbered numbered--path">
<li><span class="step-tag step-tag--free">Безкоштовно</span><h3>Вставте запит</h3><p>Скопіюйте повідомлення банку із застосунку чи листа. Сервіс знайде в ньому строк і зрозуміє, що саме просить банк.</p></li>
<li><span class="step-tag step-tag--free">Безкоштовно</span><h3>Позначте операції</h3><p>Оберіть, що це були за гроші: зарплата, переказ від рідних, продаж авто, оплата на рахунок ФОП. Сервіс покаже документи для кожної ситуації й підкаже, де їх узяти.</p></li>
<li>${config.mode === 'open' ? '<span class="step-tag step-tag--free">Безкоштовно</span>' : `<span class="step-tag">Від ${esc(priceLabel(config.prices.letter))}</span>`}<h3>Отримайте лист або пакет</h3><p>Опишіть операції своїми словами. Сервіс складе лист-пояснення, перелік документів і, якщо є кого просити, запити до платників. Файли відкриваються у Word.</p></li>
</ol>
</div>
</section>

<section class="section section--deep" id="dani">
<div class="wrap">
<div class="section__head"><h2>Що відбувається з вашими даними</h2><p>Банківські справи особисті. Тому сервіс улаштовано так, щоб ваші відомості нікуди не йшли.</p></div>
<ul class="trust-grid">
<li><span class="trust-grid__icon" aria-hidden="true"><svg viewBox="0 0 24 24" width="24" height="24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="4" width="18" height="13" rx="2"/><path d="M8 21h8M12 17v4"/><path d="M9.5 10.5l1.8 1.8 3.5-3.6"/></svg></span><h3>Обробка у вашому браузері</h3><p>Текст запиту, операції й листи складаються на вашому пристрої. На сервер вони не надсилаються.</p></li>
<li><span class="trust-grid__icon" aria-hidden="true"><svg viewBox="0 0 24 24" width="24" height="24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="8" r="4"/><path d="M4 21c0-4 3.6-6.5 8-6.5s8 2.5 8 6.5"/><path d="M4 4l16 16"/></svg></span><h3>Без реєстрації</h3><p>Не треба створювати акаунт, вказувати пошту чи телефон, щоб розібрати запит.</p></li>
<li><span class="trust-grid__icon" aria-hidden="true"><svg viewBox="0 0 24 24" width="24" height="24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><path d="M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13"/><path d="M10 11v5M14 11v5"/></svg></span><h3>Стираєте самі, коли схочете</h3><p>Справа зберігається лише у вашому браузері. Кнопка «Стерти дані й почати нову справу» є внизу кожного екрана сервісу: сервіс перепитає й зітре справу.</p></li>
</ul>
<p class="trust-more"><a href="{{link:konfidentsiinist/}}">Як сервіс поводиться з даними</a></p>
</div>
</section>

<section class="section section--alt">
<div class="wrap split">
<div>
<div class="section__head"><h2>Що входить у пакет відповіді</h2></div>
<ul class="checklist">
<li><strong>Лист-пояснення банку.</strong> Офіційний лист від вашого імені: хто ви, звідки кошти, пояснення до кожної операції та перелік додатків.</li>
<li><strong>Реєстр операцій.</strong> Таблиця окремим аркушем у тому самому файлі, що й лист: вмикається прапорцем на останньому кроці, зручно, коли операцій багато.</li>
<li><strong>Перелік документів.</strong> Що вже є, що треба отримати і де саме.</li>
<li><strong>Запити до платників.</strong> Готове повідомлення і бланк підтвердження для людини, яка переказала вам гроші. Підприємцям: повідомлення клієнтові з проханням надіслати підписаний документ. Якщо у справі нема кого просити, запитів не буде.</li>
</ul>
<p class="muted split__note">Лист складається тільки з того, що ви ввели самі. Сервіс нічого не додає від себе.</p>
<p><a class="btn" href="{{link:rozbir/}}">Розібрати мій запит</a></p>
</div>
<div class="sample">
<div class="paper paper--clip" role="figure" aria-label="Приклад листа-пояснення">${demoLetter}</div>
<p class="small muted center">Приклад листа. Імена, суми й обставини вигадані.</p>
</div>
</div>
</section>

<section class="section">
<div class="wrap split split--head">
<div class="section__head">
<h2>Чого сервіс не робить</h2>
<p class="muted">Сервіс оформлює тільки те, що було насправді. Тому є речі, яких він не робить принципово.</p>
</div>
<ul class="limits">
<li><strong>Не вигадує пояснень.</strong> У лист потрапляє лише те, що ви написали самі й підтвердили як правду.</li>
<li><strong>Не допомагає приховати дохід.</strong> Оплату за послуги він не назве подарунком чи поверненням боргу. За неправдиві відомості банк зобов’язаний відмовити в обслуговуванні (${sourceLink('dtkt_art15')}).</li>
<li><strong>Не розбирає криптовалюту і P2P-обмін.</strong> Для таких операцій потрібен юрист.</li>
<li><strong>Не обіцяє результат.</strong> Рішення щодо вашого рахунку ухвалює банк.</li>
<li><strong>Не замінює юриста.</strong> Якщо йдеться про великі суми, рахунок бізнесу чи відмову банку в обслуговуванні, зверніться по правову допомогу.</li>
</ul>
</div>
</section>

${plansHtml(config)}

<section class="section${config.mode === 'open' ? ' section--alt' : ''}">
<div class="wrap">
<div class="section__head"><h2>Про які операції питає банк</h2><p class="muted">Для кожної ситуації є сторінка з документами, прикладом формулювання й типовими помилками.</p></div>
<div class="group"><h3 class="group__title">Фізичним особам</h3><ul class="link-cards">${situationCards('person')}</ul></div>
<div class="group"><h3 class="group__title">Підприємцям (ФОП)</h3><ul class="link-cards">${situationCards('fop')}</ul></div>
</div>
</section>

<section class="section${config.mode === 'open' ? '' : ' section--alt'}">
<div class="wrap split split--head">
<div class="section__head">
<h2>Часті питання</h2>
<p><a href="{{link:pytannia/}}">Усі питання й відповіді</a></p>
</div>
<div class="faq-list">${faqHtml(teaser)}</div>
</div>
</section>

<section class="section section--end">
<div class="wrap">${ctaCard('Розбір безкоштовний і не потребує реєстрації. Текст запиту обробляється у вашому браузері й нікуди не надсилається.')}</div>
</section>`,
  };
}

// scope: обмеження для екрана сервісу. Сторінка «лише лист» показує той самий екран пакета, але з одним документом.
function toolPage(path, title, description, lead, mount, { extra = '', scope = '' } = {}) {
  return {
    path,
    title,
    description,
    index: path === 'rozbir/' || path === 'lysty/',
    body: `<div class="wrap wrap--narrow">
<div class="page-head stack stack--tight"><h1>${esc(title.split(':')[0])}</h1><p class="lead">${lead}</p></div>
${extra}
<div class="section--tight" data-mount="${mount}"${scope ? ` data-scope="${scope}"` : ''}>${NOSCRIPT}</div>
</div>`,
  };
}

function situationsIndex() {
  return {
    path: 'sytuatsii/',
    title: 'Ситуації: що відповісти банку на запит фінмоніторингу',
    description: 'Зарплата, переказ від рідних, продаж авто, оплата за послуги, надходження ФОП: які документи зібрати і як пояснити банку кожну з ситуацій.',
    body: `<div class="wrap">
<div class="page-head stack stack--tight"><h1>Ситуації: що відповісти банку</h1><p class="lead">Оберіть, що це були за гроші. На сторінці ситуації є документи, приклад формулювання для листа й типові помилки.</p></div>
<section class="group"><h2 class="group__title">Фізичним особам</h2><ul class="link-cards">${situationCards('person')}</ul></section>
<section class="group"><h2 class="group__title">Підприємцям (ФОП)</h2><ul class="link-cards">${situationCards('fop')}</ul></section>
<div class="page-end">${ctaCard()}</div>
</div>`,
  };
}

function faqPage(config) {
  return {
    path: 'pytannia/',
    title: 'Питання й відповіді про запит фінмоніторингу банку',
    description: 'Скільки часу є на відповідь банку, що буде, якщо не відповісти, яких документів банки не приймають і як працює сервіс.',
    body: `<div class="wrap wrap--narrow">
<div class="page-head stack stack--tight"><h1>Питання й відповіді</h1><p class="lead">Коротко про запити фінансового моніторингу і про те, як працює сервіс.</p></div>
<div class="faq-list section--tight">${faqHtml(faqItems(config))}</div>
<div class="page-end">${ctaCard()}</div>
</div>`,
  };
}

function aboutPage(config) {
  const contact = contactHtml(config.contact);
  const general = (items) => items.map((item) => `<li>${esc(item.text)}</li>`).join('');
  return {
    path: 'pro-servis/',
    title: 'Про сервіс, його межі та джерела',
    description: 'Як працює сервіс «Відповідь банку», чого він не робить і на які відкриті джерела спирається база правил.',
    body: `<article class="wrap wrap--narrow prose page-head">
<h1>Про сервіс і джерела</h1>
<p class="lead">«${esc(config.brand)}» допомагає людям і підприємцям відповісти на запит фінансового моніторингу банку: зрозуміти, чого хоче банк, зібрати документи й оформити пояснення.</p>

<h2>Як він працює</h2>
<p>Сервіс читає текст повідомлення банку, знаходить у ньому строк і тему запиту, а потім за вашими відповідями складає документи: лист-пояснення, реєстр операцій, перелік документів і, якщо є кого просити, запити до платників.</p>
<p>Усе це відбувається у вашому браузері. Текст запиту, ваші дані й операції на сервер не надсилаються.</p>

<h2>Межі сервісу</h2>
<ul>
<li>Сервіс не є банком, юридичною фірмою чи податковим консультантом і не надає юридичних, податкових або фінансових порад.</li>
<li>Він оформлює тільки те, що було насправді, і не складає вигаданих пояснень.</li>
<li>Він не розбирає операції з криптовалютою та P2P-обміном.</li>
<li>Він не гарантує рішення банку: його ухвалює банк.</li>
<li>Шаблони листів складено за відкритими джерелами. Якщо йдеться про великі суми, рахунок бізнесу або відмову банку в обслуговуванні, покажіть документи юристу.</li>
</ul>

<h2>Загальні поради</h2>
<h3>Що варто зробити</h3>
<ul>${general(DOS)}</ul>
<h3>Чого не варто робити</h3>
<ul>${general(DONTS)}</ul>

<h2>Джерела</h2>
<p>База правил спирається на пам’ятки банків, роз’яснення Національного банку, державні портали й публікації юристів і бухгалтерів. Кожну сторінку зі списку було відкрито й прочитано. Останнє читання: ${esc(checkedSpanText())}. Вимоги банків змінюються, тому звіряйтеся з повідомленням свого банку.</p>
<p>Частину документів у переліках сервіс радить сам, бо вони зазвичай є під рукою: наприклад, оголошення про збір чи про продаж, квитанцію служби доставки, чек на спільну витрату. Прочитані джерела таких документів прямо не називають, тож банк може попросити замість них інші.</p>
<ul class="source-list">${sourceItems(Object.keys(SOURCES))}</ul>

<h2 id="kontakty">Контакти</h2>
<p>${contact
    ? `Напишіть нам: ${contact}. Документів і особистих даних у листі не надсилайте: для відповіді вони не потрібні.`
    : 'Адресу для звернень ще не вказано: сервіс готується до запуску.'}</p>
</article>`,
  };
}

// Хто надає сервіс і як йому написати: один і той самий блок в оферті й у політиці конфіденційності.
// Поки продавця не вказано, сторінка каже про це прямо. У платному режимі без продавця сайт не збирається.
function providerBlock(config) {
  const seller = config.seller;
  const who = seller.name
    ? `<p>${esc(seller.name)}${seller.taxId ? `, РНОКПП ${esc(seller.taxId)}` : ''}${seller.address ? `, адреса: ${esc(seller.address)}` : ''}.</p>`
    : config.mode === 'open'
      ? '<p>Сервіс безкоштовний і оплати не приймає.</p>'
      : '<p>Сервіс працює в тестовому режимі й оплати не приймає. Дані продавця (ім’я, РНОКПП, адреса) буде вказано тут до того, як сервіс почне приймати оплату.</p>';
  const contact = contactHtml(config.contact);
  return `${who}\n<p>${contact ? `Звернення: ${contact}.` : 'Адресу для звернень ще не вказано.'}</p>`;
}

// Чи є на сторінці все, що має бути про того, хто надає сервіс. Безкоштовному сервісу продавець не потрібен.
function providerKnown(config) {
  return Boolean(config.contact.email && (config.mode === 'open' || config.seller.name));
}

function draftNotice(config) {
  if (providerKnown(config)) return '';
  const missing = config.mode === 'open'
    ? 'адресу для звернень ще не додано.'
    : 'дані продавця й адресу для звернень буде додано до того, як сервіс почне приймати оплату.';
  return `<div class="notice notice--warn"><p class="notice__title">Чернетка</p><p>Це проєкт документа: ${missing}</p></div>`;
}

// Платна частина оферти: ціна, укладення договору, негайне надання послуги, повернення коштів, доступ з іншого браузера.
function paidTerms(config) {
  const contact = contactHtml(config.contact);
  const write = contact ? `Напишіть нам: ${contact}.` : 'Напишіть нам.';
  const elsewhere = config.pay.provider === 'mono'
    ? `<p>Оплачене відкривається в тому браузері, з якого ви платили. Після оплати сервіс показує код оплати: протягом ${CODE_DAYS} днів від оплати за ним можна відкрити куплене в іншому браузері або після очищення даних. Коли строк минув або коду немає, напишіть нам.</p>`
    : '<p>Оплачене відкривається в тому браузері, у якому ви повернулися на сайт після оплати. Щоб відкрити оплачене в іншому браузері або після очищення даних, напишіть нам.</p>';
  return `<p>Лише лист-пояснення коштує ${priceLabel(config.prices.letter)}, пакет відповіді ${priceLabel(config.prices.package)}, розширений пакет ${priceLabel(config.prices.extended)}. Ціна остаточна й включає всі податки, оплата разова, підписки немає.</p>
<p>Якщо дешевший варіант уже оплачено, дорожчий можна отримати з доплатою різниці в ціні.</p>
<p>Договір укладається в момент оплати: оплачуючи, ви приймаєте ці умови. Оплата відбувається на платіжній сторінці банку, даних картки сервіс не отримує.</p>
<p>Доступ до оплачених документів відкривається одразу після підтвердження оплати. Послуга вважається наданою, коли доступ відкрито.</p>
<p>Оплата відкриває обраний варіант у браузері, з якого ви платили. Доступ не обмежено однією справою: поки в цьому браузері збережено дані сайту, тим самим доступом можна скласти й наступну відповідь банку.</p>
<p>Оплачуючи, ви погоджуєтеся, що послуга надається одразу, до закінчення 14 днів, протягом яких споживач може відмовитися від договору, укладеного на відстані. Тому після того, як доступ відкрито, відмовитися від послуги й повернути кошти за неї не можна.</p>
<p>Кошти повертаємо повністю, якщо після оплати доступ не відкрився і ми не змогли цього виправити, або якщо документи не вдалося сформувати з технічних причин на нашому боці. ${write} Назвіть час і суму оплати; номер картки надсилати не потрібно. На звернення відповідаємо протягом трьох робочих днів. Якщо підстава для повернення підтвердилася, повертаємо кошти протягом семи днів від звернення; коли вони надійдуть на картку, залежить від банку. Кошти повертаються на картку, з якої платили.</p>
<p>За справи, яких сервіс не оформлює (операції з криптовалютою, P2P-обмін), оплата не береться: кнопки оплати для них вимкнено.</p>
${elsewhere}
<p>Документів сервіс не зберігає: вони складаються у вашому браузері з того, що ви ввели. Завантажені файли лишаються на вашому пристрої.</p>`;
}

function termsPage(config) {
  const paidSection = config.mode === 'paid'
    ? paidTerms(config)
    : config.mode === 'prelaunch'
      ? '<p>Сервіс працює в тестовому режимі: платні послуги поки не надаються, оплата не приймається. Ціни на сайті показують вартість після запуску.</p>'
      : '<p>Сервіс безкоштовний, платних послуг немає.</p>';
  return {
    path: 'oferta/',
    title: 'Умови користування та публічна оферта',
    description: 'Умови користування сервісом «Відповідь банку»: що це за сервіс, відповідальність сторін, оплата й повернення коштів.',
    index: providerKnown(config),
    body: `<article class="wrap wrap--narrow prose page-head">
<h1>Умови користування та публічна оферта</h1>
${draftNotice(config)}
<h2>1. Що це за сервіс</h2>
<p>«${esc(config.brand)}» є онлайн-інструментом, за допомогою якого користувач самостійно складає документи для відповіді банку на запит фінансового моніторингу.</p>
<p>Сервіс не надає юридичних, податкових чи фінансових порад, не представляє користувача перед банком і не гарантує рішення банку.</p>
<h2>2. Хто надає сервіс</h2>
${providerBlock(config)}
<h2>3. Відповідальність користувача</h2>
<ul>
<li>Користувач вносить лише правдиві відомості й сам відповідає за зміст документів, які надсилає банку.</li>
<li>Заборонено використовувати сервіс для підготовки неправдивих пояснень, підроблених чи складених заднім числом документів.</li>
<li>Перед надсиланням користувач перечитує документи й виправляє неточності.</li>
</ul>
<h2>4. Платні послуги</h2>
${paidSection}
<h2>5. Дані користувача</h2>
<p>Відомості, які користувач вносить у сервіс, обробляються в його браузері й на сервер не передаються. Докладніше на сторінці <a href="{{link:konfidentsiinist/}}">«Конфіденційність»</a>.</p>
<h2>6. Обмеження відповідальності</h2>
<p>Сервіс надається «як є». Шаблони складено за відкритими джерелами, вимоги конкретного банку можуть відрізнятися. Рішення про обслуговування клієнта ухвалює банк, і сервіс на нього не впливає.</p>
<h2>7. Зміни умов</h2>
<p>Умови можуть змінюватися. Чинна редакція завжди розміщена на цій сторінці.</p>
</article>`,
  };
}

function privacyPage(config) {
  const analytics = config.analytics === 'cloudflare'
    ? `<p>Щоб рахувати відвідування сторінок, сайт може використовувати Cloudflare Web Analytics. За <a href="https://developers.cloudflare.com/web-analytics/about/" rel="noopener noreferrer" target="_blank">описом Cloudflare</a>, ця аналітика не збирає й не використовує персональні дані відвідувачів. Вмісту ваших документів вона не бачить.</p>`
    : '<p>Аналітики відвідувань на сайті немає.</p>';
  const kept = config.pay.provider === 'mono'
    ? 'У вашому браузері зберігається позначка про те, що оплачено, і код оплати (номер оплаченого рахунку).'
    : 'У вашому браузері зберігається позначка про те, що оплачено.';
  const payment = config.mode === 'paid'
    ? `<p>Оплата відбувається на платіжній сторінці банку. Дані картки ви вводите там, сервіс їх не отримує. Ми бачимо лише факт оплати, суму й номер рахунку на оплату.</p>\n<p>${kept}</p>`
    : '<p>Оплата на сайті поки не приймається.</p>';
  return {
    path: 'konfidentsiinist/',
    title: 'Конфіденційність',
    description: 'Які дані обробляє сервіс «Відповідь банку»: текст запиту й документи лишаються у вашому браузері й на сервер не передаються.',
    index: providerKnown(config),
    body: `<article class="wrap wrap--narrow prose page-head">
<h1>Конфіденційність</h1>
${draftNotice(config)}
<p class="lead">Коротко: усе, що ви вводите в сервіс, лишається у вашому браузері.</p>
<h2>Дані, які ви вводите</h2>
<p>Текст повідомлення банку, ваше ім’я, адреса, відомості про операції й готові документи обробляються лише у вашому браузері. На сервер вони не передаються, і ми не маємо до них доступу.</p>
<p>Щоб ви могли повернутися до роботи, сервіс зберігає ці дані в сховищі вашого браузера на вашому пристрої. Стерти їх можна кнопкою «Стерти дані й почати нову справу» внизу будь-якого екрана сервісу або очищенням даних сайту в налаштуваннях браузера. На чужому чи спільному комп’ютері зітріть дані після роботи: інакше їх побачить наступна людина за цим комп’ютером.</p>
<h2>Дані, які отримує сервер</h2>
<p>Коли ви відкриваєте сторінку, хостинг отримує звичайні технічні дані запиту: IP-адресу, тип браузера, адресу сторінки. Сайт розміщено на платформі Cloudflare.</p>
${analytics}
<h2>Оплата</h2>
${payment}
<h2>Листування</h2>
<p>Якщо ви пишете нам, ми бачимо вашу адресу й текст звернення і використовуємо їх лише для відповіді.</p>
<h2>Хто відповідає за обробку даних</h2>
${providerBlock(config)}
</article>`,
  };
}

function notFoundPage() {
  return {
    path: '',
    file: '404.html',
    absolute: true,
    index: false,
    title: 'Сторінку не знайдено',
    description: 'Такої сторінки немає.',
    body: `<div class="wrap wrap--narrow page-head stack">
<h1>Такої сторінки немає</h1>
<p class="lead">Можливо, адресу введено з помилкою або сторінку перенесено.</p>
<p class="btn-row"><a class="btn" href="{{link:}}">На головну</a><a class="btn btn--ghost" href="{{link:rozbir/}}">Розібрати запит банку</a></p>
</div>`,
  };
}

export function buildPages(config, { today }) {
  const situations = SITUATIONS.filter((s) => SITUATION_PAGES[s.id]).map((s) => situationPage(s, today));
  return [
    homePage(config, today),
    toolPage('rozbir/', 'Розбір запиту банку: строк, суть і документи', 'Безкоштовний розбір запиту фінансового моніторингу: строк відповіді, що саме просить банк і які документи зібрати.', 'Вставте текст повідомлення банку й позначте, про які операції йдеться. Розбір безкоштовний, текст не залишає ваш браузер.', 'analysis'),
    toolPage('servis/', 'Пакет відповіді банку', 'Конструктор пакета відповіді банку: відомості про вас, операції, документи й лист-пояснення.', 'Заповніть чотири кроки. Сервіс складе лист-пояснення тільки з того, що ви ввели.', 'builder'),
    toolPage('paket/', 'Ваш пакет відповіді', 'Готовий пакет відповіді банку: лист-пояснення, перелік документів і запити до платників.', 'Перевірте документи, підтвердьте, що все в них правда, і завантажте файли.', 'package'),
    toolPage('paket/lyst/', 'Ваш лист-пояснення', 'Готовий лист-пояснення для банку: перевірте текст, підтвердьте, що все в ньому правда, і завантажте файл.', 'Перевірте лист, підтвердьте, що все в ньому правда, і завантажте файл.', 'package', { scope: 'letter' }),
    toolPage('lysty/', 'Додаткові листи до банку', 'Запит про причину обмеження, клопотання про продовження строку, відповідь на повторний запит, скарга керівництву банку, заява про залишок коштів і повідомлення про адвокатську таємницю.', 'Короткі листи для ситуацій до й після основної відповіді. Тексти нейтральні: факти, прохання, підпис.', 'letters'),
    ...audiencePages(),
    situationsIndex(),
    ...situations,
    faqPage(config),
    aboutPage(config),
    termsPage(config),
    privacyPage(config),
    notFoundPage(),
  ];
}
