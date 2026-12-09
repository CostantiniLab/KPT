<img src="app/icons/icon.svg" width="72" align="right" alt="KPT icon">

# KPT · Polymer samples

A shared database for the polymer samples delivered to the lab, and the depositions made with them. Every change one person makes is saved centrally and shows up for everyone else straight away.

- **Samples.** Each sample gets an automatic ID made from the polymer name and the month and year it arrived, for example `P3HT-0326`. Each sample records:
  - polymer name and delivery date;
  - collaborators and their institutions;
  - the collaborator's question, with tags and a status (open, in progress or answered);
  - where the sample is stored (Cupboard › Left › Bottom shelf › Blue tray);
  - quantity, Mn, Mw and dispersity;
  - notes, file attachments and the sample's status.
- **Structures.** Upload ChemDraw (`.cdx`, `.cdxml`) or Avogadro and other chemistry files (`.mol`, `.sdf`, `.cml`, `.mol2`, `.xyz`, `.pdb` …). A preview is drawn automatically, including polymer repeat-unit brackets. 3D files get a rotatable view. A PNG or SVG preview image can also be uploaded.
- **Depositions.** Any number per sample, numbered automatically (`P3HT-0326-D1`, `-D2`, …). Each records the date, machine, solvent mixture with ratio, concentration (with a choice of units) and comments.
- **Finding things.** Search, filters (collaborator, institution, tag, location, status), sortable tables, and a list of all depositions.
- **Lists that grow.** Collaborators, institutions, question tags, solvents and the location tree grow as you type new entries. They can be tidied up on the **Lists** page.
- **Safety net.** A recycle bin, the edit history of each sample, and nightly encrypted backups.
- **Export.** To Excel or CSV.
- **Access.** One shared lab passcode, and no accounts. The app is built for desktop and also works on phones.

## Getting started

- **Try it now:** open the app with `?demo` at the end of the address. Demo data stays in your browser only.
- **Set it up for the lab:** follow [SETUP.md](SETUP.md) (about 15 minutes, free).

## How it works

| Part | Where |
|---|---|
| Web app (static files) | `app/`, published by GitHub Pages |
| Database, passcode check, IDs, history | Supabase (free tier, London), defined in `supabase/schema.sql` |
| Publishing, keep-awake, nightly backup | `.github/workflows/` |
| Backup, restore and bulk-import tools | `scripts/` |
| Tests | `tests/` |

## Adding existing data

Give Claude Code your spreadsheet (or a list) and ask it to import the samples. It converts them with `scripts/import-to-sql.mjs` into SQL that you run once in the Supabase SQL editor. Missing collaborators, tags, solvents and locations are created automatically.

## Maintenance

The project is set up to be maintained with Claude Code. [CLAUDE.md](CLAUDE.md) describes the structure and the rules to keep.
