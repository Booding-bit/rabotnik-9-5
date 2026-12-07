import { test } from 'node:test';
import assert from 'node:assert/strict';
import { demoCase } from '../src/js/demo.js';
import { normalizeCase } from '../src/js/case.js';
import { analyzeRequest } from '../src/js/request.js';

test('the example for a private person is a valid case', () => {
  const demo = demoCase('person', '2026-11-28');
  assert.deepEqual(normalizeCase(demo), demo);
  assert.equal(demo.who, 'person');
  assert.equal(demo.ops.length, 3);
  assert.deepEqual(demo.ops.map((o) => o.situation), ['family', 'services', 'sale_items']);
});

test('the example for an entrepreneur is a valid case', () => {
  const demo = demoCase('fop', '2026-11-28');
  assert.deepEqual(normalizeCase(demo), demo);
  assert.equal(demo.who, 'fop');
  assert.deepEqual(demo.ops.map((o) => o.situation), ['fop_clients', 'fop_own']);
  assert.equal(demo.ops[1].dir, 'out');
  assert.ok(demo.profile.fop.activity.length > 0);
});

test('the example request arrived yesterday and asks about the previous month', () => {
  const demo = demoCase('person', '2026-11-28');
  assert.equal(demo.request.received, '2026-11-27');
  assert.match(demo.request.text, /з 01\.10\.2026 по 31\.10\.2026/);
  assert.deepEqual(demo.ops.map((o) => o.date), ['2026-10-05', '2026-10-01', '2026-10-17']);
  assert.equal(demo.ops[1].dateTo, '2026-10-28');
});

test('the example moves with the calendar, also across the new year', () => {
  const demo = demoCase('person', '2027-01-15');
  assert.equal(demo.request.received, '2027-01-14');
  assert.match(demo.request.text, /з 01\.12\.2026 по 31\.12\.2026/);
  assert.equal(demo.ops[0].date, '2026-12-05');
  const march = demoCase('person', '2027-03-10');
  assert.match(march.request.text, /з 01\.02\.2027 по 28\.02\.2027/);
});

test('the example request is understood by the analysis', () => {
  const result = analyzeRequest(demoCase('person', '2026-11-28').request.text);
  assert.equal(result.kind, 'documents');
  assert.deepEqual(result.deadline, { mode: 'workdays', days: 3 });
  assert.ok(result.topics.includes('origin'));
  assert.ok(result.topics.includes('operations'));
  assert.ok(result.channels.includes('chat'));
  assert.ok(result.channels.includes('branch'));
});

test('the example does not pre-confirm that everything is true and is marked as an example', () => {
  assert.equal(demoCase('person', '2026-11-28').truthConfirmed, false);
  assert.equal(demoCase('person', '2026-11-28').demo, true);
  assert.equal(demoCase('fop', '2026-11-28').demo, true);
});
