// Add or edit a deposition for a polymer sample (shown as a dialog).

import { html, useState } from '../../vendor/preact-htm.mjs';
import { mutate } from '../store.js';
import { Field, Modal, promptDialog, toast } from '../ui.js';
import { CONC_UNITS, errorMessage, fmtNum, MACHINES, solventSummary, today } from '../util.js';

export function DepositionForm({ data, polymer, deposition, onClose }) {
  const editing = !!deposition;
  const nextSeq = (polymer.last_deposition_seq || 0) + 1;
  const [v, setV] = useState(() => editing ? {
    deposited_on: deposition.deposited_on, machine: deposition.machine, machine_other: deposition.machine_other || '',
    concentration_value: deposition.concentration_value ?? '', concentration_unit: deposition.concentration_unit || 'mg/mL',
    comments: deposition.comments || '',
  } : { deposited_on: today(), machine: '', machine_other: '', concentration_value: '', concentration_unit: 'mg/mL', comments: '' });
  // solvent_id -> parts
  const [solv, setSolv] = useState(() => new Map((deposition?.solvents || []).map((s) => [s.solvent_id, String(fmtNum(s.parts))])));
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const set = (k) => (e) => setV({ ...v, [k]: e.target.value });

  const toggle = (id) => {
    const m = new Map(solv);
    if (m.has(id)) m.delete(id); else m.set(id, '1');
    setSolv(m);
  };
  const setParts = (id, parts) => setSolv(new Map(solv).set(id, parts));

  const addSolvent = async () => {
    const name = await promptDialog('Add a solvent', { label: 'Solvent name', ok: 'Add' });
    if (!name) return;
    try {
      const row = await mutate((b) => b.insert('solvents', { name }));
      setSolv(new Map(solv).set(row.id, '1'));
    } catch (e) {
      toast(errorMessage(e), 'error');
    }
  };

  const solventList = [...solv.entries()].map(([solvent_id, parts]) => ({ solvent_id, parts: Number(parts) || 1 }));

  const submit = async (e) => {
    e?.preventDefault();
    if (!v.deposited_on) return setErr('Please enter the date.');
    if (!v.machine) return setErr('Please choose the machine.');
    if (v.machine === 'Other' && !v.machine_other.trim()) return setErr('Please name the other machine.');
    if ([...solv.values()].some((p) => !(Number(p) > 0))) return setErr('Solvent parts must be numbers above zero.');
    setBusy(true);
    try {
      const rec = await mutate((b) => b.saveDeposition({ ...v, id: deposition?.id, polymer_id: polymer.id, solvents: solventList }));
      toast(editing ? 'Deposition updated' : `Deposition ${rec.deposition_code} added`);
      onClose();
    } catch (ex) {
      setErr(errorMessage(ex));
      setBusy(false);
    }
  };

  const title = editing ? `Edit deposition ${deposition.deposition_code}` : `New deposition ${polymer.sample_id}-D${nextSeq}`;
  return html`<${Modal} title=${title} onClose=${onClose} wide
      footer=${html`<button class="btn" onClick=${onClose}>Cancel</button>
                    <button class="btn primary" disabled=${busy} onClick=${submit}>${busy ? 'Saving…' : editing ? 'Save changes' : 'Add deposition'}</button>`}>
    <form class="form-grid" onSubmit=${submit}>
      <${Field} label="Date *"><input type="date" value=${v.deposited_on} onInput=${set('deposited_on')} /></${Field}>
      <${Field} label="Machine *">
        <select value=${v.machine} onChange=${set('machine')}>
          <option value="" disabled>Choose…</option>
          ${MACHINES.map((m) => html`<option value=${m}>${m === 'Other' ? 'Other (specify)' : m}</option>`)}
        </select>
      </${Field}>
      ${v.machine === 'Other' && html`<${Field} label="Other machine *"><input value=${v.machine_other} onInput=${set('machine_other')} placeholder="Name of the machine" /></${Field}>`}

      <${Field} group wide label="Solvent(s)" hint="Tick each solvent used and give its parts for the ratio, e.g. Toluene 3 and Chloroform 1 for a 3:1 mixture.">
        <div class="solvent-grid">
          ${data.lists.solvents.map((s) => {
            const on = solv.has(s.id);
            return html`<div class="solvent ${on ? 'on' : ''}" key=${s.id}>
              <label><input type="checkbox" checked=${on} onChange=${() => toggle(s.id)} /> ${s.name}</label>
              ${on && html`<input class="parts" type="number" min="0" step="any" value=${solv.get(s.id)} aria-label=${`Parts of ${s.name}`}
                  onInput=${(e) => setParts(s.id, e.target.value)} /><span class="muted small">parts</span>`}
            </div>`;
          })}
          <button type="button" class="btn small ghost" onClick=${addSolvent}>+ Add solvent</button>
        </div>
        ${solventList.length > 0 && html`<div class="ratio">Mixture: <strong>${solventSummary(solventList, data.solvents)}</strong></div>`}
      </${Field}>

      <${Field} group label="Concentration">
        <div class="inline">
          <input type="number" min="0" step="any" value=${v.concentration_value} onInput=${set('concentration_value')} aria-label="Concentration" />
          <select value=${v.concentration_unit} onChange=${set('concentration_unit')} aria-label="Unit">
            ${CONC_UNITS.map((u) => html`<option value=${u}>${u}</option>`)}
          </select>
        </div>
      </${Field}>
      <${Field} label="Additional comments" wide>
        <textarea rows="3" value=${v.comments} onInput=${set('comments')}></textarea>
      </${Field}>
      ${err && html`<p class="error wide">${err}</p>`}
    </form>
  </${Modal}>`;
}
