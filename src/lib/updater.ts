/**
 * Map update engine used by scripts/update-maps.ts (GitHub Actions).
 * All network access goes through the injected UpdateIO so the exact same logic
 * is unit-tested with mocked sources.
 *
 * Guarantees:
 *  - Nothing is published unless the new files parse and validate.
 *  - The last verified version is kept whenever anything fails (pending/failed is recorded instead).
 *  - Every replaced version is kept in history (backup) and can be rolled back.
 *  - Only the published database is changed; users' own imported profiles live in their browsers.
 */
import {
  HISTORY_PER_MAP,
  RUNS_KEPT,
  checkDefinitionFiles,
  countsOf,
  diffDefinitions,
  sourceUrl,
  statusFor,
  type MapDatabase,
  type MapSource,
  type MapVersion,
  type MapVersionState,
  type PendingUpdate,
  type UpdateRun,
} from './mapdb';
import type { MapDefinitions } from './limits';

export interface LatestCommit {
  sha: string;
  date: string;
}

export interface UpdateIO {
  /** Latest commit touching `path` in owner/repo (default branch when branch is null). null if the repo/path is gone. */
  latestCommit(repo: string, path: string, branch: string | null): Promise<LatestCommit | null>;
  /** Raw file text at a commit; null when the file does not exist. */
  rawFile(repo: string, commit: string, path: string): Promise<string | null>;
  /** Workshop "time_updated" (ISO) per published file id; may return {} when unavailable. */
  workshopUpdated(ids: string[]): Promise<Record<string, string>>;
  /** Community map directory markdown; null when unavailable. */
  directory?(repo: string, path: string): Promise<string | null>;
  sha256(text: string): Promise<string>;
  now(): Date;
  log?(msg: string): void;
}

export interface UpdateOptions {
  trigger: string;
  /** Only check these map ids */
  only?: string[];
  /** "id@commit": make that history version current again */
  rollback?: string;
}

export interface UpdateResult {
  db: MapDatabase;
  run: UpdateRun;
  /** true when any published definitions changed (update or rollback) */
  definitionsChanged: boolean;
}

const clone = <T>(x: T): T => JSON.parse(JSON.stringify(x)) as T;

async function definitionsAt(io: UpdateIO, s: MapSource, v: MapVersion): Promise<MapDefinitions | null> {
  if (v.definitions) return v.definitions;
  if (!s.repo || !s.limitsPath) return null;
  const limits = await io.rawFile(s.repo, v.commit, s.limitsPath);
  if (limits === null) return null;
  const user = s.userPath ? await io.rawFile(s.repo, v.commit, s.userPath) : null;
  return checkDefinitionFiles(limits, user).definitions;
}

function pushHistory(state: MapVersionState, v: MapVersion) {
  state.history = [v, ...state.history.filter((h) => h.commit !== v.commit)].slice(0, HISTORY_PER_MAP);
}

export async function runUpdate(input: MapDatabase, io: UpdateIO, opts: UpdateOptions): Promise<UpdateResult> {
  const db = clone(input);
  const nowIso = io.now().toISOString();
  const run: UpdateRun = { at: nowIso, trigger: opts.trigger, ok: true, checked: 0, updated: [], unchanged: [], failed: [], pending: [], discoveries: [], notes: [] };
  let definitionsChanged = false;
  const log = (m: string) => io.log?.(m);

  /* ---------- rollback ---------- */
  if (opts.rollback) {
    const [id, commit] = opts.rollback.split('@');
    const state = db.versions.maps[id];
    const target = state?.history.find((h) => h.commit.startsWith(commit));
    if (!state || !target || !commit) {
      run.ok = false;
      run.failed.push({ id: id || '?', reason: `Rollback target ${opts.rollback} not found in history` });
    } else {
      if (state.current) pushHistory(state, state.current);
      state.history = state.history.filter((h) => h.commit !== target.commit);
      state.current = { ...target };
      state.status = statusFor(target.commitDate, db.sources.outdatedBefore);
      state.pending = null;
      run.updated.push({ id, from: input.versions.maps[id].current?.commit ?? null, to: target.commit, added: 0, removed: 0 });
      run.notes.push(`Rolled back ${id} to ${target.commit.slice(0, 12)} (${target.commitDate}).`);
      definitionsChanged = true;
    }
    finish();
    return { db, run, definitionsChanged };
  }

  /* ---------- Workshop timestamps (best effort) ---------- */
  const wsIds = [...new Set(db.sources.maps.map((m) => m.workshopId).filter(Boolean) as string[])];
  let workshop: Record<string, string> = {};
  try {
    workshop = wsIds.length ? await io.workshopUpdated(wsIds) : {};
  } catch (e) {
    run.notes.push(`Steam Workshop check unavailable: ${(e as Error).message}`);
  }

  for (const s of db.sources.maps) {
    if (opts.only?.length && !opts.only.includes(s.id)) continue;
    run.checked++;
    const state: MapVersionState = (db.versions.maps[s.id] ??= { status: 'unverified', current: null, latestSeen: null, pending: null, lastChecked: nowIso, history: [] });
    state.lastChecked = nowIso;
    const ws = s.workshopId ? workshop[s.workshopId] : undefined;
    const prevWs = state.latestSeen?.workshopUpdated;
    const setPending = (p: Omit<PendingUpdate, 'detectedAt' | 'sourceUrl'>) => {
      state.pending = { ...p, detectedAt: state.pending?.kind === p.kind && state.pending.commit === p.commit ? state.pending.detectedAt : nowIso, sourceUrl: sourceUrl(s) };
      run.pending.push({ id: s.id, kind: p.kind, detail: p.detail });
    };

    try {
      /* Maps without a public repository: only Workshop activity can be watched. */
      if (!s.repo || !s.limitsPath) {
        state.latestSeen = { ...(state.latestSeen ?? {}), workshopUpdated: ws ?? prevWs, checkedAt: nowIso };
        if (ws && prevWs && ws > prevWs)
          setPending({ kind: 'workshop-update', workshopUpdated: ws, detail: `${s.name} was updated on the Steam Workshop (${ws.slice(0, 10)}), but its mission files are not publicly available. Import cfglimitsdefinition.xml from the updated mission.`, missingFiles: ['cfglimitsdefinition.xml', 'cfglimitsdefinitionuser.xml (if present)'] });
        else if (state.pending?.kind === 'workshop-update') run.pending.push({ id: s.id, kind: state.pending.kind, detail: state.pending.detail });
        if (!state.current) state.status = 'missing';
        continue;
      }

      const dir = s.limitsPath.split('/').slice(0, -1).join('/');
      const latest = await io.latestCommit(s.repo, dir || s.limitsPath, s.branch ?? null);
      if (!latest) {
        setPending({ kind: 'files-missing', detail: `The mission folder "${dir}" could not be found in ${s.repo}. The repository may have been moved, renamed or made private. The last verified version is kept.`, missingFiles: [s.limitsPath, ...(s.userPath ? [s.userPath] : [])] });
        run.failed.push({ id: s.id, reason: `Source folder not found in ${s.repo}` });
        continue;
      }
      state.latestSeen = { commit: latest.sha, commitDate: latest.date, workshopUpdated: ws ?? prevWs, checkedAt: nowIso };

      if (state.current && latest.sha === state.current.commit) {
        run.unchanged.push(s.id);
        // Map updated on Workshop well after the mission files last changed: files may be pending.
        if (ws && ws.slice(0, 10) > state.current.commitDate && (!prevWs || ws > prevWs))
          setPending({ kind: 'awaiting-files', workshopUpdated: ws, detail: `The ${s.name} Workshop item was updated ${ws.slice(0, 10)}, after the mission files were last changed (${state.current.commitDate}). If the update changed the economy, the new files have not been published yet. The last verified version is kept.`, missingFiles: [s.limitsPath] });
        else if (state.pending?.kind === 'awaiting-files') run.pending.push({ id: s.id, kind: 'awaiting-files', detail: state.pending.detail });
        else state.pending = null;
        continue;
      }

      log(`${s.id}: new commit ${latest.sha.slice(0, 12)}`);
      const limits = await io.rawFile(s.repo, latest.sha, s.limitsPath);
      const user = s.userPath ? await io.rawFile(s.repo, latest.sha, s.userPath) : null;
      if (limits === null) {
        setPending({ kind: 'files-missing', commit: latest.sha, commitDate: latest.date, detail: `${s.limitsPath} no longer exists at commit ${latest.sha.slice(0, 12)}. The last verified version is kept.`, missingFiles: [s.limitsPath] });
        run.failed.push({ id: s.id, reason: `${s.limitsPath} missing at ${latest.sha.slice(0, 12)}` });
        continue;
      }
      const files = [{ path: s.limitsPath, sha256: await io.sha256(limits) }];
      if (s.userPath && user !== null) files.push({ path: s.userPath, sha256: await io.sha256(user) });
      const warningsExtra = s.userPath && user === null ? [`${s.userPath} is no longer present`] : [];

      // Same file contents at a newer commit: definitions unchanged, just advance the revision.
      const sameFiles = state.current && files.length === state.current.files.length && files.every((f, i) => f.sha256 === state.current!.files[i]?.sha256);
      if (sameFiles && state.current) {
        state.current = { ...state.current, commit: latest.sha, commitDate: latest.date, verifiedAt: nowIso };
        state.status = statusFor(latest.date, db.sources.outdatedBefore);
        state.pending = null;
        run.unchanged.push(s.id);
        run.notes.push(`${s.id}: new commit ${latest.sha.slice(0, 12)}, economy files unchanged.`);
        continue;
      }

      const check = checkDefinitionFiles(limits, s.userPath ? user : null);
      if (!check.ok || !check.definitions) {
        setPending({ kind: 'invalid', commit: latest.sha, commitDate: latest.date, detail: `The updated files at ${latest.sha.slice(0, 12)} failed validation: ${check.errors.join('; ')}. The last verified version is kept and nothing was published.` });
        run.failed.push({ id: s.id, reason: check.errors.join('; ') });
        continue;
      }

      // Compatibility test: every definition must be accepted by the types.xml validator.
      const compat = await compatibilityTest(check.definitions);
      if (compat.length) {
        setPending({ kind: 'invalid', commit: latest.sha, commitDate: latest.date, detail: `Compatibility test failed: ${compat.join('; ')}` });
        run.failed.push({ id: s.id, reason: `Compatibility test failed: ${compat.join('; ')}` });
        continue;
      }

      const before = state.current ? await definitionsAt(io, s, state.current) : null;
      const changes = diffDefinitions(before, check.definitions);
      const next: MapVersion = {
        commit: latest.sha,
        commitDate: latest.date,
        files,
        verifiedAt: nowIso,
        counts: countsOf(check.definitions),
        validation: { ok: true, warnings: [...check.warnings, ...warningsExtra] },
        changes: state.current ? changes : null,
        ...(s.redistributable ? { definitions: check.definitions } : {}),
      };
      const from = state.current?.commit ?? null;
      if (state.current) pushHistory(state, state.current);
      state.current = next;
      state.status = statusFor(latest.date, db.sources.outdatedBefore);
      state.pending = null;
      run.updated.push({ id: s.id, from, to: latest.sha, added: changes.added.length, removed: changes.removed.length });
      definitionsChanged = true;
    } catch (e) {
      run.failed.push({ id: s.id, reason: (e as Error).message });
      log(`${s.id}: ${(e as Error).message}`);
    }
  }

  /* ---------- community directory: report maps/sources we do not track ---------- */
  if (db.sources.directory && io.directory && !opts.only?.length) {
    try {
      const md = await io.directory(db.sources.directory.repo, db.sources.directory.path);
      if (md) run.discoveries.push(...directoryDiscoveries(md, db));
    } catch (e) {
      run.notes.push(`Community directory unavailable: ${(e as Error).message}`);
    }
  }

  finish();
  return { db, run, definitionsChanged };

  function finish() {
    run.ok = run.failed.length === 0;
    db.versions.generatedAt = nowIso;
    if (run.failed.length < Math.max(1, run.checked)) db.versions.lastSuccessfulCheck = nowIso;
    db.history.runs = [run, ...db.history.runs].slice(0, RUNS_KEPT);
  }
}

const norm = (s: string) => s.toLowerCase().replace(/[^a-z0-9]/g, '');

/** Maps or source repositories listed in the community directory that the registry does not track. */
export function directoryDiscoveries(md: string, db: MapDatabase): string[] {
  const out: string[] = [];
  const known = new Set<string>();
  for (const m of db.sources.maps) {
    known.add(norm(m.name.replace(/\(.*\)/, '')));
    known.add(norm(m.terrain));
    for (const a of m.aliases ?? []) known.add(norm(a));
  }
  for (const n of db.sources.ignoreDirectoryMaps ?? []) known.add(norm(n));
  const repos = new Set(db.sources.maps.map((m) => m.repo?.toLowerCase()).filter(Boolean));
  for (const sec of md.split(/\n### /).slice(1)) {
    const title = /^\[([^\]]+)\]/.exec(sec)?.[1] ?? sec.split('\n')[0];
    if (!known.has(norm(title))) out.push(`Map "${title}" is listed in the community directory but not tracked.`);
    for (const m of sec.matchAll(/github\.com\/([\w.-]+\/[\w.-]+?)(?:\.git|\/archive|\/|\)|\s)/g)) {
      const repo = m[1].toLowerCase();
      if (!repos.has(repo) && !/godbleak\/serverz/.test(repo)) out.push(`The directory links ${m[1]} for "${title}", which is not a registered source. Review it before adding.`);
    }
  }
  return [...new Set(out)];
}

/** Builds a types entry using every definition and checks the validator accepts it. */
async function compatibilityTest(d: MapDefinitions): Promise<string[]> {
  const { validateEntries } = await import('./validate');
  const { USER_PREFIX } = await import('./typesxml');
  const profile = {
    id: 'compat',
    name: 'compat',
    mapId: '',
    builtin: true,
    status: 'verified' as const,
    source: '',
    version: '',
    ...d,
  };
  const entry = {
    uid: 'compat',
    name: 'CompatibilityTest',
    nominal: 1,
    lifetime: 1,
    restock: 0,
    min: 0,
    quantmin: -1,
    quantmax: -1,
    cost: 100,
    flags: { count_in_cargo: false, count_in_hoarder: false, count_in_map: true, count_in_player: false, crafted: false, deloot: false },
    category: d.categories[0],
    usages: [...d.usages, ...d.userUsages.map((u) => USER_PREFIX + u.name)],
    values: [...d.values, ...d.userValues.map((u) => USER_PREFIX + u.name)],
    tags: [...d.tags],
    sourceFile: 'compat',
  };
  const r = validateEntries([entry], profile);
  return r.issues.filter((i) => i.code === 'ref').map((i) => i.message);
}
