// Серверна частина сайту на Cloudflare Pages. Збирання складає з цього модуля файл _worker.js у папці сайту
// (лише для платного режиму з оплатою через банк) і кладе поруч _routes.json, щоб функція запускалася
// тільки для адрес /api/*. Сторінки, стилі й шрифти хостинг віддає сам, без функції.
import { CONFIG } from './config.js';
import { handlePay } from './pay-server.js';

export const API_PATH = '/api/pay';

// bankFetch — звичайний fetch середовища: через нього функція звертається до банку.
// env — налаштування проєкту Cloudflare: секрет MONO_TOKEN і сховище сторінок ASSETS.
export function handleRequest(request, env, bankFetch) {
  const url = new URL(request.url);
  if (url.pathname === API_PATH) return handlePay(request, { env, config: CONFIG, fetch: bankFetch });
  return env.ASSETS.fetch(request);
}
