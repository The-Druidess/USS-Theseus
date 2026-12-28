'use strict';
const assert = require('assert');
const goal = require('../sidecar/prime-revenue-goal.js');

assert.equal(goal.TENTATIVE_LAUNCH_DATE, '2027-08-20');
assert.equal(goal.normalizeLaunchDate('2027-08-20'), '2027-08-20');
assert.equal(goal.normalizeLaunchDate('2027-08-21'), null);

assert.deepStrictEqual(goal.levelAccess(0), { generalRevenue: true, goalProgress: false });
for (let level = 1; level <= 5; level += 1) {
  assert.equal(goal.levelAccess(level).goalProgress, true);
}
assert.equal(goal.levelAccess(6).goalProgress, false);

const qView = goal.readGoal(0, [], '2027-08-20', 0);
assert.equal(qView.view, 'general-revenue');
assert.equal(qView.revenue.status, 'unknown');

assert.equal(goal.readGoal(1, [], '2027-08-20', 0).progress, null);
assert.equal(goal.readGoal(5, [], '2027-08-20', 0).progress, null);
assert.equal(goal.readGoal(6, [], '2027-08-20', 0).ok, false);

const reconciliation = goal.reconcileRevenue([
  { id: 'r1', type: 'revenue', date: '2027-08-20', revenueCents: 125000 },
  { id: 'r1', type: 'revenue', date: '2027-08-21', revenueCents: 125000 },
  { id: 'r2', type: 'expense', date: '2027-08-21', revenueCents: 999999 },
  { id: 'r3', type: 'revenue', date: '2027-08-19', revenueCents: 999999 },
  { id: 'r4', type: 'revenue', date: '2027-08-21', revenueCents: -1 }
], '2027-08-20', 0);
assert.equal(reconciliation.status, 'verified');
assert.equal(reconciliation.lifetimeRevenueUsd, 1250);
assert.equal(reconciliation.reconciled, 1);
assert.equal(reconciliation.launchDateStatus, 'tentative');

const progress = goal.readGoal(3, [
  { id: 'r1', type: 'revenue', date: '2027-08-20', revenueCents: 100000000 }
], '2027-08-20', 0);
assert.equal(progress.progress, 0.001);
console.log('prime-revenue-goal: PASS');
