'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const http = require('node:http');
const path = require('node:path');
const { SidecarFixture } = require('./helpers/sidecar-fixture');

(async () => {
  const host = SidecarFixture.create({ env: { SKYNET_DEV: '1', SKYNET_CRON_TICK_MS: '300' } });
  let inferenceCalls = 0, holdInference = false;
  const provider = http.createServer((req, res) => {
    if (req.url === '/v1/models') {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      return res.end(JSON.stringify({ data: [{ id: 'halt-test-model' }] }));
    }
    if (req.url === '/v1/chat/completions') {
      inferenceCalls++;
      res.writeHead(200, { 'Content-Type': 'text/event-stream' });
      if (holdInference) {
        res.write('data: ' + JSON.stringify({ choices: [{ delta: { content: 'waiting' } }] }) + '\n\n');
        return;
      }
      return res.end('data: ' + JSON.stringify({ choices: [{ delta: { content: 'OK' } }] }) + '\n\ndata: [DONE]\n\n');
    }
    res.writeHead(404); res.end();
  });
  const json = (m, p, b) => host.json(m, p, b);
  const read = name => fs.existsSync(path.join(host.workspace, name)) ? fs.readFileSync(path.join(host.workspace, name), 'utf8') : null;
  const permissions = () => Object.fromEntries(['_commander.autonomy.json', 'cron.armed.json', 'cron.jobs.json', 'loops.json', ...fs.readdirSync(host.workspace).filter(n => n.endsWith('.workshop.json'))].map(n => [n, read(n)]));
  const status = async value => {
    const r = await json('GET', '/api/halt');
    assert.equal(r.status, 200);
    assert.deepEqual(Object.keys(r.body.subsystems).sort(), ['cron', 'loops', 'nightshift', 'overseer', 'ship', 'slack']);
    assert.deepEqual(Object.values(r.body.subsystems).map(s => s.halted), [value, value, value, value, value, value]);
    assert.equal((await json('GET', '/api/overseer')).body.paused, value, 'coordinator halt matches the existing control');
    for (const route of ['/api/cron', '/api/nightshift/status', '/api/loops']) assert.equal((await json('GET', route)).body.halted, value, route);
  };
  try {
    await new Promise(resolve => provider.listen(0, '127.0.0.1', resolve));
    await host.start();
    const validate = () => json('POST', '/api/providers/validate', {
      provider: 'custom', baseUrl: 'http://127.0.0.1:' + provider.address().port + '/v1',
      key: 'test-key', model: 'halt-test-model'
    });
    assert.equal((await host.request('/api/halt', { headers: { 'X-StarNet-Token': '' } })).status, 403);
    assert.equal((await json('POST', '/api/halt/resume', {})).status, 400);
    // Deliberately leave scheduling OFF: resume must not silently arm it.
    await json('POST', '/api/cron/arm', { enabled: false });
    await json('POST', '/api/autonomy/posture', { posture: { initiative: 'wait', reach: 'sandbox', leashPerDay: 2 } });
    assert.equal((await json('POST', '/api/workshop/grant', { agentId: 'halt-test', on: true })).body.ok, true);
    assert.equal((await json('POST', '/api/workshop/queue', { agentId: 'halt-test', id: 'halt-item', title: 'work held by stop' })).body.ok, true);
    await json('POST', '/api/cron/arm', { enabled: false });
    const before = permissions();
    holdInference = true;
    const inflightProbe = validate();
    for (let i = 0; i < 100 && inferenceCalls === 0; i++) await new Promise(resolve => setTimeout(resolve, 50));
    assert.equal(inferenceCalls, 1, 'a standalone provider probe is in flight before E-STOP');
    const stopped = await json('POST', '/api/halt', {});
    assert.equal((await inflightProbe).body.code, 'SHIP_HALTED', 'E-STOP aborts a standalone provider stream already in flight');
    holdInference = false;
    assert.equal(stopped.body.cronHaltPersisted, true);
    assert.equal(stopped.body.slackHaltPersisted, true);
    assert.equal(stopped.body.shipHaltPersisted, true);
    await status(true);
    assert.equal((await json('POST', '/api/run', {})).status, 409, 'E-STOP blocks new interactive runs');
    const stoppedProbe = await validate();
    assert.equal(stoppedProbe.body.credentialVerified, false, 'a stopped ship refuses standalone provider inference');
    assert.equal(stoppedProbe.body.code, 'SHIP_HALTED');
    assert.equal(stoppedProbe.body.reachable, undefined, 'a halted inference does not falsely report endpoint reachability');
    assert.match(stoppedProbe.body.error, /station is stopped/i);
    assert.equal(inferenceCalls, 1, 'the stopped provider probe sends no additional inference request');
    const queuedBefore = (await json('GET', '/api/workshop/backlog?agent=halt-test')).body;
    const shift = await json('POST', '/api/workshop/shift', { agentId: 'halt-test' });
    const shiftResult = shift.text.trim().split('\n').map(line => JSON.parse(line))
      .find(event => event.name === 'workshop.shift.result');
    assert.deepEqual(shiftResult.payload, { fired: false, reason: 'station-halted' }, 'a stopped ship cannot start a workshop shift');
    assert.deepEqual((await json('GET', '/api/workshop/backlog?agent=halt-test')).body, queuedBefore, 'a refused shift does not claim or change queued work');
    assert.equal((await json('POST', '/api/channels/slack/connect', {})).status, 409, 'E-STOP blocks Slack connect');
    await host.restart();
    await status(true);
    assert.equal((await json('POST', '/api/run', {})).status, 409, 'restart cannot bypass ship-wide E-STOP');
    assert.equal((await validate()).body.credentialVerified, false, 'restart cannot bypass the standalone provider gate');
    assert.equal(inferenceCalls, 1);
    assert.equal((await json('POST', '/api/channels/slack/connect', {})).status, 409, 'restart cannot bypass Slack E-STOP');
    await json('POST', '/api/autonomy/posture', { posture: { initiative: 'wait', reach: 'sandbox', leashPerDay: 2 }, resumeHalt: false });
    await status(true);
    const beforeResume = permissions();
    const nsBefore = JSON.parse(read('nightshift.state.json'));
    const resumed = await json('POST', '/api/halt/resume', { confirm: true });
    assert.equal(resumed.status, 200);
    assert.equal(resumed.body.ok, true);
    await status(false);
    assert.equal((await validate()).body.credentialVerified, true, 'explicit resume permits the same standalone provider probe');
    assert.equal(inferenceCalls, 2);
    const slackConnect = await json('POST', '/api/channels/slack/connect', {});
    assert.equal(slackConnect.status, 409);
    assert.match(slackConnect.body.error, /identity-bound/, 'resume releases the halt gate without bypassing Slack identity requirements');
    assert.deepEqual(permissions(), beforeResume, 'resume changes no permissions, posture, arm intent or job state');
    assert.equal((await json('GET', '/api/cron')).body.enabled, false);
    const nsAfter = JSON.parse(read('nightshift.state.json'));
    for (const field of ['day', 'beatsUsedToday', 'lastBeatAt']) assert.equal(nsAfter[field], nsBefore[field], field);
    assert.deepEqual(Object.keys(permissions()).filter(n => n.endsWith('.workshop.json')), Object.keys(before).filter(n => n.endsWith('.workshop.json')), 'no new workshop grant record');
    await host.restart();
    await status(false);
    // Each failed durable write leaves ONLY that subsystem halted, exposes its failure, and is retryable.
    for (const [name, file] of [['cron', 'cron.halt.json'], ['nightshift', 'nightshift.state.json'], ['loops', 'loops.halt.json'], ['overseer', 'overseer.json'], ['slack', 'slack.halt.json'], ['ship', 'ship.halt.json']]) {
      await json('POST', '/api/halt', {});
      const target = path.join(host.workspace, file), bytes = fs.readFileSync(target);
      fs.unlinkSync(target); fs.mkdirSync(target);
      try {
        const failed = await json('POST', '/api/halt/resume', { confirm: true });
        assert.equal(failed.status, 503, name);
        assert.equal(failed.body.ok, false);
        assert.ok(failed.body.errors[name]);
        assert.equal(failed.body.subsystems[name].halted, true);
        for (const other of ['cron', 'nightshift', 'loops', 'overseer'].filter(k => k !== name)) assert.equal(failed.body.subsystems[other].halted, false);
        if (name !== 'slack' && name !== 'ship') assert.equal(failed.body.subsystems.slack.halted, true, 'Slack stays halted while another resume fails');
        assert.equal(failed.body.subsystems.ship.halted, true, 'ship stays halted while any resume fails');
      } finally { fs.rmdirSync(target); fs.writeFileSync(target, bytes); }
      assert.equal((await json('POST', '/api/halt/resume', { confirm: true })).body.ok, true);
      await status(false);
    }
    // Armed intent survives the same cycle and the real timer starts ticking again.
    await json('POST', '/api/cron/arm', { enabled: true });
    await json('POST', '/api/halt', {});
    await host.restart(); await status(true);
    assert.equal((await json('GET', '/api/cron')).body.enabled, true);
    await json('POST', '/api/halt/resume', { confirm: true });
    await new Promise(r => setTimeout(r, 650));
    const cron = (await json('GET', '/api/cron')).body;
    assert.equal(cron.halted, false);
    assert.ok(cron.health.lastTickAt > 0, 'real scheduler tick resumed');
    await host.stop();
    fs.writeFileSync(path.join(host.workspace, 'ship.halt.json'), '{corrupt');
    await host.start();
    assert.equal((await json('GET', '/api/halt')).body.subsystems.ship.halted, true, 'corrupt ship latch fails closed on restart');
    assert.equal((await json('POST', '/api/run', {})).status, 409);
    assert.equal((await json('POST', '/api/halt/resume', { confirm: true })).body.ok, true, 'explicit resume repairs the corrupt latch');
    console.log('PASS emergency recovery: stop/restart/resume, four partial failures, permission preservation, real cron tick');
  } finally {
    await host.dispose();
    if (provider.closeAllConnections) provider.closeAllConnections();
    await new Promise(resolve => provider.close(resolve));
  }
})().catch(e => { console.error(e); process.exitCode = 1; });
