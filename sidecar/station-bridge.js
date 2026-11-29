'use strict';

/* sidecar/station-bridge.js — ask the live station page to DO a station thing, and wait for its answer.
 *
 * WHY THIS EXISTS: sessions and crew are FRONTEND state. `App.openWorkstream`, `App.summonAgent`,
 * `App.selectAgent` and the workstream list all live in the page and persist through agent.save.json, while
 * agent TOOLS run here in the sidecar. So a tool that wants to open a session cannot just call a function —
 * it has to ask the page. This is that request/response channel, over the SSE hub the page already listens to.
 *
 * ⛔ THE HONESTY RULE THAT SHAPES THE WHOLE FILE: a headless run — cron, Night Shift, a channel message with
 * nobody looking at the station — has NO page attached. Every verb must then FAIL, visibly, with a reason. The
 * failure mode this design exists to prevent is a tool cheerfully reporting "opened a new session" into a
 * transcript when nothing happened, which is exactly the class of lie this product forbids. Silence times out;
 * it never resolves as success.
 *
 * Shape: emit `station.command` { id, verb, args } on the bus → the page runs it and POSTs the outcome to
 * /api/station/ack → we resolve the matching id. One in-flight map, one timeout, no retries (a retried
 * side-effect is a duplicated session).
 */

const DEFAULT_TIMEOUT_MS = 6000;

function makeStationBridge(opts) {
  opts = opts || {};
  const emit = opts.emit || (() => {});
  const timeoutMs = Number(opts.timeoutMs) || DEFAULT_TIMEOUT_MS;
  // Injected so tests can drive ids without guessing. No clock here on purpose: nothing in this file needs
  // wall time, and a literal Date.now() would make the module non-deterministic for no benefit.
  const newId = opts.newId || (() => require('node:crypto').randomUUID());
  const newClaimToken = opts.newClaimToken || (() => require('node:crypto').randomUUID());
  const setTimer = opts.setTimeout || setTimeout;
  const clearTimer = opts.clearTimeout || clearTimeout;

  const pending = new Map();   // id -> { resolve, timer, verb, at }

  /* Ask the page to run a verb. Resolves { ok:true, result } or { ok:false, error } — NEVER throws and never
     hangs: an unattended station resolves ok:false once the timeout lapses. */
  function request(verb, args, options) {
    const id = String(newId());
    const claim = options && options.claim;
    const signal = options && options.signal;
    return new Promise(resolve => {
      if (signal && signal.aborted) {
        return resolve({ ok: false, error: 'station command cancelled before dispatch', verb });
      }
      const onAbort = () => {
        const entry = pending.get(id);
        if (entry && !entry.claimed) settle({ ok: false, error: 'station command cancelled before execution', verb });
      };
      const settle = out => {
        const entry = pending.get(id);
        if (!entry) return;                 // already settled — a late ack for a timed-out command is dropped
        pending.delete(id);
        try { clearTimer(entry.timer); } catch (_) {}
        if (signal) signal.removeEventListener('abort', onAbort);
        resolve(out);
      };
      const timer = setTimer(() => {
        const entry = pending.get(id);
        settle(entry && entry.claimed
          ? { ok: false, error: 'station command was claimed but its outcome is unknown; inspect state before retrying', verb }
          : { ok: false, error: 'no station page answered — open StarNet to run station commands', verb, unattended: true });
      }, timeoutMs);
      // unref so a pending command can never hold the process open at shutdown
      try { if (timer && typeof timer.unref === 'function') timer.unref(); } catch (_) {}
      pending.set(id, { resolve: settle, timer, verb, args: args || {}, claim, claimed: false });
      if (signal) signal.addEventListener('abort', onAbort, { once: true });
      try {
        emit('station.command', { id, verb, args: claim ? {} : (args || {}) });
      } catch (e) {
        settle({ ok: false, error: 'could not reach the station page: ' + ((e && e.message) || e), verb });
      }
    });
  }

  /* The page reporting back. Returns whether the id was still in flight, so the route can answer honestly
     rather than pretending an unknown ack mattered. */
  function ack(id, outcome) {
    const entry = pending.get(String(id || ''));
    const out = outcome && typeof outcome === 'object' ? outcome : {};
    if (!entry || (entry.claim && (!entry.claimed || out.claimToken !== entry.claimToken))) return false;
    entry.resolve(out.ok
      ? { ok: true, result: out.result === undefined ? null : out.result, verb: entry.verb }
      : { ok: false, error: String(out.error || 'the station refused the command'), verb: entry.verb });
    return true;
  }

  function claim(id) {
    const entry = pending.get(String(id || ''));
    if (!entry || typeof entry.claim !== 'function' || entry.claimed) return null;
    let allowed = false;
    try { allowed = entry.claim() === true; } catch (_) { allowed = false; }
    if (!allowed) {
      entry.resolve({ ok: false, error: 'station command authorization was revoked before execution', verb: entry.verb });
      return null;
    }
    try { entry.claimToken = String(newClaimToken()); } catch (_) { entry.claimToken = ''; }
    if (!entry.claimToken) {
      entry.resolve({ ok: false, error: 'could not authenticate the station command claim', verb: entry.verb });
      return null;
    }
    entry.claimed = true;
    return { verb: entry.verb, args: entry.args, claimToken: entry.claimToken };
  }

  function inFlight() { return pending.size; }

  return { request, ack, claim, inFlight };
}

module.exports = { makeStationBridge, DEFAULT_TIMEOUT_MS };
