import { useMemo } from 'react';
import { create } from 'zustand';
import type { AnalysisResult, ClassItem, ItemCategory } from '../lib/analyzer';
import { BUNDLED_DB, fetchRemoteDefinitions, profilesFromDb, withDefinitions, type MapDefinitions, type MapProfile } from '../lib/profiles';
import { isValidDatabase, type MapDatabase } from '../lib/mapdb';
import { BUILTIN_PRESETS, type EconomyPreset } from '../lib/presets';
import type { TypeEntry } from '../lib/typesxml';
import { idbGet, idbSet, lsGet, lsSet } from '../lib/storage';

export interface Settings {
  theme: 'dark' | 'light';
  maxPboMB: number;
  maxXmlMB: number;
  autosave: boolean;
  sidebarCollapsed: boolean;
}

export interface SourceFile {
  name: string;
  text: string;
  importedAt: number;
  entryCount: number;
}

export interface Toast {
  id: number;
  kind: 'ok' | 'error' | 'info';
  text: string;
}

export interface GeneratorItem {
  name: string;
  category?: ItemCategory;
}

export interface RecentProject {
  id: string;
  name: string;
  savedAt: number;
  entries: number;
  files: string[];
}

interface WorkspaceSnapshot {
  entries: TypeEntry[];
}

const HISTORY_LIMIT = 60;

interface AppState {
  settings: Settings;
  setSettings: (s: Partial<Settings>) => void;

  toasts: Toast[];
  toast: (kind: Toast['kind'], text: string) => void;
  dismissToast: (id: number) => void;

  /* Map profiles */
  customProfiles: MapProfile[];
  activeProfileId: string;
  setActiveProfile: (id: string) => void;
  saveProfile: (p: MapProfile) => void;
  deleteProfile: (id: string) => void;

  /** Definitions loaded from each map's pinned source commit (license-restricted maps). */
  /** Map database in use: the one bundled with the site, or a newer copy refreshed on this device. */
  mapDb: MapDatabase;
  mapDbOrigin: 'bundled' | 'refreshed';
  mapDbFetchedAt: string | null;
  refreshMapDb: () => Promise<{ ok: boolean; message: string }>;
  /** Older map versions chosen on this device: map id -> commit */
  pins: Record<string, string>;
  setPin: (id: string, commit: string | null) => void;
  remoteDefs: Record<string, MapDefinitions>;
  remoteState: Record<string, { loading?: boolean; error?: string }>;
  loadRemote: (id: string) => Promise<void>;

  /* Presets */
  customPresets: EconomyPreset[];
  savePreset: (p: EconomyPreset) => void;
  deletePreset: (id: string) => void;

  /* PBO analysis */
  analysis: AnalysisResult | null;
  classItems: ClassItem[];
  classSelection: Set<string>;
  setAnalysis: (a: AnalysisResult | null, append?: boolean) => void;
  setClassSelection: (s: Set<string>) => void;
  setClassCategory: (ids: string[], cat: ItemCategory) => void;
  removeClassItems: (ids: string[]) => void;

  /* Generator queue */
  generatorItems: GeneratorItem[];
  setGeneratorItems: (items: GeneratorItem[]) => void;
  generatedCount: number;
  bumpGenerated: (n: number) => void;

  /* Adjust types workspace */
  entries: TypeEntry[];
  sources: SourceFile[];
  selection: Set<string>;
  past: WorkspaceSnapshot[];
  future: WorkspaceSnapshot[];
  focusUid: string | null;
  projectName: string;
  setProjectName: (n: string) => void;
  commit: (entries: TypeEntry[], label?: string) => void;
  undo: () => void;
  redo: () => void;
  addSource: (s: SourceFile) => void;
  removeSource: (name: string) => void;
  setSelection: (s: Set<string>) => void;
  setFocus: (uid: string | null) => void;
  resetWorkspace: () => void;

  lastValidation: { critical: number; warning: number; info: number; at: number } | null;
  setLastValidation: (v: AppState['lastValidation']) => void;

  recent: RecentProject[];
  setRecent: (r: RecentProject[]) => void;
}

function storedTheme(): 'dark' | 'light' {
  try {
    return localStorage.getItem('vortex.theme') === 'light' ? 'light' : 'dark';
  } catch {
    return 'dark';
  }
}

const defaultSettings: Settings = { theme: storedTheme(), maxPboMB: 1024, maxXmlMB: 50, autosave: true, sidebarCollapsed: false };

export const useApp = create<AppState>((set, get) => ({
  settings: { ...defaultSettings, ...lsGet<Partial<Settings>>('vortex.settings', {}), theme: storedTheme() },
  setSettings: (s) => {
    const next = { ...get().settings, ...s };
    lsSet('vortex.settings', next);
    if (s.theme) {
      try {
        localStorage.setItem('vortex.theme', s.theme);
      } catch {
        /* ignore */
      }
      document.documentElement.dataset.theme = s.theme;
    }
    set({ settings: next });
  },

  toasts: [],
  toast: (kind, text) => {
    const id = Date.now() + Math.random();
    set({ toasts: [...get().toasts, { id, kind, text }] });
    setTimeout(() => get().dismissToast(id), kind === 'error' ? 7000 : 3500);
  },
  dismissToast: (id) => set({ toasts: get().toasts.filter((t) => t.id !== id) }),

  customProfiles: lsGet<MapProfile[]>('vortex.profiles', []),
  activeProfileId: lsGet<string>('vortex.activeProfile', 'chernarusplus'),
  setActiveProfile: (id) => {
    lsSet('vortex.activeProfile', id);
    set({ activeProfileId: id });
  },
  saveProfile: (p) => {
    const list = get().customProfiles.filter((x) => x.id !== p.id);
    const next = [...list, { ...p, builtin: false }];
    lsSet('vortex.profiles', next);
    set({ customProfiles: next });
  },
  deleteProfile: (id) => {
    const next = get().customProfiles.filter((x) => x.id !== id);
    lsSet('vortex.profiles', next);
    set({ customProfiles: next, activeProfileId: get().activeProfileId === id ? 'chernarusplus' : get().activeProfileId });
  },

  ...initialDb(),
  refreshMapDb: async () => {
    try {
      const base = (import.meta.env.BASE_URL || './').replace(/\/?$/, '/');
      const load = async (f: string) => {
        const r = await fetch(`${base}data/${f}?t=${Date.now()}`, { cache: 'no-store' });
        if (!r.ok) throw new Error(`${f}: HTTP ${r.status}`);
        return r.json();
      };
      const db = { sources: await load('map-sources.json'), versions: await load('map-versions.json'), history: await load('update-history.json') };
      if (!isValidDatabase(db)) throw new Error('the published map database is not in the expected format');
      const cur = get().mapDb;
      const fetchedAt = new Date().toISOString();
      if (db.versions.generatedAt < cur.versions.generatedAt) return { ok: true, message: 'Your copy is already newer than the published one.' };
      lsSet('vortex.mapdb', db);
      set({ mapDb: db, mapDbOrigin: 'refreshed', mapDbFetchedAt: fetchedAt });
      return { ok: true, message: db.versions.generatedAt === cur.versions.generatedAt ? 'Already up to date.' : `Updated to the map database from ${db.versions.generatedAt.slice(0, 16).replace('T', ' ')} UTC.` };
    } catch (e) {
      return { ok: false, message: `Could not refresh the map database: ${(e as Error).message}` };
    }
  },
  pins: lsGet<Record<string, string>>('vortex.mappins', {}),
  setPin: (id, commit) => {
    const next = { ...get().pins };
    if (commit) next[id] = commit;
    else delete next[id];
    lsSet('vortex.mappins', next);
    set({ pins: next });
  },
  remoteDefs: lsGet<Record<string, MapDefinitions>>('vortex.mapcache', {}),
  remoteState: {},
  loadRemote: async (id) => {
    const p = profilesFromDb(get().mapDb, get().pins).find((x) => x.id === id);
    if (!p?.remote || !p.needsImport || get().remoteDefs[cacheKey(p)] || get().remoteState[id]?.loading) return;
    set({ remoteState: { ...get().remoteState, [id]: { loading: true } } });
    try {
      const defs = await fetchRemoteDefinitions(p.remote);
      const next = { ...get().remoteDefs, [cacheKey(p)]: defs };
      lsSet('vortex.mapcache', next);
      set({ remoteDefs: next, remoteState: { ...get().remoteState, [id]: {} } });
    } catch (e) {
      set({ remoteState: { ...get().remoteState, [id]: { error: `Could not load ${p.name} definitions from ${p.remote.repo}: ${(e as Error).message}` } } });
    }
  },

  customPresets: lsGet<EconomyPreset[]>('vortex.presets', []),
  savePreset: (p) => {
    const list = get().customPresets.filter((x) => x.id !== p.id);
    const next = [...list, { ...p, builtin: false }];
    lsSet('vortex.presets', next);
    set({ customPresets: next });
  },
  deletePreset: (id) => {
    const next = get().customPresets.filter((x) => x.id !== id);
    lsSet('vortex.presets', next);
    set({ customPresets: next });
  },

  analysis: null,
  classItems: [],
  classSelection: new Set(),
  setAnalysis: (a, append) => {
    if (!a) return set({ analysis: null, classItems: [], classSelection: new Set() });
    if (append && get().analysis) {
      const prev = get().analysis!;
      set({
        analysis: { reports: [...prev.reports, ...a.reports], items: [...prev.items, ...a.items], stats: a.stats },
        classItems: [...get().classItems, ...a.items],
      });
    } else set({ analysis: a, classItems: a.items, classSelection: new Set() });
  },
  setClassSelection: (s) => set({ classSelection: s }),
  setClassCategory: (ids, cat) => {
    const idSet = new Set(ids);
    set({ classItems: get().classItems.map((i) => (idSet.has(i.id) ? { ...i, category: cat, manualCategory: true } : i)) });
  },
  removeClassItems: (ids) => {
    const idSet = new Set(ids);
    const sel = new Set([...get().classSelection].filter((x) => !idSet.has(x)));
    set({ classItems: get().classItems.filter((i) => !idSet.has(i.id)), classSelection: sel });
  },

  generatorItems: [],
  setGeneratorItems: (items) => set({ generatorItems: items }),
  generatedCount: lsGet<number>('vortex.generatedCount', 0),
  bumpGenerated: (n) => {
    const v = get().generatedCount + n;
    lsSet('vortex.generatedCount', v);
    set({ generatedCount: v });
  },

  entries: [],
  sources: [],
  selection: new Set(),
  past: [],
  future: [],
  focusUid: null,
  projectName: 'Untitled project',
  setProjectName: (n) => {
    set({ projectName: n });
    scheduleAutosave();
  },
  commit: (entries) => {
    const past = [...get().past, { entries: get().entries }].slice(-HISTORY_LIMIT);
    const alive = new Set(entries.map((e) => e.uid));
    const selection = new Set([...get().selection].filter((u) => alive.has(u)));
    set({ entries, past, future: [], selection });
    scheduleAutosave();
  },
  undo: () => {
    const past = get().past;
    if (!past.length) return;
    const prev = past[past.length - 1];
    set({ entries: prev.entries, past: past.slice(0, -1), future: [{ entries: get().entries }, ...get().future] });
    scheduleAutosave();
  },
  redo: () => {
    const [next, ...rest] = get().future;
    if (!next) return;
    set({ entries: next.entries, future: rest, past: [...get().past, { entries: get().entries }] });
    scheduleAutosave();
  },
  addSource: (s) => {
    set({ sources: [...get().sources.filter((x) => x.name !== s.name), s] });
    scheduleAutosave();
  },
  removeSource: (name) => {
    set({ sources: get().sources.filter((x) => x.name !== name) });
    scheduleAutosave();
  },
  setSelection: (s) => set({ selection: s }),
  setFocus: (uid) => set({ focusUid: uid }),
  resetWorkspace: () => {
    set({ entries: [], sources: [], selection: new Set(), past: [], future: [], focusUid: null, projectName: 'Untitled project' });
    scheduleAutosave();
  },

  lastValidation: null,
  setLastValidation: (v) => set({ lastValidation: v }),

  recent: [],
  setRecent: (r) => set({ recent: r }),
}));

function initialDb(): { mapDb: MapDatabase; mapDbOrigin: 'bundled' | 'refreshed'; mapDbFetchedAt: string | null } {
  const saved = lsGet<unknown>('vortex.mapdb', null);
  if (isValidDatabase(saved) && saved.versions.generatedAt > BUNDLED_DB.versions.generatedAt) return { mapDb: saved, mapDbOrigin: 'refreshed', mapDbFetchedAt: null };
  return { mapDb: BUNDLED_DB, mapDbOrigin: 'bundled', mapDbFetchedAt: null };
}

let profileCache: { db: MapDatabase; pins: Record<string, string>; list: MapProfile[] } | null = null;
/** Profiles are rebuilt only when the database or the device pins change (stable object identity). */
function cachedProfiles(db: MapDatabase, pins: Record<string, string>): MapProfile[] {
  if (!profileCache || profileCache.db !== db || profileCache.pins !== pins) profileCache = { db, pins, list: profilesFromDb(db, pins) };
  return profileCache.list;
}

const cacheKey = (p: MapProfile) => `${p.id}@${p.remote?.commit ?? ''}`;

export function useActiveProfile(): MapProfile {
  const customProfiles = useApp((s) => s.customProfiles);
  const activeProfileId = useApp((s) => s.activeProfileId);
  const remoteDefs = useApp((s) => s.remoteDefs);
  const mapDb = useApp((s) => s.mapDb);
  const pins = useApp((s) => s.pins);
  return useMemo(() => {
    const all = allProfiles(customProfiles, remoteDefs);
    return all.find((p) => p.id === activeProfileId) ?? all.find((p) => p.id === `custom-${activeProfileId}`) ?? all[0];
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [customProfiles, activeProfileId, remoteDefs, mapDb, pins]);
}
/**
 * Built-in maps plus custom ones. A custom profile saved as "custom-<id>" (a server
 * owner's import) replaces that built-in map in place. Built-in maps whose definitions
 * are loaded from their source get them merged in once loaded.
 */
export function allProfiles(custom: MapProfile[], remoteDefs: Record<string, MapDefinitions> = useApp.getState().remoteDefs): MapProfile[] {
  const st = useApp.getState();
  const BUILTIN_PROFILES = cachedProfiles(st.mapDb, st.pins);
  const byId = new Map(custom.map((c) => [c.id, c]));
  const merged = BUILTIN_PROFILES.map((b) => {
    const o = byId.get(`custom-${b.id}`);
    if (o) return { ...o, group: b.group, status: 'user-imported' as const };
    const d = b.remote ? remoteDefs[cacheKey(b)] : undefined;
    return d ? withDefinitions(b, d) : b;
  });
  const used = new Set(BUILTIN_PROFILES.map((b) => `custom-${b.id}`));
  return [...merged, ...custom.filter((c) => !used.has(c.id)).map((c) => ({ ...c, group: 'Custom' as const, status: c.status ?? ('user-imported' as const) }))];
}
export function allPresets(custom: EconomyPreset[]): EconomyPreset[] {
  return [...BUILTIN_PRESETS, ...custom];
}

/* ---------- Autosave & recovery (IndexedDB) ---------- */

interface SavedWorkspace {
  name: string;
  entries: TypeEntry[];
  sources: SourceFile[];
  savedAt: number;
}

let autosaveTimer: ReturnType<typeof setTimeout> | null = null;
function scheduleAutosave() {
  if (autosaveTimer) clearTimeout(autosaveTimer);
  autosaveTimer = setTimeout(async () => {
    const s = useApp.getState();
    if (!s.settings.autosave) return;
    const data: SavedWorkspace = { name: s.projectName, entries: s.entries, sources: s.sources, savedAt: Date.now() };
    await idbSet('autosave', data);
  }, 800);
}

export async function loadAutosave(): Promise<SavedWorkspace | undefined> {
  return idbGet<SavedWorkspace>('autosave');
}

export function restoreWorkspace(w: SavedWorkspace) {
  useApp.setState({ entries: w.entries, sources: w.sources, projectName: w.name, past: [], future: [], selection: new Set() });
}

export async function refreshRecent() {
  const list = (await idbGet<RecentProject[]>('recent')) ?? [];
  useApp.getState().setRecent(list);
}

export async function saveProject() {
  const s = useApp.getState();
  const id = s.projectName.toLowerCase().replace(/[^a-z0-9]+/g, '-') || 'project';
  const data: SavedWorkspace = { name: s.projectName, entries: s.entries, sources: s.sources, savedAt: Date.now() };
  const ok = await idbSet(`project:${id}`, data);
  if (!ok) return false;
  const list = ((await idbGet<RecentProject[]>('recent')) ?? []).filter((r) => r.id !== id);
  list.unshift({ id, name: s.projectName, savedAt: data.savedAt, entries: s.entries.length, files: s.sources.map((x) => x.name) });
  await idbSet('recent', list.slice(0, 20));
  await refreshRecent();
  return true;
}

export async function openProject(id: string) {
  const w = await idbGet<SavedWorkspace>(`project:${id}`);
  if (w) restoreWorkspace(w);
  return !!w;
}

export async function deleteProject(id: string) {
  const list = ((await idbGet<RecentProject[]>('recent')) ?? []).filter((r) => r.id !== id);
  await idbSet('recent', list);
  await idbSet(`project:${id}`, null);
  await refreshRecent();
}
