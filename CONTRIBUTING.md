# Contributing

1. Fork and clone, then `npm install`.
2. `npm run dev` starts the site at http://localhost:5173/vortex-dayz-tools/.
3. Keep file processing in the browser: no uploads, no backend calls.
4. Add or update tests for any change to `src/lib/` (`npm test`) and run the end-to-end smoke test for UI changes (see `docs/TESTING.md`).
5. Never add buttons for tools that don't work yet. New tools register in `src/modules.ts` once they're functional.
6. Don't add code that bypasses PBO protection or executes content from archives.
7. Open a pull request; CI runs typecheck, unit tests, build and the smoke test.

## Adding a tool

Create `src/pages/MyTool.tsx` with a default export, then add one entry to `MODULES` in `src/modules.ts`.
Navigation, routing and the dashboard pick it up automatically. Put parsing/logic in `src/lib/` with unit tests.
