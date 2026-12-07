// Конструктор пакета відповіді: чотири кроки, у кожного своя адреса (якір), щоб працювала кнопка «Назад».
import { esc, blocksToHtml, leadBlocks } from '../blocks.js';
import { situationsFor, situationById, OCCUPATIONS, BANKS, RELATIONS, assurancesFor, phrasesFor, banksInText, noteHint, partyHint } from '../kb.js';
import { findRequestRef } from '../request.js';
import { docsForOp, opTitle, docsSummary, completeness, partyFieldLabel, canBePlanned, isPlanned, opCryptoNote, opCurrencyRemark, opAskedCurrencyRemark, opPersonalRemark, cryptoRemarks, refusals, taxIdProblem } from '../checklist.js';
import { buildLetter } from '../letter.js';
import { EXTRA_LETTERS } from '../extra.js';
import { resolveDeadline } from '../analysis.js';
import { parseStatement } from '../importer.js';
import { addOp, removeOp, importRows, isSeries, togglePhrase } from '../edit.js';
import { MAX_OWN } from '../case.js';
import { formatMoney, formatDate, todayIso } from '../format.js';
import { canUse, priceLabel, loadUnlock } from '../access.js';
import { CONFIG } from '../config.js';
import { CURRENCIES, MONEY_ERRORS, moneyLabel } from '../money.js';
import { createView, badMoneyKey } from './view.js';
import { getCase, replaceCase, applyField } from './state.js';
import { linkTo, toast, getStorage } from './platform.js';
import { inputField, textareaField, selectField, segField, checkField } from './html.js';
import { WHO_OPTIONS, todoHtml, goToTarget, NO_REQUESTS, requestDateHint, ACCOUNT_HINT, refusalNextHtml, onlyAlike, ALIKE_INTRO, openLetter, tierTag, pastDate, PAST_CHECK, switchNote } from './parts.js';
import { buildPayerRequests } from '../payer.js';
import { dataBox, dataActions } from './data-box.js';

const STEPS = [
  { key: 'dani', label: 'Про вас', title: 'Хто відповідає банку' },
  { key: 'operatsii', label: 'Операції', title: 'Операції, про які питає банк' },
  { key: 'dokumenty', label: 'Документи', title: 'Документи до кожної операції' },
  { key: 'lyst', label: 'Лист', title: 'Лист-пояснення' },
];

const FOP_GROUPS = [
  { value: '1', label: 'Єдиний податок, 1 група' },
  { value: '2', label: 'Єдиний податок, 2 група' },
  { value: '3', label: 'Єдиний податок, 3 група' },
  { value: 'general', label: 'Загальна система' },
];

const FOP_STAFF = [
  { value: 'none', label: 'Найманих працівників немає' },
  { value: 'has', label: 'Є наймані працівники' },
];

const DIRECTIONS = [
  { value: 'in', label: 'Надходження' },
  { value: 'out', label: 'Списання' },
];

const SERIES = [
  { value: '0', label: 'Одна' },
  { value: '1', label: 'Кілька однотипних' },
];

const CURRENCY_OPTIONS = CURRENCIES.map((item) => ({ value: item.code, label: `${item.label} (${item.title})` }));

const DOC_MARKS = [
  { value: 'have', label: 'Є' },
  { value: 'will', label: 'Надам пізніше' },
  { value: 'none', label: 'Немає' },
];

// Крок задає якір адреси. Порожній якір — перший крок, сторонній якір (наприклад, #main) кроку не змінює.
function currentStep(view) {
  const anchor = view.route ? view.route.anchor : '';
  if (anchor === '') view.local.step = STEPS[0].key;
  else if (STEPS.some((step) => step.key === anchor)) view.local.step = anchor;
  return STEPS.find((step) => step.key === view.local.step) || STEPS[0];
}

function situationOptions(who) {
  return situationsFor(who).map((situation) => ({ value: situation.id, label: situation.title }));
}

function locked() {
  return !canUse('letter', { mode: CONFIG.mode, unlocked: loadUnlock(getStorage()) });
}

// ---------- Крок 1: про вас ----------

// Банк, названий у тексті запиту. Поки поле порожнє, його можна підставити одним натисканням:
// сам сервіс поля не заповнює, бо в запиті буває названо й інший банк (наприклад, банк платника).
function bankFound(c) {
  if (c.profile.bank.trim() !== '') return '';
  const banks = banksInText(c.request.text);
  if (banks.length === 0) return '';
  const lead = banks.length === 1 ? 'У тексті запиту названо банк.' : 'У тексті запиту названо кілька банків.';
  return `<div class="stack stack--tight" id="bank-found">
<p class="field__hint" id="bank-found-hint">${lead} Натисніть, щоб підставити:</p>
<div class="chips" role="group" aria-labelledby="bank-found-hint">${banks.map((bank) => `<button type="button" class="chip" data-action="bank-pick" data-bank="${esc(bank)}">${esc(bank)}</button>`).join('')}</div>
</div>`;
}

// Номер і дата запиту, які банк назвав у своєму повідомленні. Сервіс лише пропонує їх, і лише для порожніх полів:
// те, що людина вписала сама, він не чіпає.
function requestOffer(c) {
  const found = findRequestRef(c.request.text);
  if (!found) return null;
  const number = c.request.number.trim() === '' ? found.number : '';
  const date = c.request.date ? '' : found.date;
  return number || date ? { number, date } : null;
}

function requestFound(c) {
  const offer = requestOffer(c);
  if (!offer) return '';
  const label = [offer.number ? `№ ${offer.number}` : '', offer.date ? `від ${formatDate(offer.date)}` : ''].filter(Boolean).join(' ');
  return `<div class="stack stack--tight" id="request-found">
<p class="field__hint" id="request-found-hint">У повідомленні банку названо запит. Натисніть, щоб підставити:</p>
<div class="chips" role="group" aria-labelledby="request-found-hint"><button type="button" class="chip" data-action="request-pick">${esc(label)}</button></div>
</div>`;
}

function stepProfile(c) {
  const p = c.profile;
  const occupation = OCCUPATIONS.find((item) => item.id === p.occupation);
  const about = c.who === 'fop'
    ? `<section class="card stack">
<h3>Про вашу діяльність</h3>
<div class="form-grid form-grid--2">
${inputField({ id: 'f-since', label: 'Коли зареєстровано ФОП', bind: 'profile.fop.since', value: p.fop.since, placeholder: 'Наприклад: 15.03.2021', optional: true })}
${selectField({ id: 'f-group', label: 'Система оподаткування', bind: 'profile.fop.group', value: p.fop.group, options: FOP_GROUPS, empty: 'Оберіть' })}
${inputField({ id: 'f-activity', label: 'Вид діяльності', bind: 'profile.fop.activity', value: p.fop.activity, hint: 'Наприклад: розробка сайтів (КВЕД 62.01)', className: 'span-all' })}
${inputField({ id: 'f-place', label: 'Де ведете діяльність', bind: 'profile.fop.place', value: p.fop.place, optional: true })}
${selectField({ id: 'f-staff', label: 'Наймані працівники', bind: 'profile.fop.staff', value: p.fop.staff, options: FOP_STAFF, empty: 'Оберіть' })}
${inputField({ id: 'f-clients', label: 'Хто ваші клієнти', bind: 'profile.fop.clients', value: p.fop.clients, hint: 'Наприклад: українські компанії та фізичні особи', optional: true, className: 'span-all' })}
</div>
</section>`
    : `<section class="card stack">
<h3>Чим ви займаєтеся</h3>
<div class="form-grid form-grid--2">
${selectField({ id: 'p-occupation', label: 'Рід занять', bind: 'profile.occupation', value: p.occupation, options: OCCUPATIONS.map((item) => ({ value: item.id, label: item.title })), empty: 'Оберіть' })}
${inputField({ id: 'p-occupation-details', label: 'Уточнення', bind: 'profile.occupationDetails', value: p.occupationDetails, hint: occupation ? occupation.hint : 'Наприклад: посада й місце роботи', optional: true })}
</div>
</section>`;

  return `<section class="card stack">
${segField({ legend: 'Рахунок, про який питає банк', idPrefix: 'b-who', bind: 'who', value: c.who, options: WHO_OPTIONS })}
<p class="field__hint" id="who-hint">Обирайте за рахунком, а не за собою. Якщо ви ФОП, але банк питає про особисту картку, оберіть «Особистий»: лист має описувати саме той рахунок, про який запит. Адвокати, нотаріуси та інші самозайняті особи без ФОП обирають «Особистий» і рід занять «Проваджу незалежну професійну діяльність».</p>
${switchNote(c)}
<div class="form-grid form-grid--2">
${inputField({ id: 'p-name', label: 'Прізвище, ім’я, по батькові', bind: 'profile.name', value: p.name, autocomplete: 'name' })}
${inputField({ id: 'p-bank', label: 'Банк, якому відповідаєте', bind: 'profile.bank', value: p.bank, list: 'bank-list', hint: 'Почніть вводити назву або впишіть свою.', after: `<div data-live="bank-found">${bankFound(c)}</div>` })}
${inputField({ id: 'p-taxid', label: 'РНОКПП', bind: 'profile.taxId', value: p.taxId, optional: true, inputmode: 'numeric', maxlength: 20, hint: 'Податковий номер: 10 цифр.', check: 'taxid', error: taxIdProblem(p.taxId) })}
${inputField({ id: 'p-account', label: 'Рахунок (IBAN) або картка', bind: 'profile.account', value: p.account, optional: true, hint: ACCOUNT_HINT })}
${inputField({ id: 'p-address', label: 'Адреса проживання', bind: 'profile.address', value: p.address, optional: true, className: 'span-all', autocomplete: 'street-address' })}
${inputField({ id: 'p-phone', label: 'Телефон', bind: 'profile.phone', value: p.phone, optional: true, type: 'tel', autocomplete: 'tel' })}
${inputField({ id: 'p-email', label: 'Електронна пошта', bind: 'profile.email', value: p.email, optional: true, type: 'email', autocomplete: 'email' })}
</div>
<datalist id="bank-list">${BANKS.map((bank) => `<option value="${esc(bank)}"></option>`).join('')}</datalist>
<p class="field__hint" id="profile-note">Ці дані потрібні для шапки листа. Вони зберігаються лише у вашому браузері. На чужому комп’ютері зітріть їх після роботи: кнопка є внизу сторінки.</p>
</section>
${about}
<section class="card stack">
<h3>Запит банку</h3>
<div class="form-grid form-grid--2">
${inputField({ id: 'r-number', label: 'Номер запиту', bind: 'request.number', value: c.request.number, optional: true, maxlength: 60 })}
${inputField({ id: 'r-date', label: 'Дата запиту', bind: 'request.date', value: c.request.date, optional: true, hint: requestDateHint(c), ...pastDate(c.request.date) })}
</div>
<div data-live="request-found">${requestFound(c)}</div>
<p class="field__hint">Якщо банк назвав номер і дату запиту, лист пошлеться на них.</p>
</section>`;
}

// ---------- Крок 2: операції ----------

function removeControl(op, view) {
  if (view.local.removing === op.id) {
    return `<span class="btn-row"><span class="small">Видалити операцію?</span>
<button type="button" class="btn btn--danger btn--small" id="op-${esc(op.id)}-remove-yes" data-action="remove-op-yes" data-op="${esc(op.id)}">Так, видалити</button>
<button type="button" class="btn btn--quiet btn--small" id="op-${esc(op.id)}-remove-no" data-action="remove-op-no">Ні</button></span>`;
  }
  return `<button type="button" class="btn btn--danger btn--small" id="op-${esc(op.id)}-remove" data-action="remove-op" data-op="${esc(op.id)}">Видалити</button>`;
}

// Поле суми. Нечитабельне введення лишається в полі із зауваженням, доки людина його не виправить.
function moneyField(view, { id, amount, ...rest }) {
  const bad = view.local[badMoneyKey(id)];
  return inputField({
    id,
    value: bad ? bad.text : amount > 0 ? formatMoney(amount) : '',
    inputmode: 'decimal',
    maxlength: 30,
    money: true,
    error: bad ? MONEY_ERRORS[bad.reason] : '',
    ...rest,
  });
}

// Відмова просто в картці операції: щойно в описі з'являється криптовалюта, людина бачить, що такого сервіс не складає.
// Слово, яке буває і не про криптовалюту, дає не відмову, а запитання: одне речення-заперечення його знімає.
function opGuard(op, c) {
  const note = opCryptoNote(op, c);
  if (!note) return '';
  const title = note.soft ? 'Уточніть, чи це про криптовалюту' : 'Сервіс не розбирає такі випадки';
  return `<div class="notice notice--warn"><p class="notice__title">${title}</p><p>${esc(note.text)}</p></div>`;
}

// Запитання про валюту просто під сумою: на телефоні «$» у поле суми не набрати, і валюта лишається гривнею непомітно.
// Друге запитання про те саме поле: банк у запиті назвав цю суму в іншій валюті.
function opCurrencyNote(op, c) {
  return [opCurrencyRemark(op), opAskedCurrencyRemark(op, c)].filter(Boolean)
    .map((remark) => `<div class="notice notice--warn"><p>${esc(remark)}</p></div>`).join('\n');
}

// Запитання просто під описом: підприємець пише, що гроші прийшли на особисту картку, а справа про рахунок ФОП.
function opPersonalNote(op, who) {
  const remark = opPersonalRemark(op, who);
  return remark ? `<div class="notice notice--warn"><p>${esc(remark)}</p></div>` : '';
}

function opCard(c, op, index, view) {
  const situation = situationById(op.situation);
  const supported = situation.supported !== false;
  const series = isSeries(op);
  // Списання, якого ще не було: позначку пропонуємо лише одному списанню, не серії й не надходженню.
  const canPlan = canBePlanned(op);
  const planned = isPlanned(op);
  const prefix = `op-${op.id}`;
  const path = `ops.${op.id}`;

  const head = `<div class="op__head">
<h3 class="op__title"><span class="op__number">${index + 1}.</span> <span data-live="op-title" data-live-arg="${esc(op.id)}">${esc(opTitle(op))}</span></h3>
${removeControl(op, view)}
</div>
${op.imported ? `<p class="op__imported">З виписки: ${esc(op.imported)}</p>` : ''}`;

  const kind = selectField({ id: `${prefix}-situation`, label: 'Що це за гроші', bind: `${path}.situation`, value: op.situation, options: situationOptions(c.who), field: 'situation' });

  if (!supported) {
    return `<article class="op" id="${esc(prefix)}">
${head}
${kind}
<div class="notice notice--warn"><p class="notice__title">Сервіс не розбирає такі випадки</p><p>${esc(situation.refusal)}</p></div>
</article>`;
  }

  return `<article class="op" id="${esc(prefix)}">
${head}
<div class="form-grid form-grid--2">
${kind}
${situation.onlyOut ? '' : segField({ legend: 'Напрям', idPrefix: `${prefix}-dir`, bind: `${path}.dir`, value: op.dir, options: DIRECTIONS, field: 'dir' })}
</div>
${situation.tip ? `<p class="field__hint op__tip">${esc(situation.tip)}</p>` : ''}
${segField({ legend: 'Скільки операцій описуєте', idPrefix: `${prefix}-series`, bind: `${path}.series`, value: series ? '1' : '0', options: SERIES, bool: true, field: 'series' })}
${canPlan ? `${checkField({ id: `${prefix}-planned`, bind: `${path}.planned`, checked: planned, label: 'Платіж ще не проведено', field: 'planned', describedby: `${prefix}-planned-hint` })}
<p class="field__hint" id="${esc(prefix)}-planned-hint">Позначте, якщо банк питає про платіж, якого ще не було, наприклад до угоди. Лист назве списання запланованим, а дата може бути майбутньою.</p>` : ''}
<div class="form-grid form-grid--2">
${planned
    ? inputField({ id: `${prefix}-date`, label: 'Запланована дата', bind: `${path}.date`, value: op.date, field: 'date', type: 'date', optional: true })
    : inputField({ id: `${prefix}-date`, label: series ? 'Дата першої операції' : 'Дата', bind: `${path}.date`, value: op.date, field: 'date', ...pastDate(op.date, { plan: canPlan }) })}
${series ? inputField({ id: `${prefix}-dateto`, label: 'Дата останньої операції', bind: `${path}.dateTo`, value: op.dateTo, field: 'dateTo', ...pastDate(op.dateTo) }) : ''}
${series ? inputField({ id: `${prefix}-count`, label: 'Кількість операцій', bind: `${path}.count`, value: op.count, type: 'number', inputmode: 'numeric', min: 2, max: 9999, field: 'count' }) : ''}
${moneyField(view, { id: `${prefix}-amount`, label: series ? 'Загальна сума' : 'Сума', bind: `${path}.amount`, amount: op.amount, field: 'amount', ccySelect: `${prefix}-ccy`, ccyExtra: `${prefix}-uah-field` })}
${selectField({ id: `${prefix}-ccy`, label: 'Валюта', bind: `${path}.ccy`, value: op.ccy, options: CURRENCY_OPTIONS, field: 'ccy' })}
${moneyField(view, { id: `${prefix}-uah`, label: 'Гривневий еквівалент', bind: `${path}.uah`, amount: op.uah, field: 'uah', money: 'uah', optional: true, hidden: op.ccy === 'UAH', hint: 'За курсом на день операції. Сервіс сам суму не перераховує.' })}
</div>
<div id="${esc(prefix)}-ccy-note" data-live="op-ccy" data-live-arg="${esc(op.id)}" aria-live="polite">${opCurrencyNote(op, c)}</div>
<div class="form-grid form-grid--2">
${inputField({ id: `${prefix}-party`, label: partyFieldLabel(op), bind: `${path}.party`, value: op.party, field: 'party', optional: situation.partyOptional === true, hint: partyHint(situation, op.dir) })}
${situation.askRelation ? inputField({ id: `${prefix}-relation`, label: 'Ким вам доводиться', bind: `${path}.relation`, value: op.relation, list: 'relation-list', field: 'relation' }) : ''}
</div>
${textareaField({ id: `${prefix}-note`, label: series ? 'Суть операцій' : 'Суть операції', bind: `${path}.note`, value: op.note, hint: noteHint(situation, op.dir), size: 'short', field: 'note' })}
<div id="${esc(prefix)}-guard" data-live="op-guard" data-live-arg="${esc(op.id)}" aria-live="polite">${opGuard(op, c)}</div>
<div id="${esc(prefix)}-personal" data-live="op-personal" data-live-arg="${esc(op.id)}" aria-live="polite">${opPersonalNote(op, c.who)}</div>
</article>`;
}

// Вид нової операції. Якщо людина не обрала його сама, це перша позначена в розборі ситуація, з якою сервіс
// працює, а коли такої немає, перша в списку. Відмовою (криптовалюта) нова операція сама не стає.
function addSituation(c, view) {
  const list = situationsFor(c.who);
  if (list.some((situation) => situation.id === view.local.addSituation)) return view.local.addSituation;
  const workable = list.filter((situation) => situation.supported !== false).map((situation) => situation.id);
  return c.situations.find((id) => workable.includes(id)) || workable[0];
}

// Ситуації, позначені в розборі, для яких у справі ще немає операції. Сам сервіс операцій не додає:
// скільки їх було і які вони, знає людина. Ситуацій, яких сервіс не розбирає, тут немає.
function tickedBox(c) {
  const used = new Set(c.ops.map((op) => op.situation));
  const left = situationsFor(c.who).filter((situation) => situation.supported !== false && c.situations.includes(situation.id) && !used.has(situation.id));
  if (left.length === 0) return '';
  const lead = left.length === 1
    ? 'У розборі позначено ситуацію, для якої ще немає операції.'
    : 'У розборі позначено ситуації, для яких ще немає операцій.';
  return `<div class="stack stack--tight" id="ticked">
<p class="field__hint" id="ticked-hint">${lead} Натисніть, щоб додати операцію такого виду:</p>
<div class="chips" role="group" aria-labelledby="ticked-hint">${left.map((situation) => `<button type="button" class="chip" id="ticked-${esc(situation.id)}" data-action="add-op" data-situation="${esc(situation.id)}">${esc(situation.title)}</button>`).join('')}</div>
</div>`;
}

function importBox(c, view) {
  const parsed = view.local.importResult;
  let result = '';
  if (parsed) {
    const status = parsed.rows.length
      ? `Розпізнано рядків: ${parsed.rows.length}. Не розпізнано: ${parsed.skipped}.${parsed.truncated ? ' Показано перші 200 рядків.' : ''}`
      : 'Не вдалося розпізнати жодного рядка. У кожному рядку мають бути дата й сума.';
    result = `<p id="import-status" role="status">${esc(status)}</p>`;
    if (parsed.rows.length) {
      const rows = parsed.rows.map((row) => `<tr><td class="nowrap">${esc(formatDate(row.date))}</td><td class="num nowrap">${row.dir === 'out' ? '−' : '+'}${esc(moneyLabel(row.amount, row.ccy))}</td><td>${esc(row.text)}</td></tr>`);
      result += `<div class="table-scroll" tabindex="0" role="region" aria-label="Розпізнані рядки виписки: якщо таблиця не вміщується, гортайте її вбік"><table class="table" id="import-preview"><thead><tr><th>Дата</th><th class="num">Сума</th><th>Опис із виписки</th></tr></thead><tbody>${rows.join('')}</tbody></table></div>
<p class="field__hint" id="import-ccy-note">Суми без позначки валюти вважаються гривневими: валюту можна змінити в кожній операції.</p>
<div class="form-grid form-grid--2">
${selectField({ id: 'import-situation', label: 'Що це за гроші', local: 'importSituation', value: view.local.importSituation || addSituation(c, view), options: situationOptions(c.who), hint: 'Якщо рядки різні, додайте їх кількома частинами або змініть вид операції потім.' })}
</div>
<p><button type="button" class="btn" id="import-add" data-action="import-add">Додати операції: ${parsed.rows.length}</button></p>`;
    }
  }
  return `<details class="more" id="import-box" data-open="importOpen"${view.local.importOpen ? ' open' : ''}>
<summary>Вставити кілька рядків із виписки</summary>
<div class="stack">
<p class="muted">Скопіюйте рядки з виписки: у кожному має бути дата й сума. Сервіс перенесе їх в операції, а платника й суть операції ви впишете самі.</p>
${textareaField({ id: 'import-text', label: 'Рядки з виписки', local: 'importText', value: view.local.importText || '', maxlength: 60000, placeholder: '05.11.2026 Переказ від Марія К. +10 000,00 грн' })}
<p><button type="button" class="btn btn--ghost" id="import-parse" data-action="import-parse">Розпізнати рядки</button></p>
${result}
</div>
</details>`;
}

function stepOps(c, view) {
  const list = c.ops.length
    ? c.ops.map((op, index) => opCard(c, op, index, view)).join('\n')
    : '<div class="notice notice--info"><p>Поки що немає жодної операції. Додайте першу нижче.</p></div>';
  return `<p class="muted">Опишіть кожну операцію або групу однотипних операцій: дата, сума, хто платник і за що. Пишіть тільки те, що було насправді.</p>
${switchNote(c)}
${list}
<datalist id="relation-list">${RELATIONS.map((item) => `<option value="${esc(item)}"></option>`).join('')}</datalist>
<section class="card card--flat stack">
<h3>Додати операцію</h3>
${tickedBox(c)}
<div class="form-grid form-grid--2">
${selectField({ id: 'op-add-situation', label: 'Що це за гроші', local: 'addSituation', value: addSituation(c, view), options: situationOptions(c.who) })}
</div>
<p><button type="button" class="btn" id="op-add" data-action="add-op">Додати операцію</button></p>
${importBox(c, view)}
</section>`;
}

// ---------- Крок 3: документи ----------

// Назва документа для листа. Де документ буває різним («договір або оферта»), сервіс назви не вгадує:
// людина обирає її одним натисканням або вписує сама, і лист називає документ саме так.
function docName(op, doc) {
  const id = `doc-${op.id}-${doc.id}`;
  const field = inputField({
    id: `${id}-attach`,
    label: 'Як назвати в листі',
    bind: `ops.${op.id}.docsText.${doc.id}`,
    value: doc.attach,
    field: 'attach',
    placeholder: doc.named ? '' : 'Назва документа',
    need: doc.named ? '' : `Оберіть нижче, який саме документ ${doc.mark === 'have' ? 'у вас є' : 'надасте'}, або впишіть його назву. Лист назве його саме так.`,
  });
  if (doc.variants.length === 0) return field;
  return `${field}
<div class="chips" role="group" aria-label="Готові назви документа «${esc(doc.title)}»" data-live="doc-chips" data-live-arg="${esc(op.id)}:${esc(doc.id)}">${docChips(op, doc)}</div>`;
}

// Готові назви на вибір. Обрану видно; щойно людина вписала свою назву, позначка знімається.
function docChips(op, doc) {
  const id = `doc-${op.id}-${doc.id}`;
  return doc.variants.map((variant, index) => `<button type="button" class="chip" id="${esc(id)}-v${index}" data-action="doc-name" data-op="${esc(op.id)}" data-doc="${esc(doc.id)}" data-value="${esc(variant)}" aria-pressed="${doc.attach === variant ? 'true' : 'false'}">${esc(variant)}</button>`).join('');
}

function docRow(op, doc) {
  const marked = doc.mark === 'have' || doc.mark === 'will';
  const id = `doc-${op.id}-${doc.id}`;
  return `<div class="mark-row">
<div class="stack stack--tight">
<p class="doc-item__title">${esc(doc.title)}${doc.main ? ' <span class="tag tag--accent">головний</span>' : ''}${doc.source ? ' <span class="tag">джерело коштів</span>' : ''}${doc.weak ? ' <span class="tag tag--warn">слабке підтвердження</span>' : ''}</p>
<p class="doc-item__where">Де взяти: ${esc(doc.where)}</p>
${doc.note ? `<p class="doc-item__note">${esc(doc.note)}</p>` : ''}
${marked ? docName(op, doc) : ''}
</div>
${segField({ legend: `Стан документа «${doc.title}»`, hideLegend: true, idPrefix: id, bind: `ops.${op.id}.docs.${doc.id}`, value: doc.mark, options: DOC_MARKS, marks: true, small: true, field: 'mark' })}
</div>`;
}

// Документ, якого немає в переліку сервісу, людина називає сама: лист назве його серед додатків тими самими словами.
function ownField(op) {
  return textareaField({
    id: `own-${op.id}`,
    label: 'Інші документи, яких немає в переліку',
    bind: `ops.${op.id}.own`,
    value: op.own.join('\n'),
    optional: true,
    size: 'short',
    maxlength: MAX_OWN,
    field: 'own',
    hint: 'Кожен документ з нового рядка, так, як його назвати в листі. Наприклад: Звіт про оцінку майна. Впишіть лише те, що у вас уже є: лист назве ці документи серед додатків.',
  });
}

function docsCount(c) {
  const summary = docsSummary(c);
  return `<strong>Є: ${summary.have}. Надам пізніше: ${summary.will}. Немає: ${summary.none}. Не позначено: ${summary.unset}.</strong>`;
}

function stepDocs(c) {
  if (c.ops.length === 0) {
    return `<div class="notice notice--info"><p>Спершу додайте операції: документи підбираються під кожну з них. <a href="${esc(linkTo('servis/', 'operatsii'))}">Перейти до операцій</a></p></div>`;
  }
  const cards = c.ops.map((op, index) => {
    const docs = docsForOp(op);
    // Документи про джерело коштів: усі одразу не потрібні, а самих виписки, вкладу чи розписки може не вистачити.
    // Людина має знати це до того, як почне позначати.
    const source = situationById(op.situation).source;
    const body = docs.length
      ? `${source ? `<p class="field__hint" id="docs-${esc(op.id)}-source">${esc(source.pick)}</p>\n` : ''}<div>${docs.map((doc) => docRow(op, doc)).join('')}</div>\n${ownField(op)}`
      : '<div class="notice notice--warn"><p>Такі операції сервіс не розбирає, тому документів до неї немає.</p></div>';
    return `<section class="card stack" id="docs-${esc(op.id)}">
<h3 class="op__title"><span class="op__number">${index + 1}.</span> ${esc(opTitle(op))}</h3>
${body}
</section>`;
  });
  return `<p class="muted">Позначте, які документи у вас уже є, які надасте пізніше, а яких немає. Документи з позначкою «Є» лист назве в додатках, а ті, що «Надам пізніше», згадає окремо.</p>
<p id="docs-summary" data-live="docs-summary">${docsCount(c)}</p>
${cards.join('\n')}`;
}

// ---------- Крок 4: лист ----------

// Лист для попереднього перегляду. Поки у справі згадано криптовалюту, листа немає зовсім.
// До оплати показано лише початок: решти в розмітці сторінки немає.
function letterBox(c) {
  const remarks = cryptoRemarks(c);
  if (onlyAlike(remarks)) {
    return `<div class="notice notice--warn" id="letter-refused"><p class="notice__title">Лист не складено</p><p>${esc(ALIKE_INTRO)} перевірка нижче показує, де це слово і що дописати.</p></div>`;
  }
  if (remarks.length) {
    return `<div class="notice notice--warn" id="letter-refused"><p class="notice__title">Лист не складено</p><p>У справі згадано криптовалюту або P2P-обмін. Таких пояснень сервіс не складає: для них потрібен юрист, який працює з банками. Перевірка нижче показує, де саме згадка і що з нею зробити.</p>${refusalNextHtml(c)}</div>`;
  }
  const blocks = buildLetter(c, { today: todayIso() });
  if (locked()) {
    return `<div class="paper paper--clip" id="letter-preview">${blocksToHtml(leadBlocks(blocks, 2))}</div>
<p class="small muted" id="clip-note">Повний текст листа відкриється після оплати.</p>`;
  }
  return `<div class="paper" id="letter-preview">${blocksToHtml(blocks)}</div>`;
}

function todoItems(c) {
  const today = todayIso();
  const check = completeness(c, { deadline: resolveDeadline(c, today), today });
  // Підтвердження правдивості людина дає вже на сторінці пакета.
  return check.items.filter((item) => item.code !== 'truth');
}

function letterTodo(c) {
  return todoHtml(todoItems(c), { currentStep: 'lyst', readyText: 'Обов’язкове заповнено. Перечитайте лист і переходьте до пакета.' });
}

// Хто в платному режимі оплатив лише лист: лист відкрито, решта пакета ще ні.
function letterOnly() {
  return CONFIG.mode === 'paid' && !locked() && !canUse('checklist', { mode: CONFIG.mode, unlocked: loadUnlock(getStorage()) });
}

function packageLabel() {
  if (CONFIG.mode === 'open') return 'Отримати пакет відповіді';
  if (CONFIG.mode === 'paid' && !locked()) return letterOnly() ? 'Перейти до листа' : 'Перейти до пакета';
  return `Отримати пакет відповіді за ${priceLabel(CONFIG.prices.package)}`;
}

// Останній крок веде на сторінку пакета. Поки нічого не оплачено, поруч стоїть дешевший варіант: лише лист.
// Під час тестового запуску в нього своя адреса: так видно, який із двох варіантів обирають.
// Коли оплату ввімкнено, обидві кнопки ведуть до вибору з усіх варіантів.
function packageCard(c) {
  // Справу, яку сервіс не оформлює, до оплати не ведемо.
  if (refusals(c).length) return '';
  // Запити до платників обіцяємо лише тоді, коли у справі є кого просити.
  const requests = buildPayerRequests(c).length > 0;
  let pitch;
  if (letterOnly()) {
    pitch = requests
      ? 'Лист-пояснення ви вже оплатили. Перелік документів і запити до платників є в пакеті відповіді: до нього можна доплатити різницю в ціні.'
      : 'Лист-пояснення ви вже оплатили. У пакеті відповіді до нього додасться перелік документів під ваші операції; запитів до платників у цій справі немає. До пакета можна доплатити різницю в ціні.';
  } else {
    pitch = requests
      ? 'У пакеті: лист-пояснення у Word, перелік документів під ваші операції та запити до платників.'
      : `У пакеті: лист-пояснення у Word і перелік документів під ваші операції. ${NO_REQUESTS}`;
  }
  const cheaper = CONFIG.mode === 'prelaunch' || (CONFIG.mode === 'paid' && locked())
    ? `<a class="btn btn--ghost" id="to-letter" href="${esc(linkTo('paket/lyst/'))}">Лише лист за ${esc(priceLabel(CONFIG.prices.letter))}</a>`
    : '';
  return `<section class="card card--soft stack">
<p id="package-pitch">${esc(pitch)}</p>
<p class="btn-row"><a class="btn" id="to-package" href="${esc(linkTo('paket/'))}">${esc(packageLabel())}</a>${cheaper}</p>
</section>`;
}

// Готові речення для поля «Що ще варто знати банку». Натиснуте речення вже стоїть у полі; друге натискання його прибирає.
function phraseChips(c) {
  return phrasesFor(c).map((phrase) => `<button type="button" class="chip" id="phrase-${esc(phrase.id)}" data-action="phrase" data-phrase="${esc(phrase.id)}" aria-pressed="${c.extraNote.includes(phrase.text) ? 'true' : 'false'}">${esc(phrase.label)}</button>`).join('');
}

// Речення про адвокатську таємницю в листі мають власний розділ, тож і тут стоять окремо від запевнень.
// Друге з них обіцяє банку окреме повідомлення: блок каже, де сервіс його складає і до якого пакета воно входить.
function secrecyCard(c, items) {
  if (items.length === 0) return '';
  const notice = EXTRA_LETTERS.find((letter) => letter.id === 'secrecy');
  return `<section class="card stack" id="secrecy-card">
<h3>Адвокатська таємниця</h3>
<p class="muted">Позначте, якщо банк просить договори з клієнтами, акти, рахунки чи відомості про клієнтів. У листі ці речення стануть окремим розділом.</p>
<div class="stack stack--tight">
${items.map((item) => assuranceCheck(c, item)).join('\n')}
</div>
<p class="field__hint" id="secrecy-hint">Якщо позначаєте друге речення, додайте до відповіді саме повідомлення: лист назве його серед додатків. Сервіс складає його в розділі <a href="${esc(linkTo('lysty/', notice.id))}" data-action="letter" data-letter="${esc(notice.id)}">«Листи»</a>.${tierTag(notice)}</p>
</section>`;
}

function assuranceCheck(c, item) {
  return checkField({ id: `as-${item.id}`, bind: `assurances.${item.id}`, checked: c.assurances[item.id] === true, label: item.text });
}

function stepLetter(c) {
  const assurances = assurancesFor(c);
  return `<section class="card stack" id="assurances-card">
<h3>Запевнення</h3>
<p class="muted">Позначте лише те, що є правдою. Позначені речення потраплять у лист.</p>
<div class="stack stack--tight">
${assurances.filter((item) => !item.section).map((item) => assuranceCheck(c, item)).join('\n')}
</div>
</section>
${secrecyCard(c, assurances.filter((item) => item.section === 'secrecy'))}
<section class="card stack">
<h3>Додатково</h3>
${textareaField({ id: 'extra-note', label: 'Що ще варто знати банку', bind: 'extraNote', value: c.extraNote, optional: true, hint: 'Наприклад: чому операція була разовою або що зміниться надалі.' })}
<div class="stack stack--tight">
<p class="field__hint" id="phrases-hint">Можна додати готове речення одним натисканням, а повторним натисканням прибрати. Готове речення можна змінити під себе: у полі воно стає звичайним текстом.</p>
<div class="chips" role="group" aria-label="Готові речення для листа" aria-describedby="phrases-hint" data-live="phrases">${phraseChips(c)}</div>
</div>
${checkField({ id: 'with-table', bind: 'withTable', checked: c.withTable, label: 'Додати реєстр операцій окремим аркушем (зручно, коли операцій багато)' })}
</section>
<section class="stack">
<h3>Попередній перегляд листа</h3>
<div class="stack stack--tight" data-live="letter">${letterBox(c)}</div>
</section>
<section class="card stack">
<h3>Перевірка</h3>
<div id="todo" data-live="todo">${letterTodo(c)}</div>
</section>
<div data-live="package">${packageCard(c)}</div>`;
}

const BODY = { dani: stepProfile, operatsii: stepOps, dokumenty: stepDocs, lyst: stepLetter };

function render(c, view) {
  const step = currentStep(view);
  if (!view.local.stepShown) view.local.stepShown = step.key;
  const index = STEPS.indexOf(step);
  const nav = STEPS.map((item) => `<li><a id="step-link-${item.key}" href="${esc(linkTo('servis/', item.key))}"${item === step ? ' aria-current="step"' : ''}>${esc(item.label)}</a></li>`);
  const prev = index > 0
    ? `<a class="btn btn--ghost" id="step-prev" href="${esc(linkTo('servis/', STEPS[index - 1].key))}">Назад</a>`
    : '<span></span>';
  const next = index < STEPS.length - 1
    ? `<a class="btn" id="step-next" href="${esc(linkTo('servis/', STEPS[index + 1].key))}">Далі: ${esc(STEPS[index + 1].label.toLowerCase())}</a>`
    : '';
  return `<div class="stack stack--loose">
<nav class="steps" aria-label="Кроки конструктора"><ol>${nav.join('')}</ol></nav>
<h2 id="step-title" tabindex="-1">${esc(step.title)}</h2>
${BODY[step.key](c, view)}
<div class="btn-row btn-row--end">${prev}${next}</div>
${dataBox(view)}
</div>`;
}

const actions = {
  ...dataActions(),
  letter: openLetter,
  'add-op': (target, view) => {
    const c = getCase();
    // Кнопка позначеної в розборі ситуації несе її вид із собою; звичайна кнопка бере вид зі списку.
    const { next, id } = addOp(c, target.dataset.situation || addSituation(c, view));
    if (!id) {
      toast('Більше 200 операцій додати не можна. Об’єднайте однотипні операції в серію.');
      return;
    }
    replaceCase(next, view);
    view.render();
    const first = document.getElementById(`op-${id}-date`);
    if (first) first.focus();
  },
  'bank-pick': (target, view) => {
    applyField('profile.bank', target.dataset.bank, view);
    view.render();
    const field = document.getElementById('p-bank');
    if (field) field.focus();
  },
  'request-pick': (target, view) => {
    const offer = requestOffer(getCase());
    if (!offer) return;
    if (offer.number) applyField('request.number', offer.number, view);
    if (offer.date) applyField('request.date', offer.date, view);
    view.render();
    const field = document.getElementById('r-number');
    if (field) field.focus();
  },
  'remove-op': (target, view) => {
    view.local.removing = target.dataset.op;
    view.render();
    const yes = document.getElementById(`op-${target.dataset.op}-remove-yes`);
    if (yes) yes.focus();
  },
  'remove-op-no': (target, view) => {
    view.local.removing = '';
    view.render();
  },
  'remove-op-yes': (target, view) => {
    view.local.removing = '';
    replaceCase(removeOp(getCase(), target.dataset.op), view);
    view.render();
    const title = document.getElementById('step-title');
    if (title) title.focus({ preventScroll: true });
  },
  'doc-name': (target, view) => {
    applyField(`ops.${target.dataset.op}.docsText.${target.dataset.doc}`, target.dataset.value, view);
    view.render();
  },
  phrase: (target, view) => {
    const c = getCase();
    const phrase = phrasesFor(c).find((item) => item.id === target.dataset.phrase);
    if (!phrase) return;
    const next = togglePhrase(c, phrase.text);
    if (next === c) {
      toast('Фраза не вміщується: спершу скоротіть текст у полі.');
      return;
    }
    replaceCase(next, view);
    view.render();
  },
  'import-parse': (target, view) => {
    view.local.importOpen = true;
    view.local.importResult = parseStatement(view.local.importText || '');
    view.render();
  },
  'import-add': (target, view) => {
    const parsed = view.local.importResult;
    if (!parsed || parsed.rows.length === 0) return;
    const c = getCase();
    const { next, added } = importRows(c, parsed.rows, view.local.importSituation || addSituation(c, view));
    view.local.importResult = null;
    view.local.importText = '';
    view.local.importOpen = false;
    replaceCase(next, view);
    view.render();
    toast(added < parsed.rows.length
      ? `Додано операцій: ${added}. Решта не вмістилася: у справі може бути не більше 200 операцій.`
      : `Додано операцій: ${added}. Впишіть платника й суть кожної.`);
  },
};

const live = {
  'op-title': (c, view, id) => {
    const op = c.ops.find((item) => item.id === id);
    return op ? esc(opTitle(op)) : '';
  },
  'op-guard': (c, view, id) => {
    const op = c.ops.find((item) => item.id === id);
    return op ? opGuard(op, c) : '';
  },
  'op-ccy': (c, view, id) => {
    const op = c.ops.find((item) => item.id === id);
    return op ? opCurrencyNote(op, c) : '';
  },
  'op-personal': (c, view, id) => {
    const op = c.ops.find((item) => item.id === id);
    return op ? opPersonalNote(op, c.who) : '';
  },
  'doc-chips': (c, view, arg) => {
    const cut = arg.lastIndexOf(':');
    const op = c.ops.find((item) => item.id === arg.slice(0, cut));
    const doc = op && docsForOp(op).find((item) => item.id === arg.slice(cut + 1));
    return doc ? docChips(op, doc) : '';
  },
  'docs-summary': docsCount,
  phrases: phraseChips,
  'bank-found': bankFound,
  'request-found': requestFound,
  letter: letterBox,
  todo: letterTodo,
  package: packageCard,
};

// Перевірки формату для полів із data-check.
const checks = { taxid: taxIdProblem, ...PAST_CHECK };

// Після переходу на інший крок показуємо його з початку й переносимо туди фокус.
function onMove(view) {
  const step = currentStep(view).key;
  if (step === view.local.stepShown) return;
  view.local.stepShown = step;
  window.scrollTo(0, 0);
  const title = document.getElementById('step-title');
  if (title) title.focus({ preventScroll: true });
  goToTarget();
}

export function builderView(el) {
  // onOpen: конструктор відкрили за посиланням «Виправити» з іншої сторінки чи іншого екрана.
  return createView(el, { render, actions, live, onMove, onOpen: goToTarget, checks });
}
