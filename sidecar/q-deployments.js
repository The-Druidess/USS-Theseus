'use strict';

const crypto = require('node:crypto');
const { parseHierarchy } = require('../frontend/app/crew-hierarchy.js');

const PENDING = new Set(['review', 'approval', 'scheduled', 'applying']);
const CANCELLABLE = new Set(['review', 'approval', 'scheduled']);
const FINANCE_TITLE = 'F-00 Financial Authority Directive';

function nextMidnight(time) {
  const day = 86400000, offset = 25200000;
  return (Math.floor((time - offset) / day) + 1) * day + offset;
}

function makeQDeployments({ store, now = Date.now, id = () => crypto.randomUUID(), approve, finance, changed = () => {}, canApply = () => true }) {
  const activeApprovals = new Map();
  let ticking = null;
  const empty = () => ({ version: 1, requests: [], active: {} });
  function validate(state) {
    if (!state || state.version !== 1 || !Array.isArray(state.requests) ||
        !state.active || typeof state.active !== 'object' || Array.isArray(state.active)) {
      throw new Error('Directive deployment storage is invalid.');
    }
    return state;
  }
  function read() {
    const result = store.readKey('q');
    if (result.status === 'absent') return empty();
    if (result.status !== 'ok') throw new Error('Directive deployment storage is ' + result.status + '; review recovery before continuing.');
    return validate(result.value);
  }
  async function mutate(fn) {
    read();
    let output;
    await store.update('q', current => {
      const state = validate(current === undefined ? empty() : current);
      output = fn(state);
      return state;
    });
    return output;
  }
  function validateInput(input) {
    const key = String(input.key || '');
    const title = String(input.title || '').trim();
    const text = String(input.text || '').trim();
    if (!/^(prime|human|hierarchy|coordination|custom:q[1-9][0-9]*)$/.test(key)) throw new Error('Unrecognized directive.');
    if ((title && !/^[A-Za-z]-[0-9]{2} \S(?:[^\r\n]*\S)?$/.test(title)) ||
        title.length > 200 || (key.startsWith('custom:') && !title)) throw new Error('Use a title such as A-01 Title text.');
    if (title === FINANCE_TITLE && !key.startsWith('custom:')) throw new Error('F-00 must be a custom finance directive.');
    if (!text || text.length > (key === 'hierarchy' || key === 'coordination' ? 6000 : 8000)) throw new Error('Directive text is empty or too long.');
    if (key === 'hierarchy') {
      const result = parseHierarchy(text);
      if (!result.ok) throw new Error(result.error);
    }
    if (!['submit', 'expedite'].includes(input.mode)) throw new Error('Invalid deployment mode.');
    if (!/^[A-Za-z0-9_-]{1,40}$/.test(String(input.officerId || ''))) throw new Error('Chief COMMS Officer is unavailable.');
    return { key, title, text, mode: input.mode, officerId: input.officerId };
  }
  async function create(input) {
    const values = validateInput(input);
    return mutate(state => {
      if (state.requests.some(row => row.key === values.key && PENDING.has(row.status))) throw new Error('A request for this directive is already pending; cancel it first.');
      const row = { ...values, id: id(), status: 'review', createdAt: now(), announcement: 'none' };
      state.requests.push(row);
      return { ...row };
    });
  }
  async function requestApproval(requestId) {
    if (activeApprovals.has(requestId)) throw new Error('An approval request is already in progress.');
    const controller = new AbortController();
    activeApprovals.set(requestId, controller);
    let row;
    try {
      row = await mutate(state => {
        const found = state.requests.find(item => item.id === requestId);
        if (!found || found.status !== 'review') throw new Error('Request is not awaiting COMMS review.');
        found.status = 'approval';
        found.reviewedAt = now();
        return { ...found };
      });
      let decision;
      try { decision = await approve(row, controller.signal); }
      catch (error) {
        await mutate(state => {
          const found = state.requests.find(item => item.id === requestId);
          if (found && found.status === 'approval') { found.status = 'denied'; found.error = 'Approval unavailable: ' + error.message; }
        });
        throw error;
      }
      const result = await mutate(state => {
        const found = state.requests.find(item => item.id === requestId);
        if (!found || found.status !== 'approval') return found ? { ...found } : null;
        if (!decision || decision.decision !== 'once' || typeof decision.isValid !== 'function' || !decision.isValid() || controller.signal.aborted) {
          found.status = 'denied';
          found.error = 'Slack owner approval was denied, expired, or unavailable.';
        } else {
          found.status = 'scheduled';
          found.approvedAt = now();
          found.dueAt = found.mode === 'expedite' ? found.approvedAt : nextMidnight(found.approvedAt);
        }
        return { ...found };
      });
      if (result && result.status === 'scheduled') await tick();
      return read().requests.find(item => item.id === requestId) || result;
    } finally { activeApprovals.delete(requestId); }
  }
  async function cancel(requestId) {
    const controller = activeApprovals.get(requestId);
    const row = await mutate(state => {
      const found = state.requests.find(item => item.id === requestId);
      if (!found || !CANCELLABLE.has(found.status)) throw new Error('No cancellable deployment was found.');
      found.status = 'cancelled';
      found.cancelledAt = now();
      return { ...found };
    });
    if (controller) controller.abort();
    return row;
  }
  function tick() {
    if (ticking) return ticking;
    ticking = applyDue().finally(() => { ticking = null; });
    return ticking;
  }
  async function applyDue() {
    if (!canApply()) return [];
    const due = read().requests.filter(row => row.status === 'applying' || (row.status === 'scheduled' && row.dueAt <= now()));
    const deployed = [];
    for (const candidate of due) {
      if (!canApply()) break;
      const reserved = await mutate(state => {
        const row = state.requests.find(item => item.id === candidate.id);
        if (!canApply() || !row || (row.status !== 'applying' && (row.status !== 'scheduled' || row.dueAt > now()))) return null;
        if (row.title === FINANCE_TITLE) {
          row.status = 'applying';
        } else {
          state.active[row.key] = { title: row.title, text: row.text, requestId: row.id };
          row.status = 'applied';
          row.appliedAt = now();
          row.announcement = 'pending';
          delete row.error;
          deployed.push(row.id);
        }
        return { ...row };
      });
      if (!reserved || reserved.status !== 'applying') continue;
      try {
        if (!canApply()) break;
        finance(reserved.title, reserved.text);
        await mutate(state => {
          const row = state.requests.find(item => item.id === reserved.id);
          if (!row || row.status !== 'applying') throw new Error('Finance deployment reservation was lost.');
          delete state.active[row.key];
          row.status = 'applied';
          row.appliedAt = now();
          row.announcement = 'pending';
          delete row.error;
          deployed.push(row.id);
        });
      } catch (error) {
        console.error('[q-deployment]', reserved.id, 'Deployment failed:', error.message);
        await mutate(state => {
          const row = state.requests.find(item => item.id === reserved.id);
          if (row && row.status === 'applying') row.error = 'Deployment interrupted; retrying safely: ' + error.message;
        });
      }
    }
    if (deployed.length) changed(deployed);
    return deployed;
  }
  async function recover() {
    await mutate(state => {
      for (const row of state.requests) {
        if (row.status === 'approval') {
          row.status = 'review';
          row.error = 'Approval was interrupted; confirm COMMS review and request it again.';
        }
      }
    });
    await tick();
  }
  async function announced(requestId) {
    return mutate(state => {
      const row = state.requests.find(item => item.id === requestId);
      if (!row || row.status !== 'applied' || row.announcement !== 'pending') throw new Error('Announcement is not pending.');
      row.announcement = 'queued';
      row.announcementQueuedAt = now();
      return { ...row };
    });
  }
  return { create, requestApproval, cancel, tick, recover, announced, read };
}

function overlay(snapshot, active) {
  const q = { ...(snapshot || {}), titles: { ...((snapshot && snapshot.titles) || {}) } };
  const custom = {};
  for (const [key, row] of Object.entries(active || {})) {
    if (key === 'prime') q.directive = row.text;
    else if (key === 'human') q.qDirective = row.text;
    else if (key === 'hierarchy') q.hierarchy = row.text;
    else if (key === 'coordination') q.coordinationPolicy = row.text;
    else if (key.startsWith('custom:')) { custom[key] = row; continue; }
    else continue;
    if (row.title) q.titles[key] = row.title;
    else delete q.titles[key];
  }
  q.activeCustomDirectives = custom;
  return q;
}

module.exports = { makeQDeployments, nextMidnight, overlay };
