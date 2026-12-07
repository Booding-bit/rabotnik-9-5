// Точка входу інтерфейсу. У браузері запускає екрани сервісу; поза браузером нічого не робить.
import { demoCase } from '../demo.js';
import { todayIso } from '../format.js';
import { caseHasContent } from '../case.js';
import { initPlatform, isSingle, getStorage, storageKind, currentRoute } from './platform.js';
import { initState, getCase, replaceCase, subscribe, flush, wipeCase, syncCase, onSaveResult, hasAside, closeExample } from './state.js';
import { startView } from './start.js';
import { analysisView } from './analysis-view.js';
import { builderView } from './builder.js';
import { packageView } from './package-view.js';
import { lettersView } from './letters-view.js';

const SEEN_KEY = 'vb.seen';
const FACTORIES = {
  start: startView,
  analysis: analysisView,
  builder: builderView,
  package: packageView,
  letters: lettersView,
};

const views = new Map();

function viewFor(mount) {
  if (!views.has(mount)) {
    const factory = FACTORIES[mount.dataset.mount];
    views.set(mount, factory ? factory(mount) : null);
  }
  return views.get(mount);
}

// Смуга «це приклад» над усіма екранами: її видно, поки у справі вигадані дані.
// Якщо на час прикладу відкладено справу людини, смуга каже про це й повертає її одним натисканням.
function renderDemoBar() {
  const main = document.getElementById('main');
  let bar = document.getElementById('demo-bar');
  if (!getCase().demo) {
    if (bar) bar.remove();
    return;
  }
  const kind = hasAside() ? 'aside' : 'plain';
  if (bar && bar.dataset.kind === kind) return;
  if (bar) bar.remove();
  bar = document.createElement('div');
  bar.id = 'demo-bar';
  bar.className = 'demo-bar';
  bar.dataset.kind = kind;
  if (kind === 'aside') {
    bar.innerHTML = '<div class="wrap"><span><strong>Це приклад із вигаданими даними.</strong> Вашу розпочату відповідь відкладено: вона повернеться, щойно ви закриєте приклад.</span><button type="button" class="btn btn--small btn--ghost" id="demo-back">Закрити приклад і повернути мою відповідь</button></div>';
    bar.querySelector('#demo-back').addEventListener('click', () => closeExample());
  } else {
    bar.innerHTML = '<div class="wrap"><span><strong>Це приклад із вигаданими даними.</strong> Його можна змінювати, щоб побачити, як працює сервіс.</span><button type="button" class="btn btn--small btn--ghost" id="demo-clear">Очистити приклад і почати свою відповідь</button></div>';
    bar.querySelector('#demo-clear').addEventListener('click', () => wipeCase());
  }
  main.prepend(bar);
}

function renderStorageNote() {
  if (isSingle() || storageKind() !== 'memory' || !document.querySelector('[data-mount]')) return;
  const note = document.createElement('div');
  note.id = 'storage-note';
  note.className = 'wrap section--tight';
  note.innerHTML = '<div class="notice notice--warn"><p>Ваш браузер не дозволяє сайтам зберігати дані, тому сервіс не зможе перенести введене між сторінками. Дозвольте збереження даних (cookie) для цього сайту й оновіть сторінку.</p></div>';
  document.getElementById('main').prepend(note);
}

// Браузер може відмовитися записувати посеред роботи (сховище переповнилося, людина заборонила сайтам зберігати дані).
// Введене тоді живе тільки на відкритій сторінці, і людина має дізнатися про це одразу, а не після переходу далі.
function renderSaveNote(saved) {
  let note = document.getElementById('save-note');
  if (saved) {
    if (note) note.remove();
    return;
  }
  if (note) return;
  note = document.createElement('div');
  note.id = 'save-note';
  note.className = 'wrap section--tight';
  note.setAttribute('role', 'alert');
  note.innerHTML = '<div class="notice notice--warn"><p>Браузер перестав зберігати дані сайту, тому останні зміни є тільки на цій сторінці. Не закривайте й не оновлюйте її, доки не збережете документи або не скопіюєте потрібний текст.</p></div>';
  document.getElementById('main').prepend(note);
}

// Перегляд одним файлом: показуємо один екран, решту ховаємо й спорожнюємо, щоб id полів не повторювалися.
function showScreen(route, { scroll = true } = {}) {
  let title = '';
  // Новий екран починаємо з початку ще до показу: далі екран сам може підвести до потрібного поля.
  if (scroll) window.scrollTo(0, 0);
  for (const section of document.querySelectorAll('main > section[data-screen]')) {
    const active = section.dataset.screen === route.screen;
    section.hidden = !active;
    if (active) title = section.dataset.title || '';
    const mount = section.querySelector('[data-mount]');
    const view = mount ? viewFor(mount) : null;
    if (!view) continue;
    if (active) view.show(route);
    else view.hide();
  }
  if (title) document.title = title;
}

function firstVisitDemo() {
  const storage = getStorage();
  let seen = false;
  try {
    seen = storage.getItem(SEEN_KEY) === '1';
    storage.setItem(SEEN_KEY, '1');
  } catch {
    seen = false;
  }
  // Приклад підставляємо лише на порожнє місце: справу, яка вже лежить у браузері, він не чіпає.
  if (!seen && !caseHasContent(getCase())) replaceCase(demoCase('person', todayIso()));
}

function boot() {
  initPlatform();
  initState();

  // Дані записуються з невеликою затримкою, тому перед відходом зі сторінки дописуємо їх одразу.
  window.addEventListener('pagehide', flush);
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden') flush();
  });
  document.addEventListener('click', (event) => {
    if (event.target.closest && event.target.closest('a[href]')) flush();
  }, true);

  onSaveResult(renderSaveNote);
  // Справу чи оплачений доступ могла змінити інша вкладка. Те саме стається, коли людина повертається кнопкою «Назад»
  // і браузер показує сторінку з пам'яті: поки її не було, наступна сторінка записала новіші дані.
  window.addEventListener('storage', () => syncCase());
  window.addEventListener('pageshow', (event) => {
    if (!event.persisted) return;
    syncCase();
    for (const view of views.values()) {
      if (view) view.back();
    }
  });

  subscribe(renderDemoBar);

  if (isSingle()) {
    firstVisitDemo();
    let current = currentRoute() || { screen: 'home', anchor: '' };
    showScreen(current, { scroll: false });
    window.addEventListener('hashchange', () => {
      const route = currentRoute();
      if (!route) return;
      const sameScreen = route.screen === current.screen;
      current = route;
      showScreen(route, { scroll: !sameScreen || route.anchor !== '' });
    });
  } else {
    const route = currentRoute();
    for (const mount of document.querySelectorAll('[data-mount]')) {
      const view = viewFor(mount);
      if (view) view.show(route);
    }
    // Кроки конструктора — це якорі однієї сторінки: кнопка «Назад» у браузері повертає на попередній крок.
    window.addEventListener('hashchange', () => {
      const next = currentRoute();
      for (const view of views.values()) {
        if (view) view.show(next);
      }
    });
    renderStorageNote();
  }
  renderDemoBar();
}

if (typeof document !== 'undefined') {
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot);
  else boot();
}
