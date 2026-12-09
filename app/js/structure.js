// Structure previews.
//  - ChemDraw (.cdx, .cdxml), MDL (.mol, .sdf), .cml, .ket, .rxn, SMILES:
//    drawn with the Indigo toolkit (WebAssembly, loaded on first use, ~12 MB, then cached by the browser).
//  - 3D files from Avogadro and others (.xyz, .pdb, .mol2): interactive 3D view with 3Dmol.js.
//  - Images (.png, .jpg, .svg, …): shown as they are.

import { html, useEffect, useRef, useState } from '../vendor/preact-htm.mjs';
import { backend } from './store.js';
import { base64ToBlob, fileExt, IMAGE_EXTS } from './util.js';

export const LIBS = {
  indigo: 'https://cdn.jsdelivr.net/npm/indigo-ketcher@1.49.0/indigo-ketcher-separate-wasm.js',
  threeDmol: 'https://cdn.jsdelivr.net/npm/3dmol@3.0.0/build/3Dmol-min.js',
};

const INDIGO_EXTS = ['cdx', 'cdxml', 'mol', 'sdf', 'sd', 'cml', 'ket', 'rxn', 'smi', 'smiles'];
const THREE_D_EXTS = ['xyz', 'pdb', 'mol2'];

export function previewKind(filename) {
  const ext = fileExt(filename);
  if (IMAGE_EXTS.includes(ext)) return 'image';
  if (INDIGO_EXTS.includes(ext)) return 'indigo';
  if (THREE_D_EXTS.includes(ext)) return '3d';
  return null;
}

let indigoPromise = null;
function loadIndigo() {
  if (!indigoPromise) {
    indigoPromise = import(/* @vite-ignore */ LIBS.indigo).then((m) => m.default()).catch((e) => {
      indigoPromise = null;
      throw e;
    });
  }
  return indigoPromise;
}

let threeDmolPromise = null;
function load3Dmol() {
  if (window.$3Dmol) return Promise.resolve(window.$3Dmol);
  if (!threeDmolPromise) {
    threeDmolPromise = new Promise((resolve, reject) => {
      const s = document.createElement('script');
      s.src = LIBS.threeDmol;
      s.onload = () => resolve(window.$3Dmol);
      s.onerror = () => { threeDmolPromise = null; reject(new Error('Could not load the 3D viewer')); };
      document.head.appendChild(s);
    });
  }
  return threeDmolPromise;
}

const b64ToText = (b64) => new TextDecoder().decode(Uint8Array.from(atob(b64), (c) => c.charCodeAt(0)));

const svgCache = new Map();

async function renderWithIndigo(fileId, b64, ext) {
  if (svgCache.has(fileId)) return svgCache.get(fileId);
  const indigo = await loadIndigo();
  const opts = (o) => {
    const m = new indigo.MapStringString();
    for (const [k, v] of Object.entries(o)) m.set(k, v);
    return m;
  };
  // Binary CDX is passed as base64 (Indigo detects it); everything else as text.
  let data = ext === 'cdx' ? b64 : b64ToText(b64);
  if (ext === 'cml' || ext === 'sdf' || ext === 'sd') {
    // Files saved from 3D editors (e.g. Avogadro) need a clean 2D layout first.
    try {
      const lay = JSON.parse(indigo.layout(data, opts({ 'output-content-type': 'application/json', 'output-format': 'chemical/x-mdl-molfile' })));
      if (lay.struct) data = lay.struct;
    } catch { /* keep original coordinates */ }
  }
  const out = indigo.render(data, opts({
    'render-output-format': 'svg',
    'render-background-color': '1, 1, 1',
    'render-bond-length': '40',
    'render-margins': '12, 12',
  }));
  const svg = out.trim().startsWith('<') ? out : b64ToText(out);
  const url = URL.createObjectURL(new Blob([svg], { type: 'image/svg+xml' }));
  svgCache.set(fileId, url);
  return url;
}

const dataCache = new Map();
export async function fileData(id) {
  if (!dataCache.has(id)) dataCache.set(id, backend().getFileData(id).catch((e) => { dataCache.delete(id); throw e; }));
  return dataCache.get(id);
}

// Shows a preview for one stored file.
export function StructurePreview({ file, height = 260 }) {
  const [state, setState] = useState({ status: 'loading' });
  const box3d = useRef();
  const kind = previewKind(file.filename);

  useEffect(() => {
    let cancelled = false;
    let viewer = null;
    (async () => {
      if (!kind) { setState({ status: 'none' }); return; }
      try {
        const b64 = await fileData(file.id);
        if (cancelled) return;
        if (kind === 'image') {
          const ext = fileExt(file.filename);
          const type = ext === 'svg' ? 'image/svg+xml' : file.mime_type || `image/${ext === 'jpg' ? 'jpeg' : ext}`;
          setState({ status: 'img', url: URL.createObjectURL(base64ToBlob(b64, type)) });
        } else if (kind === 'indigo') {
          const url = await renderWithIndigo(file.id, b64, fileExt(file.filename));
          if (!cancelled) setState({ status: 'img', url });
        } else if (kind === '3d') {
          const $3Dmol = await load3Dmol();
          if (cancelled) return;
          setState({ status: '3d' });
          await new Promise((r) => requestAnimationFrame(r));
          viewer = $3Dmol.createViewer(box3d.current, { backgroundColor: 'white' });
          viewer.addModel(b64ToText(b64), fileExt(file.filename));
          viewer.setStyle({}, { stick: { radius: 0.15 }, sphere: { scale: 0.25 } });
          viewer.zoomTo();
          viewer.render();
        }
      } catch (e) {
        console.warn('Preview failed', file.filename, e);
        if (!cancelled) setState({ status: 'error', message: String(e?.message || e).slice(0, 200) });
      }
    })();
    return () => { cancelled = true; if (viewer) viewer.clear(); };
  }, [file.id]);

  const style = `height:${height}px`;
  if (state.status === 'loading') return html`<div class="preview loading" style=${style}><span class="spinner"></span> Drawing preview…</div>`;
  if (state.status === 'none') return html`<div class="preview empty" style=${style}>No preview for .${fileExt(file.filename)} files.<br/>Upload a PNG or SVG export as a preview image.</div>`;
  if (state.status === 'error') return html`<div class="preview empty" style=${style}>Preview not available for this file.<br/><small class="muted">${state.message}</small></div>`;
  if (state.status === '3d') return html`<div class="preview three-d" style=${style} ref=${box3d} title="Drag to rotate, scroll to zoom"></div>`;
  return html`<div class="preview" style=${style}><img src=${state.url} alt=${`Structure preview of ${file.filename}`} /></div>`;
}
