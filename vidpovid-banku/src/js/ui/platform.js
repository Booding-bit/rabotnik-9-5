// Усе, що залежить від місця, де відкрито сервіс: звичайний сайт зі сторінками
// чи перегляд одним файлом (усі екрани в одному документі, перехід за якорем).
import { pickStorage } from '../store.js';

let single = false;
let store = { storage: null, kind: 'memory' };
let downloadsReady = null;
let toastTimer = null;
const notes = new Map();

export function initPlatform() {
  single = window.__SITE_MODE === 'single';
  store = pickStorage(window);
  // Посилання може нести щось на наступний екран: «Виправити» несе поле, до якого веде,
  // кнопка на сторінці ситуації несе саму ситуацію. Запам'ятовуємо це на час переходу.
  document.addEventListener('click', (event) => {
    const link = event.target instanceof Element ? event.target.closest('a[data-focus], a[data-pick]') : null;
    if (!link) return;
    if (link.dataset.focus) rememberHop('focus', link.dataset.focus);
    if (link.dataset.pick) rememberHop('pick', link.dataset.pick);
  }, true);
  if (single && window.claude && typeof window.claude.use === 'function') {
    try {
      downloadsReady = Promise.resolve(window.claude.use('downloads')).catch(() => null);
    } catch {
      downloadsReady = Promise.resolve(null);
    }
  }
}

export function isSingle() {
  return single;
}

export function getStorage() {
  return store.storage;
}

export function storageKind() {
  return store.kind;
}

function screenId(path) {
  return path === '' ? 'home' : path.replace(/\/$/, '').replace(/\//g, '-');
}

// Адреса сторінки сервісу: шлях як у збирача ('' для головної, 'servis/'), якір потрібен для кроків конструктора.
export function linkTo(path, anchor = '') {
  if (single) return `#${screenId(path)}${anchor && path === 'servis/' ? `-${anchor}` : ''}`;
  const root = document.body.dataset.root || './';
  return `${root}${path}${anchor ? `#${anchor}` : ''}`;
}

export function go(path, anchor = '') {
  const target = linkTo(path, anchor);
  if (single) window.location.hash = target;
  else window.location.href = target;
}

function knownScreens() {
  return Array.from(document.querySelectorAll('main > section[data-screen]'), (section) => section.dataset.screen);
}

// Де зараз людина. У перегляді одним файлом незнайомий якір (наприклад, #main) означає «лишаємося на місці».
export function currentRoute() {
  const hash = window.location.hash.replace(/^#/, '');
  if (!single) return { screen: document.body.dataset.screen || '', anchor: hash };
  if (!hash) return { screen: 'home', anchor: '' };
  if (knownScreens().includes(hash)) return { screen: hash, anchor: '' };
  if (hash.startsWith('servis-')) return { screen: 'servis', anchor: hash.slice(7) };
  return null;
}

export function apiEndpoint() {
  return `${document.body.dataset.root || './'}api/pay`;
}

// Що посилання несе на наступний екран: поле, у яке поставити фокус (focus), або ситуацію, яку позначити в розборі (pick).
const HOP_KEYS = { focus: 'vb.focus', pick: 'vb.pick' };
const HOP_SECONDS = 15;

// Примітка живе в пам'яті сторінки, а для переходу на іншу сторінку сайту ще й у сховищі вкладки.
// Стара примітка не діє: інакше вона спрацювала б під час пізнішого переходу, з яким не пов'язана.
function rememberHop(kind, id) {
  const note = JSON.stringify({ id, at: Date.now() });
  notes.set(kind, note);
  try {
    window.sessionStorage.setItem(HOP_KEYS[kind], note);
  } catch {
    // Сховище вкладки недоступне: досить пам'яті сторінки.
  }
}

// Забирає примітку: повертає те, що в ній записано, або порожній рядок.
function takeHop(kind) {
  let note = notes.get(kind) || '';
  notes.delete(kind);
  try {
    note = note || window.sessionStorage.getItem(HOP_KEYS[kind]) || '';
    window.sessionStorage.removeItem(HOP_KEYS[kind]);
  } catch {
    // Нема чого забирати.
  }
  try {
    const { id, at } = JSON.parse(note);
    const fresh = Number.isFinite(at) && Date.now() - at >= 0 && Date.now() - at < HOP_SECONDS * 1000;
    return fresh && typeof id === 'string' && /^[A-Za-z0-9_-]{1,80}$/.test(id) ? id : '';
  } catch {
    return '';
  }
}

// Поле, до якого вело посилання «Виправити»: його id або порожній рядок.
export function takeFocus() {
  return takeHop('focus');
}

// Ситуація, зі сторінки якої людина перейшла до розбору: її id або порожній рядок.
export function takePick() {
  return takeHop('pick');
}

// Коротка примітка, яку один екран лишає іншому (наприклад, який лист відкрити).
export function setNote(key, value) {
  notes.set(key, value);
}

export function takeNote(key) {
  const value = notes.get(key);
  notes.delete(key);
  return value;
}

export function toast(text) {
  let box = document.getElementById('toast');
  if (!box) {
    box = document.createElement('div');
    box.id = 'toast';
    box.className = 'toast';
    box.setAttribute('role', 'status');
    box.setAttribute('aria-live', 'polite');
    document.body.appendChild(box);
  }
  box.textContent = text;
  box.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { box.hidden = true; }, 4000);
}

// Зберігає файл на пристрої. Повертає 'saved', 'declined' (людина відмовилася),
// 'unavailable' (тут файли зберегти не можна) або 'failed'.
export async function saveFile(filename, bytes, mime) {
  const blob = new Blob([bytes], { type: mime });
  if (downloadsReady) {
    const downloads = await downloadsReady;
    if (!downloads) return 'unavailable';
    try {
      await downloads.save({ filename, data: blob });
      return 'saved';
    } catch (error) {
      if (error && error.code === 'declined') return 'declined';
      return error && error.code === 'unavailable' ? 'unavailable' : 'failed';
    }
  }
  try {
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = filename;
    link.hidden = true;
    document.body.appendChild(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(url), 30000);
    return 'saved';
  } catch {
    return 'failed';
  }
}

export async function copyText(text) {
  try {
    if (navigator.clipboard && window.isSecureContext) {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch {
    // Браузер не дав доступу до буфера: пробуємо старий спосіб.
  }
  try {
    const area = document.createElement('textarea');
    area.value = text;
    area.setAttribute('readonly', '');
    area.className = 'sr-only';
    document.body.appendChild(area);
    area.select();
    const ok = document.execCommand('copy');
    area.remove();
    return ok;
  } catch {
    return false;
  }
}

// Друк працює лише на звичайному сайті: у перегляді одним файлом вікно друку заблоковано.
export function canPrint() {
  return !single && typeof window.print === 'function';
}

export function printHtml(html) {
  let root = document.getElementById('print-root');
  if (!root) {
    root = document.createElement('div');
    root.id = 'print-root';
    document.body.appendChild(root);
  }
  root.innerHTML = `<div class="paper">${html}</div>`;
  document.documentElement.classList.add('is-printing');
  const done = () => {
    document.documentElement.classList.remove('is-printing');
    root.innerHTML = '';
    window.removeEventListener('afterprint', done);
  };
  window.addEventListener('afterprint', done);
  window.print();
}
