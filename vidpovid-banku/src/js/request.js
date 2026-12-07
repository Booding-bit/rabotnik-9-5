// Розбір тексту повідомлення банку: що це за запит, про що він і який строк.
// Працює лише за ключовими словами, без мережі; текст нікуди не надсилається.
import { parseDate } from './format.js';
import { cryptoMentions } from './guard.js';

const LETTERS = "а-яіїєґ'";
const L = `[${LETTERS}]`; // літера українського слова після нормалізації
const TAIL = `${L}*`;
// Скорочення, яке стоїть окремим словом, а не є частиною іншого слова.
const alone = (words) => `(?<![a-z${LETTERS}])(${words})(?![a-z${LETTERS}])`;

function rx(pattern) {
  return new RegExp(pattern.replace(/~/g, TAIL), 'u');
}

// Що банк обмежує і якими словами каже, що вже обмежив.
const RESTRICTED = '(обслуговуван~|операці~|доступ~|рахун~|картк~|кошт~|розпоряд~)';
const RESTRICTS = '(обмежен[оіа]|обмежи[вл]~|обмежу[єю]~|зупинен[оіа]|зупини[вл]~)';
// Між дієсловом і словом «обмеження» буває прикметник: «встановив тимчасове обмеження».
const GAP = `(?:${L}+\\s+){0,2}`;

// Якими словами банк каже про обмеження. Банки пишуть і «обмежено операції», і «операції за рахунком обмежено»,
// і «встановлено обмеження», і «банк встановив тимчасове обмеження», і «був змушений обмежити обслуговування».
const BLOCK = new RegExp(
  ('заблоков~|блокуван~|призупин~|зупин~\\s+(обслуговуван~|операці~)|обмежен~\\s+(обслуговуван~|операці~|доступ~)'
    + `|${RESTRICTED}[^.!?]{0,60}\\s${RESTRICTS}(?!${L})|${RESTRICTS}\\s[^.!?]{0,60}${RESTRICTED}`
    + `|(встановлен~|введен~|накладен~|застосован~|запроваджен~)\\s+${GAP}обмежен~`
    + `|(?<!${L})(встанови[вл]~|накла[вл]~|запровади[вл]~|застосува[вл]~|вв[іе]в|ввел[аио])\\s+${GAP}обмежен~`
    + `|змушен~\\s+${GAP}(обмежити|заблокувати|зупинити)(?!${L})`
    + '|обмежен~\\s+(діє|діють|діятим~)').replace(/~/g, TAIL),
  'gu',
);
// Слово, яке в знайденій фразі саме й каже про обмеження. Усе, що стоїть після нього, вже не робить фразу попередженням:
// «обмежили можливість проведення операцій», «обмежив ваше право розпоряджатися коштами».
const RESTRICT_WORD = /обмеж|заблок|блок|призупин|зупин/u;
// Попередження, а не обмеження: майбутній час, можливість, право банку. Слово має стояти в тій самій частині речення
// перед словом про обмеження: «операції обмежено, обмеження буде знято після…» лишається обмеженням.
const NOT_YET = rx(`(?<!${L})(буде|будуть|може|можуть|можлив~|право|намір~|плану~)(?!${L})`);
// Умова перед словами про обмеження: «якщо пояснень не буде, банк призупиняє обслуговування».
const IF_BEFORE = rx(`(?<!${L})(у\\s+разі|в\\s+разі|у\\s+випадку|якщо|інакше)(?!${L})`);
// Банк прямо каже, що обмеження немає: «це не блокування», «операції не обмежено», «без обмеження операцій».
const DENIED = new RegExp(`(?<!${L})(не|без|ні)(\\s+є)?\\s+(?:${L}+\\s+)?$`, 'u');

function restrictedNow(text) {
  // Частини речення після «але», «проте», «однак» читаємо окремо: «рахунок не заблоковано, але операції обмежено».
  for (const sentence of text.split(/[.!?]+|[,;]\s*(?:але|проте|однак|зате)\s/u)) {
    for (const match of sentence.matchAll(BLOCK)) {
      const before = sentence.slice(0, match.index);
      const head = before + match[0].slice(0, match[0].search(RESTRICT_WORD));
      const clause = head.split(/[,;:—–]/).pop();
      if (!NOT_YET.test(clause) && !IF_BEFORE.test(before) && !DENIED.test(head)) return true;
    }
  }
  return false;
}

const TOPIC_RULES = [
  ['origin', rx('джерел~\\s+(походження\\s+)?(коштів|доход~|грошей|статк~)|походження\\s+(коштів|грошей|активів|готівк~)')],
  ['operations', rx('економічн~\\s+(зміст~|сут~)|(пояснен~|пояснит~|поясніть)[^.!?]{0,60}(операці~|переказ~|зарахуван~|надходжен~|платеж~|платіж~)|мет~\\s+(операці~|переказ~|платеж~)|суть\\s+операці~')],
  ['documents', rx('підтверд~\\s+документ~|документ~,?\\s+(що|які)\\s+підтверд~|копі~\\s+документ~|(надати|надайте|надішліть|подати|подайте)\\s+документ~')],
  ['income', rx(`довідк~\\s+про\\s+доход~|підтверд~\\s+(ваш~\\s+)?доход~|(?<!${L})ок-?[57]\\b|деклараці~|доход~,?\\s+(що|які)\\s+підтверд~|підтверджують\\s+доход~`)],
  ['profile', rx('актуаліз~|онов~\\s+(анкет~|дан~|інформаці~|відомост~)|анкет~|опитувальник~')],
  ['activity', rx('рід\\s+занять|вид~\\s+діяльност~|місц~\\s+роботи|соціальн~\\s+статус~|зайнятіст~')],
  // Політично значущі особи. Скорочення пишуть і латиницею (PEP), і кирилицею (РЕР).
  ['pep', rx(`політично\\s+значущ~|публічн~\\s+діяч~|публічн~\\s+функці~|${alone('pep|рер')}`)],
  ['counterparty', rx('контрагент~|відправник~|платник~\\s+(коштів|переказ~)|(зв.язок|стосунк~|відносин~)\\s+(з|із)\\s+(відправник~|отримувач~|платник~)')],
  ['business', rx('підприємницьк~|господарськ~\\s+діяльн~|комерційн~\\s+(діяльн~|ціл~|мет~)')],
  ['limit', rx('ліміт~')],
  ['cash', rx('готівк~|повторити\\s+замовлення|заявц~\\s+на\\s+суму')],
  // Обмеження, яке вже діє: шукаємо його по реченнях, бо попередження («буде обмежено», «може призупинити») ним не є.
  ['block', { test: restrictedNow }],
  // Перекази між картками банки називають P2P: латиницею, кирилицею «р2р» або «п2п».
  ['p2p', rx(alone('p2p|р2р|п2п'))],
  // Слова про криптовалюту ті самі, за якими сервіс відмовляє у складанні пояснень.
  ['crypto', { test: (text) => cryptoMentions(text).length > 0 }],
  ['warning', rx('(у\\s+разі|в\\s+разі|у\\s+випадку|якщо)[^.!?]{0,120}(відмов~|припин~|розірв~|зупин~|закри~|обмеж~)|буде\\s+змушений')],
];

export const TOPICS = TOPIC_RULES.map(([topic]) => topic);
export const KINDS = ['documents', 'limit', 'profile', 'cash', 'termination', 'block', 'unknown'];

// Рішення банку припинити відносини. Попередження («у разі ненадання… банк буде змушений відмовитися»)
// рішенням не є, тому речення з умовою пропускаємо.
const RELATIONS_END = '(підтриманн~|продовженн~|встановленн~)';
const DECISION = rx(
  `((прийня[влт]~|ухвал~)\\s+рішення|повідомля~(\\s+про|,?\\s+що))[^.!?]{0,120}(відмов~\\s+(від|у|в)\\s+${RELATIONS_END}|розірв~|припинен~\\s+ділових|закритт~\\s+рахунк~)`
  + `|банк~?\\s+відмовля~\\s+(від|у|в)\\s+${RELATIONS_END}`,
);
const CONDITIONAL = rx('у\\s+разі|в\\s+разі|у\\s+випадку|якщо|інакше|буде\\s+змушен~|може\\s|має\\s+право|матиме\\s+право|залишає\\s+за\\s+собою');

function isDecision(text) {
  return text.split(/[.!?]+/).some((sentence) => DECISION.test(sentence) && !CONDITIONAL.test(sentence));
}
const ASKS_FOR_PROOF = rx('документ~|довідк~|деклараці~|пояснен~|пояснит~|поясніть|підтверд~');

const CHANNEL_RULES = [
  ['app', rx('застосунк~|додатк~|приват24|мобільн~\\s+банк~|особист~\\s+кабінет~')],
  ['chat', rx(`(?<!${L})чат~|допомога\\s+онлайн|месенджер~`)],
  ['branch', rx('відділенн~')],
  ['email', rx('електронн~\\s+(пошт~|адрес~|лист~)|e-?mail|@')],
];

const NUMBER_WORDS = {
  одного: 1, двох: 2, трьох: 3, чотирьох: 4, "п'яти": 5, шести: 6, семи: 7, восьми: 8,
  "дев'яти": 9, десяти: 10, чотирнадцяти: 14, "п'ятнадцяти": 15, двадцяти: 20, тридцяти: 30,
};
const DAY_ADJECTIVES = {
  одноденн: 1, дводенн: 2, триденн: 3, чотириденн: 4, "п'ятиденн": 5, шестиденн: 6,
  семиденн: 7, десятиденн: 10, чотирнадцятиденн: 14, тридцятиденн: 30,
};
const MONTHS = {
  січня: 1, лютого: 2, березня: 3, квітня: 4, травня: 5, червня: 6,
  липня: 7, серпня: 8, вересня: 9, жовтня: 10, листопада: 11, грудня: 12,
};

const NUMERIC_DATE = '\\d{1,2}[./]\\d{1,2}[./]\\d{2,4}';
const PERIOD = new RegExp(`(з|від)\\s+${NUMERIC_DATE}\\s+(по|до)\\s+${NUMERIC_DATE}`, 'gu');
const DATE_LIMIT = new RegExp(`(?:не\\s+пізніше(?:\\s+ніж)?|до)\\s+(${NUMERIC_DATE})`, 'u');
const WORDY_DATE_LIMIT = new RegExp(`(?:не\\s+пізніше(?:\\s+ніж)?|до)\\s+(\\d{1,2})\\s+(${Object.keys(MONTHS).join('|')})\\s+(\\d{4})`, 'u');
const DAYS_LIMIT = new RegExp(
  `(?:протягом|впродовж|упродовж|у\\s+строк|в\\s+строк|у\\s+термін|в\\s+термін)\\s+(?:до\\s+)?(\\d{1,2}|${Object.keys(NUMBER_WORDS).join('|')})(?:-?х|-?ти)?\\s*(?:\\([^)]*\\)\\s*)?(робоч~|банківськ~|календарн~)?\\s*(?:дн~|діб|доб~)`.replace(/~/g, TAIL),
  'u',
);
const ADJECTIVE_LIMIT = new RegExp(
  `(\\d{1,2})?-?(${Object.keys(DAY_ADJECTIVES).join('|')}|денн)~\\s+(строк~|термін~)`.replace(/~/g, TAIL),
  'u',
);

function normalize(text) {
  return String(text ?? '')
    .toLowerCase()
    .replace(/[\u2019\u02bc\u2018`\u00b4]/g, "'")
    .replace(/\u00a0/g, ' ');
}

function findDeadline(text) {
  const withoutPeriods = text.replace(PERIOD, ' ');

  const days = withoutPeriods.match(DAYS_LIMIT);
  if (days) {
    const count = /^\d/.test(days[1]) ? Number(days[1]) : NUMBER_WORDS[days[1]];
    const kind = days[2] || '';
    const mode = kind.startsWith('робоч') || kind.startsWith('банківськ') ? 'workdays' : 'calendar';
    if (count >= 1) return { mode, days: count };
  }

  const adjective = withoutPeriods.match(ADJECTIVE_LIMIT);
  if (adjective) {
    const count = adjective[1] ? Number(adjective[1]) : DAY_ADJECTIVES[adjective[2]];
    if (count >= 1) return { mode: 'calendar', days: count };
  }

  const numeric = withoutPeriods.match(DATE_LIMIT);
  if (numeric) {
    const date = parseDate(numeric[1].replace(/\//g, '.'));
    if (date) return { mode: 'date', date };
  }

  const wordy = withoutPeriods.match(WORDY_DATE_LIMIT);
  if (wordy) {
    const date = parseDate(`${wordy[1]}.${MONTHS[wordy[2]]}.${wordy[3]}`);
    if (date) return { mode: 'date', date };
  }

  return null;
}

function pickKind(text, topics) {
  const has = (topic) => topics.includes(topic);
  if (isDecision(text)) return 'termination';
  const wantsProof = (has('origin') || has('operations') || has('documents') || has('income')) && ASKS_FOR_PROOF.test(text);
  if (wantsProof) {
    if (has('cash')) return 'cash';
    if (has('limit') && !has('operations')) return 'limit';
    return 'documents';
  }
  if (has('profile')) return 'profile';
  if (has('limit')) return 'limit';
  if (has('block')) return 'block';
  return 'unknown';
}

// Номер і дата запиту, якщо банк назвав їх у повідомленні: «Запит № 45/12 від 30.11.2026», «лист від 30.11.2026 № 45/12».
// Шукаємо лише одразу після слів «запит», «лист», «повідомлення», «вимога», «вих.»: номер закону чи договору
// номером запиту не є. Знайдене сервіс тільки пропонує: у лист воно потрапляє, коли людина сама його підставить.
const REF_WORD = String.raw`(?<!\p{L})(?:запит\p{L}{0,3}|запрос\p{L}{0,3}|лист(?:а|у|ом|і)?|письм\p{L}{0,3}|повідомленн\p{L}{0,3}|вимог\p{L}{0,3}|вих(?:ідн\p{L}{0,3})?\.?)(?!\p{L})(?:\s+банку)?`;
const REF_DATE = String.raw`(\d{1,2}[./]\d{1,2}[./](?:\d{4}|\d{2}))(?!\d)`;
const REF_NUMBER = String.raw`№\s*([\p{L}\d][\p{L}\d/.\-]*)`;
const REF_FROM = String.raw`(?:від|от)\s+`;
const REF_NUMBER_FIRST = new RegExp(`${REF_WORD}\\s*${REF_NUMBER}(?:\\s*,?\\s*${REF_FROM}${REF_DATE})?`, 'iu');
const REF_DATE_FIRST = new RegExp(`${REF_WORD}\\s+${REF_FROM}${REF_DATE}(?:\\s*(?:р\\.|року))?(?:\\s*,?\\s*${REF_NUMBER})?`, 'iu');
const REF_NUMBER_MAX = 60;

export function findRequestRef(rawText) {
  const text = String(rawText ?? '').replace(/\u00a0/g, ' ');
  let number = '';
  let date = '';
  let match = text.match(REF_NUMBER_FIRST);
  if (match) {
    [, number, date = ''] = match;
  } else {
    match = text.match(REF_DATE_FIRST);
    if (!match) return null;
    [, date, number = ''] = match;
  }
  number = number.replace(/[.\-/]+$/, '');
  if (number.length > REF_NUMBER_MAX) return null;
  const iso = parseDate(date) || '';
  return number || iso ? { number, date: iso } : null;
}

export function analyzeRequest(rawText) {
  const text = normalize(rawText);
  if (!text.trim()) return { empty: true, kind: 'unknown', topics: [], deadline: null, channels: [] };
  const topics = TOPIC_RULES.filter(([, rule]) => rule.test(text)).map(([topic]) => topic);
  const channels = CHANNEL_RULES.filter(([, rule]) => rule.test(text)).map(([channel]) => channel);
  return {
    empty: false,
    kind: pickKind(text, topics),
    topics,
    deadline: findDeadline(text),
    channels,
  };
}
