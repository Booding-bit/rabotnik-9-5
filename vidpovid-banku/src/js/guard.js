// Сторож: помічає, що людина описує операції з криптовалютою чи P2P-обміном.
// Таких пояснень сервіс не складає, хоч би в якому полі про це було написано.
// Це чесна підказка, а не замок: слова можна підібрати інші, тож перевірка лише не дає натрапити на відмову випадково.
// Звичайні P2P-перекази (з картки на картку) сюди не належать.

const B = '(?<![\\p{L}\\p{N}])';
// Скорочення назв монет пишуть і впритул до числа: «7000USDT», «0.5BTC». Літера перед ними означає інше слово (method).
const BL = '(?<![\\p{L}])';
const E = '(?![\\p{L}\\p{N}])';
const TAIL = "[\\p{L}’']*";
// Скорочення пишуть латиницею (p2p) і кирилицею: «р2р» схожими літерами та «п2п».
const P2P = '(?:p2p|р2р|п2п)';

// «Крипто…» рахується лише у словах про криптовалюту: криптографія чи ТОВ «Криптон» сюди не належать.
const CRYPTO_PARTS = '(?:валют|бірж|бирж|гаман|кошел|актив|обмін|обмен|трейд|інвест|инвест|монет|токен|ринк|ринок|рынок|рынк|платформ|карт|фонд|проєкт|проект|бізнес|бизнес|операц|переказ|платіж|платеж)';
const WALLET = `(?:wallet|гаман${TAIL}|кошел${TAIL}|вол{1,2}ет${TAIL})`;
const TELEGRAM = `(?:telegram|телеграм${TAIL}|tg|тг)`;
const CHURCH = '(?:храм|собор|церкв|церков|костел|костьол|монастир|базилік|лавр|каплиц|усипальн)';

// Слова, які означають лише криптовалюту. Чого тут навмисно немає, бо слово має й звичайне значення:
// «ефір» (прямий ефір), «біржа» (біржа фрілансу), «токен» (токен доступу), «wallet» (Apple Wallet),
// «через P2P» (так банки називають і переказ із картки на картку).
const STRONG = new RegExp([
  // Разом із поширеними помилками: «кріптовалюта», «криптавалюта».
  `${B}кр[иі]пт[оа][\\s-]?${CRYPTO_PARTS}${TAIL}`,
  // «Крипта» й «крипто» самі собою. Крипти храму й назви на зразок «Крипто-Буд» сюди не належать.
  `${B}кр[иі]пт(?:а|и|у|і|ою|о|е|ой)(?![\\p{L}\\p{N}]|-\\p{L})(?!\\s{1,3}(?:[\\p{L}’'-]+\\s{1,3})?${CHURCH})`,
  `${B}crypto(?:currenc(?:y|ies)|[\\s-]?(?:exchanges?|wallets?|assets?|trading|traders?))?${E}`,
  // Латинкою, як у рядках виписки: «kriptovaliuta», «kryptovalyuta», «kripta».
  `${B}kr[iy]pto[\\s-]?(?:val|birzh|gaman|haman|koshel|akt[iy]v|obmin|obmen|tr[ae][iy]d)\\p{L}*`,
  `${B}kr[iy]pt[aiuy]${E}`,
  `${BL}(?:usdt|usdc|tether|btc|bitcoins?|ethereum|nft|xrp|doge|dogecoin|litecoin|toncoin|notcoin|busd|staking|trc-?20|erc-?20|bep-?20)${E}`,
  '₿',
  `${B}(?:б[іи]тко[їійи]н|ефіріум|ефириум|етеріум|эфириум|стейблко[їи]н|альтко[їи]н|лайтко[їи]н|доджко[їи]н|тонко[їи]н|нотко[їи]н|майнінг|майнинг|майнер|стейкінг|стейкинг|юсдт|усдт|тезер|метамаск)${TAIL}`,
  // Розмовні назви: «стейбли», «криптуха», «коїни», «віртуалки», «юсд-т», «юесдіті», скорочення «крипт. активи».
  `${B}(?:стейбл|кр[иі]птух|ко[їі]н|юесд[іи]т[іи]|в[іи]ртуалк)${TAIL}`,
  `${B}юсд-т${E}`,
  `${B}кр[иі]пт\\.\\s{0,3}(?:актив|валют|гаман|кошел|б[іи]рж)${TAIL}`,
  // «Намайнив», «змайнене». «Майно» й «майнові права» сюди не належать.
  `${B}(?:на|з|ви)?майн(?:ив|ил|ит|иш|имо|ять|ен)${TAIL}`,
  `${B}(?:на|з)?майню${E}`,
  `${B}(?:binance|bybit|okx|white\\s?bit|coinbase|kucoin|huobi|mexc|bitget|metamask|bitfinex|bitstamp|bingx|exmo|htx|paxful|payward|localbitcoins|trezor|trust\\s?wallet)${E}`,
  // Kuna й Kraken бувають і прізвищем чи назвою: біржею вони стають разом зі словом про неї.
  `${B}(?:kuna|kraken)[\\s.*-]{0,2}(?:io|com|exchange|pro|pay|payout|code)${E}`,
  `${B}(?:б[іи]нанс|байнанс|байб[іи]т|вайт[\\s-]?б[іи]т|куко[їийі]н|хуоб[іи]|ко[іийї]нбейс|б[іи]тгет)${TAIL}`,
  `${B}${TELEGRAM}[\\s-]{1,3}${WALLET}`,
  `${B}${WALLET}\\s{1,3}(?:у|в|на|in)\\s{1,3}(?:telegram|телеграм${TAIL})`,
  `${B}(?:віртуальн|виртуальн|цифров)${TAIL}\\s{1,3}(?:актив|валют|монет)${TAIL}`,
  `${B}${P2P}[\\s-]{0,3}(?:обмін|обмен|торг|трейд|арбітраж|арбитраж|мерчант|бірж|бирж|угод|сделк|продаж|купівл|покуп|ордер|оголошен|объявлен)${TAIL}`,
  // Те саме у зворотному порядку: «обмін P2P», «торгівля через P2P». «Переказ через P2P» сюди не належить.
  `${B}(?:обмін|обмен|торг|трейд|арбітраж|арбитраж|мерчант|ордер)${TAIL}[\\s-]{1,3}(?:(?:на|у|в|через|по)\\s{1,3})?${P2P}${E}`,
].join('|'), 'giu');

// Слова, які бувають і назвою монети чи біржі, і чимось звичайним: TRX-тренування, підрозділ Kraken, прізвище Kuna,
// ETH Zürich, P2P-платформа відеодзвінків. Вони дають відмову, але пряме заперечення зв'язку з криптовалютою
// в тому самому тексті її знімає, якщо в реченні зі словом немає мови про продаж, купівлю чи обмін.
const SOFT = new RegExp([
  `${BL}(?:eth|trx|ltc|solana)${E}`,
  `${B}(?:kraken|kuna)${E}`,
  `${B}(?:кракен|солан)(?:а|у|і|ом|ою|и)?${E}`,
  `${B}кун(?:а|у|ою)${E}`,
  // «Тетер» і «бітки» в розмовній мові. Прізвище Тетеря сюди не потрапляє.
  `${B}тетер(?:а|у|ом|ів|ах|ами)?${E}`,
  `${B}б[іи]т(?:ок|ка|ку|ком|ки|ків|ков|кам|ками|ках)${E}`,
  `${B}${P2P}[\\s-]{0,3}(?:майданчик|платформ)${TAIL}`,
  // «Покупці на P2P», «продаю в P2P»: майданчик названо самим скороченням. «На P2P-переказ» і «в P2P на картку» сюди не належать.
  `${B}${P2P}(?<=${B}(?:на|у|в)\\s{1,3}${P2P})${E}(?![\\s-]{0,3}(?:переказ|перевод|платіж|платеж|поповнен)|\\s{1,3}на\\s{1,3}(?:[\\p{L}’']+\\s{1,3})?(?:картк|карт[уы]|рахун|счет|счёт))`,
].join('|'), 'giu');

// Toncoin, Dai та BNB пишуть великими літерами; малими це звичайні слова (button, тон, Air BnB).
const SOFT_CASED = new RegExp(`${B}(?:TON|DAI|BNB)${E}`, 'gu');

// Загальні слова про криптовалюту: саме їх має заперечувати речення, яке знімає відмову через слово з двома значеннями.
const GENERIC = /^(?:кр[иі]пт|crypto|kr[iy]pt|віртуальн|виртуальн|цифров)/u;

const INVISIBLE = /[­͏؜ᅟᅠ឴឵᠋-᠎​-‏‪-‮⁠-⁤⁦-⁯︀-️﻿]/gu;
const APOSTROPHES = /['`´′‘‛ʹʻʼˈ՚ꞌ‵]/gu;
const GREEK = { Α: 'A', Β: 'B', Ε: 'E', Ζ: 'Z', Η: 'H', Ι: 'I', Κ: 'K', Μ: 'M', Ν: 'N', Ο: 'O', Ρ: 'P', Τ: 'T', Υ: 'Y', Χ: 'X', ο: 'o' };
const GREEK_ALIKE = /[ΑΒΕΖΗΙΚΜΝΟΡΤΥΧο]/gu;

// Текст для перевірки: без невидимих знаків і наголосів, з одним видом апострофа, з літерами звичайної ширини.
// Знак ₮ банки й біржі пишуть у «USD₮»: це та сама літера T. У лист іде текст людини, а не цей.
function normalized(text) {
  return String(text ?? '')
    // Апострофи першими: знак ´ після зведення до звичайної ширини розпався б на пробіл і наголос.
    .replace(APOSTROPHES, '’')
    .normalize('NFKC')
    .replace(INVISIBLE, '')
    .replace(/\p{M}+/gu, '')
    .replace(/₮/gu, 'T')
    .replace(GREEK_ALIKE, (letter) => GREEK[letter]);
}

function unique(list) {
  return [...new Set(list)];
}

// ---------- Слова, набрані двома абетками ----------

const LATIN_TO_CYRILLIC = { a: 'а', b: 'в', c: 'с', e: 'е', h: 'н', i: 'і', k: 'к', m: 'м', o: 'о', p: 'р', t: 'т', x: 'х', y: 'у' };
const CYRILLIC_TO_LATIN = Object.fromEntries(Object.entries(LATIN_TO_CYRILLIC).map(([latin, cyrillic]) => [cyrillic, latin]));
const WORD = /[\p{L}\p{N}’']+/gu;
const HAS_LATIN = /[a-z]/i;
const HAS_CYRILLIC = /[а-яіїєґё]/i;
// Слово великими кириличними літерами, кожна з яких виглядає як латинська: «ВТС», «ЕТН», «ОКХ».
const ALIKE_CAPITALS = /^[АВСЕНІКМОРТХУ]{3,}$/u;

function swapped(word, table) {
  let out = '';
  for (const char of word) {
    const lower = char.toLowerCase();
    out += lower.length === char.length && table[lower] ? table[lower] : char;
  }
  return out;
}

// Слово з літерами обох абеток («Бiнанс» з латинською i, «USDТ» з кириличною Т) читаємо ще двома способами:
// суто латинкою й суто кирилицею. Слово великими кириличними літерами, схожими на латинські, читаємо ще й латинкою.
// Рядки тієї самої довжини, тож місце знахідки в них те саме, що й у тексті людини.
function readings(text) {
  let latin = '';
  let cyrillic = '';
  let last = 0;
  for (const match of text.matchAll(WORD)) {
    const word = match[0];
    const mixed = HAS_LATIN.test(word) && HAS_CYRILLIC.test(word);
    if (!mixed && !ALIKE_CAPITALS.test(word)) continue;
    const gap = text.slice(last, match.index);
    latin += gap + swapped(word, CYRILLIC_TO_LATIN);
    cyrillic += gap + (mixed ? swapped(word, LATIN_TO_CYRILLIC) : word);
    last = match.index + word.length;
  }
  if (last === 0) return [text];
  const rest = text.slice(last);
  return [text, latin + rest, cyrillic + rest];
}

// ---------- Слова, набрані по літері ----------

const LETTER = /[\p{L}\p{N}]/u;
// Три й більше окремих літер чи цифр через пробіл, дефіс, крапку тощо: «U S D T», «U-S-D-T», «Б І Т К О Ї Н».
const SPELLED = /(?<![\p{L}\p{N}])[\p{L}\p{N}](?:[\s\-‐-―._*·•/|+,]{1,3}[\p{L}\p{N}](?![\p{L}\p{N}])){2,}/gu;

// Той самий текст, у якому такі літери зведено в слово, і для кожного знака його місце в тексті людини.
// Якщо слів по літері немає, повертає null.
function spelledOut(text) {
  let out = '';
  const places = [];
  let last = 0;
  const keep = (from, to) => {
    for (let index = from; index < to; index += 1) places.push(index);
    out += text.slice(from, to);
  };
  for (const match of text.matchAll(SPELLED)) {
    keep(last, match.index);
    let offset = match.index;
    for (const char of match[0]) {
      if (LETTER.test(char)) {
        for (let unit = 0; unit < char.length; unit += 1) places.push(offset + unit);
        out += char;
      }
      offset += char.length;
    }
    last = match.index + match[0].length;
  }
  if (last === 0) return null;
  keep(last, text.length);
  return { text: out, places };
}

// Де в тексті стоять згадки: від початку до кінця, без накладань, у порядку появи.
// soft позначає слово з двома значеннями.
function spansOf(text) {
  const all = [];
  const collect = (reading, base, pattern, soft, places) => {
    for (const match of reading.matchAll(pattern)) {
      const from = match.index;
      const to = match.index + match[0].length;
      const start = places ? places[from] : from;
      const end = places ? places[to - 1] + 1 : to;
      // Слово, яке стало згадкою лише після заміни кириличних літер латинськими («ВТС»), могло бути й скороченням.
      const alike = reading !== base && reading.slice(from, to) !== base.slice(from, to) && !HAS_LATIN.test(base.slice(from, to));
      all.push({ start, end, soft: soft || alike });
    }
  };
  const scan = (base, places) => {
    for (const reading of readings(base)) {
      collect(reading, base, STRONG, false, places);
      collect(reading, base, SOFT, true, places);
    }
    collect(base, base, SOFT_CASED, true, places);
  };
  scan(text, null);
  const spelled = spelledOut(text);
  if (spelled) scan(spelled.text, spelled.places);
  all.sort((a, b) => a.start - b.start || b.end - a.end || Number(a.soft) - Number(b.soft));
  const spans = [];
  for (const span of all) {
    if (spans.length === 0 || span.start >= spans[spans.length - 1].end) spans.push(span);
  }
  return spans;
}

function wordAt(text, span) {
  return text.slice(span.start, span.end).toLowerCase();
}

// Усі згадки, як їх написано (малими літерами), без повторів.
export function cryptoMentions(text) {
  const source = normalized(text);
  return unique(spansOf(source).map((span) => wordAt(source, span)));
}

// ---------- Заперечення ----------
// Банк може прямо запитати про криптовалюту, і чесна відповідь «ні» має пройти. Згадка не дає відмови лише тоді,
// коли все речення з нею є запереченням одного з трьох видів:
// 1. Заперечення самого зв'язку: «Операції не пов'язані з криптовалютою.», «Криптовалютою не займаюся.»,
//    «Жодних операцій з USDT.». Перед ним може стояти інша частина речення без згадок, після нього — лише
//    пояснення, що це за гроші («…, це допомога від сина»).
// 2. Заперечення однієї дії чи володіння: «USDT не купував.», «Віртуальних активів не маю.». Воно має бути цілим
//    реченням, а решта тексту не може називати іншу дію без предмета («Не купував USDT. Продавав.»):
//    так заперечення купівлі підтверджувало б продаж.
// 3. «Це не …»: «Це не криптовалюта, а подарунок від мами.». Після «а» не може стояти та сама річ іншими словами.
// Усе інше сервіс читає як згадку й листа не складає. Заперечення після самої операції («Продав, а не купив USDT»),
// про частину грошей («частина коштів не пов'язана…»), з непевністю, з «більше не», «крім», «тільки»
// чи з продовженням («не продавав, а купував») заперечення не дає.

const MARK = '§';
const NOT_WORD = "(?![\\p{L}\\p{N}’'§])";
const SP = '\\s';

const PREP = `(?:з|із|зі|до|за|від|на|у|в|про|щодо|через|с|со|к|от|о|об|по)${NOT_WORD}`;
// Загальні назви зв'язків і дій, які можуть стояти між запереченням і згадкою.
const NEUTRAL = `(?:(?:операц|угод|сделк|справ|стосунк|відношенн|отношени|зв[’']?язк|связ|розрахунк|расч[её]т|надходжен|поступлен|переказ|перевод|дох[оі]д|оплат|використанн|использовани|участ|обіг|оборот|торгівл|торговл|бірж|бирж|майданчик|платформ|будь-як|інш|друг|жодн|ніяк|никак)${TAIL}|чином${NOT_WORD})`;
// Назви однієї дії: заперечення з ними каже лише про цю дію.
const ACTION = `(?:купівл|покупк|продаж|обмін|обмен|інвестиц|инвестиц|виведенн|вывод|зберіганн|хранени|отриманн|получени|придбанн)${TAIL}`;
const LINK = `(?:${PREP}|${NEUTRAL}|${ACTION})`;
const CONJ = `(?:і|й|та|чи|або|ані|ні|и|или|ни)${NOT_WORD}`;
// Між двома діями може стояти сполучник: «не пов'язана з купівлею чи продажем §».
const OBJECT = `(?:(?:${LINK}|(?<=${ACTION}${SP})${CONJ})${SP}){0,5}${MARK}`;
const JOIN = `(?:\\s?,\\s?(?:${CONJ}${SP})?|${SP}${CONJ}${SP})`;
// Перелік згадок іде через кому чи сполучник. Без них наступною може бути лише згадка з прийменником («USDT на Binance»):
// «не пов'язані з криптовалютою операції з USDT» переліком не є.
// «Ні з криптовалютою, ні з P2P-обміном»: частка може стояти й перед першою згадкою.
const OBJECTS = `(?:(?:ні|ані|ни)${SP})?${OBJECT}(?:${JOIN}${OBJECT}|${SP}${PREP}${SP}${MARK}){0,7}`;

// Дієслова, які заперечують сам зв'язок із криптовалютою.
const GENERAL_VERB = `(?:(?:є|був|була|було|були|был|была|было|были)${NOT_WORD}|(?:пов[’']?язан|стосу|займа|працю|використову|користу|торгу|здійсню|провод|провад|связан|занима|работа|использу)${TAIL})`;
// Дієслова однієї дії. «Не можу вивести USDT» чи «не маю документів на USDT» запереченням не є:
// людина саме про криптовалюту й пише.
const ACTION_VERB = `(?:купу|купля|купив|купил|продав|продаю|продал|отриму|отрима|міня|обміню|обміня|інвесту|володі|зберіга|вклада|покупа|получа|получи|вивод|вивів|вивел|вывод|вывел|трима)${TAIL}`;
const HAVE = `(?:маю|має|мають|маємо|мав|мала|мали|имею|имеет|имеют|имеем|имел|имела)${NOT_WORD}`;
const ADVERB = `(?:ніколи|взагалі|зовсім|теж|також|ніяк|особисто|никогда|вообще|совсем|никак)${NOT_WORD}`;
const NEGATION = `(?:${ADVERB}${SP})?не${SP}(?:${GENERAL_VERB}|${ACTION_VERB}|${HAVE})`;
const NEGATIONS = `${NEGATION}(?:${JOIN}${NEGATION}){0,3}`;
// «Немає операцій з…», «операцій з… немає».
const NONE = `(?:немає|нема|нет|нету)${NOT_WORD}`;
// Слова, якими може починатися заперечення: хто чи що не пов'язане. «Частина коштів» чи «інші надходження» сюди
// не належать: за ними стоїть решта, яка якраз пов'язана.
const FILLER = `(?:(?:я|ми|ніколи|взагалі|зовсім|теж|також|це|ці|цей|ця|вони|мої|мій|моя|моє|наш|наша|наше|наші|всі|усі|ніяк|жодним|чином|аж|з|із|мы|никогда|вообще|совсем|никак|мои|эти|этот|эта)${NOT_WORD}|(?:операц|кошт|грош|надходжен|переказ|плат[еі]ж|дох[оі]д|діяльн|розрахунк|оплат|зазначен|вказан|наведен|жодн|стосунк|відношенн|отношени|зв[’']?язк|справ)${TAIL})`;
const OPENING = '[\\s«"„“(]{0,4}';
const CLAUSE_START = `(?<=^${OPENING}|[,:;—–(-]\\s?|${B}(?:і|й|та|а|але|проте|однак|чи|або|бо|и|но|или)${SP})`;
// Що може стояти перед «без…»: «Розрахунки проводилися без використання криптовалюти». «Продав без Binance» сюди не належить.
const WITHOUT_LEAD = `(?:(?:проводил|здійснювал|відбувал|проходил|проведен|здійснен|отриман|надійшл|проводят|здійснюют|відбувают)${TAIL}${SP}|(?:були|було|був|була|є)${SP})?`;
const SUBJECT = `(?:кошт|грош|надходжен|переказ|операц|плат[еі]ж|оплат|дох[оі]д)${TAIL}`;
const IT = `(?:(?:це|то|ці|цей|ця|это)${NOT_WORD}(?:${SP}${SUBJECT})?|${SUBJECT})`;
const NO = `(?:ні|нет)${NOT_WORD}`;

const CORES = [
  // «не пов'язані з §», «не купував § і не продавав §», «не купував і не продавав §», «немає операцій з §»
  { pattern: new RegExp(`${CLAUSE_START}(?:${FILLER}${SP}){0,4}(?:${NEGATIONS}|${NONE})${SP}${OBJECTS}(?:${JOIN}${NEGATIONS}(?:${SP}${OBJECTS})?){0,3}`, 'gu') },
  // «жодних операцій з §», «жодних операцій з § я не проводив», «жодного стосунку до § не маю»
  { pattern: new RegExp(`${CLAUSE_START}(?:${FILLER}${SP}){0,4}(?:жодн|ніяк|никак)${TAIL}${SP}${OBJECTS}(?:(?:${SP}${FILLER}){0,4}${SP}(?:${NEGATIONS}|${NONE}))?`, 'gu') },
  // «без §», «без використання §»
  { pattern: new RegExp(`${CLAUSE_START}(?:${FILLER}${SP}){0,3}${WITHOUT_LEAD}без${SP}${OBJECTS}`, 'gu') },
  // «§ не займаюся», «з § операції не пов'язані», «я § не займаюся і не займався», «операцій з § немає», «§ не маю»
  { pattern: new RegExp(`${CLAUSE_START}(?:${FILLER}${SP}){0,3}${OBJECTS}(?:${SP}${FILLER}){0,4}${SP}(?:${NEGATIONS}|${NONE})`, 'gu') },
  // «це не §», «це не § і не §»
  // «це перекази від сина, а не §», «гроші — допомога сина, не §»: заперечення наприкінці, після пояснення, що це за гроші
  { trailing: true, pattern: new RegExp(`,\\s?(?:а${SP})?не${SP}(?:${PREP}${SP})?${MARK}(?:${JOIN}(?:не${SP})?(?:${PREP}${SP})?${MARK}){0,3}`, 'gu') },
  { identity: true, pattern: new RegExp(`^${OPENING}(?:${NO}[\\s,.:—–-]{0,3})?(?:${IT}${SP})?(?:${ADVERB}${SP})?не${SP}(?:${PREP}${SP})?${MARK}(?:${JOIN}(?:не${SP})?(?:${PREP}${SP})?${MARK}){0,3}`, 'gu') },
];

// Чи каже заперечення лише про одну дію («не купував», «не є доходом від продажу») або про володіння («не маю §», «§ немає»).
const ONE_ACTION = new RegExp(`${B}не${SP}${ACTION_VERB}|${B}${ACTION}`, 'u');
const HOLDING = new RegExp(`${B}не${SP}${HAVE}|${B}${NONE}`, 'u');
const RELATION = new RegExp(`${B}(?:операц|угод|сделк|справ|стосунк|відношенн|отношени|зв[’']?язк|связ|розрахунк|расч[её]т)${TAIL}`, 'u');

function oneSided(core) {
  return ONE_ACTION.test(core) || (HOLDING.test(core) && !RELATION.test(core));
}

// Слова, з якими заперечення вже не заперечує: виняток («крім», «тільки»), «раніше так» («більше не», «вже не»)
// і непевність чи частина («можливо», «майже», «частково», «якщо»).
const VOIDING = new RegExp(`${B}(?:крім|окрім|опріч|винятк${TAIL}|виключенн${TAIL}|хіба|лише|лиш|тільки|виключно|кроме|только|лишь|исключени${TAIL}|исключительно|більше|вже|уже|тепер|зараз|нині|наразі|раніше|колись|давно|відтоді|відколи|після|поки|доки|ще|больше|теперь|сейчас|раньше|после|пока|ещё|еще|можливо|мабуть|напевно|певно|здається|начебто|навряд|майже|частково|почасти|переважно|здебільшого|якщо|якби|возможно|наверное|почти|частично|если)${E}`, 'iu');

// Подвійне заперечення стверджує: «не без участі…», «не можу сказати, що не пов'язані…».
const DOUBLE = new RegExp(`${B}не${SP}без${NOT_WORD}|${B}(?:що|щоб|щоби|ніби|нібито|наче|что|чтобы|будто)${SP}не${NOT_WORD}`, 'u');

const BUT = '(?:а|але|проте|однак|зате|хоча|хоч|втім|но|однако|зато|хотя)';
const BUT_INSIDE = new RegExp(`${B}${BUT}${E}`, 'iu');

// ---------- Пояснення поруч із запереченням ----------
// Після «ні» людина часто каже, що це за гроші: «Ні, це повернення боргу від брата.» Таке пояснення має назвати
// гроші чи їхнє джерело само. «Продавав.», «отримав у подарунок», «це кошти від їх продажу» джерела не називають:
// вони продовжують розмову про ту саму криптовалюту.

// Слова, які відсилають до вже названого.
const BACK = new RegExp(`${B}(?:її|їх|їхн${TAIL}|його|них|неї|нього|ними|нею|ним|цього|цієї|цих|цим|цими|цій|цю|тих|того|тієї|тим|тими|ту|так(?:ий|а|е|і|ого|ої|ому|ій|им|их|ими|ую|ой|ие)|саме|само|самі|інш${TAIL}|зазначен${TAIL}|вказан${TAIL}|згадан${TAIL}|названи${TAIL}|вищезгадан${TAIL}|вищезазначен${TAIL}|все|усе|всі|усі|всього|усього|всё|весь|решт${TAIL}|ее|её|их|его|этого|этой|этих|этим|той|тех|остальн${TAIL}|друг(?:ой|ая|ое|ие|ого|их))${E}`, 'u');
// Слова про угоду з монетами: продаж, купівля, обмін, виведення, біржа, гаманець.
const DEAL_STEM = '(?:прода|перепрод|розпрод|купів|купу|купи|купл|придба|покуп|обм[іе]н|мін(?:я|ю)|вивед|вивів|вивод|вивел|вивест|вывод|вывел|вывест|вывед|торг(?:у|івл|овл)|трейд|інвест|инвест|конверт|реаліз|реализ|ордер|арбітраж|арбитраж|стейк|монет|токен|ко[їи]н|гаман|кошел|бірж|бирж)';
const DEAL = new RegExp(`${B}${DEAL_STEM}`, 'u');
const DEAL_WORD = new RegExp(`^${DEAL_STEM}`, 'u');
// Продаж чи купівля звичайної речі криптовалюти не стосується: «кошти від продажу автомобіля».
const THING = `(?:авто${TAIL}|автівк${TAIL}|машин${TAIL}|пікап${TAIL}|позашляховик${TAIL}|транспорт${TAIL}|квартир${TAIL}|будинк${TAIL}|дом[ау]${E}|житл${TAIL}|нерухом${TAIL}|землі${E}|ділянк${TAIL}|гараж${TAIL}|дач${TAIL}|майна${E}|реч(?:ей|і)${E}|товар${TAIL}|мебл${TAIL}|технік${TAIL}|телефон${TAIL}|ноутбук${TAIL}|комп[’']?ютер${TAIL}|велосипед${TAIL}|мотоцикл${TAIL}|генератор${TAIL}|обладнанн${TAIL}|інструмент${TAIL}|спорядженн${TAIL}|матеріал${TAIL}|запчастин${TAIL}|абонемент${TAIL}|квитк${TAIL}|квитків${E}|путівк${TAIL}|худоб${TAIL}|врожа${TAIL}|урожа${TAIL}|зерн${TAIL}|продукт${TAIL}|продукц${TAIL}|послуг${TAIL}|одяг${TAIL}|взутт${TAIL}|книг${TAIL}|ліків${E}|ліки${E}|овоч${TAIL}|фрукт${TAIL}|молок${TAIL}|м[’']?яс${TAIL}|меду${E}|палив${TAIL}|дров${E}|подарунк${TAIL})`;
const OWN = `(?:власн|мого|моєї|моїх|мої|нашо|наши|свого|своєї|своїх|стар|вживан|особист|спільн|батьківськ|сімейн|успадкован|подарован|легков|вантажн|земельн|житлов|побутов)${TAIL}`;
const PLAIN_DEAL = new RegExp(`${B}(?:прода|перепрод|розпрод|купів|купу|купи|купл|придба|покуп|реаліз|реализ)${TAIL}${SP}(?:${OWN}${SP}){0,2}${THING}|${B}(?:бірж|бирж)${TAIL}${SP}(?:праці${E}|труда${E}|фр[іи]ланс${TAIL})|${B}обм[іе]н${TAIL}${SP}(?:дани|данны|досвід|опыт|інформац|информац|повідомлен|сообщен)${TAIL}`, 'giu');

// Чи йдеться в тексті про угоду, предмет якої не названо звичайною річчю.
function namesDeal(text) {
  return DEAL.test(text.replace(PLAIN_DEAL, ' '));
}

// Речення одразу після заперечення, яке відсилає до заперечуваного й каже про угоду: «Не пов'язані з USDT. Продав їх давно.»
// Якщо в ньому названо звичайну річ («квартиру продав, гроші від її продажу…»), займенник стосується її.
const PRONOUN = new RegExp(`${B}(?:її|їх|його|них|неї|нього|ними|нею|ним|ее|её|их|его|ней|ними)${E}`, 'u');
const THING_NAMED = new RegExp(`${B}${THING}`, 'u');

function pointsBack(text) {
  return PRONOUN.test(text) && DEAL.test(text) && !THING_NAMED.test(text);
}

function selfContained(text) {
  return !text.includes(MARK) && !BUT_INSIDE.test(text) && !BACK.test(text) && !namesDeal(text);
}

// З чого починається пояснення, що це за гроші: «це…», «кошти…», «переказ від…», «продаж автомобіля».
const OPENER = new RegExp(`^(?:(?:це|то|ці|цей|ця|кошти|гроші|надходження|дохід|доходи|аліменти|повернення)${NOT_WORD}|(?:переказ|оплат|операці|зарплат|заробітн|пенсі|допомог|подарун|позик|виплат|стипенді|гонорар|премі|відшкодуванн|компенсаці|страхов|спадщин|заощадженн|продаж|борг|кредит|депозит|вклад|матеріальн|благодійн|збір|донат|оренд|дивіденд|відсотк|грант|субсиді|соціальн|лікарнян|відпускн|декретн)${TAIL})`, 'u');

function explains(text) {
  return OPENER.test(text) && selfContained(text);
}

const END = /^[\s"»”)]*$/u;
const CONTINUED = /^\s?[,:;—–-]\s?(.+?)[\s"»”)]*$/u;
const INSTEAD = new RegExp(`^\\s?,?\\s?а${SP}(.+?)[\\s"»”)]*$`, 'u');
const LEAD_ONLY = new RegExp(`^${OPENING}(?:${NO}[\\s,.:—–-]{0,3})?$`, 'u');

// Речення без згадок, яке нічого не стверджує про ту саму криптовалюту: «ні», заперечення («не купував і не продавав»)
// або пояснення, що це за гроші. deny вимагає, щоб воно починалося із заперечення.
// Заперечує лише «не» з дієсловом про зв'язок, дію чи володіння. «Не знаю» чи «не зовсім» відповіддю «ні» не є.
const NEGATION_CLAUSE = new RegExp(`^(?:${FILLER}${SP}){0,4}(?:${NEGATION}|ніколи${NOT_WORD}|жодн${TAIL}|немає${NOT_WORD}|нема${NOT_WORD}|нету?${NOT_WORD}|ані${NOT_WORD}|ні${NOT_WORD})`, 'u');
const NO_START = new RegExp(`^${NO}[\\s,.:!—–-]*`, 'u');
const CLAUSE_END = /[,:;—–]|\s-\s/u;
const DENYING = /^(?:не|ні|ані)$/u;

function negationClause(clause) {
  if (!NEGATION_CLAUSE.test(clause) || BUT_INSIDE.test(clause)) return false;
  // Кожне слово про угоду має бути заперечене саме: «не купував і не продавав», а не «не купував продавав».
  const words = clause.split(/\s+/u);
  return words.every((word, index) => !DEAL_WORD.test(word) || DENYING.test(words[index - 1] || ''));
}

function quiet(skeleton, { deny = false } = {}) {
  let rest = skeleton.replace(/[«»"„“”()]/gu, ' ').replace(/\s+/gu, ' ').trim();
  if (rest === '') return !deny;
  if (rest.length > MAX_SENTENCE || VOIDING.test(rest) || DOUBLE.test(rest)) return false;
  let denied = false;
  const no = NO_START.exec(rest);
  if (no) {
    rest = rest.slice(no[0].length);
    denied = true;
  }
  while (rest !== '') {
    if (OPENER.test(rest)) return (denied || !deny) && selfContained(rest);
    const cut = CLAUSE_END.exec(rest);
    const clause = (cut ? rest.slice(0, cut.index) : rest).trim();
    if (!negationClause(clause)) return false;
    denied = true;
    rest = cut ? rest.slice(cut.index + cut[0].length).replace(/^[\s,:;—–-]+/u, '') : '';
  }
  return denied || !deny;
}

const MAX_SENTENCE = 2000;

// Межі речень: крапка, знак оклику чи питання, крапка з комою, новий рядок. Крапка всередині згадки
// чи між цифрами («0.5») речення не ділить. Для кожного речення: початок, кінець і знак, яким воно скінчилося.
function sentences(text, spans) {
  const bounds = [];
  let start = 0;
  let next = 0;
  for (let index = 0; index < text.length; index += 1) {
    while (next < spans.length && spans[next].end <= index) next += 1;
    const char = text[index];
    if (!'.!?;\n…'.includes(char)) continue;
    if (next < spans.length && spans[next].start <= index) continue;
    if (char === '.' && /\d/.test(text[index - 1] || '') && /\d/.test(text[index + 1] || '')) continue;
    bounds.push([start, index, char]);
    start = index + 1;
  }
  bounds.push([start, text.length, '']);
  return bounds;
}

// Речення малими літерами, де кожну згадку замінено одним знаком, а пробіли стиснуто.
function skeletonOf(text, start, end, inside) {
  let skeleton = '';
  let last = start;
  const plain = (from, to) => text.slice(from, to).replaceAll(MARK, ' ').toLowerCase();
  for (const span of inside) {
    skeleton += plain(last, span.start) + MARK;
    last = span.end;
  }
  return (skeleton + plain(last, end)).replace(/\s+/g, ' ');
}

// Заперечення в реченні: з якого місця воно йде і якого воно виду. Питання, речення з винятком, непевністю
// чи подвійним запереченням і надто довгі речення заперечень не мають.
// «Інших операцій з криптовалютою не було»: слово «інших» каже, що описані операції якраз із нею.
const OTHER_OPS = new RegExp(`${B}(?:інш|друг)${TAIL}\\s{1,3}(?:операц|угод|сделк|надходжен|поступлен|переказ|перевод|плат[іе]ж)`, 'iu');

function denialIn(skeleton, closing) {
  if (OTHER_OPS.test(skeleton)) return null;
  if (closing === '?' || skeleton.length > MAX_SENTENCE || VOIDING.test(skeleton) || DOUBLE.test(skeleton)) return null;
  let best = null;
  for (const { pattern, identity, trailing } of CORES) {
    for (const match of skeleton.matchAll(pattern)) {
      if (best && match.index >= best.from) break;
      const kind = denialKind(skeleton, match, identity, trailing);
      if (kind) best = { from: match.index, kind };
    }
  }
  return best;
}

function denialKind(skeleton, match, identity, trailing) {
  const after = skeleton.slice(match.index + match[0].length);
  if (trailing) {
    const lead = skeleton.slice(0, match.index).replace(/[«»"„“”()]/gu, ' ').replace(/\s+/gu, ' ').trim();
    return END.test(after) && explains(lead) ? 'general' : null;
  }
  if (identity) {
    if (END.test(after)) return 'general';
    const instead = INSTEAD.exec(after);
    if (instead) return selfContained(instead[1]) ? 'general' : null;
    const continued = CONTINUED.exec(after);
    return continued && explains(continued[1]) ? 'general' : null;
  }
  if (oneSided(match[0])) {
    return LEAD_ONLY.test(skeleton.slice(0, match.index)) && END.test(after) ? 'action' : null;
  }
  if (END.test(after)) return 'general';
  const continued = CONTINUED.exec(after);
  return continued && explains(continued[1]) ? 'general' : null;
}

// Слово з двома значеннями, яке в тексті вочевидь є назвою, а не монетою: частина складного слова («TRX-петлі»),
// назва компанії («Solana Labs», «ETH Zurich») або назва в лапках після звичайного слова («колекції «Solana»»).
// Таке слово лишається двозначним, навіть коли поруч сказано про продаж: пряме заперечення його знімає.
const LATIN_WORD = /^\s[A-Za-z][A-Za-z.]+/u;
const COMPOUND = /^-(\p{L}+)/u;
const QUOTED_AFTER = /(\p{L}+)\s[«"„“]$/u;

// Слово перед назвою, яке прямо каже, що далі назва: «з принтом Kraken», «бренду Solana», «від компанії Kraken».
const LABEL_BEFORE = new RegExp(`${B}(?:принт|логотип|бренд|марк|фірм|компані|колекці|модел|виробник|назв|магазин|видавництв)${TAIL}\\s[«"„“]?$`, 'u');

function nameLike(source, span, spans) {
  if (!span.soft) return false;
  const after = source.slice(span.end);
  const before = source.slice(0, span.start);
  const compound = COMPOUND.exec(after);
  if (compound) return !DEAL_WORD.test(compound[1].toLowerCase());
  const quoted = QUOTED_AFTER.exec(before);
  if (quoted && /^[»"”]/u.test(after)) return !DEAL_WORD.test(quoted[1].toLowerCase());
  if (LABEL_BEFORE.test(before.toLowerCase())) return true;
  const next = LATIN_WORD.exec(after);
  return Boolean(next) && !spans.some((other) => other.start === span.end + 1);
}

// Розбір тексту по реченнях: які згадки щось стверджують, а які стоять у запереченні.
function review(text) {
  const source = normalized(text);
  const spans = spansOf(source);
  const rows = [];
  let next = 0;
  for (const [start, end, closing] of sentences(source, spans)) {
    const inside = [];
    while (next < spans.length && spans[next].end <= end) {
      if (spans[next].start >= start) inside.push(spans[next]);
      next += 1;
    }
    const skeleton = skeletonOf(source, start, end, inside);
    const row = { skeleton, closing, mentions: inside.length, claims: [], denied: [], kind: null };
    if (inside.length > 0) {
      const denial = denialIn(skeleton, closing);
      let position = -1;
      for (const span of inside) {
        position = skeleton.indexOf(MARK, position + 1);
        (denial && position >= denial.from ? row.denied : row.claims).push(span);
      }
      if (denial) row.kind = denial.kind;
    }
    rows.push(row);
  }
  // Заперечення однієї дії тримається лише тоді, коли решта тексту не називає іншої дії з тим самим.
  if (rows.some((row) => row.kind === 'action')) {
    const loud = rows.some((row) => (row.mentions > 0 ? row.claims.length > 0 : row.closing === '?' || !quiet(row.skeleton)));
    if (loud) {
      for (const row of rows) {
        if (row.kind !== 'action') continue;
        row.claims.push(...row.denied);
        row.denied = [];
        row.kind = null;
      }
    }
  }
  // Заперечення, одразу після якого сказано про угоду з тим самим («…Продав їх давно.»), запереченням не є.
  let following = null;
  for (let index = rows.length - 1; index >= 0; index -= 1) {
    const row = rows[index];
    if (row.kind && following && following.mentions === 0 && pointsBack(following.skeleton)) {
      row.claims.push(...row.denied);
      row.denied = [];
      row.kind = null;
    }
    if (row.skeleton.trim() !== '') following = row;
  }
  // Пряме заперечення зв'язку з криптовалютою загалом: воно знімає відмову через слова з двома значеннями.
  const denies = rows.some((row) => row.kind === 'general' && row.denied.some((span) => GENERIC.test(wordAt(source, span))));
  // Слово з двома значеннями означає монету, якщо десь у тому самому тексті сказано про продаж, купівлю чи обмін
  // і предмет угоди не названо звичайною річчю: «Отримав TRX. Продав на біржі.»
  let deal = null;
  const claims = [];
  for (const row of rows) {
    for (const span of row.claims) {
      if (span.soft && deal === null) deal = rows.some((other) => namesDeal(other.skeleton));
      claims.push({ word: wordAt(source, span), soft: span.soft && (!deal || nameLike(source, span, spans)) });
    }
  }
  return { rows, claims, denies };
}

function wordsOf(claims, lifted) {
  return unique(claims.filter((claim) => !(lifted && claim.soft)).map((claim) => claim.word));
}

// Чи є в тексті пряме заперечення зв'язку з криптовалютою: «Операція не пов'язана з криптовалютою.», «Це не криптовалюта.»
export function deniesCrypto(text) {
  return review(text).denies;
}

// Чи є в тексті речення, яке заперечує хоч якийсь зв'язок із криптовалютою чи P2P-обміном і нічого про них не стверджує:
// «Операції не пов'язані з P2P-обміном.», «USDT не купував і не продавав.» Таке речення відповідає банкові, який про це питав.
export function answersCrypto(text) {
  const found = review(text);
  return found.claims.length === 0 && found.rows.some((row) => row.kind !== null && row.denied.length > 0);
}

// Згадки, які щось стверджують. Заперечення («операції не пов'язані з криптовалютою») згадкою не вважається.
// lifted каже, що зв'язок із криптовалютою заперечено в іншому полі тієї самої операції чи справи.
export function cryptoClaims(text, { lifted = false } = {}) {
  const found = review(text);
  return wordsOf(found.claims, lifted || found.denies);
}

function opTexts(op) {
  return [op.party, op.relation, op.note, ...Object.values(op.docsText || {}), ...(op.own || [])];
}

// Рядок виписки перевіряється весь: заперечень у ньому не буває.
function statementClaims(text) {
  const source = normalized(text);
  return spansOf(source).map((span) => ({ word: wordAt(source, span), soft: span.soft }));
}

// Що знайдено в операції: слова, чи всі вони з двома значеннями і чи всі вони з рядка виписки. null, якщо нічого.
// Заперечення в будь-якому тексті операції знімає слова з двома значеннями в усіх її текстах і в рядку виписки.
export function opCryptoFinding(op, { lifted = false } = {}) {
  const reviews = opTexts(op).map((text) => review(text));
  const lift = lifted || reviews.some((found) => found.denies);
  const typed = reviews.flatMap((found) => found.claims).filter((claim) => !(lift && claim.soft));
  const statement = statementClaims(op.imported).filter((claim) => !(lift && claim.soft));
  const all = [...typed, ...statement];
  if (all.length === 0) return null;
  // У яких полях стоять згадки, що лишилися: 'party', 'note' або 'many', якщо їх кілька чи це інше поле.
  const places = unique(reviews.flatMap((found, index) => (found.claims.some((claim) => !(lift && claim.soft)) ? [index] : [])));
  const field = places.length === 1 && places[0] === 0 ? 'party' : places.length === 1 && places[0] === 2 ? 'note' : 'many';
  return { words: unique(all.map((claim) => claim.word)), soft: all.every((claim) => claim.soft), statement: typed.length === 0, field };
}

// Усі вільні тексти операції й рядок виписки.
export function opCryptoClaims(op, options) {
  const found = opCryptoFinding(op, options);
  return found ? found.words : [];
}

// Поля шапки, спільні для листа-пояснення й додаткових листів.
function headerFields(c) {
  const p = c.profile;
  return [
    // Прізвище чи ім'я, схоже на назву монети або біржі («Куна», «Солана»), про операції нічого не каже.
    { step: 'profile', label: 'Прізвище, ім’я, по батькові', text: p.name, name: true },
    { step: 'profile', label: 'Банк, якому відповідаєте', text: p.bank },
    { step: 'profile', label: 'Адреса проживання', text: p.address },
    // Рахунок іде в шапку так, як його вписано.
    { step: 'profile', label: 'Рахунок (IBAN) або картка', text: p.account },
    // У податковому номері й телефоні слів не буває: якщо вони там є, це фраза, яка піде в лист.
    { step: 'profile', label: 'РНОКПП', text: p.taxId },
    { step: 'profile', label: 'Телефон', text: p.phone },
    // Слово в назві поштової скриньки («ivan.bitcoin@…») нічого не каже про операції. Текст із пробілами адресою не є.
    { step: 'profile', label: 'Електронна пошта', text: /\s/u.test(String(p.email ?? '').trim()) ? p.email : '' },
    { step: 'profile', label: 'Номер запиту', text: c.request ? c.request.number : '' },
  ];
}

// Поля, у яких є згадки: слова і те, чи всі вони з двома значеннями.
function withWords(fields, lifted) {
  return fields.map(({ name, ...field }) => {
    const found = review(field.text);
    const claims = found.claims.filter((claim) => !((lifted || found.denies || name) && claim.soft));
    return { ...field, words: unique(claims.map((claim) => claim.word)), soft: claims.every((claim) => claim.soft) };
  }).filter((field) => field.words.length > 0);
}

// Слова про криптовалюту в шапці листа: в імені, назві банку, адресі чи полі рахунку.
export function headerCryptoClaims(c, { lifted = false } = {}) {
  return unique(withWords(headerFields(c), lifted).flatMap((field) => field.words));
}

// Чи заперечено зв'язок із криптовалютою в полі «Що ще варто знати банку»: таке заперечення стосується всієї справи.
export function caseDeniesCrypto(c) {
  return deniesCrypto(c.extraNote);
}

// Поля справи поза операціями, які потрапляють у лист: шапка, відомості про людину чи її діяльність, вільна примітка.
// Поля іншого типу рахунку в лист не потрапляють, тож їх не чіпаємо. sentence — поле, у якому доречне речення-заперечення.
export function caseCryptoClaims(c) {
  const p = c.profile;
  const fop = c.who === 'fop';
  return withWords([
    { step: 'final', label: 'Що ще варто знати банку', text: c.extraNote, sentence: true },
    ...headerFields(c),
    { step: 'profile', label: 'Уточнення', text: fop ? '' : p.occupationDetails, sentence: true },
    { step: 'profile', label: 'Коли зареєстровано ФОП', text: fop ? p.fop.since : '' },
    { step: 'profile', label: 'Вид діяльності', text: fop ? p.fop.activity : '', sentence: true },
    { step: 'profile', label: 'Де ведете діяльність', text: fop ? p.fop.place : '' },
    { step: 'profile', label: 'Хто ваші клієнти', text: fop ? p.fop.clients : '', sentence: true },
  ], caseDeniesCrypto(c));
}

// ---------- Додаткові листи ----------

// Відповідь «ні» на запитання банку про криптовалюту: починається із заперечення, а далі має лише заперечення
// чи пояснення, що це за гроші. «Ні, продавав.», «Не купував. Продавав.», «Ні, тільки продавав» такими не є:
// після «ні» вони називають іншу дію з тим самим.
function plainNo(answer) {
  let first = true;
  for (const row of review(answer).rows) {
    if (row.skeleton.trim() === '') continue;
    if (row.mentions > 0) {
      if (row.claims.length > 0 || !row.kind) return false;
    } else if (row.closing === '?' || !quiet(row.skeleton, { deny: first })) {
      return false;
    }
    first = false;
  }
  return !first;
}

function letterTexts(letter, params) {
  const texts = [];
  for (const field of letter.fields) {
    const value = (params || {})[field.key];
    if (field.type === 'qa') {
      for (const row of Array.isArray(value) ? value : []) texts.push(row ? row.answer : '');
    } else if (field.type === 'lines') {
      texts.push(...(Array.isArray(value) ? value : []));
    } else if (field.type === 'text' || field.type === 'textarea') {
      texts.push(value);
    }
  }
  return texts;
}

// Чи заперечено зв'язок із криптовалютою в котромусь із вільних текстів листа.
export function letterDeniesCrypto(letter, params) {
  return letterTexts(letter, params).some((text) => deniesCrypto(text));
}

// Вільні тексти додаткового листа. Запитання банку в листі «Відповідь на повторний запит» людина переписує
// з повідомлення банку, і банк може сам згадати криптовалюту: саме запитання відмови не дає. Але відповідь на таке
// запитання сервіс запише лише заперечну: ствердна («так, це кошти від цього продажу») була б поясненням
// про криптовалюту, хоч самого слова в ній і немає.
function letterClaims(letter, params, lifted) {
  return letterTexts(letter, params).flatMap((text) => {
    const found = review(text);
    return found.claims.filter((claim) => !((lifted || found.denies) && claim.soft));
  });
}

// Слова із запитань банку про криптовалюту, на які відповідь не є запереченням.
function askedWords(letter, params) {
  const words = [];
  for (const field of letter.fields) {
    if (field.type !== 'qa') continue;
    const value = (params || {})[field.key];
    for (const row of Array.isArray(value) ? value : []) {
      const answer = row ? row.answer : '';
      const asked = cryptoMentions(row ? row.question : '');
      if (asked.length > 0 && String(answer ?? '').trim() !== '' && !plainNo(answer)) words.push(...asked);
    }
  }
  return words;
}

export function extraCryptoClaims(letter, params) {
  const claims = letterClaims(letter, params, letterDeniesCrypto(letter, params));
  return unique([...claims.map((claim) => claim.word), ...askedWords(letter, params)]);
}

// Що знайдено в листі разом із його шапкою. null, якщо нічого. soft: усі слова мають і звичайне значення, тож одне
// речення-заперечення в листі зніме відмову; asked: є запитання банку про криптовалюту з відповіддю, яка не є
// запереченням; fields: поля шапки, у яких знайдено слова.
export function letterCryptoFinding(c, letter, params) {
  const lifted = letterDeniesCrypto(letter, params);
  const header = withWords(headerFields(c), lifted);
  const claims = letterClaims(letter, params, lifted);
  const asked = askedWords(letter, params);
  const words = unique([...header.flatMap((field) => field.words), ...claims.map((claim) => claim.word), ...asked]);
  if (words.length === 0) return null;
  return {
    words,
    soft: asked.length === 0 && header.every((field) => field.soft) && claims.every((claim) => claim.soft),
    asked: asked.length > 0,
    fields: header.map((field) => field.label),
  };
}

export function quoted(words) {
  return words.map((word) => `«${word}»`).join(', ');
}

// Тег HTML: «<b>», «</div>», «<p class="a">». Знаки порівняння («сума < 5000»), адреса в кутових дужках
// і слова кирилицею («<назва банку>») тегами не є.
const HTML_TAG = /<\/?[a-z][a-z0-9]*(?:\s[^<>]*)?\/?>/i;

// Перший тег HTML серед текстів: рядок, список чи об'єкт із рядками всередині. Порожній рядок, якщо тегів немає.
// Сервіс тексту людини не переписує, тож тег не вирізає, а показує: у листі він лишився б звичайним текстом.
export function htmlTag(value) {
  if (typeof value === 'string') {
    const found = HTML_TAG.exec(value);
    return found ? found[0] : '';
  }
  if (value && typeof value === 'object') {
    for (const inner of Object.values(value)) {
      const tag = htmlTag(inner);
      if (tag) return tag;
    }
  }
  return '';
}
