// App start-up, sign-in and page routing.

import { html, render, useEffect, useState } from '../vendor/preact-htm.mjs';
import { createSupabaseBackend } from './backend-supabase.js';
import { createDemoBackend } from './backend-demo.js';
import { reload, setBackend, useStore } from './store.js';
import { Toasts } from './ui.js';
import { errorMessage } from './util.js';
import { ListView } from './views/list.js';
import { DetailView } from './views/detail.js';
import { PolymerForm } from './views/polymer-form.js';
import { ListsView } from './views/lists.js';
import { BinView } from './views/bin.js';
import { DepositionsView } from './views/depositions.js';

const config = window.KPT_CONFIG || {};
const configured = !!(config.supabaseUrl && config.supabaseAnonKey);
const PASS_KEY = 'kpt-passcode';
const MODE_KEY = 'kpt-mode';

const navigate = (hash) => { if (location.hash === hash) window.dispatchEvent(new HashChangeEvent('hashchange')); else location.hash = hash; };

function useRoute() {
  const [hash, setHash] = useState(location.hash || '#/');
  useEffect(() => {
    const on = () => { setHash(location.hash || '#/'); window.scrollTo(0, 0); };
    window.addEventListener('hashchange', on);
    return () => window.removeEventListener('hashchange', on);
  }, []);
  return hash.replace(/^#/, '').split('/').filter(Boolean);
}

function Logo() {
  return html`<img class="logo" src="icons/icon.svg" alt="" width="36" height="36" />`;
}

function SignIn({ onSignedIn }) {
  const [code, setCode] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const submit = async (e) => {
    e.preventDefault();
    setBusy(true);
    setError('');
    try {
      const b = createSupabaseBackend(config, code);
      if (!(await b.checkPasscode())) throw new Error('That passcode is not correct.');
      localStorage.setItem(PASS_KEY, code);
      onSignedIn(b);
    } catch (ex) {
      setError(ex.message === 'That passcode is not correct.' ? ex.message : errorMessage(ex));
      setBusy(false);
    }
  };
  return html`<div class="gate">
    <form class="card gate-card" onSubmit=${submit}>
      <img src="icons/icon.svg" alt="" width="72" height="72" />
      <h1>KPT · Polymer samples</h1>
      <p class="muted">Enter the lab passcode. You only need to do this once on each computer.</p>
      <label class="field"><span class="label">Lab passcode</span>
        <input type="password" autocomplete="current-password" value=${code} onInput=${(e) => setCode(e.target.value)} autofocus /></label>
      ${error && html`<p class="error">${error}</p>`}
      <button class="btn primary full" disabled=${busy || !code}>${busy ? 'Checking…' : 'Open'}</button>
    </form>
  </div>`;
}

function SetupNeeded({ onDemo }) {
  return html`<div class="gate">
    <div class="card gate-card">
      <img src="icons/icon.svg" alt="" width="72" height="72" />
      <h1>KPT · Polymer samples</h1>
      <p>The shared database has not been connected yet.</p>
      <p class="muted small">Follow <strong>SETUP.md</strong> in the repository to create the free Supabase database, then put its URL and public key into <code>app/config.js</code>.</p>
      <button class="btn primary full" onClick=${onDemo}>Try the demo</button>
      <p class="muted small">The demo keeps its data only in this browser.</p>
    </div>
  </div>`;
}

function Shell({ route, children, demo, onLock }) {
  const s = useStore();
  const section = route[0] || '';
  const tabs = [['', 'Samples'], ['depositions', 'Depositions'], ['lists', 'Lists'], ['bin', 'Recycle bin']];
  const isActive = (k) => (k === '' ? ['', 'p', 'new'].includes(section) : section === k);
  const binCount = s.data ? s.data.deletedPolymers.length + s.data.polymers.reduce((n, p) => n + p.deletedDepositions.length, 0) : 0;
  return html`<div class="shell">
    ${demo && html`<div class="demo-banner">Demo mode – changes are saved only in this browser.
      ${configured ? html` <button class="linkish" onClick=${onLock}>Leave demo</button>` : ''}</div>`}
    <header class="topbar">
      <a class="brand" href="#/"><${Logo} /><span><strong>KPT</strong> <span class="brand-sub">Polymer samples</span></span></a>
      <nav class="mainnav">
        ${tabs.map(([k, label]) => html`<a href=${`#/${k}`} class=${isActive(k) ? 'active' : ''}>${label}${k === 'bin' && binCount ? html` <span class="count">${binCount}</span>` : ''}</a>`)}
      </nav>
      <div class="topbar-right">
        <span class="sync ${s.error ? 'bad' : ''}" title=${s.lastLoaded ? `Last synced ${s.lastLoaded.toLocaleTimeString()}` : ''}>
          ${s.error ? '⚠ Offline' : s.loading ? 'Syncing…' : '● Synced'}
        </span>
        ${!demo && html`<button class="btn small ghost" onClick=${onLock} title="Forget the passcode on this computer">Lock</button>`}
      </div>
    </header>
    <main>${children}</main>
  </div>`;
}

function Router({ route, data }) {
  const [a, b, c] = route;
  if (!a) return html`<${ListView} data=${data} navigate=${navigate} />`;
  if (a === 'new') return html`<${PolymerForm} data=${data} navigate=${navigate} />`;
  if (a === 'p') {
    const p = data.allPolymers.get(Number(b));
    if (!p) return html`<section class="page"><h1>Sample not found</h1><p><a href="#/">Back to all samples</a></p></section>`;
    if (p.deleted_at) return html`<section class="page"><h1>${p.sample_id} is in the recycle bin</h1><p><a href="#/bin">Open the recycle bin</a> to restore it.</p></section>`;
    if (c === 'edit') return html`<${PolymerForm} key=${`edit-${p.id}`} data=${data} polymer=${p} navigate=${navigate} />`;
    if (c === 'duplicate') return html`<${PolymerForm} key=${`dup-${p.id}`} data=${data} source=${p} navigate=${navigate} />`;
    return html`<${DetailView} key=${p.id} data=${data} polymer=${p} navigate=${navigate} />`;
  }
  if (a === 'lists') return html`<${ListsView} data=${data} tab=${b || 'collaborators'} navigate=${navigate} />`;
  if (a === 'bin') return html`<${BinView} data=${data} />`;
  if (a === 'depositions') return html`<${DepositionsView} data=${data} navigate=${navigate} />`;
  return html`<section class="page"><h1>Page not found</h1><p><a href="#/">Back to all samples</a></p></section>`;
}

function App() {
  const route = useRoute();
  const s = useStore();
  const params = new URLSearchParams(location.search);
  const [mode, setMode] = useState(() => {
    if (params.has('demo') || localStorage.getItem(MODE_KEY) === 'demo') return 'demo';
    if (!configured) return 'setup';
    return localStorage.getItem(PASS_KEY) ? 'checking' : 'signin';
  });

  const start = (b) => { setBackend(b); reload(); setMode('ready'); };

  useEffect(() => {
    if (mode === 'demo') { localStorage.setItem(MODE_KEY, 'demo'); start(createDemoBackend()); setMode('demo-ready'); }
    if (mode === 'checking') {
      const b = createSupabaseBackend(config, localStorage.getItem(PASS_KEY));
      b.checkPasscode().then((ok) => {
        if (ok) start(b);
        else { localStorage.removeItem(PASS_KEY); setMode('signin'); }
      }).catch(() => start(b)); // offline: show the error state rather than the sign-in screen
    }
  }, [mode]);

  const lock = () => {
    localStorage.removeItem(PASS_KEY);
    localStorage.removeItem(MODE_KEY);
    setBackend(null);
    if (params.has('demo')) { location.search = ''; return; }
    setMode(configured ? 'signin' : 'setup');
  };

  if (mode === 'setup') return html`<${SetupNeeded} onDemo=${() => setMode('demo')} /><${Toasts} />`;
  if (mode === 'signin') return html`<${SignIn} onSignedIn=${start} /><${Toasts} />`;
  const demo = mode.startsWith('demo');
  return html`<${Shell} route=${route} demo=${demo} onLock=${lock}>
    ${s.data ? html`<${Router} route=${route} data=${s.data} />`
      : s.error ? html`<section class="page"><div class="card error-card"><h2>Could not load the data</h2><p>${errorMessage(s.error)}</p>
          <button class="btn primary" onClick=${() => reload()}>Try again</button></div></section>`
      : html`<section class="page"><p class="muted"><span class="spinner"></span> Loading samples…</p></section>`}
  </${Shell}><${Toasts} />`;
}

render(html`<${App} />`, document.getElementById('app'));
