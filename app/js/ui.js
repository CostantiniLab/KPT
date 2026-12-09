// Reusable interface pieces: modal, toasts, confirm dialog, chip picker, location picker.

import { html, useEffect, useMemo, useRef, useState, render } from '../vendor/preact-htm.mjs';
import { locationTree, normalise } from './util.js';

// ---------------------------------------------------------------- toasts
let toastSetter = null;
export function toast(message, kind = 'ok') {
  if (!toastSetter) return;
  const id = Math.random();
  toastSetter((list) => [...list.slice(-3), { id, message, kind }]);
  setTimeout(() => toastSetter && toastSetter((list) => list.filter((t) => t.id !== id)), kind === 'error' ? 7000 : 3500);
}
export function Toasts() {
  const [list, setList] = useState([]);
  toastSetter = setList;
  return html`<div class="toasts" role="status" aria-live="polite">
    ${list.map((t) => html`<div key=${t.id} class="toast ${t.kind}">${t.message}</div>`)}
  </div>`;
}

// ---------------------------------------------------------------- modal
export function Modal({ title, onClose, children, wide, footer }) {
  const ref = useRef();
  useEffect(() => {
    const onKey = (e) => { if (e.key === 'Escape') onClose(); };
    document.addEventListener('keydown', onKey);
    const first = ref.current?.querySelector('input:not([type=hidden]), select, textarea');
    if (first) first.focus();
    return () => document.removeEventListener('keydown', onKey);
  }, []);
  return html`<div class="modal-backdrop" onMouseDown=${(e) => { if (e.target === e.currentTarget) onClose(); }}>
    <div class="modal ${wide ? 'wide' : ''}" role="dialog" aria-modal="true" aria-label=${title} ref=${ref}>
      <div class="modal-head"><h2>${title}</h2><button class="icon-btn" aria-label="Close" onClick=${onClose}>✕</button></div>
      <div class="modal-body">${children}</div>
      ${footer && html`<div class="modal-foot">${footer}</div>`}
    </div>
  </div>`;
}

// Imperative confirm / prompt dialogs
function mountDialog(renderFn) {
  return new Promise((resolve) => {
    const host = document.createElement('div');
    document.body.appendChild(host);
    const done = (v) => { render(null, host); host.remove(); resolve(v); };
    render(renderFn(done), host);
  });
}

export function confirmDialog(message, { title = 'Please confirm', ok = 'OK', danger = false } = {}) {
  return mountDialog((done) => html`<${Modal} title=${title} onClose=${() => done(false)}
      footer=${html`<button class="btn" onClick=${() => done(false)}>Cancel</button>
                    <button class="btn ${danger ? 'danger' : 'primary'}" onClick=${() => done(true)}>${ok}</button>`}>
      <p class="confirm-text">${message}</p>
    </${Modal}>`);
}

export function promptDialog(title, { label = 'Name', value = '', ok = 'Save' } = {}) {
  return mountDialog((done) => {
    function Body() {
      const [v, setV] = useState(value);
      const submit = (e) => { e.preventDefault(); if (v.trim()) done(v.trim()); };
      return html`<${Modal} title=${title} onClose=${() => done(null)}
          footer=${html`<button class="btn" onClick=${() => done(null)}>Cancel</button>
                        <button class="btn primary" onClick=${submit}>${ok}</button>`}>
        <form onSubmit=${submit}><label class="field"><span class="label">${label}</span>
          <input value=${v} onInput=${(e) => setV(e.target.value)} /></label></form>
      </${Modal}>`;
    }
    return html`<${Body} />`;
  });
}

// ---------------------------------------------------------------- chip picker
// Multi-select from a growing list, with "add new" when nothing matches.
// options: [{id, name, hint?}], value: [id], onChange(ids), onCreate(name) -> Promise<id>
export function ChipPicker({ options, value, onChange, onCreate, placeholder = 'Type to search…', renderChip, createLabel = 'Add' }) {
  const [q, setQ] = useState('');
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(0);
  const [busy, setBusy] = useState(false);
  const boxRef = useRef();
  const selected = value.map((id) => options.find((o) => o.id === id)).filter(Boolean);
  const matches = useMemo(() => {
    const n = normalise(q.trim());
    return options.filter((o) => !value.includes(o.id) && (!n || normalise(o.name).includes(n))).slice(0, 30);
  }, [q, options, value]);
  const exact = options.some((o) => normalise(o.name) === normalise(q.trim()));
  const canCreate = onCreate && q.trim() && !exact;
  const items = [...matches.map((m) => ({ type: 'opt', m })), ...(canCreate ? [{ type: 'new' }] : [])];

  useEffect(() => {
    const close = (e) => { if (boxRef.current && !boxRef.current.contains(e.target)) setOpen(false); };
    document.addEventListener('mousedown', close);
    return () => document.removeEventListener('mousedown', close);
  }, []);

  const pick = async (item) => {
    if (!item) return;
    if (item.type === 'opt') {
      onChange([...value, item.m.id]);
    } else {
      setBusy(true);
      try {
        const id = await onCreate(q.trim());
        if (id) onChange([...value, id]);
      } finally {
        setBusy(false);
      }
    }
    setQ('');
    setActive(0);
    setOpen(false);
  };

  const onKey = (e) => {
    if (e.key === 'ArrowDown') { e.preventDefault(); setOpen(true); setActive((a) => Math.min(a + 1, items.length - 1)); }
    else if (e.key === 'ArrowUp') { e.preventDefault(); setActive((a) => Math.max(a - 1, 0)); }
    else if (e.key === 'Enter') { e.preventDefault(); if (open && items[active]) pick(items[active]); }
    else if (e.key === 'Backspace' && !q && value.length) onChange(value.slice(0, -1));
    else if (e.key === 'Escape') setOpen(false);
  };

  return html`<div class="chip-picker" ref=${boxRef}>
    <div class="chip-box" onClick=${() => { setOpen(true); boxRef.current.querySelector('input').focus(); }}>
      ${selected.map((o) => html`<span class="chip" key=${o.id}>
        ${renderChip ? renderChip(o) : o.name}
        <button type="button" class="chip-x" aria-label=${`Remove ${o.name}`} onClick=${(e) => { e.stopPropagation(); onChange(value.filter((v) => v !== o.id)); }}>✕</button>
      </span>`)}
      <input value=${q} placeholder=${selected.length ? '' : placeholder} disabled=${busy}
        onInput=${(e) => { setQ(e.target.value); setOpen(true); setActive(0); }}
        onFocus=${() => setOpen(true)} onKeyDown=${onKey} />
    </div>
    ${open && items.length > 0 && html`<ul class="dropdown" role="listbox">
      ${items.map((it, i) => html`<li key=${i} class=${i === active ? 'active' : ''} role="option"
          onMouseDown=${(e) => { e.preventDefault(); pick(it); }} onMouseEnter=${() => setActive(i)}>
        ${it.type === 'opt' ? html`${it.m.name}${it.m.hint && html` <span class="muted">· ${it.m.hint}</span>`}`
                            : html`<span class="add-new">+ ${createLabel} “${q.trim()}”</span>`}
      </li>`)}
    </ul>`}
  </div>`;
}

// ---------------------------------------------------------------- location picker
// Pick a node in the storage tree; new levels can be added under any node.
export function LocationPicker({ locations, value, onChange, onCreate }) {
  const [open, setOpen] = useState(false);
  const [q, setQ] = useState('');
  const boxRef = useRef();
  const tree = useMemo(() => locationTree(locations), [locations]);
  const current = tree.find((t) => t.loc.id === value);
  const n = normalise(q.trim());
  const shown = n ? tree.filter((t) => normalise(t.path.join(' › ')).includes(n)) : tree;

  useEffect(() => {
    const close = (e) => { if (boxRef.current && !boxRef.current.contains(e.target)) setOpen(false); };
    document.addEventListener('mousedown', close);
    return () => document.removeEventListener('mousedown', close);
  }, []);

  const addUnder = async (parent) => {
    const name = await promptDialog(parent ? `New location inside “${parent.path.join(' › ')}”` : 'New top-level location',
      { label: 'Name (e.g. Cupboard, Left, Bottom shelf, Blue tray)', ok: 'Add' });
    if (!name) return;
    const id = await onCreate(name, parent ? parent.loc.id : null);
    if (id) { onChange(id); setOpen(false); }
  };

  return html`<div class="loc-picker" ref=${boxRef}>
    <div class="loc-current">
      <button type="button" class="btn loc-btn" onClick=${() => setOpen(!open)}>
        ${current ? html`<span class="path">${current.path.map((p, i) => html`${i > 0 && html`<span class="sep">›</span>`}${p}`)}</span>`
                  : html`<span class="muted">Choose a location…</span>`}
        <span class="caret">▾</span>
      </button>
      ${current && html`<button type="button" class="btn small" title="Add a level inside this location" onClick=${() => addUnder(current)}>+ Inside</button>`}
      ${value && html`<button type="button" class="btn small ghost" onClick=${() => onChange(null)}>Clear</button>`}
    </div>
    ${open && html`<div class="dropdown loc-dropdown">
      <input class="loc-search" placeholder="Search locations…" value=${q} onInput=${(e) => setQ(e.target.value)} />
      <ul>
        ${shown.map((t) => html`<li key=${t.loc.id} class=${t.loc.id === value ? 'active' : ''} style=${n ? '' : `padding-left:${12 + t.depth * 18}px`}>
          <button type="button" class="linkish" onClick=${() => { onChange(t.loc.id); setOpen(false); setQ(''); }}>
            ${n ? t.path.join(' › ') : t.loc.name}
          </button>
          <button type="button" class="add-child" title=${`Add inside ${t.loc.name}`} onClick=${() => addUnder(t)}>+</button>
        </li>`)}
        ${!shown.length && html`<li class="muted pad">No matching locations</li>`}
      </ul>
      <button type="button" class="btn small full" onClick=${() => addUnder(null)}>+ New top-level location</button>
    </div>`}
  </div>`;
}

// Use group for fields containing several controls (chip pickers, buttons).
export function Field({ label, hint, children, wide, group }) {
  const inner = html`<span class="label">${label}</span>${children}${hint && html`<small class="hint">${hint}</small>`}`;
  return group
    ? html`<div class="field ${wide ? 'wide' : ''}" role="group" aria-label=${label}>${inner}</div>`
    : html`<label class="field ${wide ? 'wide' : ''}">${inner}</label>`;
}

export function Badge({ kind, children }) {
  return html`<span class="badge ${kind || ''}">${children}</span>`;
}
