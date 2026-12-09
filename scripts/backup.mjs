// Downloads every table (including uploaded files) into one JSON file.
//   LAB_PASSCODE=... node scripts/backup.mjs backup.json
// Run nightly by .github/workflows/backup.yml
import { writeFileSync } from 'node:fs';
import { authHeaders, readConfig } from './read-config.mjs';

export const TABLES = ['institutions', 'collaborators', 'tags', 'solvents', 'locations', 'polymers',
  'polymer_collaborators', 'polymer_tags', 'files', 'depositions', 'deposition_solvents', 'history'];
const ORDER = { polymer_collaborators: 'polymer_id,collaborator_id', polymer_tags: 'polymer_id,tag_id', deposition_solvents: 'deposition_id,solvent_id' };

const { url, key } = readConfig();
const passcode = process.env.LAB_PASSCODE;
const out = process.argv[2] || 'backup.json';
if (!url || !key) { console.log('app/config.js has no database settings yet – nothing to back up.'); process.exit(0); }
if (!passcode) { console.error('Set LAB_PASSCODE.'); process.exit(1); }

const headers = { ...authHeaders(key), 'x-lab-passcode': passcode };
const ok = await (await fetch(`${url}/rest/v1/rpc/check_passcode`, { method: 'POST', headers: { ...headers, 'Content-Type': 'application/json' }, body: '{}' })).json();
if (ok !== true) { console.error('The database rejected LAB_PASSCODE.'); process.exit(1); }

const backup = { format: 'kpt-backup-1', created_at: new Date().toISOString(), tables: {} };
for (const t of TABLES) {
  const rows = [];
  const step = t === 'files' ? 20 : 1000;
  for (let from = 0; ; from += step) {
    const res = await fetch(`${url}/rest/v1/${t}?select=*&order=${ORDER[t] || 'id'}`, { headers: { ...headers, Range: `${from}-${from + step - 1}` } });
    if (!res.ok) throw new Error(`${t}: ${res.status} ${await res.text()}`);
    const page = await res.json();
    rows.push(...page);
    if (page.length < step) break;
  }
  backup.tables[t] = rows;
  console.log(`${t}: ${rows.length} rows`);
}
writeFileSync(out, JSON.stringify(backup));
console.log(`Saved ${out}`);
