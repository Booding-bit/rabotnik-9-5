// Документи під кожну операцію та перевірка, чи готова справа до формування пакета.
import { DOCS, FALLBACK_SITUATION, situationById, relationKind, docLists } from './kb.js';
import { formatDate, plural, andList } from './format.js';
import { moneyLabel, foreignCurrenciesIn, currencyTitle } from './money.js';
import { amountsIn } from './importer.js';
import { opCryptoFinding, caseCryptoClaims, caseDeniesCrypto, cryptoMentions, answersCrypto, quoted, htmlTag } from './guard.js';

const OPERATION_FORMS = ['операція', 'операції', 'операцій'];

function supportedSituation(op) {
  const situation = situationById(op.situation);
  return situation && situation.supported !== false ? situation : null;
}

// Назва документа для листа, поки людина не вписала свою. Порожня, якщо документ буває різним
// і сервіс не знає, який саме є в людини: тоді вона обирає назву сама.
function defaultAttach(doc, op) {
  const byRelation = doc.byRelation && doc.byRelation[relationKind(op.relation)];
  return byRelation || doc.attach;
}

// Документи, яких немає в переліку сервісу: людина назвала їх сама, тож вони в неї є.
// Операцію, якої сервіс не розбирає, він не оформлює, тож і документів до неї не рахує.
export function ownDocs(op) {
  if (!supportedSituation(op)) return [];
  return (op.own || []).map((line) => line.trim()).filter(Boolean);
}

const TAX_ID_REMARK = 'У РНОКПП має бути 10 цифр. Перевірте номер або залиште поле порожнім.';

// Зауваження до податкового номера. Порожнє поле зауваження не дає: номер у листі необов'язковий.
export function taxIdProblem(value) {
  const text = String(value ?? '').trim();
  return text === '' || /^\d{10}$/.test(text.replace(/\s+/g, '')) ? '' : TAX_ID_REMARK;
}

// Зауваження до дати, яка ще не настала: банк питає про те, що вже відбулося, тож майбутня дата є опискою.
// today — сьогоднішній день (РРРР-ММ-ДД). Без нього сервіс про дати мовчить.
const FUTURE_CHECK = 'Перевірте день, місяць і рік.';
// Майбутня дата списання буває й правдою: банк питає про платіж до угоди.
export const PLANNED_HINT = 'Якщо платіж ще попереду, позначте в операції «Платіж ще не проведено».';
export function futureDateProblem(value, today) {
  return value && today && value > today ? `Ця дата ще не настала. ${FUTURE_CHECK}` : '';
}

// Документи операції: перелік залежить від її напрямку. source позначає документ про джерело коштів:
// таких у переліку кілька, і всі одразу не потрібні.
export function docsForOp(op) {
  const situation = supportedSituation(op);
  if (!situation) return [];
  const lists = docLists(situation, op.dir);
  const grouped = situation.source ? situation.source.ids : [];
  const row = (id, main) => {
    const doc = DOCS[id];
    return {
      id,
      main,
      source: grouped.includes(id),
      title: doc.title,
      where: doc.where,
      note: doc.note || '',
      weak: doc.weak === true,
      mark: op.docs[id] || '',
      attach: op.docsText[id] || defaultAttach(doc, op),
      // named: сервіс сам знає назву; інакше її має дати людина.
      named: defaultAttach(doc, op) !== '',
      variants: doc.variants || [],
      each: doc.each === true,
      perParty: doc.perParty === true,
    };
  };
  return [...lists.main.map((id) => row(id, true)), ...lists.extra.map((id) => row(id, false))];
}

// Назва поля «інша сторона операції»: для списання це отримувач, якщо ситуація не каже інакше.
export function partyFieldLabel(op) {
  const situation = situationById(op.situation);
  if (!situation) return 'Платник або отримувач';
  if (op.dir === 'out' && !situation.onlyOut && !situation.partyBoth) return 'Отримувач';
  return situation.partyLabel;
}

export function opPeriod(op) {
  if (op.date && op.dateTo) return `${formatDate(op.date)}–${formatDate(op.dateTo)}`;
  return op.date ? formatDate(op.date) : '';
}

// Списання, якого ще не було: банк питає про платіж до того, як його проведено. Позначку ставить сама людина.
// Запланованим буває лише одне списання, не серія.
export function canBePlanned(op) {
  return op.dir === 'out' && !(op.count > 1) && !op.dateTo;
}

export function isPlanned(op) {
  return op.planned === true && canBePlanned(op);
}

export function opTitle(op) {
  const parts = [];
  const period = opPeriod(op);
  if (period) parts.push(period);
  if (op.count > 1) parts.push(`${op.count} ${plural(op.count, OPERATION_FORMS)}`);
  if (op.amount > 0) parts.push(moneyLabel(op.amount, op.ccy));
  if (op.party.trim()) parts.push(op.party.trim());
  return parts.length ? parts.join(' · ') : 'Нова операція';
}

// Операції, вид яких зник після перемикання «Особистий / ФОП»: тепер вони «Інше», а попередній вид відкладено.
export function switchedOps(c) {
  return c.ops.filter((op) => op.alt && op.situation === FALLBACK_SITUATION[c.who]);
}

const CRYPTO_REFUSAL = 'Пояснень щодо криптовалюти та P2P-обміну сервіс не складає: для таких операцій потрібен юрист, який працює з банками.';
const FALSE_WORDS = 'за неправдиві відомості банк зобов’язаний відмовити в обслуговуванні.';
// Те саме каже пам'ятка «Чого не варто робити». Порада «виправте опис» без цих слів читалася б як підказка, як обійти відмову.
const CRYPTO_TRUTH = `Не прибирайте слово лише заради листа: ${FALSE_WORDS}`;
// Слово, яке означає лише криптовалюту, сторож пропускає тільки всередині прямого заперечення: поруч із таким словом
// окреме речення відмови не зніме, і порада має казати саме це.
const DENIAL_ONLY = 'слова про криптовалюту сервіс приймає лише в реченні, яке прямо заперечує зв’язок із нею, як-от';
const OP_SENTENCE = '«Операція не пов’язана з криптовалютою.»';
export const CASE_SENTENCE = '«Операції не пов’язані з криптовалютою.»';
// Коли про криптовалюту чи P2P-обмін питає сам банк, речення відповідає на обидва питання.
export const ASKED_SENTENCE = '«Операції не пов’язані з криптовалютою чи P2P-обміном.»';
const OP_FIX = `виправте опис: ${DENIAL_ONLY} ${OP_SENTENCE}`;
export const CASE_FIX = `виправте текст: ${DENIAL_ONLY} ${CASE_SENTENCE}`;
// Слово, яке буває і не про криптовалюту («TRX-тренування», «Kraken Barbershop»): тут речення-заперечення відмову знімає.
const OP_ADD = `Якщо операція з криптовалютою не пов’язана, допишіть до опису окреме речення: ${OP_SENTENCE}`;

// Як сказати про слова з двома значеннями: «це слово буває й про криптовалюту».
export function alikeNote(words) {
  return words.length > 1 ? 'ці слова бувають і про криптовалюту' : 'це слово буває й про криптовалюту';
}

// Згадка криптовалюти чи P2P-обміну в операції, яку сервіс розбирає: слова, чи всі вони мають і звичайне значення
// і чи всі вони з рядка виписки. Рядок виписки людина змінити не може, тож для нього порада інша.
// c — справа: заперечення в полі «Що ще варто знати банку» стосується всіх її операцій.
function opCrypto(op, c) {
  if (!supportedSituation(op)) return null;
  // Назви документів іншого напрямку людина зараз не бачить, і в лист вони не потраплять: сторож їх не читає.
  const shown = new Set(docsForOp(op).map((doc) => doc.id));
  const visible = { ...op, docsText: Object.fromEntries(Object.entries(op.docsText || {}).filter(([id]) => shown.has(id))) };
  return opCryptoFinding(visible, { lifted: Boolean(c) && caseDeniesCrypto(c) });
}

function opCryptoLead(found, op) {
  const typed = found.field === 'party' ? `У полі «${partyFieldLabel(op)}»` : found.field === 'many' ? 'У полях операції' : 'В описі';
  const where = found.statement ? 'У рядку виписки' : typed;
  return `${where} згадано ${quoted(found.words)}${found.soft ? `: ${alikeNote(found.words)}` : ''}.`;
}

// Зауваження для картки операції: там воно стоїть саме, тож каже і чому сервіс відмовляє. null, якщо зауваження немає.
export function opCryptoNote(op, c = null) {
  const found = opCrypto(op, c);
  if (!found) return null;
  const lead = opCryptoLead(found, op);
  const remove = 'Приберіть цю операцію з пакета: решту сервіс оформить.';
  let text;
  if (found.soft) {
    text = `${lead} ${CRYPTO_REFUSAL} ${OP_ADD} Якщо пов’язана, приберіть її з пакета: решту сервіс оформить. Неправдивого речення не дописуйте: ${FALSE_WORDS}`;
  } else if (found.statement) {
    text = `${lead} ${CRYPTO_REFUSAL} ${remove} Якщо рядок не про криптовалюту, видаліть операцію й додайте її вручну, без рядка виписки. Не робіть цього лише заради листа: ${FALSE_WORDS}`;
  } else {
    text = `${lead} ${CRYPTO_REFUSAL} ${remove} ${CRYPTO_TRUTH} Якщо ж операція з криптовалютою не пов’язана, ${OP_FIX}`;
  }
  return { soft: found.soft, text };
}

// Те саме для переліку перевірки. Чому сервіс відмовляє, екран каже один раз, над переліком:
// рядок переліку лише показує місце й що з ним зробити.
function opCryptoItem(op, c) {
  const found = opCrypto(op, c);
  if (!found) return null;
  const lead = lowerFirst(opCryptoLead(found, op));
  let text;
  if (found.soft) {
    text = `${lead} ${OP_ADD} Якщо пов’язана, приберіть її з пакета.`;
  } else if (found.statement) {
    text = `${lead} Приберіть цю операцію з пакета. Якщо рядок не про криптовалюту, видаліть операцію й додайте її вручну, без рядка виписки. Не робіть цього лише заради листа: ${FALSE_WORDS}`;
  } else {
    text = `${lead} Приберіть цю операцію з пакета. Якщо вона з криптовалютою не пов’язана, ${OP_FIX}`;
  }
  return { soft: found.soft, text };
}

// Надходження з-за кордону: тут гривня в полі «Валюта» найчастіше означає, що поле просто не чіпали.
const FROM_ABROAD = ['abroad', 'abroad_family', 'fop_abroad'];
const CURRENCY_ADVICE = 'Якщо операція була у валюті, змініть поле «Валюта».';

function titles(codes) {
  return codes.map(currencyTitle).join(', ');
}

// Зауваження до валюти операції. Сервіс суму не вгадує й валюту сам не міняє: він лише питає,
// коли суму записано в гривнях, а поруч названо долари чи євро. Порожній рядок, якщо питати нема про що.
export function opCurrencyRemark(op) {
  if (!supportedSituation(op) || op.ccy !== 'UAH') return '';
  const noted = foreignCurrenciesIn(op.note);
  if (noted.length) return `В описі названо іншу валюту (${titles(noted)}), а суму записано в гривнях. ${CURRENCY_ADVICE}`;
  const imported = foreignCurrenciesIn(op.imported);
  if (imported.length) return `У рядку виписки названо іншу валюту (${titles(imported)}), а суму записано в гривнях. ${CURRENCY_ADVICE}`;
  if (FROM_ABROAD.includes(op.situation) && op.dir === 'in' && op.amount > 0) {
    return 'Надходження з-за кордону записано в гривнях. Якщо гроші надійшли в доларах, євро чи іншій валюті, змініть поле «Валюта».';
  }
  return '';
}

function kopecks(amount) {
  return Math.round(amount * 100);
}

// Суми з валютою, які банк назвав у запиті й яких у справі немає: жодна операція не має такої суми в такій валюті.
function unmetAmounts(c) {
  return amountsIn(c.request.text).filter((named) => !c.ops.some((op) => op.ccy === named.ccy && kopecks(op.amount) === kopecks(named.amount)));
}

// Банк у запиті назвав суму з валютою, а в справі є операція на цю саму суму в іншій валюті: найчастіше в ній
// не торкалися поля «Валюта». Зауваження називає саме цю операцію: загальне «перевірте валюту в операціях» зникало,
// щойно людина міняла валюту будь-якої з них. Порожній рядок, якщо питати нема про що.
export function opAskedCurrencyRemark(op, c) {
  if (!supportedSituation(op) || !(op.amount > 0)) return '';
  const named = unmetAmounts(c).find((item) => kopecks(item.amount) === kopecks(op.amount));
  if (!named) return '';
  return `Банк у запиті називає суму ${moneyLabel(named.amount, named.ccy)}, а в цій операції її записано як ${moneyLabel(op.amount, op.ccy)}. Якщо це та сама операція, змініть у ній поле «Валюта».`;
}

// Справа про рахунок ФОП, а в описі надходження сказано, що гроші прийшли на особисту картку.
// Лист порахує цю суму серед надходжень на рахунок ФОП, тож сервіс питає, чи те це місце для неї.
// Шукаємо згадку про картку чи рахунок («на», «через», «до» + до трьох слів + «картку») і дивимося, чиї вони:
// «особиста», «приватна», «чорна» картка або картка «фізособи» є особистою; «моя», «своя», «власна» картка теж,
// якщо поруч не сказано, що вона для ФОП. «Мій рахунок» у такій справі і є рахунком ФОП, тож про нього не питаємо.
const WORD = "[\\p{L}\\p{N}’'-]+";
const PLACE = new RegExp(`(?<![\\p{L}\\p{N}])(на|через|до)\\s+((?:${WORD}\\s+){0,3})(картк\\p{L}*|карт[уыеіи]|карта|рахун\\p{L}*|счет\\p{L}*|счёт\\p{L}*)(?![\\p{L}\\p{N}’'-])((?:\\s+${WORD}){0,2})`, 'giu');
const PERSONAL_WORD = /^(?:особист|приватн|личн|персональн|чорн|зарплатн)\p{L}*$/iu;
const OWN_WORD = /^(?:мою|моєю|моя|мій|свою|своєю|своя|свій|власн\p{L}*|собственн\p{L}*)$/iu;
const BUSINESS_WORD = /^(?:фоп\p{L}*|бізнес\p{L}*|бизнес\p{L}*|підприємн\p{L}*|підприємц\p{L}*|предприним\p{L}*|корпоративн\p{L}*)$/iu;
// «Фізичної особи – підприємця» є повною назвою ФОП, а не особистою карткою.
const OF_PERSON = /^\s+(?:фізособи|фіз\.?\s*особи|фізичної\s+особи|физлица|физического\s+лица)(?![\p{L}\p{N}])(?!\s*[–—-]?\s*(?:підприємц|предприним))/iu;
// Слова перед карткою рахуємо лише після останнього прийменника: «через свій інтернет-магазин на картку» не каже «свою картку».
const INNER_PREPOSITION = /^(?:на|через|до|з|із|від|у|в)$/iu;
// «А не на особисту картку»: людина якраз каже, що гроші туди не надходили.
const DENIED_BEFORE = /(?<![\p{L}\p{N}])не\s+$/iu;

function saysPersonalCard(text) {
  const source = String(text ?? '');
  for (const match of source.matchAll(PLACE)) {
    if (DENIED_BEFORE.test(source.slice(0, match.index))) continue;
    const words = match[2].trim().split(/\s+/).filter(Boolean);
    const inner = words.findLastIndex((word) => INNER_PREPOSITION.test(word));
    const before = words.slice(inner + 1);
    // Прийменник, після якого справді стоїть картка: «на» чи «до» кажуть, куди прийшли гроші, «через» каже лише про шлях.
    const preposition = (inner >= 0 ? words[inner] : match[1]).toLowerCase();
    const after = match[4].trim().split(/\s+/).filter(Boolean);
    if ([...before, ...after].some((word) => BUSINESS_WORD.test(word))) continue;
    if (before.some((word) => PERSONAL_WORD.test(word)) || OF_PERSON.test(source.slice(match.index + match[0].length - match[4].length))) return true;
    if (preposition !== 'через' && /^карт/iu.test(match[3]) && before.some((word) => OWN_WORD.test(word))) return true;
  }
  return false;
}

// Де саме сказано про особисту картку: 'note' (опис), 'party' (поле платника) або порожній рядок.
function personalPlace(op, who) {
  if (who !== 'fop' || op.dir === 'out' || !supportedSituation(op)) return '';
  if (saysPersonalCard(op.note)) return 'note';
  return saysPersonalCard(op.party) ? 'party' : '';
}

// Порядок дій у пораді не випадковий: перемикач «Особистий / ФОП» у цій самій справі зробив би вид усіх операцій «Інше»,
// а дві відповіді в одній справі не вміщаються. Тому спершу лист щодо рахунку ФОП, потім нова справа щодо картки.
const PERSONAL_ADVICE = 'Цей лист пояснює операції за рахунком ФОП, і сума входить до надходжень на нього. Якщо гроші справді надійшли на особисту картку, спершу приберіть цю операцію з пакета й завантажте лист щодо рахунку ФОП. Потім зітріть дані внизу сторінки й складіть окрему відповідь щодо картки: у розборі оберіть рахунок «Особистий». Тип рахунку в цій справі не перемикайте.';

// Зауваження для картки операції й переліку перевірки: { field, text } або null, якщо питати нема про що.
export function opPersonalFinding(op, who) {
  const field = personalPlace(op, who);
  if (!field) return null;
  const lead = field === 'note' ? 'В описі' : `У полі «${partyFieldLabel(op)}»`;
  return { field, text: `${lead} сказано, що гроші надійшли на особисту картку. ${PERSONAL_ADVICE}` };
}

// Те саме одним рядком. Порожній рядок, якщо питати нема про що.
export function opPersonalRemark(op, who) {
  const found = opPersonalFinding(op, who);
  return found ? found.text : '';
}

function lowerFirst(text) {
  return text.charAt(0).toLowerCase() + text.slice(1);
}

export function docsSummary(c) {
  const summary = { have: 0, will: 0, none: 0, unset: 0 };
  for (const op of c.ops) {
    for (const doc of docsForOp(op)) summary[doc.mark || 'unset'] += 1;
    summary.have += ownDocs(op).length;
  }
  return summary;
}

// Група документів про джерело коштів, з якої не позначено жодного («Є» чи «Надам пізніше»). Якщо групи в операції
// немає або джерело вже підтверджено, повертає null.
function sourceGap(op) {
  const situation = supportedSituation(op);
  if (!situation || !situation.source) return null;
  const confirmed = docsForOp(op).some((doc) => doc.source && (doc.mark === 'have' || doc.mark === 'will'));
  return confirmed ? null : situation.source;
}

// Документи про джерело коштів, яких самих може не вистачити (виписка з іншого банку, вклад, розписка), коли про
// джерело позначено лише їх. Якщо є хоч один документ про походження грошей або групи немає, повертає порожній перелік.
function thinSource(op) {
  const situation = supportedSituation(op);
  if (!situation || !situation.source || !situation.source.thin) return [];
  const marked = docsForOp(op).filter((doc) => doc.source && (doc.mark === 'have' || doc.mark === 'will'));
  return marked.length > 0 && marked.every((doc) => situation.source.thin.includes(doc.id)) ? marked : [];
}

// Що вже є, що ще треба отримати і чого бракує. Кожен документ названо один раз, з номерами операцій.
export function gatherList(c) {
  const groups = { have: new Map(), will: new Map(), missing: new Map() };
  c.ops.forEach((op, index) => {
    for (const doc of docsForOp(op)) {
      let group = null;
      if (doc.mark === 'have') group = groups.have;
      else if (doc.mark === 'will') group = groups.will;
      else if (doc.main) group = groups.missing;
      if (!group) continue;
      if (!group.has(doc.id)) group.set(doc.id, { id: doc.id, title: doc.title, where: doc.where, note: doc.note, weak: doc.weak, ops: [] });
      group.get(doc.id).ops.push(index + 1);
    }
    // Про джерело коштів у кожного свої документи, тож бракує не кожного з них, а лише всієї групи одразу.
    const source = sourceGap(op);
    if (source) {
      const id = `source:${op.situation}`;
      if (!groups.missing.has(id)) groups.missing.set(id, { id, title: source.title, where: source.where, note: '', weak: false, ops: [] });
      groups.missing.get(id).ops.push(index + 1);
    }
    for (const title of ownDocs(op)) {
      const id = `own:${title.toLowerCase()}`;
      if (!groups.have.has(id)) groups.have.set(id, { id, title, where: 'Документ, який ви назвали самі.', note: '', weak: false, ops: [] });
      groups.have.get(id).ops.push(index + 1);
    }
  });
  return { have: [...groups.have.values()], will: [...groups.will.values()], missing: [...groups.missing.values()] };
}

const HTML_ADVICE = 'У листі він лишиться звичайним текстом: приберіть його.';

export function completeness(c, { deadline, today = '' }) {
  const items = [];
  const add = (level, code, step, text, extra = {}) => items.push({ level, code, step, text, ...extra });
  // Тег HTML у тексті, який піде в лист: сервіс його не вирізає, а показує, де він.
  const html = (step, where, texts, extra) => {
    const tag = htmlTag(texts);
    if (tag) add('warn', 'html', step, `${where} є тег HTML «${tag}». ${HTML_ADVICE}`, extra);
  };

  if (!c.profile.name.trim()) add('error', 'name', 'profile', 'Вкажіть прізвище, ім’я та по батькові.');
  if (!c.profile.bank.trim()) add('error', 'bank', 'profile', 'Вкажіть банк, якому відповідаєте.');
  const taxId = taxIdProblem(c.profile.taxId);
  if (taxId) add('warn', 'taxid', 'profile', taxId);
  html('profile', 'У даних про вас', [c.profile, c.request.number]);
  // Годинник на пристрої може помилятися, тому майбутня дата дає зауваження, а не заборону.
  if (futureDateProblem(c.request.date, today)) add('warn', 'request_future', 'profile', `Дата запиту банку ще не настала. ${FUTURE_CHECK}`);
  // День отримання запиту виправляється в розборі запиту (крок 'request'), а не в конструкторі. Зауваження стоїть завжди:
  // від цього дня рахується строк відповіді, а без дати запиту він ще й потрапляє в лист.
  if (futureDateProblem(c.request.received, today)) {
    const day = `День, коли ви отримали запит, ще не настав (${formatDate(c.request.received)})`;
    const check = FUTURE_CHECK.slice(0, -1);
    add('warn', 'received_future', 'request', c.request.date
      ? `${day}. ${check}: від цього дня сервіс рахує строк відповіді.`
      : `${day}, а в листі стоятиме саме він. ${check}: від цього дня сервіс рахує й строк відповіді.`);
  }
  if (c.ops.length === 0) add('error', 'ops', 'ops', 'Додайте хоча б одну операцію.');

  const honest = new Map();
  c.ops.forEach((op, index) => {
    const prefix = `Операція ${index + 1}:`;
    const ref = { opId: op.id };
    const situation = supportedSituation(op);
    if (!situation) {
      add('error', 'op_unsupported', 'ops', `${prefix} такі випадки сервіс не розбирає. Приберіть її з пакета й зверніться до юриста.`, ref);
      return;
    }
    // Криптовалюту й P2P-обмін сервіс не пояснює, хоч би який вид операції обрано й у якому полі про них написано.
    const crypto = opCryptoItem(op, c);
    if (crypto) {
      add('error', 'op_crypto', 'ops', `${prefix} ${crypto.text}`, { ...ref, soft: crypto.soft });
      return;
    }
    if (op.alt && op.situation === FALLBACK_SITUATION[c.who]) {
      add('warn', 'op_switched', 'ops', `${prefix} після перемикання типу рахунку її вид став «${situation.title}». Оберіть вид заново або поверніть перемикач «Особистий / ФОП»: попередній вид і позначки документів відновляться.`, ref);
    }
    const planned = isPlanned(op);
    // Дня запланованого платежу людина може ще не знати.
    if (!op.date && !planned) add('error', 'op_date', 'ops', `${prefix} вкажіть дату.`, ref);
    if (!(op.amount > 0)) add('error', 'op_amount', 'ops', `${prefix} вкажіть суму.`, ref);
    // Адвокат може не називати клієнта, тож у такій ситуації поле необов'язкове.
    if (!op.party.trim() && !situation.partyOptional) add('error', 'op_party', 'ops', `${prefix} заповніть поле «${partyFieldLabel(op)}».`, ref);
    if (!op.note.trim()) add('error', 'op_note', 'ops', `${prefix} опишіть суть операції.`, ref);
    if (op.date && op.dateTo && op.dateTo < op.date) add('error', 'op_range', 'ops', `${prefix} кінцева дата раніше за початкову.`, ref);
    if (planned) {
      if (op.date && today && op.date < today) add('warn', 'op_planned_past', 'ops', `${prefix} позначено, що платіж ще не проведено, а його дата вже минула. Якщо платіж проведено, зніміть позначку; якщо ні, виправте дату.`, { ...ref, field: 'date' });
    } else if (futureDateProblem(op.date, today)) {
      add('warn', 'op_future', 'ops', `${prefix} дата ще не настала. ${FUTURE_CHECK}${canBePlanned(op) ? ` ${PLANNED_HINT}` : ''}`, { ...ref, field: 'date' });
    } else if (futureDateProblem(op.dateTo, today)) add('warn', 'op_future', 'ops', `${prefix} дата останньої операції ще не настала. ${FUTURE_CHECK}`, { ...ref, field: 'dateTo' });
    const currency = opCurrencyRemark(op);
    if (currency) add('warn', 'op_ccy', 'ops', `${prefix} ${lowerFirst(currency)}`, ref);
    const askedSum = opAskedCurrencyRemark(op, c);
    if (askedSum) add('warn', 'op_ccy_asked', 'ops', `${prefix} ${lowerFirst(askedSum)}`, ref);
    const personal = opPersonalFinding(op, c.who);
    if (personal) add('warn', 'op_personal', 'ops', `${prefix} ${lowerFirst(personal.text)}`, { ...ref, field: personal.field });

    const marked = docsForOp(op).filter((doc) => doc.mark === 'have' || doc.mark === 'will');
    // Документ, який буває різним, лист назве лише так, як сказала людина: сам сервіс не вгадує.
    for (const doc of marked) {
      if (!doc.attach.trim()) add('error', 'op_docname', 'docs', `${prefix} вкажіть, який саме документ ${doc.mark === 'have' ? 'у вас є' : 'надасте'}: «${doc.title}».`, { ...ref, docId: doc.id });
    }
    const own = ownDocs(op);
    const onlyWeak = marked.length > 0 && own.length === 0 && marked.every((doc) => doc.weak);
    if (marked.length === 0 && own.length === 0) {
      add('warn', 'op_nodocs', 'docs', `${prefix} немає жодного підтвердження. Банк, імовірно, попросить документи.`, ref);
    } else if (onlyWeak) {
      add('warn', 'op_weak', 'docs', `${prefix} є лише слабкі докази. Додайте, якщо можете, виписку чи квитанцію банку.`, ref);
    }
    // Коли підтверджень немає зовсім, про це вже сказано вище: друге зауваження про те саме зайве.
    // Документ, який людина назвала сама, може бути й про джерело: цього сервіс не знає.
    if ((marked.length > 0 || own.length > 0) && sourceGap(op)) {
      add('warn', 'op_nosource', 'docs', `${prefix} не позначено жодного документа про джерело коштів. Банк хоче бачити, звідки гроші на покупку: позначте те, що у вас є.${own.length ? ' Якщо джерело підтверджує документ, який ви назвали самі, це зауваження можна пропустити.' : ''}`, ref);
    }
    // Про джерело позначено лише документи, які показують, де гроші були, або є слабким доказом.
    // Якщо вище вже сказано про слабкі докази, друге зауваження про те саме зайве.
    const thin = onlyWeak ? [] : thinSource(op);
    if (thin.length > 0) {
      add('warn', 'op_thinsource', 'docs', `${prefix} про джерело коштів позначено лише ${andList(thin.map((doc) => `«${doc.title}»`))}. Цього банку може не вистачити: він захоче побачити, звідки гроші взялися спочатку. Додайте, якщо можете, документ про доходи, продаж майна, подарунок чи спадщину.${own.length ? ' Якщо походження грошей показує документ, який ви назвали самі, це зауваження можна пропустити.' : ''}`, ref);
    }
    if (situation.honest && !honest.has(situation.id)) honest.set(situation.id, situation.honest);
    html('ops', `${prefix} в описі`, [op.party, op.relation, op.note], ref);
    html('docs', `${prefix} у назвах документів`, [marked.map((doc) => doc.attach), own], ref);
  });

  // Банк назвав суму у валюті, а всі операції записано в інших валютах: найчастіше це забуте поле «Валюта».
  // Якщо операцію на цю суму вже названо вище, загальне зауваження про ту саму валюту зайве.
  const pointed = items.some((item) => item.code === 'op_ccy_asked') ? unmetAmounts(c).filter((named) => c.ops.some((op) => kopecks(op.amount) === kopecks(named.amount))).map((named) => named.ccy) : [];
  const asked = foreignCurrenciesIn(c.request.text).filter((code) => !pointed.includes(code) && !c.ops.some((op) => op.ccy === code));
  if (c.ops.length > 0 && asked.length) {
    add('warn', 'ccy_request', 'ops', `Банк у запиті називає суму у валюті (${titles(asked)}), а серед описаних операцій такої немає. Перевірте поле «Валюта» в операціях.`);
  }

  const cryptoFields = caseCryptoClaims(c);
  for (const field of cryptoFields) {
    let text;
    if (field.soft) {
      // Слово з двома значеннями знімає одне речення в полі «Що ще варто знати банку»: воно стосується всієї справи.
      text = `У полі «${field.label}» згадано ${quoted(field.words)}: ${alikeNote(field.words)}. Якщо ваші операції з криптовалютою не пов’язані, напишіть у полі «Що ще варто знати банку» окреме речення: ${CASE_SENTENCE}`;
    } else if (field.sentence) {
      text = `У полі «${field.label}» згадано ${quoted(field.words)}. Якщо ваші операції з криптовалютою не пов’язані, ${CASE_FIX}`;
    } else {
      // У назві банку чи адресі речення-заперечення недоречне: там слово може стояти лише помилково.
      text = `У полі «${field.label}» згадано ${quoted(field.words)}. Якщо слово потрапило сюди помилково, виправте поле.`;
    }
    add('error', 'crypto_text', field.step, text, { soft: field.soft });
  }
  // Банк сам питає про криптовалюту чи P2P-обмін, а відповідь про це мовчить: лист не відповів би на головне запитання.
  // Відмова через криптовалюту, якщо вона є, уже каже про те саме.
  const refused = cryptoFields.length > 0 || items.some((item) => item.code === 'op_crypto');
  if (!refused && cryptoMentions(c.request.text).length > 0 && ![c.extraNote, ...c.ops.map((op) => op.note)].some(answersCrypto)) {
    add('error', 'crypto_asked', 'final', `Банк у запиті згадує криптовалюту або P2P-обмін, а у вашій відповіді про це нічого немає. Якщо ваші операції з ними не пов’язані, напишіть у полі «Що ще варто знати банку» окреме речення: ${ASKED_SENTENCE} Якщо пов’язані, такої відповіді сервіс не складає: потрібен юрист, який працює з банками.`);
  }

  html('final', 'У полі «Що ще варто знати банку»', c.extraNote);

  // Строк, якого банк не називав, сервіс порахував сам за найкоротшим звичним: зауваження каже саме про нього.
  if (deadline && deadline.status === 'overdue') {
    add('warn', 'deadline_overdue', 'final', deadline.assumed
      ? `Банк не назвав строку, а найкоротший звичний строк відповіді минув ${formatDate(deadline.deadline)}. Надішліть відповідь якнайшвидше й уточніть строк у банку.`
      : `Строк відповіді минув ${formatDate(deadline.deadline)}. Надішліть відповідь якнайшвидше.`);
  } else if (deadline && deadline.status === 'today') {
    add('warn', 'deadline_today', 'final', deadline.assumed
      ? 'Банк не назвав строку, а найкоротший звичний строк відповіді спливає сьогодні. Уточніть строк у банку.'
      : 'Строк відповіді спливає сьогодні.');
  }

  for (const [situation, text] of honest) add('info', 'honest', 'ops', text, { situation });

  if (!c.truthConfirmed) add('error', 'truth', 'final', 'Підтвердьте, що всі відомості в листі правдиві.');

  return { ready: !items.some((item) => item.level === 'error'), items };
}

const CRYPTO_CODES = ['op_crypto', 'crypto_text'];

// Згадки криптовалюти в текстах справи: поки вони є, сервіс листа не складає й не показує.
export function cryptoRemarks(c) {
  return completeness(c, { deadline: null }).items.filter((item) => CRYPTO_CODES.includes(item.code));
}

// Відмови: зауваження, яких не виправити заповненням полів. З ними сервіс справу не оформлює й оплати не приймає.
export function refusals(c) {
  return completeness(c, { deadline: null }).items.filter((item) => item.code === 'op_unsupported' || CRYPTO_CODES.includes(item.code));
}
