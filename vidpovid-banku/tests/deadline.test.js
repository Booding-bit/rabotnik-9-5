import { test } from 'node:test';
import assert from 'node:assert/strict';
import { computeDeadline } from '../src/js/deadline.js';

test('working days are counted from the day after the request, skipping the weekend', () => {
  const r = computeDeadline({ received: '2026-11-27', mode: 'workdays', days: 3, today: '2026-11-28' });
  assert.equal(r.deadline, '2026-12-02');
  assert.equal(r.basis, 'workdays');
  assert.equal(r.assumed, false);
});

test('four working days from a Monday end on Friday of the same week', () => {
  const r = computeDeadline({ received: '2026-11-23', mode: 'workdays', days: 4, today: '2026-11-23' });
  assert.equal(r.deadline, '2026-11-27');
});

test('a request received on Saturday starts counting on Monday', () => {
  const r = computeDeadline({ received: '2026-11-28', mode: 'workdays', days: 1, today: '2026-11-28' });
  assert.equal(r.deadline, '2026-11-30');
});

test('calendar days are added without skipping the weekend', () => {
  const r = computeDeadline({ received: '2026-11-27', mode: 'calendar', days: 7, today: '2026-11-28' });
  assert.equal(r.deadline, '2026-12-04');
  assert.equal(r.basis, 'calendar');
  assert.equal(r.safeBy, '2026-12-04');
});

test('when the last day falls on a weekend the safe day is the Friday before it', () => {
  const r = computeDeadline({ received: '2026-11-23', mode: 'calendar', days: 5, today: '2026-11-24' });
  assert.equal(r.deadline, '2026-11-28');
  assert.equal(r.safeBy, '2026-11-27');
});

test('a date stated by the bank is taken as the deadline', () => {
  const r = computeDeadline({ received: '2026-11-27', mode: 'date', date: '2026-12-06', today: '2026-11-28' });
  assert.equal(r.deadline, '2026-12-06');
  assert.equal(r.basis, 'date');
  assert.equal(r.safeBy, '2026-12-04');
});

test('a stated date works even when the day of receipt is unknown', () => {
  const r = computeDeadline({ mode: 'date', date: '2026-12-03', today: '2026-11-28' });
  assert.equal(r.deadline, '2026-12-03');
});

// Закон строку не встановлює, а на практиці банки дають від 2 до 5 робочих днів.
// Щоб людина не спізнилася, рахуємо за найкоротшим строком, а найдовший показуємо поруч.
test('without a stated deadline the shortest usual term of two working days is assumed, and the longest of five stands beside it', () => {
  const r = computeDeadline({ received: '2026-11-23', mode: 'unknown', today: '2026-11-24' });
  assert.equal(r.deadline, '2026-11-25');
  assert.equal(r.latest, '2026-11-30');
  assert.equal(r.basis, 'assumed');
  assert.equal(r.assumed, true);
  assert.equal(r.daysLeft, 1);
  assert.equal(r.status, 'urgent');
});

test('a request received on a Friday without a deadline is counted over the weekend', () => {
  const r = computeDeadline({ received: '2026-11-27', mode: 'unknown', today: '2026-11-28' });
  assert.equal(r.deadline, '2026-12-01');
  assert.equal(r.latest, '2026-12-04');
});

test('a deadline named by the bank has no longest usual term beside it', () => {
  assert.equal(computeDeadline({ received: '2026-11-23', mode: 'workdays', days: 3, today: '2026-11-24' }).latest, null);
  assert.equal(computeDeadline({ received: '2026-11-23', mode: 'calendar', days: 7, today: '2026-11-24' }).latest, null);
  assert.equal(computeDeadline({ mode: 'date', date: '2026-12-10', today: '2026-11-24' }).latest, null);
});

test('days left and status follow the distance from today', () => {
  const base = { received: '2026-11-27', mode: 'workdays', days: 3 };
  const far = computeDeadline({ ...base, today: '2026-11-28' });
  assert.equal(far.daysLeft, 4);
  assert.equal(far.status, 'ok');
  const near = computeDeadline({ ...base, today: '2026-12-01' });
  assert.equal(near.daysLeft, 1);
  assert.equal(near.status, 'urgent');
  const twoLeft = computeDeadline({ ...base, today: '2026-11-30' });
  assert.equal(twoLeft.status, 'urgent');
  const threeLeft = computeDeadline({ ...base, today: '2026-11-29' });
  assert.equal(threeLeft.status, 'ok');
  const last = computeDeadline({ ...base, today: '2026-12-02' });
  assert.equal(last.daysLeft, 0);
  assert.equal(last.status, 'today');
  const late = computeDeadline({ ...base, today: '2026-12-05' });
  assert.equal(late.daysLeft, -3);
  assert.equal(late.status, 'overdue');
});

test('missing or impossible input gives no deadline instead of a wrong one', () => {
  assert.equal(computeDeadline({ mode: 'workdays', days: 3, today: '2026-11-28' }), null);
  assert.equal(computeDeadline({ received: '2026-11-27', mode: 'workdays', days: 0, today: '2026-11-28' }), null);
  assert.equal(computeDeadline({ received: '2026-11-27', mode: 'calendar', days: 2.5, today: '2026-11-28' }), null);
  assert.equal(computeDeadline({ received: '2026-11-27', mode: 'date', today: '2026-11-28' }), null);
  assert.equal(computeDeadline({ received: '2026-11-27', mode: 'calendar', days: 400, today: '2026-11-28' }), null);
});
