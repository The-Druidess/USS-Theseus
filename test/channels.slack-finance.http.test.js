'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { SidecarFixture } = require('./helpers/sidecar-fixture.js');
const { makeChannelStore } = require('../sidecar/channels/store.js');
const { enable } = require('../scripts/enable-strict-finance.cjs');

function seedAuthority(host) {
  const agents = [
    { id: 'agent', name: 'COMMANDER', provider: 'ollama', model: 'qwen3.5:4b' },
    { id: 'engineer', name: 'CHIEF ENGINEER', provider: 'ollama', model: 'qwen3.5:4b' },
    { id: 'worker', name: 'RESEARCHER 2', provider: 'ollama', model: 'qwen3.5:4b' }
  ];
  fs.writeFileSync(path.join(host.workspace, 'agent.save.json'), JSON.stringify({
    version: 1, agentId: 'agent', updatedAt: 1, doc: {
      qTerminal: { hierarchy: 'Q - Level 0\nCommander - Level 1\nChief Engineer - Level 2' }, agents
    }
  }));
  fs.writeFileSync(path.join(host.workspace, 'agent.roster.json'), JSON.stringify({
    version: 1, agents: agents.map(a => ({ agentId: a.id, name: a.name, provider: a.provider, model: a.model }))
  }));
}

(async () => {
  const host = SidecarFixture.create({
    entry: path.resolve(__dirname, 'helpers', 'slack-finance-host.cjs'),
    env: { STARNET_LIVE_PRICES: '0', STARNET_AUX_BUDGET: '0' }
  });
  const callsFile = path.join(host.workspace, 'slack-test-calls.jsonl');
  const store = makeChannelStore({ fs, pathMod: path, root: path.join(host.workspace, 'channels'), clock: { now: () => 1000 } });
  store.saveChatRecord('D1', { channel: 'slack', chatId: 'D1', agentId: 'worker', streamId: 'stream1', approvals: false });
  const calls = () => fs.existsSync(callsFile)
    ? fs.readFileSync(callsFile, 'utf8').trim().split('\n').map(line => JSON.parse(line)) : [];
  const connect = () => host.json('POST', '/api/channels/slack/bots/connect', {
    token: 'xoxb-fake xapp-fake', agentId: 'agent', provider: 'ollama', model: 'qwen3.5:4b'
  });
  const legacyConnect = () => host.json('POST', '/api/channels/slack/connect', {
    token: 'xoxb-fake xapp-fake', agentId: 'agent', provider: 'ollama', model: 'qwen3.5:4b'
  });
  try {
    enable(host.workspace, ['qwen3.5:4b']);
    seedAuthority(host);
    await host.start();
    const binding = { channel: 'slack', chatId: 'D1', streamId: 'stream1', agentId: 'agent' };
    const unauthenticated = await host.request('/api/channels/handoff', {
      method: 'POST', headers: { 'X-StarNet-Token': '', 'Content-Type': 'application/json' },
      body: JSON.stringify(binding)
    });
    assert.equal(unauthenticated.status, 403, 'finance exception does not bypass local authentication');
    assert.equal(store.getChatRecord('D1').agentId, 'worker');
    const handoff = await host.json('POST', '/api/channels/handoff', binding);
    assert.equal(handoff.status, 200, 'Strict Finance permits authenticated local rebinding');
    assert.equal(handoff.body.agentId, 'agent');
    assert.equal(handoff.body.streamId, 'stream1');
    assert.equal(store.getChatRecord('D1').agentId, 'agent');
    assert.equal(store.getChatRecord('D1').streamId, 'stream1');
    assert.equal(store.getChatRecord('D1').approvals, false);
    const refused = await host.json('POST', '/api/channels/handoff', { ...binding, agentId: 'worker' });
    assert.equal(refused.status, 403, 'unverified factory workers cannot be bound');
    assert.equal(store.getChatRecord('D1').agentId, 'agent');
    assert.equal((await connect()).status, 423);
    assert.deepEqual(calls(), []);
    assert.equal((await host.json('POST', '/api/channels/slack/authorization', { authorized: true, confirm: true })).status, 200);
    assert.equal((await host.json('GET', '/api/finance/strict')).body.slackException, true);
    const connected = await connect();
    assert.equal(connected.status, 200, JSON.stringify(connected.body));
    assert.equal((await legacyConnect()).status, 409, 'shared Slack identity setup is rejected in favor of per-agent apps');
    const reassignment = await host.json('POST', '/api/channels/slack/bots/connect', {
      token: 'xoxb-fake xapp-fake', provider: 'ollama', model: 'qwen3.5:4b', agentId: 'engineer'
    });
    assert.equal(reassignment.status, 409, 'a confirmed Slack bot id cannot be reassigned to another verified agent');
    const workerConnect = await host.json('POST', '/api/channels/slack/bots/connect', {
      token: 'xoxb-fake xapp-fake', provider: 'ollama', model: 'qwen3.5:4b', agentId: 'worker'
    });
    assert.equal(workerConnect.status, 403, 'connector cannot bind an unverified worker');
    const workerSync = await host.json('POST', '/api/channels/slack/sync', { agentId: 'worker' });
    assert.equal(workerSync.status, 423, 'Strict Finance blocks the legacy Slack sync route');
    for (let i = 0; i < 80 && !calls().some(call => call.socket); i++) await new Promise(resolve => setTimeout(resolve, 25));
    assert.ok(calls().some(call => call.url === 'https://slack.com/api/apps.connections.open' && call.redirect === 'manual'));
    assert.ok(calls().some(call => call.socket === 'wss-primary.slack.com'));
    assert.equal((await host.json('POST', '/api/channels/slack/disconnect', {})).status, 200);
    const disconnected = await host.json('GET', '/api/channels/status');
    assert.equal(disconnected.body.slack.agentBots[0].enabled, false, 'global disconnect durably disables per-agent Slack bots');
    assert.equal(disconnected.body.slack.agentBots[0].connected, false, 'global disconnect stops per-agent transports');
    assert.equal((await host.json('POST', '/api/channels/slack/bots/B123ABC/connect', {})).status, 200,
      'the identity-bound bot can be explicitly reconnected');
    assert.equal((await host.json('POST', '/api/halt', {})).status, 200);
    assert.equal((await connect()).status, 409);
    const callsBeforeHaltedResume = calls().length;
    assert.equal((await host.json('POST', '/api/channels/slack/bots/B123ABC/connect', {})).status, 409,
      'E-STOP blocks per-agent reconnect before any Slack credential probe');
    assert.equal(calls().length, callsBeforeHaltedResume);
    await host.restart();
    assert.equal(store.getChatRecord('D1').agentId, 'agent', 'handoff survives restart');
    assert.equal(store.getChatRecord('D1').streamId, 'stream1', 'handoff preserves the workstream');
    assert.equal((await connect()).status, 409, 'restart retains the E-STOP gate');
    assert.equal((await host.json('POST', '/api/channels/slack/authorization', { authorized: false, confirm: true })).status, 200);
    assert.equal((await host.json('GET', '/api/finance/strict')).body.slackException, false);
    fs.writeFileSync(path.join(host.workspace, 'slack-finance-authorization.json'), '{invalid');
    assert.equal((await connect()).status, 423, 'corrupt authorization cannot admit a connection');
    assert.ok((await host.json('GET', '/api/channels/status')).body.slack.financeAuthorizationError);
    assert.equal((await host.json('POST', '/api/channels/slack/authorization', { authorized: false, confirm: true })).status, 200,
      'revocation remains available with a damaged authorization');
    console.log('PASS Slack finance: scoped fake transport, persisted authorization and E-STOP');
  } finally { await host.dispose(); }
  const damaged = SidecarFixture.create({
    env: { STARNET_LIVE_PRICES: '0', STARNET_AUX_BUDGET: '0' }
  });
  try {
    fs.writeFileSync(path.join(damaged.workspace, 'strict-finance.json'), '{invalid');
    seedAuthority(damaged);
    await damaged.start();
    const binding = { channel: 'slack', chatId: 'D2', streamId: 'stream2', agentId: 'agent' };
    const handoff = await damaged.json('POST', '/api/channels/handoff', binding);
    assert.equal(handoff.status, 200, 'damaged finance policy cannot block local handoff');
    assert.equal(handoff.body.agentId, 'agent');
    assert.equal((await damaged.json('POST', '/api/browser/view/open', {})).status, 423,
      'damaged finance policy still blocks unrelated services');
    assert.equal((await damaged.json('POST', '/api/channels/slack/bots/connect', {})).status, 423,
      'handoff does not authorize Slack connectivity');
  } finally { await damaged.dispose(); }
  const normal = SidecarFixture.create({
    entry: path.resolve(__dirname, 'helpers', 'slack-finance-host.cjs'),
    env: { STARNET_LIVE_PRICES: '0', STARNET_AUX_BUDGET: '0' }
  });
  try {
    seedAuthority(normal);
    await normal.start();
    assert.equal((await normal.json('POST', '/api/channels/slack/bots/connect', {
      token: 'xoxb-fake xapp-fake', provider: 'ollama', model: 'qwen3.5:4b', agentId: 'agent'
    })).status, 200);
    assert.equal((await normal.json('POST', '/api/channels/slack/sync', { agentId: 'worker' })).status, 409,
      'legacy connector sync cannot rebind any Slack identity');
  } finally { await normal.dispose(); }
})().catch(error => { console.error(error); process.exitCode = 1; });
