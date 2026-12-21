# Architecture and feasibility

## Summary

Everything runs client-side, so the site is static and deploys to GitHub Pages with no backend, account or upload.
The proof of concept for the riskiest part (reading PBOs and decoding configs in the browser) is the implementation
itself, covered by `tests/pbo.test.ts`.

## PBO feasibility findings

| Concern | Result |
|---|---|
| Archive format | Simple header table + contiguous data; parsed in TypeScript with bounds checks. No WebAssembly needed. |
| Compression | Bohemia LZSS with additive checksum; implemented in ~40 lines, verified and size-limited. |
| config.bin | "raP" format (classes, scalars, arrays, externs, deletes) decoded with cycle and depth guards. |
| config.cpp | Tokenizer + parser with a small preprocessor (#include inside the PBO, object-like #define, #ifdef). Function-like macros are not expanded (reported). |
| Performance | A 20,000-class config analyzes in well under a second in tests; analysis runs in a Web Worker and can be cancelled. Whole PBOs are read into memory, so very large archives are bounded by device RAM (default limit 1 GB, configurable). |
| Protected PBOs | Encrypted entries, impossible offsets and suspicious names are reported as protected/damaged and skipped. No circumvention. |
| Not supported | Encrypted entries (by design), function-like macro expansion, `__EVAL`/`__EXEC` evaluation, model/texture inspection. |

## Layout

```
src/
  lib/            pure logic, no React — fully unit tested
    xml.ts        strict XML parser (no DOCTYPE/entities), serializer helpers
    typesxml.ts   types.xml model, parse/serialize with preservation, field docs
    edit.ts       bulk-edit operations, diffing, merge planning/execution
    validate.ts   validator rules and safe fixes
    limits.ts     cfglimitsdefinition(.user).xml parsing
    profiles.ts   map profiles built from the map database, status, live loading, report
    mapdb.ts      map database types and shared rules (validation, diff, staleness, pins)
    updater.ts    daily update engine (injected I/O, unit tested)
    dbcheck.ts    publish gate: integrity and licensing checks
    missionImport.ts  XML / folder / ZIP / GitHub import with map detection
    presets.ts    example economy presets and generator
    pbo.ts        PBO reader, LZSS, writers for fixtures
    config.ts     config.bin decoder/encoder, config.cpp preprocessor and parser
    analyzer.ts   inheritance, scope, spawnability, categorization, classname lists
    runAnalysis.ts  Web Worker wrapper with cancel + main-thread fallback
    storage.ts    localStorage / IndexedDB helpers (all failure-tolerant), downloads, clipboard
  workers/        pbo.worker.ts
  store/app.ts    Zustand store: workspace with undo/redo history, autosave/recovery, projects
  components/     UI kit (dropzone, searchable multi-select, modal, toasts, virtual table)
  pages/          one file per tool
  modules.ts      tool registry → sidebar, routes, dashboard
```

## Map data

```
data/map-sources.json     source registry (repo, paths, license, Workshop id, manual notes)
data/map-versions.json    current verified version per map + archived history + pending/latest seen
data/update-history.json  log of update runs (last 200)
```

These files are bundled into the build and also published at `<site>/data/` so browsers can refresh their copy without a
redeploy of the app code.

## Decisions

- **Hash routing** (`#/adjust`) so deep links and refreshes work on GitHub Pages without a 404 redirect hack.
- **Own XML parser** instead of DOMParser: works in workers and tests, gives line numbers, and makes XXE impossible.
- **Preservation**: unknown attributes/elements and leading comments are carried through; original file text is kept
  in memory (and in autosave) for backups. Element order inside `<type>` is normalized to the vanilla order.
- **Undo/redo** stores immutable snapshots of the entry list (structural sharing keeps memory low), 60 steps.
- **Map values** come only from map profiles; nothing is invented for maps without definitions.
