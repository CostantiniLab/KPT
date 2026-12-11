// Create or edit a polymer sample.

import { html, useEffect, useState } from '../../vendor/preact-htm.mjs';
import { mutate, backend } from '../store.js';
import { fileData } from '../structure.js';
import { ChipPicker, Field, LocationPicker, Modal, toast } from '../ui.js';
import {
  cleanShortCode, errorMessage, fileExt, fmtBytes, IMAGE_EXTS, Q_STATUSES, QTY_UNITS, readFileAsBase64,
  sampleIdBase, STATUSES, STRUCTURE_EXTS, suggestShortCode, today,
} from '../util.js';

const MAX_FILE = 10 * 1024 * 1024;

export async function uploadFiles(polymerId, files, role) {
  for (const file of files) {
    if (file.size > MAX_FILE) throw new Error(`${file.name} is larger than 10 MB.`);
    const data_base64 = await readFileAsBase64(file);
    await backend().addFile({ polymer_id: polymerId, role, filename: file.name, mime_type: file.type || null, size_bytes: file.size, data_base64 });
  }
}

export async function createCollaborator(name, institutionId) {
  const row = await mutate((b) => b.insert('collaborators', { name, institution_id: institutionId || null }));
  return row.id;
}

// Small dialog asking for a new collaborator's institution.
function NewCollaboratorDialog({ name, data, onDone }) {
  const [inst, setInst] = useState([]);
  const [busy, setBusy] = useState(false);
  const save = async () => {
    setBusy(true);
    try {
      onDone(await createCollaborator(name, inst[0]));
    } catch (e) {
      toast(errorMessage(e), 'error');
      setBusy(false);
    }
  };
  return html`<${Modal} title=${`New collaborator: ${name}`} onClose=${() => onDone(null)}
      footer=${html`<button class="btn" onClick=${() => onDone(null)}>Cancel</button>
                    <button class="btn primary" disabled=${busy} onClick=${save}>Add collaborator</button>`}>
    <${Field} group label="Institution" hint="Type to pick one, or add a new institution.">
      <${ChipPicker} options=${data.lists.institutions} value=${inst} onChange=${(v) => setInst(v.slice(-1))}
        onCreate=${async (n) => (await mutate((b) => b.insert('institutions', { name: n }))).id} createLabel="Add institution" />
    </${Field}>
  </${Modal}>`;
}

// polymer: the sample being edited. source: a sample being duplicated (everything
// except its depositions is copied into a new sample).
export function PolymerForm({ data, polymer, source, navigate }) {
  const editing = !!polymer;
  const duplicating = !editing && !!source;
  const base = polymer || source;
  const frozen = editing && (polymer.last_deposition_seq || 0) > 0;
  const [v, setV] = useState(() => base ? {
    name: base.name, short_code: base.short_code, date_delivered: base.date_delivered,
    question: base.question || '', question_status: editing ? base.question_status : 'open', location_id: base.location_id,
    quantity_value: base.quantity_value ?? '', quantity_unit: base.quantity_unit || 'mg',
    mn: base.mn ?? '', mw: base.mw ?? '', dispersity: base.dispersity ?? '', notes: base.notes || '',
    status: editing ? base.status : 'active',
  } : {
    name: '', short_code: '', date_delivered: today(), question: '', question_status: 'open', location_id: null,
    quantity_value: '', quantity_unit: 'mg', mn: '', mw: '', dispersity: '', notes: '', status: 'active',
  });
  const [codeTouched, setCodeTouched] = useState(!!base);
  const [collabs, setCollabs] = useState(() => base ? base.collaborators.map((c) => ({ collaborator_id: c.collaborator_id, institution_id: c.institution_override })) : []);
  const [tagIds, setTagIds] = useState(() => base ? base.tags.map((t) => t.id) : []);
  // Files of the sample being duplicated that should be copied (all by default).
  const [copyFileIds, setCopyFileIds] = useState(() => new Set(duplicating ? source.files.map((f) => f.id) : []));
  const [structFiles, setStructFiles] = useState([]);
  const [previewFiles, setPreviewFiles] = useState([]);
  const [newCollab, setNewCollab] = useState(null);
  const [sampleId, setSampleId] = useState(editing ? polymer.sample_id : '');
  const [busy, setBusy] = useState(false);
  const [errors, setErrors] = useState({});

  const set = (k) => (e) => setV({ ...v, [k]: e.target.value });

  // Live preview of the sample ID the database will assign.
  useEffect(() => {
    if (frozen) return;
    const code = cleanShortCode(v.short_code);
    if (!code || !v.date_delivered) { setSampleId(''); return; }
    setSampleId(sampleIdBase(code, v.date_delivered));
    const t = setTimeout(() => {
      backend().previewSampleId(code, v.date_delivered, polymer?.id).then((id) => id && setSampleId(id)).catch(() => {});
    }, 300);
    return () => clearTimeout(t);
  }, [v.short_code, v.date_delivered]);

  const onName = (e) => {
    const name = e.target.value;
    const next = { ...v, name };
    if (!codeTouched && !frozen) next.short_code = suggestShortCode(name);
    setV(next);
  };

  const collabOptions = data.lists.collaborators.map((c) => ({ ...c, hint: data.institutions.get(c.institution_id)?.name }));
  const dispersityHint = v.mn && v.mw && Number(v.mn) > 0 ? `Mw/Mn = ${(Number(v.mw) / Number(v.mn)).toFixed(2)}` : 'Đ = Mw/Mn';

  const validate = () => {
    const e = {};
    if (!v.name.trim()) e.name = 'Please enter the polymer name.';
    if (!cleanShortCode(v.short_code)) e.short_code = 'Please enter a short code (letters and numbers).';
    if (!v.date_delivered) e.date_delivered = 'Please enter the delivery date.';
    if (v.dispersity !== '' && Number(v.dispersity) < 1) e.dispersity = 'Dispersity must be 1 or more.';
    setErrors(e);
    return !Object.keys(e).length;
  };

  const submit = async (e) => {
    e.preventDefault();
    if (!validate()) return;
    setBusy(true);
    try {
      let disp = v.dispersity;
      if (disp === '' && v.mn && v.mw && Number(v.mn) > 0) disp = +(Number(v.mw) / Number(v.mn)).toFixed(3);
      const payload = {
        ...v, id: polymer?.id, dispersity: disp, short_code: cleanShortCode(v.short_code), name: v.name.trim(),
        location_id: v.location_id || '', collaborators: collabs, tag_ids: tagIds,
      };
      const saved = await mutate(async (b) => {
        const rec = await b.savePolymer(payload);
        await uploadFiles(rec.id, structFiles, 'structure');
        await uploadFiles(rec.id, previewFiles, 'preview');
        for (const f of duplicating ? source.files.filter((x) => copyFileIds.has(x.id)) : []) {
          const { id, created_at, polymer_id, ...meta } = f;
          await b.addFile({ ...meta, polymer_id: rec.id, data_base64: await fileData(f.id) });
        }
        return rec;
      });
      toast(editing ? 'Sample updated' : `Sample ${saved.sample_id} added`);
      navigate(`#/p/${saved.id}`);
    } catch (err) {
      toast(errorMessage(err), 'error');
      setBusy(false);
    }
  };

  const collabRow = (o) => {
    const entry = collabs.find((c) => c.collaborator_id === o.id);
    const defaultInst = data.institutions.get(o.institution_id)?.name;
    return html`${o.name}
      <select class="chip-select" title="Institution for this sample" value=${entry?.institution_id || ''}
        onClick=${(e) => e.stopPropagation()}
        onChange=${(e) => setCollabs(collabs.map((c) => c.collaborator_id === o.id ? { ...c, institution_id: e.target.value ? Number(e.target.value) : null } : c))}>
        <option value="">${defaultInst || 'no institution'}</option>
        ${data.lists.institutions.filter((i) => i.id !== o.institution_id).map((i) => html`<option value=${i.id}>${i.name}</option>`)}
      </select>`;
  };

  const fileList = (files, setFiles) => files.length > 0 && html`<ul class="pending-files">
    ${files.map((f, i) => html`<li>${f.name} <span class="muted">${fmtBytes(f.size)}</span>
      <button type="button" class="chip-x" onClick=${() => setFiles(files.filter((_, j) => j !== i))} aria-label="Remove">✕</button></li>`)}
  </ul>`;

  return html`<section class="page form-page">
    <div class="page-head">
      <div>
        <a class="back" href=${base ? `#/p/${base.id}` : '#/'}>← ${base ? base.sample_id : 'All samples'}</a>
        <h1>${editing ? `Edit ${polymer.sample_id}` : duplicating ? `New sample copied from ${source.sample_id}` : 'New polymer sample'}</h1>
        ${duplicating && html`<p class="notice">Everything except the depositions has been copied. Check the name, date delivered and short code before saving – the new sample gets its own ID.</p>`}
      </div>
    </div>
    <form class="card form-grid" onSubmit=${submit} novalidate>
      <h3 class="section-title">Sample</h3>
      <${Field} label="Polymer name *" wide>
        <input value=${v.name} onInput=${onName} placeholder="e.g. Poly(3-hexylthiophene) (P3HT)" aria-invalid=${!!errors.name} />
        ${errors.name && html`<small class="error">${errors.name}</small>`}
      </${Field}>
      <${Field} label="Short code *" hint=${frozen ? 'Fixed because this sample already has depositions.' : 'Used in the sample ID. Suggested from the name – edit if you like.'}>
        <input value=${v.short_code} disabled=${frozen} maxLength="12" aria-invalid=${!!errors.short_code}
          onInput=${(e) => { setCodeTouched(true); setV({ ...v, short_code: cleanShortCode(e.target.value) }); }} />
        ${errors.short_code && html`<small class="error">${errors.short_code}</small>`}
      </${Field}>
      <${Field} label="Date delivered *">
        <input type="date" value=${v.date_delivered} onInput=${set('date_delivered')} aria-invalid=${!!errors.date_delivered} />
        ${errors.date_delivered && html`<small class="error">${errors.date_delivered}</small>`}
      </${Field}>
      <div class="field id-preview">
        <span class="label">Sample ID</span>
        <div class="sample-id big">${sampleId || '—'}</div>
        <small class="hint">${frozen ? 'Fixed' : 'Assigned automatically when saved'}</small>
      </div>

      <${Field} group label="Collaborators" wide hint="Pick from the list or type a new name to add it. The institution can be changed per sample.">
        <${ChipPicker} options=${collabOptions} value=${collabs.map((c) => c.collaborator_id)}
          onChange=${(ids) => setCollabs(ids.map((id) => collabs.find((c) => c.collaborator_id === id) || { collaborator_id: id, institution_id: null }))}
          onCreate=${(name) => new Promise((resolve) => setNewCollab({ name, resolve }))}
          renderChip=${collabRow} createLabel="Add collaborator" placeholder="Type a collaborator's name…" />
      </${Field}>

      <h3 class="section-title">Question from collaborator</h3>
      <${Field} label="Question" wide>
        <textarea rows="3" value=${v.question} onInput=${set('question')} placeholder="What would the collaborator like to find out?"></textarea>
      </${Field}>
      <${Field} group label="Tags" wide>
        <${ChipPicker} options=${data.lists.tags} value=${tagIds} onChange=${setTagIds}
          onCreate=${async (name) => (await mutate((b) => b.insert('tags', { name }))).id} createLabel="Add tag" placeholder="e.g. Mass distribution, Assembly…" />
      </${Field}>
      <${Field} label="Question status">
        <select value=${v.question_status} onChange=${set('question_status')}>
          ${Object.entries(Q_STATUSES).map(([k, l]) => html`<option value=${k}>${l}</option>`)}
        </select>
      </${Field}>

      <h3 class="section-title">Storage and material</h3>
      <${Field} group label="Physical location" wide>
        <${LocationPicker} locations=${data.lists.locations} value=${v.location_id}
          onChange=${(id) => setV({ ...v, location_id: id })}
          onCreate=${async (name, parent_id) => { try { return (await mutate((b) => b.insert('locations', { name, parent_id }))).id; } catch (e) { toast(errorMessage(e), 'error'); return null; } }} />
      </${Field}>
      <${Field} group label="Quantity received">
        <div class="inline">
          <input type="number" min="0" step="any" value=${v.quantity_value} onInput=${set('quantity_value')} aria-label="Quantity" />
          <select value=${v.quantity_unit} onChange=${set('quantity_unit')} aria-label="Unit">${QTY_UNITS.map((u) => html`<option value=${u}>${u}</option>`)}</select>
        </div>
      </${Field}>
      <${Field} label="Mn (kg/mol)"><input type="number" min="0" step="any" value=${v.mn} onInput=${set('mn')} /></${Field}>
      <${Field} label="Mw (kg/mol)"><input type="number" min="0" step="any" value=${v.mw} onInput=${set('mw')} /></${Field}>
      <${Field} label="Dispersity (Đ)" hint=${v.dispersity === '' ? `${dispersityHint} – filled in automatically if left blank` : dispersityHint}>
        <input type="number" min="1" step="any" value=${v.dispersity} onInput=${set('dispersity')} aria-invalid=${!!errors.dispersity} />
        ${errors.dispersity && html`<small class="error">${errors.dispersity}</small>`}
      </${Field}>
      <${Field} label="Sample status">
        <select value=${v.status} onChange=${set('status')}>
          ${Object.entries(STATUSES).map(([k, l]) => html`<option value=${k}>${l}</option>`)}
        </select>
      </${Field}>
      <${Field} label="Notes" wide>
        <textarea rows="3" value=${v.notes} onInput=${set('notes')}></textarea>
      </${Field}>

      ${duplicating && source.files.length > 0 && html`
        <${Field} group wide label="Files to copy from the original sample">
          <div class="copy-files">
            ${source.files.map((f) => html`<label key=${f.id}><input type="checkbox" checked=${copyFileIds.has(f.id)}
                onChange=${() => { const n = new Set(copyFileIds); if (n.has(f.id)) n.delete(f.id); else n.add(f.id); setCopyFileIds(n); }} />
              ${f.filename} <span class="muted small">${f.role === 'structure' ? 'structure' : f.role === 'preview' ? 'preview image' : 'attachment'} · ${fmtBytes(f.size_bytes)}</span></label>`)}
          </div>
        </${Field}>`}
      ${!editing && html`
        <h3 class="section-title">${duplicating ? 'Additional structure files' : 'Structure'}</h3>
        <${Field} group label="Structure file(s)" hint=${`ChemDraw (.cdx, .cdxml), Avogadro and other formats (.mol, .sdf, .cml, .mol2, .xyz, .pdb …). Max 10 MB each.`}>
          <input type="file" multiple accept=${STRUCTURE_EXTS.map((x) => '.' + x).join(',')}
            onChange=${(e) => { setStructFiles([...structFiles, ...e.target.files]); e.target.value = ''; }} />
          ${fileList(structFiles, setStructFiles)}
        </${Field}>
        <${Field} group label="Preview image (optional)" hint="A PNG or SVG exported from ChemDraw always shows, whatever the structure file type.">
          <input type="file" accept=${IMAGE_EXTS.map((x) => '.' + x).join(',')}
            onChange=${(e) => { setPreviewFiles([...e.target.files]); e.target.value = ''; }} />
          ${fileList(previewFiles, setPreviewFiles)}
        </${Field}>
      `}

      <div class="form-actions wide">
        <a class="btn" href=${base ? `#/p/${base.id}` : '#/'}>Cancel</a>
        <button class="btn primary" type="submit" disabled=${busy}>${busy ? 'Saving…' : editing ? 'Save changes' : 'Add sample'}</button>
      </div>
    </form>
    ${newCollab && html`<${NewCollaboratorDialog} name=${newCollab.name} data=${data}
        onDone=${(id) => { newCollab.resolve(id); setNewCollab(null); }} />`}
  </section>`;
}

export function fileRoleFor(name) {
  return IMAGE_EXTS.includes(fileExt(name)) ? 'preview' : 'structure';
}
