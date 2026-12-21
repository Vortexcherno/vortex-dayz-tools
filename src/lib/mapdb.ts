/**
 * Map database: the source registry (data/map-sources.json), verified versions with
 * history (data/map-versions.json) and the update log (data/update-history.json).
 * Shared by the website and by the GitHub Actions update scripts, so both apply
 * exactly the same parsing, validation and diff rules.
 */
import { parseLimitsDefinition, type MapDefinitions, type VerificationStatus } from './limits';
import { parseXml } from './xml';

export interface MapSource {
  id: string;
  name: string;
  group: 'Official' | 'Community';
  terrain: string;
  missionFolder: string;
  variant: string | null;
  aliases?: string[];
  workshopId?: string;
  /** GitHub owner/repo holding the mission files */
  repo?: string;
  /** null = repository default branch */
  branch?: string | null;
  limitsPath?: string;
  userPath?: string | null;
  license?: string;
  redistributable?: boolean;
  origin?: 'developer' | 'community';
  note?: string;
  /** For maps without a public source: what was tried and why it failed */
  manual?: { sourceAttempted: string; reason: string };
}

export interface SourceRegistry {
  schema: 1;
  /** owner/repo of this VORTEX deployment (used for the "run update" link) */
  repository: string;
  outdatedBefore: string;
  staleAfterDays: number;
  directory?: { repo: string; path: string };
  ignoreDirectoryMaps?: string[];
  maps: MapSource[];
}

export interface FileHash {
  path: string;
  sha256: string;
}

export interface DefinitionChanges {
  added: string[];
  removed: string[];
}

export interface MapVersion {
  commit: string;
  commitDate: string;
  files: FileHash[];
  verifiedAt: string;
  counts: Record<'categories' | 'tags' | 'usages' | 'values' | 'userUsages' | 'userValues', number>;
  validation: { ok: boolean; warnings: string[] };
  /** Differences from the previous version */
  changes: DefinitionChanges | null;
  /** Only stored when the source license allows redistribution */
  definitions?: MapDefinitions;
}

export type PendingKind = 'files-missing' | 'invalid' | 'awaiting-files' | 'workshop-update';

export interface PendingUpdate {
  kind: PendingKind;
  detectedAt: string;
  commit?: string;
  commitDate?: string;
  workshopUpdated?: string;
  detail: string;
  missingFiles?: string[];
  sourceUrl: string;
}

export interface MapVersionState {
  status: VerificationStatus;
  current: MapVersion | null;
  latestSeen: { commit?: string; commitDate?: string; workshopUpdated?: string; checkedAt: string } | null;
  pending: PendingUpdate | null;
  lastChecked: string;
  /** Previous verified versions, newest first (backups) */
  history: MapVersion[];
}

export interface VersionsFile {
  schema: 1;
  generatedAt: string;
  lastSuccessfulCheck: string;
  maps: Record<string, MapVersionState>;
}

export interface UpdateRun {
  at: string;
  trigger: string;
  ok: boolean;
  checked: number;
  updated: { id: string; from: string | null; to: string; added: number; removed: number }[];
  unchanged: string[];
  failed: { id: string; reason: string }[];
  pending: { id: string; kind: PendingKind; detail: string }[];
  discoveries: string[];
  notes: string[];
}

export interface HistoryFile {
  schema: 1;
  runs: UpdateRun[];
}

export interface MapDatabase {
  sources: SourceRegistry;
  versions: VersionsFile;
  history: HistoryFile;
}

/* ---------------- rules shared by the site and the scripts ---------------- */

export const HISTORY_PER_MAP = 25;
export const RUNS_KEPT = 200;

export function sourceUrl(s: MapSource): string {
  if (s.repo) return `https://github.com/${s.repo}${s.limitsPath ? `/tree/HEAD/${s.limitsPath.split('/').slice(0, -1).join('/')}` : ''}`;
  if (s.workshopId) return `https://steamcommunity.com/sharedfiles/filedetails/?id=${s.workshopId}`;
  return '';
}

export function statusFor(commitDate: string | undefined, outdatedBefore: string): VerificationStatus {
  return commitDate && commitDate < outdatedBefore ? 'outdated' : 'verified';
}

export function countsOf(d: MapDefinitions): MapVersion['counts'] {
  return { categories: d.categories.length, tags: d.tags.length, usages: d.usages.length, values: d.values.length, userUsages: d.userUsages.length, userValues: d.userValues.length };
}

export interface DefinitionCheck {
  ok: boolean;
  errors: string[];
  warnings: string[];
  definitions: MapDefinitions | null;
}

/** Parse + validate the two definition files. Errors block publishing; warnings are recorded. */
export function checkDefinitionFiles(limitsText: string, userText: string | null): DefinitionCheck {
  const errors: string[] = [];
  const warnings: string[] = [];
  const syntax = parseXml(limitsText);
  if (syntax.error) return { ok: false, errors: [`cfglimitsdefinition.xml line ${syntax.error.line}: ${syntax.error.message}`], warnings, definitions: null };
  const limits = parseLimitsDefinition(limitsText);
  if (limits.errors.length) errors.push(...limits.errors.map((e) => `cfglimitsdefinition.xml: ${e}`));
  if (limits.kind !== 'limits') errors.push('cfglimitsdefinition.xml does not have a <lists> root element');
  const defs: MapDefinitions = { categories: limits.categories, tags: limits.tags, usages: limits.usages, values: limits.values, userUsages: [], userValues: [] };
  if (!defs.categories.length && !defs.usages.length && !defs.values.length && !defs.tags.length) errors.push('cfglimitsdefinition.xml defines nothing (no categories, usages, values or tags)');
  for (const sec of ['category', 'tag', 'usage', 'value']) {
    const seen = new Set<string>();
    for (const m of limitsText.matchAll(new RegExp(`<${sec}\\s+name="([^"]+)"`, 'g'))) {
      if (seen.has(m[1])) warnings.push(`duplicate ${sec} "${m[1]}"`);
      seen.add(m[1]);
    }
  }
  if (userText !== null) {
    const us = parseXml(userText);
    if (us.error) errors.push(`cfglimitsdefinitionuser.xml line ${us.error.line}: ${us.error.message}`);
    else {
      const u = parseLimitsDefinition(userText);
      if (u.errors.length) errors.push(...u.errors.map((e) => `cfglimitsdefinitionuser.xml: ${e}`));
      if (u.kind !== 'user') errors.push('cfglimitsdefinitionuser.xml does not have a <user_lists> root element');
      defs.userUsages = u.userUsages;
      defs.userValues = u.userValues;
      for (const g of u.userUsages) for (const m of g.members) if (!defs.usages.includes(m)) warnings.push(`user usage group "${g.name}" references undefined usage "${m}"`);
      for (const g of u.userValues) for (const m of g.members) if (!defs.values.includes(m)) warnings.push(`user value group "${g.name}" references undefined value "${m}"`);
    }
  }
  return { ok: !errors.length, errors, warnings, definitions: errors.length ? null : defs };
}

function flatten(d: MapDefinitions): string[] {
  return [
    ...d.categories.map((x) => `category ${x}`),
    ...d.tags.map((x) => `tag ${x}`),
    ...d.usages.map((x) => `usage ${x}`),
    ...d.values.map((x) => `value ${x}`),
    ...d.userUsages.map((x) => `user usage ${x.name} = ${x.members.join('+')}`),
    ...d.userValues.map((x) => `user value ${x.name} = ${x.members.join('+')}`),
  ];
}

export function diffDefinitions(before: MapDefinitions | null, after: MapDefinitions): DefinitionChanges {
  const a = new Set(before ? flatten(before) : []);
  const b = new Set(flatten(after));
  return { added: [...b].filter((x) => !a.has(x)), removed: [...a].filter((x) => !b.has(x)) };
}

/** Days since an ISO timestamp. */
export function daysSince(iso: string, now = new Date()): number {
  return (now.getTime() - new Date(iso).getTime()) / 86_400_000;
}

export function isStale(db: MapDatabase, now = new Date()): boolean {
  return daysSince(db.versions.lastSuccessfulCheck, now) > (db.sources.staleAfterDays ?? 3);
}

/** Which version a map should use: the published one, or a version pinned on this device. */
export function versionFor(state: MapVersionState | undefined, pinnedCommit?: string): MapVersion | null {
  if (!state) return null;
  if (pinnedCommit && state.current?.commit !== pinnedCommit) return state.history.find((h) => h.commit === pinnedCommit) ?? state.current;
  return state.current;
}

export function isValidDatabase(x: unknown): x is MapDatabase {
  const d = x as MapDatabase;
  return !!d && d.sources?.schema === 1 && Array.isArray(d.sources.maps) && d.versions?.schema === 1 && typeof d.versions.maps === 'object' && d.history?.schema === 1 && Array.isArray(d.history.runs);
}
