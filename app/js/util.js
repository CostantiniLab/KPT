// Small helpers shared across the app.

export const MACHINES = ['LT-STM Sophia', 'LT-STM Andrea', 'VT-STM Mathilda', 'Oxford AFM', 'Other'];
export const CONC_UNITS = ['mg/mL', 'µg/mL', 'mM', 'µM', 'nM', 'wt%', 'vol%'];
export const QTY_UNITS = ['mg', 'g', 'µg', 'mL', 'µL'];
export const STATUSES = { active: 'Active', used_up: 'Used up', archived: 'Archived' };
export const Q_STATUSES = { open: 'Open', in_progress: 'In progress', answered: 'Answered' };

export const today = () => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};

export function fmtDate(iso) {
  if (!iso) return '';
  const [y, m, d] = iso.slice(0, 10).split('-').map(Number);
  return new Date(y, m - 1, d).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' });
}

export function fmtDateTime(iso) {
  if (!iso) return '';
  return new Date(iso).toLocaleString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' });
}

export function fmtNum(v) {
  if (v === null || v === undefined || v === '') return '';
  const n = Number(v);
  return Number.isFinite(n) ? String(+n.toPrecision(6)) : String(v);
}

export function fmtBytes(n) {
  if (!n && n !== 0) return '';
  if (n < 1024) return `${n} B`;
  if (n < 1048576) return `${(n / 1024).toFixed(0)} KB`;
  return `${(n / 1048576).toFixed(1)} MB`;
}

// Suggest a short code for the sample ID from a polymer name, e.g.
//   "Poly(3-hexylthiophene) (P3HT)" -> P3HT   (acronym in brackets wins)
//   "PTB7-Th"                        -> PTB7TH
//   "Poly(3-hexylthiophene)"         -> P3H
//   "polystyrene"                    -> PS
export function suggestShortCode(name) {
  const s = (name || '').trim();
  if (!s) return '';
  const paren = s.match(/\(([A-Za-z0-9-]{2,14})\)\s*$/);
  if (paren && /[A-Z]/.test(paren[1]) && paren[1] === paren[1].toUpperCase()) {
    return paren[1].replace(/[^A-Za-z0-9]/g, '').slice(0, 10).toUpperCase();
  }
  const compact = s.replace(/[^A-Za-z0-9]/g, '');
  const looksLikeCode = !/\s/.test(s) && !/^poly/i.test(s) && compact.length <= 10;
  if (looksLikeCode) return compact.toUpperCase();
  let out = '';
  for (const t of s.split(/[^A-Za-z0-9]+/).filter(Boolean)) {
    if (/^poly/i.test(t)) {
      out += 'P';
      if (t.length > 4) out += t[4].toUpperCase();
    } else if (/^\d+$/.test(t)) {
      out += t;
    } else if (/^[A-Z0-9]{2,}$/.test(t)) {
      out += t; // already an abbreviation, keep it
    } else {
      out += t[0].toUpperCase();
    }
  }
  return out.slice(0, 10) || 'POLY';
}

export function cleanShortCode(code) {
  return (code || '').replace(/[^A-Za-z0-9]/g, '').toUpperCase().slice(0, 12);
}

export function sampleIdBase(code, date) {
  if (!code || !date) return '';
  const [y, m] = date.split('-');
  return `${cleanShortCode(code)}-${m}${y.slice(2)}`;
}

// "Toluene : Chloroform (3 : 1)"
export function solventSummary(list, solventsById) {
  if (!list || !list.length) return '';
  const names = list.map((s) => solventsById.get(s.solvent_id)?.name || '?');
  if (list.length === 1) return names[0];
  return `${names.join(' : ')} (${list.map((s) => fmtNum(s.parts)).join(' : ')})`;
}

export function concSummary(d) {
  if (d.concentration_value === null || d.concentration_value === undefined || d.concentration_value === '') return '';
  return `${fmtNum(d.concentration_value)} ${d.concentration_unit || ''}`.trim();
}

export function machineLabel(d) {
  return d.machine === 'Other' ? `Other: ${d.machine_other || ''}` : d.machine;
}

// Location tree helpers
export function locationPath(id, locById) {
  const parts = [];
  let cur = locById.get(id);
  let guard = 0;
  while (cur && guard++ < 50) {
    parts.unshift(cur.name);
    cur = cur.parent_id ? locById.get(cur.parent_id) : null;
  }
  return parts;
}

export function locationDescendants(id, locations) {
  const out = new Set([id]);
  let grew = true;
  while (grew) {
    grew = false;
    for (const l of locations) {
      if (l.parent_id && out.has(l.parent_id) && !out.has(l.id)) {
        out.add(l.id);
        grew = true;
      }
    }
  }
  return out;
}

// Depth-first ordered list of { loc, depth, path }
export function locationTree(locations) {
  const children = new Map();
  for (const l of locations) {
    const k = l.parent_id || 0;
    if (!children.has(k)) children.set(k, []);
    children.get(k).push(l);
  }
  for (const arr of children.values()) arr.sort((a, b) => a.name.localeCompare(b.name));
  const out = [];
  const walk = (pid, depth, path) => {
    for (const l of children.get(pid) || []) {
      const p = [...path, l.name];
      out.push({ loc: l, depth, path: p });
      walk(l.id, depth + 1, p);
    }
  };
  walk(0, 0, []);
  return out;
}

// Files
export function readFileAsBase64(file) {
  return new Promise((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve(String(r.result).split(',')[1] || '');
    r.onerror = () => reject(r.error);
    r.readAsDataURL(file);
  });
}

export function base64ToBlob(b64, type) {
  const bin = atob(b64);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return new Blob([bytes], { type: type || 'application/octet-stream' });
}

export function downloadBlob(blob, filename) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
}

export function fileExt(name) {
  const m = (name || '').toLowerCase().match(/\.([a-z0-9]+)$/);
  return m ? m[1] : '';
}

export const STRUCTURE_EXTS = ['cdx', 'cdxml', 'mol', 'sdf', 'sd', 'rxn', 'ket', 'cml', 'smi', 'smiles', 'mol2', 'xyz', 'pdb', 'cjson'];
export const IMAGE_EXTS = ['png', 'jpg', 'jpeg', 'gif', 'svg', 'webp'];

export function normalise(s) {
  return (s || '').toString().toLowerCase().normalize('NFKD').replace(/[̀-ͯ]/g, '');
}

export function errorMessage(e) {
  if (!e) return 'Unknown error';
  const msg = e.message || e.error_description || e.details || String(e);
  if (/foreign key/i.test(msg) || e.code === '23503') return 'This item is still in use, so it cannot be deleted.';
  if (/duplicate key|unique/i.test(msg) || e.code === '23505') return 'An item with that name already exists.';
  if (/passcode|row-level security|42501/i.test(msg) || e.code === '42501') return 'The lab passcode was rejected. Please lock and sign in again.';
  if (/Failed to fetch|NetworkError/i.test(msg)) return 'Could not reach the database. Check your internet connection.';
  return msg;
}
