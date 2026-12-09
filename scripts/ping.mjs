// Keeps the free Supabase project from pausing. Run by .github/workflows/keep-awake.yml
import { authHeaders, readConfig } from './read-config.mjs';

const { url, key } = readConfig();
if (!url || !key) {
  console.log('app/config.js has no database settings yet – nothing to ping.');
  process.exit(0);
}
const res = await fetch(`${url}/rest/v1/rpc/ping`, {
  method: 'POST',
  headers: { ...authHeaders(key), 'Content-Type': 'application/json' },
  body: '{}',
});
console.log('Ping:', res.status, await res.text());
if (!res.ok) process.exit(1);
