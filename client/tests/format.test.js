import test from 'node:test';
import assert from 'node:assert/strict';
import {
  actionLabel,
  addDays,
  daysOverdue,
  isValidPackageName,
  isOverdue,
  pluralize,
  timeAgo,
  toDateInput,
} from '../src/lib/format.js';

test('Android package validation mirrors the server rule', () => {
  assert.equal(isValidPackageName('com.roblox.client'), true);
  assert.equal(isValidPackageName('com.google.android.apps.photos'), true);
  assert.equal(isValidPackageName('com.example_app.two'), true);
  assert.equal(isValidPackageName('singleword'), false);
  assert.equal(isValidPackageName('1com.example'), false);
  assert.equal(isValidPackageName('com..example'), false);
  assert.equal(isValidPackageName('com.example.'), false);
  assert.equal(isValidPackageName(''), false);
  assert.equal(isValidPackageName(null), false);
});

test('toDateInput formats local calendar days for date inputs', () => {
  const local = new Date(2026, 0, 5, 23, 30);
  assert.equal(toDateInput(local), '2026-01-05');
  assert.equal(toDateInput(null), '');
  assert.equal(toDateInput('not-a-date'), '');
});

test('addDays shifts a date without mutating the original', () => {
  const start = new Date(2026, 2, 30, 12, 0);
  const next = addDays(3, start);
  assert.equal(toDateInput(start), '2026-03-30');
  assert.equal(toDateInput(next), '2026-04-02');
});

test('isOverdue is true only for RENTED items past their expected return date', () => {
  const past = addDays(-2);
  const future = addDays(2);
  assert.equal(isOverdue({ status: 'RENTED', expectedReturnDate: past }), true);
  assert.equal(isOverdue({ status: 'RENTED', expectedReturnDate: future }), false);
  assert.equal(isOverdue({ status: 'RETURNED', expectedReturnDate: past }), false);
  assert.equal(isOverdue({ status: 'RESERVED', expectedReturnDate: past }), false);
  assert.equal(isOverdue({ status: 'RENTED', expectedReturnDate: null }), false);
  assert.equal(isOverdue(null), false);
});

test('daysOverdue reports whole overdue days and zero otherwise', () => {
  const threeDaysAgo = new Date(Date.now() - 3 * 24 * 60 * 60 * 1000 - 60 * 1000);
  assert.equal(daysOverdue(threeDaysAgo), 3);
  assert.equal(daysOverdue(addDays(1)), 0);
  assert.equal(daysOverdue(null), 0);
  assert.equal(daysOverdue('garbage'), 0);
});

test('pluralize handles singular and plural counts', () => {
  assert.equal(pluralize(1, 'device'), '1 device');
  assert.equal(pluralize(0, 'device'), '0 devices');
  assert.equal(pluralize(2, 'policy', 'policies'), '2 policies');
});

test('actionLabel maps known audit actions and falls back to the raw code', () => {
  assert.equal(actionLabel('DEVICE_REGISTERED'), 'Device registered');
  assert.equal(actionLabel('POLICY_ASSIGNED'), 'Policy assigned');
  assert.equal(actionLabel('SOMETHING_NEW'), 'SOMETHING_NEW');
});

test('timeAgo describes recent, past and future timestamps', () => {
  assert.equal(timeAgo(new Date()), 'just now');
  assert.match(timeAgo(new Date(Date.now() - 10 * 60 * 1000)), /^10 min ago$/);
  assert.match(timeAgo(new Date(Date.now() + 2 * 60 * 60 * 1000 + 5000)), /^in 2 hr$/);
  assert.equal(timeAgo(null), '—');
  assert.equal(timeAgo('not-a-date'), '—');
});
