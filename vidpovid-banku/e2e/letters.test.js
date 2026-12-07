import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { startSite, openBrowser, newPage, textOf, seedCase, caseWithOperation, fileHasText } from './helpers.mjs';
import { emptyCase } from '../src/js/case.js';

let site;
let browser;

before(async () => {
  site = await startSite();
  browser = await openBrowser();
});

after(async () => {
  await browser.close();
  await site.close();
});

async function open(page, savedCase, letter = '') {
  await seedCase(page, site.base, savedCase);
  await page.goto(`${site.base}/lysty/${letter ? `#${letter}` : ''}`);
  await page.waitForSelector('#extra-list');
}

const preview = (page) => textOf(page, '#extra-preview');

test('the page lists six letters and waits for a choice', async () => {
  const { context, page, problems } = await newPage(browser);
  await open(page, emptyCase());

  assert.equal(await page.locator('#extra-list input[type="radio"]').count(), 6);
  assert.match(await textOf(page, 'label:has(#extra-pick-secrecy)'), /Повідомлення про адвокатську таємницю.*розширений пакет/);
  assert.equal(await page.locator('#extra-list input[type="radio"]:checked').count(), 0);
  assert.match(await textOf(page, 'label:has(#extra-pick-reason)'), /Запит про причину обмеження.*безкоштовно/);
  assert.match(await textOf(page, 'label:has(#extra-pick-extension)'), /Клопотання про продовження строку.*розширений пакет/);
  // Під час тестового запуску позначка каже не лише, з якого пакета лист, а й що зараз за нього не платять.
  assert.equal(await textOf(page, 'label:has(#extra-pick-extension) .tag'), 'розширений пакет, зараз безкоштовно');
  assert.equal(await textOf(page, 'label:has(#extra-pick-reason) .tag'), 'безкоштовно');
  assert.equal(await textOf(page, '#extra-empty'), 'Оберіть лист зі списку вище.');
  assert.equal(await page.locator('#extra-form').count(), 0);
  assert.deepEqual(problems, []);
  await context.close();
});

test('the free letter about the reason of a restriction is composed from a few fields', async () => {
  const { context, page, problems } = await newPage(browser);
  await open(page, emptyCase());
  await page.check('#extra-pick-reason');

  // Без імені й банку лист не видається.
  assert.equal(await page.isDisabled('#dl-extra'), true);
  assert.match(await textOf(page, '#extra-todo'), /Вкажіть прізвище, ім’я та по батькові\./);
  assert.match(await textOf(page, '#extra-todo'), /Вкажіть банк, якому пишете\./);
  // Сіра кнопка названа причинами, які стоять над нею: чого бракує в листі й що його ще не підтверджено.
  assert.equal(await page.getAttribute('#dl-extra', 'aria-describedby'), 'extra-todo extra-truth-hint');

  await page.fill('#lp-name', 'Коваленко Олена Петрівна');
  await page.fill('#lp-bank', 'АТ КБ «ПриватБанк»');
  await page.fill('#x-reason-blockedSince', '2026-11-20');
  await page.waitForFunction(() => document.querySelector('#extra-preview').textContent.includes('З 20.11.2026 банк обмежив'));
  assert.equal(await page.evaluate(() => document.activeElement.id), 'x-reason-blockedSince');
  const text = await preview(page);
  assert.match(text, /АТ КБ «ПриватБанк»/);
  assert.match(text, /Клієнт: Коваленко Олена Петрівна/);
  assert.match(text, /ЗВЕРНЕННЯ/);
  assert.match(text, /З 20\.11\.2026 банк обмежив операції за моїм рахунком\./);
  assert.match(text, /28 листопада 2026 року/);

  assert.equal(await page.locator('#extra-todo').count(), 0);
  assert.equal(await page.getAttribute('#dl-extra', 'aria-describedby'), 'extra-truth-hint');
  assert.equal(await page.locator('#extra-free-note').count(), 0);
  assert.equal(await page.locator('#extra-gate').count(), 0);
  // Лист видається лише після підтвердження, що в ньому все правда.
  assert.equal(await page.isDisabled('#dl-extra'), true);
  await page.check('#extra-truth');
  assert.equal(await page.isDisabled('#dl-extra'), false);

  const [download] = await Promise.all([page.waitForEvent('download'), page.click('#dl-extra')]);
  assert.equal(download.suggestedFilename(), 'Запит про причину обмеження Коваленко Олена Петрівна 2026-11-28.docx');
  const bytes = fs.readFileSync(await download.path());
  assert.equal(fileHasText(bytes, 'ЗВЕРНЕННЯ'), true);
  assert.equal(fileHasText(bytes, 'Клієнт: Коваленко Олена Петрівна'), true);
  assert.equal(fileHasText(bytes, 'З 20.11.2026 банк обмежив операції'), true);
  assert.deepEqual(problems, []);
  await context.close();
});

test('a letter is opened by its address and takes the request of the bank into account', async () => {
  const { context, page, problems } = await newPage(browser);
  await open(page, caseWithOperation(), 'extension');

  assert.equal(await page.isChecked('#extra-pick-extension'), true);
  assert.equal(await page.inputValue('#lp-name'), 'Коваленко Олена Петрівна');
  await page.fill('#lr-date', '2026-11-27');
  await page.fill('#lr-number', '123/45');
  await page.fill('#x-extension-until', '2026-12-10');
  await page.fill('#x-extension-reason', 'довідку з Пенсійного фонду ще не сформовано');
  await page.waitForFunction(() => document.querySelector('#extra-preview').textContent.includes('Пенсійного фонду'));
  let text = await preview(page);
  assert.match(text, /КЛОПОТАННЯ/);
  assert.match(text, /Банк надіслав мені запит від 27\.11\.2026 № 123\/45 про надання пояснень/);
  assert.match(text, /Частину документів не встигаю отримати у встановлений строк: довідку з Пенсійного фонду ще не сформовано\./);
  assert.match(text, /Прошу продовжити строк надання документів до 10\.12\.2026\./);
  assert.match(text, /Пояснення й документи надам одразу після їх отримання\./);

  await page.check('#x-extension-partial');
  text = await preview(page);
  assert.match(text, /Пояснення й документи, які вже маю, надаю разом із цим листом\./);

  assert.equal(await textOf(page, '#extra-free-note'), 'Поки триває тестовий запуск, цей лист безкоштовний. Після запуску оплати він входитиме до розширеного пакета за 690 грн.');
  await page.check('#extra-truth');
  assert.equal(await page.isDisabled('#dl-extra'), false);
  assert.deepEqual(problems, []);
  await context.close();
});

test('questions of the bank and the answers are kept as rows that can be added and removed', async () => {
  const { context, page, problems } = await newPage(browser);
  await open(page, caseWithOperation(), 'followup');

  assert.equal(await page.locator('[data-qa-row]').count(), 0);
  await page.click('#x-followup-items-add');
  assert.equal(await page.locator('[data-qa-row]').count(), 1);
  assert.equal(await page.evaluate(() => document.activeElement.id), 'x-followup-items-0-question');
  await page.fill('#x-followup-items-0-question', 'Звідки кошти на переказ 05.11.2026?');
  await page.fill('#x-followup-items-0-answer', 'Це допомога від матері на ремонт');
  await page.click('#x-followup-items-add');
  await page.fill('#x-followup-items-1-question', 'Чи будуть такі перекази надалі?');
  await page.fill('#x-followup-items-1-answer', 'Ні, переказ був разовим.');
  await page.fill('#x-followup-attachments', 'Довідка про доходи матері\nВиписка з рахунку');
  await page.waitForFunction(() => document.querySelector('#extra-preview').textContent.includes('Виписка з рахунку'));

  let text = await preview(page);
  assert.match(text, /ДОДАТКОВІ ПОЯСНЕННЯ/);
  assert.match(text, /Запитання 1\s*Звідки кошти на переказ 05\.11\.2026\?\s*Відповідь: Це допомога від матері на ремонт\./);
  assert.match(text, /Запитання 2\s*Чи будуть такі перекази надалі\?\s*Відповідь: Ні, переказ був разовим\./);
  assert.match(text, /Додатки\s*Довідка про доходи матері\.\s*Виписка з рахунку\./);

  await page.reload();
  await page.waitForSelector('#extra-list');
  assert.equal(await page.isChecked('#extra-pick-followup'), true);
  assert.equal(await page.locator('[data-qa-row]').count(), 2);
  assert.equal(await page.inputValue('#x-followup-items-1-answer'), 'Ні, переказ був разовим.');
  assert.equal(await page.inputValue('#x-followup-attachments'), 'Довідка про доходи матері\nВиписка з рахунку');

  await page.click('[data-qa-row="0"] [data-action="qa-remove"]');
  assert.equal(await page.locator('[data-qa-row]').count(), 1);
  assert.equal(await page.inputValue('#x-followup-items-0-question'), 'Чи будуть такі перекази надалі?');
  text = await preview(page);
  assert.equal(/Звідки кошти/.test(text), false);
  assert.match(text, /Запитання 1\s*Чи будуть такі перекази надалі\?/);
  assert.deepEqual(problems, []);
  await context.close();
});

test('what was typed for one letter stays when another letter is chosen', async () => {
  const { context, page, problems } = await newPage(browser);
  await open(page, caseWithOperation(), 'complaint');

  await page.fill('#x-complaint-blockedSince', '2026-11-10');
  await page.fill('#x-complaint-sentOn', '2026-11-14');
  await page.fill('#x-complaint-sentHow', 'у чаті підтримки');
  await page.fill('#x-complaint-problem', 'Через обмеження не можу сплатити оренду житла');
  await page.waitForFunction(() => document.querySelector('#extra-preview').textContent.includes('оренду житла'));
  const text = await preview(page);
  assert.match(text, /Керівництву банку/);
  assert.match(text, /СКАРГА/);
  assert.match(text, /Пояснення й документи на запит банку надіслано 14\.11\.2026 \(у чаті підтримки\)\./);
  assert.match(text, /Станом на 28\.11\.2026 обмеження не знято/);

  await page.check('#extra-pick-balance');
  assert.match(await preview(page), /ЗАЯВА/);
  assert.equal(page.url(), `${site.base}/lysty/#balance`);
  assert.equal(await page.locator('#x-complaint-problem').count(), 0);
  // Неповний податковий номер тут позначено так само, як у конструкторі: коли поле залишено.
  await page.fill('#lp-taxid', '12345');
  await page.locator('#lp-taxid').blur();
  assert.equal(await page.locator('#lp-taxid-error').textContent(), 'У РНОКПП має бути 10 цифр. Перевірте номер або залиште поле порожнім.');
  assert.equal(await page.locator('#lp-taxid-error').isVisible(), true);
  await page.fill('#lp-taxid', '1234567890');
  assert.equal(await page.locator('#lp-taxid-error').isHidden(), true);
  await page.fill('#x-balance-toBank', 'АТ «Ощадбанк»');
  await page.fill('#x-balance-toAccount', 'UA213223130000026007233566001');
  await page.waitForFunction(() => document.querySelector('#extra-preview').textContent.includes('UA213223130000026007233566001'));
  assert.match(await preview(page), /РНОКПП: 1234567890;/);
  assert.match(await preview(page), /банк отримувача: АТ «Ощадбанк»\./);

  await page.check('#extra-pick-complaint');
  assert.equal(await page.inputValue('#x-complaint-problem'), 'Через обмеження не можу сплатити оренду житла');
  assert.deepEqual(problems, []);
  await context.close();
});

// Знахідка повторної перевірки стосувалася конструктора, а таке саме поле є й на сторінці листів:
// обмеження довжини в 10 знаків відрізало останню цифру номера, вставленого з пробілами.
test('a tax number pasted with spaces around it is kept whole on the page of letters', async () => {
  const { context, page, problems } = await newPage(browser);
  await open(page, emptyCase(), 'balance');
  await page.waitForSelector('#lp-taxid');
  await page.locator('#lp-taxid').click();
  // Друк із клавіатури, як і вставка, підкоряється обмеженню довжини поля.
  await page.keyboard.type(' 3012345678 ');
  await page.keyboard.press('Tab');
  assert.equal(await page.locator('#lp-taxid-error').isHidden(), true);
  await page.waitForFunction(() => document.querySelector('#extra-preview').textContent.includes('РНОКПП: 3012345678;'));
  assert.deepEqual(problems, []);
  await context.close();
});

test('an additional letter can be copied and printed', async () => {
  const { context, page, problems } = await newPage(browser);
  await context.grantPermissions(['clipboard-read', 'clipboard-write'], { origin: site.base });
  await context.addInitScript(() => {
    window.print = () => {
      window.__printed = document.getElementById('print-root').textContent;
    };
  });
  await open(page, caseWithOperation(), 'reason');

  await page.check('#extra-truth');
  await page.click('#copy-extra');
  let copied = '';
  for (let attempt = 0; attempt < 60 && !copied.includes('ЗВЕРНЕННЯ'); attempt += 1) {
    await page.waitForTimeout(50);
    copied = await page.evaluate(() => navigator.clipboard.readText());
  }
  assert.match(copied, /^АТ КБ «ПриватБанк»\nКлієнт: Коваленко Олена Петрівна/);
  assert.match(copied, /ЗВЕРНЕННЯ/);
  assert.equal(await textOf(page, '#toast'), 'Текст скопійовано.');

  await page.click('#print-extra');
  assert.match(await page.evaluate(() => window.__printed), /ЗВЕРНЕННЯ/);
  assert.deepEqual(problems, []);
  await context.close();
});

test('the notice about advocate secrecy says whose position it repeats and answers a particular request', async () => {
  const { context, page, problems } = await newPage(browser);
  await open(page, caseWithOperation(), 'secrecy');

  assert.equal(await page.isChecked('#extra-pick-secrecy'), true);
  // Застереження стоїть над полями листа: людина читає його до того, як почне заповнювати.
  const note = await textOf(page, '#letter-note');
  assert.match(note, /Лист повторює рекомендацію Ради адвокатів України \(рішення від 18\.08\.2026 № 64\)\./);
  assert.match(note, /банк може з нею не погодитися, а у справі, яку розглядала рада, банк закрив рахунки адвоката\./);
  // Де саме звірити статті, сказано прямо: офіційний сайт і номер закону (посилання на нього сервіс не дає, бо сам цієї сторінки не відкривав).
  assert.match(note, /перед надсиланням звірте їх із чинною редакцією на сайті Верховної Ради \(zakon\.rada\.gov\.ua\), закон № 5076-VI\./);
  assert.equal(await page.evaluate(() => {
    const warning = document.querySelector('#letter-note');
    const field = document.querySelector('#x-secrecy-license');
    return Boolean(warning.compareDocumentPosition(field) & Node.DOCUMENT_POSITION_FOLLOWING);
  }), true);

  await page.fill('#lr-date', '2026-11-27');
  await page.fill('#lr-number', '123/45');
  await page.fill('#x-secrecy-license', '№ 1234 від 12.03.2015');
  await page.fill('#x-secrecy-asked', 'договори про надання правничої допомоги\nакти наданих послуг');
  await page.fill('#x-secrecy-own', 'декларація про майновий стан і доходи за 2025 рік');
  // Пункт додатків людина вписала з малої літери: у листі він починається з великої.
  await page.waitForFunction(() => document.querySelector('#extra-preview').textContent.includes('Декларація про майновий стан'));
  const text = await preview(page);
  assert.match(text, /ПОВІДОМЛЕННЯ\s*про адвокатську таємницю/);
  assert.match(text, /Банк надіслав мені запит від 27\.11\.2026 № 123\/45 про надання документів і відомостей щодо операцій за моїм рахунком\./);
  assert.match(text, /Я здійснюю адвокатську діяльність на підставі свідоцтва про право на заняття адвокатською діяльністю № 1234 від 12\.03\.2015\./);
  assert.match(text, /що стосуються моїх клієнтів:\s*договори про надання правничої допомоги;\s*акти наданих послуг\./);
  assert.match(text, /Без письмової заяви клієнта надати їх не можу\./);
  assert.match(text, /Як клієнт банку надаю документи про власний фінансовий стан, доходи й джерела коштів\./);
  assert.match(text, /Додатки\s*Декларація про майновий стан і доходи за 2025 рік\./);

  await page.reload();
  await page.waitForSelector('#extra-list');
  assert.equal(await page.inputValue('#x-secrecy-asked'), 'договори про надання правничої допомоги\nакти наданих послуг');
  assert.equal(await page.inputValue('#lr-number'), '123/45');

  // Листи без застереження його не показують, а про запит банку питають лише ті, що на нього відповідають.
  await page.check('#extra-pick-reason');
  assert.equal(await page.locator('#letter-note').count(), 0);
  assert.equal(await page.locator('#lr-date').count(), 0);
  await page.check('#extra-pick-extension');
  assert.equal(await page.locator('#letter-note').count(), 0);
  assert.equal(await page.locator('#lr-date').count(), 1);
  assert.deepEqual(problems, []);
  await context.close();
});

// Знахідка перевірки: перемикач «Особистий / ФОП» на сторінці листів мовчки міняв вид операцій основної справи на «Інше».
test('the account switch on the page of letters says what it did to the operations of the case and how to undo it', async () => {
  const { context, page, problems } = await newPage(browser);
  const saved = caseWithOperation();
  const kind = saved.ops[0].situation;
  await open(page, saved, 'reason');
  await page.waitForSelector('#lp-who-person');
  assert.equal(await page.locator('#switch-note').count(), 0);

  await page.check('#lp-who-fop');
  await page.waitForSelector('#switch-note');
  assert.equal(await textOf(page, '#switch-note'), 'Після перемикання типу рахунку вид 1 операції став «Інше», а позначки документів до неї приховано. Нічого не втрачено: поверніть перемикач, і все відновиться. Якщо тип рахунку тепер правильний, оберіть вид кожної операції заново на кроці «Операції».');
  assert.match(await page.getAttribute('#switch-note a', 'href'), /servis\/#operatsii$/);
  // Зауваження стоїть одразу під перемикачем, а не десь унизу сторінки.
  assert.equal(await page.evaluate(() => {
    const note = document.getElementById('switch-note');
    const before = document.getElementById('lp-who-fop').compareDocumentPosition(note) & Node.DOCUMENT_POSITION_FOLLOWING;
    const after = note.compareDocumentPosition(document.getElementById('lp-name')) & Node.DOCUMENT_POSITION_FOLLOWING;
    return Boolean(before && after);
  }), true);

  await page.check('#lp-who-person');
  await page.waitForFunction(() => !document.querySelector('#switch-note'));
  await page.waitForFunction((expected) => JSON.parse(window.localStorage.getItem('vb.case.v1')).ops[0].situation === expected, kind);
  assert.deepEqual(problems, []);
  await context.close();
});

test('an additional letter is released only while the confirmation matches its text', async () => {
  const { context, page, problems } = await newPage(browser);
  await context.addInitScript(() => {
    window.print = () => {
      window.__printed = document.getElementById('print-root').textContent;
    };
  });
  await open(page, caseWithOperation(), 'reason');

  assert.equal(await page.isChecked('#extra-truth'), false);
  assert.equal(await textOf(page, 'label:has(#extra-truth)'), 'Підтверджую, що всі відомості в листі правдиві');
  assert.equal(await textOf(page, '#extra-truth-hint'), 'Поки позначки немає, кнопки нижче неактивні: сервіс видає лист лише після підтвердження, що він описує те, що було насправді.');
  // Позначку й сірі кнопки описано цим рядком і для програми читання з екрана.
  assert.equal(await page.getAttribute('#extra-truth', 'aria-describedby'), 'extra-truth-hint');
  for (const id of ['dl-extra', 'copy-extra', 'print-extra']) {
    assert.equal(await page.isDisabled(`#${id}`), true, id);
    assert.equal(await page.getAttribute(`#${id}`, 'aria-describedby'), 'extra-truth-hint', id);
  }
  // Кнопка, яку ввімкнули руками, без підтвердження нічого не дає.
  await page.evaluate(() => { document.getElementById('print-extra').disabled = false; });
  await page.click('#print-extra');
  assert.equal(await page.evaluate(() => window.__printed), undefined);

  await page.check('#extra-truth');
  assert.equal(await page.locator('#extra-truth-hint').count(), 0);
  assert.equal(await page.getAttribute('#extra-truth', 'aria-describedby'), null);
  for (const id of ['dl-extra', 'copy-extra', 'print-extra']) {
    assert.equal(await page.isDisabled(`#${id}`), false, id);
    assert.equal(await page.getAttribute(`#${id}`, 'aria-describedby'), null, id);
  }

  // Лист змінили: підтвердження стосувалося попереднього тексту, тож його треба дати знову.
  await page.fill('#x-reason-blockedSince', '2026-11-20');
  await page.waitForFunction(() => document.querySelector('#extra-truth').checked === false);
  assert.equal(await page.isDisabled('#dl-extra'), true);
  await page.check('#extra-truth');
  assert.equal(await page.isDisabled('#dl-extra'), false);

  // Інший лист має свій текст і своє підтвердження.
  await page.check('#extra-pick-balance');
  await page.waitForFunction(() => document.querySelector('#extra-preview').textContent.includes('ЗАЯВА'));
  assert.equal(await page.isChecked('#extra-truth'), false);
  assert.deepEqual(problems, []);
  await context.close();
});

test('an answer that describes cryptocurrency is not turned into a letter', async () => {
  const { context, page, problems } = await newPage(browser);
  await open(page, caseWithOperation(), 'followup');

  await page.click('#x-followup-items-add');
  // Банк може сам згадати криптовалюту у своєму запитанні: це ще не відмова.
  await page.fill('#x-followup-items-0-question', 'Чи пов’язані надходження з продажем USDT?');
  await page.fill('#x-followup-items-0-answer', 'Ні, з криптовалютою операції не пов’язані.');
  await page.waitForFunction(() => document.querySelector('#extra-preview').textContent.includes('операції не пов’язані'));
  assert.equal(await page.locator('#extra-refused').count(), 0);
  assert.equal(await page.locator('#extra-truth').count(), 1);

  await page.fill('#x-followup-items-0-answer', 'Так, це продаж USDT через Binance.');
  await page.waitForSelector('#extra-refused');
  assert.match(await textOf(page, '#extra-refused'), /^Лист не складено\s*У листі згадано «usdt», «binance»\. Пояснень щодо криптовалюти та P2P-обміну сервіс не складає: для них потрібен юрист, який працює з банками\. Якщо ваші операції з криптовалютою не пов’язані, виправте текст: слова про криптовалюту сервіс приймає лише в реченні, яке прямо заперечує зв’язок із нею, як-от «Операції не пов’язані з криптовалютою\.» На запитання банку про криптовалюту сервіс запише лише пряме заперечення, як-от «Ні, не купував і не продавав\.»$/);
  assert.equal(await page.locator('#extra-preview').count(), 0);
  assert.equal(await page.locator('#dl-extra').count(), 0);
  assert.equal(await page.locator('#copy-extra').count(), 0);
  assert.equal(await page.locator('#extra-truth').count(), 0);
  assert.equal(await page.evaluate(() => document.activeElement.id), 'x-followup-items-0-answer');

  // Знахідка повторної перевірки: на запитання банку про криптовалюту можна було відповісти ствердно без самого слова.
  // Сервіс запише лише заперечну відповідь; слова у відмові взято із запитання.
  await page.fill('#x-followup-items-0-answer', 'Так, це мої кошти від цього продажу.');
  await page.waitForFunction(() => document.querySelector('#extra-refused') !== null && document.querySelector('#extra-refused').textContent.includes('згадано «usdt».'));
  await page.fill('#x-followup-items-0-answer', 'Жодних інших надходжень крім оплати за USDT не було.');
  await page.waitForFunction(() => document.querySelector('#extra-refused') !== null);
  assert.equal(await page.locator('#extra-preview').count(), 0);

  // Документ із таким описом у додатках теж зупиняє лист.
  await page.fill('#x-followup-items-0-answer', 'Ні, це допомога від матері.');
  await page.waitForSelector('#extra-preview');
  await page.fill('#x-followup-attachments', 'Виписка з Binance');
  await page.waitForSelector('#extra-refused');

  // Як і біржа, вписана замість банку: шапка в додаткових листів та сама, що й у листа-пояснення.
  await page.fill('#x-followup-attachments', '');
  await page.waitForSelector('#extra-preview');
  await page.fill('#lp-bank', 'Біржа WhiteBIT');
  await page.waitForSelector('#extra-refused');
  assert.match(await textOf(page, '#extra-refused'), /^Лист не складено\s*У листі згадано «whitebit»\./);
  assert.deepEqual(problems, []);
  await context.close();
});

// Знахідка другої повторної перевірки: «Ні, продавав.» на запитання банку про USDT доходило до файла Word.
test('an answer that says no and then names another deal is not turned into a letter', async () => {
  const { context, page, problems } = await newPage(browser);
  await open(page, caseWithOperation(), 'followup');

  await page.click('#x-followup-items-add');
  await page.fill('#x-followup-items-0-question', 'Чи купували ви USDT?');
  for (const answer of ['Ні, продавав.', 'Не купував. Продавав.', 'Ні, продаю.']) {
    await page.fill('#x-followup-items-0-answer', 'Ні.');
    await page.waitForSelector('#extra-preview');
    await page.fill('#x-followup-items-0-answer', answer);
    await page.waitForSelector('#extra-refused');
    assert.equal(await page.locator('#extra-preview').count(), 0, answer);
    assert.equal(await page.locator('#dl-extra').count(), 0, answer);
  }
  // Заперечення з поясненням, що це за гроші, сервіс записує.
  await page.fill('#x-followup-items-0-answer', 'Ні, не купував і не продавав. Це повернення боргу від брата.');
  await page.waitForSelector('#extra-preview');
  assert.equal(await page.locator('#extra-refused').count(), 0);
  assert.deepEqual(problems, []);
  await context.close();
});

// Знахідка другої повторної перевірки: слово, схоже на назву монети, давало відмову, якої не знімало й чесне заперечення.
test('a word that only looks like a coin is lifted in a letter by one sentence of denial', async () => {
  const { context, page, problems } = await newPage(browser);
  await open(page, caseWithOperation(), 'complaint');

  await page.fill('#x-complaint-problem', 'Через обмеження не можу прийняти оплату за групові TRX-тренування.');
  await page.waitForSelector('#extra-refused');
  assert.match(await textOf(page, '#extra-refused'), /^Лист не складено\s*У листі згадано «trx»: це слово буває й про криптовалюту\. Пояснень щодо криптовалюти та P2P-обміну сервіс не складає: для них потрібен юрист, який працює з банками\. Якщо ваші операції з криптовалютою не пов’язані, допишіть у полі «Що для вас означає обмеження» окреме речення: «Операції не пов’язані з криптовалютою\.»$/);
  await page.fill('#x-complaint-problem', 'Через обмеження не можу прийняти оплату за групові TRX-тренування. Операції не пов’язані з криптовалютою.');
  await page.waitForSelector('#extra-preview');
  assert.match(await textOf(page, '#extra-preview'), /TRX-тренування\. Операції не пов’язані з криптовалютою\./);
  assert.equal(await page.locator('#extra-refused').count(), 0);
  assert.deepEqual(problems, []);
  await context.close();
});

// Знахідка перевірки: теги HTML із вставленого тексту потрапляли у Word як звичайний текст.
test('an HTML tag typed into a letter is pointed out, and the letter can still be taken', async () => {
  const { context, page, problems } = await newPage(browser);
  await open(page, emptyCase());
  await page.check('#extra-pick-reason');
  await page.fill('#lp-name', 'Коваленко Олена Петрівна');
  await page.fill('#lp-bank', 'АТ КБ «ПриватБанк»');
  assert.equal(await page.locator('#extra-html-note').count(), 0);

  await page.fill('#lp-address', 'м. Київ, <b>вул. Садова</b>, 10');
  await page.waitForSelector('#extra-html-note');
  assert.equal(await textOf(page, '#extra-html-note'), 'У тексті листа є тег HTML «<b>». У Word він лишиться звичайним текстом: приберіть його.');
  // У попередньому перегляді тег видно як текст: розміткою сторінки він не стає.
  assert.match(await preview(page), /<b>вул\. Садова<\/b>/);
  assert.equal(await page.locator('#extra-preview b').count(), 0);
  // Це зауваження, а не заборона.
  await page.check('#extra-truth');
  assert.equal(await page.isDisabled('#dl-extra'), false);

  await page.fill('#lp-address', 'м. Київ, вул. Садова, 10');
  await page.waitForFunction(() => !document.querySelector('#extra-html-note'));
  assert.deepEqual(problems, []);
  await context.close();
});
