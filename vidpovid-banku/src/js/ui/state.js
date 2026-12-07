// Поточна справа користувача й її збереження в браузері.
// Екрани не змінюють справу напряму: вони викликають applyField або replaceCase і отримують сповіщення.
import { loadCase, saveCase, clearCase, saveAside, loadAside, clearAside, STORAGE_KEY, ASIDE_KEY } from '../store.js';
import { UNLOCK_KEY } from '../access.js';
import { emptyCase, caseHasContent } from '../case.js';
import { setField } from '../edit.js';
import { getStorage, isSingle, storageKind } from './platform.js';

const SAVE_DELAY = 250;

let current = null;
let timer = null;
let seen = '';
let aside = false;
let saveListener = null;
const listeners = [];

// Те, що зараз лежить у сховищі й від чого залежить вигляд екранів: справа, оплачений доступ
// і справа, відкладена на час перегляду прикладу.
function stored() {
  try {
    const storage = getStorage();
    return `${storage.getItem(STORAGE_KEY)}\n${storage.getItem(UNLOCK_KEY)}\n${storage.getItem(ASIDE_KEY)}`;
  } catch {
    return '';
  }
}

// Відкладена справа має сенс лише поруч із прикладом. Якщо прикладу вже немає, а поточна справа порожня,
// повертаємо відкладену. Якщо людина тим часом продовжила свою справу (скажімо, в іншій вкладці), стара копія зайва.
function settleAside() {
  const storage = getStorage();
  const own = loadAside(storage);
  aside = own !== null;
  if (!own || current.demo) return;
  if (!caseHasContent(current)) {
    current = own;
    if (!saveCase(storage, current)) return;
  }
  clearAside(storage);
  aside = false;
}

export function initState() {
  current = loadCase(getStorage());
  settleAside();
  seen = stored();
}

// Чи чекає у сховищі справа людини, відкладена на час перегляду прикладу.
export function hasAside() {
  return aside;
}

// listener(saved) дізнається після кожного запису, чи прийняв його браузер.
export function onSaveResult(listener) {
  saveListener = listener;
}

function save() {
  const saved = saveCase(getStorage(), current);
  seen = stored();
  if (saveListener) saveListener(saved);
}

export function getCase() {
  return current;
}

export function subscribe(listener) {
  listeners.push(listener);
}

// Записує справу негайно. Викликається перед переходом на іншу сторінку.
export function flush() {
  if (timer === null) return;
  clearTimeout(timer);
  timer = null;
  save();
}

function scheduleSave() {
  clearTimeout(timer);
  timer = setTimeout(() => {
    timer = null;
    save();
  }, SAVE_DELAY);
}

// Сховище могла змінити інша вкладка або наступна сторінка сайту, з якої людина повернулася кнопкою «Назад»
// (браузер тоді показує сторінку з пам'яті, разом зі старою справою). Беремо свіжу справу й перемальовуємо екрани:
// інакше перше ж виправлення на цій сторінці затерло б нове старим.
export function syncCase() {
  // Незаписані зміни цієї сторінки новіші за сховище: людина друкує саме зараз.
  if (timer !== null) return;
  const now = stored();
  if (now === seen) return;
  seen = now;
  current = loadCase(getStorage());
  aside = loadAside(getStorage()) !== null;
  for (const listener of listeners) listener(current, null);
}

// origin — екран, який зробив зміну: йому перемальовуватися не треба, він уже показує нове значення.
export function replaceCase(next, origin = null) {
  if (next === current) return;
  current = next;
  scheduleSave();
  for (const listener of listeners) listener(current, origin);
}

export function applyField(path, value, origin = null) {
  replaceCase(setField(current, path, value), origin);
}

// Показує приклад із вигаданими даними. Справу, яку людина заповнила сама, спершу відкладає;
// якщо відкласти нікуди, приклад не відкривається (false): він затер би введене.
export function openExample(example, origin = null) {
  if (caseHasContent(current) && !current.demo) {
    // Сховище в пам'яті сторінки не переживе переходу на наступну сторінку сайту.
    const lasting = isSingle() || storageKind() !== 'memory';
    if (!lasting || !saveAside(getStorage(), current)) return false;
    aside = true;
  }
  replaceCase(example, origin);
  return true;
}

// Закриває приклад і повертає відкладену справу. false, якщо повертати нічого.
export function closeExample() {
  const storage = getStorage();
  const own = loadAside(storage);
  if (!own) return false;
  clearTimeout(timer);
  timer = null;
  current = own;
  const saved = saveCase(storage, current);
  // Копію прибираємо лише тоді, коли справа вже лежить на своєму місці.
  if (saved) clearAside(storage);
  aside = !saved;
  seen = stored();
  if (saveListener) saveListener(saved);
  for (const listener of listeners) listener(current, null);
  return true;
}

// Стирає все, що ввела людина, і з пам'яті, і зі сховища браузера: поточну справу й ту, що відкладена на час прикладу.
export function wipeCase() {
  clearTimeout(timer);
  timer = null;
  current = emptyCase();
  clearCase(getStorage());
  clearAside(getStorage());
  aside = false;
  seen = stored();
  for (const listener of listeners) listener(current, null);
}
