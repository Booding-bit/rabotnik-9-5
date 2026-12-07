// Сборка сайта: `npm run build`.
// Готовый сайт появляется в папке site/, файл предварительного просмотра в dist/preview.html.

import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { build } from './tools/build-lib.mjs';
import { CONFIG } from './src/js/config.js';
import { readiness } from './tools/ready-lib.mjs';

const root = path.dirname(fileURLToPath(import.meta.url));

try {
  const result = build({
    config: CONFIG,
    outDir: path.join(root, 'site'),
    previewFile: path.join(root, 'dist', 'preview.html'),
  });
  console.log(`Готово. Страниц в папке site/: ${result.pages}, режим «${CONFIG.mode}».`);
  console.log('Предварительный просмотр одним файлом: dist/preview.html');
  const todo = readiness(CONFIG).filter((item) => !item.ok && item.level === 'need' && (item.stage === 'publish' || CONFIG.mode === 'paid'));
  if (todo.length) {
    console.log('\nПубликовать рано:');
    for (const item of todo) console.log(`  ✗ ${item.text}`);
  }
  console.log('Полный список того, что осталось до запуска и до приёма оплаты: npm run ready');
} catch (error) {
  console.error(error.message);
  process.exitCode = 1;
}
