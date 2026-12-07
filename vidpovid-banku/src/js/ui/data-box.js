// Блок «Ваші дані» внизу кожного екрана сервісу. В одному браузері сервіс тримає одну справу:
// тут її стирають, щоб почати нову, а на чужому комп'ютері прибирають разом з оплаченим доступом.
import { esc } from '../blocks.js';
import { caseHasContent } from '../case.js';
import { loadUnlockInfo, clearUnlock } from '../access.js';
import { pendingPayment, cancelPayment } from '../pay.js';
import { CODE_DAYS } from '../plans.js';
import { CONFIG } from '../config.js';
import { getCase, wipeCase, hasAside, closeExample } from './state.js';
import { getStorage, linkTo } from './platform.js';
import { checkField } from './html.js';

// Що з оплаченого лежить у цьому браузері: відкритий рівень, код оплати й розпочата оплата.
function paidHere() {
  if (CONFIG.mode !== 'paid') return { any: false, code: '' };
  const storage = getStorage();
  const info = loadUnlockInfo(storage);
  return { any: info.tier !== null || pendingPayment(storage) !== null, code: info.code };
}

// Чого сайт стерти не може: історії браузера. Після оплати за посиланням у ній лишається адреса повернення з ключем,
// після оплати через банк — адреса сторінки банку, яка містить номер рахунку (він і є кодом оплати).
// На спільному комп'ютері цими адресами можна було б знову відкрити куплене, тому про історію кажемо прямо.
const HISTORY_NOTES = {
  link: ' Якщо комп’ютер не ваш, очистіть також історію браузера: у ній могла лишитися адреса з ключем доступу.',
  mono: ' Якщо комп’ютер не ваш, очистіть також історію браузера: у ній могла лишитися адреса сторінки оплати, що містить код оплати.',
};

function wipedNote(kind) {
  if (kind === 'kept') return ['Ваші дані стерто з цього браузера.', ' Оплачений доступ лишився.'];
  if (kind === 'all') return ['Ваші дані й оплачений доступ стерто з цього браузера.', HISTORY_NOTES[CONFIG.pay.provider] || ''];
  return ['Ваші дані стерто з цього браузера.', ''];
}

function accessChoice(view, paid) {
  const back = paid.code
    ? `Доступ можна повернути протягом ${CODE_DAYS} днів від оплати за кодом оплати: спершу збережіть його зі сторінки пакета.`
    : 'Повернути доступ можна буде ключем доступу, якщо він у вас є.';
  return `${checkField({ id: 'wipe-access', local: 'wipeAccess', checked: view.local.wipeAccess === true, label: 'Стерти також оплачений доступ із цього браузера' })}
<p class="field__hint" id="wipe-access-hint">Позначте, якщо комп’ютер не ваш: інакше оплачене лишиться наступній людині. ${back}</p>`;
}

export function dataBox(view) {
  const c = getCase();
  const paid = paidHere();
  // Відкрито приклад, а власну відповідь людини відкладено: стирання забрало б і її, тож блок каже про це прямо
  // й першою пропонує її повернути.
  const example = c.demo === true && hasAside();
  // Після стирання людина могла почати нову справу: тоді повідомлення про стерте вже не до речі.
  if (view.local.wiped && caseHasContent(c)) view.local.wiped = '';
  let control = '';
  if (view.local.wiped) {
    const [title, rest] = wipedNote(view.local.wiped);
    control = `<div class="notice notice--ok" id="wiped-note" role="status" tabindex="-1"><p><strong>${title}</strong>${rest} <a href="${esc(linkTo('rozbir/'))}">Почати нову справу</a></p></div>`;
  } else if (view.local.wiping) {
    control = `<div class="stack stack--tight" id="wipe-ask">
<p><strong>${example ? 'Стерти приклад і вашу відкладену відповідь?' : 'Стерти все, що ви ввели?'}</strong> ${example ? 'Відповідь, яку ви заповнювали до прикладу, буде стерто, і повернути її не вдасться. ' : ''}Завантажені файли лишаться на вашому пристрої.</p>
${paid.any ? accessChoice(view, paid) : ''}
<div class="btn-row"><button type="button" class="btn btn--danger" id="wipe-yes" data-action="wipe-yes">Так, стерти</button>
<button type="button" class="btn btn--quiet" id="wipe-no" data-action="wipe-no">Ні, залишити</button></div>
</div>`;
  } else if (example) {
    control = `<p id="wipe-aside-note">Зараз відкрито приклад, а вашу власну відповідь відкладено: вона повернеться, щойно ви закриєте приклад.</p>
<div class="btn-row"><button type="button" class="btn" id="wipe-back" data-action="example-back">Закрити приклад і повернути мою відповідь</button>
<button type="button" class="btn btn--quiet" id="wipe" data-action="wipe">Стерти і приклад, і мою відкладену відповідь</button></div>`;
  } else if ((caseHasContent(c) && !c.demo) || paid.any || hasAside()) {
    control = '<p><button type="button" class="btn btn--ghost" id="wipe" data-action="wipe">Стерти дані й почати нову справу</button></p>';
  }
  return `<section class="stack" id="wipe-box">
<h2>Ваші дані</h2>
<p class="muted">Усе, що ви ввели, зберігається тільки в цьому браузері. В одному браузері сервіс тримає одну справу: щоб почати наступну, завантажте файли цієї та зітріть її. На чужому чи спільному комп’ютері зітріть дані після роботи. Завантажені файли лишаться на вашому пристрої.</p>
${control}
</section>`;
}

// Дії блока для екрана. onWiped(view) — що екранові треба прибрати у власному стані після стирання.
export function dataActions(onWiped = () => {}) {
  return {
    wipe(target, view) {
      view.local.wiping = true;
      view.local.wipeAccess = false;
      view.render();
      const yes = document.getElementById('wipe-yes');
      if (yes) yes.focus();
    },
    // Закриває приклад і повертає відкладену відповідь: нічого не стирається.
    'example-back': (target, view) => {
      view.local.wiping = false;
      closeExample();
      view.render();
      const again = document.getElementById('wipe');
      if (again) again.focus();
    },
    'wipe-no': (target, view) => {
      view.local.wiping = false;
      view.render();
      const again = document.getElementById('wipe');
      if (again) again.focus();
    },
    'wipe-yes': (target, view) => {
      const paid = paidHere();
      const all = paid.any && view.local.wipeAccess === true;
      view.local.wiping = false;
      view.local.wipeAccess = false;
      view.local.wiped = all ? 'all' : paid.any ? 'kept' : 'data';
      onWiped(view);
      if (all) {
        const storage = getStorage();
        clearUnlock(storage);
        cancelPayment(storage);
      }
      wipeCase();
      const note = document.getElementById('wiped-note');
      if (note) note.focus();
    },
  };
}
