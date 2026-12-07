// Збереження справи в браузері користувача. На сервер нічого не надсилається.
// Сховище може бути недоступним (приватне вікно, заборона в налаштуваннях): тоді сервіс працює без збереження.
import { CASE_VERSION, emptyCase, normalizeCase } from './case.js';

export const STORAGE_KEY = 'vb.case.v1';

export function loadCase(storage) {
  try {
    const saved = storage.getItem(STORAGE_KEY);
    return saved ? normalizeCase(JSON.parse(saved)) : emptyCase();
  } catch {
    return emptyCase();
  }
}

export function saveCase(storage, currentCase) {
  try {
    storage.setItem(STORAGE_KEY, JSON.stringify(currentCase));
    return true;
  } catch {
    return false;
  }
}

export function clearCase(storage) {
  try {
    storage.removeItem(STORAGE_KEY);
  } catch {
    // Немає сховища — нема чого стирати.
  }
}

// Справа людини, відкладена на час перегляду прикладу. Приклад займає місце поточної справи,
// а її власна лежить тут, доки приклад не закриють.
export const ASIDE_KEY = 'vb.case.aside.v1';

// true лише тоді, коли копія справді лежить у сховищі: інакше приклад затер би справу людини.
export function saveAside(storage, ownCase) {
  try {
    const json = JSON.stringify(ownCase);
    storage.setItem(ASIDE_KEY, json);
    return storage.getItem(ASIDE_KEY) === json;
  } catch {
    return false;
  }
}

export function loadAside(storage) {
  try {
    const saved = storage.getItem(ASIDE_KEY);
    if (!saved) return null;
    const raw = JSON.parse(saved);
    return raw && raw.v === CASE_VERSION ? normalizeCase(raw) : null;
  } catch {
    return null;
  }
}

export function clearAside(storage) {
  try {
    storage.removeItem(ASIDE_KEY);
  } catch {
    // Немає сховища — нема чого стирати.
  }
}

function memoryStorage() {
  const data = new Map();
  return {
    getItem: (key) => (data.has(key) ? data.get(key) : null),
    setItem: (key, value) => { data.set(key, String(value)); },
    removeItem: (key) => { data.delete(key); },
  };
}

function works(storage) {
  try {
    storage.setItem('vb.probe', '1');
    storage.removeItem('vb.probe');
    return true;
  } catch {
    return false;
  }
}

// Обирає, де тримати справу: у постійному сховищі браузера, у сховищі вкладки або лише в пам'яті.
// У пам'яті дані живуть до переходу на іншу сторінку, тому інтерфейс попереджає про це.
export function pickStorage(win) {
  for (const [name, kind] of [['localStorage', 'local'], ['sessionStorage', 'session']]) {
    try {
      const storage = win[name];
      if (storage && works(storage)) return { storage, kind };
    } catch {
      // Браузер заборонив доступ: пробуємо наступний варіант.
    }
  }
  return { storage: memoryStorage(), kind: 'memory' };
}
