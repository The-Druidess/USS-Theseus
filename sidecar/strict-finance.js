/* Strict admission currently has one proven quote: local Ollama inference costs $0.
   No positive-cost adapter is admitted until it supplies a guaranteed charge bound. */
'use strict';

const { isSafetyStop } = require('./tools/builtin/station-control.js');
const cronGuard = require('./cron-guard.js');
const POLICY = Object.freeze({ day: 50, week: 500, month: 1000, timezone: 'America/Phoenix' });
const CODE = 'strict_finance_blocked';
const READ_TOOLS = new Set([
  'tool.search', 'station.inspect', 'station.status', 'station.layout', 'station.map',
  'station.settings', 'session.list', 'session.peek', 'team.subagents', 'team.config',
  'loop.list', 'notebook.read', 'fs.list', 'manual.read',
  'channel.targets',
  'treasury.status',
  'crew.directive',
]);
const COMMANDER_LOCAL_TOOLS = new Set(['task.list', 'task.create', 'routine.list', 'session.create', 'session.focus']);
const COMMANDER_TASK_EDITS = new Set(['move', 'rename', 'assign', 'archive', 'restore']);
const LOCAL_QUEST_OPS = new Set(['read', 'start', 'progress', 'attest_complete', 'mint']);
const LOCAL_POST_ROUTES = new Set([
  '/api/run', '/api/cancel', '/api/run/steer', '/api/station/ack', '/api/station/claim', '/api/session',
  '/api/consent', '/api/consent/ack', '/api/consent/answer', '/api/save', '/api/save/recovery-ack',
  '/api/roster', '/api/routing', '/api/routing/sample/stop', '/api/budget/caps', '/api/budget/request',
  '/api/budget/request/review', '/api/budget/settle',
  '/api/q/deployments',
  '/api/halt', '/api/halt/resume', '/api/activity', '/api/autonomy/posture',
  '/api/channels/slack/review',
  '/api/channels/slack/authorization',
  '/api/lifecycle/quit', '/api/subagents/interrupt', '/api/loops/control', '/api/cron/arm', '/api/cron/update', '/api/remote/enable',
  '/api/auth/claude-cli/cancel',
  '/api/memory/turnin', '/api/memory/pin', '/api/memory/edit', '/api/memory/forget',
  '/api/memory/declined/restore', '/api/memory/reset',
]);
function refusal(detail) {
  const error = new Error('Strict finance: ' + detail + ' No action was authorized.');
  error.code = CODE;
  return error;
}
function validateConfig(value) {
  if (!value || value.version !== 1 || value.enabled !== true || value.mode !== 'local-only'
      || value.timezone !== POLICY.timezone || value.day !== POLICY.day || value.week !== POLICY.week
      || value.month !== POLICY.month || !Array.isArray(value.localModels) || !value.localModels.length
      || value.localModels.some(m => typeof m !== 'string' || !/^[a-zA-Z0-9._/-]+:[a-zA-Z0-9._-]+$/.test(m)
        || /cloud/i.test(m)) || new Set(value.localModels).size !== value.localModels.length) {
    throw new Error('Invalid strict finance policy; paid and unverified work remains blocked.');
  }
  return Object.freeze({ ...POLICY, version: 1, enabled: true, mode: 'local-only', localModels: Object.freeze(value.localModels.slice()) });
}
function periodKeys(ts) {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone: POLICY.timezone, year: 'numeric', month: '2-digit', day: '2-digit',
  }).formatToParts(ts);
  const get = key => parts.find(p => p.type === key).value;
  const year = get('year'), month = get('month'), day = get('day');
  const date = new Date(Date.UTC(Number(year), Number(month) - 1, Number(day)));
  date.setUTCDate(date.getUTCDate() - ((date.getUTCDay() + 6) % 7));
  return { day: year + '-' + month + '-' + day, week: date.toISOString().slice(0, 10), month: year + '-' + month };
}
function calendarTotals(rows, now) {
  if (!Array.isArray(rows)) throw new Error('Invalid finance ledger');
  const keys = periodKeys(now), usd = { day: 0, week: 0, month: 0 };
  for (const row of rows) {
    if (!row || !Number.isFinite(row.ts) || row.ts <= 0 || !Number.isFinite(row.usd) || row.usd < 0) {
      throw new Error('Invalid finance ledger entry');
    }
    if (row.ts > now) throw new Error('Future-dated spending needs reconciliation');
    if (row.unmetered) continue;
    const at = periodKeys(row.ts);
    for (const scope of ['day', 'week', 'month']) if (keys[scope] === at[scope]) usd[scope] += row.usd;
  }
  return { keys, usd };
}
function makeStrictFinance(opts) {
  let config = null, issue = null;
  try {
    const raw = opts.read();
    if (raw !== undefined) config = validateConfig(raw);
  } catch (error) {
    issue = error.message;
    config = { ...POLICY, enabled: true, mode: 'local-only', localModels: [] };
    opts.onError(error);
  }
  const enabled = () => !!config;
  const migration = opts.migration || null;
  function observe(surface, args, legacyDecision, legacyCode) {
    if (!migration || typeof migration.observe !== 'function') return;
    let action;
    try { action = describeAction(surface, args); }
    catch (error) {
      if (typeof opts.onShadowError === 'function') opts.onShadowError(error);
      return;
    }
    try { migration.observe(action, legacyDecision, legacyCode); }
    catch (error) {
      if (typeof opts.onShadowError === 'function') opts.onShadowError(error);
    }
  }
  function describeAction(surface, args) {
    if (surface === 'provider') {
      const [provider, baseUrl, request] = args;
      const verifiedBound = request && request.financeChargeBound && request.financeChargeBound.verified === true
        ? request.financeChargeBound.usd : undefined;
      return {
        surface, operation: String(provider || '') + ':' + String(request && request.model || ''),
        zeroCost: provider === 'ollama' && (!baseUrl || localEndpoint(baseUrl)),
        maxChargeUsd: verifiedBound,
        capRemainingUsd: request && request.financeCapRemainingUsd,
        qApproval: !!(request && request.financeQApproval && request.financeQApproval.valid === true),
        unpriced: verifiedBound === undefined
      };
    }
    if (surface === 'tool') {
      const [call, tool, ctx] = args;
      const action = call && call.args && typeof call.args === 'object' ? call.args : {};
      const name = String(call && call.name || '');
      const command = String(action.command || action.script || action.shell || '');
      const scan = command ? cronGuard.scanRoutinePrompt(command) : null;
      const routinePrompt = /^(?:routine\.manage|routine\.create|cron\.update)$/i.test(name)
        ? String(action.prompt || action.text || '') : undefined;
      const destructive = /(?:delete|remove|drop|destroy|purge)/i.test(name)
        || ['remove', 'delete', 'drop', 'destroy', 'purge'].includes(String(action.action || '').toLowerCase());
      const physicalInput = /^(?:computer\.use|desktop\.open|input\.)/i.test(name)
        || action.physicalInput === true;
      const gateReadOnly = tool && tool.provenance === 'host'
        && (READ_TOOLS.has(name) || name === 'fs.read');
      return {
        surface, operation: name, known: !!(name && tool && ['host', 'connector'].includes(tool.provenance)),
        path: action.path || action.file || action.targetPath,
        command,
        secretExfil: !!(scan && !scan.ok && /^exfil_/.test(scan.patternId)),
        destructive,
        humanApproval: !!(ctx && (ctx.hostHumanApproval === true || ctx.slackApproved === true)),
        physicalInput,
        hostMintedFullPower: !!(ctx && (ctx.hostMintedFullPower === true || ctx.unrestrictedHost === true)),
        hostMintedLease: !!(ctx && (ctx.hostMintedLease === true || ctx.remoteDesktopAuthorized === true
          || ctx.physicalInputAuthorized === true)),
        routinePrompt,
        gateReadOnly,
        gateMutation: !gateReadOnly && (/(?:finance|deny.?list|strict.?finance|gate)/i.test(name)
          || /(?:finance-mode\.json|finance-shadow\.json|finance-shadow-events\.jsonl|finance-audit\.json|finance-directive(?:\.json|\.required)?|strict-finance\.js|deny-list(?:\.js|\.json)?|ship\.halt\.json)/i
            .test(String(action.path || action.file || action.targetPath || command))),
        directHuman: ctx && ctx.directHuman === true
      };
    }
    if (surface === 'process') {
      const [context] = args;
      return {
        surface, operation: 'subprocess',
        known: !!(context && context.sandboxed === true && context.chargeBoundUsd != null),
        path: context && (context.path || context.cwd),
        maxChargeUsd: context && context.chargeBoundUsd,
        capRemainingUsd: context && context.capRemainingUsd
      };
    }
    if (surface === 'route') {
      const [method, address] = args;
      if (typeof method !== 'string' || typeof address !== 'string') {
        return { surface, operation: 'finance route control', known: true };
      }
      const url = new URL(address, 'http://localhost');
      return {
        surface, operation: String(method || '') + ' ' + url.pathname, known: url.pathname.startsWith('/api/'),
        gateMutation: method.toUpperCase() === 'POST' && url.pathname === '/api/finance/directive'
      };
    }
    if (surface === 'authorization') {
      const candidate = String(args[0] || '');
      const operation = /^[a-zA-Z0-9._:-]{1,60}$/.test(candidate) ? candidate : 'authorization';
      return { surface, operation, known: true };
    }
    if (surface === 'network') {
      const [fetchImpl, input, init] = args;
      const address = typeof input === 'string' || input instanceof URL ? String(input) : input.url;
      const url = new URL(address);
      const method = String(init && init.method || input && input.method || 'GET').toUpperCase();
      const local = localEndpoint(address);
      const slack = url.origin === 'https://slack.com'
        && ['/api/apps.connections.open', '/api/auth.test', '/api/chat.postMessage'].includes(url.pathname);
      return { surface, operation: method + ' ' + url.origin + url.pathname, known: local || slack, external: !local && !slack };
    }
    return { surface, operation: surface, known: true };
  }
  function withShadow(surface, fn, deniedResult) {
    return function () {
      const args = Array.prototype.slice.call(arguments);
      try {
        const value = fn.apply(this, args);
        if (value && typeof value.then === 'function') {
          return value.then(result => {
            const legacyDecision = deniedResult && deniedResult(result) ? 'deny' : 'allow';
            observe(surface, args, legacyDecision, legacyDecision === 'deny' ? CODE : null);
            return result;
          }, error => {
            observe(surface, args, error && error.code === CODE ? 'deny' : 'error', error && error.code);
            throw error;
          });
        }
        const legacyDecision = deniedResult && deniedResult(value) ? 'deny' : 'allow';
        observe(surface, args, legacyDecision, legacyDecision === 'deny' ? CODE : null);
        return value;
      } catch (error) {
        observe(surface, args, error && error.code === CODE ? 'deny' : 'error', error && error.code);
        throw error;
      }
    };
  }
  function audit(decision, surface, operation) {
    return opts.audit ? opts.audit.record(decision, surface, operation) : true;
  }
  function auditNonBlocking(surface, operation) {
    try { audit('allowed', surface, operation); }
    catch (error) {
      try { opts.onError(error); }
      catch (reportError) { console.error('Strict finance audit error:', error, 'Reporting error:', reportError); }
    }
  }
  function allow(surface, operation) {
    if (!audit('allowed', surface, operation)) throw refusal('financial audit storage is unavailable; execution remains blocked.');
  }
  function deny(detail, surface = 'admission', operation = 'unverified operation') {
    audit('blocked', surface, operation);
    throw refusal(detail);
  }
  function localEndpoint(value) {
    let url;
    try { url = new URL(value); } catch (_) { return false; }
    return url.protocol === 'http:' && ['127.0.0.1', 'localhost', '[::1]'].includes(url.hostname)
      && url.port === '11434' && !url.username && !url.password;
  }
  function isVerifiedZeroCostProvider(provider, baseUrl) {
    return provider === 'ollama' && (!baseUrl || localEndpoint(baseUrl));
  }
  function assertProvider(provider, baseUrl, request) {
    if (!enabled()) return;
    if (issue) deny('policy storage is unavailable or invalid.');
    if (provider !== 'ollama' || (baseUrl && !localEndpoint(baseUrl))) deny('only the approved local Ollama endpoint has a verified $0 maximum charge.', 'provider', String(provider));
    if (!request || !config.localModels.includes(request.model)) deny('model is not an approved installed local model; remote/cloud models have no guaranteed charge bound.', 'provider', String(provider));
    allow('provider', provider + ':' + request.model);
  }
  function assertTool(call, tool, ctx) {
    if (tool.provenance === 'host' && call.name === 'task.manage' && call.args && call.args.action === 'remove') {
      if (!ctx || ctx.agentId !== 'agent') {
        deny('only the Commander can request Q approval for a task removal.', 'tool', call.name);
      }
      if (issue) deny('policy storage is unavailable or invalid.', 'tool', call.name);
      return {
        requireSlackApproval: true,
        confirm() {
          if (issue) deny('policy storage is unavailable or invalid.', 'tool', call.name);
          allow('tool', 'task.manage:remove');
        }
      };
    }
    if (tool.provenance === 'host' && call.name === 'task.manage'
        && (!enabled() || (ctx && ctx.agentId === 'agent' && call.args && COMMANDER_TASK_EDITS.has(call.args.action)))) {
      const action = call.args && call.args.action;
      function recheck() {
        if (issue) deny('policy storage is unavailable or invalid.', 'tool', 'task.manage');
        if (!call.args || call.args.action !== action || (enabled() && (!ctx || ctx.agentId !== 'agent'))) {
          deny('the task action or its authority changed before execution.', 'tool', 'task.manage');
        }
      }
      recheck();
      if (enabled()) allow('tool', 'task.manage:' + action);
      return { recheck };
    }
    if (!enabled()) return;
    if (tool.provenance === 'host' && ctx && ctx.agentId === 'agent' && call.name === 'team.dispatch') {
      const operation = JSON.stringify({ name: call.name, args: call.args });
      function recheck() {
        const args = call.args || {};
        if (issue) deny('policy storage is unavailable or invalid.', 'tool', call.name);
        if (JSON.stringify({ name: call.name, args: call.args }) !== operation || ctx.projectRoot || ctx.projectCwd || ctx.workdir
            || args.background === true || !Array.isArray(args.workers) || args.workers.some(w => w && w.session)) {
          deny('only unchanged foreground delegation without a project or target session has a verified local execution path.', 'tool', call.name);
        }
      }
      recheck();
      allow('tool', call.name);
      return { recheck };
    }
    if (tool.provenance === 'host' && ctx && ctx.agentId === 'agent'
        && COMMANDER_LOCAL_TOOLS.has(call.name)) {
      if (issue) deny('policy storage is unavailable or invalid.', 'tool', call.name);
      allow('tool', call.name);
      return;
    }
    if (tool.provenance === 'host' && call.name === 'channel.send') {
      let isSlack = false;
      try { isSlack = typeof opts.isSlackTarget === 'function' && opts.isSlackTarget(call.args && call.args.target); }
      catch (_) { deny('the Slack target could not be verified.', 'tool', call.name); }
      if (!isSlack) deny('only an existing Slack target is admitted by the Slack exception.', 'tool', call.name);
      assertSlackAuthorized('tool:channel.send');
      return;
    }
    if (tool.provenance === 'host' && call.name === 'quest.update' && LOCAL_QUEST_OPS.has(call.args?.op)) {
      if (issue && call.args.op !== 'read') deny('policy storage is unavailable or invalid.', 'tool', call.name);
      allow('tool', 'quest.update:' + call.args.op);
      return;
    }
    if (tool.provenance === 'host' && READ_TOOLS.has(call.name)) {
      // Telemetry must stay readable even when the audit store itself needs repair.
      if (call.name === 'treasury.status') auditNonBlocking('tool', call.name);
      else allow('tool', call.name);
      return;
    }
    if (tool.provenance === 'host' && call.name === 'station.control' && isSafetyStop(call.args)) {
      auditNonBlocking('tool', 'station.control:safety-stop');
      return;
    }
    if (tool.provenance === 'host' && call.name === 'station.control'
        && ['budget.set', 'budget.resume'].includes(call.args && call.args.action)) {
      let proposal = call.args.args;
      if (typeof proposal === 'string') {
        try { proposal = JSON.parse(proposal); } catch (_) { deny('budget requests must contain task, reason, scope, and amount.', 'tool', call.name); }
      }
      const keys = ['scope', 'amountUsd', 'task', 'reason'];
      if (!proposal || typeof proposal !== 'object' || Array.isArray(proposal)
          || Object.keys(proposal).length !== keys.length || keys.some(key => !Object.prototype.hasOwnProperty.call(proposal, key))
          || typeof proposal.task !== 'string' || !proposal.task.trim()
          || typeof proposal.reason !== 'string' || !proposal.reason.trim()
          || !['perRun', 'perAgent', 'perDay', 'perWeek', 'perMonth', 'global', 'day', 'week', 'month'].includes(proposal.scope)
          || !(typeof proposal.amountUsd === 'number' || typeof proposal.amountUsd === 'string')) {
        deny('budget requests must contain task, reason, scope, and amount.', 'tool', call.name);
      }
      if (issue) deny('policy storage is unavailable or invalid.', 'tool', call.name);
      allow('tool', call.name + ':budget-increase-request');
      return;
    }
    if (tool.provenance === 'host' && ['team.interrupt', 'terminal.interrupt', 'terminal.stop', 'shell.bg.kill'].includes(call.name)) {
      auditNonBlocking('tool', call.name);
      return;
    }
    if (tool.provenance === 'host' && call.name === 'loop.manage' && ['pause', 'stop'].includes(call.args?.action)) {
      auditNonBlocking('tool', 'loop.manage:' + call.args.action);
      return;
    }
    if (tool.provenance === 'host' && call.name === 'routine.manage' && typeof call.args?.action === 'string'
        && call.args.action.trim().toLowerCase() === 'pause') {
      auditNonBlocking('tool', 'routine.manage:pause');
      return;
    }
    deny('tool "' + call.name + '" has no verified zero-cost execution path. ASK/Full Power cannot override this gate.', 'tool', call.name);
  }
  function assertProcess(context) {
    if (enabled()) deny('subprocess execution is blocked because its possible charges are unbounded.', 'process', 'subprocess');
  }
  function assertAutonomyStandDown(body, current, halted) {
    if (!enabled()) return;
    const posture = body && body.posture;
    const reachOrder = ['observe', 'sandbox', 'reach'];
    const valid = body && typeof body === 'object' && !Array.isArray(body)
      && Object.keys(body).every(key => ['posture', 'resumeHalt'].includes(key))
      && (body.resumeHalt === undefined || typeof body.resumeHalt === 'boolean')
      && !(body.resumeHalt && halted)
      && posture && typeof posture === 'object' && !Array.isArray(posture)
      && Object.keys(posture).every(key => ['v', 'initiative', 'reach', 'leashPerDay'].includes(key))
      && (posture.v === undefined || posture.v === 1)
      && posture.initiative === 'wait'
      && current && reachOrder.includes(current.reach) && reachOrder.includes(posture.reach)
      && reachOrder.indexOf(posture.reach) <= reachOrder.indexOf(current.reach)
      && Number.isInteger(posture.leashPerDay) && Number.isInteger(current.leashPerDay)
      && posture.leashPerDay >= 1 && posture.leashPerDay <= current.leashPerDay;
    if (!valid) deny('only a non-widening WAIT posture without resuming an E-STOP is approved.', 'route', 'autonomy stand-down');
    auditNonBlocking('route', 'autonomy stand-down');
  }
  function assertLoopStop(body) {
    if (!enabled()) return;
    if (!body || !['pause', 'stop'].includes(body.action)) {
      deny('only pausing or stopping a loop is approved.', 'route', 'loop control');
    }
    auditNonBlocking('route', 'loop stop');
  }
  function assertCronDisarm(body) {
    if (!enabled()) return;
    if (!body || body.enabled !== false) deny('only disarming the scheduler is approved.', 'route', 'scheduler control');
    auditNonBlocking('route', 'scheduler disarm');
  }
  function assertRoutinePause(body) {
    if (!enabled()) return;
    const patch = body && body.patch;
    if (!patch || typeof patch !== 'object' || Array.isArray(patch)
        || Object.keys(patch).length !== 1 || patch.enabled !== false) {
      deny('only pausing a routine is approved.', 'route', 'routine control');
    }
    auditNonBlocking('route', 'routine pause');
  }
  function assertChannelDisconnect(body) {
    if (!enabled()) return;
    if (body && body.purge) deny('disconnecting without deleting saved credentials is approved.', 'route', 'channel disconnect');
    auditNonBlocking('route', 'channel disconnect');
  }
  function assertRemoteStop(body) {
    if (!enabled()) return;
    if (!body || body.on !== false) deny('only turning off remote access is approved.', 'route', 'remote control');
    auditNonBlocking('route', 'remote stop');
  }
  function assertSlackReviewAction(action, revision) {
    if (!enabled()) return;
    if (issue) deny('policy storage is unavailable or invalid.', 'channel-review', action);
    allow('channel-review', action + ':' + String(revision || '').slice(0, 16));
  }
  function assertSlackAuthorizationChange() {
    if (!enabled()) return;
    if (issue) deny('policy storage is unavailable or invalid.', 'slack', 'authorization');
    allow('slack', 'authorize-connector');
  }
  function assertSlackAuthorized(operation) {
    if (!enabled()) return;
    if (issue) deny('policy storage is unavailable or invalid.', 'slack', operation);
    let authorized = false;
    try { authorized = typeof opts.slackAuthorized === 'function' && opts.slackAuthorized() === true; }
    catch (_) { deny('Slack authorization storage is unavailable or invalid.', 'slack', operation); }
    if (!authorized)
      deny('Slack requires a standing local authorization.', 'slack', operation);
    allow('slack', operation);
  }
  function assertSlackSocket(address) {
    let url;
    try { url = new URL(address); } catch (_) { throw refusal('invalid Slack socket address.'); }
    if (url.protocol !== 'wss:' || !url.hostname.endsWith('.slack.com') || url.username || url.password || url.port)
      throw refusal('Slack socket address is outside the approved boundary.');
    assertSlackAuthorized('socket');
  }
  async function slackFetch(fetchImpl, input, init) {
    const url = new URL(String(input));
    const method = String(init && init.method || 'GET').toUpperCase();
    if (url.origin !== 'https://slack.com' || url.username || url.password || url.search || url.hash
        || method !== 'POST' || !['/api/apps.connections.open', '/api/auth.test', '/api/chat.postMessage'].includes(url.pathname))
      throw refusal('Slack request is outside the approved boundary.');
    assertSlackAuthorized(url.pathname);
    const response = await fetchImpl(input, { ...init, redirect: 'manual' });
    if (response.status >= 300 && response.status < 400) throw refusal('Slack redirects are not permitted.');
    return response;
  }
  function routeRefusal(method, address) {
    if (!enabled()) return null;
    const url = new URL(address, 'http://localhost');
    if (method === 'GET' && url.pathname === '/api/spotify/status') return null;
    if (method === 'POST' && url.pathname === '/api/finance/directive') {
      if (issue) return refusal('policy storage is unavailable or invalid.').message;
      try { deny('F-00 activation must use the Q deployment workflow with COMMS review and Slack owner approval.', 'route', 'direct F-00 activation'); }
      catch (error) { return error.message; }
    }
    if (method === 'POST' && url.pathname === '/api/q/deployments') {
      if (issue) return refusal('policy storage is unavailable or invalid.').message;
      try { allow('route', 'Q directive deployment'); }
      catch (error) { return error.message; }
      return null;
    }
    if (method === 'POST' && (
      ['/api/halt', '/api/cancel', '/api/lifecycle/quit', '/api/subagents/interrupt',
        '/api/auth/claude-cli/cancel', '/api/connectors/oauth/cancel', '/api/spotify/disconnect',
        '/api/browser/view/close', '/api/routing/sample/stop'].includes(url.pathname)
      || /^\/api\/routing\/steptest\/[A-Za-z0-9_-]{1,80}\/stop$/.test(url.pathname)
      || /^\/api\/channels\/(?:telegram|discord|slack|matrix|signal)\/disconnect$/.test(url.pathname)
      || /^\/api\/channels\/slack\/bots\/[A-Z0-9]{2,21}\/(?:disconnect|owner\/revoke)$/.test(url.pathname)
      || /^\/api\/channels\/telegram\/bots\/\d+\/disconnect$/.test(url.pathname)
    )) {
      const operation = url.pathname
        .replace(/^(\/api\/routing\/steptest\/)[A-Za-z0-9_-]{1,80}(\/stop)$/, '$1[id]$2')
        .replace(/^(\/api\/channels\/slack\/bots\/)[A-Z0-9]{2,21}(\/(?:disconnect|owner\/revoke))$/, '$1[id]$2')
        .replace(/^(\/api\/channels\/telegram\/bots\/)\d+(\/disconnect)$/, '$1[id]$2');
      auditNonBlocking('route', method + ' ' + operation);
      return null;
    }
    if (method === 'POST' && url.pathname === '/api/channels/handoff') {
      auditNonBlocking('route', 'POST /api/channels/handoff');
      return null;
    }
    if (method === 'POST' && ['/api/channels/slack/connect', '/api/channels/slack/owner/pair', '/api/channels/slack/bots/connect'].includes(url.pathname)
        || (method === 'POST' && /^\/api\/channels\/slack\/bots\/[A-Z0-9]{2,21}\/(?:connect|owner\/pair)$/.test(url.pathname))) {
      try { assertSlackAuthorized('route:' + url.pathname); }
      catch (error) { return error.message; }
      return null;
    }
    const blockedPrefix = /^\/(?:api\/(?:browser|computer|desktop|cua|plugins?|local-voice|tts|stt|realtime|credits|spotify|connectors\/oauth)|plugins|workshop-run)(?:\/|$)/;
    if (blockedPrefix.test(url.pathname)) {
      audit('blocked', 'route', method + ' ' + url.pathname.match(blockedPrefix)[0]);
      return refusal('this service is suspended in local-only mode.').message;
    }
    if (method === 'POST' && ['/api/quests/mint', '/api/quests/notes', '/api/quests/update',
      '/api/quests/confirm'].includes(url.pathname)) {
      if (issue) return refusal('policy storage is unavailable or invalid.').message;
      try { allow('route', method + ' ' + url.pathname); }
      catch (error) { return error.message; }
      return null;
    }
    if (url.pathname.startsWith('/api/') && method !== 'GET' && method !== 'HEAD' && method !== 'OPTIONS'
        && !LOCAL_POST_ROUTES.has(url.pathname)) {
      audit('blocked', 'route', method + ' /api/[unapproved]');
      return refusal('this command is not an approved local-only operation.').message;
    }
    return null;
  }
  async function fetchGuard(fetchImpl, input, init) {
    if (!enabled()) return fetchImpl(input, init);
    if (issue) deny('policy storage is unavailable or invalid.');
    const address = typeof input === 'string' || input instanceof URL ? String(input) : input.url;
    if (!localEndpoint(address)) deny('outbound network access is not a verified zero-cost local operation.');
    const url = new URL(address);
    const method = String(init?.method || input?.method || 'GET').toUpperCase();
    const read = method === 'GET' && ['/api/tags', '/api/ps', '/api/version', '/v1/models'].includes(url.pathname);
    const inference = method === 'POST' && ['/api/chat', '/api/generate', '/v1/chat/completions', '/api/show'].includes(url.pathname);
    if (!read && !inference) deny('this local endpoint is not approved for strict finance.');
    if (inference) {
      let body;
      try { body = JSON.parse(init?.body); } catch (_) { deny('inference request must contain an inspectable model.'); }
      assertProvider('ollama', address, { model: body.model || body.name });
    }
    allow('network', method + ' ' + url.pathname);
    // Do not follow a redirect out of the local, verified boundary.
    const response = await fetchImpl(input, { ...init, redirect: 'manual' });
    if (response.status >= 300 && response.status < 400) deny('redirects are not permitted for local-only inference.');
    return response;
  }
  function status(ledger, now) {
    let slackException = false, slackExceptionError = null;
    try { slackException = typeof opts.slackAuthorized === 'function' && opts.slackAuthorized() === true; }
    catch (error) { slackExceptionError = 'Slack authorization storage is unavailable or invalid.'; }
    const result = {
      enabled: enabled(), mode: enabled() ? 'local-only' : 'off',
      policy: { ...POLICY }, localModels: config ? config.localModels.slice() : [],
      positiveCostAdapters: 0, slackException, slackExceptionError,
      paidAdmission: enabled() ? 'blocked-no-guaranteed-maximum' : 'legacy-governor-only',
      reservations: { usd: enabled() ? 0 : null, explanation: enabled()
        ? (slackException
          ? 'Verified local inference requires $0; the explicitly authorized Slack connector has unverified charges outside these reservations.'
          : 'No positive-cost operation is admitted; verified local inference requires $0.')
        : 'Strict finance is not enabled; no strict reservations are maintained.' },
      error: issue, accountingKnown: false, periods: null,
      enforcement: { state: enabled() ? (issue ? 'LOCKED' : 'GUARDING') : 'DISABLED',
        mechanism: 'Synchronous pre-dispatch interception, not an AI monitoring loop.',
        independentOfAdviser: true, audit: opts.audit ? opts.audit.snapshot() : null,
        migration: migration && typeof migration.status === 'function' ? migration.status() : null },
      coverage: 'Starnet runtime only. Existing subscriptions, manual purchases and other applications are outside this gate.',
    };
    if (enabled() && result.enforcement.audit && !result.enforcement.audit.durable) result.enforcement.state = 'DEGRADED';
    try {
      const health = ledger.health();
      if (!health.complete || !health.durable) throw new Error('Spend accounting is incomplete or not durable.');
      const totals = calendarTotals(ledger.all(), now);
      result.periods = Object.fromEntries(['day', 'week', 'month'].map(scope => [scope, {
        period: totals.keys[scope], cap: POLICY[scope], spent: totals.usd[scope],
        remaining: Math.max(0, POLICY[scope] - totals.usd[scope]),
        reached: totals.usd[scope] >= POLICY[scope],
      }]));
      result.accountingKnown = true;
    } catch (error) {
      result.accountingError = error.message;
    }
    return result;
  }
  return {
    enabled,
    isVerifiedZeroCostProvider,
    assertProvider: withShadow('provider', assertProvider),
    assertTool: withShadow('tool', assertTool),
    assertProcess: withShadow('process', assertProcess),
    assertAutonomyStandDown: withShadow('route', assertAutonomyStandDown),
    assertLoopStop: withShadow('route', assertLoopStop),
    assertCronDisarm: withShadow('route', assertCronDisarm),
    assertRoutinePause: withShadow('route', assertRoutinePause),
    assertChannelDisconnect: withShadow('route', assertChannelDisconnect),
    assertRemoteStop: withShadow('route', assertRemoteStop),
    assertSlackReviewAction: withShadow('authorization', assertSlackReviewAction),
    assertSlackAuthorizationChange: withShadow('authorization', assertSlackAuthorizationChange),
    assertSlackAuthorized: withShadow('authorization', assertSlackAuthorized),
    assertSlackSocket: withShadow('authorization', assertSlackSocket),
    slackFetch: withShadow('network', slackFetch),
    routeRefusal: withShadow('route', routeRefusal, value => typeof value === 'string' && value.length > 0),
    fetch: withShadow('network', fetchGuard),
    status
  };
}
module.exports = { POLICY, CODE, validateConfig, periodKeys, calendarTotals, makeStrictFinance };
