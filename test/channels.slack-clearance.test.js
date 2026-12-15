'use strict';
const assert = require('node:assert/strict');
const { authorizeSlackAgent } = require('../sidecar/channels/slack-clearance.js');

const hierarchy = 'Q - Level 0\nCommander - Level 1\nChief Engineer - Level 2\nFirst Officer - Level 3\nChief Ops Officer - Level 4';
const agents = [
  { id: 'q', name: 'Q' },
  { id: 'agent', name: 'COMMANDER' },
  { id: 'engineer', name: 'CHIEF ENGINEER' },
  { id: 'officer', name: 'FIRST OFFICER' },
  { id: 'ops', name: 'CHIEF OPS OFFICER' },
  { id: 'worker', name: 'RESEARCHER 2' },
  { id: 'manager', name: 'F2 ETSY MANAGER' }
];
const doc = { qTerminal: { hierarchy }, agents };
const roster = new Map(agents.map(a => [a.id, { name: a.name }]));
assert.equal(authorizeSlackAgent(doc, roster, 'q').ok, false, 'an agent named Q cannot claim the human captain role');
for (const name of ['CAPTAIN', 'COMMANDER-Q']) {
  const impostor = { id: 'impostor', name };
  assert.equal(authorizeSlackAgent({ ...doc, agents: [impostor] }, new Map([['impostor', impostor]]), 'impostor').ok, false,
    'a captain alias cannot claim the human captain role');
}
assert.equal(authorizeSlackAgent(doc, roster, 'agent').level, 1);
assert.equal(authorizeSlackAgent(doc, roster, 'engineer').level, 2);
assert.equal(authorizeSlackAgent(doc, roster, 'officer').level, 3);
assert.equal(authorizeSlackAgent(doc, roster, 'ops').level, 4);
for (const id of ['worker', 'manager', 'unknown', '']) {
  assert.equal(authorizeSlackAgent(doc, roster, id).ok, false, 'unlisted identities are denied');
}
assert.equal(authorizeSlackAgent({ ...doc, qTerminal: { hierarchy: hierarchy.replace('Level 2', 'Level 5') } }, roster, 'engineer').ok, false);
assert.equal(authorizeSlackAgent({ ...doc, qTerminal: { hierarchy: 'invalid' } }, roster, 'agent').ok, false);
assert.equal(authorizeSlackAgent(null, roster, 'agent').ok, false);
assert.equal(authorizeSlackAgent(doc, new Map([['agent', { name: 'stale' }]]), 'agent').ok, false);
assert.equal(authorizeSlackAgent({ ...doc, agents: [...agents, { id: 'other', name: 'SCOTTY' }] }, roster, 'engineer').ok, false,
  'ambiguous aliases cannot establish an identity');
assert.equal(authorizeSlackAgent({ ...doc, agents: [...agents, { id: 'worker', name: 'COMMANDER' }] }, roster, 'worker').ok, false);
console.log('PASS Slack clearance: saved hierarchy, roster identity, and unknown roles');
