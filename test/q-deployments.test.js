'use strict';
const assert = require('node:assert/strict');
const { makeQDeployments, nextMidnight, overlay } = require('../sidecar/q-deployments.js');

function memoryStore() {
  let state, tail = Promise.resolve();
  return {
    readKey: () => state ? { status: 'ok', value: JSON.parse(JSON.stringify(state)) } : { status: 'absent' },
    update(_key, fn) {
      const run = tail.then(async () => {
        const next = await fn(state && JSON.parse(JSON.stringify(state)));
        if (next !== undefined) state = JSON.parse(JSON.stringify(next));
      });
      tail = run.catch(() => {});
      return run;
    }
  };
}

async function main() {
  let clock = Date.parse('2026-11-30T06:59:59Z'), sequence = 0;
  assert.equal(nextMidnight(clock), Date.parse('2026-11-30T07:00:00Z'));
  assert.equal(nextMidnight(Date.parse('2026-11-30T07:00:00Z')), Date.parse('2026-12-01T07:00:00Z'));
  const store = memoryStore();
  let result = { decision: 'once', isValid: () => true };
  let requestDetails;
  const options = { store, now: () => clock, id: () => 'id' + ++sequence,
    approve: async row => { requestDetails = row; return result; }, finance: () => {} };
  let q = makeQDeployments(options);
  const input = { key: 'prime', title: 'A-01 Rules', text: 'Follow this exact text.', mode: 'submit', officerId: 'seven' };
  const scheduled = await q.create(input);
  assert.equal(scheduled.status, 'review');
  await assert.rejects(() => q.create(input), /already pending/);
  assert.equal((await q.requestApproval(scheduled.id)).status, 'scheduled');
  assert.equal(requestDetails.text, input.text);
  assert.equal(q.read().active.prime, undefined);
  assert.equal(q.read().requests[0].dueAt, Date.parse('2026-11-30T07:00:00Z'));
  q = makeQDeployments(options);
  await q.recover();
  assert.equal(q.read().active.prime, undefined);
  clock += 1000;
  await q.tick();
  assert.equal(q.read().active.prime.text, input.text);
  assert.equal(q.read().requests[0].announcement, 'pending');
  assert.equal((await q.announced(scheduled.id)).announcement, 'queued');
  assert.equal(overlay({ directive: 'stale', titles: {} }, q.read().active).directive, input.text);
  const denied = await q.create({ ...input, key: 'human', mode: 'expedite' });
  result = 'deny';
  assert.equal((await q.requestApproval(denied.id)).status, 'denied');
  assert.equal(q.read().active.human, undefined);
  const immediate = await q.create({ ...input, key: 'human', mode: 'expedite' });
  result = { decision: 'once', isValid: () => true };
  assert.equal((await q.requestApproval(immediate.id)).status, 'applied');
  assert.equal(q.read().active.human.text, input.text);
  const cancelled = await q.create({ ...input, key: 'coordination' });
  await q.cancel(cancelled.id);
  await assert.rejects(() => q.requestApproval(cancelled.id), /not awaiting/);
  await q.tick();
  assert.equal(q.read().active.coordination, undefined);
  const custom = await q.create({ ...input, key: 'custom:q1', title: 'A-02 Custom', mode: 'expedite' });
  await q.requestApproval(custom.id);
  assert.equal(overlay({}, q.read().active).activeCustomDirectives['custom:q1'].text, input.text);
  const expired = await q.create({ ...input, key: 'coordination', mode: 'expedite' });
  result = { decision: 'once', isValid: () => false };
  assert.equal((await q.requestApproval(expired.id)).status, 'denied');
  let resolveApproval;
  const race = makeQDeployments({ ...options, approve: () => new Promise(resolve => { resolveApproval = resolve; }) });
  const pending = await race.create({ ...input, key: 'coordination', mode: 'expedite' });
  const waiting = race.requestApproval(pending.id);
  while (!resolveApproval) await new Promise(resolve => setImmediate(resolve));
  await race.cancel(pending.id);
  resolveApproval({ decision: 'once', isValid: () => true });
  assert.equal((await waiting).status, 'cancelled');
  assert.equal(race.read().active.coordination, undefined);
  result = { decision: 'once', isValid: () => true };
  let financeCalls = 0;
  const withFinance = makeQDeployments({ ...options, finance: () => { financeCalls++; } });
  const f00 = await withFinance.create({ ...input, key: 'custom:q2', title: 'F-00 Financial Authority Directive', mode: 'expedite' });
  assert.equal((await withFinance.requestApproval(f00.id)).status, 'applied');
  assert.equal(financeCalls, 1);
  assert.equal(withFinance.read().active['custom:q2'], undefined);
  let allowed = false;
  const held = makeQDeployments({ ...options, store: memoryStore(), canApply: () => allowed });
  const heldRequest = await held.create({ ...input, mode: 'expedite' });
  assert.equal((await held.requestApproval(heldRequest.id)).status, 'scheduled');
  assert.equal(held.read().active.prime, undefined);
  allowed = true;
  await held.tick();
  assert.equal(held.read().active.prime.text, input.text);
  const recoveryStore = memoryStore();
  const recovering = makeQDeployments({ ...options, store: recoveryStore, finance: () => { throw new Error('test failure'); } });
  const interrupted = await recovering.create({ ...input, key: 'custom:q3', title: 'F-00 Financial Authority Directive', mode: 'expedite' });
  assert.equal((await recovering.requestApproval(interrupted.id)).status, 'applying');
  await assert.rejects(() => recovering.cancel(interrupted.id), /No cancellable/);
  const restarted = makeQDeployments({ ...options, store: recoveryStore, finance: () => { financeCalls++; } });
  await restarted.recover();
  assert.equal(restarted.read().requests[0].status, 'applied');
  console.log('Q deployments: review, approval, schedule, restart, cancellation and overlay passed.');
}
main().catch(error => { console.error(error); process.exitCode = 1; });
