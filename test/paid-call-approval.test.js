'use strict';
const A = require('./_assert.js');
const {
  conservativeCatalogChargeBound,
  withPaidCallApproval,
  makePaidCallApproval
} = require('../sidecar/paid-call-approval.js');
const { makeLedger } = require('../sidecar/ledger.js');
const { makeCostEngine } = require('../sidecar/cost.js');

async function run() {
{
  let dispatches = 0, authorizations = 0;
  const provider = {
    async *stream() { dispatches++; yield { type: 'text', delta: 'legacy' }; }
  };
  const wrapped = withPaidCallApproval(provider, {
    shouldEnforce: () => false,
    authorize: async () => { authorizations++; throw new Error('must not authorize'); }
  });
  const events = [];
  for await (const event of wrapped.stream({ model: 'model-a' })) events.push(event);
  A.eq(events[0].delta, 'legacy', 'shadow mode preserves the legacy provider stream');
  A.eq(dispatches, 1, 'shadow mode reaches the legacy provider once');
  A.eq(authorizations, 0, 'shadow mode does not request paid-call approval');
}

{
  const bound = conservativeCatalogChargeBound({
    contextLimit: () => 1000,
    priceOf: () => ({ in: 2, out: 4, cache: { read: 0.5, write: 2 } })
  }, { model: 'model-a' });
  A.eq(bound.verified, false, 'catalog pricing and context are not a guaranteed provider charge bound');
  A.eq(bound.estimateUsd, 0.008, 'the estimate covers input cache-write and output rates across the full context');
  A.eq(conservativeCatalogChargeBound({
    contextLimit: () => 0, priceOf: () => ({ in: 1, out: 1 })
  }, { model: 'unknown' }).verified, false, 'unknown context refuses to quote');
  A.eq(conservativeCatalogChargeBound({
    contextLimit: () => 1000, priceOf: () => null
  }, { model: 'unpriced' }).verified, false, 'unpriced models refuse to quote');
}

{
  let dispatches = 0, released = 0;
  const provider = {
    contextLimit: () => 1000,
    priceOf: () => ({ in: 2, out: 4 }),
    async *stream() { dispatches++; yield { type: 'text', delta: 'unexpected' }; }
  };
  const wrapped = withPaidCallApproval(provider, {
    authorize: async ({ request }) => ({
      chargeBound: conservativeCatalogChargeBound(provider, request),
      capRemainingUsd: 1,
      isValid: () => true,
      release() { released++; }
    }),
    spentUsd: () => 0
  });
  let error;
  try { for await (const event of wrapped.stream({ model: 'model-a' })) void event; }
  catch (cause) { error = cause; }
  A.eq(error && error.code, 'paid_call_blocked', 'an estimate cannot authorize a paid provider dispatch');
  A.eq(dispatches, 0, 'unverified catalog estimates never reach the provider');
  A.eq(released, 1, 'rejected approval releases its reservation');
}

{
  const controller = new AbortController();
  let reserved = 0, released = 0, requested = 0;
  const gate = makePaidCallApproval({
    newId: () => 'paid_approval_request_00000001',
    requestApproval: async request => {
      requested++;
      return { decision: 'approve', requestId: request.requestId, isValid: () => true };
    }
  });
  const result = await gate.authorize({
    provider: 'provider-a', model: 'model-a', runId: 'run-1', agentId: 'agent-1',
    signal: controller.signal, chargeBoundVerified: true, maxChargeUsd: 0.5, capRemainingUsd: 1,
    reserve(amount, requestId) {
      reserved++;
      A.eq(amount, 0.5, 'the reserved amount equals the quoted maximum');
      A.eq(requestId, 'paid_approval_request_00000001', 'reservation is bound to the exact approval id');
      return { ok: true, release() { released++; } };
    }
  });
  A.eq(requested, 1, 'one-use Q approval was requested once');
  A.eq(reserved, 1, 'the charge bound was reserved before approval');
  A.eq(result.requestId, 'paid_approval_request_00000001', 'authorization returns the approved request id');
  result.release();
  result.release();
  A.eq(released, 1, 'reservation release is idempotent');
}

{
  const controller = new AbortController();
  let released = 0;
  const gate = makePaidCallApproval({
    newId: () => 'paid_approval_request_00000002',
    requestApproval: async request => ({ decision: 'deny', requestId: request.requestId })
  });
  let denied = false;
  try {
    await gate.authorize({
      provider: 'provider-a', model: 'model-a', runId: 'run-2', agentId: 'agent-1',
      signal: controller.signal, chargeBoundVerified: true, maxChargeUsd: 0.5, capRemainingUsd: 1,
      reserve() { return { ok: true, release() { released++; } }; }
    });
  } catch (error) { denied = error.code === 'paid_call_blocked'; }
  A.eq(denied, true, 'Q denial blocks provider dispatch');
  A.eq(released, 1, 'denial releases reserved cap headroom');
}

{
  const controller = new AbortController();
  controller.abort();
  let reserved = 0;
  const gate = makePaidCallApproval({
    newId: () => 'paid_approval_request_00000003',
    requestApproval: async () => ({ decision: 'approve' })
  });
  let denied = false;
  try {
    await gate.authorize({
      provider: 'provider-a', model: 'model-a', runId: 'run-3', agentId: 'agent-1',
      signal: controller.signal, chargeBoundVerified: true, maxChargeUsd: 0.5, capRemainingUsd: 1,
      reserve() { reserved++; return { ok: true, release() {} }; }
    });
  } catch (error) { denied = error.code === 'paid_call_blocked'; }
  A.eq(denied, true, 'cancelled runs cannot request approval');
  A.eq(reserved, 0, 'cancelled runs do not reserve cap headroom');
}

{
  const order = [];
  const controller = new AbortController();
  const provider = {
    async *stream(request) {
      A.eq(request.financeQApproval.valid, true, 'approved proof accompanies the provider request');
      A.eq(request.preStreamRetries, 0, 'one approved call cannot use the pre-stream retry ladder');
      yield { type: 'text', delta: 'ok' };
      yield { type: 'usage', usage: { cost: 0.1 } };
    }
  };
  const wrapped = withPaidCallApproval(provider, {
    authorize: async () => ({
      chargeBound: { verified: true, usd: 1 },
      capRemainingUsd: 2,
      isValid: () => true,
      release() { order.push('release'); }
    }),
    spentUsd: () => 0,
    onDispatch() { order.push('dispatch'); },
    onUncertain() { order.push('uncertain'); },
    cost: { reconcile() { order.push('reconcile'); return { usd: 0.1, providerCost: true }; } },
    onReconciled() { order.push('book'); }
  });
  let text = '';
  for await (const event of wrapped.stream({ model: 'model-a', signal: controller.signal })) {
    if (event.type === 'text') text += event.delta;
  }
  A.eq(text, 'ok', 'approved provider events are passed through');
  A.eq(order.join(','), 'dispatch,reconcile,book,release', 'durable dispatch precedes reconciliation and release');
}

{
  const order = [];
  const controller = new AbortController();
  const provider = {
    async *stream() {
      yield { type: 'usage', usage: { input_tokens: 4, output_tokens: 0 } };
      throw new Error('stream interrupted');
    }
  };
  const wrapped = withPaidCallApproval(provider, {
    authorize: async () => ({
      chargeBound: { verified: true, usd: 1 },
      capRemainingUsd: 2,
      isValid: () => true,
      release() { order.push('release'); }
    }),
    spentUsd: () => 0,
    onDispatch() { order.push('dispatch'); },
    onUncertain() { order.push('uncertain'); },
    cost: { reconcile() { order.push('reconcile'); return { usd: 0.1 }; } },
    onReconciled() { order.push('book'); }
  });
  let failed = false;
  try {
    for await (const event of wrapped.stream({ model: 'model-a', signal: controller.signal })) { void event; }
  } catch (error) { failed = error.message === 'stream interrupted'; }
  A.eq(failed, true, 'provider stream errors remain visible');
  A.eq(order.join(','), 'dispatch,uncertain,release', 'partial usage does not settle a failed stream');
}

{
  const order = [];
  const wrapped = withPaidCallApproval({
    async *stream() { yield { type: 'text', delta: 'no usage' }; }
  }, {
    authorize: async () => ({ chargeBound: { verified: true, usd: 1 }, capRemainingUsd: 2,
      isValid: () => true, release() { order.push('release'); } }),
    spentUsd: () => 0,
    onDispatch() { order.push('dispatch'); },
    onUncertain() { order.push('uncertain'); },
    cost: { reconcile() { throw new Error('must not reconcile missing usage'); } },
    onReconciled() { order.push('book'); }
  });
  let code;
  try { for await (const event of wrapped.stream({ model: 'model-a' })) void event; }
  catch (error) { code = error.code; }
  A.eq(code, 'spend_unsettled', 'missing usage is reported as unknown spend');
  A.eq(order.join(','), 'dispatch,uncertain,release', 'unknown spend is retained before releasing the reservation');
}

  {
    for (const usage of [{ prompt_tokens: 1, completion_tokens: 1 }, { cost: '' },
      { cost: '', cost_in_usd_ticks: 100 }]) {
      const order = [];
      const wrapped = withPaidCallApproval({
        async *stream() { yield { type: 'usage', usage }; }
      }, {
        authorize: async () => ({ chargeBound: { verified: true, usd: 1 }, capRemainingUsd: 2,
          isValid: () => true, release() { order.push('release'); } }),
        spentUsd: () => 0,
        onDispatch() { order.push('dispatch'); },
        onUncertain() { order.push('uncertain'); },
        cost: { reconcile() { return { usd: 0, providerCost: false }; } },
        onReconciled() { order.push('book'); }
      });
      let code;
      try { for await (const event of wrapped.stream({ model: 'model-a' })) void event; }
      catch (error) { code = error.code; }
      A.eq(code, 'spend_unsettled', 'missing provider-reported charges do not become zero-cost settlements');
      A.eq(order.join(','), 'dispatch,uncertain,release', 'unverified cost retains its receipt');
    }
  }

  {
    const order = [];
    const wrapped = withPaidCallApproval({
      async *stream() {
        yield { type: 'usage', usage: { cost: 0 } };
        yield { type: 'done', truncated: true };
      }
    }, {
      authorize: async () => ({ chargeBound: { verified: true, usd: 1 }, capRemainingUsd: 2,
        isValid: () => true, release() { order.push('release'); } }),
      spentUsd: () => 0,
      onDispatch() { order.push('dispatch'); },
      onUncertain() { order.push('uncertain'); },
      cost: { reconcile() { return { usd: 0, providerCost: true }; } },
      onReconciled() { order.push('book'); }
    });
    let code;
    try { for await (const event of wrapped.stream({ model: 'model-a' })) void event; }
    catch (error) { code = error.code; }
    A.eq(code, 'spend_unsettled', 'truncated streams do not settle even with a usage event');
    A.eq(order.join(','), 'dispatch,uncertain,release', 'truncation retains the receipt before releasing');
  }

  {
    const receipts = [];
    const wrapped = withPaidCallApproval({
      async *stream(request) {
        await new Promise(resolve => setTimeout(resolve, request.model === 'first' ? 10 : 0));
        yield { type: 'usage', usage: { cost: 0 } };
      }
    }, {
      authorize: async ({ request }) => ({ requestId: request.model, chargeBound: { verified: true, usd: 1 },
        capRemainingUsd: 2, isValid: () => true, release() {} }),
      spentUsd: () => 0,
      onDispatch({ approval }) { return approval.requestId; },
      onUncertain() { throw new Error('unexpected uncertain receipt'); },
      cost: { reconcile() { return { usd: 0, providerCost: true }; } },
      onReconciled(actual, receipt) { receipts.push([receipt, actual.usd]); }
    });
    async function consume(model) {
      for await (const event of wrapped.stream({ model })) void event;
    }
    await Promise.all([consume('first'), consume('second')]);
    A.eq(receipts.sort(), [['first', 0], ['second', 0]], 'concurrent calls settle their own receipts, including confirmed zero');
  }

  {
    const rows = [], pending = new Map(), order = [];
    const io = {
      readAll: () => rows.slice(),
      unsettled: () => [...pending.values()],
      beginRun: receipt => pending.set(receipt.runId, receipt),
      append: entry => rows.push(entry),
      finishRun: entry => pending.delete(entry.runId)
    };
    const ledger = makeLedger({ io, clock: { now: () => 1 } });
    let releaseStreams;
    const barrier = new Promise(resolve => { releaseStreams = resolve; });
    const wrapped = withPaidCallApproval({
      async *stream(request) {
        await barrier;
        if (request.model === 'interrupted') throw new Error('interrupted');
        yield { type: 'usage', usage: { cost: 0.25 } };
      }
    }, {
      authorize: async ({ request }) => ({ requestId: request.model, chargeBound: { verified: true, usd: 1 },
        capRemainingUsd: 2, isValid: () => true, release() { order.push('release:' + request.model); } }),
      spentUsd: () => 0,
      cost: makeCostEngine(),
      onDispatch({ approval }) {
        if (!ledger.beginRunStrict(approval.requestId, 'agent')) throw new Error('receipt unavailable');
        return approval.requestId;
      },
      onUncertain({ dispatchContext }) {
        ledger.markRunUnsettled(dispatchContext);
        order.push('uncertain:' + dispatchContext);
      },
      onReconciled(actual, receipt) {
        ledger.recordStrict({ runId: receipt, agentId: 'agent', usd: actual.usd });
      }
    });
    async function consume(model) {
      for await (const event of wrapped.stream({ model })) void event;
    }
    const finished = consume('finished');
    const interrupted = consume('interrupted').catch(error => error.message);
    await new Promise(resolve => setImmediate(resolve));
    releaseStreams();
    await finished;
    A.eq(await interrupted, 'interrupted', 'failed dispatch surfaces the provider error');
    A.eq(ledger.totalUsd(), 0.25, 'completed concurrent call is durably booked once');
    A.eq(ledger.unsettledRuns().map(receipt => receipt.runId), ['interrupted'], 'only the failed call remains uncertain');
    A.ok(order.indexOf('uncertain:interrupted') < order.indexOf('release:interrupted'), 'uncertainty is recorded before reservation release');
    const restarted = makeLedger({ io, clock: { now: () => 1 } });
    A.eq(restarted.health().complete, false, 'unsettled receipt survives restart');
    restarted.settleUnsettled('interrupted', 0.5);
    A.eq(restarted.totalUsd(), 0.75, 'manual settlement counts the verified charge once');
  }

{
  let dispatched = false, released = false;
  const wrapped = withPaidCallApproval({ async *stream() { dispatched = true; yield {}; } }, {
    authorize: async () => ({ chargeBound: { verified: true, usd: 1 }, capRemainingUsd: 2,
      isValid: () => true, release() { released = true; } }),
    spentUsd: () => 0
  });
  let code;
  try { for await (const event of wrapped.stream({ model: 'model-a' })) void event; }
  catch (error) { code = error.code; }
  A.eq(code, 'paid_call_blocked', 'missing durable reconciliation blocks dispatch');
  A.eq(dispatched, false, 'no provider request is made without durable reconciliation');
  A.eq(released, true, 'the unused reservation is released');
}

A.report('paid-call-approval');
}
run().catch(error => {
  console.error(error && error.stack ? error.stack : error);
  process.exitCode = 1;
});
