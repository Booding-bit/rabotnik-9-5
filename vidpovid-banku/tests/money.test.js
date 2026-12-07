import { test } from 'node:test';
import assert from 'node:assert/strict';
import { CURRENCIES, currencyLabel, moneyLabel, parseMoneyInput, parseHryvniaInput, MONEY_ERRORS, isCurrency, sumsByCurrency, sumsLabel, foreignCurrenciesIn } from '../src/js/money.js';

const N = '\u00a0';

test('the service knows the hryvnia and five foreign currencies', () => {
  assert.deepEqual(CURRENCIES.map((item) => item.code), ['UAH', 'USD', 'EUR', 'PLN', 'GBP', 'CHF']);
  assert.equal(isCurrency('USD'), true);
  assert.equal(isCurrency('usd'), false);
  assert.equal(isCurrency('RUB'), false);
  assert.equal(isCurrency(undefined), false);
  assert.equal(currencyLabel('UAH'), 'грн');
  assert.equal(currencyLabel('EUR'), 'EUR');
  assert.equal(currencyLabel('???'), 'грн');
});

test('a sum is written with its currency', () => {
  assert.equal(moneyLabel(12000, 'USD'), `12${N}000,00 USD`);
  assert.equal(moneyLabel(10000.5, 'UAH'), `10${N}000,50 грн`);
  assert.equal(moneyLabel(10000.5), `10${N}000,50 грн`);
});

test('a plain number typed into the sum field says nothing about the currency', () => {
  assert.deepEqual(parseMoneyInput('12 500,50'), { ok: true, amount: 12500.5, ccy: null });
  assert.deepEqual(parseMoneyInput(`10${N}000`), { ok: true, amount: 10000, ccy: null });
  assert.deepEqual(parseMoneyInput('+300'), { ok: true, amount: 300, ccy: null });
  assert.deepEqual(parseMoneyInput('1.200,5'), { ok: true, amount: 1200.5, ccy: null });
});

test('a currency typed next to the number is recognised instead of turning the sum into hryvnias', () => {
  const cases = {
    '12000$': ['USD', 12000],
    '$12,000.00': ['USD', 12000],
    '4 000 USD': ['USD', 4000],
    '4000usd': ['USD', 4000],
    '300 дол.': ['USD', 300],
    '300 дол. США': ['USD', 300],
    '300 доларів США': ['USD', 300],
    '500 €': ['EUR', 500],
    '€500': ['EUR', 500],
    '500 євро': ['EUR', 500],
    '500 EUR': ['EUR', 500],
    '100 zł': ['PLN', 100],
    '100 злотих': ['PLN', 100],
    '100 PLN': ['PLN', 100],
    '£20': ['GBP', 20],
    '20 фунтів': ['GBP', 20],
    '70 CHF': ['CHF', 70],
    '10 000 грн': ['UAH', 10000],
    '10 000,50 грн.': ['UAH', 10000.5],
    '₴250': ['UAH', 250],
    '250 гривень': ['UAH', 250],
    '250 UAH': ['UAH', 250],
  };
  for (const [text, [ccy, amount]] of Object.entries(cases)) {
    assert.deepEqual(parseMoneyInput(text), { ok: true, amount, ccy }, text);
  }
});

test('a sum whose separators can be read two ways is refused, and the person is told how to write it', () => {
  assert.deepEqual(parseMoneyInput('450 000,000'), { ok: false, reason: 'unclear' });
  assert.deepEqual(parseMoneyInput('2100000,505 грн'), { ok: false, reason: 'unclear' });
  assert.deepEqual(parseMoneyInput('$1234.567'), { ok: false, reason: 'unclear' });
  assert.deepEqual(parseHryvniaInput('450 000,000'), { ok: false, reason: 'unclear' });
  // Сума групами по три цифри читається, як і раніше.
  assert.deepEqual(parseMoneyInput('1,234'), { ok: true, amount: 1234, ccy: null });
  assert.deepEqual(parseMoneyInput('450 000,00'), { ok: true, amount: 450000, ccy: null });
  assert.match(MONEY_ERRORS.unclear, /щонайбільше дві цифри/);
  assert.match(MONEY_ERRORS.unclear, /450 000,00/);
});

test('every reason for refusing a sum has words for the person', () => {
  for (const text of ['abc', '-5', '0', '450 000,000']) {
    const parsed = parseMoneyInput(text);
    assert.equal(parsed.ok, false, text);
    assert.equal(typeof MONEY_ERRORS[parsed.reason], 'string', parsed.reason);
  }
  assert.equal(typeof MONEY_ERRORS[parseHryvniaInput('100 USD').reason], 'string');
});

test('what is not a positive sum is refused with a reason instead of being guessed', () => {
  assert.deepEqual(parseMoneyInput(''), { ok: false, reason: 'empty' });
  assert.deepEqual(parseMoneyInput('   '), { ok: false, reason: 'empty' });
  assert.deepEqual(parseMoneyInput(null), { ok: false, reason: 'empty' });
  assert.deepEqual(parseMoneyInput('abc'), { ok: false, reason: 'format' });
  assert.deepEqual(parseMoneyInput('1e6'), { ok: false, reason: 'format' });
  assert.deepEqual(parseMoneyInput('12 тис'), { ok: false, reason: 'format' });
  assert.deepEqual(parseMoneyInput('100 USD EUR'), { ok: false, reason: 'format' });
  assert.deepEqual(parseMoneyInput('грн'), { ok: false, reason: 'format' });
  assert.deepEqual(parseMoneyInput('5-6'), { ok: false, reason: 'format' });
  assert.deepEqual(parseMoneyInput('-5'), { ok: false, reason: 'negative' });
  assert.deepEqual(parseMoneyInput('−5 000,00 грн'), { ok: false, reason: 'negative' });
  assert.deepEqual(parseMoneyInput('0'), { ok: false, reason: 'zero' });
  assert.deepEqual(parseMoneyInput('0,00 грн'), { ok: false, reason: 'zero' });
});

test('sums of operations are added up separately for every currency, the hryvnia first', () => {
  const ops = [
    { amount: 1200, ccy: 'USD' },
    { amount: 10000.1, ccy: 'UAH' },
    { amount: 0.2, ccy: 'UAH' },
    { amount: 300, ccy: 'EUR' },
    { amount: 800, ccy: 'USD' },
  ];
  assert.deepEqual(sumsByCurrency(ops), [{ ccy: 'UAH', amount: 10000.3 }, { ccy: 'USD', amount: 2000 }, { ccy: 'EUR', amount: 300 }]);
  assert.equal(sumsLabel(ops), `10${N}000,30 грн, 2${N}000,00 USD і 300,00 EUR`);
  assert.equal(sumsLabel(ops.slice(0, 2)), `10${N}000,10 грн і 1${N}200,00 USD`);
  assert.equal(sumsLabel([ops[0]]), `1${N}200,00 USD`);
  assert.equal(sumsLabel([]), '0,00 грн');
});

test('the hryvnia equivalent accepts hryvnias only', () => {
  assert.deepEqual(parseHryvniaInput('498 000,50'), { ok: true, amount: 498000.5, ccy: null });
  assert.deepEqual(parseHryvniaInput('498 000 грн'), { ok: true, amount: 498000, ccy: 'UAH' });
  assert.deepEqual(parseHryvniaInput('100 USD'), { ok: false, reason: 'currency' });
  assert.deepEqual(parseHryvniaInput('abc'), { ok: false, reason: 'format' });
  assert.deepEqual(parseHryvniaInput(''), { ok: false, reason: 'empty' });
});

test('a foreign currency named in free text is noticed, and look-alike words are not', () => {
  // Знахідка перевірки: на телефоні в поле суми не набрати «$», валюта лишалася «грн», а в описі стояло «за 12 000 доларів».
  const cases = {
    'оплата за розробку сайту, 12 000 доларів': ['USD'],
    'надходження 12 000,00 USD від ACME Inc.': ['USD'],
    'зарплата в доларах США': ['USD'],
    'переказ $1500 від брата': ['USD'],
    'отримала 1500$ і ще 300 €': ['USD', 'EUR'],
    'оплата 5000 євро за консультації': ['EUR'],
    'рахунок у EUR': ['EUR'],
    'зарплата з Польщі, 4 500 злотих': ['PLN'],
    'переказ 2000 zł': ['PLN'],
    'гонорар 900 фунтів стерлінгів': ['GBP'],
    'оплата 700 франків': ['CHF'],
    '12 тис. доларів за авто': ['USD'],
  };
  for (const [text, found] of Object.entries(cases)) assert.deepEqual(foreignCurrenciesIn(text), found, text);

  const clean = [
    '',
    'допомога на ремонт квартири, 10 000 грн',
    'переказ від сестри з Івано-Франківська',
    'продаж авто на вул. Франка, 5',
    'доля в спадщині, долучаю договір',
    'оплата за 3 фунти кави',
    'USDT', // це не долар, а справа іншої перевірки
    'європейський замовник',
    'злота осінь, злотник',
    'Долина, вул. Доларова',
  ];
  for (const text of clean) assert.deepEqual(foreignCurrenciesIn(text), [], text);
});

// «USD₮» є позначкою криптовалюти, а не долара: про неї каже сторож, а не запитання про валюту.
test('the sign of a stablecoin after the letters of a currency is not that currency', () => {
  for (const text of ['Отримав 500 USD₮', 'продаж usd₮', 'оплата в EUR₮']) assert.deepEqual(foreignCurrenciesIn(text), [], text);
  assert.deepEqual(foreignCurrenciesIn('Отримав 500 USD'), ['USD']);
});
