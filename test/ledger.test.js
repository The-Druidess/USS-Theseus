/* node test/ledger.test.js — the append-only spend ledger, fed an in-memory io + a controllable clock
   (zero disk). Asserts: record stamps ts + persists, totals/calendar-period/per-run/per-agent queries, a
   prior log is loaded on construction, and corrupt io degrades to empty (never throws into a run). */
'use strict';
const A = require('./_assert.js');
const { makeLedger } = require('../sidecar/ledger.js');

// a fake io with an inspectable backing array + a clock we step by hand
function fakeIo(seed) { const rows = (seed || []).slice(); return { rows, readAll() { return rows.slice(); }, append(e) { rows.push(e); } }; }
let t = 1_000_000;
const clock = { now: () => t };

// ---- record stamps ts, persists through io, returns the entry ----
{
  const io = fakeIo();
  const L = makeLedger({ io, clock });
  const e = L.record({ runId: 'r1', agentId: 'a', turns: 3, usd: 0.5, tokens: 1200 });
  A.eq(e.ts, t, 'record stamps the injected clock time');
  A.eq(e.usd, 0.5, 'usd preserved');
  A.eq(e.model, '(unknown)', 'missing model records explicit unknown');
  A.eq(e.unmetered, false, 'metered by default');
  A.eq(io.rows.length, 1, 'entry persisted through io.append');
  A.eq(L.count(), 1, 'count reflects the recorded run');
  A.eq(io.rows[0].runId, 'r1', 'persisted entry carries the runId');
}

// ---- an explicit ts wins over the clock; missing/garbage fields coerce to safe zeros/strings ----
{
  const L = makeLedger({ io: fakeIo(), clock });
  A.eq(L.record({ runId: 'r', usd: 1, ts: 42 }).ts, 42, 'explicit ts is honored');
  const z = L.record({});
  A.eq([z.runId, z.agentId, z.turns, z.usd, z.tokens], ['', '', 0, 0, 0], 'absent fields coerce to safe defaults');
  A.eq(z.model, '(unknown)', 'absent model coerces to explicit unknown');
  A.eq(z.ts, t, 'absent ts falls back to the clock');
}

// ---- model + unmetered are persisted on spend rows ----
{
  const io = fakeIo();
  const L = makeLedger({ io, clock });
  const e = L.record({ runId: 'codex-run', agentId: 'a', usd: 0, tokens: 900000, model: '  gpt-5.3-codex  ', unmetered: true });
  A.eq(e.model, 'gpt-5.3-codex', 'model is trimmed and recorded');
  A.eq(e.unmetered, true, 'unmetered flag recorded');
  A.eq(io.rows[0].model, 'gpt-5.3-codex', 'persisted row carries model');
  A.eq(L.all()[0].unmetered, true, 'all() surfaces unmetered');
}

// ---- totals + scoped queries ----
{
  const L = makeLedger({ io: fakeIo(), clock });
  L.record({ runId: 'r1', agentId: 'alice', usd: 1.0, ts: t });
  L.record({ runId: 'r2', agentId: 'bob', usd: 2.0, ts: t });
  L.record({ runId: 'r1', agentId: 'alice', usd: 0.5, ts: t });   // same run, second turn-batch
  A.ok(Math.abs(L.totalUsd() - 3.5) < 1e-9, 'totalUsd sums every entry');
  A.ok(Math.abs(L.usdForRun('r1') - 1.5) < 1e-9, 'usdForRun sums one run across entries');
  A.ok(Math.abs(L.usdForAgent('alice') - 1.5) < 1e-9, 'usdForAgent sums one agent');
  A.ok(Math.abs(L.usdForAgent('bob') - 2.0) < 1e-9, 'usdForAgent isolates agents');
  A.eq(L.usdForRun('nope'), 0, 'unknown run -> 0');
}

// ---- calendar caps use America/Phoenix day, Monday-start week, and month boundaries ----
{
  const beforeNov = Date.parse('2026-11-01T06:59:59Z'); // Oct 31, 23:59:59 in Phoenix
  const novStart = Date.parse('2026-11-01T07:00:00Z');   // Nov 1, 00:00:00 in Phoenix
  const L = makeLedger({ io: fakeIo(), clock: { now: () => beforeNov } });
  L.record({ runId: 'prior-day', usd: 5, ts: Date.parse('2026-10-31T06:59:59Z') });
  L.record({ runId: 'october-start', usd: 2, ts: Date.parse('2026-10-31T07:00:00Z') });
  L.record({ runId: 'october-end', usd: 3, ts: beforeNov });
  L.record({ runId: 'november', usd: 7, ts: novStart });
  L.record({ runId: 'future-november', usd: 11, ts: beforeNov + 1000 });
  A.eq(L.usdForDay(), 5, 'day total uses the Phoenix calendar date, not a trailing 24-hour window');
  A.eq(L.usdForWeek(), 10, 'week total uses the Monday-start Phoenix calendar week and excludes future rows');
  A.eq(L.usdForMonth(), 10, 'month total uses the Phoenix calendar month');
  const saturdayMorning = Date.parse('2026-10-31T08:00:00Z');
  A.eq(L.usdForDay(saturdayMorning), 2, 'day total excludes later entries from the same calendar day');
  A.eq(L.usdForWeek(saturdayMorning), 7, 'week total excludes later entries from the same calendar week');
  A.eq(L.usdForDay(novStart), 18, 'all November entries count at the November boundary');
  A.eq(L.usdForWeek(novStart), 28, 'Sunday and Monday remain in the same Monday-start week');
  A.eq(L.usdForMonth(novStart), 18, 'month boundary advances at Phoenix midnight');
  A.ok(Math.abs(L.totalUsd() - 28) < 1e-9, 'totalUsd ignores calendar period filters');
  t = 1_000_000;
}

// ---- a prior on-disk log is loaded on construction ----
{
  const io = fakeIo([{ runId: 'pre', agentId: 'a', turns: 1, usd: 4, tokens: 10, ts: 5 }]);
  const L = makeLedger({ io, clock });
  A.eq(L.count(), 1, 'pre-existing rows loaded');
  A.eq(L.totalUsd(), 4, 'pre-existing spend counted');
  A.eq(L.usdForRun('pre'), 4, 'pre-existing run queryable');
}

// ---- corrupt io degrades to empty; a failing append never throws into the run ----
{
  const bad = { readAll() { throw new Error('disk gone'); }, append() { throw new Error('disk gone'); } };
  let L;
  A.notThrows(() => { L = makeLedger({ io: bad, clock }); }, 'construction tolerates a throwing readAll');
  A.eq(L.count(), 0, 'corrupt readAll -> empty ledger');
  A.notThrows(() => L.record({ runId: 'r', usd: 1 }), 'a throwing append does not crash record');
  A.eq(L.count(), 1, 'the RAM mirror still answers after an append failure');
  A.eq(L.totalUsd(), 1, 'in-memory total holds even when persistence failed');
}

// ---- strict record is available for paid-credit paths that must fail closed on durable append failure ----
{
  const bad = { readAll() { return []; }, append() { throw new Error('disk gone'); } };
  const L = makeLedger({ io: bad, clock });
  A.throws(() => L.recordStrict({ runId: 'r', usd: 1 }), 'recordStrict throws on append failure');
  A.eq(L.count(), 0, 'recordStrict does not update the RAM mirror when append fails');
  A.eq(L.health().durable, false, 'a failed strict append marks accounting unhealthy');

  const io = fakeIo();
  const ok = makeLedger({ io, clock });
  const e = ok.recordStrict({ runId: 'strict', agentId: 'a', usd: 2 });
  A.eq(e.runId, 'strict', 'recordStrict returns the persisted entry');
  A.eq(ok.count(), 1, 'recordStrict updates the RAM mirror after append succeeds');
  A.eq(io.rows.length, 1, 'recordStrict persists through io.append');
}

// An ambiguous dispatch remains uncertain immediately and after restart until an explicit settlement.
{
  const missing = makeLedger({ io: fakeIo(), clock });
  A.eq(missing.beginRunStrict('paid', 'a'), false, 'strict dispatch requires a durable receipt writer');
  const receipts = new Map(), rows = [];
  const io = { readAll: () => rows.slice(), beginRun: receipt => receipts.set(receipt.runId, receipt),
    append: entry => rows.push(entry), finishRun: entry => receipts.delete(entry.runId) };
  const L = makeLedger({ io, clock });
  A.eq(L.beginRunStrict('paid', 'a'), true, 'strict dispatch persists a new receipt');
  A.eq(L.beginRunStrict('paid', 'a'), false, 'an active receipt cannot authorize a second call');
  L.recordStrict({ runId: 'paid', usd: 0 });
  A.eq(L.beginRunStrict('paid', 'a'), false, 'a settled receipt identifier cannot be reused');
}

{
  const receipts = new Map(), rows = [];
  const io = {
    readAll: () => rows.slice(),
    unsettled: () => [...receipts.values()],
    beginRun: receipt => receipts.set(receipt.runId, { ...receipt }),
    append: entry => rows.push(entry),
    finishRun: entry => receipts.delete(entry.runId)
  };
  const L = makeLedger({ io, clock });
  A.throws(() => L.markRunUnsettled('missing'), 'uncertainty requires a durable dispatch receipt');
  A.eq(L.beginRun('uncertain', 'a', { provider: 'provider', model: 'model', runCapUsd: 1 }), true);
  L.markRunUnsettled('uncertain');
  A.eq(L.health().complete, false, 'unknown spend immediately makes accounting incomplete');
  A.eq(L.pendingRuns(), 0, 'an uncertain dispatch no longer appears as an active run');
  A.eq(L.beginRun('uncertain', 'a'), false, 'the same uncertain run cannot dispatch again');
  A.throws(() => L.record({ runId: 'uncertain', usd: 0 }), 'normal run finalization cannot erase uncertainty');
  A.throws(() => L.recordStrict({ runId: 'uncertain', usd: 0 }), 'strict booking cannot erase uncertainty');
  const restarted = makeLedger({ io, clock });
  A.eq(restarted.health().readError, 'UNSETTLED_SPEND', 'the receipt survives restart as unknown spend');
  restarted.settleUnsettled('uncertain', 0.42, 'entered');
  A.eq(restarted.health().complete, true, 'explicit settlement restores complete accounting');
  A.eq(restarted.totalUsd(), 0.42, 'the manually verified charge is booked once');
  A.eq(receipts.size, 0, 'settlement removes the durable dispatch receipt');
}
{
  const receipts = new Map();
  const io = { readAll: () => [], unsettled: () => [...receipts.values()],
    beginRun: receipt => receipts.set(receipt.runId, receipt), append() { throw new Error('partial journal'); } };
  const L = makeLedger({ io, clock });
  L.beginRun('failed-booking', 'a');
  A.throws(() => L.recordStrict({ runId: 'failed-booking', usd: 0.1 }), 'failed booking is surfaced');
  L.markRunUnsettled('failed-booking');
  A.throws(() => L.settleUnsettled('failed-booking', 0.1), 'manual settlement waits for recovery of a possibly journaled booking');
  A.eq(receipts.size, 1, 'failed booking retains its dispatch receipt');
}

/* ---- UNMETERED rows are excluded from the metered USD aggregates ------------------------------
   The flag was stamped at record time and had zero readers here, so one run read two different amounts:
   /api/insights said $0.00 "subscription / unmetered" while /api/budget's spentToday + lifetime and the
   budget governor's day/global pools counted the full provider-reported figure — and that phantom spend then
   blocked a later REAL run with reason 'budget'. The run is still counted; only the dollars are not. */
{
  const io2 = { rows: [], readAll: () => io2.rows.slice(), append: (e) => io2.rows.push(e) };
  const L = makeLedger({ io: io2, clock: { now: () => 5000 } });
  L.record({ runId: 'r-sub', agentId: 'hero', usd: 0.42, tokens: 42000, model: 'grok-4', unmetered: true, ts: 5000 });
  L.record({ runId: 'r-byok', agentId: 'hero', usd: 0.10, tokens: 1000, model: 'gpt', ts: 5000 });
  A.eq(L.totalUsd(), 0.10, 'totalUsd counts only metered dollars');
  A.eq(L.usdForDay(5000), 0.10, 'usdForDay too — this is what the day cap reads');
  A.eq(L.usdSince(0), 0.10, 'and usdSince');
  A.eq(L.usdForAgent('hero'), 0.10, 'and the per-agent fold');
  A.eq(L.usdForRun('r-sub'), 0, 'a subscription run contributes no metered spend');
  A.eq(L.usdForRun('r-byok'), 0.10, 'a BYOK run still does');
  A.eq(L.count(), 2, 'BOTH runs are still counted — the work happened');
  A.eq(L.all().length, 2, 'and both rows are still readable');
  A.eq(L.all().find(r => r.runId === 'r-sub').unmetered, true, 'the flag survives the round-trip');
  A.eq(L.reportedUsd(), 0.52, 'reportedUsd still exposes what the provider claimed, for a surface that wants it');
  A.eq(L.reportedUsdForRun('r-sub'), 0.42, 'per-run too');
}

/* ---- ...and the budget governor therefore cannot be blocked by subscription dollars ---- */
{
  const io3 = { rows: [], readAll: () => io3.rows.slice(), append: (e) => io3.rows.push(e) };
  const L = makeLedger({ io: io3, clock: { now: () => 5000 } });
  L.record({ runId: 'r-sub', agentId: 'hero', usd: 0.42, tokens: 42000, model: 'grok-4', unmetered: true, ts: 5000 });
  const { makeBudget } = require('../sidecar/budget.js');
  const B = makeBudget({ caps: { day: 0.30 }, ledger: L, clock: { now: () => 5000 } });
  const v = B.check ? B.check() : null;
  A.ok(!v || v.ok !== false, 'a day cap of $0.30 is NOT tripped by $0.42 of subscription spend');
}

A.report('ledger.test');
