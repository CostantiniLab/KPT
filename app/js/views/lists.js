// Manage the growing lists: collaborators, institutions, tags, solvents and locations.

import { html, useMemo, useState } from '../../vendor/preact-htm.mjs';
import { mutate } from '../store.js';
import { confirmDialog, promptDialog, toast } from '../ui.js';
import { errorMessage, locationTree } from '../util.js';

const TABS = [
  ['collaborators', 'Collaborators'],
  ['institutions', 'Institutions'],
  ['tags', 'Question tags'],
  ['solvents', 'Solvents'],
  ['locations', 'Locations'],
];

async function run(fn, ok) {
  try {
    await mutate(fn);
    if (ok) toast(ok);
  } catch (e) {
    toast(errorMessage(e), 'error');
  }
}

function usage(data, table, id) {
  const ps = data.polymers;
  switch (table) {
    case 'collaborators': return ps.filter((p) => p.collaborators.some((c) => c.collaborator_id === id)).length;
    case 'institutions': return data.lists.collaborators.filter((c) => c.institution_id === id).length;
    case 'tags': return ps.filter((p) => p.tags.some((t) => t.id === id)).length;
    case 'solvents': return ps.reduce((n, p) => n + p.depositions.filter((d) => d.solvents.some((s) => s.solvent_id === id)).length, 0);
    default: return 0;
  }
}

const usageLabel = { collaborators: 'sample', institutions: 'collaborator', tags: 'sample', solvents: 'deposition' };

function SimpleList({ data, table }) {
  const rows = data.lists[table];
  const singular = TABS.find((t) => t[0] === table)[1].replace(/s$/, '').toLowerCase().replace('question ', '');
  const add = async () => {
    const name = await promptDialog(`Add ${singular}`, { ok: 'Add' });
    if (name) run((b) => b.insert(table, { name }), `${name} added`);
  };
  return html`<div>
    <div class="list-head"><button class="btn primary small" onClick=${add}>+ Add ${singular}</button></div>
    <table class="data compact">
      <thead><tr><th>Name</th>${table === 'collaborators' && html`<th>Default institution</th><th>Email</th>`}<th>Used by</th><th></th></tr></thead>
      <tbody>${rows.map((r) => {
        const n = usage(data, table, r.id);
        return html`<tr key=${r.id}>
          <td>${r.name}</td>
          ${table === 'collaborators' && html`
            <td><select value=${r.institution_id || ''} aria-label="Institution"
                  onChange=${(e) => run((b) => b.update('collaborators', r.id, { institution_id: e.target.value ? Number(e.target.value) : null }), 'Institution updated')}>
                <option value="">—</option>
                ${data.lists.institutions.map((i) => html`<option value=${i.id}>${i.name}</option>`)}
              </select></td>
            <td><button class="linkish" onClick=${async () => {
              const email = await promptDialog(`Email for ${r.name}`, { label: 'Email', value: r.email || '' });
              if (email !== null) run((b) => b.update('collaborators', r.id, { email }), 'Email saved');
            }}>${r.email || html`<span class="muted">add</span>`}</button></td>`}
          <td class="muted">${n ? `${n} ${usageLabel[table]}${n === 1 ? '' : 's'}` : '—'}</td>
          <td class="row-actions nowrap">
            <button class="btn small" onClick=${async () => {
              const name = await promptDialog(`Rename “${r.name}”`, { value: r.name });
              if (name && name !== r.name) run((b) => b.update(table, r.id, { name }), 'Renamed');
            }}>Rename</button>
            <button class="icon-btn small" title="Delete" aria-label=${`Delete ${r.name}`} disabled=${n > 0 && table !== 'institutions'}
              onClick=${async () => { if (await confirmDialog(`Delete “${r.name}”?`, { ok: 'Delete', danger: true })) run((b) => b.remove(table, r.id), 'Deleted'); }}>🗑</button>
          </td>
        </tr>`;
      })}
      ${!rows.length && html`<tr><td colspan="5" class="muted">Nothing here yet.</td></tr>`}
      </tbody>
    </table>
    <p class="muted small">Items that are in use cannot be deleted – rename them instead. New items can also be added directly while filling in a form.</p>
  </div>`;
}

function LocationsList({ data }) {
  const tree = useMemo(() => locationTree(data.lists.locations), [data]);
  const count = useMemo(() => {
    const m = new Map();
    for (const p of data.polymers) if (p.location_id) m.set(p.location_id, (m.get(p.location_id) || 0) + 1);
    return m;
  }, [data]);
  const add = async (parent) => {
    const name = await promptDialog(parent ? `New location inside “${parent.path.join(' › ')}”` : 'New top-level location', { ok: 'Add' });
    if (name) run((b) => b.insert('locations', { name, parent_id: parent ? parent.loc.id : null }), `${name} added`);
  };
  return html`<div>
    <div class="list-head"><button class="btn primary small" onClick=${() => add(null)}>+ Top-level location</button></div>
    <ul class="loc-tree">
      ${tree.map((t) => html`<li key=${t.loc.id} style=${`padding-left:${t.depth * 22}px`}>
        <span class="loc-name">${t.depth > 0 ? '└ ' : ''}${t.loc.name}</span>
        ${count.get(t.loc.id) && html`<span class="muted small">${count.get(t.loc.id)} sample${count.get(t.loc.id) === 1 ? '' : 's'}</span>`}
        <span class="row-actions">
          <button class="btn small ghost" onClick=${() => add(t)}>+ Inside</button>
          <button class="btn small ghost" onClick=${async () => {
            const name = await promptDialog(`Rename “${t.loc.name}”`, { value: t.loc.name });
            if (name && name !== t.loc.name) run((b) => b.update('locations', t.loc.id, { name }), 'Renamed');
          }}>Rename</button>
          <button class="icon-btn small" title="Delete" aria-label=${`Delete ${t.loc.name}`}
            onClick=${async () => {
              const used = count.get(t.loc.id);
              if (await confirmDialog(used ? `${used} sample(s) are stored here; they will have no location. Delete “${t.loc.name}”?` : `Delete “${t.loc.name}”?`, { ok: 'Delete', danger: true })) {
                run((b) => b.remove('locations', t.loc.id), 'Deleted');
              }
            }}>🗑</button>
        </span>
      </li>`)}
      ${!tree.length && html`<li class="muted">No locations yet. Add a top-level one such as “Cupboard” or “Fridge”.</li>`}
    </ul>
    <p class="muted small">A location that contains other locations must be emptied before it can be deleted.</p>
  </div>`;
}

export function ListsView({ data, tab = 'collaborators', navigate }) {
  return html`<section class="page">
    <div class="page-head"><h1>Lists</h1></div>
    <nav class="tabs">
      ${TABS.map(([k, label]) => html`<a href=${`#/lists/${k}`} class=${tab === k ? 'active' : ''}>${label}</a>`)}
    </nav>
    <div class="card">
      ${tab === 'locations' ? html`<${LocationsList} data=${data} />` : html`<${SimpleList} key=${tab} data=${data} table=${tab} />`}
    </div>
  </section>`;
}
