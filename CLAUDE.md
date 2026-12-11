# KPT – notes for Claude Code

KPT is a polymer sample tracker for the Costantini lab. Its users are 5–10 lab members who aren't programmers. The maintainer works through Claude Code. Keep the UI language plain, and keep the setup free of build steps.

## Architecture

- **No build step.** `app/` is plain HTML, CSS and ES modules, served as static files by GitHub Pages (`.github/workflows/pages.yml` publishes `app/` on pushes to `main`).
- **UI:** Preact and htm, from the vendored file `app/vendor/preact-htm.mjs` (the htm "standalone" bundle). It exports `html`, `render` and the hooks. There is no JSX.
- **Vendored libraries:** `vendor/supabase.js` (UMD; exposes `window.supabase`) and `vendor/xlsx.mini.min.js` (SheetJS, loaded only when exporting).
- **Loaded from jsDelivr on first use:**
  - `indigo-ketcher@1.49.0`: about 12 MB of WebAssembly. It draws `.cdx`, `.cdxml`, `.mol`, `.sdf`, `.cml`, `.ket`, `.rxn` and SMILES as SVG. Binary CDX is passed in as base64.
  - `3dmol@3.0.0`: draws `.xyz`, `.pdb` and `.mol2`.

  The URLs are in `app/js/structure.js` (`LIBS`).
- **Data:** Supabase Postgres, defined in `supabase/schema.sql`. The file is idempotent, so it can be re-run safely.
  - Every table has row-level security with the policy `(select public.passcode_ok())`. That function compares the `x-lab-passcode` request header with a bcrypt hash in `app_private.settings`.
  - The app sends the header through the supabase-js `global.headers` option.
- **Live sync:** after each write, the app sends a bare Realtime *broadcast* (`kpt-sync` channel, `changed` event), and the other open copies reload. postgres_changes is deliberately not used, because Realtime can't see the passcode header. There is also a reload every 60 seconds and whenever the tab regains focus.
- **Files** are stored base64-encoded in `public.files.data_base64` (10 MB limit), so the passcode protects them too. The list query never selects `data_base64`; contents are fetched per file through `getFileData`.

## Key files

| File | Purpose |
|---|---|
| `app/js/main.js` | Start-up, passcode screen, demo mode, hash router (`#/`, `#/new`, `#/p/:id`, `#/p/:id/edit`, `#/p/:id/duplicate`, `#/depositions`, `#/lists/:tab`, `#/bin`) |
| `app/js/store.js` | Loads all tables (`loadAll`), joins them in `derive()`, `mutate()` = write, then reload, then broadcast |
| `app/js/backend-supabase.js` | Real backend |
| `app/js/backend-demo.js` | localStorage backend for `?demo`. **It must mirror the database rules** (sample IDs, deposition numbering, in-use checks). |
| `app/js/util.js` | Constants (machines, units, statuses), `suggestShortCode`, formatting |
| `app/js/ui.js` | Modal, toasts, confirm and prompt dialogs, `ChipPicker`, `LocationPicker`, `Field` |
| `app/js/structure.js` | Structure previews |
| `app/js/views/*.js` | Pages |
| `scripts/` | `ping.mjs` (keep-awake), `backup.mjs`, `backup-to-sql.mjs` (restore), `import-to-sql.mjs` (bulk import) |

## Database rules (enforced in SQL; mirror any change in `backend-demo.js`)

- **Sample IDs:** `sample_id = UPPER(short_code) || '-' || MMYY(date_delivered)`, plus `-2`, `-3` … if that ID is already taken.
  - The ID follows changes to the short code or month only until the first deposition is made (`last_deposition_seq > 0`). After that, the short code and ID are frozen, because they're printed on vials.
- **Deposition codes:** `sample_id || '-D' || n`, where n comes from `polymers.last_deposition_seq` and is never reused, even after permanent deletion.
- **Machines:** a CHECK constraint holds the list `'LT-STM Sophia', 'LT-STM Andrea', 'VT-STM Mathilda', 'Oxford AFM', 'Other'`. "Other" requires `machine_other`. To add a machine, change the constraint in `schema.sql` (drop and re-add it), `MACHINES` in `app/js/util.js`, and `scripts/import-to-sql.mjs`.
- **Saving:** samples and depositions are saved through the RPCs `save_polymer(jsonb)` and `save_deposition(jsonb)`. Each writes the record and its link rows (collaborators, tags, solvents) in one transaction.
- **Deleting:** samples and depositions use `deleted_at` (recycle bin). "Delete forever" is a real DELETE that cascades.
- **History:** `history` is filled by triggers (`log_history`) and is read-only for the app.

## Common tasks

- **Bulk import from the user's data:** write a JSON file in the format documented at the top of `scripts/import-to-sql.mjs`, then run `node scripts/import-to-sql.mjs data.json > import.sql`. Show the user the result and ask them to run it in the Supabase SQL editor. Never commit real lab data to the repository.
- **Schema changes:** edit `supabase/schema.sql` so it stays re-runnable (`if not exists`, `create or replace`, `add column if not exists`). Tell the user to re-run the whole file in the SQL editor.
- **New field on samples:** add it in all of these places:
  - `schema.sql` (table, plus `save_polymer`);
  - `backend-demo.js` (the `savePolymer` field list);
  - `views/polymer-form.js` and `views/detail.js`;
  - `export.js`;
  - `scripts/import-to-sql.mjs`.

## Testing

- **Schema:** run `tests/schema-test.sql` on a local PostgreSQL 15+ (not the live database):
  ```bash
  createdb kpt_test && psql -d kpt_test -f tests/schema-test.sql
  ```
- **UI:** run `node tests/demo-smoke.mjs` (needs Playwright with Chromium). It clicks through demo mode and fails on console errors.
- **Manual check:** open `app/` through any static server with `?demo`.

## Don'ts

- Don't add a bundler or framework build; GitHub Pages serves `app/` as it is.
- Don't put the `service_role` key, the passcode or real data in the repository. Only the public anon or publishable key belongs in `app/config.js`.
- Don't use Supabase `postgres_changes` subscriptions (see "Live sync" above).
