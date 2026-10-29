import test from 'node:test';
import assert from 'node:assert/strict';
import { evaluateLeave } from '../public/static/attendance-math.mjs';

// Subjects chosen so a full day is not safe but the morning half is.
const subjects = {
  Math: { present: 30, total: 36 },
  CS: { present: 20, total: 24 },
};

const week = {
  monday: ['Math', 'CS', 'Math', 'CS', '', 'Math', 'CS', ''],
};
const lunch = 4;

test('morning leave skips pre-lunch slots and counts afternoon as present', () => {
  const result = evaluateLeave(subjects, week.monday.slice(0, lunch), 75);
  assert.equal(result.safe, true);
  assert.deepEqual(result.missed, { Math: 2, CS: 2 });
  assert.ok(Math.abs(result.projections.Math.projectedPercentage - 30 / (36 + 2) * 100) < 1e-9);
  assert.ok(Math.abs(result.projections.CS.projectedPercentage - 20 / (24 + 2) * 100) < 1e-9);
});

test('afternoon leave skips post-lunch slots and counts morning as present', () => {
  const result = evaluateLeave(subjects, week.monday.slice(lunch).filter(Boolean), 75);
  assert.equal(result.safe, true);
  assert.deepEqual(result.missed, { Math: 1, CS: 1 });
  assert.ok(Math.abs(result.projections.Math.projectedPercentage - 30 / (36 + 1) * 100) < 1e-9);
  assert.ok(Math.abs(result.projections.CS.projectedPercentage - 20 / (24 + 1) * 100) < 1e-9);
});

test('full day leave misses every slot', () => {
  const result = evaluateLeave(subjects, week.monday, 75);
  assert.equal(result.safe, false);
  assert.deepEqual(result.missed, { Math: 3, CS: 3 });
  assert.ok(Math.abs(result.projections.Math.projectedPercentage - 30 / (36 + 3) * 100) < 1e-9);
});
