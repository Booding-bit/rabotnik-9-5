// Сторінка додаткових листів: вибір листа, кілька полів, попередній перегляд і видача файла.
import { esc, blocksToHtml, blocksToText, leadBlocks } from '../blocks.js';
import { EXTRA_LETTERS, extraLetterById, buildExtra } from '../extra.js';
import { buildDocx, DOCX_MIME } from '../docx.js';
import { BANKS } from '../kb.js';
import { letterCryptoFinding, quoted, htmlTag } from '../guard.js';
import { addExtraRow, removeExtraRow } from '../edit.js';
import { taxIdProblem, CASE_FIX, CASE_SENTENCE, alikeNote, refusals } from '../checklist.js';
import { MAX_LINES_TEXT } from '../case.js';
import { todayIso, fileStem } from '../format.js';
import { reasonLetterFits } from '../analysis.js';
import { loadUnlock, priceLabel } from '../access.js';
import { findPlan, planPrice } from '../plans.js';
import { CONFIG } from '../config.js';
import { createView } from './view.js';
import { getCase, replaceCase } from './state.js';
import { linkTo, getStorage, isSingle, takeNote, saveFile, copyText, canPrint, printHtml, toast } from './platform.js';
import { inputField, textareaField, segField, checkField } from './html.js';
import { WHO_OPTIONS, requestDateHint, ACCOUNT_HINT, tierTag, letterOpen, pastDate, PAST_CHECK, switchNote } from './parts.js';
import { dataBox, dataActions } from './data-box.js';

const MAX_ROWS = 20;
const TIER_NAMES = { package: 'пакета відповіді', extended: 'розширеного пакета' };
// Як назвати вже оплачене в реченні про доплату.
const OWNED_NAMES = { letter: 'Лист-пояснення', package: 'Пакет відповіді' };

const SAVE_NOTES = {
  unavailable: 'Тут зберегти файл не вдається. Скопіюйте текст кнопкою «Скопіювати текст» і вставте його у свій документ.',
  failed: 'Не вдалося зберегти файл. Спробуйте ще раз або скопіюйте текст кнопкою «Скопіювати текст».',
};

// Лист задає якір адреси (/lysty/#reason) або примітка від екрана розбору; далі людина обирає сама.
function chosen(view) {
  const anchor = view.route ? view.route.anchor : '';
  if (anchor !== view.local.anchorSeen) {
    view.local.anchorSeen = anchor;
    if (extraLetterById(anchor)) view.local.letter = anchor;
  }
  const note = takeNote('letter');
  if (note && extraLetterById(note)) view.local.letter = note;
  return extraLetterById(view.local.letter || '');
}

// На звичайному сайті обраний лист видно в адресі, тож після оновлення сторінки він лишається обраним.
function syncAddress(view, letter) {
  if (isSingle() || !letter || window.location.hash === `#${letter.id}`) return;
  window.history.replaceState(null, '', `#${letter.id}`);
  view.local.anchorSeen = letter.id;
}

function locked(letter) {
  return !letterOpen(letter.id);
}

function letterBlocks(c, letter) {
  return buildExtra(letter.id, c, c.extra[letter.id] || {}, { today: todayIso() });
}

// Слова про криптовалюту в шапці й у вільних полях листа: з ними сервіс листа не складає. null, якщо їх немає.
function refusedFor(c, letter) {
  return letterCryptoFinding(c, letter, c.extra[letter.id] || {});
}

// Поле листа, у якому доречне ціле речення: туди й радимо дописати заперечення.
function sentencePlace(letter) {
  const field = letter.fields.find((item) => item.type === 'textarea' || item.type === 'qa');
  if (!field) return '';
  return field.type === 'qa' ? 'у відповіді банку' : `у полі «${field.label}»`;
}

// Що зробити зі знайденим словом. Слово, яке буває і не про криптовалюту, знімає одне речення-заперечення в листі;
// слово, яке означає лише її, сервіс приймає тільки всередині такого речення.
function refusalAdvice(letter, found) {
  const parts = [];
  if (found.soft) {
    const place = sentencePlace(letter);
    if (place) parts.push(`Якщо ваші операції з криптовалютою не пов’язані, допишіть ${place} окреме речення: ${CASE_SENTENCE}`);
    else parts.push(found.fields.length ? `Якщо слово потрапило сюди помилково, виправте поле «${found.fields.join('», «')}».` : 'Якщо слово потрапило сюди помилково, виправте текст.');
  } else {
    parts.push(`Якщо ваші операції з криптовалютою не пов’язані, ${CASE_FIX}`);
  }
  if (found.asked) parts.push('На запитання банку про криптовалюту сервіс запише лише пряме заперечення, як-от «Ні, не купував і не продавав.»');
  return parts.join(' ');
}

// Підтвердження правдивості стосується тексту, який людина бачила. Після будь-якої зміни листа його треба дати знову.
function signature(c, letter) {
  return `${letter.id}\n${blocksToText(letterBlocks(c, letter))}`;
}

function confirmed(c, letter, view) {
  return view.local.truthFor === signature(c, letter);
}

function missing(c) {
  const items = [];
  if (!c.profile.name.trim()) items.push('Вкажіть прізвище, ім’я та по батькові.');
  if (!c.profile.bank.trim()) items.push('Вкажіть банк, якому пишете.');
  return items;
}

function listHtml(letter) {
  const items = EXTRA_LETTERS.map((item) => `<label class="choice"><input type="radio" name="extra-pick" id="extra-pick-${esc(item.id)}" value="${esc(item.id)}" data-local="letter" data-rerender${letter && letter.id === item.id ? ' checked' : ''}><span class="choice__body"><strong>${esc(item.title)}${tierTag(item)}</strong><span class="choice__hint">${esc(item.when)}</span></span></label>`);
  return `<fieldset class="field" id="extra-list"><legend class="sr-only">Який лист потрібен</legend><div class="choices">${items.join('')}</div></fieldset>`;
}

function rowsHtml(letter, field, rows) {
  const id = `x-${letter.id}-${field.key}`;
  const bind = `extra.${letter.id}.${field.key}`;
  const items = rows.map((row, index) => `<div class="card card--flat stack stack--tight" data-qa-row="${index}">
<div class="op__head"><h3>Запитання ${index + 1}</h3><button type="button" class="btn btn--danger btn--small" id="${id}-${index}-remove" data-action="qa-remove" data-key="${esc(field.key)}" data-index="${index}">Видалити</button></div>
${textareaField({ id: `${id}-${index}-question`, label: 'Що запитав банк', bind: `${bind}.${index}.question`, value: row.question, size: 'short' })}
${textareaField({ id: `${id}-${index}-answer`, label: 'Ваша відповідь', bind: `${bind}.${index}.answer`, value: row.answer, size: 'short' })}
</div>`);
  const add = rows.length < MAX_ROWS
    ? `<p><button type="button" class="btn btn--ghost btn--small" id="${id}-add" data-action="qa-add" data-key="${esc(field.key)}">Додати запитання</button></p>`
    : '';
  return `<div class="stack"><p class="field__label">${esc(field.label)}</p>${items.join('\n')}${add}</div>`;
}

function fieldHtml(letter, field, params) {
  const id = `x-${letter.id}-${field.key}`;
  const bind = `extra.${letter.id}.${field.key}`;
  const value = params[field.key];
  const hint = field.hint || '';
  if (field.type === 'date') return inputField({ id, label: field.label, bind, value: value || '', type: 'date', hint });
  if (field.type === 'textarea') return textareaField({ id, label: field.label, bind, value: value || '', hint, size: 'short' });
  if (field.type === 'checkbox') return checkField({ id, bind, checked: value === true, label: field.label });
  if (field.type === 'lines') return textareaField({ id, label: field.label, bind, value: (value || []).join('\n'), hint, size: 'short', maxlength: MAX_LINES_TEXT });
  if (field.type === 'qa') return rowsHtml(letter, field, value || []);
  return inputField({ id, label: field.label, bind, value: value || '', hint });
}

// Дату й номер запиту питають лише листи, що відповідають на конкретний запит банку.
function requestFields(c, letter) {
  if (!letter.usesRequest) return '';
  return `<div class="form-grid form-grid--2">
${inputField({ id: 'lr-date', label: 'Дата запиту банку', bind: 'request.date', value: c.request.date, optional: true, hint: requestDateHint(c), ...pastDate(c.request.date) })}
${inputField({ id: 'lr-number', label: 'Номер запиту', bind: 'request.number', value: c.request.number, optional: true, maxlength: 60 })}
</div>`;
}

function formHtml(c, letter) {
  const p = c.profile;
  const params = c.extra[letter.id] || {};
  return `<section class="card stack">
<h2>Хто пише</h2>
${segField({ legend: 'Рахунок, про який ідеться', idPrefix: 'lp-who', bind: 'who', value: c.who, options: WHO_OPTIONS })}
${switchNote(c, { outside: true })}
<div class="form-grid form-grid--2">
${inputField({ id: 'lp-name', label: 'Прізвище, ім’я, по батькові', bind: 'profile.name', value: p.name, autocomplete: 'name' })}
${inputField({ id: 'lp-bank', label: 'Банк, якому пишете', bind: 'profile.bank', value: p.bank, list: 'lp-bank-list' })}
${inputField({ id: 'lp-taxid', label: 'РНОКПП', bind: 'profile.taxId', value: p.taxId, optional: true, inputmode: 'numeric', maxlength: 20, check: 'taxid', error: taxIdProblem(p.taxId) })}
${inputField({ id: 'lp-account', label: 'Рахунок (IBAN) або картка', bind: 'profile.account', value: p.account, optional: true, hint: ACCOUNT_HINT })}
${inputField({ id: 'lp-phone', label: 'Телефон', bind: 'profile.phone', value: p.phone, optional: true, type: 'tel', autocomplete: 'tel' })}
${inputField({ id: 'lp-email', label: 'Електронна пошта', bind: 'profile.email', value: p.email, optional: true, type: 'email', autocomplete: 'email' })}
${inputField({ id: 'lp-address', label: 'Адреса проживання', bind: 'profile.address', value: p.address, optional: true, className: 'span-all', autocomplete: 'street-address' })}
</div>
<datalist id="lp-bank-list">${BANKS.map((bank) => `<option value="${esc(bank)}"></option>`).join('')}</datalist>
</section>
<section class="card stack">
<h2>${esc(letter.title)}</h2>
<p class="muted">${esc(letter.when)}</p>
${letter.note ? `<div class="notice notice--warn" id="letter-note"><p class="notice__title">Перш ніж надсилати</p><p>${esc(letter.note)}</p></div>` : ''}
${requestFields(c, letter)}
${letter.fields.map((field) => fieldHtml(letter, field, params)).join('\n')}
</section>`;
}

// Попередній перегляд. Платний лист до оплати показано лише початком: решти в розмітці сторінки немає.
function previewHtml(c, view) {
  const letter = extraLetterById(view.local.letter || '');
  if (!letter) return '';
  const found = refusedFor(c, letter);
  if (found) {
    return `<div class="notice notice--warn" id="extra-refused"><p class="notice__title">Лист не складено</p><p>У листі згадано ${esc(quoted(found.words))}${found.soft ? `: ${esc(alikeNote(found.words))}` : ''}. Пояснень щодо криптовалюти та P2P-обміну сервіс не складає: для них потрібен юрист, який працює з банками. ${esc(refusalAdvice(letter, found))}</p></div>`;
  }
  const blocks = letterBlocks(c, letter);
  if (locked(letter)) {
    return `<div class="paper paper--clip" id="extra-preview">${blocksToHtml(leadBlocks(blocks, 1))}</div>
<p class="small muted" id="extra-clip-note">Повний текст листа відкриється після оплати.</p>`;
  }
  return `<div class="paper" id="extra-preview">${blocksToHtml(blocks)}</div>`;
}

function gateHtml(c, letter) {
  // Для справи, якої сервіс не оформлює, оплату вимкнено: посилання на оплату вело б у глухий кут.
  if (refusals(c).length) {
    return `<div class="notice notice--warn" id="extra-gate"><p class="notice__title">Цей лист входить до ${esc(TIER_NAMES[letter.tier])}</p><p>Оплату вимкнено, доки у справі є операції або згадки, з якими сервіс не працює: криптовалюта чи P2P-обмін. Де саме згадка і що з нею зробити, показує <a id="to-check" href="${esc(linkTo('paket/'))}">перевірка на сторінці пакета</a>.${reasonLetterFits(c) ? ` Якщо банк обмежив операції й не написав, яких пояснень і документів чекає, безкоштовний лист «${esc(extraLetterById('reason').title)}» зі списку вище можна скласти й зараз.` : ''}</p></div>`;
  }
  // Хто вже оплатив дешевший варіант (лист або пакет), доплачує лише різницю в ціні.
  const owned = loadUnlock(getStorage());
  const upgrade = Boolean(owned);
  const amount = esc(priceLabel(planPrice(CONFIG.prices, findPlan(letter.tier, owned))));
  const price = upgrade
    ? `${OWNED_NAMES[owned]} ви вже оплатили, тож доплата становить ${amount}.`
    : `Пакет коштує ${amount}.`;
  return `<div class="notice notice--info" id="extra-gate"><p class="notice__title">Цей лист входить до ${esc(TIER_NAMES[letter.tier])}</p><p>${price} Після оплати лист відкриється повністю, і його можна буде завантажити. <a id="to-gate" href="${esc(linkTo('paket/', upgrade ? 'upgrade' : ''))}">${upgrade ? 'Перейти до доплати' : 'Перейти до оплати'}</a></p></div>`;
}

// Видача листа: що ще заповнити, підтвердження правдивості й кнопки. Оновлюється під час введення:
// щойно є ім'я й банк, лист можна підтвердити й забрати. Якщо в листі згадано криптовалюту, видавати нічого.
function actionsHtml(c, view) {
  const letter = extraLetterById(view.local.letter || '');
  if (!letter || refusedFor(c, letter)) return '';
  if (locked(letter)) return `<section class="card stack">${gateHtml(c, letter)}</section>`;

  const todo = missing(c);
  const sure = confirmed(c, letter, view);
  // Сіра кнопка посилається на рядки над нею, які кажуть, чому вона сіра: чого бракує в листі й що його не підтверджено.
  const why = [todo.length ? 'extra-todo' : '', sure ? '' : 'extra-truth-hint'].filter(Boolean).join(' ');
  const off = why ? ` disabled aria-describedby="${why}"` : '';
  const parts = [];
  if (todo.length) parts.push(`<ul id="extra-todo">${todo.map((item) => `<li>${esc(item)}</li>`).join('')}</ul>`);
  // Тег HTML у тексті листа сервіс не вирізає, а показує: що писати у своєму листі, вирішує людина.
  const tag = htmlTag([c.profile, c.request.number, c.extra[letter.id]]);
  if (tag) parts.push(`<p class="small" id="extra-html-note">У тексті листа є тег HTML «${esc(tag)}». У Word він лишиться звичайним текстом: приберіть його.</p>`);
  if (CONFIG.mode === 'prelaunch' && letter.tier !== 'free') {
    parts.push(`<p class="small" id="extra-free-note"><strong>Поки триває тестовий запуск, цей лист безкоштовний.</strong> Після запуску оплати він входитиме до ${esc(TIER_NAMES[letter.tier])} за ${esc(priceLabel(CONFIG.prices[letter.tier]))}.</p>`);
  }
  parts.push(`<div class="stack stack--tight">
${checkField({ id: 'extra-truth', local: 'truth', rerender: true, checked: sure, strong: true, label: 'Підтверджую, що всі відомості в листі правдиві', describedby: sure ? '' : 'extra-truth-hint' })}
${sure ? '' : '<p class="field__hint" id="extra-truth-hint">Поки позначки немає, кнопки нижче неактивні: сервіс видає лист лише після підтвердження, що він описує те, що було насправді.</p>'}
</div>`);
  parts.push(`<div class="btn-row">
<button type="button" class="btn" id="dl-extra" data-action="download"${off}>Завантажити у Word</button>
<button type="button" class="btn btn--ghost" id="copy-extra" data-action="copy"${off}>Скопіювати текст</button>
${canPrint() ? `<button type="button" class="btn btn--ghost" id="print-extra" data-action="print"${off}>Друк або PDF</button>` : ''}
</div>`);
  if (view.local.saveNote) parts.push(`<p id="dl-status" role="status"><strong>${esc(SAVE_NOTES[view.local.saveNote])}</strong></p>`);
  return `<section class="card stack">${parts.join('\n')}</section>`;
}

function render(c, view) {
  const letter = chosen(view);
  syncAddress(view, letter);
  if (!letter) {
    return `<div class="stack stack--loose">${listHtml(null)}<p class="muted" id="extra-empty">Оберіть лист зі списку вище.</p>${dataBox(view)}</div>`;
  }
  return `<div class="stack stack--loose">
${listHtml(letter)}
<div class="stack stack--loose" id="extra-form">
${formHtml(c, letter)}
<section class="stack">
<h2 class="sub">Попередній перегляд</h2>
<div class="stack stack--tight" data-live="preview">${previewHtml(c, view)}</div>
</section>
<div data-live="actions">${actionsHtml(c, view)}</div>
</div>
${dataBox(view)}
</div>`;
}

// Лист, який можна видати просто зараз: обраний, оплачений (якщо треба), з іменем та банком,
// без згадок криптовалюти і з підтвердженням правдивості саме цього тексту.
function ready(view) {
  const c = getCase();
  const letter = extraLetterById(view.local.letter || '');
  if (!letter || locked(letter) || missing(c).length || refusedFor(c, letter) || !confirmed(c, letter, view)) return null;
  return { c, letter };
}

// Прапорець правдивості запам'ятовує текст листа, який людина підтвердила.
function onLocal(name, view) {
  if (name !== 'truth') return;
  const letter = extraLetterById(view.local.letter || '');
  view.local.truthFor = view.local.truth && letter ? signature(getCase(), letter) : '';
}

const actions = {
  ...dataActions(),
  async download(target, view) {
    const current = ready(view);
    if (!current) return;
    const today = todayIso();
    const bytes = buildDocx(letterBlocks(current.c, current.letter), { title: current.letter.file, date: today });
    const result = await saveFile(`${fileStem(current.letter.file, current.c.profile.name, today)}.docx`, bytes, DOCX_MIME);
    const note = SAVE_NOTES[result] ? result : '';
    if (note !== (view.local.saveNote || '')) {
      view.local.saveNote = note;
      view.render();
    }
  },
  async copy(target, view) {
    const current = ready(view);
    if (!current) return;
    const ok = await copyText(blocksToText(letterBlocks(current.c, current.letter)));
    toast(ok ? 'Текст скопійовано.' : 'Не вдалося скопіювати. Виділіть текст на сторінці й скопіюйте вручну.');
  },
  print(target, view) {
    const current = ready(view);
    if (current) printHtml(blocksToHtml(letterBlocks(current.c, current.letter)));
  },
  'qa-add': (target, view) => {
    const letter = extraLetterById(view.local.letter || '');
    if (!letter) return;
    const next = addExtraRow(getCase(), letter.id, target.dataset.key);
    replaceCase(next, view);
    view.render();
    const rows = (next.extra[letter.id] || {})[target.dataset.key] || [];
    const field = document.getElementById(`x-${letter.id}-${target.dataset.key}-${rows.length - 1}-question`);
    if (field) field.focus();
  },
  'qa-remove': (target, view) => {
    const letter = extraLetterById(view.local.letter || '');
    if (!letter) return;
    replaceCase(removeExtraRow(getCase(), letter.id, target.dataset.key, Number(target.dataset.index)), view);
    view.render();
  },
};

export function lettersView(el) {
  return createView(el, { render, actions, onLocal, live: { preview: previewHtml, actions: actionsHtml }, checks: { taxid: taxIdProblem, ...PAST_CHECK } });
}
