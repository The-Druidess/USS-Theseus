'use strict';
const assert = require('node:assert/strict');
const path = require('node:path');
const crypto = require('node:crypto');
const { makeChannelStore } = require('../sidecar/channels/store.js');
const { makeChannelHub } = require('../sidecar/channels/hub.js');
const { makeConsentWait } = require('../sidecar/consentwait.js');
const { makeStrictFinance, POLICY } = require('../sidecar/strict-finance.js');
const { makeRegistry, attachFinancialGuard } = require('../sidecar/tools/registry.js');
const { makeStationTools } = require('../sidecar/tools/builtin/station.js');

function memFs() {
  const files = new Map();
  return {
    files,
    readFileSync(p) { if (!files.has(p)) { const e = new Error('not found'); e.code = 'ENOENT'; throw e; } return files.get(p); },
    writeFileSync(p, data) { files.set(p, String(data)); },
    renameSync(a, b) { if (!files.has(a)) throw new Error('not found'); files.set(b, files.get(a)); files.delete(a); },
    mkdirSync() {}
  };
}
const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));
async function waitFor(fn) {
  for (let i = 0; i < 200; i++) { if (fn()) return; await sleep(5); }
  throw new Error('timed out waiting for test condition');
}
function fixture(options = {}) {
  const fs = memFs();
  const store = makeChannelStore({ fs, pathMod: path, root: path.join('test', 'channels'), clock: { now: () => 1000 } });
  const pending = new Map(), sent = [], decisions = [];
  let messageId = 0;
  const hostAsk = o => {
    let rows = pending.get(o.runId);
    if (!rows) { rows = new Map(); pending.set(o.runId, rows); }
    return makeConsentWait({
      pending: rows, signal: o.signal, timeoutMs: options.timeout || 1000, extendMs: 100,
      uuid: () => crypto.randomUUID(),
      emitPrompt: promptId => o.onPrompt(promptId, { tool: o.call.name, scope: o.tool.scope, argsFull: JSON.stringify(o.call.args) })
    }).ask();
  };
  const resolve = (runId, promptId, decision) => {
    const finish = pending.get(runId) && pending.get(runId).get(promptId);
    if (!finish) return false;
    finish(decision);
    return true;
  };
  const hub = makeChannelHub({
    channel: 'slack', store, newId: () => crypto.randomUUID(),
    authorizeSlackAgent: options.authorize || (() => ({ ok: true })),
    isOwner: m => m.userId === 'owner',
    roster: () => [{ agentId: 'agent', name: 'COMMANDER' }, { agentId: 'worker', name: 'WORKER' }],
    secrets: () => ({ key: 'k', model: 'm', configured: true, agentId: 'agent' }),
    classify: () => false, askConsent: hostAsk, resolveConsent: resolve,
    resolveAgent: options.resolveAgent,
    lineOriginFor: options.lineOriginFor,
    chain: options.chain,
    send: async (chatId, text) => {
      sent.push({ chatId, text });
      if (options.failPrompt && text.startsWith('Permission needed:')) return { ok: false, retryable: false };
      if (options.waitPrompt && text.startsWith('Permission needed:')) await options.waitPrompt;
      return { ok: true, messageId: String(++messageId) };
    },
    runOnce: options.runOnce || (async o => {
      const result = await o.prompt({ name: 'fs.write', args: { path: options.long ? 'x'.repeat(5000) : 'notes.md' } }, { scope: 'write' });
      decisions.push({ chatId: o.deliveryOrigin.chatId, result });
      o.emit('agent.token', { delta: 'done' });
      o.emit('agent.run.end', { reason: 'done' });
    })
  });
  function inbound(chatId, text, userId = 'owner', extra = {}) {
    return hub.onInbound(Object.assign({ chatId, chatType: 'dm', userId, text, messageId: 'in-' + (++messageId) }, extra));
  }
  function optIn(chatId) { store.saveChatRecord(chatId, { channel: 'slack', agentId: 'agent', approvals: true }); }
  async function tokenFor(chatId) {
    await waitFor(() => sent.some(s => s.chatId === chatId && s.text.startsWith('Permission needed:'))
      && store.loadOutbox('slack').length === 0);
    await sleep(5);
    return /permission allow ([A-Za-z0-9_-]+)/.exec(sent.find(s => s.chatId === chatId && s.text.startsWith('Permission needed:')).text)[1];
  }
  return { hub, store, fs, sent, decisions, pending, inbound, optIn, tokenFor };
}

(async () => {
  {
    let routed = 0, chained = 0, run;
    const f = fixture({
      authorize: id => ({ ok: id === 'agent' }),
      resolveAgent: () => { routed++; return { agentId: 'worker', dockId: 'bay1' }; },
      lineOriginFor: () => 'factory-line',
      chain: { advance: async () => { chained++; return { text: 'wrong agent' }; } },
      runOnce: async o => { run = o; o.emit('agent.token', { delta: 'ready' }); o.emit('agent.run.end', { reason: 'done' }); }
    });
    f.store.saveChatRecord('D1', { channel: 'slack', agentId: 'agent', streamId: 'stream1' });
    await f.inbound('D1', 'hello');
    assert.equal(run.agentId, 'agent', 'Slack keeps its explicit Commander binding');
    assert.equal(run.lineId, undefined, 'Slack does not acquire a factory line');
    assert.equal(routed, 0, 'Slack does not consult the floor router');
    assert.equal(chained, 0, 'Slack does not advance a factory workflow');
    assert.equal(f.store.getChatRecord('D1').agentId, 'agent');
    f.hub.close();
  }
  {
    const f = fixture();
    f.optIn('D1');
    f.fs.files.set(f.store._internals.chatMapFile(), '{invalid');
    assert.throws(() => f.inbound('D1', 'hello'), /chat map is corrupt/);
    assert.equal(f.decisions.length, 0, 'a corrupt chat map cannot fall back to another agent');
    f.hub.close();
  }
  {
    const f = fixture({ authorize: id => ({ ok: id === 'agent' }) });
    const direct = await f.hub.sendDirect('D1', 'hello', { idempotencyKey: 'a'.repeat(64) });
    assert.equal(direct.ok, false, 'unknown direct sender and recipient cannot send');
    f.store.pushOutbox({ channel: 'slack', chatId: 'D1', text: 'old reply', reason: 'done' });
    await f.hub._internals.flushOutbox();
    assert.equal(f.store.loadOutbox('slack').length, 1, 'legacy reply without sender proof is retained');
    f.store.saveChatRecord('D1', { channel: 'slack', agentId: 'worker' });
    await f.inbound('D1', 'hello');
    assert.equal(f.decisions.length, 0, 'persisted worker binding cannot start a run');
    assert.match(f.sent[f.sent.length - 1].text, /clearance is not verified/);
    f.store.saveChatRecord('D1', { channel: 'slack', agentId: 'agent' });
    await f.inbound('D1', '/talk worker');
    assert.equal(f.store.getChatRecord('D1').agentId, 'agent', '/talk cannot bind an unverified worker');
    f.hub.close();
  }
  {
    let allowed = true;
    const f = fixture({ authorize: () => ({ ok: allowed }) }); f.optIn('D1');
    const run = f.inbound('D1', 'write');
    const token = await f.tokenFor('D1');
    allowed = false;
    await f.inbound('D1', 'permission allow ' + token);
    await run.catch(() => {});
    assert.equal(f.decisions[0].result, 'deny', 'revoked clearance cannot approve a pending operation');
    f.hub.close();
  }
  {
    const f = fixture();
    await f.inbound('C1', 'approvals on', 'owner', { chatType: 'group' });
    assert.notEqual((f.store.getChatRecord('C1') || {}).approvals, true, 'group chats cannot enable Slack approvals');
    await f.inbound('D1', 'approvals on');
    assert.equal(f.store.getChatRecord('D1').approvals, true, 'owner can opt in from a DM');
    const run = f.inbound('D1', 'write');
    const token = await f.tokenFor('D1');
    await f.inbound('D1', 'permission allow ' + token, 'other');
    await f.inbound('D2', 'permission allow ' + token);
    await f.inbound('D1', 'permission allow ' + token, 'owner', { forwarded: true });
    assert.equal(f.decisions.length, 0, 'wrong sender, chat and forwarded commands cannot decide');
    await f.inbound('D1', 'permission allow ' + token);
    await run;
    assert.equal(f.decisions[0].result, 'once');
    await f.inbound('D1', 'permission allow ' + token);
    assert.match(f.sent[f.sent.length - 1].text, /unavailable or expired/, 'replay cannot approve again');
    f.hub.close();
  }
  {
    const f = fixture();
    const request = { agentId: 'agent', runId: 'app-run', signal: new AbortController().signal,
      call: { name: 'task.manage', args: { task: 'card', action: 'remove' } }, tool: { scope: 'write' } };
    assert.equal(await f.hub.requestCommanderApproval(request), 'deny', 'an unverified owner DM cannot receive a request');
    f.optIn('D1');
    await f.inbound('D1', 'approvals on');
    const waiting = f.hub.requestCommanderApproval(request);
    const token = await f.tokenFor('D1');
    await f.inbound('D1', 'permission allow ' + token, 'other');
    await f.inbound('D1', 'permission allow ' + token);
    const approval = await waiting;
    assert.equal(approval.decision, 'once', 'a non-Slack run receives only the owner’s one-use decision');
    assert.equal(approval.isValid(), true);
    assert.equal(await f.hub.requestCommanderApproval({ ...request, agentId: 'worker' }), 'deny');
    await f.inbound('D1', 'approvals off');
    assert.equal(approval.isValid(), false, 'revoking approvals invalidates an already granted decision');
    assert.equal(await f.hub.requestCommanderApproval(request), 'deny', 'disabled approvals fail closed');
    f.hub.close();
  }
  {
    const f = fixture();
    f.optIn('D1');
    await f.inbound('D1', 'approvals on');
    const request = { agentId: 'agent', runId: 'app-run', signal: new AbortController().signal,
      call: { name: 'task.manage', args: { task: 'card', action: 'remove' } }, tool: { scope: 'write' } };
    const waiting = f.hub.requestCommanderApproval(request);
    const token = await f.tokenFor('D1');
    f.store.saveChatRecord('D1', { agentId: 'worker' });
    await f.inbound('D1', 'permission allow ' + token);
    assert.equal(await waiting, 'deny', 'changing the binding revokes a pending cross-surface request');
    f.hub.close();
  }
  {
    const f = fixture();
    f.optIn('D1');
    await f.inbound('D1', 'approvals on');
    f.fs.files.set(f.store._internals.chatMapFile(), '{invalid');
    const request = { agentId: 'agent', runId: 'app-run', signal: new AbortController().signal,
      call: { name: 'task.manage', args: { task: 'card', action: 'remove' } }, tool: { scope: 'write' } };
    assert.equal(await f.hub.requestCommanderApproval(request), 'deny', 'a corrupt binding cannot be restored from a stale backup');
    f.hub.close();
  }
  {
    const f = fixture();
    f.optIn('D1');
    await f.inbound('D1', 'approvals on');
    const guard = makeStrictFinance({
      read: () => ({ ...POLICY, version: 1, enabled: true, mode: 'local-only', localModels: ['qwen3.5:4b'] }),
      onError() {}
    });
    const requests = [];
    const station = makeStationTools({ station: { request: async (verb, args, options) => {
      if (options && !options.claim()) return { ok: false, error: 'revoked' };
      requests.push({ verb, args }); return { ok: true, result: { changed: true } };
    } } });
    const reg = makeRegistry();
    reg.register(station.taskManageTool);
    attachFinancialGuard((call, tool, ctx) => guard.assertTool(call, tool, ctx));
    try {
      const signal = new AbortController().signal;
      const ctx = { agentId: 'agent', runId: 'app-run', signal, canUse: () => ({ ok: true }),
        requestCommanderApproval: (call, tool) => f.hub.requestCommanderApproval({ agentId: 'agent', runId: 'app-run', signal, call, tool }) };
      const pending = reg.dispatch({ id: 'one', name: 'task.manage', args: { task: 'ws_123', action: 'remove' } }, ctx);
      const token = await f.tokenFor('D1');
      assert.equal(requests.length, 0, 'removal waits for Q');
      await f.inbound('D1', 'permission allow ' + token);
      assert.equal((await pending).isError, false);
      assert.equal(requests.length, 1);
      assert.equal(requests[0].args.exactTaskId, true);
      assert.equal(requests[0].args.task, 'ws_123');
    } finally {
      attachFinancialGuard(null);
      f.hub.close();
    }
  }
  {
    const f = fixture();
    f.optIn('D1');
    await f.inbound('D1', 'approvals on');
    const guard = makeStrictFinance({
      read: () => ({ ...POLICY, version: 1, enabled: true, mode: 'local-only', localModels: ['qwen3.5:4b'] }),
      onError() {}
    });
    const requests = [];
    const station = makeStationTools({ station: { request: async (verb, args, options) => {
      if (options && !options.claim()) return { ok: false, error: 'revoked' };
      requests.push({ verb, args }); return { ok: true, result: { changed: true } };
    } } });
    const reg = makeRegistry();
    reg.register(station.taskManageTool);
    attachFinancialGuard((call, tool, ctx) => guard.assertTool(call, tool, ctx));
    try {
      const signal = new AbortController().signal;
      const ctx = { agentId: 'agent', runId: 'app-run', signal, canUse: () => ({ ok: true }),
        requestCommanderApproval: (call, tool) => f.hub.requestCommanderApproval({ agentId: 'agent', runId: 'app-run', signal, call, tool }),
        beforeToolExecute: async () => { f.store.saveChatRecord('D1', { agentId: 'worker' }); return { ok: true }; } };
      const pending = reg.dispatch({ id: 'one', name: 'task.manage', args: { task: 'ws_123', action: 'remove' } }, ctx);
      const token = await f.tokenFor('D1');
      await f.inbound('D1', 'permission allow ' + token);
      assert.equal((await pending).isError, true, 'binding revocation after approval stops execution');
      assert.equal(requests.length, 0);
    } finally {
      attachFinancialGuard(null);
      f.hub.close();
    }
  }
  {
    const f = fixture();
    f.optIn('D1'); f.optIn('D2');
    const first = f.inbound('D1', 'one'), second = f.inbound('D2', 'two');
    const token1 = await f.tokenFor('D1'), token2 = await f.tokenFor('D2');
    await f.inbound('D2', 'permission deny ' + token2);
    await f.inbound('D1', 'permission allow ' + token1);
    await Promise.all([first, second]);
    assert.deepEqual(Object.fromEntries(f.decisions.map(d => [d.chatId, d.result])), { D1: 'once', D2: 'deny' });
    f.hub.close();
  }
  for (const options of [{ timeout: 20 }, { failPrompt: true }, { long: true }]) {
    const f = fixture(options); f.optIn('D1');
    await f.inbound('D1', 'write');
    assert.equal(f.decisions[0].result, 'deny', 'expiry, delivery failure, and oversized requests deny');
    f.hub.close();
  }
  {
    let release;
    const waitPrompt = new Promise(resolve => { release = resolve; });
    const f = fixture({ waitPrompt }); f.optIn('D1');
    const run = f.inbound('D1', 'write');
    await waitFor(() => f.sent.some(s => s.text.startsWith('Permission needed:')));
    const token = /permission allow ([A-Za-z0-9_-]+)/.exec(f.sent[0].text)[1];
    await f.inbound('D1', 'permission allow ' + token);
    assert.equal(f.decisions.length, 0, 'a prompt cannot be approved before delivery is confirmed');
    release();
    await f.tokenFor('D1');
    await f.inbound('D1', 'permission deny ' + token);
    await run;
    assert.equal(f.decisions[0].result, 'deny');
    f.hub.close();
  }
  {
    const f = fixture(); f.optIn('D1');
    const run = f.inbound('D1', 'write');
    await f.tokenFor('D1');
    await f.inbound('D1', 'approvals off');
    await run;
    assert.equal(f.decisions[0].result, 'deny', 'disabling approvals denies the pending request');
    f.hub.close();
  }
  {
    const f = fixture(); f.optIn('D1');
    const run = f.inbound('D1', 'write');
    await f.tokenFor('D1');
    await f.inbound('D1', '/stop');
    await run;
    assert.equal(f.decisions[0].result, 'deny', 'stopping the run denies the pending request');
    f.hub.close();
  }
  {
    const f = fixture(); f.optIn('D1');
    const run = f.inbound('D1', 'write');
    await f.tokenFor('D1');
    f.hub.close();
    await run.catch(() => {});
    assert.equal(f.decisions[0].result, 'deny', 'disconnect denies the pending request');
  }
  console.log('PASS Slack consent: owner-only single-use decisions, failure, expiry and stop');
})().catch(error => { console.error(error); process.exitCode = 1; });
