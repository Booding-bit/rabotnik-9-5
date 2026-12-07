// Постер = первый кадр той же сцены (та же камера и поза), WebP с прозрачностью, 1024x1024.
// node make-poster.cjs [models/model.glb]
const fs = require('node:fs');
const path = require('node:path');
const sharp = require('sharp');
const { chromium } = require('playwright');
const { start } = require('./server.cjs');

(async () => {
  const model = process.argv[2] || 'models/model.glb';
  const PORT = +process.env.PORT || 8631;
  const server = await start(PORT);
  const browser = await chromium.launch();
  const page = await browser.newPage({ viewport: { width: 600, height: 600 }, deviceScaleFactor: 2 });
  await page.goto(`http://127.0.0.1:${PORT}/compare.html?model=` + encodeURIComponent(model));
  await page.waitForFunction(() => /^(ready|error)/.test(document.title), null, { timeout: 60000 });
  if (!(await page.title()).startsWith('ready')) throw new Error(await page.title());
  const png = await page.locator('#box').screenshot({ omitBackground: true });
  const out = path.join(__dirname, 'public', 'poster.webp');
  await sharp(png).resize(1024, 1024).webp({ quality: 82, alphaQuality: 90 }).toFile(out);
  console.log('poster.webp', Math.round(fs.statSync(out).size / 1024), 'KB');
  await browser.close();
  server.close();
})();
