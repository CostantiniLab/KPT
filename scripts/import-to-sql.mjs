// Bulk import: turns a JSON list of samples into SQL to run in the Supabase SQL editor.
//   node scripts/import-to-sql.mjs samples.json > import.sql
// Missing collaborators, institutions, tags, solvents and locations are created.
// Sample and deposition IDs are assigned by the database as usual.
//
// Input format (only name and date_delivered are required):
// [
//   {
//     "name": "Poly(3-hexylthiophene) (P3HT)", "short_code": "P3HT", "date_delivered": "2026-03-14",
//     "collaborators": [{ "name": "Dr A. Example", "institution": "Example University" }],
//     "question": "…", "question_status": "open", "tags": ["Mass distribution"],
//     "location": "Cupboard > Left > Bottom shelf > Blue tray",
//     "quantity_value": 25, "quantity_unit": "mg", "mn": 18, "mw": 27, "dispersity": 1.5,
//     "notes": "…", "status": "active",
//     "depositions": [
//       { "date": "2026-03-20", "machine": "LT-STM Sophia", "machine_other": null,
//         "solvents": [{ "name": "Toluene", "parts": 3 }, { "name": "Chloroform", "parts": 1 }],
//         "concentration_value": 0.1, "concentration_unit": "mg/mL", "comments": "…" }
//     ]
//   }
// ]
import { readFileSync } from 'node:fs';

const MACHINES = ['LT-STM Sophia', 'LT-STM Andrea', 'VT-STM Mathilda', 'Oxford AFM', 'Other'];
const samples = JSON.parse(readFileSync(process.argv[2], 'utf8'));
const q = (v) => (v === null || v === undefined || v === '' ? 'null' : `'${String(v).replace(/'/g, "''")}'`);
const jq = (o) => `'${JSON.stringify(o).replace(/'/g, "''")}'::jsonb`;

function shortCode(name) {
  const paren = name.match(/\(([A-Za-z0-9-]{2,14})\)\s*$/);
  if (paren && paren[1] === paren[1].toUpperCase()) return paren[1].replace(/[^A-Za-z0-9]/g, '').slice(0, 10);
  const compact = name.replace(/[^A-Za-z0-9]/g, '');
  if (!/\s/.test(name.trim()) && !/^poly/i.test(name) && compact.length <= 10) return compact.toUpperCase();
  let out = '';
  for (const t of name.split(/[^A-Za-z0-9]+/).filter(Boolean)) {
    if (/^poly/i.test(t)) out += 'P' + (t[4] ? t[4].toUpperCase() : '');
    else if (/^\d+$/.test(t) || /^[A-Z0-9]{2,}$/.test(t)) out += t;
    else out += t[0].toUpperCase();
  }
  return out.slice(0, 10) || 'POLY';
}

const out = ['-- KPT bulk import: ' + samples.length + ' sample(s). Run in the Supabase SQL editor.', 'begin;'];
samples.forEach((s, i) => {
  if (!s.name || !s.date_delivered) throw new Error(`Sample ${i + 1} needs name and date_delivered`);
  for (const d of s.depositions || []) {
    if (!MACHINES.includes(d.machine)) throw new Error(`Sample ${i + 1}: unknown machine "${d.machine}" (use one of ${MACHINES.join(', ')})`);
  }
  const locParts = (s.location || '').split('>').map((x) => x.trim()).filter(Boolean);
  const lines = [];
  lines.push(`do $$`, `declare pid bigint; lid bigint := null; cid bigint; iid bigint; collabs jsonb := '[]'; tag_ids jsonb := '[]'; sols jsonb; sid bigint;`, `begin`);
  for (const part of locParts) {
    lines.push(`  select id into cid from public.locations where name = ${q(part)} and parent_id is not distinct from lid;`,
      `  if cid is null then insert into public.locations (name, parent_id) values (${q(part)}, lid) returning id into cid; end if;`,
      `  lid := cid; cid := null;`);
  }
  for (const c of s.collaborators || []) {
    lines.push(`  iid := null;`);
    if (c.institution) {
      lines.push(`  insert into public.institutions (name) values (${q(c.institution)}) on conflict (name) do nothing;`,
        `  select id into iid from public.institutions where name = ${q(c.institution)};`);
    }
    lines.push(`  insert into public.collaborators (name, institution_id) values (${q(c.name)}, iid) on conflict (name) do nothing;`,
      `  select id into cid from public.collaborators where name = ${q(c.name)};`,
      `  collabs := collabs || jsonb_build_array(jsonb_build_object('collaborator_id', cid, 'institution_id',`,
      `    case when iid is distinct from (select institution_id from public.collaborators where id = cid) then iid end));`);
  }
  for (const t of s.tags || []) {
    lines.push(`  insert into public.tags (name) values (${q(t)}) on conflict (name) do nothing;`,
      `  tag_ids := tag_ids || to_jsonb((select id from public.tags where name = ${q(t)}));`);
  }
  const p = {
    short_code: (s.short_code || shortCode(s.name)).replace(/[^A-Za-z0-9]/g, '').toUpperCase().slice(0, 12),
    name: s.name, date_delivered: s.date_delivered, question: s.question ?? null, question_status: s.question_status || 'open',
    quantity_value: s.quantity_value ?? null, quantity_unit: s.quantity_unit || 'mg', mn: s.mn ?? null, mw: s.mw ?? null,
    dispersity: s.dispersity ?? (s.mn && s.mw ? +(s.mw / s.mn).toFixed(3) : null), notes: s.notes ?? null, status: s.status || 'active',
  };
  lines.push(`  select id into pid from public.save_polymer(${jq(p)} || jsonb_build_object('location_id', lid, 'collaborators', collabs, 'tag_ids', tag_ids));`);
  for (const d of s.depositions || []) {
    lines.push(`  sols := '[]';`);
    for (const so of d.solvents || []) {
      lines.push(`  insert into public.solvents (name) values (${q(so.name)}) on conflict (name) do nothing;`,
        `  sols := sols || jsonb_build_array(jsonb_build_object('solvent_id', (select id from public.solvents where name = ${q(so.name)}), 'parts', ${Number(so.parts) || 1}));`);
    }
    const dep = { deposited_on: d.date || d.deposited_on, machine: d.machine, machine_other: d.machine_other ?? null,
      concentration_value: d.concentration_value ?? null, concentration_unit: d.concentration_unit || 'mg/mL', comments: d.comments ?? null };
    lines.push(`  perform public.save_deposition(${jq(dep)} || jsonb_build_object('polymer_id', pid, 'solvents', sols));`);
  }
  lines.push(`  raise notice 'Imported %', (select sample_id from public.polymers where id = pid);`, `end $$;`);
  out.push(lines.join('\n'));
});
out.push('commit;');
process.stdout.write(out.join('\n\n') + '\n');
