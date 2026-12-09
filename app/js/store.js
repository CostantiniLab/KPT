// Holds the loaded data and keeps it in sync with the database.

import { useEffect, useState } from '../vendor/preact-htm.mjs';
import { locationPath } from './util.js';

const listeners = new Set();
let state = { backend: null, data: null, loading: false, error: null, lastLoaded: null };

function set(patch) {
  state = { ...state, ...patch };
  listeners.forEach((fn) => fn(state));
}

export function useStore() {
  const [s, setS] = useState(state);
  useEffect(() => {
    listeners.add(setS);
    setS(state);
    return () => listeners.delete(setS);
  }, []);
  return s;
}

export const getState = () => state;
export const backend = () => state.backend;

let pollTimer = null;
let unsubscribe = null;

export function setBackend(b) {
  if (unsubscribe) unsubscribe();
  if (pollTimer) clearInterval(pollTimer);
  set({ backend: b, data: null, error: null });
  if (!b) return;
  unsubscribe = b.onRemoteChange(() => reload({ quiet: true }));
  // Safety net in case a realtime message is missed.
  pollTimer = setInterval(() => { if (document.visibilityState === 'visible') reload({ quiet: true }); }, 60000);
}

window.addEventListener('focus', () => { if (state.backend && state.data) reload({ quiet: true }); });

let inflight = null;
export async function reload({ quiet = false } = {}) {
  const b = state.backend;
  if (!b) return;
  if (inflight) return inflight;
  if (!quiet) set({ loading: true });
  inflight = (async () => {
    try {
      const raw = await b.loadAll();
      set({ data: derive(raw), loading: false, error: null, lastLoaded: new Date() });
    } catch (e) {
      set({ loading: false, error: e });
    } finally {
      inflight = null;
    }
  })();
  return inflight;
}

// Run a write, then reload and tell the other open copies of the app.
export async function mutate(fn) {
  const result = await fn(state.backend);
  await reload({ quiet: true });
  state.backend.notifyChange();
  return result;
}

const byId = (rows) => new Map(rows.map((r) => [r.id, r]));

// Build joined, ready-to-display records from the raw tables.
function derive(raw) {
  const institutions = byId(raw.institutions);
  const collaborators = byId(raw.collaborators);
  const tags = byId(raw.tags);
  const solvents = byId(raw.solvents);
  const locations = byId(raw.locations);

  const solventsByDep = new Map();
  for (const ds of raw.deposition_solvents) {
    if (!solventsByDep.has(ds.deposition_id)) solventsByDep.set(ds.deposition_id, []);
    solventsByDep.get(ds.deposition_id).push(ds);
  }
  const depsByPolymer = new Map();
  for (const d of raw.depositions) {
    const dep = { ...d, solvents: (solventsByDep.get(d.id) || []).sort((a, b) => (solvents.get(a.solvent_id)?.name || '').localeCompare(solvents.get(b.solvent_id)?.name || '')) };
    if (!depsByPolymer.has(d.polymer_id)) depsByPolymer.set(d.polymer_id, []);
    depsByPolymer.get(d.polymer_id).push(dep);
  }
  const group = (rows, key) => {
    const m = new Map();
    for (const r of rows) {
      if (!m.has(r[key])) m.set(r[key], []);
      m.get(r[key]).push(r);
    }
    return m;
  };
  const pcBy = group(raw.polymer_collaborators, 'polymer_id');
  const ptBy = group(raw.polymer_tags, 'polymer_id');
  const filesBy = group(raw.files, 'polymer_id');

  const polymers = raw.polymers.map((p) => {
    const collabs = (pcBy.get(p.id) || []).sort((a, b) => a.position - b.position).map((pc) => {
      const c = collaborators.get(pc.collaborator_id);
      const instId = pc.institution_id || c?.institution_id || null;
      return { collaborator_id: pc.collaborator_id, institution_override: pc.institution_id, name: c?.name || '?', institution_id: instId, institution: instId ? institutions.get(instId)?.name || '' : '' };
    });
    const allDeps = (depsByPolymer.get(p.id) || []).sort((a, b) => a.seq - b.seq);
    return {
      ...p,
      collaborators: collabs,
      institutions: [...new Set(collabs.map((c) => c.institution).filter(Boolean))],
      tags: (ptBy.get(p.id) || []).map((pt) => tags.get(pt.tag_id)).filter(Boolean).sort((a, b) => a.name.localeCompare(b.name)),
      locationPath: p.location_id ? locationPath(p.location_id, locations) : [],
      depositions: allDeps.filter((d) => !d.deleted_at),
      deletedDepositions: allDeps.filter((d) => d.deleted_at),
      files: (filesBy.get(p.id) || []).sort((a, b) => a.id - b.id),
    };
  });

  const sortName = (a, b) => a.name.localeCompare(b.name);
  return {
    raw,
    institutions, collaborators, tags, solvents, locations,
    lists: {
      institutions: [...raw.institutions].sort(sortName),
      collaborators: [...raw.collaborators].sort(sortName),
      tags: [...raw.tags].sort(sortName),
      solvents: [...raw.solvents].sort(sortName),
      locations: raw.locations,
    },
    polymers: polymers.filter((p) => !p.deleted_at),
    deletedPolymers: polymers.filter((p) => p.deleted_at),
    allPolymers: new Map(polymers.map((p) => [p.id, p])),
  };
}
