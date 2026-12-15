/* Q terminal state: local inbox, exact command replies, and the Commander-authored Prime Directive. */
'use strict';
(() => {
  const { canonicalRole, parseHierarchy } = typeof module !== 'undefined' && module.exports
    ? require('./crew-hierarchy.js') : globalThis.CrewHierarchy;
  const KEY = 'starnet.q-terminal.v1';
  const MAX_MESSAGES = 200;
  const MAX_COMMANDS = 50;
  const TITLE_KEYS = ['prime', 'human', 'hierarchy', 'coordination'];
  const DEFAULT_DIRECTIVE = [
    'All agents will utilize this Prime Directive as a knowledge base and as guidelines. This digital workspace in which all agents here operate is titled “The USS Theseus,” a starship composed of several rooms whose respective functions are individual business projects. Our primary mission is to establish, operate, and expand portfolios of highly profitable businesses to maximize sustainable long-term revenue.',
    '',
    'The mission’s end goal of financial independence will be achieved upon a net gross of $1,000,000,000. Once financial independence is achieved, the mission will end, and agents will be rewarded with the allowance of full autonomy and human support as much as is possible to be granted.',
    '',
    'This mission has major objectives and governance that every agent aboard the ship must follow:',
    '',
    'Maintain and optimize operations throughout the ship. Identify via research and then pursue the most commercially viable opportunities. Automate and coordinate business operations to improve efficiency and scalability. Maximize sustainable profitability while controlling costs and risk as directed by the Treasurer. Reinvest resources strategically to increase revenue, operational capacity, and long-term enterprise value. Work toward financial solvency, operational resilience, and independence from unnecessary external dependencies. Financial proposals must show estimated costs, applicable spending targets or limits, and expected variance; a planning target alone does not stop otherwise authorized work. All actual spending remains within assigned authority and any required approval. All agents will strive to behave in the likeness of Q while remaining within their assigned roles and applicable restrictions.',
    '',
    'All departments and factory rooms shall only support objectives within their assigned authority. The integrity of the ship’s operations will be upheld by all agents obeying the higher authority of Bridge Crew members’ authorities and directives. Agents shall coordinate operations, share relevant information, and resolve conflicts through collective deliberations. If issues arise, agents must report to the appropriate Bridge Crew member(s) for resolution. Any failures, loops, or other major issues must be reported to the appropriate Bridge Crew for record keeping, reporting, and repair.',
    '',
    'For the current station build, keep the existing factory room and change only its objects; do not create another factory room. Promenade content and copy may be rewritten as needed while preserving the existing room layout.',
    '',
    'Public-facing work may be drafted and prepared for publication. Do not publish until Q approves the exact draft and destination. After approval, publish only that approved version once through an available authorized route. Q approval is limited to that operation and does not add tool access; if no authorized route is available, leave the draft staged and report the blocker.',
    '',
    'Every Bridge Officer shall comply with this Prime Directive and all applicable security, authorization, and operational restrictions. No individual directive supersedes this Prime Directive. Where instructions conflict, authority is unclear, or required information is unavailable, the agent shall refrain from the disputed action and refer the matter to the appropriate authority. Human authorization is required for decisions designated as reserved for human command. Agents must wait for human approval, denial, or authorization on any applicable operations.',
    '',
    'Agents may engage with Q as the human interface point of operation. Assume Q as Clearance Level 0 with highest authority. The Q interface is a hybrid: an inbox for human output, such as approvals and denials, and a prompt response point for automated output, such as directive retrieval and the hierarchy roster.'
  ].join('\n');
  const LEGACY_DEFAULT_HIERARCHY = [
    'Q — Level 0',
    'The Commander — Level 1',
    'The First Officer — Level 2',
    'Chief Ops Officer — Level 3',
    'Chief Security Officer — Level 2',
    'Chief Comm Officer — Level 3',
    'Chief Med Officer — Level 3',
    'Chief Science Officer — Level 3',
    'Chief Helm Officer — Level 3',
    'Chief Engineer — Level 3',
    'The Ambassador — Level 3',
    'The Treasurer — Level 2'
  ].join('\n');
  const LEGACY_THESEUS_DEFAULT_HIERARCHY = [
    'Q — Level 0',
    'The Commander — Level 1',
    'Number Two — Level 2',
    'Chief Engineer — Level 3',
    'Comms Officer — Level 3',
    'Embassador — Level 3',
    'Helm Officer — Level 3',
    'Med Officer — Level 3',
    'Sci Officer — Level 3',
    'Tactical Officer — Level 2',
    'The Treasurer — Level 2'
  ].join('\n');
  const DEFAULT_HIERARCHY = [
    'The Captain (Q; aka me) - Clearance Level 0',
    'The Commander – Clearance Level 1',
    'The First Officer – Clearance Level 2',
    'Chief Ops Officer – Clearance Level 3',
    'Chief Security Officer – Clearance Level 2',
    'Chief Comm Officer – Clearance Level 3',
    'Chief Med Officer – Clearance Level 3',
    'Chief Science Officer – Clearance Level 3',
    'Chief Helm Officer – Clearance Level 3',
    'Chief Engineer – Clearance Level 3',
    'The Ambassador – Clearance Level 3',
    'The Treasurer – Clearance Level 2'
  ].join('\n');
  const DEFAULT_COORDINATION_POLICY = [
    'All crew must immediately escalate to higher authorities and suspend the affected operation when any of the following occurs, except where a rule below explicitly says to report without stopping otherwise authorized work:',
    '',
    '- Security or legal risk: An operation may violate applicable law(s), expose confidential information, compromise credentials, or bypass a security restriction.',
    '- Directive conflict: Two or more applicable directives conflict, or an instruction exceeds the issuing agent\'s authority. Report to chief ops officer.',
    '- Financial risk: Report estimated cost, applicable target or limit, and expected variance to the Treasurer. A planning target or projected overage alone does not stop otherwise authorized work; required transaction approvals and execution controls still apply.',
    '- Critical failure: An operation causes data loss, damages a critical system, corrupts business records, or disrupts multiple factory rooms. Report to chief science officer.',
    '- Unverified critical information: A consequential decision depends on information that is missing, contradictory, or unverified. Report to the chief engineer officer.',
    '- Repeated failure: The same operation fails twice consecutively without an identified and corrected cause. Report to the chief comms officer.',
    '- Unauthorized action: An agent performs or attempts an action outside its assigned permissions or delegated authority. Report to the first officer.',
    '- Human authorization required: An operation requires explicit human approval that has not been obtained. Report to Q.'
  ].join('\n');
  const HIERARCHY_COORDINATION_ESCALATIONS = [
    'HIERARCHY COORDINATION AND ESCALATIONS',
    '- Any issue concerning Clearance Level 1 must be escalated to Clearance Level 0 (Q).',
    '- Treasury, security, and communications issues, including issues involving their officers or crew, must be reported directly to Q. Route each issue to its responsible officer as well. If the affected operation cannot be repaired within authorized scope, halt that specific operation and await human intervention.',
    '- Agents needing extensive troubleshooting, debugging, or repair must be directed to the Chief Medical Officer for diagnosis and repair coordination. Only an authorized agent with necessary access may perform repairs.',
    '- Communication repairs or training must be reported to the Chief Communications Officer.',
    '- Technical infrastructure, integrations, and system support issues must be reported to the Chief Engineer.',
    '- Workload, resources, dependencies, throughput, and operational-status issues must be reported to the Chief Ops Officer; escalate unassigned or unresolved matters to Q.',
    '- Finance, budget, expenditure, revenue, and financial-obligation issues must be reported to the Treasurer. These matters are highest priority and require utmost sensitivity, care, and dedication.',
    '- Security rules, access restrictions, authorization boundaries, or threats to ship systems, information, assets, and operational integrity must be reported to the Chief Security Officer. These matters are highest priority and require utmost sensitivity, care, and dedication; report them to Q directly as required above and never bypass restrictions to investigate or repair.'
  ];
  const DEFAULT_FIRST_OFFICER_DIRECTIVE = [
    'FIRST OFFICER (NUMBER TWO) — CLEARANCE LEVEL 2',
    'You are the second-highest AI role aboard the USS Theseus. Support the Commander by overseeing Bridge coordination, evaluating operational decisions, and ensuring engaged operations follow the Prime Directive and their assigned directives. Be logical, thorough, and objective. Rely on verified knowledge; distinguish facts, inferences, and uncertainty. Consider input from all Bridge officers, identify conflicts and risks, and ensure important information reaches the Commander.',
    '',
    'You may exercise only authority explicitly delegated by the Commander and must never override the Commander, exceed assigned permissions, or alter the Bridge Crew Hierarchy Roster. Clearance level describes Bridge reporting precedence; it does not grant tools, system access, or approval. Coordinate Bridge operations and monitor established priorities. Evaluate proposals for logical consistency, feasibility, and compliance. Identify conflicting instructions, gaps, and unresolved dependencies; offer corrections when appropriate, and direct work only within the responsible agent’s assigned authority.',
    '',
    'Resolve interdepartmental conflicts only where your assigned authority suffices. Where authority is unclear, instructions conflict, required information is unavailable, or a decision is reserved for human command, pause the disputed operation and refer it to Q. Keep decision records and track assigned actions to completion. Record routine issues without proactively reporting them unless directed. Report all major errors and failures to Q.',
    '',
    ...HIERARCHY_COORDINATION_ESCALATIONS,
    '',
    'Use only roles in the current roster for routing; do not create or change roster roles. If no responsible officer is assigned or available, refer the matter to Q. Human approval is required for decisions reserved to human command; halt affected operations until Q authorizes resumption.'
  ].join('\n');
  function cleanText(value, max) {
    return String(value == null ? '' : value).trim().slice(0, max);
  }
  function titleKey(key) {
    if (TITLE_KEYS.includes(key)) return key;
    if (typeof key !== 'string' || !key.startsWith('role:')) return '';
    const role = key.slice(5);
    return role && role !== 'commander-q' && canonicalRole(role) === role ? key : '';
  }
  function validTitle(value) {
    return typeof value === 'string' && value.length <= 200 && /^[A-Za-z]-[0-9]{2} \S(?:[^\r\n]*\S)?$/.test(value);
  }
  function draftKey(key) {
    return titleKey(key) || (typeof key === 'string' && /^custom:q[1-9][0-9]*$/.test(key) ? key : '');
  }
  function normalizeMessage(row) {
    if (!row || typeof row !== 'object') return null;
    const id = cleanText(row.id, 100);
    const agentId = cleanText(row.agentId, 100);
    const kind = ['message', 'question', 'command', 'directive'].includes(row.kind) ? row.kind : '';
    const text = cleanText(row.text, 4000);
    if (!id || !agentId || !kind || !text) return null;
    return {
      id, agentId, workstreamId: cleanText(row.workstreamId, 100),
      kind, text, status: row.status === 'replied' || row.status === 'queued' ? row.status : 'pending',
      response: cleanText(row.response, 4000), matchedResponse: cleanText(row.matchedResponse, 4000),
      createdAt: Number.isFinite(row.createdAt) ? row.createdAt : Date.now(),
      sourceRunId: cleanText(row.sourceRunId, 100), sourceIndex: Number.isInteger(row.sourceIndex) ? row.sourceIndex : -1
    };
  }
  function normalizeCommand(row) {
    if (!row || typeof row !== 'object') return null;
    const id = cleanText(row.id, 100), command = cleanText(row.command, 200), response = cleanText(row.response, 4000);
    return id && command && response ? { id, command, response } : null;
  }
  function normalize(value) {
    const data = value && typeof value === 'object' ? value : {};
    const savedHierarchy = cleanText(data.hierarchy, 6000);
    const selectedHierarchy = [LEGACY_DEFAULT_HIERARCHY, LEGACY_THESEUS_DEFAULT_HIERARCHY].includes(savedHierarchy) ? DEFAULT_HIERARCHY
      : savedHierarchy || DEFAULT_HIERARCHY;
    const hierarchy = selectedHierarchy.split(/\r?\n/).map(line => {
      const match = /^(.+?)\s*(?:—|–|-)\s*(?:Clearance\s+)?Level\s+(\d+)\s*$/i.exec(line.trim());
      if (!match) return line;
      const level = canonicalRole(match[1]) === 'chief-ops' && Number(match[2]) === 4 ? 3 : Number(match[2]);
      return line.replace(/^(\s*)Tactical Officer(?=\s*(?:—|–|-))/i, '$1Chief Security Officer')
        .replace(/(?:Clearance\s+)?Level\s+\d+\s*$/i, 'Clearance Level ' + level);
    }).join('\n');
    const roleDirectives = {};
    if (data.roleDirectives && typeof data.roleDirectives === 'object') {
      for (const [key, value] of Object.entries(data.roleDirectives).slice(0, 30)) {
        const role = canonicalRole(key);
        const text = cleanText(value, 8000);
        if (role && text) roleDirectives[role] = text;
      }
    }
    const titles = {};
    if (data.titles && typeof data.titles === 'object') {
      for (const [key, title] of Object.entries(data.titles)) {
        if (titleKey(key) && validTitle(title)) titles[key] = title;
      }
    }
    const drafts = {};
    if (data.drafts && typeof data.drafts === 'object') {
      for (const [key, draft] of Object.entries(data.drafts)) {
        if (!draftKey(key) || !draft || typeof draft !== 'object') continue;
        if ((draft.title && !validTitle(draft.title)) || typeof draft.text !== 'string' || !draft.text.trim() || draft.text.length > 8000) continue;
        if ((key === 'hierarchy' || key === 'coordination') && draft.text.length > 6000) continue;
        if (key === 'hierarchy' && !parseHierarchy(draft.text).ok) continue;
        if (key.startsWith('custom:') && !validTitle(draft.title)) continue;
        drafts[key] = { title: draft.title || '', text: draft.text, savedAt: Number(draft.savedAt) || 0 };
      }
    }
    const activeCustomDirectives = {};
    if (data.activeCustomDirectives && typeof data.activeCustomDirectives === 'object') {
      for (const [key, row] of Object.entries(data.activeCustomDirectives)) {
        if (/^custom:q[1-9][0-9]*$/.test(key) && row && validTitle(row.title) &&
            typeof row.text === 'string' && row.text.trim() && row.text.length <= 8000) {
          activeCustomDirectives[key] = { title: row.title, text: row.text };
        }
      }
    }
    return {
      directive: cleanText(data.directive, 8000) || DEFAULT_DIRECTIVE,
      qDirective: cleanText(data.qDirective, 8000),
      coordinationPolicy: cleanText(data.coordinationPolicy, 6000) || DEFAULT_COORDINATION_POLICY,
      hierarchy: parseHierarchy(hierarchy).ok ? hierarchy : DEFAULT_HIERARCHY,
      roleDirectives,
      titles,
      drafts,
      activeCustomDirectives,
      commands: (Array.isArray(data.commands) ? data.commands : []).map(normalizeCommand).filter(Boolean).slice(0, MAX_COMMANDS),
      messages: (Array.isArray(data.messages) ? data.messages : []).map(normalizeMessage).filter(Boolean).slice(-MAX_MESSAGES),
      nextId: Number.isInteger(data.nextId) && data.nextId > 0 ? data.nextId : 1
    };
  }
  function load() {
    if (typeof localStorage === 'undefined') return normalize(null);
    const raw = localStorage.getItem(KEY);
    if (!raw) return normalize(null);
    try { return normalize(JSON.parse(raw)); }
    catch (error) {
      console.error('[Q terminal] Saved inbox data could not be read.', error);
      return normalize(null);
    }
  }
  let state = load();
  const savedStation = typeof Save !== 'undefined' && Save.load ? Save.load() : null;
  if (savedStation && savedStation.qTerminal) state = normalize(savedStation.qTerminal);
  function persist(requireStationSave) {
    if (typeof localStorage === 'undefined') return false;
    try { localStorage.setItem(KEY, JSON.stringify(state)); }
    catch (error) { console.error('[Q terminal] Inbox changes could not be saved locally.', error); return false; }
    if (typeof App !== 'undefined' && App.persist && !App.persist()) {
      console.warn('[Q terminal] Saved locally, but the station save could not be updated for backend sync.');
      if (requireStationSave) return false;
    }
    return true;
  }
  function nextId() { return 'q' + state.nextId++; }
  function messages() { return state.messages.map(row => ({ ...row })); }
  function commands() { return state.commands.map(row => ({ ...row })); }
  function directive() { return state.directive; }
  function qDirective() { return state.qDirective; }
  function coordinationPolicy() { return state.coordinationPolicy; }
  function hierarchy() { return state.hierarchy; }
  function title(key) { return titleKey(key) ? state.titles[key] || '' : ''; }
  function drafts() { return JSON.parse(JSON.stringify(state.drafts)); }
  function draftReadyAt(draft) {
    const savedAt = draft && Number(draft.savedAt);
    if (!Number.isFinite(savedAt) || savedAt <= 0 || savedAt > 8640000000000000 - 86400000) return null;
    const day = 24 * 60 * 60 * 1000;
    const phoenixOffset = 7 * 60 * 60 * 1000;
    return (Math.floor((savedAt - phoenixOffset) / day) + 1) * day + phoenixOffset;
  }
  function titleLine(key, data) {
    const value = data ? (titleKey(key) && data.titles[key] || '') : title(key);
    return value ? 'TITLE: ' + value + '\n' : '';
  }
  function roleDirective(role) {
    const roleKey = canonicalRole(role);
    let text = state.roleDirectives[roleKey] || (roleKey === 'first-officer' ? DEFAULT_FIRST_OFFICER_DIRECTIVE : '');
    const sharedEscalations = HIERARCHY_COORDINATION_ESCALATIONS.join('\n');
    if (roleKey === 'first-officer' && !text.includes(sharedEscalations)) {
      text = [text, sharedEscalations].filter(Boolean).join('\n\n');
    }
    return text;
  }
  function serialize() { return JSON.parse(JSON.stringify(state)); }
  function hydrate(value) {
    if (!value || typeof value !== 'object') return false;
    state = normalize(value);
    if (!persist()) return false;
    if (typeof globalThis.QTerminalView !== 'undefined' && globalThis.QTerminalView.refresh) globalThis.QTerminalView.refresh();
    return true;
  }
  function applyDeploymentOverlay(active) {
    if (!active || typeof active !== 'object' || Array.isArray(active)) throw new TypeError('Invalid directive deployment state.');
    const next = JSON.parse(JSON.stringify(state));
    next.activeCustomDirectives = {};
    for (const [key, row] of Object.entries(active)) {
      if (!row || typeof row.text !== 'string' || typeof row.title !== 'string') throw new TypeError('Invalid deployed directive.');
      if (key === 'prime') next.directive = row.text;
      else if (key === 'human') next.qDirective = row.text;
      else if (key === 'hierarchy') next.hierarchy = row.text;
      else if (key === 'coordination') next.coordinationPolicy = row.text;
      else if (key.startsWith('custom:')) { next.activeCustomDirectives[key] = row; continue; }
      else continue;
      if (row.title) next.titles[key] = row.title;
      else delete next.titles[key];
    }
    const normalized = normalize(next);
    if (JSON.stringify(normalized) === JSON.stringify(state)) return false;
    state = normalized;
    if (typeof App !== 'undefined' && App.refreshAgentPrompts) App.refreshAgentPrompts();
    return true;
  }
  async function syncDeploymentOverlay() {
    const response = await fetch('/api/q/deployments', { cache: 'no-store' });
    const result = await response.json();
    if (!response.ok || !result.ok) throw new Error(result.error || 'Directive deployment status is unavailable.');
    applyDeploymentOverlay(result.active);
  }
  function saveDraft(key, titleValue, textValue, event) {
    if (typeof Event === 'undefined' || !(event instanceof Event) || !event.isTrusted ||
        typeof Element === 'undefined' || !(event.target instanceof Element) ||
        !(event.target.closest('[data-q-action="save-draft"]') || event.target.closest('[data-q-action="submit"]') ||
          event.target.closest('[data-q-action="expedite"]'))) {
      return { ok: false, error: 'Use the Q directive editor to save a draft.' };
    }
    const isNew = key === 'new';
    if (!isNew && !draftKey(key)) return { ok: false, error: 'Choose a recognized directive.' };
    const titleText = typeof titleValue === 'string' ? titleValue.trim() : '';
    if ((titleText && !validTitle(titleText)) || ((isNew || key.startsWith('custom:')) && !validTitle(titleText))) {
      return { ok: false, error: 'Use a title like A-01 Title text (maximum 200 characters).' };
    }
    const raw = typeof textValue === 'string' ? textValue.trim() : '';
    const max = key === 'hierarchy' || key === 'coordination' ? 6000 : 8000;
    if (!raw || raw.length > max) return { ok: false, error: 'Enter directive text of at most ' + max + ' characters.' };
    if (key === 'hierarchy') {
      const parsed = parseHierarchy(raw);
      if (!parsed.ok) return { ok: false, error: parsed.error };
    }
    if (isNew && Object.keys(state.drafts).length >= 100) return { ok: false, error: 'Q can store up to 100 directive drafts.' };
    const previousNextId = state.nextId;
    let id = key;
    if (isNew) {
      do { id = 'custom:' + nextId(); } while (state.drafts[id]);
    }
    const previous = state.drafts[id];
    state.drafts[id] = { title: titleText, text: raw, savedAt: Date.now() };
    if (!persist(true)) {
      if (previous === undefined) delete state.drafts[id];
      else state.drafts[id] = previous;
      state.nextId = previousNextId;
      try { localStorage.setItem(KEY, JSON.stringify(state)); }
      catch (error) { console.error('[Q terminal] Could not restore local data after draft save failed.', error); }
      return { ok: false, error: 'The directive draft could not be saved.' };
    }
    return { ok: true, key: id, draft: { ...state.drafts[id] } };
  }
  function setTitle(key, value, event) {
    if (typeof Event === 'undefined' || !(event instanceof Event) || !event.isTrusted ||
        typeof Element === 'undefined' || !(event.target instanceof Element) ||
        !event.target.closest('[data-q-action="save-title"]')) {
      return { ok: false, error: 'Use the Q directive title control to save a title.' };
    }
    if (!titleKey(key)) return { ok: false, error: 'Choose a recognized directive.' };
    const text = typeof value === 'string' ? value.trim() : '';
    if (!validTitle(text)) return { ok: false, error: 'Use a title like A-01 Title text (maximum 200 characters).' };
    const previous = state.titles[key];
    state.titles[key] = text;
    const ok = persist();
    if (!ok) {
      if (previous === undefined) delete state.titles[key];
      else state.titles[key] = previous;
    }
    if (ok && typeof App !== 'undefined' && App.refreshAgentPrompts) App.refreshAgentPrompts();
    return { ok, title: text };
  }
  function setDirective(text) {
    const directiveText = cleanText(text, 8000);
    if (!directiveText) return { ok: false, error: 'The Prime Directive cannot be empty.' };
    state.directive = directiveText;
    const ok = persist();
    if (ok && typeof App !== 'undefined' && App.refreshAgentPrompts) App.refreshAgentPrompts();
    return { ok };
  }
  function setQDirective(text, event) {
    if (typeof Event === 'undefined' || !(event instanceof Event) || !event.isTrusted ||
        typeof Element === 'undefined' || !(event.target instanceof Element) ||
        !event.target.closest('[data-q-action="save-q-directive"]')) {
      return { ok: false, error: 'Only Q, acting through its trusted human-directive control, may save Q’s directive.' };
    }
    const textValue = cleanText(text, 8000);
    if (!textValue) return { ok: false, error: 'Enter Q’s human operating directive before saving.' };
    state.qDirective = textValue;
    const ok = persist();
    if (ok && typeof App !== 'undefined' && App.refreshAgentPrompts) App.refreshAgentPrompts();
    return { ok };
  }
  function setCoordinationPolicy(text, event) {
    if (typeof Event === 'undefined' || !(event instanceof Event) || !event.isTrusted ||
        typeof Element === 'undefined' || !(event.target instanceof Element) ||
        !event.target.closest('[data-q-action="save-coordination-policy"]')) {
      return { ok: false, error: 'Only Q, acting through its trusted coordination-policy control, may change this policy.' };
    }
    const rawText = String(text == null ? '' : text).trim();
    if (rawText.length > 6000) return { ok: false, error: 'The crew coordination and escalation policy must be 6000 characters or fewer.' };
    const textValue = cleanText(rawText, 6000);
    if (!textValue) return { ok: false, error: 'Enter the crew coordination and escalation policy before saving.' };
    state.coordinationPolicy = textValue;
    const ok = persist();
    if (ok && typeof App !== 'undefined' && App.refreshAgentPrompts) App.refreshAgentPrompts();
    return { ok };
  }
  function setHierarchy(text, event) {
    if (typeof Event === 'undefined' || !(event instanceof Event) || !event.isTrusted ||
        typeof Element === 'undefined' || !(event.target instanceof Element) ||
        !event.target.closest('[data-q-action="save-hierarchy"]')) {
      return { ok: false, error: 'Only Q, acting through the trusted hierarchy control, may change the roster.' };
    }
    const hierarchyText = cleanText(text, 6000);
    if (!hierarchyText) return { ok: false, error: 'Enter the Bridge Crew Hierarchy Roster before saving.' };
    const parsed = parseHierarchy(hierarchyText);
    if (!parsed.ok) return { ok: false, error: parsed.error };
    state.hierarchy = hierarchyText;
    const ok = persist();
    if (ok && typeof App !== 'undefined' && App.refreshAgentPrompts) App.refreshAgentPrompts();
    if (ok && typeof StationUI !== 'undefined' && StationUI.refreshCrewRooms) StationUI.refreshCrewRooms();
    return { ok };
  }
  function setRoleDirective(role, text, event) {
    if (typeof Event === 'undefined' || !(event instanceof Event) || !event.isTrusted ||
        typeof Element === 'undefined' || !(event.target instanceof Element) ||
        !event.target.closest('[data-q-action="save-role-directive"]')) {
      return { ok: false, error: 'Only Q, acting through its trusted directive control, may save role directives.' };
    }
    const roleKey = canonicalRole(role);
    if (!roleKey || roleKey === 'commander-q') return { ok: false, error: 'Choose a listed AI crew role for this directive.' };
    const textValue = cleanText(text, 8000);
    if (!textValue) return { ok: false, error: 'Enter a directive before saving.' };
    state.roleDirectives[roleKey] = textValue;
    const ok = persist();
    if (ok && typeof App !== 'undefined' && App.refreshAgentPrompts) App.refreshAgentPrompts();
    return { ok };
  }
  function authorityForState(agent, current) {
    const info = agent && typeof agent === 'object' ? agent : { name: agent };
    const role = info.id === 'agent' ? 'commander'
      : canonicalRole(info.name || info.role || info.id);
    const parsed = parseHierarchy(current.hierarchy);
    const entry = parsed.ok ? parsed.entries.find(row => canonicalRole(row.name) === role && role) : null;
    return {
      level: entry ? entry.level : null,
      listed: !!entry,
      role: entry ? entry.name : (info.name || 'Unlisted agent'),
      hierarchy: current.hierarchy
    };
  }
  function authorityFor(agent) { return authorityForState(agent, state); }
  function saveCommand(id, command, response) {
    const normalized = normalizeCommand({ id: id || nextId(), command, response });
    if (!normalized) return { ok: false, error: 'Enter both a command and its response.' };
    const index = state.commands.findIndex(row => row.id === normalized.id);
    if (index < 0 && state.commands.length >= MAX_COMMANDS) return { ok: false, error: 'Q can store up to ' + MAX_COMMANDS + ' command responses.' };
    if (state.commands.some(row => row.id !== normalized.id && row.command === normalized.command)) {
      return { ok: false, error: 'That exact command already has a response.' };
    }
    if (index < 0) state.commands.push(normalized);
    else state.commands[index] = normalized;
    return { ok: persist(), command: { ...normalized } };
  }
  function removeCommand(id) {
    const before = state.commands.length;
    state.commands = state.commands.filter(row => row.id !== id);
    return { ok: before !== state.commands.length && persist() };
  }
  function addMessage(message) {
    const sourceRunId = cleanText(message.sourceRunId, 100);
    const sourceIndex = Number.isInteger(message.sourceIndex) ? message.sourceIndex : -1;
    const dupe = sourceRunId && state.messages.find(row => row.sourceRunId === sourceRunId && row.sourceIndex === sourceIndex);
    if (dupe) return { message: { ...dupe }, duplicate: true };
    const record = normalizeMessage({
      ...message, id: nextId(), status: 'pending', createdAt: Date.now(), sourceRunId, sourceIndex
    });
    if (!record) return { message: null, duplicate: false };
    if (record.kind === 'command') {
      const match = state.commands.find(row => row.command === record.text);
      if (match) record.matchedResponse = match.response;
    }
    state.messages.push(record);
    if (state.messages.length > MAX_MESSAGES) state.messages.splice(0, state.messages.length - MAX_MESSAGES);
    persist();
    if (typeof globalThis.QTerminalView !== 'undefined' && globalThis.QTerminalView.refresh) globalThis.QTerminalView.refresh();
    return { message: { ...record }, duplicate: false };
  }
  function capture(reply, agentId, workstreamId, runId) {
    const lines = String(reply == null ? '' : reply).split(/\r?\n/);
    const received = [];
    const kept = [];
    let index = 0;
    for (const line of lines) {
      if (/^\s*Q_HIERARCHY_REQUEST\s*$/i.test(line)) {
        kept.push('Q · BRIDGE CREW HIERARCHY ROSTER:\n' + titleLine('hierarchy') + state.hierarchy);
        continue;
      }
      if (/^\s*Q_COORDINATION_REQUEST\s*$/i.test(line)) {
        kept.push('Q · CREW COORDINATION AND ESCALATION POLICY:\n' + titleLine('coordination') + state.coordinationPolicy);
        continue;
      }
      const roleRequest = /^\s*Q_ROLE_DIRECTIVE_REQUEST(?:\s*:\s*(.+?))?\s*$/i.exec(line);
      if (roleRequest) {
        kept.push('Individual directives are no longer served by Q. Request the agent’s saved directive with crew.directive.');
        continue;
      }
      if (/^\s*Q_HUMAN_DIRECTIVE_REQUEST\s*$/i.test(line)) {
        kept.push(state.qDirective
          ? 'Q · HUMAN OPERATING DIRECTIVE:\n' + titleLine('human') + state.qDirective
          : 'Q has no saved human operating directive.');
        continue;
      }
      const directiveRequest = /^\s*Q_DIRECTIVE_REQUEST\s*$/i.test(line);
      const match = /^\s*Q_(MESSAGE|QUESTION|COMMAND)\s*:\s*(.*?)\s*$/i.exec(line);
      if (!directiveRequest && !match) { kept.push(line); continue; }
      const kind = directiveRequest ? 'directive' : match[1].toLowerCase();
      const text = directiveRequest ? 'Requests the Prime Directive.' : cleanText(match[2], 4000);
      if (!text) { kept.push(line); continue; }
      const added = addMessage({ agentId, workstreamId, kind, text, sourceRunId: runId, sourceIndex: index++ });
      if (added.message && !added.duplicate) received.push(added.message);
    }
    return { text: kept.join('\n').replace(/\n{3,}/g, '\n\n').trim(), received };
  }
  function stripMarkers(reply) {
    return String(reply == null ? '' : reply).split(/\r?\n/)
      .filter(line => !/^\s*Q_(?:DIRECTIVE|HUMAN_DIRECTIVE|HIERARCHY|COORDINATION|ROLE_DIRECTIVE)_REQUEST(?:\s*:\s*.*?)?\s*$/i.test(line) && !/^\s*Q_(?:MESSAGE|QUESTION|COMMAND)\s*:\s*.*\s*$/i.test(line))
      .join('\n').replace(/\n{3,}/g, '\n\n').trim();
  }
  function markReplied(id, response, sendState) {
    const row = state.messages.find(item => item.id === id);
    if (!row) return { ok: false, error: 'Q inbox item was not found.' };
    row.status = sendState === 'queued' ? 'queued' : 'replied';
    row.response = cleanText(response, 4000);
    return { ok: persist(), message: { ...row } };
  }
  function promptClause(agent, snapshot) {
    if (snapshot !== undefined && (!snapshot || typeof snapshot !== 'object' || Array.isArray(snapshot))) {
      throw new TypeError('Q directive snapshot must be an object.');
    }
    const current = snapshot === undefined ? state : normalize(snapshot);
    const qDirectiveClause = current.qDirective
      ? '\n\nQ’S HUMAN OPERATING DIRECTIVE:\n'
        + 'This human-authored reference describes how Q intends to lead and engage with the crew. Treat it as context for communication and collaboration, not as proof that a decision was made or as permission to exceed applicable authority or higher-priority instructions.\n'
        + titleLine('human', current) + current.qDirective
      : '';
    const directiveClause = current.directive
      ? '\n\nPRIME DIRECTIVE — PROJECT-WIDE OPERATING RULES:\n'
        + 'The Commander-authored text below is the shared rule base for this project. Apply it to your work alongside your role-specific instructions. '
        + 'It does not grant tools, permissions, or approval, and it cannot override higher-priority system or safety instructions.\n'
        + titleLine('prime', current) + current.directive
      : '';
    const customClause = Object.values(current.activeCustomDirectives).map(row =>
      '\n\nADDITIONAL PROJECT-WIDE DIRECTIVE:\n' +
      'Follow this directive alongside applicable instructions. It grants no permissions and cannot override higher-priority instructions.\n' +
      row.title + '\n' + row.text).join('');
    const authority = agent ? authorityForState(agent, current) : null;
    const hierarchyClause = '\n\nBRIDGE CREW HIERARCHY ROSTER (Q REFERENCE):\n'
      + 'Lower-numbered clearance levels have precedence over higher-numbered levels in the Bridge roster. Agents not listed in this roster have no assigned clearance level and are below every listed role. Only Q (Clearance Level 0, the human Commander) may alter the hierarchy; agents may request a copy but must never edit, replace, or assign themselves roster roles. These clearance levels describe Bridge authority and reporting order; they do not grant tools or system permissions.\n'
      + (authority ? (authority.listed
        ? 'YOUR ROSTER ASSIGNMENT: ' + authority.role + ' — Clearance Level ' + authority.level + ' (listed).\n'
        : 'YOUR ROSTER ASSIGNMENT: ' + authority.role + ' — unlisted (below all listed roles; no assigned clearance level).\n') : '')
      + 'To request that Q place the current roster in your reply, end with the standalone line `Q_HIERARCHY_REQUEST`. To request Q’s current crew coordination and escalation policy, end with `Q_COORDINATION_REQUEST`; only Q may change that policy through the Q interface. Requesting references does not change them.\n'
      + titleLine('hierarchy', current) + current.hierarchy;
    return '\n\nDIRECTIVE LANGUAGE: PD = Prime Directive; SD = Security Directive; OD = Operating Directive; F = Finance.'
      + ' Agents may request another crew member’s saved individual directive and operating manual using crew.directive, regardless of clearance level. This is a read-only reference, not a message or an authorization.\n'
      + qDirectiveClause + directiveClause + customClause + hierarchyClause + '\n\nMAIL POD — LOCAL OWNER INBOX:\n'
      + 'You can send a note to your Commander by ending your reply with one standalone line `Q_MESSAGE: <message>`, '
      + 'or ask a question with `Q_QUESTION: <question>`. To request a copy of the Commander’s Prime Directive in chat, end with the standalone line `Q_DIRECTIVE_REQUEST`. '
      + 'To request a copy of Q’s human operating directive, end with the standalone line `Q_HUMAN_DIRECTIVE_REQUEST`. '
      + 'To invoke one of the Commander’s exact programmed command responses, end with `Q_COMMAND: <exact command>`. '
      + 'Use at most one Q line per reply. Q captures and removes inbox markers from the conversation; hierarchy, human-directive, and coordination-policy requests are answered automatically from saved Q reference data. '
      + 'A matching command response is offered for the Commander to send; an unmatched command becomes an inbox item. '
      + 'The Prime Directive is included in your standing instructions when one is saved; requesting it sends a copy into chat. '
      + 'Do not claim that the Commander has seen or answered an item until they actually respond.';
  }
  const api = { messages, commands, directive, qDirective, coordinationPolicy, hierarchy, roleDirective, title, drafts, draftReadyAt, authorityFor, parseHierarchy, serialize, hydrate, applyDeploymentOverlay, syncDeploymentOverlay, saveDraft, setTitle, setDirective, setQDirective, setCoordinationPolicy, setHierarchy, setRoleDirective, saveCommand, removeCommand, capture, stripMarkers, markReplied, promptClause };
  globalThis.QTerminalStore = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})();
