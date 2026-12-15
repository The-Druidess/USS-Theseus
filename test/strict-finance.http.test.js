'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const http = require('node:http');
const { SidecarFixture } = require('./helpers/sidecar-fixture.js');
const { enable } = require('../scripts/enable-strict-finance.cjs');

(async () => {
  let paidCalls = 0;
  const paid = http.createServer((_req, res) => { paidCalls++; res.end('{}'); });
  await new Promise(resolve => paid.listen(0, '127.0.0.1', resolve));
  const paidBase = 'http://127.0.0.1:' + paid.address().port + '/v1';
  const f = SidecarFixture.create({
    entry: path.resolve(__dirname, 'helpers', 'strict-finance-host.cjs'),
    env: { STARNET_LIVE_PRICES: '0', STARNET_AUX_BUDGET: '0', STARNET_DEFAULT_MODEL: 'qwen3.5:4b',
      STARNET_DEFAULT_PROVIDER: 'ollama', STARNET_OLLAMA_BASE: 'http://127.0.0.1:11434/v1' },
  });
  const policyFile = path.join(f.workspace, 'strict-finance.json');
  const callsFile = path.join(f.workspace, 'inference-calls.jsonl');
  const calls = () => fs.existsSync(callsFile) ? fs.readFileSync(callsFile, 'utf8').trim().split('\n').map(line => JSON.parse(line)) : [];
  const run = body => f.json('POST', '/api/run', {
    agentId: 'finance-test', isTask: false, approval: 'full', provider: 'ollama',
    model: 'qwen3.5:4b', baseUrl: 'http://127.0.0.1:11434/v1',
    messages: [{ role: 'user', content: 'Say one short sentence. No tools.' }], ...body,
  }, { signal: AbortSignal.timeout(20000) });
  try {
    enable(f.workspace, ['qwen3.5:4b']);
    fs.writeFileSync(path.join(f.workspace, 'finance-mode.json'), JSON.stringify({
      version: 1, mode: 'allow-list', shadow: true, shadowStartedAt: Date.now()
    }));
    await f.start();
    const status = await f.json('GET', '/api/finance/strict');
    assert.equal(status.status, 200);
    assert.equal(status.body.enabled, true);
    assert.equal(status.body.mode, 'local-only');
    assert.deepEqual(status.body.policy, { day: 50, week: 500, month: 1000, timezone: 'America/Phoenix' });
    assert.equal(status.body.positiveCostAdapters, 0);
    assert.equal(status.body.enforcement.state, 'GUARDING');
    assert.equal(status.body.enforcement.audit.durable, true);
    assert.equal((await f.json('GET', '/api/spotify/status')).status, 200);
    assert.equal((await f.json('POST', '/api/activity', {})).status, 200);
    assert.equal((await f.json('POST', '/api/station/claim', { id: 'not-an-active-command' })).status, 409,
      'strict finance admits the local claim route without granting an unknown command');
    const currentPosture = (await f.json('GET', '/api/autonomy/posture')).body.summary;
    const wait = { posture: { v: 1, initiative: 'wait', reach: currentPosture.reach,
      leashPerDay: currentPosture.leashPerDay }, resumeHalt: false };
    assert.equal((await f.json('POST', '/api/autonomy/posture', {
      posture: { ...wait.posture, initiative: 'free' }, resumeHalt: false
    })).status, 423, 'the finance guard rejects widening autonomy');
    const halt = await f.json('POST', '/api/halt', {});
    assert.equal(halt.status, 200);
    assert.equal((await f.json('POST', '/api/loops/control', { action: 'stop', id: 'missing' })).status, 404,
      'finance admits a loop stop without bypassing normal loop checks');
    assert.equal((await f.json('POST', '/api/loops/control', { action: 'unhalt' })).status, 423,
      'finance does not admit loop resumption');
    const disarm = await f.json('POST', '/api/cron/arm', { enabled: false });
    assert.equal(disarm.status, 200);
    assert.equal(disarm.body.halted, true, 'scheduler disarm leaves the E-STOP engaged');
    assert.equal((await f.json('POST', '/api/cron/arm', { enabled: true })).status, 423);
    assert.equal((await f.json('POST', '/api/cron/update', { id: 'missing', patch: { enabled: false } })).status, 404);
    assert.equal((await f.json('POST', '/api/cron/update', { id: 'missing', patch: { enabled: true } })).status, 423);
    assert.equal((await f.json('POST', '/api/cron/update', { id: 'missing', patch: { enabled: false, prompt: 'changed' } })).status, 423);
    assert.equal((await f.json('POST', '/api/remote/enable', { on: false })).status, 200);
    assert.equal((await f.json('POST', '/api/remote/enable', { on: true })).status, 423);
    assert.equal((await f.json('POST', '/api/connectors/oauth/cancel', {})).status, 200);
    for (const channel of ['telegram', 'discord', 'slack', 'matrix', 'signal']) {
      assert.equal((await f.json('POST', '/api/channels/' + channel + '/disconnect', {})).status, 200);
      if (channel !== 'discord') {
        assert.equal((await f.json('POST', '/api/channels/' + channel + '/disconnect', { purge: true })).status, 423);
      }
      assert.equal((await f.json('POST', '/api/channels/' + channel + '/connect', {})).status, 423);
    }
    assert.equal((await f.json('POST', '/api/autonomy/posture', { ...wait, resumeHalt: true })).status, 423,
      'standing down must not lift E-STOP');
    {
      const originalFetch = global.fetch;
      const previousAutonomy = global.Autonomy, previousStorage = global.localStorage;
      global.Autonomy = require('../frontend/app/autonomy.js');
      global.localStorage = { getItem: () => null, setItem() {}, removeItem() {} };
      global.fetch = (url, options) => {
        if (typeof url !== 'string' || !url.startsWith('/')) return originalFetch(url, options);
        const headers = { ...options?.headers, Origin: f.baseUrl, 'X-StarNet-Token': f.token };
        return originalFetch(f.baseUrl + url, { ...options, headers });
      };
      try {
        const { AutonomyStore } = require('../frontend/app/autonomystore.js');
        assert.equal((await AutonomyStore.setInitiative('wait')).ok, true, 'the UI WAIT control works under finance and E-STOP');
        assert.equal((await AutonomyStore.applyPreset('wait')).ok, true, 'the UI WAIT preset works under finance and E-STOP');
      } finally {
        global.fetch = originalFetch;
        global.Autonomy = previousAutonomy;
        global.localStorage = previousStorage;
      }
    }
    assert.equal((await f.json('GET', '/api/autonomy/posture')).body.summary.initiative, 'wait');
    assert.equal((await f.json('GET', '/api/halt')).body.halted, true, 'WAIT leaves E-STOP engaged');
    assert.equal((await f.json('POST', '/api/halt/resume', { confirm: true })).status, 200);
    const mission = await f.json('POST', '/api/quests/mint', {
      title: 'Security follow-up', desc: 'Review Q authentication.', agentId: 'security',
      kind: 'user', createdBy: 'Q', urgency: 'yellow', contract: { type: 'attest', key: '' }
    });
    assert.equal(mission.status, 200);
    assert.equal(mission.body.ok, true);
    let quests = (await f.json('GET', '/api/quests')).body.quests;
    assert.equal(quests.find(q => q.id === mission.body.id).urgency, 'yellow');
    const treasury = await f.json('POST', '/api/quests/mint', {
      title: 'Treasury follow-up', agentId: 'treasurer', kind: 'user',
      createdBy: 'Q', urgency: 'red', contract: { type: 'attest', key: '' }
    });
    assert.equal(treasury.status, 200);
    assert.equal(treasury.body.ok, true);
    const proposal = await f.json('POST', '/api/quests/update', {
      id: mission.body.id, op: 'attest', agentId: 'security',
      evidence: 'Reviewed the Q authentication flow and recorded findings.'
    });
    assert.equal(proposal.status, 200);
    assert.equal(proposal.body.ok, true, 'finance admits an attestation proposal');
    let updated = (await f.json('GET', '/api/quests')).body.quests.find(q => q.id === mission.body.id);
    assert.equal(updated.status, 'open', 'an attestation proposal does not complete the quest');
    assert.equal(updated.attest.confirmed, null, 'the proposal still awaits Commander confirmation');
    assert.equal((await f.json('POST', '/api/quests/confirm', { id: mission.body.id, ok: true })).status, 200);
    updated = (await f.json('GET', '/api/quests')).body.quests.find(q => q.id === mission.body.id);
    assert.equal(updated.status, 'done', 'the quest completes only after the separate confirmation');
    assert.equal(calls().length, 0, 'creating a mission does not start inference');
    assert.throws(() => enable(f.workspace, ['other:latest']), /ownership is busy/, 'cannot activate/change policy under a live sidecar');
    assert.match((await run({})).text, /Local finance check complete/);
    assert.equal((await f.json('GET', '/api/finance/directive')).body.active, null);
    const directive = { title: 'F-00 Financial Authority Directive', text: 'Refer financial decisions to Q.' };
    const directActivation = await f.json('POST', '/api/finance/directive', { ...directive, confirm: true });
    assert.equal(directActivation.status, 423, 'the legacy direct-activation route is blocked by strict finance');
    assert.equal(directActivation.body.code, 'strict_finance_blocked');
    const noDirect = await f.json('POST', '/api/q/deployments', { action: 'invalid' });
    assert.equal(noDirect.status, 400, 'Q deployments reach their own validation, not the finance allow-list');
    assert.match(noDirect.body.error, /Unknown directive action/);
    assert.equal((await f.json('POST', '/api/finance/directive', directive)).status, 423, 'direct activation remains blocked without a confirmation flag');
    const activation = await f.json('POST', '/api/q/deployments', { action: 'create', key: 'custom:q1', title: directive.title, text: directive.text });
    assert.equal(activation.status, 400, 'Q deployment still enforces the saved-draft and COMMS authority checks');
    assert.match((await run({})).text, /Local finance check complete/);
    assert(!calls().some(call => call.system.includes(directive.text)), 'a rejected direct activation does not change run context');
    const before = calls().length;
    assert(before > 0, 'approved local inference actually reached its adapter');
    for (const body of [
      { provider: 'openrouter', model: 'paid/test', key: 'fixture-key', baseUrl: paidBase },
      { provider: 'ollama', model: 'remote:cloud' },
      { provider: 'ollama', model: 'other:latest' },
      { provider: 'ollama', baseUrl: paidBase },
    ]) assert.match((await run(body)).text, /Strict finance/, JSON.stringify(body));
    assert.equal(paidCalls, 0, 'primary/cloud/custom-base runs never reached the upstream');
    const shadow = (await f.json('GET', '/api/finance/strict')).body.enforcement.migration;
    assert.equal(shadow.shadow, true);
    assert.ok(shadow.shadowLog.comparisons.deny_deny >= 1,
      'shadow observation does not override the legacy strict-finance refusal');
    assert.equal(calls().length, before, 'unapproved local model did not reach Ollama');
    for (const route of ['/api/tts', '/api/plugins', '/api/browser/view/click', '/api/connectors/test/connect', '/api/budget/resume']) {
      const denied = await f.json('POST', route, {});
      assert.equal(denied.status, 423, route);
      assert.equal(denied.body.code, 'strict_finance_blocked');
    }
    await f.json('POST', '/api/budget/caps', { perRun: 0, perAgent: 0, perDay: 0, global: 0 });
    assert.match((await run({ provider: 'openrouter', model: 'paid/test', key: 'fixture-key', baseUrl: paidBase })).text, /Strict finance/);
    assert.equal(paidCalls, 0, 'zero/unlimited legacy caps cannot bypass strict finance');
    const budget = (await f.json('GET', '/api/budget/status')).body;
    assert.equal(budget.strictFinance.enabled, true);
    assert.equal(budget.strictFinance.reservations.usd, 0);
    const recorded = budget.strictFinance.enforcement.audit;
    assert(recorded.counts.allowed > 0 && recorded.counts.blocked > 0, 'actual admissions and refusals reach the durable audit');
    await f.restart();
    const restarted = (await f.json('GET', '/api/finance/strict')).body;
    assert.equal((await f.json('GET', '/api/finance/directive')).body.active, null, 'a direct activation refusal persists across restart');
    assert.match((await run({})).text, /Local finance check complete/);
    assert(!calls().at(-1).system.includes(directive.text), 'rejected F-00 text is absent after restart');
    const directiveFile = path.join(f.workspace, 'finance-directive.json');
    fs.writeFileSync(path.join(f.workspace, 'finance-directive.required'), 'F-00\n');
    fs.writeFileSync(directiveFile, '{broken');
    assert.equal((await f.json('GET', '/api/finance/directive')).status, 503, 'corrupt F-00 is reported');
    const beforeCorruptRun = calls().length;
    const failedRun = await run({});
    assert.equal(failedRun.status, 503);
    assert.match(failedRun.text, /finance directive is unavailable/i);
    assert.equal(calls().length, beforeCorruptRun, 'corrupt active F-00 must not be silently omitted from an agent run');
    quests = (await f.json('GET', '/api/quests')).body.quests;
    assert.equal(quests.find(q => q.id === mission.body.id).urgency, 'yellow', 'mission and urgency survive restart');
    assert.equal(quests.find(q => q.id === treasury.body.id).urgency, 'red', 'red urgency survives restart');
    assert.equal(restarted.enabled, true, 'policy survives restart');
    assert(restarted.enforcement.audit.counts.allowed >= recorded.counts.allowed);
    assert(restarted.enforcement.audit.counts.blocked >= recorded.counts.blocked, 'restart cannot erase blocked decisions');
    await f.stop();
    fs.writeFileSync(policyFile, '{corrupt');
    await f.start();
    const broken = (await f.json('GET', '/api/finance/strict')).body;
    assert.equal(broken.enabled, true);
    assert(broken.error);
    assert.deepEqual(broken.localModels, []);
    assert.match((await run({})).text, /finance directive is unavailable/i);
    assert.equal(paidCalls, 0, 'invalid policy never fails open');
    await f.stop();
    fs.writeFileSync(policyFile, 'null');
    await f.start();
    assert.equal((await f.json('GET', '/api/finance/strict')).body.enabled, true, 'JSON null is invalid, not an absent policy');
    const quit = await f.json('POST', '/api/lifecycle/quit', {});
    assert.equal(quit.status, 202, 'finance policy failure must not block graceful shutdown');
    assert.equal(quit.body.shuttingDown, true);
    console.log('strict-finance HTTP: F-00 deployment-only activation, local COMMS, cloud/custom model refusal, API locks, legacy-cap independence and fail-closed restart PASS');
  } finally {
    await f.dispose();
    await new Promise(resolve => paid.close(resolve));
  }

  const delegated = SidecarFixture.create({
    entry: path.resolve(__dirname, 'helpers', 'strict-finance-host.cjs'),
    env: { STARNET_LIVE_PRICES: '0', STARNET_AUX_BUDGET: '0', STARNET_TEST_DELEGATION: '1',
      STARNET_DEFAULT_MODEL: 'qwen3.5:4b', STARNET_DEFAULT_PROVIDER: 'ollama',
      STARNET_OLLAMA_BASE: 'http://127.0.0.1:11434/v1', SKYNET_FULL_ACCESS: '1' },
  });
  try {
    enable(delegated.workspace, ['qwen3.5:4b']);
    await delegated.start();
    const roster = await delegated.json('POST', '/api/roster', { agents: [
      { agentId: 'agent', name: 'COMMANDER', system: 'FINANCE_TEST_LEAD', model: 'qwen3.5:4b', provider: 'ollama' },
      { agentId: 'researcher', name: 'RESEARCHER', system: 'FINANCE_TEST_WORKER', model: 'qwen3.5:4b', provider: 'ollama' }
    ] });
    assert.equal(roster.status, 200);
    const result = await delegated.json('POST', '/api/run', {
      agentId: 'agent', isTask: true, approval: 'full', provider: 'ollama', model: 'qwen3.5:4b',
      baseUrl: 'http://127.0.0.1:11434/v1', system: 'FINANCE_TEST_LEAD',
      messages: [{ role: 'user', content: 'Delegate the review to the researcher.' }]
    }, { signal: AbortSignal.timeout(30000) });
    assert.match(result.text, /Delegation finished/, 'the lead completes a real delegated run');
    const records = fs.readFileSync(path.join(delegated.workspace, 'inference-calls.jsonl'), 'utf8')
      .trim().split('\n').map(line => JSON.parse(line));
    const worker = records.filter(record => record.system.includes('FINANCE_TEST_WORKER'));
    assert(worker.length >= 2, 'the worker actually reached the local inference adapter');
    assert(worker.some(record => record.toolResults.some(text => /Strict finance/.test(text))),
      'the worker received the actual finance refusal for its write');
    assert.equal(fs.existsSync(path.join(delegated.workspace, 'researcher', 'should-not-exist.txt')), false,
      'the rejected worker write did not create a file');
    assert.equal((await delegated.json('POST', '/api/roster', { agents: [
      { agentId: 'agent', name: 'COMMANDER', system: 'FINANCE_TEST_LEAD', model: 'qwen3.5:4b', provider: 'ollama' },
      { agentId: 'researcher', name: 'RESEARCHER', system: 'FINANCE_TEST_WORKER', model: 'unapproved:latest', provider: 'ollama' }
    ] })).status, 200);
    await delegated.json('POST', '/api/run', {
      agentId: 'agent', isTask: true, approval: 'full', provider: 'ollama', model: 'qwen3.5:4b',
      baseUrl: 'http://127.0.0.1:11434/v1', system: 'FINANCE_TEST_LEAD',
      messages: [{ role: 'user', content: 'Delegate the review to the researcher.' }]
    }, { signal: AbortSignal.timeout(30000) });
    const later = fs.readFileSync(path.join(delegated.workspace, 'inference-calls.jsonl'), 'utf8')
      .trim().split('\n').map(line => JSON.parse(line));
    assert.equal(later.filter(record => record.system.includes('FINANCE_TEST_WORKER')).length, worker.length,
      'an unapproved pinned model never starts a worker inference');
    assert(later.slice(records.length).some(record => record.toolResults.some(text => /worker not started.*Strict finance/.test(text))),
      'the lead sees the worker model refusal');
    assert.equal((await delegated.json('POST', '/api/roster', { agents: [
      { agentId: 'agent', name: 'COMMANDER', system: 'FINANCE_TEST_LEAD', model: 'qwen3.5:4b', provider: 'ollama' },
      { agentId: 'researcher', name: 'RESEARCHER', system: 'FINANCE_TEST_WORKER', provider: 'openrouter' }
    ] })).status, 200);
    await delegated.json('POST', '/api/run', {
      agentId: 'agent', isTask: true, approval: 'full', provider: 'ollama', model: 'qwen3.5:4b',
      baseUrl: 'http://127.0.0.1:11434/v1', system: 'FINANCE_TEST_LEAD',
      messages: [{ role: 'user', content: 'Delegate the review to the researcher.' }]
    }, { signal: AbortSignal.timeout(30000) });
    const providerOnly = fs.readFileSync(path.join(delegated.workspace, 'inference-calls.jsonl'), 'utf8')
      .trim().split('\n').map(line => JSON.parse(line));
    assert.equal(providerOnly.filter(record => record.system.includes('FINANCE_TEST_WORKER')).length, worker.length,
      'a provider-only pin cannot start with a silently substituted local model');
    assert(providerOnly.slice(later.length).some(record => record.toolResults.some(text => /worker not started.*Strict finance/.test(text))),
      'the lead sees the provider-only fallback refusal');
  } finally { await delegated.dispose(); }
})().catch(error => { console.error(error); process.exitCode = 1; });
