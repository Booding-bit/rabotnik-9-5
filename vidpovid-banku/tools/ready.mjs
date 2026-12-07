// Проверка готовности к запуску: `npm run ready`.
// Показывает, что осталось сделать перед публикацией сайта и перед приёмом оплаты.

import { CONFIG } from '../src/js/config.js';
import { validateConfig } from '../src/js/access.js';
import { readinessReport, blocksLaunch } from './ready-lib.mjs';

const problems = validateConfig(CONFIG);
if (problems.length) {
  console.error(`Настройки не прошли проверку (src/js/config.js):\n- ${problems.join('\n- ')}`);
  process.exitCode = 1;
} else {
  console.log(readinessReport(CONFIG));
  if (blocksLaunch(CONFIG)) process.exitCode = 1;
}
