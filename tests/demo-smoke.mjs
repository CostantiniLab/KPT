// Clicks through the app in demo mode and fails on any error.
//   node tests/demo-smoke.mjs            (needs Playwright with Chromium installed)
// Structure previews need internet access to cdn.jsdelivr.net and are not checked here.
import http from 'node:http';
import { readFileSync, existsSync, statSync } from 'node:fs';
import { extname, join, normalize } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';

const { chromium } = createRequire(import.meta.url)('playwright');
const root = fileURLToPath(new URL('../app/', import.meta.url));
const types = { '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.png': 'image/png', '.webmanifest': 'application/manifest+json' };
const server = http.createServer((req, res) => {
  let p = normalize(join(root, decodeURIComponent(new URL(req.url, 'http://x').pathname)));
  if (!p.startsWith(root)) { res.writeHead(403).end(); return; }
  if (existsSync(p) && statSync(p).isDirectory()) p = join(p, 'index.html');
  if (!existsSync(p)) { res.writeHead(404).end(); return; }
  res.writeHead(200, { 'content-type': types[extname(p)] || 'application/octet-stream' }).end(readFileSync(p));
}).listen(0);
const base = `http://localhost:${server.address().port}/`;

const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 1300, height: 900 } });
const errors = [];
page.on('pageerror', (e) => errors.push(e.message));
page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
const step = async (name, fn) => { await fn(); console.log('✓', name); };

try {
  await step('list loads', async () => {
    await page.goto(base + '?demo');
    await page.evaluate(() => localStorage.clear());
    await page.goto(base + '?demo');
    await page.waitForSelector('.sample-table');
  });
  await step('new sample', async () => {
    await page.click('text=+ New sample');
    await page.fill('input[placeholder^="e.g. Poly"]', 'Poly(3-hexylthiophene) (P3HT)');
    if ((await page.inputValue('input[maxlength="12"]')) !== 'P3HT') throw new Error('short code not suggested');
    await page.fill('input[type=date]', '2026-03-02');
    await page.click('text=Add sample');
    await page.waitForSelector('h1 >> text=P3HT-0326-2');
  });
  await step('new deposition', async () => {
    await page.click('text=+ New deposition');
    await page.selectOption('.modal select >> nth=0', 'Oxford AFM');
    await page.click('.modal >> text=Toluene');
    await page.click('.modal >> text=Add deposition');
    await page.waitForSelector('text=P3HT-0326-2-D1');
  });
  await step('duplicate sample', async () => {
    await page.click('text=Duplicate');
    await page.waitForSelector('text=New sample copied from P3HT-0326-2');
    if ((await page.inputValue('input[maxlength="12"]')) !== 'P3HT') throw new Error('short code not copied');
    await page.click('text=Add sample');
    await page.waitForSelector('h1 >> text=P3HT-0326-3');
    if (await page.isVisible('text=P3HT-0326-3-D1')) throw new Error('depositions must not be copied');
    if (!(await page.isVisible('text=No depositions yet.'))) throw new Error('duplicate should start without depositions');
    await page.goto(base + '?demo#/');
    await page.click('text=P3HT-0326-2');
    await page.waitForSelector('text=P3HT-0326-2-D1');
  });
  await step('bin and restore', async () => {
    await page.click('text=Move to bin');
    await page.click('.modal >> text=Move to bin');
    await page.goto(base + '?demo#/bin');
    await page.click('text=Restore');
    await page.waitForSelector('text=No deleted samples');
  });
  await step('lists page', async () => {
    await page.goto(base + '?demo#/lists/locations');
    await page.waitForSelector('.loc-tree');
  });
  if (errors.length) throw new Error('Console errors:\n' + errors.join('\n'));
  console.log('All good');
} finally {
  await browser.close();
  server.close();
}
