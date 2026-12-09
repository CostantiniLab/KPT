// Talks to the shared Supabase database. Every request carries the lab
// passcode in the x-lab-passcode header; the database checks it.

const TABLES = ['institutions', 'collaborators', 'tags', 'solvents', 'locations', 'polymers',
  'polymer_collaborators', 'polymer_tags', 'depositions', 'deposition_solvents'];
const FILE_COLUMNS = 'id,polymer_id,role,filename,mime_type,size_bytes,created_at';
const PAGE = 1000;

export function createSupabaseBackend(config, passcode) {
  const client = window.supabase.createClient(config.supabaseUrl, config.supabaseAnonKey, {
    auth: { persistSession: false, autoRefreshToken: false },
    global: { headers: { 'x-lab-passcode': passcode } },
  });

  const check = ({ data, error }) => {
    if (error) throw error;
    return data;
  };

  async function selectAll(table, columns = '*') {
    const rows = [];
    for (let from = 0; ; from += PAGE) {
      const data = check(await client.from(table).select(columns).order(idColumn(table)).range(from, from + PAGE - 1));
      rows.push(...data);
      if (data.length < PAGE) break;
    }
    return rows;
  }

  function idColumn(table) {
    if (table === 'polymer_collaborators' || table === 'polymer_tags') return 'polymer_id';
    if (table === 'deposition_solvents') return 'deposition_id';
    return 'id';
  }

  // Realtime "something changed" pings between open copies of the app.
  // Only a bare signal is sent; each copy then reloads through the passcode-checked API.
  const listeners = new Set();
  let channel = null;
  try {
    channel = client.channel('kpt-sync', { config: { broadcast: { self: false } } });
    channel.on('broadcast', { event: 'changed' }, () => listeners.forEach((fn) => fn()));
    channel.subscribe();
  } catch (e) {
    console.warn('Realtime unavailable', e);
  }

  return {
    kind: 'supabase',

    async checkPasscode() {
      return check(await client.rpc('check_passcode')) === true;
    },

    async loadAll() {
      const results = await Promise.all([
        ...TABLES.map((t) => selectAll(t)),
        selectAll('files', FILE_COLUMNS),
      ]);
      const snap = {};
      TABLES.forEach((t, i) => { snap[t] = results[i]; });
      snap.files = results[TABLES.length];
      return snap;
    },

    async savePolymer(payload) {
      return check(await client.rpc('save_polymer', { p: payload }));
    },

    async saveDeposition(payload) {
      return check(await client.rpc('save_deposition', { d: payload }));
    },

    async previewSampleId(code, date, polymerId) {
      return check(await client.rpc('preview_sample_id', { code, delivered: date, polymer: polymerId || null }));
    },

    async insert(table, row) {
      return check(await client.from(table).insert(row).select().single());
    },

    async update(table, id, patch) {
      return check(await client.from(table).update(patch).eq('id', id).select().single());
    },

    async remove(table, id) {
      check(await client.from(table).delete().eq('id', id));
    },

    async addFile(row) {
      return check(await client.from('files').insert(row).select(FILE_COLUMNS).single());
    },

    async getFileData(id) {
      return check(await client.from('files').select('data_base64').eq('id', id).single()).data_base64;
    },

    async history(polymerId) {
      let q = client.from('history').select('*').order('at', { ascending: false }).limit(200);
      if (polymerId) q = q.eq('polymer_id', polymerId);
      return check(await q);
    },

    onRemoteChange(fn) {
      listeners.add(fn);
      return () => listeners.delete(fn);
    },

    notifyChange() {
      if (channel) channel.send({ type: 'broadcast', event: 'changed', payload: { at: Date.now() } }).catch(() => {});
    },
  };
}
