// Що можна купити: платні рівні від дешевшого до дорожчого й доплати між ними.
// Модуль не має залежностей: ним користується і сайт, і серверна функція оплати.

export const TIERS = ['letter', 'package', 'extended'];

// Кожен рівень з нуля або доплата з дешевшого рівня до дорожчого.
// Доплата завжди дорівнює різниці в ціні, тож дешевший варіант не робить дорожчий дорожчим.
export const PLANS = [
  ...TIERS.map((tier) => ({ id: tier, from: null, tier })),
  ...TIERS.flatMap((from, index) => TIERS.slice(index + 1).map((tier) => ({ id: `${from}-${tier}`, from, tier }))),
];

export function findPlan(tier, from = null) {
  return PLANS.find((plan) => plan.tier === tier && plan.from === from) || null;
}

// Що запропонувати людині, яка вже оплатила рівень unlocked (або ще нічого).
export function plansFrom(unlocked) {
  const from = TIERS.includes(unlocked) ? unlocked : null;
  return PLANS.filter((plan) => plan.from === from);
}

// Ціна покупки в гривнях: повна ціна рівня або різниця між двома рівнями.
export function planPrice(prices, plan) {
  return prices[plan.tier] - (plan.from ? prices[plan.from] : 0);
}

// Скільки днів номер оплаченого рахунку (код оплати) відкриває покупку в новому браузері.
// Число однакове для серверної функції, яка перевіряє код, і для сторінки, яка про нього розповідає.
export const CODE_DAYS = 30;
