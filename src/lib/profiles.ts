import { parseLimitsDefinition, type MapDefinitions, type UserDefinition, type VerificationStatus } from './limits';
export { parseLimitsDefinition, type LimitsImport, type MapDefinitions, type UserDefinition, type VerificationStatus } from './limits';
import { USER_PREFIX } from './typesxml';
import sourcesData from '../../data/map-sources.json';
import versionsData from '../../data/map-versions.json';
import historyData from '../../data/update-history.json';
import { statusFor, versionFor, type HistoryFile, type MapDatabase, type SourceRegistry, type VersionsFile } from './mapdb';

export const STATUS_LABELS: Record<VerificationStatus, string> = {
  verified: 'Verified',
  'user-imported': 'User imported',
  outdated: 'Outdated',
  unverified: 'Unverified',
  missing: 'Missing',
};
export const STATUS_HELP: Record<VerificationStatus, string> = {
  verified: 'Authentic definitions were retrieved from the source below, parsed and validated.',
  'user-imported': 'Definitions were supplied directly by a server owner.',
  outdated: 'Authentic definitions, but the source has not been updated since before 2024 and may belong to an older map version. Import your server copy to be sure.',
  unverified: 'A source exists, but its definitions have not been retrieved and validated yet.',
  missing: 'The required definition files could not be obtained. Map-specific validation is not possible until they are imported.',
};

export interface RemoteSource {
  /** GitHub owner/repo */
  repo: string;
  /** Exact commit that was validated */
  commit: string;
  limitsPath: string;
  userPath: string | null;
}

export interface MapProfile {
  id: string;
  name: string;
  /** Mission folder name, e.g. dayzOffline.chernarusplus */
  mapId: string;
  /** Internal terrain name */
  terrain?: string;
  variant?: string;
  builtin: boolean;
  group?: 'Official' | 'Community' | 'Custom';
  status: VerificationStatus;
  categories: string[];
  tags: string[];
  usages: string[];
  values: string[];
  userUsages: UserDefinition[];
  userValues: UserDefinition[];
  /** Source repository URL or a description of where the definitions came from */
  source: string;
  sourcePaths?: string[];
  commit?: string;
  commitDate?: string;
  verifiedOn?: string;
  license?: string;
  /** Definitions are not bundled (license) and are loaded from the pinned source commit. */
  remote?: RemoteSource;
  /** Where the verified definitions came from (used to check for updates). */
  sourceRef?: RemoteSource;
  sourceAttempted?: string;
  missingReason?: string;
  /** Counts recorded at verification time (shown before definitions are loaded). */
  counts?: Record<'categories' | 'tags' | 'usages' | 'values' | 'userUsages' | 'userValues', number>;
  version: string;
  notes?: string;
  /** true when no definitions are available right now (missing, or not loaded yet) */
  needsImport?: boolean;
  /** an older version chosen on this device */
  pinned?: boolean;
}

const EMPTY_DEFS: MapDefinitions = { categories: [], tags: [], usages: [], values: [], userUsages: [], userValues: [] };

/**
 * Definitions whose license does not allow redistribution are not committed to the
 * repository. A private build may provide them in maps-restricted.json (keyed by
 * "<id>@<commit>"); otherwise they are loaded from the pinned source commit in the browser.
 */
const restrictedModules = import.meta.glob('../data/maps-restricted.json', { eager: true, import: 'default' }) as Record<string, Record<string, MapDefinitions>>;
const RESTRICTED: Record<string, MapDefinitions> = Object.values(restrictedModules)[0] ?? {};

/** The map database bundled with this build (the deployed site can also refresh it at runtime). */
export const BUNDLED_DB: MapDatabase = { sources: sourcesData as SourceRegistry, versions: versionsData as unknown as VersionsFile, history: historyData as unknown as HistoryFile };

/** Build map profiles from a map database, applying versions pinned on this device. */
export function profilesFromDb(db: MapDatabase, pins: Record<string, string> = {}): MapProfile[] {
  return db.sources.maps.map((s) => {
    const state = db.versions.maps[s.id];
    const v = versionFor(state, pins[s.id]);
    const pinned = !!v && !!pins[s.id] && v.commit === pins[s.id] && v.commit !== state?.current?.commit;
    const defs = v?.definitions ?? (v ? RESTRICTED[`${s.id}@${v.commit}`] : undefined);
    const status: VerificationStatus = state?.status === 'missing' || !v ? 'missing' : pinned ? statusFor(v.commitDate, db.sources.outdatedBefore) : (state?.status ?? 'unverified');
    const notes = [s.note, ...(v?.validation.warnings ?? []).map((w) => `Source file issue: ${w}.`)].filter(Boolean).join(' ');
    const remote: RemoteSource | undefined = s.repo && v && s.limitsPath ? { repo: s.repo, commit: v.commit, limitsPath: s.limitsPath, userPath: s.userPath ?? null } : undefined;
    return {
      id: s.id,
      name: s.name,
      mapId: s.missionFolder,
      terrain: s.terrain,
      variant: s.variant ?? undefined,
      builtin: true,
      group: s.group,
      status,
      ...(defs ?? EMPTY_DEFS),
      source: s.repo ? `https://github.com/${s.repo}` : (s.manual?.sourceAttempted ?? ''),
      sourcePaths: v?.files.map((f) => f.path),
      commit: v?.commit.slice(0, 12),
      commitDate: v?.commitDate,
      verifiedOn: v?.verifiedAt.slice(0, 10),
      license: s.license,
      remote: defs && s.redistributable ? undefined : remote,
      sourceRef: s.repo && s.limitsPath ? { repo: s.repo, commit: 'HEAD', limitsPath: s.limitsPath, userPath: s.userPath ?? null } : undefined,
      counts: v?.counts,
      sourceAttempted: s.manual?.sourceAttempted,
      missingReason: s.manual?.reason,
      version: v ? `commit ${v.commit.slice(0, 12)} (${v.commitDate})${pinned ? ' · pinned on this device' : ''}` : '',
      notes: status === 'missing' ? s.manual?.reason : notes || undefined,
      needsImport: !defs,
      pinned,
    } satisfies MapProfile;
  });
}

export const BUILTIN_PROFILES: MapProfile[] = profilesFromDb(BUNDLED_DB);

/** Merge definitions (loaded from the source, or imported) into a profile. */
export function withDefinitions(p: MapProfile, d: MapDefinitions): MapProfile {
  return { ...p, ...d, needsImport: false };
}

export function rawUrl(r: RemoteSource, path: string, ref = r.commit): string {
  return `https://raw.githubusercontent.com/${r.repo}/${ref}/${path.split('/').map(encodeURIComponent).join('/')}`;
}

/** Fetch and parse a profile's definitions from its pinned source commit. */
export async function fetchRemoteDefinitions(r: RemoteSource, ref = r.commit): Promise<MapDefinitions> {
  const get = async (path: string) => {
    const res = await fetch(rawUrl(r, path, ref));
    if (!res.ok) throw new Error(`${path}: HTTP ${res.status}`);
    return res.text();
  };
  const limits = parseLimitsDefinition(await get(r.limitsPath));
  if (limits.errors.length) throw new Error(limits.errors[0]);
  const out: MapDefinitions = { categories: limits.categories, tags: limits.tags, usages: limits.usages, values: limits.values, userUsages: [], userValues: [] };
  if (r.userPath) {
    const user = parseLimitsDefinition(await get(r.userPath));
    if (user.errors.length) throw new Error(user.errors[0]);
    out.userUsages = user.userUsages;
    out.userValues = user.userValues;
  }
  return out;
}

/** Friendly display: Tier1 -> "Tier 1", TownVillage -> "Town Village". XML identifiers are never changed. */
export function friendly(id: string): string {
  const isUser = id.startsWith(USER_PREFIX);
  const raw = isUser ? id.slice(USER_PREFIX.length) : id;
  const s = raw.replace(/([a-z])([A-Z0-9])/g, '$1 $2').replace(/([A-Z]+)([A-Z][a-z])/g, '$1 $2');
  return isUser ? `${s} (group)` : s.charAt(0).toUpperCase() + s.slice(1);
}

export function profileUsageOptions(p: MapProfile): string[] {
  return [...p.usages, ...p.userUsages.map((u) => USER_PREFIX + u.name)];
}
export function profileValueOptions(p: MapProfile): string[] {
  return [...p.values, ...p.userValues.map((u) => USER_PREFIX + u.name)];
}

export function emptyProfile(name = 'Custom map'): MapProfile {
  return {
    id: `custom-${Date.now().toString(36)}`,
    name,
    mapId: '',
    builtin: false,
    categories: [],
    tags: [],
    usages: [],
    values: [],
    userUsages: [],
    userValues: [],
    source: 'User defined',
    status: 'user-imported',
    group: 'Custom',
    version: new Date().toISOString().slice(0, 10),
  };
}

export function isValidProfile(x: unknown): x is MapProfile {
  if (!x || typeof x !== 'object') return false;
  const p = x as Record<string, unknown>;
  const strArr = (v: unknown) => Array.isArray(v) && v.every((s) => typeof s === 'string');
  const userArr = (v: unknown) => v === undefined || (Array.isArray(v) && v.every((u) => u && typeof u.name === 'string' && strArr(u.members)));
  return typeof p.name === 'string' && strArr(p.categories) && strArr(p.tags) && strArr(p.usages) && strArr(p.values) && userArr(p.userUsages) && userArr(p.userValues);
}

/** Plain-text status report for every map (copy/paste friendly). */
export function buildMapReport(profiles: MapProfile[], today = new Date().toISOString().slice(0, 10)): string {
  const L: string[] = [];
  const by = (s: VerificationStatus) => profiles.filter((p) => p.status === s);
  const line = (p: MapProfile) => {
    const c = p.needsImport ? p.counts : { categories: p.categories.length, tags: p.tags.length, usages: p.usages.length, values: p.values.length, userUsages: p.userUsages.length, userValues: p.userValues.length };
    return `  - ${p.name}  [${p.mapId || 'mission folder unknown'}]\n      ${c ? `${c.categories} categories, ${c.usages} usages, ${c.values} values, ${c.tags} tags, ${c.userUsages + c.userValues} user groups` : ''}\n      Source: ${p.source}${p.sourcePaths?.length ? `\n      Files: ${p.sourcePaths.join(', ')}` : ''}${p.commit ? `\n      Commit: ${p.commit}${p.commitDate ? ` (${p.commitDate})` : ''}` : ''}${p.license ? `\n      License: ${p.license}` : ''}${p.notes ? `\n      Note: ${p.notes}` : ''}`;
  };
  L.push('VORTEX DayZ Tools - Map definitions report', `Generated ${today}`, '');
  L.push(`VERIFIED (${by('verified').length}) - authentic files retrieved, parsed and validated`, ...by('verified').map(line), '');
  L.push(`USER IMPORTED (${by('user-imported').length}) - supplied by a server owner`, ...(by('user-imported').length ? by('user-imported').map(line) : ['  (none yet)']), '');
  L.push(`OUTDATED (${by('outdated').length}) - authentic, but the source has not been updated since before 2024`, ...by('outdated').map(line), '');
  L.push(`UNVERIFIED (${by('unverified').length})`, ...(by('unverified').length ? by('unverified').map(line) : ['  (none)']), '');
  L.push(`MISSING (${by('missing').length}) - files could not be obtained; I need your help with these`);
  for (const p of by('missing')) {
    L.push(`  - ${p.name}`, `      1. Map: ${p.name}`, '      2. Files needed: cfglimitsdefinition.xml (required) and cfglimitsdefinitionuser.xml (if present)', `      3. Expected mission folder: ${p.mapId || 'unknown'}`, `      4. Source attempted: ${p.sourceAttempted ?? 'none'}`, `      5. Why it failed: ${p.missingReason ?? ''}`, '      6. Manual upload needed: YES - import the files (or the whole mission folder / ZIP) on Map Profiles, or send them to Claude');
  }
  L.push('', 'LICENSING', '  Definitions are bundled only where redistribution is allowed (Bohemia official files, MIT-licensed maps).', '  Other maps load their definitions from the exact verified GitHub commit when selected.');
  return L.join('\n');
}
