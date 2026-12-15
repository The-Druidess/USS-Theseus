'use strict';

const assert = require('node:assert/strict');
const path = require('node:path');
const { makeShipHalt } = require('../sidecar/ship-halt.js');

const files = new Map();
const file = path.join('workspace', 'ship.halt.json');
const fs = {
  readFileSync(name) {
    if (!files.has(name)) throw Object.assign(new Error('missing'), { code: 'ENOENT' });
    return files.get(name);
  }
};
let failWrite = false;
const errors = [];
const create = () => makeShipHalt({
  fs, path, workspace: 'workspace', now: () => 1000,
  writeDurable(_, name, value) {
    if (failWrite) throw new Error('disk unavailable');
    files.set(name, value);
  },
  onError: error => errors.push(error.message)
});

let halt = create();
assert.equal(halt.halted(), false);
halt.halt();
assert.equal(create().halted(), true, 'halt survives restart');
failWrite = true;
assert.throws(() => halt.resume(), /disk unavailable/);
assert.equal(halt.halted(), true, 'failed resume leaves the ship halted');
failWrite = false;
halt.resume();
assert.equal(create().halted(), false, 'explicit resume survives restart');
failWrite = true;
assert.throws(() => halt.halt(), /disk unavailable/);
assert.equal(halt.halted(), true, 'failed persistence does not cancel a live stop');
failWrite = false;
files.set(file, '{corrupt');
halt = create();
assert.equal(halt.halted(), true, 'corrupt state fails closed');
assert.ok(errors.length > 0);
halt.resume();
assert.equal(create().halted(), false, 'explicit resume can repair corrupt state');
console.log('PASS ship halt persistence and failures');
