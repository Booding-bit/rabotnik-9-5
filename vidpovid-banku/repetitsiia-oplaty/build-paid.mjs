// Збирає платний сайт із вигаданими реквізитами для репетиції оплати: node build-paid.mjs <project> <outDir>
import path from 'node:path';
import { pathToFileURL } from 'node:url';
const [project, outDir] = process.argv.slice(2).map((item) => path.resolve(item));
const load = (file) => import(pathToFileURL(path.join(project, file)).href);
const { build } = await load('tools/build-lib.mjs');
const { CONFIG } = await load('src/js/config.js');
const config = {
  ...CONFIG,
  mode: 'paid',
  seller: { name: 'ФОП Продавець Тестовий', taxId: '1234567890', address: 'м. Київ, вул. Прикладна, 1' },
  // Реквізити й пошта вигадані. Telegram не вказуємо: справжнє ім'я могло б належати сторонній людині.
  contact: { email: 'hello@example.com', telegram: '' },
  pay: { ...CONFIG.pay, provider: 'mono' },
};
const result = build({ config, outDir, previewFile: path.join(outDir, '..', 'preview-not-for-publishing.html') });
console.log(JSON.stringify({ pages: result.pages }));
