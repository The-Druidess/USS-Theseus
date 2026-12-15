'use strict';

const { writeFileDurable } = require('./durable-write.js');
const { appendJsonlDurable } = require('./logbound.js');
const cronGuard = require('./cron-guard.js');

const SHADOW_RETENTION = 2048;
const SHADOW_PERIOD_MS = 7 * 24 * 60 * 60 * 1000;
const DEFAULT_MODE = Object.freeze({ version: 1, mode: 'allow-list', shadow: false });
const SECRET_PATH = /(?:^|\/)(?:\.env(?:\.[^/]*)?|credentials[^/]*|[^/]*secret[^/]*|authorized_keys|sudoers|\.netrc|\.pgpass|[^/]+\.pem|[^/]+\.key)(?:$|\/)/i;
const SECRET_HOME = /(?:^|\/)\.(?:ssh|aws|gnupg)(?:\/|$)/i;
const SHADOW_SURFACES = new Set(['provider', 'tool', 'process', 'route', 'authorization', 'network']);
const COMPARISON_KEYS = ['allow_allow', 'allow_deny', 'deny_allow', 'deny_deny', 'error_allow', 'error_deny'];
const SHADOW_TOOL_OPERATIONS = new Set([
  'fs.read', 'fs.list', 'fs.write', 'shell.exec', 'computer.use', 'desktop.open',
  'team.dispatch', 'task.manage', 'quest.update', 'routine.manage', 'channel.send', 'treasury.status'
]);

function shadowOperation(surface, operation) {
  return surface === 'tool' && SHADOW_TOOL_OPERATIONS.has(operation) ? operation : surface + ' activity';
}

function emptyComparisons() {
  return Object.fromEntries(COMPARISON_KEYS.map(key => [key, 0]));
}

function validateFinanceMode(value) {
  if (!value || value.version !== 1 || !['allow-list', 'deny-list'].includes(value.mode)
      || typeof value.shadow !== 'boolean'
      || (value.shadowStartedAt !== undefined
        && (!Number.isSafeInteger(value.shadowStartedAt) || value.shadowStartedAt <= 0))
      || (value.shadow && value.shadowStartedAt === undefined)) {
    throw new Error('Invalid finance-mode.json; retain allow-list enforcement and repair the migration mode.');
  }
  return {
    version: 1,
    mode: value.mode,
    shadow: value.shadow,
    ...(value.shadowStartedAt === undefined ? {} : { shadowStartedAt: value.shadowStartedAt })
  };
}

function result(decision, rule, reason) {
  return { decision, rule: rule || null, reason };
}

function normalizePath(value) {
  return String(value || '').replace(/\\/g, '/').replace(/\/+/g, '/');
}

function evaluateDenyList(action) {
  if (!action || typeof action !== 'object' || Array.isArray(action)) {
    return result('deny', 'D8', 'unclassifiable action');
  }

  const filePath = normalizePath(action.path || action.file || action.targetPath);
  const command = normalizePath(action.command || action.script || action.shell);
  const commandTokens = command.match(/[^\s;|&<>()"'=]+/g) || [];
  if ((filePath && (SECRET_PATH.test(filePath) || SECRET_HOME.test(filePath)))
      || commandTokens.some(token => SECRET_PATH.test(token) || SECRET_HOME.test(token))
      || action.secretAccess === true || action.secretExfil === true) {
    return result('deny', 'D3', 'credential or secret access');
  }

  const commandDestructive = /\b(?:rm|del|rmdir|remove-item|shred|srm|wipe|mkfs|format|truncate)\b/i.test(command)
    || /\bfind\b[^\n]*\s-delete\b/i.test(command)
    || /\bgit\s+clean\s+-[^\n]*f/i.test(command);
  if ((action.destructive === true || commandDestructive) && action.humanApproval !== true) {
    return result('deny', 'D4', 'destructive action lacks per-action human approval');
  }

  const chargeBoundSurface = action.surface === 'provider' || action.surface === 'process';
  if (chargeBoundSurface && action.zeroCost !== true) {
    if (action.unpriced === true || !Number.isFinite(action.maxChargeUsd) || action.maxChargeUsd < 0) {
      return result('deny', 'D1', 'paid call has no guaranteed maximum charge');
    }
    if (!Number.isFinite(action.capRemainingUsd) || action.capRemainingUsd < 0
        || action.maxChargeUsd > action.capRemainingUsd) {
      return result('deny', 'D2', 'paid call is not proven to fit within remaining approved caps');
    }
    if (action.surface === 'provider' && action.qApproval !== true) {
      return result('deny', 'PAID_CALL_APPROVAL_REQUIRED', 'paid call lacks its one-use Q approval');
    }
  }

  if (action.physicalInput === true
      && action.hostMintedFullPower !== true && action.hostMintedLease !== true) {
    return result('deny', 'D5', 'physical input lacks host-minted authority');
  }

  if (typeof action.routinePrompt === 'string') {
    const scan = cronGuard.scanRoutinePrompt(action.routinePrompt);
    if (!scan.ok) return result('deny', 'D6', 'routine prompt matches ' + scan.patternId);
  }

  const gateTarget = /(?:finance-mode\.json|finance-shadow\.json|finance-shadow-events\.jsonl|finance-audit\.json|finance-directive(?:\.json|\.required)?|strict-finance\.js|deny-list(?:\.js|\.json)?|ship\.halt\.json)/i
    .test([filePath, command, String(action.operation || '')].join(' '));
  if ((action.gateMutation === true || (gateTarget && action.gateReadOnly !== true))
      && action.directHuman !== true) {
    return result('deny', 'D7', 'gate self-modification is not a direct human act');
  }

  if (action.known === false
      || (action.surface && !SHADOW_SURFACES.has(action.surface))
      || (!action.surface && action.known !== true)) {
    return result('deny', 'D8', 'unknown tool or unclassifiable external call');
  }

  return result('allow', null, 'no D1-D8 denial matched');
}

function validateShadowState(value) {
  if (!value || value.version !== 1 || !Number.isSafeInteger(value.startedAt) || value.startedAt <= 0
      || !Number.isSafeInteger(value.configuredStartedAt) || value.configuredStartedAt <= 0
      || value.startedAt < value.configuredStartedAt
      || !Number.isSafeInteger(value.updatedAt) || value.updatedAt < value.startedAt
      || !value.counts || !Number.isSafeInteger(value.counts.allowed) || value.counts.allowed < 0
      || !Number.isSafeInteger(value.counts.denied) || value.counts.denied < 0
      || !Number.isSafeInteger(value.counts.total) || value.counts.total !== value.counts.allowed + value.counts.denied
      || (value.counts.total === 0 ? value.firstObservedAt !== null
        : !Number.isSafeInteger(value.firstObservedAt) || value.firstObservedAt < value.startedAt
          || value.firstObservedAt > value.updatedAt)
      || !value.rules || typeof value.rules !== 'object' || Array.isArray(value.rules)
      || !value.surfaces || typeof value.surfaces !== 'object' || Array.isArray(value.surfaces)
      || !Array.isArray(value.recent) || value.recent.length > SHADOW_RETENTION
      || value.recent.some(entry => !entry || !Number.isSafeInteger(entry.at)
        || !['allow', 'deny'].includes(entry.proposedDecision)
        || !['allow', 'deny', 'error'].includes(entry.legacyDecision)
        || typeof entry.surface !== 'string' || typeof entry.operation !== 'string')) {
    throw new Error('Invalid finance-shadow.json; preserve the log and repair it before shadow review.');
  }
  if (value.comparisons === undefined) {
    if (value.recent.length !== value.counts.total) {
      throw new Error('Finance shadow comparisons are incomplete; preserve the log and restart shadow review.');
    }
    value.comparisons = emptyComparisons();
    for (const entry of value.recent) {
      value.comparisons[entry.legacyDecision + '_' + entry.proposedDecision]++;
    }
  }
  const comparisons = value.comparisons;
  if (!comparisons || typeof comparisons !== 'object' || Array.isArray(comparisons)
      || Object.keys(comparisons).length !== COMPARISON_KEYS.length
      || !COMPARISON_KEYS.every(key => Number.isSafeInteger(comparisons[key]) && comparisons[key] >= 0)
      || comparisons.allow_allow + comparisons.deny_allow + comparisons.error_allow !== value.counts.allowed
      || comparisons.allow_deny + comparisons.deny_deny + comparisons.error_deny !== value.counts.denied) {
    throw new Error('Invalid finance shadow comparisons; preserve the log and repair it before shadow review.');
  }
  return value;
}

function makeFinanceMigration({ fs, path, workspace, now, onError }) {
  const modeFile = path.join(workspace, 'finance-mode.json');
  const shadowFile = path.join(workspace, 'finance-shadow.json');
  const journalFile = path.join(workspace, 'finance-shadow-events.jsonl');
  const clock = typeof now === 'function' ? now : () => Date.now();
  const report = typeof onError === 'function' ? onError : () => {};
  let mode = { ...DEFAULT_MODE }, modeError = null, shadowError = null, shadowState = null, journalBytes = null;
  let requestedMode = 'allow-list';

  try {
    let raw;
    try { raw = fs.readFileSync(modeFile, 'utf8'); }
    catch (error) {
      if (error.code !== 'ENOENT') throw error;
    }
    if (raw !== undefined) {
      const parsed = validateFinanceMode(JSON.parse(raw));
      requestedMode = parsed.mode;
      mode = parsed;
      if (parsed.mode === 'deny-list') {
        mode = { ...parsed, mode: 'allow-list' };
        modeError = 'Deny-list enforcement is not enabled in the finance-first shadow phase.';
        report(new Error(modeError));
      }
    }
  } catch (error) {
    modeError = error.message;
    mode = { ...DEFAULT_MODE };
    requestedMode = 'allow-list';
    report(error);
  }

  function timestamp() {
    const at = clock();
    if (!Number.isSafeInteger(at) || at <= 0) throw new Error('Finance migration clock must return a positive integer timestamp.');
    return at;
  }

  function verifyJournal(state) {
    let raw;
    try { raw = fs.readFileSync(journalFile, 'utf8'); }
    catch (error) {
      if (error.code !== 'ENOENT') throw error;
      if (state.counts.total) throw new Error('Finance shadow event journal is missing; preserve the existing log for review.');
      writeFileDurable({ fs, path }, journalFile, '');
      journalBytes = 0;
      return;
    }
    if (raw && !raw.endsWith('\n')) throw new Error('Finance shadow event journal has an incomplete entry.');
    const comparisons = emptyComparisons();
    let count = 0, first = null, last = state.startedAt;
    for (const line of raw ? raw.slice(0, -1).split('\n') : []) {
      const entry = JSON.parse(line);
      count++;
      if (!entry || entry.sequence !== count || !Number.isSafeInteger(entry.at)
          || entry.at < last || !['allow', 'deny'].includes(entry.proposedDecision)
          || !['allow', 'deny', 'error'].includes(entry.legacyDecision)
          || !(SHADOW_SURFACES.has(entry.surface) || entry.surface === 'unknown')
          || entry.operation !== shadowOperation(entry.surface, entry.operation)
          || (entry.legacyCode !== undefined && !['strict_finance_blocked', 'other'].includes(entry.legacyCode))) {
        throw new Error('Invalid finance shadow event journal entry.');
      }
      if (first === null) first = entry.at;
      last = entry.at;
      comparisons[entry.legacyDecision + '_' + entry.proposedDecision]++;
    }
    if (count !== state.counts.total || first !== state.firstObservedAt || last !== state.updatedAt
        || COMPARISON_KEYS.some(key => comparisons[key] !== state.comparisons[key])) {
      throw new Error('Finance shadow event journal and summary disagree; preserve both for reconciliation.');
    }
    journalBytes = Buffer.byteLength(raw, 'utf8');
    verifyJournalSize();
  }

  function verifyJournalSize() {
    if (fs.statSync(journalFile).size !== journalBytes) {
      throw new Error('Finance shadow event journal changed unexpectedly; preserve it for reconciliation.');
    }
  }

  function initializeShadow() {
    if (!mode.shadow || shadowState || shadowError) return;
    try {
      let raw;
      try { raw = fs.readFileSync(shadowFile, 'utf8'); }
      catch (error) {
        if (error.code !== 'ENOENT') throw error;
      }
      if (raw !== undefined) {
        const existing = validateShadowState(JSON.parse(raw));
        if (existing.configuredStartedAt !== mode.shadowStartedAt) {
          throw new Error('Finance shadow log belongs to a different shadow session; preserve it for review.');
        }
        verifyJournal(existing);
        shadowState = existing;
      } else {
        const startedAt = timestamp();
        if (startedAt < mode.shadowStartedAt) throw new Error('Finance shadow start is in the future.');
        shadowState = {
          version: 1,
          configuredStartedAt: mode.shadowStartedAt,
          startedAt,
          updatedAt: startedAt,
          firstObservedAt: null,
          counts: { allowed: 0, denied: 0, total: 0 },
          comparisons: emptyComparisons(),
          rules: {},
          surfaces: {},
          recent: []
        };
        writeFileDurable({ fs, path }, shadowFile, JSON.stringify(shadowState));
        verifyJournal(shadowState);
      }
    } catch (error) {
      shadowState = null;
      shadowError = error.message;
      report(error);
    }
  }

  function observe(action, legacyDecision, legacyCode) {
    if (!mode.shadow) return null;
    initializeShadow();
    if (!shadowState || shadowError) return null;
    const evaluated = evaluateDenyList(action);
    try {
      const at = timestamp();
      if (at < shadowState.updatedAt) throw new Error('Finance shadow clock moved backwards.');
      const surface = action && SHADOW_SURFACES.has(action.surface) ? action.surface : 'unknown';
      const operation = shadowOperation(surface, action && action.operation);
      const legacy = ['allow', 'deny', 'error'].includes(legacyDecision) ? legacyDecision : 'error';
      const counts = {
        allowed: shadowState.counts.allowed + (evaluated.decision === 'allow' ? 1 : 0),
        denied: shadowState.counts.denied + (evaluated.decision === 'deny' ? 1 : 0),
        total: shadowState.counts.total + 1
      };
      if (!Number.isSafeInteger(counts.total)) throw new Error('Finance shadow counter exhausted.');
      const comparison = legacy + '_' + evaluated.decision;
      const comparisons = { ...shadowState.comparisons, [comparison]: shadowState.comparisons[comparison] + 1 };
      const rules = { ...shadowState.rules };
      if (evaluated.rule) rules[evaluated.rule] = (rules[evaluated.rule] || 0) + 1;
      const surfaces = { ...shadowState.surfaces, [surface]: (shadowState.surfaces[surface] || 0) + 1 };
      const entry = {
        at, surface, operation, proposedDecision: evaluated.decision,
        rule: evaluated.rule, legacyDecision: legacy,
        ...(legacyCode ? { legacyCode: legacyCode === 'strict_finance_blocked' ? legacyCode : 'other' } : {})
      };
      const recent = [...shadowState.recent, entry].slice(-SHADOW_RETENTION);
      const next = {
        version: 1, configuredStartedAt: shadowState.configuredStartedAt,
        startedAt: shadowState.startedAt, updatedAt: at,
        firstObservedAt: shadowState.firstObservedAt === null ? at : shadowState.firstObservedAt,
        counts, comparisons, rules, surfaces, recent
      };
      verifyJournalSize();
      const journalEntry = { sequence: counts.total, ...entry };
      appendJsonlDurable({ fs }, journalFile, journalEntry);
      journalBytes += Buffer.byteLength(JSON.stringify(journalEntry) + '\n', 'utf8');
      verifyJournalSize();
      writeFileDurable({ fs, path }, shadowFile, JSON.stringify(next));
      shadowState = next;
      return evaluated;
    } catch (error) {
      shadowError = error.message;
      report(error);
      return evaluated;
    }
  }

  function status() {
    initializeShadow();
    let at = null, statusError = null;
    try {
      at = timestamp();
      if (shadowState && at < shadowState.updatedAt) throw new Error('Finance shadow clock moved backwards.');
      if (shadowState) verifyJournalSize();
    }
    catch (error) {
      statusError = error.message;
      report(error);
    }
    const elapsedMs = at !== null && shadowState ? Math.max(0, at - shadowState.startedAt) : 0;
    return {
      mode: mode.mode,
      requestedMode,
      shadow: mode.shadow,
      shadowStartedAt: shadowState ? shadowState.startedAt : (mode.shadowStartedAt || null),
      shadowElapsedMs: elapsedMs,
      shadowPeriodComplete: !!(shadowState && !shadowError && !statusError
        && shadowState.firstObservedAt !== null
        && shadowState.updatedAt - shadowState.firstObservedAt >= SHADOW_PERIOD_MS),
      shadowPeriodMs: SHADOW_PERIOD_MS,
      modeError,
      shadowError,
      statusError,
      shadowLog: shadowState ? {
        firstObservedAt: shadowState.firstObservedAt,
        lastObservedAt: shadowState.counts.total ? shadowState.updatedAt : null,
        counts: { ...shadowState.counts },
        comparisons: { ...shadowState.comparisons },
        rules: { ...shadowState.rules },
        surfaces: { ...shadowState.surfaces },
        recent: shadowState.recent.map(entry => ({ ...entry })),
        retention: SHADOW_RETENTION,
        journalEntries: shadowState.counts.total
      } : null
    };
  }

  return { observe, status, mode: () => ({ ...mode }), startShadow: initializeShadow };
}

module.exports = {
  SHADOW_PERIOD_MS, SHADOW_RETENTION, validateFinanceMode,
  evaluateDenyList, makeFinanceMigration
};
