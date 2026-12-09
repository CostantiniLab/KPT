// Turns a backup JSON file into SQL that restores it, replacing what is in the database.
//   node scripts/backup-to-sql.mjs backup.json > restore.sql
// Then run restore.sql with psql, or in the Supabase SQL editor if it is small enough.
import { readFileSync } from 'node:fs';

const TABLES = ['institutions', 'collaborators', 'tags', 'solvents', 'locations', 'polymers',
  'polymer_collaborators', 'polymer_tags', 'files', 'depositions', 'deposition_solvents', 'history'];
const IDENTITY = new Set(['institutions', 'collaborators', 'tags', 'solvents', 'locations', 'polymers', 'files', 'depositions', 'history']);

const backup = JSON.parse(readFileSync(process.argv[2], 'utf8'));
if (backup.format !== 'kpt-backup-1') throw new Error('Not a KPT backup file');

const lit = (v) => {
  if (v === null || v === undefined) return 'null';
  if (typeof v === 'number' || typeof v === 'boolean') return String(v);
  if (typeof v === 'object') return `'${JSON.stringify(v).replace(/'/g, "''")}'::jsonb`;
  return `'${String(v).replace(/'/g, "''")}'`;
};

const out = [];
out.push('-- KPT restore from backup taken ' + backup.created_at);
out.push('begin;');
for (const t of TABLES) out.push(`alter table public.${t} disable trigger user;`);
out.push(`truncate ${TABLES.map((t) => 'public.' + t).join(', ')} restart identity cascade;`);
for (const t of TABLES) {
  const rows = backup.tables[t] || [];
  if (!rows.length) continue;
  let list = rows;
  if (t === 'locations') list = rows.map((r) => ({ ...r, parent_id: null })); // parents are linked afterwards
  const cols = Object.keys(list[0]);
  for (let i = 0; i < list.length; i += 200) {
    const chunk = list.slice(i, i + 200);
    out.push(`insert into public.${t} (${cols.join(', ')})${IDENTITY.has(t) ? ' overriding system value' : ''} values\n` +
      chunk.map((r) => `  (${cols.map((c) => lit(r[c])).join(', ')})`).join(',\n') + ';');
  }
  if (t === 'locations') {
    for (const r of rows.filter((x) => x.parent_id)) out.push(`update public.locations set parent_id = ${r.parent_id} where id = ${r.id};`);
  }
}
for (const t of IDENTITY) out.push(`select setval(pg_get_serial_sequence('public.${t}', 'id'), coalesce((select max(id) from public.${t}), 0) + 1, false);`);
for (const t of TABLES) out.push(`alter table public.${t} enable trigger user;`);
out.push('commit;');
process.stdout.write(out.join('\n') + '\n');
