/**
 * Validates data/map-sources.json, data/map-versions.json and data/update-history.json.
 * Exits with code 1 on any error so invalid data is never deployed.
 * Usage: npx vite-node scripts/validate-maps.ts
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { checkDatabase } from '../src/lib/dbcheck';
import { isValidDatabase } from '../src/lib/mapdb';

const dir = join(__dirname, '..', 'data');
const read = (f: string) => JSON.parse(readFileSync(join(dir, f), 'utf8'));
const db = { sources: read('map-sources.json'), versions: read('map-versions.json'), history: read('update-history.json') };
if (!isValidDatabase(db)) {
  console.error('✗ The map database files are not in the expected format.');
  process.exit(1);
}
const { errors, warnings } = checkDatabase(db);
for (const w of warnings) console.warn(`! ${w}`);
for (const e of errors) console.error(`✗ ${e}`);
if (errors.length) process.exit(1);
console.log(`✓ Map database valid: ${db.sources.maps.length} maps, ${Object.values(db.versions.maps).reduce((a, m) => a + m.history.length, 0)} archived versions, ${db.history.runs.length} update runs.`);
