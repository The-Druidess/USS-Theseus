'use strict';
const { canonicalRole, parseHierarchy } = require('../../frontend/app/crew-hierarchy.js');

function authorizeSlackAgent(doc, roster, agentId) {
  const deny = () => ({ ok: false, error: 'Slack requires a verified agent with clearance levels 1–4.' });
  const id = String(agentId || '');
  if (!id || !doc || !doc.qTerminal || !roster || typeof roster.get !== 'function') return deny();
  const parsed = parseHierarchy(doc.qTerminal.hierarchy);
  if (!parsed.ok) return deny();
  const agents = Array.isArray(doc.agents) && doc.agents.length ? doc.agents : [doc.agent];
  const matches = agents.filter(a => a && String(a.id || '') === id);
  const live = roster.get(id);
  if (matches.length !== 1 || !live || !matches[0].name || !live.name
      || String(matches[0].name).trim() !== String(live.name).trim()) return deny();
  const roleFor = a => a && a.id === 'agent' ? 'commander' : canonicalRole(a && a.name);
  const role = roleFor(matches[0]);
  if (!role || role === 'commander-q' || (role === 'commander' && id !== 'agent')) return deny();
  if (agents.filter(a => roleFor(a) === role).length !== 1) return deny();
  const entry = parsed.entries.find(row => row.role === role);
  if (!entry || entry.level < 1 || entry.level > 4) return deny();
  return { ok: true, level: entry.level, role };
}

module.exports = { authorizeSlackAgent };
