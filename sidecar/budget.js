/* sidecar/budget.js — cross-run spend governance over the ledger. Enforces calendar day, week, and month ceilings,
   plus a GLOBAL pool shared across every agent/subagent. (The per-RUN ceiling stays the loop's own maxCostUsd hard stop;
   this layer owns the cross-run scopes, which need the persisted ledger to evaluate.)

   Two parts:
   • evaluate(caps, totals, overrides?) -> pure decision. Given the effective spend per scope and the
     base caps (+ session overrides from one-click "resume"), reports which scope (if any) is at/over
     cap and which are in the warn band. No state, no clock, no emit — trivially testable.
   • makeBudget({ caps, ledger, clock, dayMs?, warnFrac? }) -> the stateful governor the host wires in:
     tracks in-flight (live) run spend, emits `budget.threshold` once per (scope, level) crossing,
     applies session-scoped resume overrides, and answers check()/status(). An optional
     resumeGuard can veto extra headroom, which lets managed-credit hosts fail closed before
     budget.resume can continue an exhausted paid path.

   Hitting a cap ends the current run with reason 'budget' and emits a threshold; only an explicit Commander
   resume bumps that scope's override for the session. Any cap may be null/Infinity = ungoverned. */
'use strict';
(function (root, factory) {
  const api = factory();
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else { (root.SK = root.SK || {}).budget = api; }
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';

  const DAY_MS = 24 * 60 * 60 * 1000;
  const WARN_FRAC = 0.8;
  // evaluate() priority order, NARROWEST first: a run's own per-agent overage is reported before the
  // shared calendar pools (so a blocked run names the most specific reason it stopped). 'run' stays
  // vestigial here (the per-run ceiling is the loop's own maxCostUsd hard stop; totals never carry it).
  const SCOPES = ['run', 'agent', 'day', 'week', 'month', 'global'];
  function num(v) { return (typeof v === 'number' && isFinite(v)) ? v : 0; }
  function capOf(caps, scope) {
    const c = caps && caps[scope];
    return (typeof c === 'number' && isFinite(c) && c > 0) ? c : null;   // null/0/Infinity/absent = ungoverned
  }

  // PURE: caps/totals/overrides use the same scope keys; overrides add session resume headroom to a base cap.
  // Returns the first scope at/over its effective cap, the per-scope breakdown, and the warn-band scopes.
  function evaluate(caps, totals, overrides) {
    caps = caps || {}; totals = totals || {}; overrides = overrides || {};
    const out = { blocked: null, scopes: {}, warn: [] };
    for (const scope of SCOPES) {
      const base = capOf(caps, scope);
      if (base == null) continue;
      const cap = base + num(overrides[scope]);
      const usd = num(totals[scope]);
      const frac = cap > 0 ? usd / cap : 0;
      out.scopes[scope] = { usd, cap, frac };
      if (frac >= 1) { if (!out.blocked) out.blocked = scope; }
      else if (frac >= WARN_FRAC) out.warn.push(scope);
    }
    return out;
  }

  function makeBudget(opts) {
    opts = opts || {};
    let baseCaps = Object.assign({}, opts.caps || {});
    const ledger = opts.ledger;
    const clock = opts.clock || { now() { return 0; } };
    const dayMs = opts.dayMs || DAY_MS;
    const warnFrac = (typeof opts.warnFrac === 'number') ? opts.warnFrac : WARN_FRAC;
    const resumeGuard = (typeof opts.resumeGuard === 'function') ? opts.resumeGuard : null;
    /* A caller may mark default scopes soft, but the finance ceilings are supplied as strict scopes. Unknown
       spend history therefore refuses paid dispatch instead of being treated as zero. */
    const strictScope = (typeof opts.strictScope === 'function') ? opts.strictScope : () => true;

    const overrides = { run: 0, agent: 0, day: 0, week: 0, month: 0, global: 0 };
    const live = new Map();          // runId -> $ spent so far this run (in-flight, not yet in the ledger)
    const liveAgentOf = new Map();   // runId -> agentId, so per-agent live spend can be summed (the 'agent' scope)
    const paidReservations = new Map(); // reservationId -> bounded paid-call charge held until dispatch settles
    const runTrees = new Map();       // lead runId -> live/completed lead + delegated-worker spend
    const emitted = new Set();       // `${runId}:${scope}:${level}` already announced — de-dup PER RUN so each run's
                                     // own bus sees the crossing that affects it (cleared per run in clearLive).

    function accounting() {
      return ledger && typeof ledger.health === 'function' ? ledger.health() : { complete: true, durable: true };
    }
    function unknown() { const h = accounting(); return !h.complete || !h.durable; }
    // WHY history is unknown, so a refusal names the fix that works: 'write' (a restart replays the journaled
    // settlement), 'unsettled' (an interrupted run's charge — settle it in SPENDING LIMITS; a restart changes
    // nothing), or 'read' (the spend record itself could not be read).
    function unknownCause() {
      const h = accounting();
      return h.writeError ? 'write' : (h.readError === 'UNSETTLED_SPEND' ? 'unsettled' : 'read');
    }
    function sumLive() { let t = 0; for (const v of live.values()) t += num(v); return t; }
    // live $ for ONE agent: sum the in-flight runs whose runId maps to that agentId (the calling run included).
    function sumLiveForAgent(agentId) {
      let t = 0;
      for (const [rid, usd] of live) if (liveAgentOf.get(rid) === agentId) t += num(usd);
      return t;
    }
    function reservedFor(scope, runId, agentId) {
      let total = 0;
      for (const reservation of paidReservations.values()) {
        if (scope === 'run' && reservation.runId === String(runId)) total += reservation.usd;
        else if (scope === 'agent' && reservation.agentId === String(agentId)) total += reservation.usd;
        else if (['day', 'week', 'month', 'global'].includes(scope)) total += reservation.usd;
      }
      return total;
    }
    function noteLive(runId, usd) { if (runId != null) live.set(String(runId), num(usd)); }
    function clearLive(runId) {
      if (runId == null) return;
      const rk = String(runId);
      live.delete(rk);
      liveAgentOf.delete(rk);
      for (const k of emitted) if (k.indexOf(rk + ':') === 0) emitted.delete(k);   // forget this run's announced crossings
    }

    function startTreeRun(treeId, runId, capUsd, capIsBalance) {
      const tree = String(treeId || ''), run = String(runId || '');
      if (!tree || tree !== run || typeof capUsd !== 'number' || Number.isNaN(capUsd) || capUsd < 0 || runTrees.has(tree)) return false;
      runTrees.set(tree, { capUsd, capIsBalance: capIsBalance === true, rootFinished: false, runs: new Map([[run, { usd: 0, active: true, unknown: false }]]) });
      return true;
    }
    function registerTreeRun(treeId, runId) {
      const tree = runTrees.get(String(treeId || ''));
      const run = String(runId || '');
      if (!tree || !run || tree.runs.has(run) || tree.rootFinished) return false;
      tree.runs.set(run, { usd: 0, active: true, unknown: false });
      return true;
    }
    function checkTreeRun(treeId, runId, spentUsd) {
      const tree = runTrees.get(String(treeId || ''));
      const run = tree && tree.runs.get(String(runId || ''));
      if (!tree || !run || !run.active) return { unknown: true, code: 'aggregate_budget_unavailable' };
      for (const member of tree.runs.values()) {
        if (member.unknown) return { unknown: true, code: 'aggregate_budget_unavailable' };
      }
      run.usd = num(spentUsd);
      let usd = 0;
      for (const member of tree.runs.values()) usd += num(member.usd);
      return usd >= tree.capUsd
        ? { scope: 'run', usd, cap: tree.capUsd, aggregate: true, capIsBalance: tree.capIsBalance } : null;
    }
    function finishTreeRun(treeId, runId, spentUsd, isRoot) {
      const id = String(treeId || ''), tree = runTrees.get(id);
      const run = tree && tree.runs.get(String(runId || ''));
      if (!tree || !run || !run.active) return false;
      run.unknown = typeof spentUsd !== 'number' || !isFinite(spentUsd) || spentUsd < 0;
      run.usd = run.unknown ? 0 : spentUsd;
      run.active = false;
      if (isRoot === true) tree.rootFinished = true;
      // A background worker may outlive its lead; keep the shared ceiling until both the lead and every worker finish.
      if (tree.rootFinished && Array.from(tree.runs.values()).every(member => !member.active)) runTrees.delete(id);
      return true;
    }

    // cross-run $ for each governed scope. liveTotal already includes the calling run (noteLive ran first),
    // and the ledger holds only FINISHED runs, so completed + all-live double-counts nothing. When agentId is
    // given, also report the per-agent total (this agent's finished ledger spend + its own in-flight runs).
    function totals(now, agentId) {
      const liveTotal = sumLive();
      const t = {
        day: (ledger ? ledger.usdForDay(now) : 0) + liveTotal,
        week: (ledger && typeof ledger.usdForWeek === 'function' ? ledger.usdForWeek(now) : 0) + liveTotal,
        month: (ledger && typeof ledger.usdForMonth === 'function' ? ledger.usdForMonth(now) : 0) + liveTotal,
        global: (ledger ? ledger.totalUsd() : 0) + liveTotal
      };
      // per-agent total ONLY when that scope is governed — avoids per-agent work (and a usdForAgent dependency)
      // for every run when no per-agent cap is set; fail-open if the ledger predates usdForAgent.
      if (capOf(baseCaps, 'agent') != null && agentId != null && String(agentId) !== '') {
        const aid = String(agentId);
        const recorded = (ledger && typeof ledger.usdForAgent === 'function') ? ledger.usdForAgent(aid) : 0;
        t.agent = recorded + sumLiveForAgent(aid);
      }
      return t;
    }

    // Consulted by the loop's guards each turn BEFORE any paid call. Records this run's live spend, emits any
    // fresh warn/cap crossings via the per-run `emit`, and returns null to proceed or { scope, usd, cap } to stop.
    // receiptMeta (optional, object or getter) rides into the dispatch receipt — see ledger.beginRun.
    function check(runId, agentId, spentThisRun, now, emit, receiptMeta) {
      now = num(now) || clock.now();
      noteLive(runId, spentThisRun);
      if (runId != null && agentId != null && String(agentId) !== '') liveAgentOf.set(String(runId), String(agentId));
      const governed = ['agent', 'day', 'week', 'month', 'global'].find(scope => capOf(baseCaps, scope) != null);
      let strict = null;
      try { strict = ['agent', 'day', 'week', 'month', 'global'].find(scope => capOf(baseCaps, scope) != null && strictScope(scope)) || null; }
      catch (_) { strict = governed; }   // a broken classifier fails CLOSED: every governed scope counts as strict
      const softOnly = !!governed && !strict;
      if (governed && unknown()) {
        if (!softOnly) return { scope: strict, unknown: true, code: 'spend_history_unavailable', cause: unknownCause() };
        // SOFT-only: record the dispatch receipt as usual, then proceed; the rail resumes once history is known.
        if (runId != null && ledger && typeof ledger.beginRun === 'function') ledger.beginRun(runId, agentId, receiptMeta);
        return null;
      }
      const t = totals(now, agentId);
      const ev = evaluate(baseCaps, t, overrides);
      if (emit) {
        for (const scope of SCOPES) {
          const s = ev.scopes[scope];
          if (!s) continue;
          const level = s.frac >= 1 ? 'cap' : (s.frac >= warnFrac ? 'warn' : null);
          if (!level) continue;
          const key = (runId == null ? '' : String(runId)) + ':' + scope + ':' + level;   // per-run de-dup
          if (emitted.has(key)) continue;
          emitted.add(key);
          const payload = { scope, usd: s.usd, cap: s.cap };
          if (scope === 'agent' && agentId != null && String(agentId) !== '') payload.agentId = String(agentId);
          try { emit('budget.threshold', payload); } catch (_) {}
        }
      }
      if (ev.blocked) { const s = ev.scopes[ev.blocked]; return { scope: ev.blocked, usd: s.usd, cap: s.cap }; }
      if (runId != null && ledger && typeof ledger.beginRun === 'function' && !ledger.beginRun(runId, agentId, receiptMeta)) {
        if (!softOnly) return { unknown: true, code: 'spend_history_unavailable', cause: unknownCause() };
      }
      return null;
    }

    // one-click resume: grant another `amount` (default = the scope's base cap) of headroom for the rest of the
    // session, and let that scope warn again. Returns the new effective cap (or null if the scope is ungoverned).
    function resume(scope, amount, meta) {
      if (unknown()) return null;
      if (SCOPES.indexOf(scope) < 0) return null;
      const base = capOf(baseCaps, scope);
      if (base == null) return null;
      const inc = (typeof amount === 'number' && isFinite(amount) && amount > 0) ? amount : base;
      const currentCap = base + num(overrides[scope]);
      const nextCap = currentCap + inc;
      if (resumeGuard) {
        let allowed = false;
        try {
          allowed = resumeGuard({
            scope, amount: inc, baseCap: base, currentCap, nextCap,
            status: status(clock.now()), meta: meta || {}
          });
        } catch (_) {
          allowed = false;
        }
        if (allowed === false || (allowed && allowed.ok === false)) return null;
      }
      overrides[scope] += inc;
      for (const k of emitted) if (k.endsWith(':' + scope + ':warn') || k.endsWith(':' + scope + ':cap')) emitted.delete(k);   // let every run re-warn
      return base + overrides[scope];
    }

    function setCaps(caps) { baseCaps = Object.assign({}, caps || {}); emitted.clear(); }

    function remainingPaidUsd(runId, agentId, spentThisRun, now, runCapUsd) {
      now = num(now) || clock.now();
      if (unknown()) return null;
      const t = totals(now, agentId);
      let remaining = Infinity, governed = false;
      const runCap = capOf({ run: runCapUsd }, 'run');
      if (runCap != null) {
        governed = true;
        remaining = Math.min(remaining, runCap - num(spentThisRun) - reservedFor('run', runId, agentId));
      }
      for (const scope of ['agent', 'day', 'week', 'month', 'global']) {
        const cap = capOf(baseCaps, scope);
        if (cap == null) continue;
        governed = true;
        const effective = cap + num(overrides[scope]);
        remaining = Math.min(remaining, effective - num(t[scope]) - reservedFor(scope, runId, agentId));
      }
      return governed ? Math.max(0, remaining) : null;
    }

    function reservePaidCall(runId, agentId, spentThisRun, now, maxChargeUsd, reservationId, runCapUsd) {
      const id = String(reservationId || '');
      const amount = Number(maxChargeUsd);
      if (!id || id.length > 80 || paidReservations.has(id) || !Number.isFinite(amount) || amount <= 0) {
        return { ok: false, error: 'paid-call reservation is invalid or duplicated' };
      }
      const available = remainingPaidUsd(runId, agentId, spentThisRun, now, runCapUsd);
      if (!Number.isFinite(available) || amount > available) {
        return { ok: false, error: 'guaranteed charge does not fit within known remaining approved caps' };
      }
      const reservation = { runId: String(runId || ''), agentId: String(agentId || ''), usd: amount };
      paidReservations.set(id, reservation);
      let released = false;
      return {
        ok: true,
        release() {
          if (released) return;
          released = true;
          paidReservations.delete(id);
        }
      };
    }

    function status(now, agentId) {
      now = num(now) || clock.now();
      const t = totals(now, agentId);
      const mk = scope => {
        const base = capOf(baseCaps, scope);
        if (base == null) return null;
        const usd = unknown() ? null : num(t[scope]);
        const reserved = reservedFor(scope, null, agentId);
        return { usd, cap: base + num(overrides[scope]), base, reserved };
      };
      return {
        caps: Object.assign({}, baseCaps), overrides: Object.assign({}, overrides), live: sumLive(),
        day: mk('day'), week: mk('week'), month: mk('month'), global: mk('global'),
        agent: agentId == null ? null : mk('agent'),
        accounting: accounting()
      };
    }

    return {
      check, resume, noteLive, clearLive, setCaps, status, remainingPaidUsd, reservePaidCall,
      startTreeRun, registerTreeRun, checkTreeRun, finishTreeRun,
      caps() { return Object.assign({}, baseCaps); }
    };
  }

  return { evaluate, makeBudget, WARN_FRAC };
});
