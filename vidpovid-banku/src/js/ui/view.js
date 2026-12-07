// Спільна поведінка екранів. Екран описує, як намалювати себе рядком розмітки, а цей модуль:
// - записує у справу значення полів із data-bind;
// - поки людина друкує, оновлює лише «живі» ділянки (data-live), щоб не збивати фокус і курсор;
// - після вибору у списку, перемикачі чи прапорці перемальовує екран і повертає фокус на той самий елемент;
// - передає натискання кнопок із data-action у дії екрана;
// - повідомляє екран (onLocal) про зміну його власних значень із data-local;
// - показує під довгим полем, скільки місця лишилося, а під полем із перевіркою формату (data-check) зауваження.
import { formatMoney } from '../format.js';
import { parseMoneyInput, parseHryvniaInput, MONEY_ERRORS } from '../money.js';
import { getCase, applyField, subscribe } from './state.js';
import { roomNote } from './html.js';

function controlValue(control) {
  if (control.type === 'checkbox') return control.checked;
  if (control.dataset.bool !== undefined) return control.value === '1';
  return control.value;
}

function isChoice(control) {
  return control.tagName === 'SELECT' || control.type === 'checkbox' || control.type === 'radio';
}

// Назва, під якою екран пам'ятає нечитабельну суму поля: { text, reason }.
export function badMoneyKey(id) {
  return `bad:${id}`;
}

// Поле суми. Поки людина друкує, зауваження лише знімається; з'являється воно, коли поле залишено (final).
// Екран не перемальовується: це збило б фокус саме в мить переходу до наступного поля.
function checkMoney(control, view, final) {
  const parsed = control.dataset.money === 'uah' ? parseHryvniaInput(control.value) : parseMoneyInput(control.value);
  const key = badMoneyKey(control.id);
  const bad = !parsed.ok && parsed.reason !== 'empty';
  if (!bad) delete view.local[key];
  else if (final) view.local[key] = { text: control.value, reason: parsed.reason };
  else if (view.local[key]) view.local[key].text = control.value;
  const remark = view.local[key];
  const slot = document.getElementById(`${control.id}-error`);
  if (slot) {
    slot.textContent = remark ? MONEY_ERRORS[remark.reason] : '';
    slot.hidden = !remark;
  }
  if (remark) control.setAttribute('aria-invalid', 'true');
  else control.removeAttribute('aria-invalid');

  // Валюта, набрана поруч із числом («12000$»), одразу видна у списку валют.
  if (parsed.ok && parsed.ccy && control.dataset.ccySelect) {
    const select = document.getElementById(control.dataset.ccySelect);
    if (select) select.value = parsed.ccy;
    const extra = document.getElementById(control.dataset.ccyExtra || '');
    if (extra) extra.hidden = parsed.ccy === 'UAH';
  }
  return parsed;
}

// Поле, яке не можна лишати порожнім (data-need): прохання під ним видне, поки воно порожнє.
function checkNeeded(control) {
  const slot = document.getElementById(`${control.id}-ask`);
  if (slot) slot.hidden = control.value.trim() !== '';
}

// Довге поле показує, скільки місця лишилося, коли воно закінчується, і каже, коли місця вже немає.
function showRoom(control) {
  const count = document.getElementById(`${control.id}-count`);
  const full = document.getElementById(`${control.id}-full`);
  if (!count || !full) return;
  const room = roomNote(control.value, control.maxLength);
  count.textContent = room.left;
  count.hidden = !room.left;
  if (full.textContent !== room.full) full.textContent = room.full;
}

// Поле з перевіркою формату (data-check), саму перевірку дає екран. Як і в суми: поки людина друкує,
// зауваження лише знімається; з'являється воно, коли поле залишено (final).
function checkFormat(control, checks, final) {
  const test = checks && checks[control.dataset.check];
  const slot = document.getElementById(`${control.id}-error`);
  if (!test || !slot) return;
  const remark = test(control.value);
  if (remark && !final && slot.hidden) return;
  slot.textContent = remark;
  slot.hidden = !remark;
  if (remark) control.setAttribute('aria-invalid', 'true');
  else control.removeAttribute('aria-invalid');
}

export function createView(el, spec) {
  const view = { el, shown: false, route: null, local: {} };
  const lastLive = new WeakMap();

  view.render = () => {
    if (!view.shown) return;
    const active = document.activeElement;
    const focusId = active && el.contains(active) ? active.id : '';
    let caret = null;
    try {
      if (focusId && typeof active.selectionStart === 'number') caret = [active.selectionStart, active.selectionEnd];
    } catch {
      caret = null;
    }

    el.innerHTML = spec.render(getCase(), view);

    if (focusId) {
      const again = document.getElementById(focusId);
      if (again) {
        again.focus({ preventScroll: true });
        try {
          if (caret) again.setSelectionRange(caret[0], caret[1]);
        } catch {
          // У цього поля немає текстового курсора.
        }
      }
    }
  };

  view.refreshLive = () => {
    if (!view.shown || !spec.live) return;
    const c = getCase();
    for (const region of el.querySelectorAll('[data-live]')) {
      const make = spec.live[region.dataset.live];
      if (!make) continue;
      const next = make(c, view, region.dataset.liveArg || '');
      if (lastLive.get(region) === next) continue;
      region.innerHTML = next;
      lastLive.set(region, next);
    }
  };

  view.show = (route) => {
    const opened = !view.shown;
    const moved = Boolean(view.shown && route && view.route && route.anchor !== view.route.anchor);
    view.shown = true;
    if (route) view.route = route;
    view.render();
    if (moved && spec.onMove) spec.onMove(view);
    // Екран щойно відкрили (сторінка завантажилась або сюди перейшли з іншого екрана).
    if (opened && spec.onOpen) spec.onOpen(view);
  };

  view.hide = () => {
    view.shown = false;
    el.innerHTML = '';
  };

  // Браузер повернув сторінку з пам'яті після кнопки «Назад»: вона така, якою була в мить відходу.
  // Екран може підправити те, що тоді застигло (наприклад, кнопки, вимкнені на час переходу до банку).
  view.back = () => {
    if (view.shown && spec.onBack) spec.onBack(view);
  };

  el.addEventListener('input', (event) => {
    const control = event.target;
    if (!control.dataset) return;
    if (control.dataset.local) view.local[control.dataset.local] = controlValue(control);
    if (control.tagName === 'TEXTAREA') showRoom(control);
    if (!control.dataset.bind || isChoice(control)) return;
    applyField(control.dataset.bind, controlValue(control), view);
    if (control.dataset.money !== undefined) checkMoney(control, view, false);
    if (control.dataset.need !== undefined) checkNeeded(control);
    if (control.dataset.check) checkFormat(control, spec.checks, false);
    view.refreshLive();
  });

  el.addEventListener('change', (event) => {
    const control = event.target;
    if (!control.dataset) return;
    if (control.dataset.local) {
      view.local[control.dataset.local] = controlValue(control);
      // Екран може відгукнутися на зміну власного (не зі справи) значення ще до перемальовування.
      if (spec.onLocal) spec.onLocal(control.dataset.local, view);
    }
    if (control.dataset.bind && isChoice(control)) {
      applyField(control.dataset.bind, controlValue(control), view);
      view.render();
      return;
    }
    if (control.dataset.local && isChoice(control) && control.dataset.rerender !== undefined) {
      view.render();
      return;
    }
    if (control.dataset.check) checkFormat(control, spec.checks, true);
    if (control.dataset.money !== undefined) {
      // Після введення суму показуємо в тому вигляді, у якому вона піде в лист. Нечитабельну лишаємо як є, із зауваженням.
      const parsed = checkMoney(control, view, true);
      if (parsed.ok) control.value = formatMoney(parsed.amount);
    }
  });

  // Розкриті блоки <details> запам'ятовуємо, щоб вони не згорталися після перемальовування.
  el.addEventListener('toggle', (event) => {
    const block = event.target;
    if (block.dataset && block.dataset.open) view.local[block.dataset.open] = block.open;
  }, true);

  el.addEventListener('click', (event) => {
    const target = event.target.closest('[data-action]');
    if (!target || !el.contains(target)) return;
    const action = spec.actions && spec.actions[target.dataset.action];
    if (!action) return;
    event.preventDefault();
    action(target, view);
  });

  // Зміну, яку зробив інший екран або спільна кнопка, показуємо одразу.
  subscribe((c, origin) => {
    if (origin !== view && view.shown) view.render();
  });

  return view;
}
