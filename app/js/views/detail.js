// One polymer sample: details, structure, files, depositions and history.

import { html, useEffect, useState } from '../../vendor/preact-htm.mjs';
import { backend, mutate } from '../store.js';
import { Badge, confirmDialog, toast } from '../ui.js';
import { fileData, previewKind, StructurePreview } from '../structure.js';
import { uploadFiles } from './polymer-form.js';
import { DepositionForm } from './deposition-form.js';
import {
  base64ToBlob, concSummary, downloadBlob, errorMessage, fmtBytes, fmtDate, fmtDateTime, fmtNum, IMAGE_EXTS,
  machineLabel, Q_STATUSES, solventSummary, STATUSES, STRUCTURE_EXTS,
} from '../util.js';

async function downloadFile(f) {
  try {
    const b64 = await fileData(f.id);
    downloadBlob(base64ToBlob(b64, f.mime_type), f.filename);
  } catch (e) {
    toast(errorMessage(e), 'error');
  }
}

function FileRow({ f, onDelete }) {
  return html`<li class="file-row">
    <button class="linkish" onClick=${() => downloadFile(f)} title="Download">${f.filename}</button>
    <span class="muted small">${fmtBytes(f.size_bytes)} · ${fmtDate(f.created_at)}</span>
    <button class="icon-btn small" title="Delete file" aria-label=${`Delete ${f.filename}`} onClick=${() => onDelete(f)}>🗑</button>
  </li>`;
}

function UploadButton({ label, accept, multiple = true, onFiles }) {
  return html`<label class="btn small upload">${label}
    <input type="file" hidden accept=${accept} multiple=${multiple} onChange=${(e) => { const files = [...e.target.files]; e.target.value = ''; if (files.length) onFiles(files); }} />
  </label>`;
}

function History({ polymerId, data }) {
  const [rows, setRows] = useState(null);
  const load = async () => {
    try { setRows(await backend().history(polymerId)); } catch (e) { toast(errorMessage(e), 'error'); }
  };
  // Refresh an open history list when the data changes.
  useEffect(() => { if (rows) load(); }, [data]);
  const describe = (h) => {
    const row = h.new_data || h.old_data || {};
    switch (h.table_name) {
      case 'polymers': {
        if (h.action !== 'update') return `Sample ${h.action}`;
        const changed = Object.keys(h.new_data || {}).filter((k) => !['updated_at', 'created_at'].includes(k) && JSON.stringify(h.new_data[k]) !== JSON.stringify(h.old_data?.[k]));
        return `Edited: ${changed.map((k) => k.replace(/_/g, ' ')).join(', ') || 'details'}`;
      }
      case 'depositions': return `Deposition ${row.deposition_code} ${h.action === 'insert' ? 'added' : h.action === 'update' ? 'edited' : h.action}`;
      case 'deposition_solvents': return `Deposition solvents ${h.action === 'insert' ? 'set' : h.action === 'delete' ? 'removed' : 'changed'}`;
      case 'files': return `File ${row.filename} ${h.action === 'insert' ? 'uploaded' : 'deleted'}`;
      case 'polymer_collaborators': return `Collaborator ${data.collaborators.get(row.collaborator_id)?.name || ''} ${h.action === 'insert' ? 'added' : h.action === 'delete' ? 'removed' : 'changed'}`;
      case 'polymer_tags': return `Tag ${data.tags.get(row.tag_id)?.name || ''} ${h.action === 'insert' ? 'added' : 'removed'}`;
      default: return `${h.table_name} ${h.action}`;
    }
  };
  return html`<details class="card history" onToggle=${(e) => { if (e.target.open && !rows) load(); }}>
    <summary><h3>Edit history</h3></summary>
    ${!rows ? html`<p class="muted">Loading…</p>` : rows.length === 0 ? html`<p class="muted">No changes recorded.</p>` : html`
      <ul class="history-list">${rows.map((h) => html`<li><span class="muted nowrap">${fmtDateTime(h.at)}</span> ${describe(h)}</li>`)}</ul>`}
  </details>`;
}

export function DetailView({ data, polymer: p, navigate }) {
  const [depForm, setDepForm] = useState(null); // null | 'new' | deposition
  const [busy, setBusy] = useState(false);

  const structures = p.files.filter((f) => f.role === 'structure');
  const previews = p.files.filter((f) => f.role === 'preview');
  const attachments = p.files.filter((f) => f.role === 'attachment');
  const previewFile = previews[previews.length - 1] || [...structures].reverse().find((f) => previewKind(f.filename));

  const upload = async (files, role) => {
    setBusy(true);
    try {
      await mutate(() => uploadFiles(p.id, files, role));
      toast(files.length === 1 ? 'File uploaded' : `${files.length} files uploaded`);
    } catch (e) {
      toast(errorMessage(e), 'error');
    } finally {
      setBusy(false);
    }
  };

  const deleteFile = async (f) => {
    if (!(await confirmDialog(`Delete the file “${f.filename}”? This cannot be undone.`, { ok: 'Delete', danger: true }))) return;
    try {
      await mutate((b) => b.remove('files', f.id));
      toast('File deleted');
    } catch (e) {
      toast(errorMessage(e), 'error');
    }
  };

  const binSample = async () => {
    if (!(await confirmDialog(`Move ${p.sample_id} and its depositions to the recycle bin? You can restore it from there.`, { ok: 'Move to bin', danger: true }))) return;
    try {
      await mutate((b) => b.update('polymers', p.id, { deleted_at: new Date().toISOString() }));
      toast(`${p.sample_id} moved to the recycle bin`);
      navigate('#/');
    } catch (e) {
      toast(errorMessage(e), 'error');
    }
  };

  const binDeposition = async (d) => {
    if (!(await confirmDialog(`Move deposition ${d.deposition_code} to the recycle bin?`, { ok: 'Move to bin', danger: true }))) return;
    try {
      await mutate((b) => b.update('depositions', d.id, { deleted_at: new Date().toISOString() }));
      toast(`${d.deposition_code} moved to the recycle bin`);
    } catch (e) {
      toast(errorMessage(e), 'error');
    }
  };

  const info = [
    ['Date delivered', fmtDate(p.date_delivered)],
    ['Location', p.locationPath.length ? p.locationPath.join(' › ') : html`<span class="muted">Not set</span>`],
    ['Quantity received', p.quantity_value != null ? `${fmtNum(p.quantity_value)} ${p.quantity_unit}` : ''],
    ['Mn', p.mn != null ? `${fmtNum(p.mn)} kg/mol` : ''],
    ['Mw', p.mw != null ? `${fmtNum(p.mw)} kg/mol` : ''],
    ['Dispersity (Đ)', fmtNum(p.dispersity)],
    ['Added', fmtDateTime(p.created_at)],
    ['Last edited', fmtDateTime(p.updated_at)],
  ];

  return html`<section class="page detail">
    <div class="page-head">
      <div>
        <a class="back" href="#/">← All samples</a>
        <h1><span class="sample-id big">${p.sample_id}</span> ${p.name}</h1>
        <div class="badges">
          <${Badge} kind=${`s-${p.status}`}>${STATUSES[p.status]}</${Badge}>
          ${p.question && html`<${Badge} kind=${`q-${p.question_status}`}>Question ${Q_STATUSES[p.question_status].toLowerCase()}</${Badge}>`}
        </div>
      </div>
      <div class="actions">
        <button class="btn" onClick=${() => navigate(`#/p/${p.id}/edit`)}>Edit</button>
        <button class="btn" title="Start a new sample with this sample's details (not its depositions)" onClick=${() => navigate(`#/p/${p.id}/duplicate`)}>Duplicate</button>
        <button class="btn danger-outline" onClick=${binSample}>Move to bin</button>
      </div>
    </div>

    <div class="detail-grid">
      <div class="card structure-card">
        <div class="card-head"><h3>Structure</h3>
          <div class="actions">
            <${UploadButton} label="Upload structure" accept=${STRUCTURE_EXTS.map((x) => '.' + x).join(',')} onFiles=${(f) => upload(f, 'structure')} />
            <${UploadButton} label="Upload preview image" multiple=${false} accept=${IMAGE_EXTS.map((x) => '.' + x).join(',')} onFiles=${(f) => upload(f, 'preview')} />
          </div>
        </div>
        ${busy && html`<p class="muted"><span class="spinner"></span> Uploading…</p>`}
        ${previewFile ? html`<${StructurePreview} key=${previewFile.id} file=${previewFile} />`
                      : html`<div class="preview empty" style="height:200px">No structure uploaded yet.<br/>ChemDraw, Avogadro and image files are accepted.</div>`}
        ${(structures.length > 0 || previews.length > 0) && html`<ul class="file-list">
          ${structures.map((f) => html`<${FileRow} key=${f.id} f=${f} onDelete=${deleteFile} />`)}
          ${previews.map((f) => html`<${FileRow} key=${f.id} f=${{ ...f, filename: f.filename }} onDelete=${deleteFile} />`)}
        </ul>`}
      </div>

      <div class="card">
        <h3>Details</h3>
        <dl class="info">
          ${info.filter(([, val]) => val !== '' && val != null).map(([k, val]) => html`<dt>${k}</dt><dd>${val}</dd>`)}
        </dl>
        <h3>Collaborators</h3>
        ${p.collaborators.length ? html`<ul class="plain">
          ${p.collaborators.map((c) => html`<li><strong>${c.name}</strong>${c.institution && html` <span class="muted">· ${c.institution}</span>`}</li>`)}
        </ul>` : html`<p class="muted">None recorded</p>`}
      </div>

      <div class="card">
        <h3>Question from collaborator</h3>
        ${p.question ? html`<p class="prewrap">${p.question}</p>` : html`<p class="muted">No question recorded</p>`}
        <div>${p.tags.map((t) => html`<span class="tag">${t.name}</span>`)}</div>
        ${p.notes && html`<h3>Notes</h3><p class="prewrap">${p.notes}</p>`}
        <h3>Attachments</h3>
        ${attachments.length ? html`<ul class="file-list">${attachments.map((f) => html`<${FileRow} key=${f.id} f=${f} onDelete=${deleteFile} />`)}</ul>`
                             : html`<p class="muted small">Datasheets, spectra, GPC traces…</p>`}
        <${UploadButton} label="+ Add attachment" accept="" onFiles=${(f) => upload(f, 'attachment')} />
      </div>
    </div>

    <div class="card">
      <div class="card-head">
        <h3>Depositions <span class="muted">(${p.depositions.length})</span></h3>
        <button class="btn primary" onClick=${() => setDepForm('new')}>+ New deposition</button>
      </div>
      ${p.depositions.length === 0 ? html`<p class="muted">No depositions yet.</p>` : html`<div class="table-wrap">
        <table class="data">
          <thead><tr><th>Deposition ID</th><th>Date</th><th>Machine</th><th>Solvent(s)</th><th>Concentration</th><th>Comments</th><th></th></tr></thead>
          <tbody>${[...p.depositions].reverse().map((d) => html`<tr key=${d.id}>
            <td data-label="ID" class="nowrap"><strong>${d.deposition_code}</strong></td>
            <td data-label="Date" class="nowrap">${fmtDate(d.deposited_on)}</td>
            <td data-label="Machine">${machineLabel(d)}</td>
            <td data-label="Solvents">${solventSummary(d.solvents, data.solvents)}</td>
            <td data-label="Concentration" class="nowrap">${concSummary(d)}</td>
            <td data-label="Comments" class="prewrap comments">${d.comments}</td>
            <td class="row-actions nowrap">
              <button class="btn small" onClick=${() => setDepForm(d)}>Edit</button>
              <button class="icon-btn small" title="Move to bin" aria-label=${`Move ${d.deposition_code} to bin`} onClick=${() => binDeposition(d)}>🗑</button>
            </td>
          </tr>`)}</tbody>
        </table></div>`}
    </div>

    <${History} polymerId=${p.id} data=${data} />

    ${depForm && html`<${DepositionForm} data=${data} polymer=${p} deposition=${depForm === 'new' ? null : depForm} onClose=${() => setDepForm(null)} />`}
  </section>`;
}
