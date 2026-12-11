// Demo backend: keeps everything in this browser's localStorage so the app can
// be tried before the shared database is set up. It mimics the database rules
// (sample IDs, deposition numbering, "in use" checks, history).

import { sampleIdBase } from './util.js';

const KEY = 'kpt-demo-db-v1';
const TABLES = ['institutions', 'collaborators', 'tags', 'solvents', 'locations', 'polymers',
  'polymer_collaborators', 'polymer_tags', 'files', 'depositions', 'deposition_solvents', 'history'];

function seed() {
  const db = { seq: 0 };
  for (const t of TABLES) db[t] = [];
  const now = new Date().toISOString();
  const add = (t, row) => {
    const r = { id: ++db.seq, created_at: now, ...row };
    db[t].push(r);
    return r;
  };
  ['Toluene', 'Chloroform', 'Chlorobenzene', 'Trichlorobenzene', 'Methanol'].forEach((name) => add('solvents', { name }));
  const tags = ['Mass distribution', 'Homocoupling defect', 'Block polymer', 'Assembly'].map((name) => add('tags', { name }));
  const uni = add('institutions', { name: 'Example University' });
  const inst2 = add('institutions', { name: 'Example Institute of Technology' });
  const c1 = add('collaborators', { name: 'Dr A. Example', institution_id: uni.id, email: null });
  const c2 = add('collaborators', { name: 'Dr B. Sample', institution_id: inst2.id, email: null });
  const cup = add('locations', { name: 'Cupboard', parent_id: null });
  const left = add('locations', { name: 'Left', parent_id: cup.id });
  const shelf = add('locations', { name: 'Bottom shelf', parent_id: left.id });
  const tray = add('locations', { name: 'Blue tray', parent_id: shelf.id });
  add('locations', { name: 'Fridge', parent_id: null });
  const p = add('polymers', {
    sample_id: 'P3HT-0326', short_code: 'P3HT', name: 'Poly(3-hexylthiophene) (P3HT)', date_delivered: '2026-03-14',
    question: 'Is the mass distribution bimodal, and are homocoupling defects visible on the surface?',
    question_status: 'open', location_id: tray.id, quantity_value: 25, quantity_unit: 'mg', mn: 18, mw: 27,
    dispersity: 1.5, notes: 'Demo entry – delete or edit freely.', status: 'active', last_deposition_seq: 1, updated_at: now, deleted_at: null,
  });
  db.polymer_collaborators.push({ polymer_id: p.id, collaborator_id: c1.id, institution_id: null, position: 0 });
  db.polymer_tags.push({ polymer_id: p.id, tag_id: tags[0].id }, { polymer_id: p.id, tag_id: tags[1].id });
  const d = add('depositions', {
    polymer_id: p.id, seq: 1, deposition_code: 'P3HT-0326-D1', deposited_on: '2026-03-20', machine: 'LT-STM Sophia',
    machine_other: null, concentration_value: 0.1, concentration_unit: 'mg/mL', comments: 'Electrospray deposition on Au(111).',
    updated_at: now, deleted_at: null,
  });
  db.deposition_solvents.push({ deposition_id: d.id, solvent_id: 1, parts: 3 }, { deposition_id: d.id, solvent_id: 2, parts: 1 });
  void c2;
  return db;
}

export function createDemoBackend() {
  let db;
  try {
    db = JSON.parse(localStorage.getItem(KEY)) || seed();
  } catch {
    db = seed();
  }
  const save = () => {
    try {
      localStorage.setItem(KEY, JSON.stringify(db));
    } catch (e) {
      throw new Error('This browser has run out of space for demo data (large files?).');
    }
  };
  save();

  const now = () => new Date().toISOString();
  const clone = (x) => JSON.parse(JSON.stringify(x));
  const log = (table, row, action, oldRow, newRow) => {
    const strip = (r) => { if (!r) return null; const { data_base64, ...rest } = r; return rest; };
    let pid = row.polymer_id ?? (table === 'polymers' ? row.id : null);
    if (table === 'deposition_solvents') pid = db.depositions.find((d) => d.id === row.deposition_id)?.polymer_id ?? null;
    db.history.push({ id: ++db.seq, at: now(), table_name: table, row_id: String(row.id ?? ''), polymer_id: pid, action, old_data: strip(oldRow), new_data: strip(newRow) });
  };
  const err = (message, code) => Object.assign(new Error(message), { code });

  const uniqueName = (table, row, id) => {
    if (['institutions', 'collaborators', 'tags', 'solvents'].includes(table)) {
      if (db[table].some((r) => r.id !== id && r.name.trim().toLowerCase() === (row.name || '').trim().toLowerCase())) throw err('duplicate key', '23505');
    }
    if (table === 'locations') {
      if (db.locations.some((r) => r.id !== id && (r.parent_id || null) === (row.parent_id || null) && r.name.trim().toLowerCase() === (row.name || '').trim().toLowerCase())) throw err('duplicate key', '23505');
    }
  };

  const makeSampleId = (code, date, excludeId) => {
    const base = sampleIdBase(code, date);
    let cand = base;
    for (let n = 2; db.polymers.some((p) => p.sample_id === cand && p.id !== excludeId); n++) cand = `${base}-${n}`;
    return cand;
  };

  const inUse = (table, id) => {
    switch (table) {
      case 'collaborators': return db.polymer_collaborators.some((r) => r.collaborator_id === id);
      case 'tags': return db.polymer_tags.some((r) => r.tag_id === id);
      case 'solvents': return db.deposition_solvents.some((r) => r.solvent_id === id);
      case 'locations': return db.locations.some((r) => r.parent_id === id);
      default: return false;
    }
  };

  return {
    kind: 'demo',
    async checkPasscode() { return true; },

    async loadAll() {
      const snap = {};
      for (const t of TABLES) if (t !== 'history') snap[t] = clone(db[t]);
      snap.files = snap.files.map(({ data_base64, ...rest }) => rest);
      return snap;
    },

    async previewSampleId(code, date, polymerId) {
      return makeSampleId(code, date, polymerId);
    },

    async savePolymer(p) {
      const fields = ['short_code', 'name', 'date_delivered', 'question', 'question_status', 'location_id', 'quantity_value',
        'quantity_unit', 'mn', 'mw', 'dispersity', 'notes', 'status'];
      const vals = {};
      for (const f of fields) vals[f] = p[f] === '' || p[f] === undefined ? null : p[f];
      vals.short_code = (vals.short_code || '').toUpperCase();
      vals.question_status ||= 'open';
      vals.status ||= 'active';
      vals.quantity_unit ||= 'mg';
      let rec;
      if (!p.id) {
        rec = { id: ++db.seq, ...vals, sample_id: makeSampleId(vals.short_code, vals.date_delivered), created_at: now(), updated_at: now(), deleted_at: null };
        db.polymers.push(rec);
        log('polymers', rec, 'insert', null, rec);
      } else {
        rec = db.polymers.find((x) => x.id === p.id);
        if (!rec) throw err('Sample not found');
        const old = clone(rec);
        const hasDeps = (rec.last_deposition_seq || 0) > 0;
        Object.assign(rec, vals, { updated_at: now() });
        if (hasDeps) rec.short_code = old.short_code;
        else if (rec.short_code !== old.short_code || rec.date_delivered.slice(0, 7) !== old.date_delivered.slice(0, 7)) {
          rec.sample_id = makeSampleId(rec.short_code, rec.date_delivered, rec.id);
        }
        log('polymers', rec, 'update', old, rec);
      }
      if (p.collaborators) {
        db.polymer_collaborators = db.polymer_collaborators.filter((r) => r.polymer_id !== rec.id);
        p.collaborators.forEach((c, i) => db.polymer_collaborators.push({ polymer_id: rec.id, collaborator_id: c.collaborator_id, institution_id: c.institution_id || null, position: i }));
      }
      if (p.tag_ids) {
        db.polymer_tags = db.polymer_tags.filter((r) => r.polymer_id !== rec.id);
        p.tag_ids.forEach((t) => db.polymer_tags.push({ polymer_id: rec.id, tag_id: t }));
      }
      save();
      return clone(rec);
    },

    async saveDeposition(d) {
      if (d.machine === 'Other' && !(d.machine_other || '').trim()) throw err('Please name the other machine.');
      const vals = {
        deposited_on: d.deposited_on, machine: d.machine, machine_other: d.machine === 'Other' ? d.machine_other : null,
        concentration_value: d.concentration_value === '' ? null : d.concentration_value,
        concentration_unit: d.concentration_unit || 'mg/mL', comments: d.comments || null,
      };
      let rec;
      if (!d.id) {
        const p = db.polymers.find((x) => x.id === d.polymer_id);
        p.last_deposition_seq = (p.last_deposition_seq || 0) + 1;
        const seq = p.last_deposition_seq;
        rec = { id: ++db.seq, polymer_id: p.id, seq, deposition_code: `${p.sample_id}-D${seq}`, ...vals, created_at: now(), updated_at: now(), deleted_at: null };
        db.depositions.push(rec);
        log('depositions', rec, 'insert', null, rec);
      } else {
        rec = db.depositions.find((x) => x.id === d.id);
        const old = clone(rec);
        Object.assign(rec, vals, { updated_at: now() });
        log('depositions', rec, 'update', old, rec);
      }
      if (d.solvents) {
        db.deposition_solvents = db.deposition_solvents.filter((r) => r.deposition_id !== rec.id);
        d.solvents.forEach((s) => db.deposition_solvents.push({ deposition_id: rec.id, solvent_id: s.solvent_id, parts: Number(s.parts) || 1 }));
      }
      save();
      return clone(rec);
    },

    async insert(table, row) {
      uniqueName(table, row);
      const rec = { id: ++db.seq, created_at: now(), ...row };
      db[table].push(rec);
      log(table, rec, 'insert', null, rec);
      save();
      return clone(rec);
    },

    async update(table, id, patch) {
      const rec = db[table].find((r) => r.id === id);
      if (!rec) throw err('Not found');
      uniqueName(table, { ...rec, ...patch }, id);
      const old = clone(rec);
      Object.assign(rec, patch);
      if ('updated_at' in rec) rec.updated_at = now();
      let action = 'update';
      if (!old.deleted_at && rec.deleted_at) action = 'moved to recycle bin';
      if (old.deleted_at && !rec.deleted_at) action = 'restored';
      log(table, rec, action, old, rec);
      save();
      return clone(rec);
    },

    async remove(table, id) {
      if (inUse(table, id)) throw err('foreign key', '23503');
      const rec = db[table].find((r) => r.id === id);
      db[table] = db[table].filter((r) => r.id !== id);
      if (table === 'polymers') {
        const depIds = new Set(db.depositions.filter((d) => d.polymer_id === id).map((d) => d.id));
        db.depositions = db.depositions.filter((d) => d.polymer_id !== id);
        db.deposition_solvents = db.deposition_solvents.filter((d) => !depIds.has(d.deposition_id));
        db.polymer_collaborators = db.polymer_collaborators.filter((r) => r.polymer_id !== id);
        db.polymer_tags = db.polymer_tags.filter((r) => r.polymer_id !== id);
        db.files = db.files.filter((r) => r.polymer_id !== id);
      }
      if (table === 'locations') db.polymers.forEach((p) => { if (p.location_id === id) p.location_id = null; });
      if (table === 'depositions') db.deposition_solvents = db.deposition_solvents.filter((d) => d.deposition_id !== id);
      if (table === 'institutions') {
        db.collaborators.forEach((c) => { if (c.institution_id === id) c.institution_id = null; });
        db.polymer_collaborators.forEach((c) => { if (c.institution_id === id) c.institution_id = null; });
      }
      if (rec) log(table, rec, 'delete', rec, null);
      save();
    },

    async addFile(row) {
      const rec = { id: ++db.seq, created_at: now(), ...row };
      db.files.push(rec);
      log('files', rec, 'insert', null, rec);
      save();
      const { data_base64, ...meta } = rec;
      return meta;
    },

    async getFileData(id) {
      return db.files.find((f) => f.id === id)?.data_base64;
    },

    async history(polymerId) {
      return clone(db.history.filter((h) => !polymerId || h.polymer_id === polymerId).sort((a, b) => b.id - a.id).slice(0, 200));
    },

    onRemoteChange() { return () => {}; },
    notifyChange() {},

    reset() {
      localStorage.removeItem(KEY);
    },
  };
}
