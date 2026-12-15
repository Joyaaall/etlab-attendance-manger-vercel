import test from 'node:test';
import assert from 'node:assert/strict';
import * as math from '../public/static/attendance-math.mjs';

test('future attended hours project counts without changing recorded attendance', () => {
  const subject = Object.freeze({ present: 27, total: 40 });
  const result = math.projectAttendance(subject, 8, 8, 75);
  assert.equal(result.valid, true);
  assert.equal(result.present, 35);
  assert.equal(result.total, 48);
  assert.equal(result.status, 'below');
  assert.equal(result.attendHours, 4);
  assert.deepEqual(subject, { present: 27, total: 40 });
});

test('invalid projection hours and unknown records never produce optimistic outcomes', () => {
  for (const [future, attend] of [[-1, 0], [1.5, 0], [2, 3], [2, -1], [2, NaN], [NaN, 0], [Infinity, 0], [2, 0.5], [Number.MAX_SAFE_INTEGER + 1, 0], ['2', 0]]) {
    assert.equal(math.projectAttendance({ present: 30, total: 36 }, future, attend).valid, false, `${future}/${attend}`);
  }
  for (const subject of [{ present: 0, total: 0 }, { present: 40, total: 36 }, { present: NaN, total: 36 }]) {
    assert.equal(math.projectAttendance(subject, 10, 10).valid, false);
  }
  const overflow = math.projectAttendance({ present: 1, total: Number.MAX_SAFE_INTEGER }, 1, 0);
  assert.equal(overflow.valid, false);
  assert.match(overflow.reason, /Projected counts exceed the safe integer range/);
});

test('projection uses exact decimal thresholds, zero defaults, and 100 percent recovery rules', () => {
  const subject = { present: 30, total: 36 };
  assert.deepEqual(math.projectAttendance(subject, 0, 0, 75), { ...math.calculateAttendance(30, 36, 75), present: 30, total: 36 });
  assert.equal(math.projectAttendance(subject, 4, 0, 75).skipHours, 0);
  assert.deepEqual(math.projectAttendance(subject, 6, 3, 75), { ...math.calculateAttendance(33, 42, 75), present: 33, total: 42 });
  assert.equal(math.projectAttendance({ present: 2, total: 3 }, 0, 0, 66.67).attendHours, 1);
  assert.equal(math.projectAttendance(subject, 4, 4, 100).attendHours, null);
  assert.equal(math.projectAttendance({ present: 36, total: 36 }, 4, 4, 100).status, 'at-risk');
});
