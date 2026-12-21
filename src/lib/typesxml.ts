import { attr, childElements, escapeAttr, parseXml, serializeElement, textContent, type XElement, type XmlError } from './xml';

export const FLAG_KEYS = ['count_in_cargo', 'count_in_hoarder', 'count_in_map', 'count_in_player', 'crafted', 'deloot'] as const;
export type FlagKey = (typeof FLAG_KEYS)[number];
export type Flags = Record<FlagKey, boolean>;

export const NUMERIC_FIELDS = ['nominal', 'lifetime', 'restock', 'min', 'quantmin', 'quantmax', 'cost'] as const;
export type NumericField = (typeof NUMERIC_FIELDS)[number];

export const FIELD_LABELS: Record<NumericField, string> = {
  nominal: 'Nominal',
  lifetime: 'Lifetime',
  restock: 'Restock',
  min: 'Minimum',
  quantmin: 'Quantity min',
  quantmax: 'Quantity max',
  cost: 'Cost',
};

export const FIELD_HELP: Record<NumericField, string> = {
  nominal: 'Target number of this item the Central Economy tries to keep in the world. 0 = never spawns as loot.',
  lifetime: 'Seconds an untouched item stays in the world before it is cleaned up.',
  restock: 'Seconds the economy waits before respawning after the count drops below min. 0 = respawn as soon as possible.',
  min: 'When the world count drops below this number, the economy starts respawning up to nominal. Should not exceed nominal.',
  quantmin: 'Minimum fill percentage (ammo, liquid, quantity) when spawned. -1 = not applicable / default.',
  quantmax: 'Maximum fill percentage when spawned. -1 = not applicable / default.',
  cost: 'Spawn priority. Vanilla uses 100 for almost everything.',
};

export const FLAG_HELP: Record<FlagKey, string> = {
  count_in_cargo: 'Count items stored inside other containers (backpacks, crates, vehicles) toward nominal.',
  count_in_hoarder: 'Count items stored in hoarder containers (tents, barrels, stashes) toward nominal.',
  count_in_map: 'Count items lying in the world / in buildings toward nominal. Normally 1.',
  count_in_player: 'Count items carried by players toward nominal.',
  crafted: 'Item is crafted rather than spawned; the economy will not spawn it as loot.',
  deloot: 'Dynamic event loot — only spawns at dynamic events (e.g. helicopter crashes), not as regular loot.',
};

export interface TypeEntry {
  uid: string;
  name: string;
  nominal?: number;
  lifetime?: number;
  restock?: number;
  min?: number;
  quantmin?: number;
  quantmax?: number;
  cost?: number;
  /** undefined = the <flags> element is absent */
  flags?: Flags;
  /** Unknown attributes on <flags>, preserved verbatim. */
  flagsExtra?: Record<string, string>;
  category?: string;
  /** "Military" for <usage name="Military"/>, "user:TownVillage" for <usage user="TownVillage"/> */
  usages: string[];
  values: string[];
  tags: string[];
  /** Unknown attributes on <type> (besides name). */
  extraAttrs?: Record<string, string>;
  /** Unknown child elements, re-serialized verbatim at export. */
  extraXml?: string[];
  /** Comments that preceded this <type> in the source file. */
  comments?: string[];
  /** Raw text of numeric fields that were not valid integers (kept so nothing is silently lost). */
  invalid?: Partial<Record<NumericField, string>>;
  sourceFile: string;
  line?: number;
  /** Fingerprint captured at import; used to detect modified entries. */
  baseline?: string;
}

let uidCounter = 0;
export function newUid(): string {
  uidCounter++;
  return `t${Date.now().toString(36)}${uidCounter.toString(36)}${Math.random().toString(36).slice(2, 6)}`;
}

export const USER_PREFIX = 'user:';
export function refLabel(ref: string): string {
  return ref.startsWith(USER_PREFIX) ? `${ref.slice(USER_PREFIX.length)} (user)` : ref;
}

export function fingerprint(e: TypeEntry): string {
  return JSON.stringify([
    e.name,
    NUMERIC_FIELDS.map((f) => e[f] ?? null),
    e.flags ? FLAG_KEYS.map((k) => (e.flags![k] ? 1 : 0)) : null,
    e.flagsExtra ?? null,
    e.category ?? null,
    e.usages,
    e.values,
    e.tags,
    e.extraAttrs ?? null,
    e.extraXml ?? null,
    e.invalid ?? null,
  ]);
}

export function isModified(e: TypeEntry): boolean {
  return e.baseline === undefined || e.baseline !== fingerprint(e);
}

export interface ParseTypesResult {
  entries: TypeEntry[];
  error: XmlError | null;
  rootName?: string;
  /** Structural notes discovered while parsing (unknown elements, invalid numbers ...). */
  notes: { line: number; message: string; name?: string }[];
}

const KNOWN_CHILDREN = new Set([...NUMERIC_FIELDS, 'flags', 'category', 'usage', 'value', 'tag']);

export function parseTypesXml(src: string, sourceFile: string): ParseTypesResult {
  const res = parseXml(src);
  const notes: ParseTypesResult['notes'] = [];
  if (res.error || !res.root) return { entries: [], error: res.error, notes };
  const root = res.root;
  const entries: TypeEntry[] = [];
  let pendingComments: string[] = [];
  for (const node of root.children) {
    if (node.kind === 'comment') {
      pendingComments.push(node.value);
      continue;
    }
    if (node.kind !== 'element') continue;
    if (node.name !== 'type') {
      notes.push({ line: node.line, message: `Unexpected <${node.name}> inside <${root.name}> (ignored)` });
      continue;
    }
    const e = typeFromElement(node, sourceFile, notes);
    if (pendingComments.length) e.comments = pendingComments;
    pendingComments = [];
    e.baseline = fingerprint(e);
    entries.push(e);
  }
  return { entries, error: null, rootName: root.name, notes };
}

function typeFromElement(el: XElement, sourceFile: string, notes: ParseTypesResult['notes']): TypeEntry {
  const name = attr(el, 'name') ?? '';
  const e: TypeEntry = { uid: newUid(), name, usages: [], values: [], tags: [], sourceFile, line: el.line };
  for (const a of el.attrs) {
    if (a.name !== 'name') (e.extraAttrs ??= {})[a.name] = a.value;
  }
  for (const c of childElements(el)) {
    if ((NUMERIC_FIELDS as readonly string[]).includes(c.name)) {
      const f = c.name as NumericField;
      const raw = textContent(c).trim();
      if (/^-?\d+$/.test(raw)) e[f] = parseInt(raw, 10);
      else {
        (e.invalid ??= {})[f] = raw;
        notes.push({ line: c.line, name, message: `<${f}> value "${raw}" is not a whole number` });
      }
    } else if (c.name === 'flags') {
      const flags = {} as Flags;
      for (const k of FLAG_KEYS) flags[k] = attr(c, k) === '1' || attr(c, k) === 'true';
      // Unknown attributes, and known flags with a value other than 0/1, are kept verbatim
      // in flagsExtra so nothing is lost and the validator can report them.
      for (const a of c.attrs) if (!(FLAG_KEYS as readonly string[]).includes(a.name) || !/^[01]$/.test(a.value)) (e.flagsExtra ??= {})[a.name] = a.value;
      e.flags = flags;
    } else if (c.name === 'category') {
      const v = attr(c, 'name');
      if (v !== undefined) {
        if (e.category !== undefined) notes.push({ line: c.line, name, message: `Multiple <category> elements; only the first ("${e.category}") is kept` });
        else e.category = v;
      }
    } else if (c.name === 'usage' || c.name === 'value' || c.name === 'tag') {
      const nm = attr(c, 'name');
      const user = attr(c, 'user');
      const ref = user !== undefined && c.name !== 'tag' ? USER_PREFIX + user : nm;
      if (ref === undefined) {
        (e.extraXml ??= []).push(serializeElement(c, ''));
        continue;
      }
      const arr = c.name === 'usage' ? e.usages : c.name === 'value' ? e.values : e.tags;
      if (!arr.includes(ref)) arr.push(ref);
    } else if (!KNOWN_CHILDREN.has(c.name)) {
      (e.extraXml ??= []).push(serializeElement(c, ''));
    }
  }
  return e;
}

export interface SerializeOptions {
  indent?: string;
  includeComments?: boolean;
}

export function serializeType(e: TypeEntry, opts: SerializeOptions = {}): string {
  const s = opts.indent ?? '    ';
  const i1 = s,
    i2 = s + s;
  const lines: string[] = [];
  if (opts.includeComments !== false && e.comments) for (const c of e.comments) lines.push(`${i1}<!--${c.replace(/--/g, '- -')}-->`);
  const extra = e.extraAttrs ? Object.entries(e.extraAttrs).map(([k, v]) => ` ${k}="${escapeAttr(v)}"`).join('') : '';
  lines.push(`${i1}<type name="${escapeAttr(e.name)}"${extra}>`);
  for (const f of NUMERIC_FIELDS) {
    if (e[f] !== undefined) lines.push(`${i2}<${f}>${e[f]}</${f}>`);
    else if (e.invalid?.[f] !== undefined) lines.push(`${i2}<${f}>${escapeAttr(e.invalid[f]!)}</${f}>`);
  }
  if (e.flags) {
    const parts = FLAG_KEYS.map((k) => `${k}="${e.flagsExtra?.[k] ?? (e.flags![k] ? 1 : 0)}"`);
    if (e.flagsExtra) for (const [k, v] of Object.entries(e.flagsExtra)) if (!(FLAG_KEYS as readonly string[]).includes(k)) parts.push(`${k}="${escapeAttr(v)}"`);
    lines.push(`${i2}<flags ${parts.join(' ')}/>`);
  }
  if (e.category !== undefined) lines.push(`${i2}<category name="${escapeAttr(e.category)}"/>`);
  for (const t of e.tags) lines.push(`${i2}<tag name="${escapeAttr(t)}"/>`);
  for (const u of e.usages)
    lines.push(u.startsWith(USER_PREFIX) ? `${i2}<usage user="${escapeAttr(u.slice(USER_PREFIX.length))}"/>` : `${i2}<usage name="${escapeAttr(u)}"/>`);
  for (const v of e.values)
    lines.push(v.startsWith(USER_PREFIX) ? `${i2}<value user="${escapeAttr(v.slice(USER_PREFIX.length))}"/>` : `${i2}<value name="${escapeAttr(v)}"/>`);
  if (e.extraXml)
    for (const x of e.extraXml)
      lines.push(
        x
          .split('\n')
          .map((l) => i2 + l)
          .join('\n'),
      );
  lines.push(`${i1}</type>`);
  return lines.join('\n');
}

export function serializeTypes(entries: TypeEntry[], opts: SerializeOptions = {}): string {
  const body = entries.map((e) => serializeType(e, opts)).join('\n');
  return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<types>\n${body}${body ? '\n' : ''}</types>\n`;
}

export function cloneEntry(e: TypeEntry): TypeEntry {
  return {
    ...e,
    flags: e.flags ? { ...e.flags } : undefined,
    flagsExtra: e.flagsExtra ? { ...e.flagsExtra } : undefined,
    usages: [...e.usages],
    values: [...e.values],
    tags: [...e.tags],
    extraAttrs: e.extraAttrs ? { ...e.extraAttrs } : undefined,
    extraXml: e.extraXml ? [...e.extraXml] : undefined,
    comments: e.comments ? [...e.comments] : undefined,
    invalid: e.invalid ? { ...e.invalid } : undefined,
  };
}

/** Sanitize a filename for download: strip path separators and unsafe characters. */
export function safeFilename(name: string, fallback = 'file'): string {
  const cleaned = name
    .replace(/[\\/]+/g, '_')
    .replace(/[^\w.\- ]+/g, '_')
    .replace(/^\.+/, '')
    .trim()
    .slice(0, 120);
  return cleaned || fallback;
}
