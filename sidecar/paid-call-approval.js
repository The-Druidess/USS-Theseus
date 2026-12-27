'use strict';

function blocked(reason) {
  const error = new Error('Paid call blocked: ' + reason + '. No provider request was sent.');
  error.code = 'paid_call_blocked';
  return error;
}

function reportedCostUsd(usage) {
  if (!usage) return null;
  const isTicks = usage.cost == null;
  const value = isTicks ? usage.cost_in_usd_ticks : usage.cost;
  if (!(typeof value === 'number' || (typeof value === 'string' && value.trim() !== ''))
      || !Number.isFinite(Number(value)) || Number(value) < 0) return null;
  return Number(value) / (isTicks ? 1e10 : 1);
}

function conservativeCatalogChargeBound(provider, request) {
  if (!provider || typeof provider.contextLimit !== 'function' || typeof provider.priceOf !== 'function'
      || !request || typeof request.model !== 'string' || !request.model) {
    return { verified: false, reason: 'provider context or catalog pricing is unavailable' };
  }
  try {
    const context = provider.contextLimit(request.model);
    const price = provider.priceOf(request.model);
    if (!Number.isSafeInteger(context) || context <= 0 || !price || typeof price !== 'object') {
      return { verified: false, reason: 'model context or catalog pricing is unknown' };
    }
    const inputRate = price.in != null ? price.in : price.prompt;
    const outputRate = price.out != null ? price.out : price.completion;
    if (!Number.isFinite(inputRate) || inputRate < 0 || !Number.isFinite(outputRate) || outputRate < 0
        || inputRate + outputRate <= 0) {
      return { verified: false, reason: 'catalog pricing is invalid or has no positive rate' };
    }
    let cacheMultiplier = 1;
    if (price.cache != null) {
      if (!price.cache || !Number.isFinite(price.cache.read) || price.cache.read < 0
          || !Number.isFinite(price.cache.write) || price.cache.write < 0) {
        return { verified: false, reason: 'catalog cache pricing is invalid' };
      }
      cacheMultiplier = Math.max(1, price.cache.read, price.cache.write);
    }
    const upperBound = (context * inputRate * cacheMultiplier + context * outputRate) / 1e6;
    if (!Number.isFinite(upperBound) || upperBound <= 0) {
      return { verified: false, reason: 'catalog charge bound is not finite and positive' };
    }
    return {
      verified: false,
      estimateUsd: Math.ceil(upperBound * 1e6) / 1e6,
      source: 'context-and-catalog-estimate',
      reason: 'catalog pricing and context limits do not guarantee the provider charge'
    };
  } catch (error) {
    return { verified: false, reason: 'provider quote failed: ' + error.message };
  }
}

function withPaidCallApproval(provider, options) {
  const o = options || {};
  const initialProvider = typeof provider === 'function' ? provider() : provider;
  return Object.assign({}, initialProvider, {
    usesDurablePaidCallReceipts: () => !!((!o.shouldEnforce || o.shouldEnforce())
      && !(o.isUnmetered && o.isUnmetered())),
    stream: request => (async function* () {
      const activeProvider = typeof provider === 'function' ? provider() : provider;
      if ((o.shouldEnforce && !o.shouldEnforce()) || (o.isUnmetered && o.isUnmetered())) {
        yield* activeProvider.stream(request);
        return;
      }
      const approval = await o.authorize({
        provider: activeProvider, request, model: request.model,
        spentUsd: o.spentUsd(), runCapUsd: o.runCapUsd, signal: request.signal
      });
      if (!approval || typeof approval.release !== 'function' || typeof approval.isValid !== 'function'
          || !approval.chargeBound || approval.chargeBound.verified !== true
          || !Number.isFinite(approval.chargeBound.usd) || approval.chargeBound.usd <= 0
          || !Number.isFinite(approval.capRemainingUsd)
          || approval.capRemainingUsd < approval.chargeBound.usd) {
        if (approval && typeof approval.release === 'function') approval.release();
        throw blocked('a verified charge bound, approved cap headroom, reservation, or one-use Q approval is missing');
      }
      const authorizedRequest = Object.assign({}, request, {
        financeChargeBound: approval.chargeBound,
        financeCapRemainingUsd: approval.capRemainingUsd,
        financeQApproval: { valid: true, requestId: approval.requestId },
        preStreamRetries: 0
      });
      if (!approval.isValid() || (request.signal && request.signal.aborted)) {
        approval.release();
        throw blocked('Q approval was no longer valid before dispatch');
      }
      if (typeof o.onDispatch !== 'function' || typeof o.onUncertain !== 'function'
          || typeof o.onReconciled !== 'function') {
        approval.release();
        throw blocked('durable spend reconciliation is unavailable');
      }
      let usage = null, truncated = false, dispatchContext;
      let dispatched = false, reconciled = false;
      try {
        dispatchContext = o.onDispatch({ approval, request });
        dispatched = true;
        for await (const event of activeProvider.stream(authorizedRequest)) {
          if (event && event.type === 'usage') usage = event.usage;
          if (event && event.type === 'done' && event.truncated) truncated = true;
          yield event;
        }
        const reportedUsd = reportedCostUsd(usage);
        if (reportedUsd === null || truncated || (request.signal && request.signal.aborted)) {
          throw Object.assign(new Error('Paid call spend is unknown; reconcile the run before further paid work.'), { code: 'spend_unsettled' });
        }
        const cost = typeof o.cost === 'function' ? o.cost() : o.cost;
        const actual = cost.reconcile(usage, request.model);
        if (!actual || actual.providerCost !== true || actual.usd !== reportedUsd) {
          throw Object.assign(new Error('Paid call spend could not be reconciled.'), { code: 'spend_unsettled' });
        }
        o.onReconciled(actual, dispatchContext);
        reconciled = true;
        if (typeof o.onSettled === 'function') o.onSettled(actual, dispatchContext);
      } finally {
        try {
          if (dispatched && !reconciled) o.onUncertain({ approval, request, dispatchContext });
        } finally {
          approval.release();
        }
      }
    })()
  });
}

function usesDurablePaidCallReceipts(provider) {
  return !!(provider && typeof provider.usesDurablePaidCallReceipts === 'function'
    && provider.usesDurablePaidCallReceipts());
}

function makePaidCallApproval({ requestApproval, newId }) {
  const requestQApproval = typeof requestApproval === 'function' ? requestApproval : null;
  const makeId = typeof newId === 'function' ? newId : null;

  async function authorize(request) {
    if (!request || typeof request !== 'object' || Array.isArray(request)
        || typeof request.provider !== 'string' || !request.provider
        || typeof request.model !== 'string' || !request.model
        || typeof request.runId !== 'string' || !request.runId
        || typeof request.agentId !== 'string' || !request.agentId
        || !request.signal || typeof request.signal.aborted !== 'boolean'
        || typeof request.chargeBoundVerified !== 'boolean'
        || request.chargeBoundVerified !== true
        || typeof request.maxChargeUsd !== 'number' || !Number.isFinite(request.maxChargeUsd)
        || request.maxChargeUsd <= 0
        || typeof request.capRemainingUsd !== 'number' || !Number.isFinite(request.capRemainingUsd)
        || request.capRemainingUsd < request.maxChargeUsd
        || typeof request.reserve !== 'function'
        || !requestQApproval || !makeId) {
      throw blocked('a guaranteed charge bound, remaining approved cap, Q approval route, or reservation is unavailable');
    }
    if (request.signal.aborted) throw blocked('the run was cancelled');
    let requestId;
    try { requestId = String(makeId()); }
    catch (error) { throw blocked('a unique approval request could not be created: ' + error.message); }
    if (!/^[A-Za-z0-9_-]{1,80}$/.test(requestId)) throw blocked('the approval request identifier is invalid');

    let reservation;
    try { reservation = request.reserve(request.maxChargeUsd, requestId); }
    catch (error) { throw blocked('the budget reservation failed: ' + error.message); }
    if (!reservation || reservation.ok !== true || typeof reservation.release !== 'function') {
      throw blocked((reservation && reservation.error) || 'the guaranteed charge does not fit within current caps');
    }
    let released = false;
    const release = () => {
      if (released) return;
      released = true;
      reservation.release();
    };

    try {
      if (request.signal.aborted) throw blocked('the run was cancelled');
      if (!requestQApproval) throw blocked('the Q approval route is unavailable');
      const approval = await requestQApproval({
        requestId, provider: request.provider, model: request.model,
        runId: request.runId, agentId: request.agentId,
        maxChargeUsd: request.maxChargeUsd, capRemainingUsd: request.capRemainingUsd,
        signal: request.signal
      });
      if (!approval || approval.decision !== 'approve' || approval.requestId !== requestId) {
        throw blocked('Q did not approve this exact paid call');
      }
      if (typeof approval.isValid !== 'function' || approval.isValid() !== true) {
        throw blocked('Q approval could not be revalidated');
      }
      if (request.signal.aborted) throw blocked('the run was cancelled before dispatch');
      return {
        requestId, maxChargeUsd: request.maxChargeUsd, capRemainingUsd: request.capRemainingUsd, release,
        isValid() {
          if (released || request.signal.aborted || typeof approval.isValid !== 'function') return false;
          try { return approval.isValid() === true; }
          catch (_) { return false; }
        }
      };
    } catch (error) {
      release();
      throw error;
    }
  }

  return { authorize };
}

module.exports = { conservativeCatalogChargeBound, withPaidCallApproval, usesDurablePaidCallReceipts, makePaidCallApproval };
