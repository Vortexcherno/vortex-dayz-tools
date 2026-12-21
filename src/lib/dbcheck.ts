/**
 * Integrity checks for the published map database. Run by scripts/validate-maps.ts
 * before every deployment: anything that fails here is never published.
 */
import { countsOf, type MapDatabase } from './mapdb';

const STATUSES = ['verified', 'user-imported', 'outdated', 'unverified', 'missing'];

export function checkDatabase(db: MapDatabase): { errors: string[]; warnings: string[] } {
  const errors: string[] = [];
  const warnings: string[] = [];
  const ids = new Set<string>();
  if (db.sources.schema !== 1 || db.versions.schema !== 1 || db.history.schema !== 1) errors.push('Unknown schema version');
  for (const s of db.sources.maps) {
    if (ids.has(s.id)) errors.push(`Duplicate map id "${s.id}"`);
    ids.add(s.id);
    if (!/^[a-z0-9-]+$/.test(s.id)) errors.push(`Map id "${s.id}" must be lowercase letters, digits and dashes`);
    if (s.repo && !/^[\w.-]+\/[\w.-]+$/.test(s.repo)) errors.push(`${s.id}: repo must be "owner/repository"`);
    if (s.repo && !s.limitsPath) errors.push(`${s.id}: limitsPath is required when repo is set`);
    if (!s.repo && !s.manual) errors.push(`${s.id}: a map without a repository needs a "manual" entry explaining what is missing`);
    if (s.workshopId && !/^\d+$/.test(s.workshopId)) errors.push(`${s.id}: workshopId must be numeric`);
    const st = db.versions.maps[s.id];
    if (!st) {
      errors.push(`${s.id}: no entry in map-versions.json`);
      continue;
    }
    if (!STATUSES.includes(st.status)) errors.push(`${s.id}: invalid status "${st.status}"`);
    if (st.status !== 'missing' && !st.current) errors.push(`${s.id}: status "${st.status}" but no current version`);
    if (st.status === 'missing' && st.current) errors.push(`${s.id}: marked missing but has a current version`);
    for (const v of [st.current, ...st.history].filter(Boolean)) {
      const where = `${s.id}@${v!.commit.slice(0, 12)}`;
      if (!/^[0-9a-f]{40}$/.test(v!.commit)) errors.push(`${where}: commit must be a full 40-character SHA`);
      if (!/^\d{4}-\d{2}-\d{2}$/.test(v!.commitDate)) errors.push(`${where}: commitDate must be YYYY-MM-DD`);
      if (!v!.files.length || v!.files.some((f) => !/^[0-9a-f]{64}$/.test(f.sha256))) errors.push(`${where}: every file needs a SHA-256 hash`);
      if (!v!.validation.ok) errors.push(`${where}: a version that failed validation must never be published`);
      if (v!.definitions && !s.redistributable) errors.push(`${where}: definitions are stored but the source license does not allow redistribution`);
      if (s.redistributable && !v!.definitions) errors.push(`${where}: redistributable source but definitions are missing`);
      if (v!.definitions && JSON.stringify(countsOf(v!.definitions)) !== JSON.stringify(v!.counts)) errors.push(`${where}: counts do not match the stored definitions`);
    }
  }
  for (const id of Object.keys(db.versions.maps)) if (!ids.has(id)) warnings.push(`map-versions.json has "${id}", which is not in the source registry`);
  if (/YOUR-GITHUB-USERNAME/.test(db.sources.repository)) warnings.push('map-sources.json "repository" is still the placeholder; set it to owner/repo so the Update Manager can link to your workflow');
  return { errors, warnings };
}
