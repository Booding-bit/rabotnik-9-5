// Шматки інтерфейсу, спільні для кількох екранів.
import { esc } from '../blocks.js';
import { formatDate, todayIso, plural } from '../format.js';
import { futureDateProblem, switchedOps } from '../checklist.js';
import { extraLetterById } from '../extra.js';
import { LAWYER_SEARCH, LEGAL_AID, EXTENSION_EXAMPLE } from '../kb.js';
import { sourceRef, reasonLetterFits } from '../analysis.js';
import { canUse, loadUnlock, priceLabel } from '../access.js';
import { findPlan, planPrice } from '../plans.js';
import { CONFIG } from '../config.js';
import { linkTo, setNote, getStorage, takeFocus } from './platform.js';

// Чесне слово про пакет для справи, у якій нема кого просити про підтвердження.
// Запит іде одній названій людині: збір від сотень людей чи оплати багатьох покупців таких запитів не дають.
export const NO_REQUESTS = 'Запитів до платників у цій справі немає: сервіс складає їх для названої людини, яка переказала вам гроші (рідні, друзі, позикодавець), і для документів, які підприємець ще має отримати від клієнта.';

// Підказка до поля «Дата запиту»: без дати лист пошлеться на день, коли людина отримала запит (його вона назвала в розборі).
export function requestDateHint(c) {
  return !c.request.date && c.request.received
    ? `Якщо не вказати, у листі буде дата, коли ви отримали запит: ${formatDate(c.request.received)}.`
    : '';
}

// Поле з датою, яка вже мала настати (день операції, день запиту): календар браузера не пропонує майбутніх днів,
// а якщо таку дату все ж уведено, під полем з'являється зауваження. Екран додає перевірку PAST_CHECK до своїх.
// plan: поле дати списання, яке людина може позначити як ще не проведене. Тоді зауваження каже й про позначку:
// банк буває питає про платіж до угоди, і майбутня дата в такому разі є правдою, а не опискою.
const PLAN_NOTE = 'Якщо платіж ще попереду, позначте «Платіж ще не проведено».';
function futureOrPlan(value) {
  const remark = futureDateProblem(value, todayIso());
  return remark ? `${remark} ${PLAN_NOTE}` : '';
}
export function pastDate(value, { plan = false } = {}) {
  const today = todayIso();
  return { type: 'date', max: today, check: plan ? 'pastplan' : 'past', error: plan ? futureOrPlan(value) : futureDateProblem(value, today) };
}
export const PAST_CHECK = { past: (value) => futureDateProblem(value, todayIso()), pastplan: futureOrPlan };

// Підказка до поля «Рахунок (IBAN) або картка»: каже, що лист зробить із номером картки.
export const ACCOUNT_HINT = 'Для картки досить останніх чотирьох цифр: у листі буде «Картка: ****1234», навіть якщо вписати весь номер. Кілька рахунків чи карток впишіть через кому.';

// Посилання на додатковий лист. На звичайному сайті лист задає якір адреси; у перегляді одним файлом
// якір зайнято назвою екрана, тож лист передається приміткою (дія openLetter).
function letterLink(id) {
  return `<a href="${esc(linkTo('lysty/', id))}" data-action="letter" data-letter="${esc(id)}">«${esc(extraLetterById(id).title)}»</a>`;
}

// Дія для таких посилань: запам'ятати, який лист відкрити, і піти за посиланням.
export function openLetter(target) {
  setNote('letter', target.dataset.letter);
  window.location.href = target.getAttribute('href');
}

// Чи відкритий людині додатковий лист просто зараз: безкоштовний, оплачений або тестовий запуск.
export function letterOpen(id) {
  return canUse(`extra:${id}`, { mode: CONFIG.mode, unlocked: loadUnlock(getStorage()) });
}

const TIER_TAGS = { package: 'пакет відповіді', extended: 'розширений пакет' };

// Позначка біля назви додаткового листа: чи він безкоштовний, а якщо ні, то скільки за нього лишилося заплатити.
// Та сама позначка стоїть у списку листів і в порадах розбору, щоб «може знадобитися» не читалося як «безкоштовно».
export function tierTag(letter) {
  if (CONFIG.mode === 'open') return '';
  if (letter.tier === 'free') return ' <span class="tag tag--ok">безкоштовно</span>';
  let cost = 'зараз безкоштовно';
  if (CONFIG.mode === 'paid') {
    const owned = loadUnlock(getStorage());
    if (letterOpen(letter.id)) {
      cost = 'оплачено';
    } else {
      const amount = priceLabel(planPrice(CONFIG.prices, findPlan(letter.tier, owned)));
      cost = owned ? `доплата ${amount}` : amount;
    }
  }
  return ` <span class="tag tag--accent">${esc(TIER_TAGS[letter.tier])}, ${esc(cost)}</span>`;
}

// Чи всі відмови через криптовалюту спричинені словами, які бувають і не про неї («TRX-тренування», «Kraken Barbershop»).
// Тоді екран не відсилає до юриста, а каже, що досить одного речення: яке саме, показує перевірка.
export function onlyAlike(items) {
  return items.length > 0 && items.every((item) => item.soft === true);
}

export const ALIKE_INTRO = 'У справі є слово, яке буває й про криптовалюту чи P2P-обмін, а таких пояснень сервіс не складає: для них потрібен юрист, який працює з банками. Якщо ваші операції з криптовалютою не пов’язані, досить одного речення:';

// Що можна зробити вже зараз людині, якій сервіс відмовив через криптовалюту: де шукати юриста,
// як виграти час і як спитати про причину.
// Клопотання про продовження строку платне, а оплату для такої справи вимкнено: посилання на лист,
// якого не купити, людині не даємо.
export function refusalNextHtml(c) {
  // Кожне твердження зі своїм джерелом: пошук адвоката веде на сторінку реєстру, слово про безоплатну допомогу — на консультацію.
  const fact = (item) => {
    const ref = sourceRef(item.src);
    return `<p>${esc(item.text)} <span class="small muted">Джерело: <a href="${esc(ref.url)}" rel="noopener noreferrer" target="_blank" title="${esc(ref.title)}">${esc(ref.label)}</a>.</span></p>`;
  };
  const lawyer = `${fact(LAWYER_SEARCH)}${fact(LEGAL_AID)}`;
  const extension = letterOpen('extension')
    ? `Поки шукаєте юриста, можна письмово попросити банк продовжити строк відповіді: ${letterLink('extension')}.`
    : `Поки шукаєте юриста, письмово попросіть банк продовжити строк відповіді. Наприклад: «${esc(EXTENSION_EXAMPLE)}».`;
  // Лист про причину каже, що банк не назвав, яких пояснень і документів чекає. Якщо в тексті банку вони названі,
  // такий лист був би неправдою, і сервіс його не радить; інакше радить разом з умовою, за якої він доречний.
  const reason = reasonLetterFits(c)
    ? ` Якщо банк уже обмежив операції, але не написав, яких пояснень і документів чекає, спитайте про це: ${letterLink('reason')}${letterOpen('extension') ? '' : ', цей лист безкоштовний'}.`
    : '';
  return `${lawyer}<p>${extension}${reason}</p>`;
}

// Людина перемкнула «Особистий / ФОП», і вид операцій став «Інше». Пояснюємо, що нічого не втрачено.
// Перемикач стоїть не лише в конструкторі: на головній, у розборі й на сторінці листів він міняє ту саму справу,
// тож зауваження є всюди, де є перемикач. outside — сторінка поза конструктором: крок «Операції» там названо посиланням.
export function switchNote(c, { outside = false } = {}) {
  const count = switchedOps(c).length;
  if (count === 0) return '';
  const step = outside ? `<a href="${esc(linkTo('servis/', 'operatsii'))}">на кроці «Операції»</a>` : 'на кроці «Операції»';
  return `<div class="notice notice--warn" id="switch-note"><p>Після перемикання типу рахунку вид ${count} ${plural(count, ['операції', 'операцій', 'операцій'])} став «Інше», а позначки документів до ${count === 1 ? 'неї' : 'них'} приховано. Нічого не втрачено: поверніть перемикач, і все відновиться. Якщо тип рахунку тепер правильний, оберіть вид кожної операції заново ${step}.</p></div>`;
}

export const WHO_OPTIONS = [
  { value: 'person', label: 'Особистий' },
  { value: 'fop', label: 'ФОП' },
];

// Крок конструктора, на якому виправляється зауваження з перевірки справи.
const STEP_OF = { profile: 'dani', ops: 'operatsii', docs: 'dokumenty', final: 'lyst' };
// Зауваження, яке виправляється не в конструкторі, а на іншій сторінці сервісу: день отримання запиту вписано в розборі.
const PAGE_OF = { request: 'rozbir/' };
const MARKS = { error: '!', warn: '!', info: 'i', ok: '✓' };
const LEVEL_NAMES = { error: 'Треба виправити', warn: 'Зверніть увагу', info: 'Важливо знати' };

// Поле чи картка, де виправляється зауваження: посилання «Виправити» веде просто туди, а не на початок кроку.
// Повертає id елемента на кроці конструктора або порожній рядок, коли такого місця немає.
export function todoTarget(item) {
  const op = item.opId ? `op-${item.opId}` : '';
  if (item.code === 'name') return 'p-name';
  if (item.code === 'bank') return 'p-bank';
  if (item.code === 'taxid') return 'p-taxid';
  if (item.code === 'request_future') return 'r-date';
  if (item.code === 'received_future') return 'req-received';
  // Речення про криптовалюту пишуть у полі «Що ще варто знати банку» на останньому кроці.
  if (item.code === 'crypto_asked') return 'extra-note';
  if (!op) return '';
  if (item.code === 'op_future') return `${op}-${item.field === 'dateTo' ? 'dateto' : 'date'}`;
  if (item.code === 'op_personal') return `${op}-${item.field === 'party' ? 'party' : 'note'}`;
  const fields = { op_date: 'date', op_planned_past: 'date', op_range: 'dateto', op_amount: 'amount', op_ccy: 'ccy', op_ccy_asked: 'ccy', op_party: 'party', op_note: 'note', op_unsupported: 'situation', op_switched: 'situation' };
  if (fields[item.code]) return `${op}-${fields[item.code]}`;
  if (item.code === 'op_docname' && item.docId) return `doc-${item.opId}-${item.docId}-attach`;
  if (item.step === 'docs') return `docs-${item.opId}`;
  return item.step === 'ops' ? op : '';
}

// Посилання «Виправити» веде до конкретного місця: поле показуємо посеред вікна й ставимо в нього курсор,
// картку операції показуємо з її заголовка. Екран викликає це, коли його відкрили.
export function goToTarget() {
  const id = takeFocus();
  const target = id ? document.getElementById(id) : null;
  if (!target) return;
  const field = target.matches('input, select, textarea');
  target.scrollIntoView({ block: field ? 'center' : 'start' });
  if (field) target.focus({ preventScroll: true });
}

// Перелік зауважень до справи. currentStep — крок, на якому людина вже є: на нього посилання не потрібне.
// readyText показується першим рядком, коли не лишилося нічого, що треба виправити.
export function todoHtml(items, { currentStep = '', readyText = '' } = {}) {
  const rows = [];
  if (readyText && !items.some((item) => item.level === 'error')) {
    rows.push(`<li><span class="todo__mark todo__mark--ok" aria-hidden="true">${MARKS.ok}</span><span>${esc(readyText)}</span></li>`);
  }
  for (const item of items) {
    const step = STEP_OF[item.step] || '';
    const page = PAGE_OF[item.step] || '';
    const focus = todoTarget(item) ? ` data-focus="${esc(todoTarget(item))}"` : '';
    let link = '';
    if (item.level !== 'info' && page) link = ` <a href="${esc(linkTo(page))}"${focus}>Виправити</a>`;
    else if (item.level !== 'info' && step && step !== currentStep) link = ` <a href="${esc(linkTo('servis/', step))}"${focus}>Виправити</a>`;
    rows.push(`<li><span class="todo__mark todo__mark--${esc(item.level)}" aria-hidden="true">${MARKS[item.level] || '!'}</span><span><span class="sr-only">${esc(LEVEL_NAMES[item.level] || '')}: </span>${esc(item.text)}${link}</span></li>`);
  }
  return rows.length ? `<ul class="todo">${rows.join('')}</ul>` : '';
}
