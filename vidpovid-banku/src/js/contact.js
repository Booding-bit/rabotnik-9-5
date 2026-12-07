// Контакти з налаштувань сайту у вигляді, придатному для посилань.
import { esc } from './blocks.js';

// Ім'я в Telegram: 5–32 латинські літери, цифри й підкреслення, починається з літери.
export function telegramUrl(value) {
  const text = String(value ?? '').trim();
  const match = /^(?:https:\/\/t\.me\/|@)?([A-Za-z][A-Za-z0-9_]{4,31})$/.exec(text);
  return match ? `https://t.me/${match[1]}` : '';
}

export function isEmail(value) {
  return typeof value === 'string' && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value);
}

// Способи написати власникові сайту. text — те, що людина може виділити й скопіювати,
// навіть якщо саме посилання в неї не відкриється (наприклад, немає поштової програми).
export function contactItems(contact) {
  const items = [];
  const email = contact && typeof contact.email === 'string' ? contact.email.trim() : '';
  if (isEmail(email)) items.push({ kind: 'email', href: `mailto:${email}`, text: email });
  const telegram = telegramUrl(contact && contact.telegram);
  if (telegram) items.push({ kind: 'telegram', href: telegram, text: `Telegram: @${telegram.slice('https://t.me/'.length)}` });
  return items;
}

// Ті самі контакти посиланнями для речення: «пошта або Telegram». Порожній рядок, якщо контактів немає.
export function contactHtml(contact) {
  return contactItems(contact)
    .map((item) => (item.kind === 'email'
      ? `<a href="${esc(item.href)}">${esc(item.text)}</a>`
      : `<a href="${esc(item.href)}" rel="noopener noreferrer" target="_blank">${esc(item.text)}</a>`))
    .join(' або ');
}
