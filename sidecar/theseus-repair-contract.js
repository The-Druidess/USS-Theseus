'use strict';

const TENTATIVE_LAUNCH_DATE = '2027-08-20';

const APPROVED_ROSTER = Object.freeze({
  q: Object.freeze({ name: 'Q', role: 'The Captain', level: 0 }),
  picard: Object.freeze({ name: 'Jean-Luc Picard', role: 'The Commander', level: 1 }),
  data: Object.freeze({ name: 'Data', role: 'The First Officer', level: 2 }),
  quark: Object.freeze({ name: 'Quark', role: 'Treasurer', level: 2 }),
  worf: Object.freeze({ name: 'Worf', role: 'Chief Security Officer', level: 2 }),
  odo: Object.freeze({ name: 'Odo', role: 'Second Security Officer', level: null, vacant: true }),
  miles: Object.freeze({ name: 'Miles O\u2019Brien', role: 'Chief Engineer', level: 2 }),
  beverly: Object.freeze({ name: 'Beverly Crusher', role: 'Chief Med Officer', level: 3 }),
  doctor: Object.freeze({ name: 'The Doctor', role: 'Second Med Officer', level: null, vacant: true }),
  geordi: Object.freeze({ name: 'Geordi La Forge', role: 'Chief Science Officer', level: 3 }),
  jadzia: Object.freeze({ name: 'Jadzia Dax', role: 'Second Science Officer', level: null, vacant: true }),
  kira: Object.freeze({ name: 'Kira Nyres', role: 'Chief Ops Officer', level: 3 }),
  seven: Object.freeze({ name: 'Seven', role: 'Chief Comm Officer', level: 3 }),
  tom: Object.freeze({ name: 'Tom Paris', role: 'Chief Helm Officer', level: 3 }),
  deanna: Object.freeze({ name: 'Deanna Troi', role: 'The Ambassador', level: 3 }),
  jadziaLegacy: Object.freeze({ name: 'Jadzia', role: 'Science', level: null, vacant: true })
});

function precedenceDecision(conflicts, qOverride) {
  const flags = Array.isArray(conflicts) ? conflicts : [];
  if (flags.includes('prime-directive')) return { decision: 'block', precedence: 'prime-directive', audit: true };
  if (qOverride && qOverride.actor === 'Q' && qOverride.level === 0
      && qOverride.scope && qOverride.amountUsd !== undefined
      && Number.isFinite(Date.parse(qOverride.expiry || '')) && Date.parse(qOverride.expiry) > Date.now()) {
    return { decision: 'allow', precedence: 'q-human-intervention', audit: true };
  }
  if (flags.includes('finance-guard')) return { decision: 'block', precedence: 'finance-guard', audit: true };
  if (flags.includes('f-00')) return { decision: 'allow', precedence: 'f-00', audit: true };
  return { decision: 'allow', precedence: 'role-directive', audit: true };
}

function validReservation({ runUsd, dayUsd, weekUsd, monthUsd, maximumUsd }) {
  const values = [runUsd, dayUsd, weekUsd, monthUsd, maximumUsd];
  if (values.some(v => v !== undefined && (typeof v !== 'number' || !Number.isFinite(v)))) return false;
  if (typeof maximumUsd !== 'number' || !Number.isFinite(maximumUsd) || maximumUsd < 0) return false;
  if (values.some(v => v !== undefined && v < 0)) return false;
  if (maximumUsd > runUsd || maximumUsd > dayUsd || maximumUsd > weekUsd || maximumUsd > monthUsd) return false;
  return true;
}

function jefferiesEvent(event) {
  if (!event || typeof event !== 'object') return null;
  const source = String(event.source || '');
  if (!['live', 'test'].includes(source)) return null;
  if (source === 'test' && event.testMode !== true) return null;
  if (!Number.isSafeInteger(event.at) || event.at <= 0) return null;
  const schema = ['run-start', 'run-end', 'delivery', 'conveyor', 'finance-block', 'approval'];
  if (!schema.includes(event.type)) return null;
  return Object.freeze({
    at: event.at,
    type: event.type,
    source,
    testMode: source === 'test',
    runId: typeof event.runId === 'string' ? event.runId : null,
    costUsd: typeof event.costUsd === 'number' && Number.isFinite(event.costUsd) && event.costUsd >= 0
      ? event.costUsd : null
  });
}

function hopAdmission(policy, walletUsd, caps) {
  if (!policy || typeof policy.hopUsd !== 'number' || !Number.isFinite(policy.hopUsd)
      || policy.hopUsd <= 0) return { ok: false, reason: 'hop cap must be positive and finite' };
  if (typeof walletUsd !== 'number' || !Number.isFinite(walletUsd) || walletUsd < 0) {
    return { ok: false, reason: 'wallet reserve unavailable' };
  }
  if (policy.hopUsd > walletUsd) return { ok: false, reason: 'wallet reserve insufficient' };
  const pools = caps && typeof caps === 'object' ? caps : {};
  for (const key of ['runUsd', 'dayUsd', 'weekUsd', 'monthUsd']) {
    if (typeof pools[key] !== 'number' || !Number.isFinite(pools[key]) || pools[key] < policy.hopUsd) {
      return { ok: false, reason: 'managed-credit cap unavailable' };
    }
  }
  return { ok: true, reservationUsd: policy.hopUsd, separateReservation: true };
}

function autonomyEffective(saved, env) {
  const defaults = { iterations: 4, runUsd: 1, concurrentAgents: 10, tokenCeiling: 1000000 };
  const selected = saved && typeof saved === 'object' ? saved : {};
  const base = env && typeof env === 'object' ? env : {};
  return {
    iterations: selected.iterations ?? base.iterations ?? defaults.iterations,
    runUsd: selected.runUsd ?? base.runUsd ?? defaults.runUsd,
    concurrentAgents: selected.concurrentAgents ?? base.concurrentAgents ?? defaults.concurrentAgents,
    tokenCeiling: selected.tokenCeiling ?? base.tokenCeiling ?? defaults.tokenCeiling
  };
}

function unknownSpendStatus(receipts) {
  const rows = Array.isArray(receipts) ? receipts : [];
  const unknown = rows.filter(row => row && row.status === 'unknown');
  return {
    unknownCount: unknown.length,
    paidDispatchBlocked: unknown.length > 0,
    items: unknown.map(row => ({
      id: row.id, ageMs: row.ageMs, provider: row.provider, reservationUsd: row.reservationUsd,
      evidence: row.evidence || null, resolution: row.resolution || 'pending'
    }))
  };
}

module.exports = {
  TENTATIVE_LAUNCH_DATE,
  APPROVED_ROSTER,
  precedenceDecision,
  validReservation,
  jefferiesEvent,
  hopAdmission,
  autonomyEffective,
  unknownSpendStatus
};
