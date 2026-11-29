'use strict';

const assert = require('node:assert/strict');
const { makeStationBridge } = require('../sidecar/station-bridge.js');

(async () => {
  // ---- a page is attached and answers ----
  {
    const sent = [];
    const bridge = makeStationBridge({ emit: (name, payload) => sent.push({ name, payload }), newId: () => 'id-1' });
    const p = bridge.request('station.status', { verbose: true });
    assert.equal(sent.length, 1);
    assert.equal(sent[0].name, 'station.command');
    assert.equal(sent[0].payload.id, 'id-1');
    assert.equal(sent[0].payload.verb, 'station.status');
    assert.deepEqual(sent[0].payload.args, { verbose: true });
    assert.equal(bridge.inFlight(), 1);
    assert.equal(bridge.ack('id-1', { ok: true, result: { sessions: 3 } }), true);
    assert.deepEqual(await p, { ok: true, result: { sessions: 3 }, verb: 'station.status' });
    assert.equal(bridge.inFlight(), 0, 'a settled command is no longer in flight');
  }

  // ---- the page refuses ----
  {
    const bridge = makeStationBridge({ newId: () => 'id-2' });
    const p = bridge.request('station.new_session');
    bridge.ack('id-2', { ok: false, error: 'no such agent' });
    assert.deepEqual(await p, { ok: false, error: 'no such agent', verb: 'station.new_session' });
  }

  /* ⛔ THE ONE THAT MATTERS: nobody is looking at the station. A headless run must be TOLD the command did
     not happen. Resolving as success here would put "opened a new session" into a transcript with no session
     behind it — the exact lie this bridge exists to prevent. */
  {
    let fire = null;
    const bridge = makeStationBridge({
      newId: () => 'id-3',
      setTimeout: fn => { fire = fn; return 't'; },
      clearTimeout: () => {}
    });
    const p = bridge.request('station.delegate', { to: 'NOVA' });
    fire();
    const out = await p;
    assert.equal(out.ok, false);
    assert.equal(out.unattended, true);
    assert.match(out.error, /no station page answered/);
    assert.equal(bridge.inFlight(), 0);
  }

  // ---- a late ack for a command that already timed out is dropped, not double-resolved ----
  {
    let fire = null;
    const bridge = makeStationBridge({ newId: () => 'id-4', setTimeout: fn => { fire = fn; return 't'; }, clearTimeout: () => {} });
    const p = bridge.request('station.status');
    fire();
    assert.equal((await p).ok, false);
    assert.equal(bridge.ack('id-4', { ok: true, result: 'too late' }), false, 'a stale ack must not resolve anything');
  }

  // ---- an ack for an id we never sent is refused, so the route can answer honestly ----
  {
    const bridge = makeStationBridge({ newId: () => 'id-5' });
    assert.equal(bridge.ack('nonsense', { ok: true }), false);
  }

  // ---- a broken emit fails the command instead of hanging forever ----
  {
    const bridge = makeStationBridge({ emit: () => { throw new Error('bus is down'); }, newId: () => 'id-6' });
    const out = await bridge.request('station.crew');
    assert.equal(out.ok, false);
    assert.match(out.error, /bus is down/);
    assert.equal(bridge.inFlight(), 0);
  }

  {
    const sent = [];
    const bridge = makeStationBridge({ emit: (name, payload) => sent.push(payload), newId: () => 'protected',
      newClaimToken: () => 'secret' });
    const p = bridge.request('station.remove_approved_task', { task: 'card', action: 'remove' }, { claim: () => true });
    assert.deepEqual(sent[0].args, {}, 'protected arguments are released only to the successful claimant');
    assert.equal(bridge.ack('protected', { ok: true }), false, 'an unclaimed command cannot be acknowledged');
    assert.deepEqual(bridge.claim('protected'), { verb: 'station.remove_approved_task', args: { task: 'card', action: 'remove' }, claimToken: 'secret' });
    assert.equal(bridge.claim('protected'), null, 'a command can be claimed only once');
    assert.equal(bridge.ack('protected', { ok: false, error: 'lost claim' }), false, 'a losing page cannot acknowledge the winning claim');
    assert.equal(bridge.ack('protected', { ok: true, claimToken: 'secret' }), true);
    assert.equal((await p).ok, true);
  }
  {
    const signal = new AbortController();
    const bridge = makeStationBridge({ newId: () => 'cancelled' });
    const p = bridge.request('station.remove_approved_task', {}, { claim: () => true, signal: signal.signal });
    signal.abort();
    assert.equal((await p).ok, false);
    assert.equal(bridge.claim('cancelled'), null, 'cancellation before claim prevents execution');
  }
  {
    let active = true;
    const bridge = makeStationBridge({ newId: () => 'revoked' });
    const p = bridge.request('station.remove_approved_task', {}, { claim: () => active });
    active = false;
    assert.equal(bridge.claim('revoked'), null);
    assert.match((await p).error, /authorization was revoked/);
  }
  {
    let fire;
    const bridge = makeStationBridge({ newId: () => 'late', setTimeout: fn => { fire = fn; return 't'; }, clearTimeout: () => {} });
    const p = bridge.request('station.remove_approved_task', {}, { claim: () => true });
    fire();
    assert.equal((await p).ok, false);
    assert.equal(bridge.claim('late'), null, 'a timed-out command cannot be claimed');
  }
  {
    let fire;
    const bridge = makeStationBridge({ newId: () => 'unknown', setTimeout: fn => { fire = fn; return 't'; }, clearTimeout: () => {} });
    const p = bridge.request('station.remove_approved_task', {}, { claim: () => true });
    assert.ok(bridge.claim('unknown'));
    fire();
    assert.match((await p).error, /outcome is unknown/);
  }
  {
    let fire;
    const signal = new AbortController();
    const bridge = makeStationBridge({ newId: () => 'cancel-after-claim', newClaimToken: () => 'secret',
      setTimeout: fn => { fire = fn; return 't'; }, clearTimeout: () => {} });
    const p = bridge.request('station.remove_approved_task', {}, { claim: () => true, signal: signal.signal });
    assert.ok(bridge.claim('cancel-after-claim'));
    signal.abort();
    assert.equal(bridge.inFlight(), 1, 'cancellation after claim cannot assert that execution was prevented');
    fire();
    assert.match((await p).error, /outcome is unknown/);
    assert.equal(bridge.ack('cancel-after-claim', { ok: true, claimToken: 'secret' }), false);
  }

  console.log('station-bridge.test.js: ok');
})().catch(error => {
  console.error(error);
  process.exit(1);
});
