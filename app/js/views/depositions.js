// All depositions across samples, searchable.

import { html, useMemo, useState } from '../../vendor/preact-htm.mjs';
import { concSummary, fmtDate, machineLabel, MACHINES, normalise, solventSummary } from '../util.js';

export function DepositionsView({ data, navigate }) {
  const [q, setQ] = useState('');
  const [machine, setMachine] = useState('');
  const [solvent, setSolvent] = useState('');
  const all = useMemo(() => data.polymers.flatMap((p) => p.depositions.map((d) => ({ ...d, polymer: p })))
    .sort((a, b) => b.deposited_on.localeCompare(a.deposited_on) || b.id - a.id), [data]);
  const words = normalise(q).split(/\s+/).filter(Boolean);
  const rows = all.filter((d) => {
    if (machine && d.machine !== machine) return false;
    if (solvent && !d.solvents.some((s) => s.solvent_id === Number(solvent))) return false;
    if (!words.length) return true;
    const text = normalise(`${d.deposition_code} ${d.polymer.name} ${machineLabel(d)} ${solventSummary(d.solvents, data.solvents)} ${d.comments || ''}`);
    return words.every((w) => text.includes(w));
  });

  return html`<section class="page">
    <div class="page-head"><div><h1>Depositions</h1><p class="muted">${rows.length} of ${all.length} shown · add new depositions from a sample's page</p></div></div>
    <div class="filters">
      <input class="search" type="search" placeholder="Search ID, polymer, solvent, comments…" value=${q} onInput=${(e) => setQ(e.target.value)} aria-label="Search depositions" />
      <select value=${machine} onChange=${(e) => setMachine(e.target.value)} aria-label="Machine">
        <option value="">All machines</option>${MACHINES.map((m) => html`<option value=${m}>${m}</option>`)}
      </select>
      <select value=${solvent} onChange=${(e) => setSolvent(e.target.value)} aria-label="Solvent">
        <option value="">All solvents</option>${data.lists.solvents.map((s) => html`<option value=${s.id}>${s.name}</option>`)}
      </select>
    </div>
    <div class="table-wrap"><table class="data">
      <thead><tr><th>Deposition ID</th><th>Polymer</th><th>Date</th><th>Machine</th><th>Solvent(s)</th><th>Concentration</th><th>Comments</th></tr></thead>
      <tbody>
        ${rows.map((d) => html`<tr key=${d.id} class="clickable" onClick=${() => navigate(`#/p/${d.polymer.id}`)}>
          <td data-label="ID" class="nowrap"><strong>${d.deposition_code}</strong></td>
          <td data-label="Polymer">${d.polymer.name}</td>
          <td data-label="Date" class="nowrap">${fmtDate(d.deposited_on)}</td>
          <td data-label="Machine">${machineLabel(d)}</td>
          <td data-label="Solvents">${solventSummary(d.solvents, data.solvents)}</td>
          <td data-label="Concentration" class="nowrap">${concSummary(d)}</td>
          <td data-label="Comments" class="comments">${d.comments}</td>
        </tr>`)}
        ${!rows.length && html`<tr><td colspan="7" class="muted center pad">No depositions found.</td></tr>`}
      </tbody>
    </table></div>
  </section>`;
}
