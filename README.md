# VORTEX DayZ Tools

A browser-based DayZ server configuration and mod toolkit. Extract classnames from PBO files, generate `types.xml`
entries, bulk-edit existing types files, manage map economy profiles and validate everything — from one website,
with no install, no account and **no uploads**. Every file is processed on your own device.

**Live site:** `https://YOUR-GITHUB-USERNAME.github.io/vortex-dayz-tools/` (after you deploy — see below)

## Features

| Tool | What it does |
|---|---|
| **PBO Analyzer** | Opens one or many `.pbo` files (drag-and-drop). Reads stored and LZSS-compressed entries, decodes `config.bin` and parses `config.cpp` (with `#include` and `#define`). Analyzes CfgVehicles, CfgWeapons, CfgMagazines, CfgAmmo and CfgPatches, resolves inheritance across PBOs, detects duplicates and missing dependencies, and reports protected or damaged archives without bypassing them. Runs in a Web Worker with progress and cancel. |
| **Class Names** | Virtualized table of every class: display name, parent, category, scope (inherited scope marked), source PBO, section, spawnability and dependency status. Search, filter, sort, select (all / filtered / none), re-categorize, remove duplicates, copy, export TXT / CSV / JSON, and send to the generator. Spawnable-only by default. |
| **Types Generator** | Turns classnames (from the analyzer, typed in, or TXT/CSV/JSON imports) into `types.xml` entries. Editable defaults, economy flags with tooltips, category / usage / tier / tag selectors driven by the map profile, per-category presets, live XML preview, copy, download, and send to Adjust. |
| **Adjust Types Files** | Import one or many `types.xml` files with conflict resolution (keep original, keep imported, resolve field by field, skip). Per-item checkboxes; select all / filtered / by category / by source / invert / none. Side-panel editor for one item, bulk editor for many (set, increase, decrease, %, add/remove/replace usages, tiers and tags, flags on/off, category) with a before/after preview. Undo/redo, autosave and recovery, saved projects, original-file backups, and exports of all / selected / filtered / modified / per-source / combined. |
| **XML Validator** | Syntax with line numbers, root and structure, required fields, whole numbers, negative values, min > nominal, quantity ranges, flag values, duplicates, and category/usage/value/tag references against the map profile. Critical / warning / info levels, suggestions, jump-to-item, and safe one-click fixes that always ask first. |
| **Map Profiles** | 36 profiles covering every DayZ map listed on iZurvive. Each uses that map's own `cfglimitsdefinition.xml` / `cfglimitsdefinitionuser.xml`, with a verification status (Verified, User imported, Outdated, Unverified, Missing), source repository, file paths, commit and verification date. No map ever borrows another map's values. Import from XML files, a whole mission folder, a ZIP, or a GitHub link: files are found automatically, validated, matched to the map, compared and previewed before saving. Backup/restore, update checks and a copyable status report. |
| **Update Manager** | A free GitHub Actions workflow checks every map source daily (GitHub commits, file hashes, Steam Workshop update times and the community map directory). Valid changes are archived, compared, tested and published; failures keep the last verified version and show as pending. Shows installed vs latest versions, last check, history, failures and manual import needs. Users can refresh their copy, pin an older version on their own device, and compare versions. The owner can run or roll back updates from GitHub Actions. |
| **Configuration Presets** | Example presets (vanilla-style, Vanilla Plus, high-loot PvP, hardcore, low-loot, weapons, ammo, clothing, medical, building, containers, vehicles, crafted) — labelled as editable examples. Create, rename, duplicate, delete, import and export your own. |
| **Settings / Documentation** | Light/dark theme, file-size limits, autosave, delete local data; built-in docs for every field and limitation. |

The complete workflow — **Import PBO → Extract classnames → Select → Generate → Adjust → Pick locations and tiers →
Validate → Export** — happens on the site.

## Quick start (development)

Requirements: Node.js 20+.

```bash
npm install
npm run dev        # http://localhost:5173/vortex-dayz-tools/
npm test           # unit + integration tests
npm run build      # production build in dist/
```

## Deploy to GitHub Pages

1. Create a public repository named `vortex-dayz-tools` on your GitHub account and push this project to `main`.
2. In the repository: **Settings → Pages → Build and deployment → Source: GitHub Actions**.
3. Push to `main` (or run the **Deploy to GitHub Pages** workflow manually). The workflow tests, builds with the
   correct base path (`/<repo-name>/`) and publishes.
4. Your site is at `https://YOUR-GITHUB-USERNAME.github.io/vortex-dayz-tools/`.

Using a different repository name works automatically. For a custom domain served from the root, set `BASE_PATH=/`
in the build step. Routing uses URL hashes (`#/adjust`), so refreshes and deep links work on Pages without extra setup.

A single self-contained HTML build is also available: `npm run build:single` → `dist-single/index.html`.

## Automatic map updates

`.github/workflows/update-maps.yml` runs daily (and on demand). It uses only free GitHub features:

1. `scripts/update-maps.ts` checks every source in `data/map-sources.json`: the latest commit touching each map's mission
   folder, the SHA-256 of `cfglimitsdefinition.xml` / `cfglimitsdefinitionuser.xml`, Steam Workshop update times, and the
   community directory (GodBleak/ServerZ) for maps or sources not yet tracked.
2. Changed files are parsed, validated and run through a compatibility test with the types.xml validator. Only then is a
   new version written to `data/map-versions.json`; the previous version moves to the map's history. Anything that fails
   is recorded as pending/failed and the last verified version stays live.
3. `scripts/validate-maps.ts` and the test suite must pass, then the data is committed and `deploy.yml` is called
   directly (a push made with `GITHUB_TOKEN` cannot trigger another workflow by itself).
4. The daily commit also counts as repository activity, so GitHub does not pause the schedule after 60 inactive days. If
   checks stop anyway, the Update Manager shows a stale-data warning after 3 days.

Run it now: **Actions → Update map definitions → Run workflow** (optionally limit to map ids, or roll back with
`map-id@commit`). Set `"repository"` in `data/map-sources.json` to your `owner/repo`. Add maps by adding an entry to the
registry; locally you can run `npm run maps:update -- --dry-run` and `npm run maps:validate`.

## Privacy

There is no server. Files are read with the browser File API and processed in memory and Web Workers. Projects,
presets and profiles are stored only in your browser (IndexedDB / localStorage). No analytics.

## Project structure and testing

See [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) (including the PBO feasibility findings) and
[docs/TESTING.md](docs/TESTING.md). Contributions: [CONTRIBUTING.md](CONTRIBUTING.md).

## Dependencies

Runtime: React, React DOM, React Router, Zustand, TanStack Virtual (all MIT). Build: Vite, TypeScript, Tailwind CSS,
Vitest, Playwright. Details and DayZ data notes: [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md).

## License

MIT — see [LICENSE](LICENSE). Change it before publishing if you prefer a different license.

DayZ is a trademark of Bohemia Interactive a.s. VORTEX DayZ Tools is an independent community project and is not
affiliated with or endorsed by Bohemia Interactive.
