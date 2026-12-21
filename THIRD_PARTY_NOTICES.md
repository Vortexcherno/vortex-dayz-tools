# Third-party notices

## Runtime dependencies (bundled into the website)

| Package | License | Use |
|---|---|---|
| react, react-dom 18.3.1 | MIT | UI framework |
| react-router-dom 6.28.0 | MIT | Client-side routing (hash routing for GitHub Pages) |
| zustand 4.5.5 | MIT | Application state |
| @tanstack/react-virtual 3.10.9 | MIT | Virtualized tables for large files |

## Build and test tooling (not shipped)

Vite, @vitejs/plugin-react, vite-plugin-singlefile, TypeScript, Tailwind CSS, PostCSS, Autoprefixer, Vitest and Playwright — all MIT or Apache-2.0.

## Map economy definitions

`data/map-sources.json` and `data/map-versions.json` record, for every map, where its definitions come from (repository, file paths, commit,
date) and its license. Definitions themselves are only bundled where redistribution is allowed:

| Source | License | Handling |
|---|---|---|
| BohemiaInteractive/DayZ-Central-Economy (Chernarus, Livonia, Sakhal, Nasdara) | Published by Bohemia for server owners, no license file | Bundled (identifier lists only) |
| philmriss78/MP-Mission-Arsteinen | MIT | Bundled |
| M4ketech/Yiprit | MIT | Bundled |
| CypeR79/DayZ-Projects (Rostow, Takistan Plus) | CC BY-NC-ND 4.0 | Not bundled; loaded from the pinned commit in the user's browser |
| kerkkoh/nyheim | Custom, no redistribution | Not bundled; loaded from the pinned commit |
| All other community repositories | No license published | Not bundled; loaded from the pinned commit |

The automated updater (`scripts/update-maps.ts`) follows the same rule: it stores definitions only for sources marked
`"redistributable": true` in `data/map-sources.json`, and `scripts/validate-maps.ts` refuses to publish anything else.
`src/data/maps-restricted.json` (git-ignored, keyed by `map-id@commit`) may hold restricted definitions for a private build
only; it must not be published. To stop bundling Bohemia's identifiers too, set their sources to `"redistributable": false`.

DayZ is a trademark of Bohemia Interactive a.s. This project is not affiliated with or endorsed by Bohemia Interactive.

## Reference sites

dztools.dev, dayz-types-generator.vercel.app, dzpage.com, izurvive.com and dayzfiletoolbox.com were named as
references for features and usability. No code, branding, graphics, map imagery or datasets from them are included.

## Test fixtures

Everything in `tests/fixtures/` was written for this project (`scripts/make-fixtures.ts`) and may be redistributed
under this repository's license.
