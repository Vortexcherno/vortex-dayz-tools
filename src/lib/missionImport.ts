/**
 * Map definition import: finds cfglimitsdefinition(.user).xml inside loose files,
 * whole mission folders, ZIP archives or GitHub repositories, identifies the map,
 * validates the XML and reports duplicates and custom definitions.
 */
import { parseLimitsDefinition, type MapDefinitions, type MapProfile, type UserDefinition } from './profiles';
import { parseXml } from './xml';

export interface VirtualFile {
  /** Path inside the import (folder/zip/repo), forward slashes */
  path: string;
  text: string;
}

export interface ImportCandidate {
  /** Folder that holds the files, e.g. "mpmissions/dayzOffline.deerisle" */
  folder: string;
  missionFolder: string;
  limitsPath?: string;
  userPath?: string;
  definitions: MapDefinitions;
  errors: string[];
  duplicates: string[];
  /** Definitions not present in the reference profile (custom additions). */
  custom: string[];
  /** Definitions in the reference profile that this import does not have. */
  removed: string[];
  matchedId?: string;
  matchConfidence: 'exact' | 'likely' | 'none';
  /** Other economy files found next to it (for information). */
  related: string[];
}

const LIMITS = 'cfglimitsdefinition.xml';
const USER = 'cfglimitsdefinitionuser.xml';
const RELATED = ['types.xml', 'cfgeconomycore.xml', 'mapgroupproto.xml', 'mapgrouppos.xml', 'cfgeventspawns.xml', 'cfgspawnabletypes.xml', 'areaflags.map', 'events.xml'];

export const isRelevantPath = (p: string) => {
  const b = basename(p).toLowerCase();
  return b === LIMITS || b === USER;
};
export const basename = (p: string) => p.split('/').pop() ?? p;
const dirname = (p: string) => (p.includes('/') ? p.slice(0, p.lastIndexOf('/')) : '');

/** "dayzOffline.chernarusplus" -> "chernarusplus", "empty.deerisle" -> "deerisle" */
export function terrainFromFolder(folder: string): string {
  const last = basename(folder);
  const dot = last.lastIndexOf('.');
  return (dot >= 0 ? last.slice(dot + 1) : last).toLowerCase();
}

export function identifyMap(folder: string, profiles: MapProfile[]): { id?: string; confidence: ImportCandidate['matchConfidence'] } {
  const last = basename(folder).toLowerCase();
  const pathLower = folder.toLowerCase().replace(/[^a-z0-9/]/g, '');
  const variantHit = (p: MapProfile) => !!p.variant && pathLower.includes(p.variant.toLowerCase().replace(/[^a-z0-9]/g, ''));
  const exacts = profiles.filter((p) => p.mapId && p.mapId.toLowerCase() === last);
  const exact = exacts.find(variantHit) ?? exacts.find((p) => !p.variant) ?? exacts[0];
  if (exact) return { id: exact.id, confidence: 'exact' };
  const terrain = terrainFromFolder(folder).replace(/[^a-z0-9]/g, '');
  const byTerrain = profiles.filter((p) => p.terrain && (p.terrain === terrain || pathLower.includes(p.terrain)));
  // Prefer the base map (no variant) when the folder name doesn't mention a variant
  const pick = byTerrain.find(variantHit) ?? byTerrain.find((p) => !p.variant) ?? byTerrain[0];
  if (pick) return { id: pick.id, confidence: 'likely' };
  const byName = profiles.find((p) => terrain && p.name.toLowerCase().replace(/[^a-z0-9]/g, '').startsWith(terrain));
  return byName ? { id: byName.id, confidence: 'likely' } : { confidence: 'none' };
}

function flatten(d: MapDefinitions): string[] {
  return [
    ...d.categories.map((x) => `category ${x}`),
    ...d.tags.map((x) => `tag ${x}`),
    ...d.usages.map((x) => `usage ${x}`),
    ...d.values.map((x) => `value ${x}`),
    ...d.userUsages.map((x) => `user usage ${x.name}`),
    ...d.userValues.map((x) => `user value ${x.name}`),
  ];
}

function duplicatesIn(d: MapDefinitions): string[] {
  const out: string[] = [];
  const check = (label: string, arr: string[]) => {
    const seen = new Set<string>();
    for (const x of arr) {
      if (seen.has(x)) out.push(`${label} "${x}"`);
      seen.add(x);
    }
  };
  check('category', d.categories);
  check('tag', d.tags);
  check('usage', d.usages);
  check('value', d.values);
  check('user usage group', d.userUsages.map((u) => u.name));
  check('user value group', d.userValues.map((u) => u.name));
  return out;
}

/** parseLimitsDefinition de-duplicates silently; count raw occurrences too. */
function rawDuplicates(text: string): string[] {
  const out: string[] = [];
  for (const sec of ['category', 'tag', 'usage', 'value']) {
    const seen = new Set<string>();
    const re = new RegExp(`<${sec}\\s+name="([^"]+)"`, 'g');
    let m: RegExpExecArray | null;
    // only top-level lists (cfglimitsdefinition.xml); user file members legitimately repeat
    while ((m = re.exec(text))) {
      if (seen.has(m[1])) out.push(`${sec} "${m[1]}"`);
      seen.add(m[1]);
    }
  }
  return out;
}

function checkUserGroups(groups: UserDefinition[], defined: string[], label: string): string[] {
  const out: string[] = [];
  for (const g of groups) for (const m of g.members) if (!defined.includes(m)) out.push(`user ${label} group "${g.name}" uses "${m}", which is not defined`);
  return out;
}

export function findCandidates(files: VirtualFile[], profiles: MapProfile[], reference?: (id?: string) => MapProfile | undefined): ImportCandidate[] {
  const byDir = new Map<string, { limits?: VirtualFile; user?: VirtualFile; related: string[] }>();
  for (const f of files) {
    const dir = dirname(f.path);
    const b = basename(f.path).toLowerCase();
    const slot = byDir.get(dir) ?? { related: [] };
    if (b === LIMITS) slot.limits = f;
    else if (b === USER) slot.user = f;
    else if (RELATED.includes(b)) slot.related.push(basename(f.path));
    byDir.set(dir, slot);
  }
  const out: ImportCandidate[] = [];
  for (const [dir, slot] of byDir) {
    if (!slot.limits && !slot.user) continue;
    const errors: string[] = [];
    const defs: MapDefinitions = { categories: [], tags: [], usages: [], values: [], userUsages: [], userValues: [] };
    let dupes: string[] = [];
    if (slot.limits) {
      const syntax = parseXml(slot.limits.text);
      if (syntax.error) errors.push(`${basename(slot.limits.path)} line ${syntax.error.line}: ${syntax.error.message}`);
      else {
        const r = parseLimitsDefinition(slot.limits.text);
        errors.push(...r.errors.map((e) => `${basename(slot.limits!.path)}: ${e}`));
        if (r.kind !== 'limits') errors.push(`${basename(slot.limits.path)} is not a limits definition file`);
        Object.assign(defs, { categories: r.categories, tags: r.tags, usages: r.usages, values: r.values });
        dupes = rawDuplicates(slot.limits.text);
      }
    } else errors.push('cfglimitsdefinition.xml is missing from this folder (only the user file was found)');
    if (slot.user) {
      const syntax = parseXml(slot.user.text);
      if (syntax.error) errors.push(`${basename(slot.user.path)} line ${syntax.error.line}: ${syntax.error.message}`);
      else {
        const r = parseLimitsDefinition(slot.user.text);
        errors.push(...r.errors.map((e) => `${basename(slot.user!.path)}: ${e}`));
        defs.userUsages = r.userUsages;
        defs.userValues = r.userValues;
      }
    }
    if (slot.limits && !errors.length) {
      errors.push(...checkUserGroups(defs.userUsages, defs.usages, 'usage'), ...checkUserGroups(defs.userValues, defs.values, 'value'));
    }
    const match = identifyMap(dir || 'root', profiles);
    const ref = reference?.(match.id);
    const mine = new Set(flatten(defs));
    const theirs = ref && !ref.needsImport ? new Set(flatten(ref)) : null;
    out.push({
      folder: dir || '(top level)',
      missionFolder: basename(dir) || '(top level)',
      limitsPath: slot.limits?.path,
      userPath: slot.user?.path,
      definitions: defs,
      errors,
      duplicates: [...new Set([...dupes, ...duplicatesIn(defs)])],
      custom: theirs ? [...mine].filter((x) => !theirs.has(x)) : [],
      removed: theirs ? [...theirs].filter((x) => !mine.has(x)) : [],
      matchedId: match.id,
      matchConfidence: match.confidence,
      related: slot.related,
    });
  }
  return out.sort((a, b) => a.folder.localeCompare(b.folder));
}

/* ---------------- ZIP reading (only the files we need) ---------------- */

export interface ZipLimits {
  maxEntries: number;
  maxFileSize: number;
}

async function inflateRaw(data: Uint8Array, expected: number): Promise<Uint8Array> {
  const ds = new DecompressionStream('deflate-raw');
  const stream = new Blob([data]).stream().pipeThrough(ds);
  const reader = stream.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    total += value.length;
    if (total > expected + 1024) {
      await reader.cancel();
      throw new Error('Archive entry is larger than its header says (possible zip bomb)');
    }
    chunks.push(value);
  }
  const out = new Uint8Array(total);
  let o = 0;
  for (const c of chunks) {
    out.set(c, o);
    o += c.length;
  }
  return out;
}

/** Reads matching text files from a ZIP using the central directory. Nothing else is decompressed. */
export async function readZip(bytes: Uint8Array, want: (path: string) => boolean, limits: ZipLimits = { maxEntries: 200_000, maxFileSize: 64 * 1024 * 1024 }): Promise<VirtualFile[]> {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  let eocd = -1;
  for (let i = bytes.length - 22; i >= Math.max(0, bytes.length - 22 - 65535); i--) {
    if (view.getUint32(i, true) === 0x06054b50) {
      eocd = i;
      break;
    }
  }
  if (eocd < 0) throw new Error('Not a ZIP archive (end of central directory not found)');
  const count = view.getUint16(eocd + 10, true);
  let p = view.getUint32(eocd + 16, true);
  if (count > limits.maxEntries) throw new Error(`ZIP has too many entries (${count})`);
  const dec = new TextDecoder('utf-8');
  const out: VirtualFile[] = [];
  for (let n = 0; n < count; n++) {
    if (p + 46 > bytes.length || view.getUint32(p, true) !== 0x02014b50) throw new Error('ZIP central directory is damaged');
    const method = view.getUint16(p + 10, true);
    const flags = view.getUint16(p + 8, true);
    const csize = view.getUint32(p + 20, true);
    const usize = view.getUint32(p + 24, true);
    const nlen = view.getUint16(p + 28, true);
    const elen = view.getUint16(p + 30, true);
    const clen = view.getUint16(p + 32, true);
    const local = view.getUint32(p + 42, true);
    const name = dec.decode(bytes.subarray(p + 46, p + 46 + nlen)).replace(/\\/g, '/');
    p += 46 + nlen + elen + clen;
    if (name.endsWith('/') || !want(name)) continue;
    if (flags & 1) throw new Error(`${name} is encrypted in the ZIP`);
    if (usize > limits.maxFileSize) throw new Error(`${name} is too large (${usize} bytes)`);
    if (local + 30 > bytes.length || view.getUint32(local, true) !== 0x04034b50) throw new Error(`ZIP entry ${name} is damaged`);
    const start = local + 30 + view.getUint16(local + 26, true) + view.getUint16(local + 28, true);
    const raw = bytes.subarray(start, start + csize);
    let data: Uint8Array;
    if (method === 0) data = raw;
    else if (method === 8) data = await inflateRaw(raw, usize);
    else throw new Error(`${name} uses an unsupported ZIP compression method (${method})`);
    out.push({ path: name, text: dec.decode(data) });
  }
  return out;
}

/* ---------------- GitHub ---------------- */

export interface GithubRef {
  owner: string;
  repo: string;
  ref?: string;
  path?: string;
}

export function parseGithubUrl(url: string): GithubRef | null {
  const m = /github\.com\/([\w.-]+)\/([\w.-]+?)(?:\.git)?(?:\/(?:tree|blob)\/([^/]+)(?:\/(.*))?)?\/?$/i.exec(url.trim());
  if (!m) {
    const short = /^([\w.-]+)\/([\w.-]+)$/.exec(url.trim());
    return short ? { owner: short[1], repo: short[2] } : null;
  }
  return { owner: m[1], repo: m[2], ref: m[3], path: m[4] ? decodeURIComponent(m[4]) : undefined };
}

export interface GithubImport {
  files: VirtualFile[];
  commit: string;
  commitDate?: string;
  repo: string;
}

/** Locates the definition files in a public GitHub repository (runs in the browser, read-only). */
export async function fetchFromGithub(g: GithubRef, onStatus?: (s: string) => void): Promise<GithubImport> {
  const api = (path: string) =>
    fetch(`https://api.github.com/repos/${g.owner}/${g.repo}${path}`, { headers: { Accept: 'application/vnd.github+json' } }).then(async (r) => {
      if (r.status === 403 || r.status === 429) throw new Error('GitHub rate limit reached. Wait a few minutes and try again, or download the repository as a ZIP and import that.');
      if (r.status === 404) throw new Error(`Repository ${g.owner}/${g.repo} (or that branch) was not found or is private.`);
      if (!r.ok) throw new Error(`GitHub returned HTTP ${r.status}`);
      return r.json();
    });
  onStatus?.('Reading repository…');
  const ref = g.ref ?? (await api('')).default_branch;
  const commit = await api(`/commits/${encodeURIComponent(ref)}`);
  const sha: string = commit.sha;
  onStatus?.('Searching for economy files…');
  const tree = await api(`/git/trees/${sha}?recursive=1`);
  const paths: string[] = (tree.tree as { path: string; type: string }[]).filter((t) => t.type === 'blob' && isRelevantPath(t.path) && (!g.path || t.path.startsWith(g.path))).map((t) => t.path);
  if (!paths.length) throw new Error('No cfglimitsdefinition.xml was found in that repository.');
  const files: VirtualFile[] = [];
  for (const p of paths.slice(0, 40)) {
    onStatus?.(`Downloading ${p}`);
    const r = await fetch(`https://raw.githubusercontent.com/${g.owner}/${g.repo}/${sha}/${p.split('/').map(encodeURIComponent).join('/')}`);
    if (!r.ok) throw new Error(`${p}: HTTP ${r.status}`);
    files.push({ path: p, text: await r.text() });
  }
  return { files, commit: sha, commitDate: commit.commit?.committer?.date?.slice(0, 10), repo: `${g.owner}/${g.repo}` };
}

/** Reads files picked from a folder (<input webkitdirectory>) or loose files. */
export async function readPickedFiles(list: File[], onZip?: (name: string) => void): Promise<VirtualFile[]> {
  const out: VirtualFile[] = [];
  for (const f of list) {
    const rel = ((f as File & { webkitRelativePath?: string }).webkitRelativePath || f.name).replace(/\\/g, '/');
    if (/\.zip$/i.test(f.name)) {
      onZip?.(f.name);
      const inner = await readZip(new Uint8Array(await f.arrayBuffer()), isRelevantPath);
      out.push(...inner.map((v) => ({ ...v, path: `${f.name.replace(/\.zip$/i, '')}/${v.path}` })));
    } else if (isRelevantPath(rel)) out.push({ path: rel, text: await f.text() });
    else if (RELATED.includes(basename(rel).toLowerCase())) out.push({ path: rel, text: '' });
  }
  return out;
}
