// Сторінка пакета: перевірка справи, підтвердження правдивості, документи, оплата і стирання даних.
import { esc, blocksToHtml, blocksToText } from '../blocks.js';
import { buildLetter, buildChecklistDoc } from '../letter.js';
import { buildPayerRequests } from '../payer.js';
import { buildAnalysis, resolveDeadline } from '../analysis.js';
import { completeness, refusals } from '../checklist.js';
import { buildDocx, DOCX_MIME } from '../docx.js';
import { todayIso, orList, fileStem } from '../format.js';
import { canUse, loadUnlock, loadUnlockInfo, saveUnlock, matchKey, priceLabel } from '../access.js';
import { plansFrom, planPrice, CODE_DAYS } from '../plans.js';
import { startPayment, confirmPayment, restoreByCode, pendingPayment, payLink, unlockFromAddress, keyInAddress } from '../pay.js';
import { contactHtml } from '../contact.js';
import { EXTRA_LETTERS } from '../extra.js';
import { CONFIG } from '../config.js';
import { createView } from './view.js';
import { getCase, flush } from './state.js';
import { dataBox, dataActions } from './data-box.js';
import { linkTo, getStorage, apiEndpoint, saveFile, copyText, canPrint, printHtml, toast } from './platform.js';
import { checkField, inputField, namedLabel } from './html.js';
import { todoHtml, NO_REQUESTS, refusalNextHtml, onlyAlike, ALIKE_INTRO, openLetter } from './parts.js';

const FILES = {
  letter: 'Лист-пояснення',
  checklist: 'Перелік документів',
  payers: 'Підтвердження для платників',
};

// Який платний рівень потрібен для кожного документа: лист відкриває вже найдешевший варіант, решту дає пакет.
const DOC_FEATURES = { letter: 'letter', checklist: 'checklist', payers: 'payer' };

const TIER_TITLES = { letter: 'Лише лист', package: 'Пакет відповіді', extended: 'Розширений пакет' };
const OWNED = { letter: 'лист-пояснення', package: 'пакет відповіді', extended: 'розширений пакет' };
// Реєстр не є окремим документом: це аркуш у файлі листа, який людина вмикає на останньому кроці.
const LETTER_ITEMS = ['Лист-пояснення у Word', 'Реєстр операцій: аркуш-додаток у файлі листа'];
const CHECKLIST_ITEM = 'Перелік документів під ваші операції';
// Як документ названо в написі кнопки для програми читання з екрана: «Скопіювати текст» на сторінці стоїть тричі.
const DOC_NAMES = { letter: 'лист-пояснення', checklist: 'перелік документів', payers: 'бланки підтверджень' };

// Власна адреса сайту в повідомленнях про оплату: серверна функція приймає оплату лише там (ownHost у pay-server.js).
const HOME = CONFIG.domain ? `основною адресою сайту: ${CONFIG.domain}` : 'основною адресою сайту';

const PAY_NOTES = {
  starting: 'Створюємо рахунок…',
  checking: 'Перевіряємо оплату…',
  pending: 'Банк ще обробляє оплату. Зачекайте хвилину й натисніть «Перевірити оплату».',
  // Сервер відмовив через частоту запитів: про рахунок ще нічого не відомо, і чекати треба не на банк.
  limit: 'Забагато запитів за хвилину. Зачекайте хвилину й натисніть «Перевірити оплату». Так буває, коли сервер оплати перевантажений: з вашою оплатою все гаразд, гроші й код оплати нікуди не зникли.',
  // Сайт відкрито не за власною адресою, а рахунок у пам'яті браузера лишився: перевірити його тут нема чим.
  host: `Оплату перевіряє лише сайт за ${HOME}. Якщо ви вже заплатили, напишіть нам: допоможемо відкрити куплене.`,
  unpaid: 'Оплату не завершено: банк ще не отримав грошей за цим рахунком. Якщо ви щойно заплатили, зачекайте хвилину й натисніть «Перевірити оплату».',
  failed: 'Банк повідомив, що оплата не пройшла. Спробуйте ще раз.',
  badkey: 'Ключ не підійшов. Перевірте, чи скопійовано його повністю.',
  'error:network': 'Не вдалося з’єднатися із сервером оплати. Перевірте інтернет і спробуйте ще раз.',
  'error:server': 'Сервер оплати не відповів як слід. Спробуйте ще раз за кілька хвилин.',
  'error:answer': 'Сервер оплати не відповів як слід. Спробуйте ще раз за кілька хвилин.',
  'error:storage': 'Браузер не дозволяє сайту зберігати дані, тому оплату не вдасться підтвердити. Дозвольте збереження даних (cookie) для цього сайту й спробуйте ще раз.',
  'error:base': 'Не вдалося підтвердити вашу першу оплату, тому доплату не прийнято. Відкрийте рядок «Маю код оплати» нижче, введіть код першої оплати й натисніть «Доплатити» ще раз. Якщо коду немає, напишіть нам.',
  'error:limit': 'Забагато спроб оплати за хвилину. Зачекайте хвилину й спробуйте ще раз.',
  'error:host': `Оплата працює лише за ${HOME}. Відкрийте сайт за цією адресою й заплатіть там. Відповідь, заповнену тут, браузер зберігає окремо для цієї адреси, тож там її доведеться заповнити ще раз.`,
  'code:checking': 'Перевіряємо код…',
  'code:failed': 'Оплати з таким кодом не знайдено. Перевірте, чи код скопійовано повністю.',
  'code:expired': `Цей код уже не діє: код оплати відкриває куплене протягом ${CODE_DAYS} днів від оплати. Якщо документи ще потрібні, напишіть нам.`,
  'code:refunded': 'Кошти за цією оплатою повернуто, тому код більше нічого не відкриває.',
  'code:pending': 'Банк ще обробляє цю оплату. Спробуйте ще раз за хвилину.',
  'code:limit': 'Забагато запитів за хвилину. Зачекайте хвилину й спробуйте ще раз. Так буває, коли сервер оплати перевантажений: з вашою оплатою все гаразд, гроші й код оплати нікуди не зникли.',
  'code:host': `Код оплати перевіряється лише за ${HOME}. Відкрийте сайт за цією адресою й введіть код там.`,
  'code:error': 'Не вдалося перевірити код. Перевірте інтернет і спробуйте ще раз за кілька хвилин.',
};

const SAVE_NOTES = {
  unavailable: 'Тут зберегти файл не вдається. Скопіюйте текст кнопкою «Скопіювати текст» і вставте його у свій документ.',
  failed: 'Не вдалося зберегти файл. Спробуйте ще раз або скопіюйте текст кнопкою «Скопіювати текст».',
};

function access() {
  const unlocked = loadUnlock(getStorage());
  return { unlocked, can: (feature) => canUse(feature, { mode: CONFIG.mode, unlocked }) };
}

// Сторінка «лише лист» (…/paket/lyst/) потрібна під час тестового запуску: за її адресою лічильник відвідувань
// показує, що людина обрала дешевший варіант. Коли оплату ввімкнено або ціни прибрано, вона показує те саме,
// що сторінка пакета: що саме відкрито, там вирішує оплата.
function letterOnly(view) {
  return CONFIG.mode === 'prelaunch' && view.el.dataset.scope === 'letter';
}

// Зауваження до справи без пункту про правдивість: його людина підтверджує тут же, прапорцем.
function checks(c) {
  const today = todayIso();
  const items = completeness(c, { deadline: resolveDeadline(c, today), today }).items.filter((item) => item.code !== 'truth');
  return { items, blocked: items.some((item) => item.level === 'error') };
}

function joinPages(lists) {
  const blocks = [];
  lists.forEach((list, index) => {
    if (index > 0) blocks.push({ t: 'pagebreak' });
    blocks.push(...list);
  });
  return blocks;
}

function docBlocks(c, id) {
  const today = todayIso();
  if (id === 'letter') return buildLetter(c, { today });
  if (id === 'checklist') return buildChecklistDoc(c, { today, deadline: resolveDeadline(c, today) });
  // Бланк підтвердження є лише в запитів до людей: клієнтові підприємця йде саме повідомлення.
  if (id === 'payers') return joinPages(buildPayerRequests(c).map((request) => request.blocks).filter(Boolean));
  return null;
}

// Документ видається лише з готової справи з підтвердженням правдивості й, у платному режимі, після оплати рівня, до якого він входить.
function released(c, id) {
  const feature = DOC_FEATURES[id];
  return Boolean(feature) && access().can(feature) && !checks(c).blocked && c.truthConfirmed;
}

// Сіра кнопка посилається на рядок, який каже, чому вона сіра. why — id цього рядка; порожній, коли кнопки працюють.
function greyed(why) {
  return why ? ` disabled aria-describedby="${esc(why)}"` : '';
}

// Кнопки документа. wordLabel — власний напис кнопки Word, який уже називає документ («Завантажити бланки у Word»).
function docButtons(id, why, wordLabel = '') {
  const off = greyed(why);
  const named = (label) => namedLabel(label, DOC_NAMES[id]);
  return `<div class="btn-row">
<button type="button" class="btn" id="dl-${id}" data-action="download" data-doc="${id}"${off}${wordLabel ? `>${esc(wordLabel)}` : named('Завантажити у Word')}</button>
<button type="button" class="btn btn--ghost" id="copy-${id}" data-action="copy" data-doc="${id}"${off}${named('Скопіювати текст')}</button>
${canPrint() ? `<button type="button" class="btn btn--ghost" id="print-${id}" data-action="print" data-doc="${id}"${off}${named('Друк або PDF')}</button>` : ''}
</div>`;
}

// Чому кнопки сірі. Позначка про правдивість стоїть під листом, а перелік документів і запити значно нижче:
// без цього рядка людина бачила там сірі кнопки й не знала, що з ними робити.
function whyLine(id) {
  return `<p class="field__hint" id="${id}">Кнопки неактивні, доки ви не підтвердите, що відомості в листі правдиві: позначка стоїть під листом вище. <a href="#truth" data-action="to-truth">Перейти до позначки</a></p>`;
}

function deadlineLine(c) {
  const deadline = buildAnalysis(c, todayIso()).deadline;
  if (!deadline) return '';
  return `<div class="deadline${deadline.tone === 'ok' ? '' : ` deadline--${deadline.tone}`}" id="package-deadline">
<p class="deadline__headline">${esc(deadline.headline)}</p>
${deadline.advice ? `<p>${esc(deadline.advice)}</p>` : ''}
</div>`;
}

function payText(view) {
  if (view.local.pay === 'samekey') {
    // Ключ справжній, але нічого не додав: це ключ уже оплаченого варіанта або дешевшого.
    const owned = OWNED[loadUnlock(getStorage())] || 'оплачене';
    return `Цей ключ нічого нового не відкриває: ${owned} у вас уже відкрито. Для дорожчого варіанта потрібен ключ, який ви отримали після доплати.`;
  }
  if (view.local.pay === 'code:same') {
    return `Цей код нічого нового не відкриває: ${OWNED[loadUnlock(getStorage())] || 'оплачене'} у вас уже відкрито.`;
  }
  return PAY_NOTES[view.local.pay] || '';
}

// Стан оплати й місце, де про нього сказано: 'top' (початок сторінки: перевірка рахунку, ключ з адреси),
// 'plan:<покупка>' (під натиснутою кнопкою оплати), 'key' і 'code' (у блоці, куди людина вводила ключ чи код).
function setPay(view, state, at = 'top') {
  view.local.pay = state;
  view.local.payAt = at;
}

// Повідомлення про оплату. Воно на сторінці одне й стоїть там, де людина його побачить без пошуків:
// під кнопками трьох варіантів його на телефоні відділяло від натиснутої кнопки кілька екранів.
function payNote(view, place) {
  if ((view.local.payAt || 'top') !== place) return '';
  const text = payText(view);
  if (!text) return '';
  const state = view.local.pay;
  const working = state === 'starting' || state === 'checking' || state === 'code:checking';
  const buttons = [];
  // Рахунок чекає на гроші: людина може повернутися до нього, нового для цього не потрібно.
  if (state === 'unpaid' && view.local.payUrl) buttons.push(`<a class="btn btn--small" id="pay-continue" href="${esc(view.local.payUrl)}" rel="noopener">Повернутися до оплати</a>`);
  if (state === 'pending' || state === 'unpaid' || state === 'limit') buttons.push('<button type="button" class="btn btn--small btn--ghost" id="pay-check" data-action="pay-check">Перевірити оплату</button>');
  return `<div class="notice${working ? '' : ' notice--warn'}" id="pay-status" role="status" tabindex="-1"><p><strong>${esc(text)}</strong></p>${buttons.length ? `<p class="btn-row">${buttons.join('\n')}</p>` : ''}</div>`;
}

// Після дії людини відповідь має бути перед очима: прокручуємо до неї й переносимо на неї фокус,
// щоб її прочитав і екранний диктор.
function showNote(view, id = 'pay-status') {
  const note = view.el.querySelector(`#${id}`);
  if (!note) return;
  note.scrollIntoView({ block: 'center' });
  note.focus({ preventScroll: true });
}

// Кнопка оплати: посилання на постійну платіжну сторінку або запит рахунку в банку.
// plan: покупка з PLANS. Кнопку названо за рівнем, який вона відкриває: на сторінці є або покупки з нуля, або доплати, разом їх не буває.
// Доки банк обробляє оплату, нових рахунків не створюємо: людина могла б заплатити двічі.
function payButton(view, plan, label, main) {
  const busy = ['starting', 'checking', 'pending'].includes(view.local.pay);
  const classes = `btn${main ? '' : ' btn--ghost'}`;
  return CONFIG.pay.provider === 'link'
    ? `<a class="${classes}" id="pay-${plan.tier}" href="${esc(payLink(plan.id, CONFIG))}" rel="noopener">${esc(label)}</a>`
    : `<button type="button" class="${classes}" id="pay-${plan.tier}" data-action="pay" data-tier="${plan.id}"${busy ? ' disabled' : ''}>${esc(label)}</button>`;
}

function keyBox(view) {
  if (CONFIG.pay.provider !== 'link') return '';
  return `<details class="more" id="key-box" data-open="keyOpen"${view.local.keyOpen ? ' open' : ''}>
<summary>Маю ключ доступу</summary>
<div class="stack">
<p class="muted">Після оплати ви повертаєтеся на цю сторінку за посиланням із ключем, і оплачені документи відкриваються самі. Якщо цього не сталося, вставте ключ сюди.</p>
${inputField({ id: 'key-input', label: 'Ключ доступу', local: 'key', value: view.local.key || '', maxlength: 200 })}
<p><button type="button" class="btn btn--ghost" id="key-apply" data-action="key-apply">Відкрити за ключем</button></p>
${payNote(view, 'key')}
</div>
</details>`;
}

// Оплата через банк: куплене можна відкрити в іншому браузері за кодом оплати (номером оплаченого рахунку).
function codeBox(view) {
  if (CONFIG.pay.provider !== 'mono') return '';
  return `<details class="more" id="code-box" data-open="codeOpen"${view.local.codeOpen ? ' open' : ''}>
<summary>Маю код оплати</summary>
<div class="stack">
<p class="muted">Код оплати сервіс показує на цій сторінці одразу після оплати. Протягом ${CODE_DAYS} днів від оплати за ним можна відкрити куплене в іншому браузері або після очищення даних.</p>
${inputField({ id: 'code-input', label: 'Код оплати', local: 'code', value: view.local.code || '', maxlength: 80 })}
<p><button type="button" class="btn btn--ghost" id="code-apply" data-action="code-apply">Відкрити за кодом</button></p>
${payNote(view, 'code')}
</div>
</details>`;
}

// Кому писати, якщо гроші списано, а документи не відкрилися.
function payHelp() {
  const contact = contactHtml(CONFIG.contact);
  return contact
    ? `<p class="small muted" id="pay-help">Оплатили, а документи не відкрилися? Напишіть нам: ${contact}. Назвіть час і суму оплати; номер картки надсилати не потрібно.</p>`
    : '';
}

function extendedLetters() {
  return EXTRA_LETTERS.filter((letter) => letter.tier === 'extended').map((letter) => letter.title);
}

function listHtml(items) {
  return `<ul>${items.map((item) => `<li>${esc(item)}</li>`).join('')}</ul>`;
}

// Згода на негайне надання послуги: без неї закон дає споживачеві 14 днів на відмову від договору, укладеного на відстані.
function offerNote() {
  return `<p class="small muted" id="offer-note">Оплачуючи, ви приймаєте умови <a href="${esc(linkTo('oferta/'))}">публічної оферти</a> й погоджуєтеся, що послуга надається одразу: документи відкриваються відразу після оплати. Після цього відмовитися від послуги й повернути кошти можна лише у випадках, названих в оферті. Сервіс не гарантує рішення банку: він допомагає оформити те, що відбулося насправді.</p>`;
}

// Що пакет додає до листа саме в цій справі. Запити обіцяємо лише тоді, коли є кого просити:
// людей, які переказали гроші, або клієнтів підприємця, від яких ще треба отримати документ.
function packageItems(c) {
  const requests = buildPayerRequests(c);
  if (requests.length === 0) return [CHECKLIST_ITEM];
  return [CHECKLIST_ITEM, requests.some((request) => request.kind === 'payer') ? 'Запити й бланки підтверджень для платників' : 'Запити клієнтам про документи'];
}

// Що дає покупка. Для доплати з листа до пакета: лише те, що додається до вже оплаченого.
function planItems(plan, c) {
  if (plan.tier === 'letter') return LETTER_ITEMS;
  if (plan.tier === 'package') return plan.from === 'letter' ? packageItems(c) : [...LETTER_ITEMS, ...packageItems(c)];
  return ['Усе з пакета відповіді', ...extendedLetters()];
}

// Виділений варіант: пакет. За адресою «лише лист» (…/paket/lyst/) виділено лист: людина прийшла саме по нього.
function isMain(view, plan) {
  return plan.tier === (!plan.from && view.el.dataset.scope === 'letter' ? 'letter' : 'package');
}

function planCard(view, plan, c, { verb, prefix }) {
  const price = priceLabel(planPrice(CONFIG.prices, plan));
  const main = isMain(view, plan);
  const note = plan.tier === 'package' && buildPayerRequests(c).length === 0 ? `<p class="plan__note">${esc(NO_REQUESTS)}</p>` : '';
  return `<div class="card card--flat plan${main ? ' plan--main' : ''}" id="${prefix}-${plan.tier}"><h3>${esc(TIER_TITLES[plan.tier])}</h3><p class="plan__price">${esc(price)}</p>${listHtml(planItems(plan, c))}${note}${payButton(view, plan, `${verb} ${price}`, main)}${payNote(view, `plan:${plan.id}`)}</div>`;
}

// Власникові дешевшого варіанта: дорожчий за різницю в ціні.
function upgradeOffer(view, unlocked, c) {
  const offers = plansFrom(unlocked);
  // До цього блока веде посилання «Перейти до доплати» (…/paket/#upgrade). Сторінка малюється ще до кінця завантаження,
  // тож браузер сам прокручує до блока й переносить на нього фокус: для цього блок має tabindex і назву.
  const frame = (title, body) => `<section class="card stack" id="upgrade" tabindex="-1" aria-labelledby="upgrade-title">
<h2 id="upgrade-title">${esc(title)}</h2>
${body}
${offerNote()}
${payHelp()}
${keyBox(view)}${codeBox(view)}
</section>`;
  if (unlocked === 'package') {
    const [plan] = offers;
    const price = priceLabel(planPrice(CONFIG.prices, plan));
    return frame(`Розширений пакет: доплата ${price}`, `<p class="muted">Пакет відповіді ви вже оплатили, тому платите лише різницю в ціні. Розширений пакет додає листи для ситуацій після основної відповіді:</p>
${listHtml(extendedLetters())}
<p>${payButton(view, plan, `Доплатити ${price}`, false)}</p>
${payNote(view, `plan:${plan.id}`)}`);
  }
  const from = priceLabel(Math.min(...offers.map((plan) => planPrice(CONFIG.prices, plan))));
  return frame(`Пакет із доплатою: від ${from}`, `<p class="muted">Лист-пояснення ви вже оплатили, тому за будь-який пакет платите лише різницю в ціні.</p>
<div class="grid grid--2">
${offers.map((plan) => planCard(view, plan, c, { verb: 'Доплатити', prefix: 'offer' })).join('\n')}
</div>`);
}

function gate(view, c) {
  return `<section class="card stack" id="gate">
<h2>Документи відкриваються після оплати</h2>
<p class="muted">Розбір запиту й запит про причину обмеження лишаються безкоштовними. Платіж разовий, без підписки. Почнете з дешевшого варіанта, і до дорожчого доплатите лише різницю в ціні.</p>
<div class="grid grid--plans">
${plansFrom(null).map((plan) => planCard(view, plan, c, { verb: 'Оплатити', prefix: 'plan' })).join('\n')}
</div>
${offerNote()}
${payHelp()}
${keyBox(view)}${codeBox(view)}
</section>`;
}

const PAID_NOTES = {
  letter: ['Лист-пояснення оплачено.', 'Його можна завантажувати скільки завгодно разів із цього браузера.'],
  package: ['Пакет оплачено.', 'Документи нижче можна завантажувати скільки завгодно разів із цього браузера.'],
  extended: ['Розширений пакет оплачено.', 'Відкрито пакет відповіді й усі додаткові листи.'],
};

// Після оплати через банк показуємо код оплати: за ним куплене відкривається в іншому браузері.
// Після оплати за посиланням коду немає, тож кажемо, кому написати.
function paidNote(unlocked, code) {
  const [title, text] = PAID_NOTES[unlocked] || PAID_NOTES.package;
  const contact = contactHtml(CONFIG.contact);
  let more = '';
  if (code && CONFIG.pay.provider === 'mono') {
    more = `<p id="paid-code">Код оплати: <code id="pay-code">${esc(code)}</code> <button type="button" class="btn btn--small btn--ghost" id="copy-code" data-action="copy-code">Скопіювати код</button></p>
<p class="small" id="paid-code-hint">Збережіть код: протягом ${CODE_DAYS} днів від оплати за ним можна відкрити куплене в іншому браузері або після очищення даних. Для цього на сторінці пакета є рядок «Маю код оплати».</p>`;
  } else if (contact) {
    more = `<p class="small" id="paid-elsewhere">Доступ діє в цьому браузері. Щоб відкрити оплачене в іншому, напишіть нам: ${contact}.</p>`;
  }
  return `<div class="notice notice--ok" id="paid-note" tabindex="-1"><p id="paid-title"><strong>${esc(title)}</strong> ${esc(text)}</p>${more}</div>`;
}

// Картки документів показано лише для готової й оплаченої справи, тож сірими кнопки тут бувають з однієї причини:
// людина ще не підтвердила, що в листі все правда. enabled — підтвердження є.
function letterCard(c, enabled) {
  const why = enabled ? '' : 'truth-hint';
  return `<section class="card stack" id="doc-letter">
<h2>Лист-пояснення</h2>
<p class="muted">Перечитайте лист. Якщо щось не так, <a href="${esc(linkTo('servis/', 'lyst'))}">поверніться до конструктора</a> й виправте.</p>
<div class="paper" id="letter-preview">${blocksToHtml(docBlocks(c, 'letter'))}</div>
<div class="stack stack--tight">
${checkField({ id: 'truth', bind: 'truthConfirmed', checked: c.truthConfirmed, strong: true, label: 'Підтверджую, що всі відомості в листі правдиві', describedby: why })}
${why ? `<p class="field__hint" id="${why}">Поки позначки немає, кнопки нижче неактивні: сервіс видає документи лише після підтвердження, що лист описує те, що було насправді.</p>` : ''}
</div>
${docButtons('letter', why)}
</section>`;
}

function checklistCard(c, enabled, view) {
  const why = enabled ? '' : 'why-checklist';
  return `<section class="card stack" id="doc-checklist">
<h2>Перелік документів</h2>
<p class="muted">Пам’ятка для вас: що вже є, що треба отримати і де це взяти. Банку її надсилати не потрібно.</p>
<details class="more" data-open="checklistOpen"${view.local.checklistOpen ? ' open' : ''}>
<summary>Переглянути перелік</summary>
<div class="paper">${blocksToHtml(docBlocks(c, 'checklist'))}</div>
</details>
${why ? whyLine(why) : ''}
${docButtons('checklist', why)}
</section>`;
}

function payersCard(c, enabled, view) {
  const requests = buildPayerRequests(c);
  if (requests.length === 0) return '';
  // Людям надсилають повідомлення з бланком підтвердження; клієнтам підприємця лише повідомлення.
  const forms = requests.some((request) => request.blocks);
  const people = requests.some((request) => request.kind === 'payer');
  const why = enabled ? '' : 'why-payers';
  const items = requests.map((request, index) => `<article class="stack stack--tight">
<h3>${esc(request.party)}</h3>
<p class="small muted">${request.ops.length > 1 ? 'Операції' : 'Операція'} ${esc(request.ops.join(', '))}. ${request.kind === 'payer' ? 'Надішліть це повідомлення в месенджер і додайте бланк підтвердження.' : 'Надішліть це повідомлення клієнтові.'}</p>
<div class="copy-box">${esc(request.message)}</div>
<p><button type="button" class="btn btn--small btn--ghost" id="copy-payer-${index}" data-action="copy-payer" data-index="${index}"${greyed(why)}${namedLabel('Скопіювати повідомлення', request.party)}</button></p>
</article>`);
  const intro = people
    ? 'Попросіть людей, які переказували вам гроші, надіслати квитанції й підписати коротке підтвердження. Сервіс нічого не надсилає сам.'
    : 'Попросіть клієнтів надіслати підписані документи, які ви позначили «Надам пізніше». Сервіс нічого не надсилає сам.';
  return `<section class="card stack" id="payers">
<h2>${people ? 'Запити до платників' : 'Запити до клієнтів'}</h2>
<p class="muted" id="payers-intro">${esc(intro)}</p>
${why ? whyLine(why) : ''}
${items.join('\n')}
${forms ? `<details class="more" data-open="payersOpen"${view.local.payersOpen ? ' open' : ''}>
<summary>Переглянути бланки підтверджень</summary>
<div class="paper">${blocksToHtml(docBlocks(c, 'payers'))}</div>
</details>
${docButtons('payers', why, 'Завантажити бланки у Word')}` : ''}
</section>`;
}

function howToSend(c) {
  const channels = buildAnalysis(c, todayIso()).channels;
  const where = channels.length
    ? `Надішліть лист і документи тим способом, який назвав банк: ${esc(orList(channels))}.`
    : 'Надішліть лист і документи тим способом, який назвав банк. Якщо банк способу не назвав, запитайте в його підтримці.';
  return `<section class="card stack" id="how-to-send">
<h2>Як надіслати відповідь</h2>
<ol class="stack stack--tight">
<li>Завантажте лист і перечитайте його ще раз уже у файлі.</li>
<li>Підпишіть лист. Якщо банк не назвав спосіб, роздрукуйте лист, підпишіть його й зробіть скан або чітке фото.</li>
<li>Додайте документи з розділу «Додатки» в тому самому порядку, що в листі.</li>
<li>${where}</li>
<li>Збережіть підтвердження, що відповідь надіслано: знімок екрана чату, номер звернення або відмітку відділення.</li>
</ol>
</section>`;
}

function feedback() {
  if (CONFIG.mode !== 'prelaunch') return '';
  const contact = contactHtml(CONFIG.contact);
  if (!contact) return '';
  return `<section class="card card--soft stack" id="feedback">
<h2>Допоможіть зробити сервіс кращим</h2>
<p>Сервіс щойно запустився. Розкажіть, що було незрозуміло або чого бракувало, і що відповів банк: ${contact}. Особисті дані надсилати не потрібно.</p>
</section>`;
}

// Зі сторінки «лише лист» до всього пакета: під час тестового запуску він так само відкритий.
function wholePackageCard(c) {
  const inside = buildPayerRequests(c).length > 0
    ? 'У пакеті відповіді, крім листа, є перелік документів під ваші операції та запити до платників.'
    : `У пакеті відповіді, крім листа, є перелік документів під ваші операції. ${NO_REQUESTS}`;
  return `<section class="card card--soft stack" id="whole-package">
<h2>Потрібні ще документи?</h2>
<p>${esc(inside)} Після запуску оплати пакет коштуватиме ${esc(priceLabel(CONFIG.prices.package))}, а поки триває тестовий запуск, він теж безкоштовний.</p>
<p><a class="btn btn--ghost" id="to-whole-package" href="${esc(linkTo('paket/'))}">Відкрити весь пакет</a></p>
</section>`;
}

function nextCard() {
  return `<section class="card stack">
<h2>Що далі</h2>
<p>Якщо банк поставить додаткові запитання, не відповідатиме або ви не встигаєте зібрати документи у строк, знадобляться короткі додаткові листи.</p>
<p><a class="btn btn--ghost" id="to-letters" href="${esc(linkTo('lysty/'))}">Додаткові листи</a></p>
</section>`;
}

function render(c, view) {
  const { unlocked, can } = access();
  const open = can('letter');
  const { code } = loadUnlockInfo(getStorage());
  const { items, blocked } = checks(c);
  const enabled = open && !blocked && c.truthConfirmed;
  const alone = letterOnly(view);
  // Справа, якої сервіс не оформлює (криптовалюта, P2P-обмін): ні документів, ні пропозиції заплатити.
  const refusedFor = refusals(c);
  const refused = refusedFor.length > 0;
  // Банк питав про криптовалюту чи P2P-обмін, а відповіді на це ще немає: такої справи сервіс теж не веде до оплати.
  const unanswered = items.some((item) => item.code === 'crypto_asked');
  const parts = [];

  if (CONFIG.mode === 'prelaunch') {
    parts.push(alone
      ? `<div class="notice notice--ok" id="prelaunch-note"><p><strong>Платити зараз нічого не потрібно: поки триває тестовий запуск, лист-пояснення безкоштовний.</strong> Ціна з кнопки почне діяти після запуску оплати: ${esc(priceLabel(CONFIG.prices.letter))}.</p></div>`
      : `<div class="notice notice--ok" id="prelaunch-note"><p><strong>Платити зараз нічого не потрібно: поки триває тестовий запуск, пакет безкоштовний.</strong> Ціни з кнопок почнуть діяти після запуску оплати: пакет відповіді ${esc(priceLabel(CONFIG.prices.package))}, лише лист-пояснення ${esc(priceLabel(CONFIG.prices.letter))}, розширений пакет із додатковими листами ${esc(priceLabel(CONFIG.prices.extended))}.</p></div>`);
  }
  // Що сталося з оплатою, сказано на самому початку: пропозиція доплати стоїть під документами, і там цього не побачили б.
  if (CONFIG.mode === 'paid') parts.push(payNote(view, 'top'), open ? paidNote(unlocked, code) : refused || unanswered ? '' : gate(view, c));

  parts.push(deadlineLine(c));
  const payOff = CONFIG.mode === 'paid' && !open ? ' Оплату вимкнено, доки в справі є такі зауваження.' : '';
  if (onlyAlike(refusedFor)) {
    parts.push(`<div class="notice notice--warn" id="package-refused"><p class="notice__title">Уточніть, чи це про криптовалюту</p><p>${esc(ALIKE_INTRO)} зауваження нижче показують, де це слово і що дописати.${payOff}</p></div>`);
  } else if (refused) {
    parts.push(`<div class="notice notice--warn" id="package-refused"><p class="notice__title">Сервіс не оформлює таку відповідь</p><p>У справі є операції або згадки, з якими сервіс не працює: криптовалюта чи P2P-обмін. Для них потрібен юрист, який працює з банками. Зауваження нижче показують, де саме згадка і що з нею зробити.${payOff}</p>${refusalNextHtml(c)}</div>`);
  } else if (unanswered && CONFIG.mode === 'paid' && !open) {
    parts.push('<div class="notice notice--warn" id="package-unanswered"><p class="notice__title">Спершу дайте відповідь на питання банку</p><p>Банк у запиті згадує криптовалюту або P2P-обмін. Оплату вимкнено, доки у відповіді немає речення про криптовалюту чи P2P-обмін: зауваження нижче показує, що дописати. За справи з криптовалютою сервіс оплати не бере.</p></div>');
  } else if (blocked) {
    parts.push(alone
      ? '<div class="notice notice--warn" id="package-blocked"><p class="notice__title">Лист ще не готовий</p><p>Виправте зауваження зі списку нижче, і лист з’явиться на цій сторінці.</p></div>'
      : '<div class="notice notice--warn" id="package-blocked"><p class="notice__title">Пакет ще не готовий</p><p>Виправте зауваження зі списку нижче, і документи з’являться на цій сторінці.</p></div>');
  }
  parts.push(`<section class="card stack">
<h2>Перевірка</h2>
<div id="todo">${todoHtml(items, { readyText: 'Обов’язкове заповнено.' })}</div>
</section>`);

  if (open && !blocked) {
    parts.push(letterCard(c, enabled));
    if (view.local.saveNote) parts.push(`<div class="notice notice--warn" id="dl-status" role="status"><p>${esc(SAVE_NOTES[view.local.saveNote])}</p></div>`);
    // Перелік документів і запити до платників входять до пакета: власник самого листа їх не бачить,
    // і на сторінці «лише лист» їх теж немає.
    if (can('checklist') && !alone) parts.push(checklistCard(c, enabled, view));
    if (can('payer') && !alone) parts.push(payersCard(c, enabled, view));
    parts.push(howToSend(c), alone ? wholePackageCard(c) : '', feedback(), nextCard());
  }
  // Пропозиція доплати стоїть під оплаченими документами, щоб не заступати їх тому, хто щойно заплатив.
  if (CONFIG.mode === 'paid' && open && !refused && !unanswered && plansFrom(unlocked).length > 0) parts.push(upgradeOffer(view, unlocked, c));
  parts.push(dataBox(view));
  return `<div class="stack stack--loose">${parts.filter(Boolean).join('\n')}</div>`;
}

// Перевіряє рахунки, які чекають на оплату. show: людина сама попросила про перевірку або щойно повернулася
// з банку на цю саму сторінку; тоді відповідь показуємо їй перед очима.
async function checkPayment(view, { show = false } = {}) {
  const storage = getStorage();
  if (!pendingPayment(storage)) return;
  setPay(view, 'checking');
  view.render();
  const result = await confirmPayment({ fetch: window.fetch.bind(window), storage, endpoint: apiEndpoint() });
  view.local.payUrl = result.status === 'unpaid' ? result.pageUrl : '';
  setPay(view, result.status === 'paid' || result.status === 'none' ? '' : result.status);
  view.render();
  if (show) showNote(view, result.status === 'paid' ? 'paid-note' : 'pay-status');
}

const actions = {
  letter: openLetter,
  // Посилання з пояснення біля сірих кнопок: підводить до позначки про правдивість і ставить на неї фокус.
  'to-truth'(target, view) {
    const box = view.el.querySelector('#truth');
    if (!box) return;
    box.scrollIntoView({ block: 'center' });
    box.focus({ preventScroll: true });
  },
  async download(target, view) {
    const c = getCase();
    const id = target.dataset.doc;
    if (!released(c, id) || !FILES[id]) return;
    if (docBlocks(c, id).length === 0) return; // бланків немає: нема чого зберігати
    const today = todayIso();
    const bytes = buildDocx(docBlocks(c, id), { title: FILES[id], date: today });
    const result = await saveFile(`${fileStem(FILES[id], c.profile.name, today)}.docx`, bytes, DOCX_MIME);
    const note = SAVE_NOTES[result] ? result : '';
    if (note !== (view.local.saveNote || '')) {
      view.local.saveNote = note;
      view.render();
    }
  },
  async copy(target) {
    const c = getCase();
    const id = target.dataset.doc;
    if (!released(c, id) || !FILES[id]) return;
    const ok = await copyText(blocksToText(docBlocks(c, id)));
    toast(ok ? 'Текст скопійовано.' : 'Не вдалося скопіювати. Виділіть текст на сторінці й скопіюйте вручну.');
  },
  print(target) {
    const c = getCase();
    const id = target.dataset.doc;
    if (!released(c, id) || !FILES[id]) return;
    printHtml(blocksToHtml(docBlocks(c, id)));
  },
  async 'copy-payer'(target) {
    const c = getCase();
    const request = buildPayerRequests(c)[Number(target.dataset.index)];
    if (!released(c, 'payers') || !request) return;
    const ok = await copyText(request.message);
    toast(ok ? 'Повідомлення скопійовано.' : 'Не вдалося скопіювати. Виділіть текст на сторінці й скопіюйте вручну.');
  },
  ...dataActions((view) => { view.local.saveNote = ''; }),
  async pay(target, view) {
    const plan = target.dataset.tier;
    setPay(view, 'starting', `plan:${plan}`);
    view.render();
    try {
      // Зі сторінки «лише лист» людина після банку повертається на неї ж, а не на сторінку пакета.
      const page = view.el.dataset.scope === 'letter' ? 'lyst' : '';
      const result = await startPayment(plan, { fetch: window.fetch.bind(window), storage: getStorage(), endpoint: apiEndpoint(), page });
      if (result.paid) {
        // Рахунок за цю покупку, створений раніше, уже оплачено: до банку йти не треба.
        setPay(view, '');
        view.render();
        showNote(view, 'paid-note');
        return;
      }
      flush();
      window.location.href = result.pageUrl;
    } catch (error) {
      const code = error && error.code;
      if (code === 'busy') {
        // За цю покупку вже є рахунок, і банк саме обробляє оплату: другого не створюємо.
        setPay(view, 'pending');
      } else {
        setPay(view, PAY_NOTES[`error:${code}`] ? `error:${code}` : 'error:server', `plan:${plan}`);
        // Доплату не прийнято, бо першу оплату не підтверджено: одразу відкриваємо поле для коду оплати.
        if (code === 'base') view.local.codeOpen = true;
      }
      view.render();
      showNote(view);
    }
  },
  async 'copy-code'() {
    const { code } = loadUnlockInfo(getStorage());
    if (!code) return;
    const ok = await copyText(code);
    toast(ok ? 'Код скопійовано.' : 'Не вдалося скопіювати. Виділіть код на сторінці й скопіюйте вручну.');
  },
  async 'code-apply'(target, view) {
    if (view.local.pay === 'code:checking') return;
    const storage = getStorage();
    const before = loadUnlockInfo(storage);
    setPay(view, 'code:checking', 'code');
    view.render();
    const result = await restoreByCode(view.local.code || '', { fetch: window.fetch.bind(window), storage, endpoint: apiEndpoint() });
    const after = loadUnlockInfo(storage);
    if (result.status !== 'paid') {
      setPay(view, `code:${result.status}`, 'code');
    } else if (after.tier === before.tier && after.code === before.code) {
      // Код справжній, але нічого не додав: це код уже відкритого варіанта або дешевшого.
      setPay(view, 'code:same', 'code');
    } else {
      setPay(view, '');
      view.local.code = '';
      view.local.codeOpen = false;
    }
    view.render();
    // Код відкрив нові документи: показуємо, що саме тепер оплачено. Інакше відповідь стоїть під полем коду.
    showNote(view, view.local.pay === '' && after.tier !== before.tier ? 'paid-note' : 'pay-status');
  },
  'pay-check': (target, view) => checkPayment(view, { show: true }),
  async 'key-apply'(target, view) {
    const before = loadUnlock(getStorage());
    const tier = await matchKey(view.local.key || '', CONFIG.keyHashes);
    if (!tier) {
      setPay(view, 'badkey', 'key');
    } else if (saveUnlock(getStorage(), tier) === before) {
      // Ключ справжній, але нічого нового не відкрив: це ключ уже оплаченого варіанта або дешевшого.
      setPay(view, 'samekey', 'key');
    } else {
      setPay(view, '');
      view.local.key = '';
    }
    view.render();
    showNote(view, view.local.pay === '' ? 'paid-note' : 'pay-status');
  },
};

// Прибирає ключ з адреси сторінки: і після знака питання, і після знака #. Решту адреси (наприклад, мітки реклами) не чіпає.
function stripKey() {
  const query = new URLSearchParams(window.location.search);
  query.delete('k');
  const rest = query.toString();
  const hash = new URLSearchParams(window.location.hash.replace(/^#/, '')).has('k') ? '' : window.location.hash;
  window.history.replaceState(null, '', `${window.location.pathname}${rest ? `?${rest}` : ''}${hash}`);
}

// Після повернення з оплати: ключ у адресі (платіжне посилання) або рахунок, який чекає перевірки (monobank).
async function afterPayment(view, { show = false } = {}) {
  if (CONFIG.mode !== 'paid') return;
  if (CONFIG.pay.provider === 'link') {
    const address = { search: window.location.search, hash: window.location.hash };
    if (!keyInAddress(address)) return;
    // Ключ прибираємо з адресного рядка одразу, ще до перевірки: так він не висить на екрані й не йде далі
    // разом зі скопійованим посиланням. З історії браузера він не зникає: адресу, за якою людина прийшла,
    // браузер уже записав, і сайт стерти її не може. Тому після стирання доступу сайт нагадує про історію.
    stripKey();
    const tier = await unlockFromAddress(address, CONFIG.keyHashes, getStorage());
    if (!tier) setPay(view, 'badkey');
    view.render();
    return;
  }
  await checkPayment(view, { show });
}

// Людина пішла на сторінку банку й повернулася кнопкою «Назад». Сторінка застигла в мить переходу: кнопки оплати
// вимкнено, написано «Створюємо рахунок…». Знімаємо це й перевіряємо рахунок так само, як після звичайного повернення:
// можливо, його вже оплачено. Якщо нічого не застигло, екран не чіпаємо: перемальовування стерло б те, що людина
// встигла надрукувати в полі ключа.
function backFromBank(view) {
  // Сторінка повертається прокрученою туди, де людина натискала кнопку оплати, а відповідь про рахунок стоїть на початку:
  // після повернення з банку показуємо її перед очима.
  const fromBank = view.local.pay === 'starting';
  if (fromBank || view.local.pay === 'checking') {
    setPay(view, '');
    view.render();
  }
  afterPayment(view, { show: fromBank });
}

// Адресу повернення з ключем могли вставити у вкладку, де ця сторінка вже відкрита: браузер тоді сторінку
// не перезавантажує, а лише міняє частину адреси після знака #. Ключ звідти читаємо так само.
function onMove(view) {
  if (CONFIG.pay.provider === 'link') afterPayment(view);
}

export function packageView(el) {
  const view = createView(el, { render, actions, onBack: backFromBank, onMove });
  afterPayment(view);
  return view;
}
