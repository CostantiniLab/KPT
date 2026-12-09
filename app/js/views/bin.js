// Recycle bin: restore or permanently delete samples and depositions.

import { html } from '../../vendor/preact-htm.mjs';
import { mutate } from '../store.js';
import { confirmDialog, toast } from '../ui.js';
import { errorMessage, fmtDateTime } from '../util.js';

async function run(fn, ok) {
  try {
    await mutate(fn);
    toast(ok);
  } catch (e) {
    toast(errorMessage(e), 'error');
  }
}

export function BinView({ data }) {
  const samples = [...data.deletedPolymers].sort((a, b) => b.deleted_at.localeCompare(a.deleted_at));
  const deps = data.polymers.flatMap((p) => p.deletedDepositions.map((d) => ({ ...d, polymer: p })))
    .sort((a, b) => b.deleted_at.localeCompare(a.deleted_at));

  return html`<section class="page">
    <div class="page-head"><div><h1>Recycle bin</h1>
      <p class="muted">Deleted items stay here until they are deleted forever.</p></div></div>

    <div class="card">
      <h3>Samples</h3>
      ${samples.length === 0 ? html`<p class="muted">No deleted samples.</p>` : html`<table class="data compact">
        <thead><tr><th>Sample ID</th><th>Polymer</th><th>Depositions</th><th>Deleted</th><th></th></tr></thead>
        <tbody>${samples.map((p) => html`<tr key=${p.id}>
          <td><span class="sample-id">${p.sample_id}</span></td><td>${p.name}</td><td>${p.depositions.length}</td>
          <td class="nowrap">${fmtDateTime(p.deleted_at)}</td>
          <td class="row-actions nowrap">
            <button class="btn small" onClick=${() => run((b) => b.update('polymers', p.id, { deleted_at: null }), `${p.sample_id} restored`)}>Restore</button>
            <button class="btn small danger-outline" onClick=${async () => {
              if (await confirmDialog(`Delete ${p.sample_id} forever, with its ${p.depositions.length + p.deletedDepositions.length} deposition(s) and ${p.files.length} file(s)? This cannot be undone.`, { ok: 'Delete forever', danger: true })) {
                run((b) => b.remove('polymers', p.id), `${p.sample_id} deleted forever`);
              }
            }}>Delete forever</button>
          </td></tr>`)}</tbody></table>`}
    </div>

    <div class="card">
      <h3>Depositions</h3>
      ${deps.length === 0 ? html`<p class="muted">No deleted depositions.</p>` : html`<table class="data compact">
        <thead><tr><th>Deposition ID</th><th>Sample</th><th>Deleted</th><th></th></tr></thead>
        <tbody>${deps.map((d) => html`<tr key=${d.id}>
          <td><strong>${d.deposition_code}</strong></td><td>${d.polymer.name}</td>
          <td class="nowrap">${fmtDateTime(d.deleted_at)}</td>
          <td class="row-actions nowrap">
            <button class="btn small" onClick=${() => run((b) => b.update('depositions', d.id, { deleted_at: null }), `${d.deposition_code} restored`)}>Restore</button>
            <button class="btn small danger-outline" onClick=${async () => {
              if (await confirmDialog(`Delete ${d.deposition_code} forever? Its number will not be reused.`, { ok: 'Delete forever', danger: true })) {
                run((b) => b.remove('depositions', d.id), `${d.deposition_code} deleted forever`);
              }
            }}>Delete forever</button>
          </td></tr>`)}</tbody></table>`}
      ${data.deletedPolymers.some((p) => p.deletedDepositions.length) && html`<p class="muted small">Depositions of samples in the bin are restored together with their sample.</p>`}
    </div>
  </section>`;
}
