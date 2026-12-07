// Строк відповіді банку.
// Робочими вважаємо дні з понеділка по п'ятницю; святкових днів не знаємо, тож їх не враховуємо.
import { addDays, weekday, daysBetween } from './format.js';

// Банк не назвав строку. Закон його не встановлює: строк визначають правила банку, а на практиці це
// найчастіше від 2 до 5 робочих днів (sources.js: dtkt_guide). Рахуємо за найкоротшим, щоб людина не спізнилася,
// а найдовший показуємо поруч (latest).
export const ASSUMED_MIN_WORKDAYS = 2;
export const ASSUMED_MAX_WORKDAYS = 5;
const MAX_DAYS = 90;

function isWorkday(iso) {
  return weekday(iso) <= 5;
}

function addWorkdays(iso, days) {
  let current = iso;
  let left = days;
  while (left > 0) {
    current = addDays(current, 1);
    if (isWorkday(current)) left -= 1;
  }
  return current;
}

function lastWorkdayOnOrBefore(iso) {
  let current = iso;
  while (!isWorkday(current)) current = addDays(current, -1);
  return current;
}

function validDays(days) {
  return Number.isInteger(days) && days >= 1 && days <= MAX_DAYS;
}

export function computeDeadline({ received, mode, days, date, today }) {
  let deadline = null;
  let basis = mode;
  let latest = null;

  if (mode === 'date') {
    if (!date) return null;
    deadline = date;
  } else {
    if (!received) return null;
    if (mode === 'workdays') {
      if (!validDays(days)) return null;
      deadline = addWorkdays(received, days);
    } else if (mode === 'calendar') {
      if (!validDays(days)) return null;
      deadline = addDays(received, days);
    } else {
      basis = 'assumed';
      deadline = addWorkdays(received, ASSUMED_MIN_WORKDAYS);
      latest = addWorkdays(received, ASSUMED_MAX_WORKDAYS);
    }
  }

  const daysLeft = daysBetween(today, deadline);
  let status = 'ok';
  if (daysLeft < 0) status = 'overdue';
  else if (daysLeft === 0) status = 'today';
  else if (daysLeft <= 2) status = 'urgent';

  return {
    deadline,
    basis,
    assumed: basis === 'assumed',
    latest,
    safeBy: lastWorkdayOnOrBefore(deadline),
    daysLeft,
    status,
  };
}
