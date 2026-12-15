'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const fsp = require('node:fs/promises');
const path = require('node:path');
const crypto = require('node:crypto');
const { makePluginLoader } = require('../sidecar/plugins.js');
const { SidecarFixture } = require('./helpers/sidecar-fixture');

const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));

(async () => {
  const host = SidecarFixture.create();
  const json = (method, route, body) => host.json(method, route, body);
  const pluginDir = path.join(host.workspace, 'plugins', 'haltprobe');
  const haltFile = path.join(host.workspace, 'ship.halt.json');
  const marker = '[plugin:haltprobe] halt-probe-tick';
  const ticks = () => host.output().split(marker).length - 1;
  try {
    await fsp.mkdir(pluginDir, { recursive: true });
    await fsp.writeFile(path.join(pluginDir, 'plugin.json'), JSON.stringify({ name: 'haltprobe', main: 'index.js' }));
    await fsp.writeFile(path.join(pluginDir, 'index.js'),
      "module.exports = { register(api) { api.every(10000, () => api.log('halt-probe-tick')); } };");
    const loader = makePluginLoader({
      fsp, pathMod: path, dir: path.dirname(pluginDir),
      allowFile: path.join(host.workspace, 'plugins-allowed.json'),
      requireModule: require,
      hash: value => crypto.createHash('sha256').update(String(value)).digest('hex'),
      clock: { now: () => Date.now() }
    });
    const found = await loader.discover();
    assert.equal(found.plugins.length, 1);
    assert.equal(await loader.allow('haltprobe', found.plugins[0].digest), true);
    await fsp.writeFile(haltFile, JSON.stringify({ version: 1, halted: true, at: Date.now() }));
    await host.start();
    let active = false;
    for (let i = 0; i < 100 && !active; i++) {
      const response = await json('GET', '/api/plugins');
      active = response.body.plugins.some(plugin => plugin.id === 'haltprobe' && plugin.active);
      if (!active) await sleep(100);
    }
    assert.equal(active, true, 'the approved plugin process starts while the ship is halted');
    await sleep(11000);
    assert.equal(ticks(), 0, 'a persisted ship halt pauses plugin jobs even without a cron halt');

    await json('POST', '/api/halt', {});
    await json('POST', '/api/cron/arm', { enabled: false });
    assert.equal((await json('GET', '/api/halt')).body.subsystems.ship.halted, true);
    await sleep(11000);
    assert.equal(ticks(), 0, 'a scheduler disarm cannot resume jobs while the ship remains halted');

    const savedHalt = await fsp.readFile(haltFile);
    await fsp.unlink(haltFile);
    await fsp.mkdir(haltFile);
    try {
      const failed = await json('POST', '/api/halt/resume', { confirm: true });
      assert.equal(failed.status, 503);
      assert.equal(failed.body.subsystems.ship.halted, true);
      await sleep(11000);
      assert.equal(ticks(), 0, 'a failed ship resume cannot resume plugin jobs');
    } finally {
      await fsp.rmdir(haltFile);
      await fsp.writeFile(haltFile, savedHalt);
    }
    assert.equal((await json('POST', '/api/halt/resume', { confirm: true })).body.ok, true);
    for (let i = 0; i < 120 && ticks() === 0; i++) await sleep(100);
    assert.ok(ticks() > 0, 'plugin jobs resume after a successful explicit ship resume');
    console.log('PASS plugin jobs honor persisted ship halt and explicit resume');
  } finally {
    await host.dispose();
  }
})().catch(error => { console.error(error); process.exitCode = 1; });
