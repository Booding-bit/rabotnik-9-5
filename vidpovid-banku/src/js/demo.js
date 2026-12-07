// Приклад заповненої справи. Усі імена, суми й обставини вигадані;
// дати рахуються від сьогодні, щоб приклад не застарівав.
import { addDays, formatDate } from './format.js';
import { emptyCase } from './case.js';

function previousMonth(today) {
  const [year, month] = today.split('-').map(Number);
  const y = month === 1 ? year - 1 : year;
  const m = month === 1 ? 12 : month - 1;
  const first = `${y}-${String(m).padStart(2, '0')}-01`;
  const [nextY, nextM] = m === 12 ? [y + 1, 1] : [y, m + 1];
  const last = addDays(`${nextY}-${String(nextM).padStart(2, '0')}-01`, -1);
  return { first, last, day: (d) => `${first.slice(0, 8)}${String(d).padStart(2, '0')}` };
}

function requestText(period, who) {
  const account = who === 'fop' ? 'рахунок ФОП' : 'ваш рахунок';
  return `Шановний клієнте! Відповідно до вимог законодавства у сфері фінансового моніторингу просимо протягом 3 (трьох) робочих днів надати пояснення щодо економічної суті операцій із зарахування коштів на ${account} за період з ${formatDate(period.first)} по ${formatDate(period.last)} та документи, що підтверджують джерела походження коштів. Документи можна надіслати в чаті підтримки або подати у відділенні банку. У разі ненадання документів банк буде змушений обмежити обслуговування рахунку.`;
}

function op(id, fields) {
  return { id, dir: 'in', dateTo: '', count: 1, ccy: 'UAH', uah: 0, relation: '', imported: '', docsText: {}, own: [], alt: null, kept: null, planned: false, ...fields };
}

export function demoCase(who, today) {
  const period = previousMonth(today);
  const c = emptyCase();
  c.who = who === 'fop' ? 'fop' : 'person';
  c.demo = true;
  c.request.text = requestText(period, c.who);
  c.request.received = addDays(today, -1);
  c.request.date = c.request.received;
  c.profile.name = 'Коваленко Олена Петрівна';
  c.profile.taxId = '1234567890';
  c.profile.address = 'м. Київ, вул. Садова, 10, кв. 5';
  c.profile.phone = '+380 50 000 00 00';
  c.profile.bank = 'АТ КБ «ПриватБанк»';

  if (c.who === 'fop') {
    c.situations = ['fop_clients', 'fop_own'];
    c.profile.fop = {
      since: '2024-03-12',
      group: '3',
      activity: 'розробка сайтів для малого бізнесу',
      place: 'працюю дистанційно, вдома',
      staff: 'none',
      clients: 'українські компанії та підприємці',
    };
    c.ops = [
      op('demo1', {
        situation: 'fop_clients', date: period.day(12), amount: 48000, party: 'ТОВ «Приклад»',
        note: `оплата за розробку сайту за договором № 12 від ${formatDate(period.first)}`,
        docs: { fop_contract: 'have', fop_invoice: 'have', fop_act: 'have' },
        docsText: { fop_contract: 'Копія договору з клієнтом', fop_act: 'Копія акта наданих послуг' },
      }),
      op('demo2', {
        situation: 'fop_own', dir: 'out', date: period.day(20), amount: 30000, party: 'моя особиста картка',
        note: 'переказ власного доходу після сплати податків',
        docs: { fop_statement: 'have', fop_taxes: 'have', fop_declaration: 'have' },
      }),
    ];
    c.assurances = { lawful: true, fop_real: true, cooperate: true };
    return c;
  }

  c.situations = ['family', 'services', 'sale_items'];
  c.profile.occupation = 'employed';
  c.profile.occupationDetails = 'викладаю математику в ліцеї № 5';
  c.ops = [
    op('demo1', {
      situation: 'family', date: period.day(5), amount: 10000, party: 'Коваленко Марія Іванівна', relation: 'мати',
      note: 'допомога на ремонт квартири',
      docs: { kinship: 'have', sender_receipt: 'will', donor_income: 'will' },
    }),
    op('demo2', {
      situation: 'services', date: period.day(1), dateTo: period.day(28), count: 9, amount: 13500, party: 'учні та їхні батьки',
      note: 'оплата за індивідуальні заняття з математики',
      docs: { services_proof: 'have', declaration: 'none' },
      docsText: { services_proof: 'Розклад занять і листування з клієнтами' },
    }),
    op('demo3', {
      situation: 'sale_items', date: period.day(17), amount: 8200, party: 'Петренко Андрій',
      note: 'продаж власного ноутбука через оголошення',
      docs: { listing_proof: 'have', delivery_proof: 'have' },
    }),
  ];
  c.assurances = { lawful: true, personal: true, cooperate: true };
  return c;
}
