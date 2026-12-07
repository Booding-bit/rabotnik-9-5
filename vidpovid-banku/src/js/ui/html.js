// Будівельники розмітки для форм. Усе, що ввела людина, проходить через esc().
// Кожен елемент керування має сталий id, щоб після перемальовування фокус повертався на місце.
import { esc } from '../blocks.js';
import { plural } from '../format.js';

function attr(name, value) {
  if (value === false || value === null || value === undefined || value === '') return '';
  if (value === true) return ` ${name}`;
  return ` ${name}="${esc(value)}"`;
}

export function attrs(map) {
  return Object.entries(map).map(([name, value]) => attr(name, value)).join('');
}

// error: null — у поля немає місця для зауваження; рядок (навіть порожній) — місце є, і його можна заповнити без перемальовування.
// ask — прохання до поля, яке не можна лишати порожнім: воно видне, поки поле порожнє (askHidden — уже заповнено).
// Це не помилка: людина ще нічого не зробила не так, тож і вигляд у нього спокійний.
// hidden — поле є в розмітці, але сховане (наприклад, гривневий еквівалент, поки валюта операції гривня).
// after — розмітка одразу під полем (наприклад, залишок місця в довгому тексті).
function wrap({ id, label, hint, optional, control, className, error = null, ask = '', askHidden = false, hidden = false, after = '' }) {
  const mark = optional ? ' <span class="muted">(необов’язково)</span>' : '';
  const note = hint ? `<p class="field__hint" id="${esc(id)}-hint">${esc(hint)}</p>` : '';
  const problem = error === null ? '' : `<p class="field__error" id="${esc(id)}-error" role="alert"${error ? '' : ' hidden'}>${esc(error)}</p>`;
  const request = ask ? `<p class="field__ask" id="${esc(id)}-ask"${askHidden ? ' hidden' : ''}>${esc(ask)}</p>` : '';
  return `<div class="field${className ? ` ${esc(className)}` : ''}" id="${esc(id)}-field"${hidden ? ' hidden' : ''}><label class="field__label" for="${esc(id)}">${esc(label)}${mark}</label>${control}${after}${problem}${request}${note}</div>`;
}

function describedBy(id, hint, error, ask = '') {
  return [hint ? `${id}-hint` : '', error !== null ? `${id}-error` : '', ask ? `${id}-ask` : ''].filter(Boolean).join(' ');
}

// need — прохання для поля, яке не можна лишати порожнім: воно видне, поки поле порожнє, і зникає під час введення.
// check — назва перевірки формату (екран дає саму перевірку): зауваження з'являється в місці для помилки, коли поле залишено.
// after — готова розмітка одразу під полем (наприклад, підказки на вибір).
export function inputField({
  id, label, bind = '', local = '', value = '', type = 'text', hint = '', optional = false, placeholder = '',
  autocomplete = 'off', inputmode = '', maxlength = 300, list = '', className = '', min = '', max = '', money = false, field = '',
  error = null, hidden = false, ccySelect = '', ccyExtra = '', need = '', check = '', after = '',
}) {
  const isDate = type === 'date';
  const text = value === null || value === undefined ? '' : String(value);
  const control = `<input class="input"${attrs({
    id,
    type,
    'data-bind': bind,
    'data-local': local,
    'data-field': field,
    'data-money': money,
    'data-ccy-select': ccySelect,
    'data-ccy-extra': ccyExtra,
    'data-need': Boolean(need),
    'data-check': check,
    'aria-required': need ? 'true' : '',
    'aria-invalid': error ? 'true' : '',
    value: text,
    placeholder,
    autocomplete,
    inputmode,
    list,
    maxlength: isDate || type === 'number' ? '' : maxlength,
    // Межі не дають ввести рік із п'яти цифр.
    min: isDate ? min || '2000-01-01' : min,
    max: isDate ? max || '2099-12-31' : max,
    'aria-describedby': describedBy(id, hint, error, need),
  })}>`;
  return wrap({ id, label, hint, optional, control, className, error, ask: need, askHidden: text.trim() !== '', hidden, after });
}

const FULL_NOTE = 'Поле заповнене: більше тексту воно не вмістить. Якщо ви вставляли довший текст, перевірте, чи він не обірвався.';

// Скільки місця лишилося в довгому полі: left — рядок про залишок, коли місце закінчується; full — повідомлення, що його немає.
// Браузер зайвого тексту не приймає й нічого про це не каже, тож каже поле.
// Перехід на новий рядок рахуємо за два знаки, як найсуворіші браузери: краще попередити на кілька знаків раніше,
// ніж показувати залишок, якого вже не набрати.
export function roomNote(text, max) {
  if (!(max > 0)) return { left: '', full: '' };
  const room = max - text.length - (text.match(/\n/g) || []).length;
  if (room <= 0) return { left: '', full: FULL_NOTE };
  if (room > Math.max(20, Math.round(max / 10))) return { left: '', full: '' };
  return { left: `${plural(room, ['Залишився', 'Залишилося', 'Залишилося'])} ${room} ${plural(room, ['знак', 'знаки', 'знаків'])} із ${max}.`, full: '' };
}

// Під довгим полем є два місця: для залишку (-count) і для повідомлення, що поле заповнене (-full).
// Друге не ховається ніколи, лише буває порожнім: так програма читання з екрана помічає, що в ньому з'явився текст.
export function textareaField({
  id, label, bind = '', local = '', value = '', hint = '', optional = false, placeholder = '', size = '', maxlength = 1000, className = '', field = '',
}) {
  const text = value === null || value === undefined ? '' : String(value);
  const room = roomNote(text, maxlength);
  const control = `<textarea class="input${size ? ` input--${esc(size)}` : ''}"${attrs({
    id,
    'data-bind': bind,
    'data-local': local,
    'data-field': field,
    placeholder,
    maxlength,
    'aria-describedby': [hint ? `${id}-hint` : '', `${id}-count`].filter(Boolean).join(' '),
  })}>${esc(text)}</textarea>`;
  const after = `<p class="field__hint" id="${esc(id)}-count"${room.left ? '' : ' hidden'}>${esc(room.left)}</p><p class="field__full" id="${esc(id)}-full" role="status">${esc(room.full)}</p>`;
  return wrap({ id, label, hint, optional, control, className, after });
}

// options: [{ value, label }]; empty — підпис порожнього варіанта.
export function selectField({
  id, label, bind = '', local = '', value = '', options, hint = '', optional = false, empty = '', className = '', field = '',
}) {
  const items = [];
  if (empty) items.push(`<option value=""${value === '' ? ' selected' : ''}>${esc(empty)}</option>`);
  for (const option of options) {
    items.push(`<option value="${esc(option.value)}"${String(option.value) === String(value) ? ' selected' : ''}>${esc(option.label)}</option>`);
  }
  const control = `<select class="input"${attrs({
    id,
    'data-bind': bind,
    'data-local': local,
    'data-field': field,
    'aria-describedby': hint ? `${id}-hint` : '',
  })}>${items.join('')}</select>`;
  return wrap({ id, label, hint, optional, control, className });
}

// Перемикач із кількох варіантів. options: [{ value, label }]; id кожного варіанта: `${idPrefix}-${value}`.
export function segField({
  legend, idPrefix, bind = '', local = '', value, options, small = false, marks = false, bool = false, className = '', field = '', hideLegend = false,
}) {
  const items = options.map((option) => {
    const checked = String(option.value) === String(value);
    return `<label class="seg__item"><input${attrs({
      type: 'radio',
      name: idPrefix,
      id: `${idPrefix}-${option.id || option.value}`,
      value: String(option.value),
      'data-bind': bind,
      'data-local': local,
      'data-field': field,
      'data-bool': bool,
      checked,
    })}><span${marks ? ` data-mark="${esc(option.value)}"` : ''}>${esc(option.label)}</span></label>`;
  });
  const classes = `seg${small ? ' seg--small' : ''}${marks ? ' seg--marks' : ''}`;
  return `<fieldset class="field${className ? ` ${esc(className)}` : ''}"><legend${hideLegend ? ' class="sr-only"' : ''}>${esc(legend)}</legend><div class="${classes}">${items.join('')}</div></fieldset>`;
}

// rerender — прапорець, що не належить до справи (local), після зміни перемальовує екран.
// describedby — id рядка, який пояснює прапорець: програма читання з екрана читає його разом із написом.
export function checkField({ id, bind = '', local = '', checked = false, label, strong = false, field = '', rerender = false, describedby = '' }) {
  return `<label class="check${strong ? ' check--strong' : ''}"><input${attrs({
    type: 'checkbox',
    id,
    'data-bind': bind,
    'data-local': local,
    'data-field': field,
    'data-rerender': rerender,
    'aria-describedby': describedby,
    checked,
  })}><span>${esc(label)}</span></label>`;
}

// Кнопок з однаковим написом на сторінці буває кілька («Скопіювати текст» під кожним документом).
// Програмі читання з екрана кнопка називає ще й те, чого вона стосується; видимий напис лишається коротким.
export function namedLabel(label, about) {
  return `${attr('aria-label', `${label}: ${about}`)}>${esc(label)}`;
}

export function sourceLinks(refs, lead = 'Джерела') {
  if (!refs || refs.length === 0) return '';
  const links = refs.map((ref) => `<a href="${esc(ref.url)}" rel="noopener noreferrer" target="_blank" title="${esc(ref.title)}">${esc(ref.label)}</a>`);
  return `<p class="source-list">${esc(lead)}: ${links.join('; ')}.</p>`;
}
