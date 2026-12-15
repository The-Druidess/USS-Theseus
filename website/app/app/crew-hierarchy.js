'use strict';
((root, factory) => {
  const api = factory();
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.CrewHierarchy = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, () => {
  function canonicalRole(value) {
    const raw = String(value || '').trim();
    const title = raw.includes(':') ? raw.slice(0, raw.indexOf(':')).trim() : raw;
    const name = title.replace(/\s+\([^)]*\)$/, '')
      .toLocaleUpperCase().replace(/^THE\s+/, '').replace(/\s+/g, ' ');
    const aliases = {
      'COMMANDER-Q': 'commander-q',
      Q: 'commander-q',
      CAPTAIN: 'commander-q',
      COMMANDER: 'commander',
      'FIRST-OFFICER': 'first-officer',
      'JEAN-LUC': 'commander',
      'JEAN-LUC PICARD': 'commander',
      PICARD: 'commander',
      'FIRST OFFICER': 'first-officer',
      'NUMBER TWO': 'first-officer',
      'CHIEF OPS OFFICER': 'chief-ops',
      'CHIEF-OPS': 'chief-ops',
      'CHIEF OPERATIONS OFFICER': 'chief-ops',
      'CHIEF SECURITY OFFICER': 'chief-security',
      'CHIEF-SECURITY': 'chief-security',
      'TACTICAL OFFICER': 'chief-security',
      WORF: 'chief-security',
      'SECOND SECURITY OFFICER': 'second-security',
      ODO: 'second-security',
      'CHIEF COMM OFFICER': 'chief-comm',
      'CHIEF COMMS OFFICER': 'chief-comm',
      'CHIEF COMMUNICATIONS OFFICER': 'chief-comm',
      'CHIEF-COMM': 'chief-comm',
      'COMMS OFFICER': 'chief-comm',
      SEVEN: 'chief-comm',
      'SEVEN OF NINE': 'chief-comm',
      'CHIEF MED OFFICER': 'chief-med',
      'CHIEF-MED': 'chief-med',
      'MEDICAL OFFICER': 'chief-med',
      'MED OFFICER': 'chief-med',
      BEVERLY: 'chief-med',
      'BEVERLY CRUSHER': 'chief-med',
      CRUSHER: 'chief-med',
      'SECOND MED OFFICER': 'second-med',
      'SECOND MEDICAL OFFICER': 'second-med',
      DOCTOR: 'second-med',
      EMH: 'second-med',
      'CHIEF SCIENCE OFFICER': 'chief-science',
      'CHIEF-SCIENCE': 'chief-science',
      'SCIENCE OFFICER': 'chief-science',
      'SCI OFFICER': 'chief-science',
      GEORDI: 'chief-science',
      'GEORDI LAFORGE': 'chief-science',
      LAFORGE: 'chief-science',
      'SECOND SCIENCE OFFICER': 'second-science',
      'JADZIA DAX': 'second-science',
      'CHIEF HELM OFFICER': 'chief-helm',
      'CHIEF-HELM': 'chief-helm',
      'HELM OFFICER': 'chief-helm',
      'TOM PARIS': 'chief-helm',
      PARIS: 'chief-helm',
      'CHIEF ENGINEER': 'chief-engineer',
      'CHIEF-ENGINEER': 'chief-engineer',
      "MILES O'BRIEN": 'chief-engineer',
      'MILES O’BRIEN': 'chief-engineer',
      SCOTTY: 'chief-engineer',
      'MONTGOMERY SCOTT': 'chief-engineer',
      AMBASSADOR: 'ambassador',
      EMBASSADOR: 'ambassador',
      DEANNA: 'ambassador',
      'DEANNA TROI': 'ambassador',
      TROI: 'ambassador',
      TREASURER: 'treasurer',
      QUARK: 'treasurer',
      'KIRA NYRES': 'chief-ops',
      'KIRA NERYS': 'chief-ops',
      DATA: 'first-officer',
      SHERLOCK: 'first-officer'
    };
    return aliases[name] || '';
  }
  function parseHierarchy(text) {
    const entries = [];
    for (const line of String(text || '').split(/\r?\n/)) {
      const value = line.trim().replace(/^[\u25cf\u25cb]\s*/, '');
      if (!value || /^the bridge crew hierarchy roster:?$/i.test(value)) continue;
      const match = /^(.+?)\s*(?:—|–|-)\s*(?:Clearance\s+)?Level\s+(\d+)\s*$/i.exec(value);
      if (!match) return { ok: false, error: 'Each hierarchy entry must use “Name — Clearance Level N”.' };
      const level = Number(match[2]);
      if (!Number.isSafeInteger(level) || level > 99) return { ok: false, error: 'Clearance levels must be whole numbers from 0 to 99.' };
      entries.push({ name: match[1].trim(), level, role: canonicalRole(match[1]) });
    }
    const levelZero = entries.filter(entry => entry.level === 0);
    if (levelZero.length !== 1 || canonicalRole(levelZero[0].name) !== 'commander-q') {
      return { ok: false, error: 'Q must be the only Clearance Level 0 entry in the hierarchy.' };
    }
    const names = entries.map(entry => entry.name.toLocaleLowerCase());
    if (new Set(names).size !== names.length) return { ok: false, error: 'Each hierarchy role may appear only once.' };
    const roles = entries.map(entry => entry.role).filter(Boolean);
    if (new Set(roles).size !== roles.length) return { ok: false, error: 'A Bridge Crew role may appear only once, including under alternate titles.' };
    return { ok: true, entries };
  }
  return { canonicalRole, parseHierarchy };
});
