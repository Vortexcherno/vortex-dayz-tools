import { defineConfig } from 'vitest/config';
import react from '@vitejs/plugin-react';
import { viteSingleFile } from 'vite-plugin-singlefile';
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import type { Plugin } from 'vite';

/** Publishes data/*.json next to the site (data/...) so browsers can refresh the map database. */
function publishMapData(): Plugin {
  const dir = join(__dirname, 'data');
  return {
    name: 'publish-map-data',
    generateBundle() {
      for (const f of readdirSync(dir).filter((n) => n.endsWith('.json'))) this.emitFile({ type: 'asset', fileName: `data/${f}`, source: readFileSync(join(dir, f), 'utf8') });
    },
    configureServer(server) {
      server.middlewares.use((req, res, next) => {
        const m = /\/data\/([\w-]+\.json)/.exec(req.url ?? '');
        if (!m) return next();
        try {
          res.setHeader('Content-Type', 'application/json');
          res.end(readFileSync(join(dir, m[1]), 'utf8'));
        } catch {
          next();
        }
      });
    },
  };
}

// GitHub Pages serves the site from /<repo-name>/. Override with BASE_PATH if you
// deploy somewhere else (e.g. a custom domain at the root: BASE_PATH=/).
export default defineConfig(({ mode }) => {
  const single = mode === 'single';
  return {
    base: single ? './' : process.env.BASE_PATH ?? '/vortex-dayz-tools/',
    plugins: [react(), ...(single ? [viteSingleFile()] : [publishMapData()])],
    worker: { format: 'es' },
    build: { outDir: single ? 'dist-single' : 'dist', sourcemap: !single },
    test: { environment: 'node', include: ['tests/**/*.test.ts'] },
  };
});
