'use strict';
const assert = require('assert');
const C = require('../sidecar/theseus-repair-contract.js');

assert.equal(C.APPROVED_ROSTER.picard.level, 1);
assert.equal(C.APPROVED_ROSTER.geordi.level, 3);
assert.equal(C.APPROVED_ROSTER.odo.vacant, true);
assert.equal(C.APPROVED_ROSTER.doctor.vacant, true);
assert.equal(C.APPROVED_ROSTER.jadzia.vacant, true);

assert.equal(C.precedenceDecision(['f-00', 'finance-guard']).precedence, 'finance-guard');
assert.equal(C.precedenceDecision(['prime-directive', 'f-00']).decision, 'block');
assert.equal(C.precedenceDecision(['f-00'], {
  actor: 'Q', level: 0, scope: 'one operation', amountUsd: 1,
  expiry: new Date(Date.now() + 60000).toISOString()
}).precedence, 'q-human-intervention');

assert.equal(C.validReservation({ runUsd: 1, dayUsd: 50, weekUsd: 500, monthUsd: 1000, maximumUsd: 1 }), true);
assert.equal(C.validReservation({ runUsd: 0.5, dayUsd: 50, weekUsd: 500, monthUsd: 1000, maximumUsd: 1 }), false);
assert.equal(C.validReservation({ runUsd: 1, dayUsd: 50, weekUsd: 500, monthUsd: 1000, maximumUsd: Infinity }), false);

assert.equal(C.jefferiesEvent({ at: 1, type: 'run-start', source: 'live' }).source, 'live');
assert.equal(C.jefferiesEvent({ at: 1, type: 'run-end', source: 'test', testMode: true }).testMode, true);
assert.equal(C.jefferiesEvent({ at: 1, type: 'run-end', source: 'test' }), null);
assert.equal(C.jefferiesEvent({ at: 1, type: 'authorization', source: 'live' }), null);

assert.equal(C.hopAdmission({ hopUsd: 0.25 }, 10, { runUsd: 1, dayUsd: 50, weekUsd: 500, monthUsd: 1000 }).ok, true);
assert.equal(C.hopAdmission({ hopUsd: 0 }, 10, {}).ok, false);
assert.equal(C.hopAdmission({ hopUsd: Infinity }, 10, {}).ok, false);
assert.equal(C.hopAdmission({ hopUsd: 2 }, 1, { runUsd: 1, dayUsd: 50, weekUsd: 500, monthUsd: 1000 }).ok, false);
assert.equal(C.hopAdmission({ hopUsd: 0.25 }, 10, { runUsd: 0.1, dayUsd: 50, weekUsd: 500, monthUsd: 1000 }).ok, false);

assert.deepStrictEqual(C.autonomyEffective(null, null), {
  iterations: 4, runUsd: 1, concurrentAgents: 10, tokenCeiling: 1000000
});
assert.equal(C.autonomyEffective({ iterations: 2 }, { concurrentAgents: 8 }).iterations, 2);

assert.deepStrictEqual(C.unknownSpendStatus([
  { id: 'u1', status: 'unknown', ageMs: 100, provider: 'provider-x', reservationUsd: 1 },
  { id: 'u2', status: 'settled' }
]), {
  unknownCount: 1,
  paidDispatchBlocked: true,
  items: [{ id: 'u1', ageMs: 100, provider: 'provider-x', reservationUsd: 1, evidence: null, resolution: 'pending' }]
});

console.log('theseus-repair-contract: PASS');
