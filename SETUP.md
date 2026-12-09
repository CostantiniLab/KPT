# Setting up KPT

Setup takes about 15 minutes and only needs doing once. Everything here uses free plans.

You can try the app before any of this: open `app/index.html` through GitHub Pages, or a local web server, and add `?demo` to the address. Demo mode keeps its data only in your browser.

---

## 1. Create the database (Supabase)

1. Go to <https://supabase.com> and sign up. "Continue with GitHub" is easiest.
2. Click **New project**:
   - **Name:** `kpt` (or anything you like)
   - **Database password:** click *Generate*, then save the password somewhere safe. The app doesn't need it, but you'll want it for restoring a backup.
   - **Region:** **West EU (London)**
   - **Plan:** Free
3. Wait a minute or two while the project starts.

## 2. Create the tables

1. In the project, open **SQL Editor**, then **New query**.
2. Open [`supabase/schema.sql`](supabase/schema.sql) in this repository, copy all of it, paste it into the editor and click **Run**. You should see "Success. No rows returned".
3. Set the lab passcode. Choose your own, at least 6 characters long. Run:
   ```sql
   select public.set_passcode('your-lab-passcode-here');
   ```
   Run the same line again whenever you want to change the passcode. Everyone then has to enter the new one.

## 3. Connect the app to the database

1. In Supabase, go to **Project Settings**, then **API Keys** (on older dashboards, **API**).
2. Copy the **Project URL** (it looks like `https://abcdefgh.supabase.co`). If you don't see it on that page, it's on the project's home page, under **Connect**.
3. Copy the public key. This is either the **anon public** key (a long key starting with `eyJ…`) or the **publishable** key (starting with `sb_publishable_…`).
   ⚠️ **Never** use the `service_role` or `secret` key. That key bypasses all protection.
4. Put both values into [`app/config.js`](app/config.js):
   ```js
   window.KPT_CONFIG = {
     supabaseUrl: 'https://abcdefgh.supabase.co',
     supabaseAnonKey: 'eyJ…',
   };
   ```
   Alternatively, paste both values to Claude Code and ask it to do this step.

The public key is meant to be visible in the web page. What protects the data is the lab passcode, which the database checks on every request.

## 4. Publish the app (GitHub Pages)

1. In the GitHub repository, go to **Settings**, then **Pages**, and under **Build and deployment**, set **Source** to **GitHub Actions**.
2. Merge the work into the `main` branch. The **Publish app** workflow then runs automatically (you can watch it under **Actions**).
3. The app's address appears in **Settings → Pages**, for example `https://costantinilab.github.io/Polymer-Tracking/`.

> **Private repositories:** GitHub Pages from a private repository needs a paid plan, or the free *GitHub Team for education* plan for academic organisations. With a public repository it's free. The data never goes into the repository either way: it lives in Supabase, behind the passcode.

## 5. Turn on backups

1. In GitHub, go to **Settings → Secrets and variables → Actions → New repository secret**.
2. **Name:** `LAB_PASSCODE`. **Value:** the lab passcode.
3. The **Nightly backup** workflow now saves an encrypted copy of all data, including uploaded files, every night and keeps it for 90 days. To test it straight away: **Actions → Nightly backup → Run workflow**.

The **Keep database awake** workflow runs every 3 days on its own. It stops the free Supabase project from pausing during quiet weeks. It needs no setup.

## 6. Share with the lab

Send the lab members the app's address and the passcode. Each person enters the passcode once per browser. The **Lock** button (top right) makes that browser forget it.

---

## Restoring a backup

1. Download the backup from **Actions → Nightly backup → (choose a night) → Artifacts**, and unzip it.
2. Decrypt it with the lab passcode that was in use that night:
   ```bash
   openssl enc -d -aes-256-cbc -pbkdf2 -in kpt-backup.json.gz.enc -out kpt-backup.json.gz && gunzip kpt-backup.json.gz
   ```
3. Turn it into SQL:
   ```bash
   node scripts/backup-to-sql.mjs kpt-backup.json > restore.sql
   ```
4. Run `restore.sql` in the Supabase SQL editor. For a large file, use `psql` with the connection string from **Connect** in Supabase and the database password. **This replaces everything currently in the database.**

Claude Code can do all of this for you if you ask.

## Moving the repository to CostantiniLab

The simplest way is **Settings → General → Danger Zone → Transfer ownership**, choosing **CostantiniLab**. The history, workflows and secrets move too. Then redo step 4 (Pages) in the new location, and check that the `LAB_PASSCODE` secret is still there.

## Troubleshooting

- **"The lab passcode was rejected"**: the passcode was changed. Click **Lock** and enter the new one.
- **"Could not reach the database"**: check your internet connection. If it persists, open the Supabase dashboard. If the project shows as paused, click **Restore**.
- **Structure preview doesn't appear**: previews need internet access to `cdn.jsdelivr.net`. If a file type can't be previewed, upload a PNG or SVG exported from ChemDraw as the preview image.
- **Changes from others don't appear straight away**: they normally appear within a second. If live updates are blocked, the app still refreshes every minute and whenever you return to its tab.
