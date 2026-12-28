'use strict';

const TENTATIVE_LAUNCH_DATE = '2027-08-20';

function normalizeLaunchDate(value) {
  if (typeof value !== 'string' || !/^2027-08-20$/.test(value)) return null;
  return TENTATIVE_LAUNCH_DATE;
}

function levelAccess(level) {
  const n = Number(level);
  return {
    generalRevenue: Number.isInteger(n) && n === 0,
    goalProgress: Number.isInteger(n) && n >= 1 && n <= 5
  };
}

function reconcileRevenue(entries, launchDate, now) {
  const launch = normalizeLaunchDate(launchDate);
  if (!launch) return { status: 'unknown', lifetimeRevenueUsd: null, source: 'Firefly III', reason: 'launch date unavailable' };
  if (!Array.isArray(entries) || entries.length === 0) {
    return { status: 'unknown', lifetimeRevenueUsd: null, source: 'Firefly III', reason: 'source unavailable or empty' };
  }

  const seen = new Set();
  let total = 0;
  let reconciled = 0;
  for (const entry of entries) {
    if (!entry || typeof entry !== 'object') continue;
    if (String(entry.type || '').toLowerCase() !== 'revenue') continue;
    if (entry.date && String(entry.date) < launch) continue;
    const id = String(entry.id || '').trim();
    if (id) {
      if (seen.has(id)) continue;
      seen.add(id);
    }
    const cents = Number(entry.revenueCents);
    if (!Number.isSafeInteger(cents) || cents < 0) continue;
    total += cents;
    reconciled += 1;
  }
  if (!reconciled) {
    return { status: 'unknown', lifetimeRevenueUsd: null, source: 'Firefly III', reason: 'no verified revenue imports' };
  }
  return {
    status: 'verified',
    lifetimeRevenueUsd: total / 100,
    source: 'Firefly III',
    reconciled,
    launchDate: launch,
    launchDateStatus: 'tentative',
    measuredAt: Number.isFinite(Number(now)) ? new Date(Number(now)).toISOString() : null
  };
}

function readGoal(viewerLevel, entries, launchDate, now) {
  const access = levelAccess(viewerLevel);
  if (access.generalRevenue && !access.goalProgress) {
    const revenue = reconcileRevenue(entries, launchDate, now);
    return { ok: true, view: 'general-revenue', revenue };
  }
  if (!access.goalProgress) return { ok: false, error: 'clearance 1 through 5 required for goal progress' };
  const revenue = reconcileRevenue(entries, launchDate, now);
  return {
    ok: true,
    view: 'goal-progress',
    revenue,
    targetUsd: 1000000000,
    progress: revenue.status === 'verified'
      ? revenue.lifetimeRevenueUsd / 1000000000
      : null
  };
}

module.exports = {
  TENTATIVE_LAUNCH_DATE,
  normalizeLaunchDate,
  levelAccess,
  reconcileRevenue,
  readGoal
};
