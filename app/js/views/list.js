// Main table of polymer samples with search, filters and sorting.

import { html, useMemo, useState, useEffect } from '../../vendor/preact-htm.mjs';
import { fmtDate, locationDescendants, locationTree, normalise, Q_STATUSES, STATUSES } from '../util.js';
import { exportCsv, exportExcel } from '../export.js';
import { Badge, toast } from '../ui.js';

const FILTER_KEY = 'kpt-list-filters';
const DEFAULTS = { q: '', collaborator: '', institution: '', tag: '', location: '', status: 'active', qstatus: '', sort: 'date_delivered', dir: 'desc' };

const COLUMNS = [
  { key: 'sample_id', label: 'Sample ID', get: (p) => p.sample_id },
  { key: 'name', label: 'Polymer', get: (p) => p.name.toLowerCase() },
  { key: 'date_delivered', label: 'Delivered', get: (p) => p.date_delivered },
  { key: 'collaborators', label: 'Collaborators', get: (p) => (p.collaborators[0]?.name || '').toLowerCase() },
  { key: 'institutions', label: 'Institution', get: (p) => (p.institutions[0] || '').toLowerCase() },
  { key: 'tags', label: 'Question', get: (p) => p.question_status + (p.tags[0]?.name || '') },
  { key: 'location', label: 'Location', get: (p) => p.locationPath.join('>').toLowerCase() },
  { key: 'depositions', label: 'Dep.', get: (p) => p.depositions.length, num: true },
  { key: 'status', label: 'Status', get: (p) => p.status },
];

function searchText(p) {
  return normalise([
    p.sample_id, p.name, p.short_code, p.question, p.notes, p.locationPath.join(' '),
    ...p.collaborators.map((c) => c.name), ...p.institutions, ...p.tags.map((t) => t.name),
    ...p.depositions.map((d) => `${d.deposition_code} ${d.machine} ${d.machine_other || ''} ${d.comments || ''}`),
  ].filter(Boolean).join(' \u0001 '));
}

export function ListView({ data, navigate }) {
  const [f, setF] = useState(() => {
    try { return { ...DEFAULTS, ...JSON.parse(sessionStorage.getItem(FILTER_KEY) || '{}') }; } catch { return DEFAULTS; }
  });
  useEffect(() => { sessionStorage.setItem(FILTER_KEY, JSON.stringify(f)); }, [f]);
  const upd = (k) => (e) => setF({ ...f, [k]: e.target.value });

  const index = useMemo(() => new Map(data.polymers.map((p) => [p.id, searchText(p)])), [data]);
  const locTree = useMemo(() => locationTree(data.lists.locations), [data]);

  const rows = useMemo(() => {
    const words = normalise(f.q).split(/\s+/).filter(Boolean);
    const locSet = f.location ? locationDescendants(Number(f.location), data.lists.locations) : null;
    const out = data.polymers.filter((p) => {
      if (f.status && p.status !== f.status) return false;
      if (f.qstatus && p.question_status !== f.qstatus) return false;
      if (f.collaborator && !p.collaborators.some((c) => c.collaborator_id === Number(f.collaborator))) return false;
      if (f.institution && !p.collaborators.some((c) => c.institution_id === Number(f.institution))) return false;
      if (f.tag && !p.tags.some((t) => t.id === Number(f.tag))) return false;
      if (locSet && !locSet.has(p.location_id)) return false;
      if (words.length) {
        const text = index.get(p.id);
        if (!words.every((w) => text.includes(w))) return false;
      }
      return true;
    });
    const col = COLUMNS.find((c) => c.key === f.sort) || COLUMNS[2];
    const dir = f.dir === 'asc' ? 1 : -1;
    out.sort((a, b) => {
      const x = col.get(a), y = col.get(b);
      if (x < y) return -dir;
      if (x > y) return dir;
      return a.sample_id.localeCompare(b.sample_id);
    });
    return out;
  }, [data, f, index]);

  const sortBy = (key) => setF({ ...f, sort: key, dir: f.sort === key && f.dir === 'asc' ? 'desc' : 'asc' });
  const activeFilters = ['q', 'collaborator', 'institution', 'tag', 'location', 'qstatus'].some((k) => f[k]) || f.status !== 'active';

  const doExport = async (kind, e) => {
    e?.target.closest('details')?.removeAttribute('open');
    try {
      if (kind === 'xlsx') await exportExcel(rows, data);
      else exportCsv(rows, data, kind);
    } catch (e) {
      toast(e.message, 'error');
    }
  };

  return html`<section class="page">
    <div class="page-head">
      <div>
        <h1>Polymer samples</h1>
        <p class="muted">${rows.length} of ${data.polymers.length} sample${data.polymers.length === 1 ? '' : 's'} shown</p>
      </div>
      <div class="actions">
        <details class="menu">
          <summary class="btn">Export ▾</summary>
          <div class="menu-list">
            <button onClick=${(e) => doExport('xlsx', e)}>Excel (samples + depositions)</button>
            <button onClick=${(e) => doExport('samples', e)}>CSV – samples</button>
            <button onClick=${(e) => doExport('depositions', e)}>CSV – depositions</button>
            <small class="muted">Exports the samples currently shown.</small>
          </div>
        </details>
        <button class="btn primary" onClick=${() => navigate('#/new')}>+ New sample</button>
      </div>
    </div>

    <div class="filters">
      <input class="search" type="search" placeholder="Search name, ID, collaborator, question, notes…" value=${f.q} onInput=${upd('q')} aria-label="Search" />
      <select value=${f.collaborator} onChange=${upd('collaborator')} aria-label="Collaborator">
        <option value="">All collaborators</option>
        ${data.lists.collaborators.map((c) => html`<option value=${c.id}>${c.name}</option>`)}
      </select>
      <select value=${f.institution} onChange=${upd('institution')} aria-label="Institution">
        <option value="">All institutions</option>
        ${data.lists.institutions.map((c) => html`<option value=${c.id}>${c.name}</option>`)}
      </select>
      <select value=${f.tag} onChange=${upd('tag')} aria-label="Question tag">
        <option value="">All tags</option>
        ${data.lists.tags.map((c) => html`<option value=${c.id}>${c.name}</option>`)}
      </select>
      <select value=${f.location} onChange=${upd('location')} aria-label="Location">
        <option value="">All locations</option>
        ${locTree.map((t) => html`<option value=${t.loc.id}>${'  '.repeat(t.depth)}${t.loc.name}</option>`)}
      </select>
      <select value=${f.qstatus} onChange=${upd('qstatus')} aria-label="Question status">
        <option value="">Any question status</option>
        ${Object.entries(Q_STATUSES).map(([k, v]) => html`<option value=${k}>${v}</option>`)}
      </select>
      <select value=${f.status} onChange=${upd('status')} aria-label="Sample status">
        <option value="">All samples</option>
        ${Object.entries(STATUSES).map(([k, v]) => html`<option value=${k}>${v} only</option>`)}
      </select>
      ${activeFilters && html`<button class="btn ghost small" onClick=${() => setF({ ...DEFAULTS, sort: f.sort, dir: f.dir })}>Clear filters</button>`}
    </div>

    ${data.polymers.length === 0
      ? html`<div class="empty-state"><h2>No samples yet</h2><p>Add the first polymer sample delivered to the lab.</p>
          <button class="btn primary" onClick=${() => navigate('#/new')}>+ New sample</button></div>`
      : html`<div class="table-wrap">
      <table class="data sample-table">
        <thead><tr>
          ${COLUMNS.map((c) => html`<th class=${c.num ? 'num' : ''} aria-sort=${f.sort === c.key ? (f.dir === 'asc' ? 'ascending' : 'descending') : 'none'}>
            <button class="sort" onClick=${() => sortBy(c.key)}>${c.label}${f.sort === c.key ? (f.dir === 'asc' ? ' ▲' : ' ▼') : ''}</button>
          </th>`)}
        </tr></thead>
        <tbody>
          ${rows.map((p) => html`<tr key=${p.id} class="clickable" onClick=${() => navigate(`#/p/${p.id}`)}>
            <td data-label="Sample ID"><a href=${`#/p/${p.id}`} class="sample-id" onClick=${(e) => e.stopPropagation()}>${p.sample_id}</a></td>
            <td data-label="Polymer" class="name-cell">${p.name}${p.files.some((x) => x.role === 'structure') && html` <span class="muted" title="Has a structure file">⬡</span>`}</td>
            <td data-label="Delivered" class="nowrap">${fmtDate(p.date_delivered)}</td>
            <td data-label="Collaborators">${p.collaborators.map((c) => c.name).join(', ')}</td>
            <td data-label="Institution">${p.institutions.join(', ')}</td>
            <td data-label="Question">
              ${p.question && html`<${Badge} kind=${`q-${p.question_status}`}>${Q_STATUSES[p.question_status]}</${Badge}> `}
              ${p.tags.map((t) => html`<span class="tag">${t.name}</span>`)}
            </td>
            <td data-label="Location" class="loc-cell">${p.locationPath.join(' › ')}</td>
            <td data-label="Depositions" class="num">${p.depositions.length || ''}</td>
            <td data-label="Status"><${Badge} kind=${`s-${p.status}`}>${STATUSES[p.status]}</${Badge}></td>
          </tr>`)}
          ${!rows.length && html`<tr><td colspan=${COLUMNS.length} class="muted center pad">No samples match these filters.</td></tr>`}
        </tbody>
      </table>
    </div>`}
  </section>`;
}
