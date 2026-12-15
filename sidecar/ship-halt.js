'use strict';

function makeShipHalt({ fs, path, workspace, writeDurable, now, onError }) {
  const file = path.join(workspace, 'ship.halt.json');
  let halted = false, error = null;

  function read() {
    let raw;
    try { raw = fs.readFileSync(file, 'utf8'); }
    catch (cause) {
      if (cause.code === 'ENOENT') return null;
      throw cause;
    }
    const state = JSON.parse(raw);
    if (!state || state.version !== 1 || typeof state.halted !== 'boolean'
        || !Number.isSafeInteger(state.at) || state.at <= 0) {
      throw new Error('Invalid ship halt state.');
    }
    return state;
  }

  try {
    const state = read();
    halted = !!(state && state.halted);
  } catch (cause) {
    halted = true;
    error = cause.message;
    onError(cause);
  }

  function save(value) {
    const at = now();
    if (!Number.isSafeInteger(at) || at <= 0) throw new Error('Invalid ship halt clock.');
    const next = { version: 1, halted: value, at };
    writeDurable({ fs, path }, file, JSON.stringify(next));
    const actual = read();
    if (!actual || actual.halted !== value || actual.at !== at) throw new Error('Ship halt read-back failed.');
    error = null;
  }

  return {
    halted: () => halted,
    status: () => ({ halted, error }),
    halt() {
      halted = true;
      try { save(true); }
      catch (cause) { error = cause.message; onError(cause); throw cause; }
    },
    resume() {
      if (!halted) return;
      try { save(false); }
      catch (cause) { error = cause.message; onError(cause); throw cause; }
      halted = false;
    }
  };
}

module.exports = { makeShipHalt };
