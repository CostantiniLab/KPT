// Reads app/config.js so scripts and GitHub jobs use the same database settings.
import { readFileSync } from 'node:fs';
import vm from 'node:vm';

export function readConfig() {
  const src = readFileSync(new URL('../app/config.js', import.meta.url), 'utf8');
  const sandbox = { window: {} };
  vm.runInNewContext(src, sandbox);
  const c = sandbox.window.KPT_CONFIG || {};
  return { url: (c.supabaseUrl || '').replace(/\/$/, ''), key: c.supabaseAnonKey || '' };
}

// Legacy "anon" keys are JWTs and also go in Authorization; new "sb_publishable_" keys must not.
export function authHeaders(key) {
  return key.startsWith('sb_') ? { apikey: key } : { apikey: key, Authorization: `Bearer ${key}` };
}
