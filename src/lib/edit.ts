import { FLAG_KEYS, NUMERIC_FIELDS, cloneEntry, fingerprint, type FlagKey, type NumericField, type TypeEntry } from './typesxml';

export type NumOp =
  | { mode: 'unchanged' }
  | { mode: 'set'; value: number }
  | { mode: 'add'; value: number }
  | { mode: 'subtract'; value: number }
  | { mode: 'percent'; value: number };

export type ListOp = { mode: 'unchanged' } | { mode: 'add' | 'remove' | 'replace'; items: string[] };
export type FlagOp = 'unchanged' | 'on' | 'off';
export type CategoryOp = { mode: 'unchanged' } | { mode: 'set'; value: string } | { mode: 'clear' };

export interface BulkEdit {
  numeric: Record<NumericField, NumOp>;
  flags: Record<FlagKey, FlagOp>;
  category: CategoryOp;
  usages: ListOp;
  values: ListOp;
  tags: ListOp;
}

export function emptyBulkEdit(): BulkEdit {
  return {
    numeric: Object.fromEntries(NUMERIC_FIELDS.map((f) => [f, { mode: 'unchanged' }])) as Record<NumericField, NumOp>,
    flags: Object.fromEntries(FLAG_KEYS.map((k) => [k, 'unchanged'])) as Record<FlagKey, FlagOp>,
    category: { mode: 'unchanged' },
    usages: { mode: 'unchanged' },
    values: { mode: 'unchanged' },
    tags: { mode: 'unchanged' },
  };
}

export function bulkEditIsEmpty(b: BulkEdit): boolean {
  return (
    NUMERIC_FIELDS.every((f) => b.numeric[f].mode === 'unchanged') &&
    FLAG_KEYS.every((k) => b.flags[k] === 'unchanged') &&
    b.category.mode === 'unchanged' &&
    b.usages.mode === 'unchanged' &&
    b.values.mode === 'unchanged' &&
    b.tags.mode === 'unchanged'
  );
}

const isQuant = (f: NumericField) => f === 'quantmin' || f === 'quantmax';

export function applyNumOp(current: number | undefined, op: NumOp, field: NumericField): number | undefined {
  if (op.mode === 'unchanged') return current;
  if (op.mode === 'set') return Math.round(op.value);
  // Arithmetic never creates a missing field and never touches the -1 "not applicable" sentinel.
  if (current === undefined) return undefined;
  if (isQuant(field) && current === -1) return -1;
  let next: number;
  if (op.mode === 'add') next = current + op.value;
  else if (op.mode === 'subtract') next = current - op.value;
  else next = current * (1 + op.value / 100);
  next = Math.round(next);
  if (isQuant(field)) return Math.max(0, Math.min(100, next));
  return Math.max(0, next);
}

export function applyListOp(current: string[], op: ListOp): string[] {
  switch (op.mode) {
    case 'unchanged':
      return current;
    case 'replace':
      return [...new Set(op.items)];
    case 'add':
      return [...current, ...op.items.filter((i) => !current.includes(i))];
    case 'remove':
      return current.filter((i) => !op.items.includes(i));
  }
}

export function applyBulkEdit(e: TypeEntry, b: BulkEdit): TypeEntry {
  const n = cloneEntry(e);
  for (const f of NUMERIC_FIELDS) {
    const op = b.numeric[f];
    if (op.mode === 'unchanged') continue;
    n[f] = applyNumOp(n[f], op, f);
    if (op.mode === 'set' && n.invalid?.[f] !== undefined) {
      delete n.invalid[f];
      if (!Object.keys(n.invalid).length) n.invalid = undefined;
    }
  }
  const flagChanges = FLAG_KEYS.filter((k) => b.flags[k] !== 'unchanged');
  if (flagChanges.length) {
    n.flags ??= Object.fromEntries(FLAG_KEYS.map((k) => [k, false])) as TypeEntry['flags'];
    for (const k of flagChanges) {
      n.flags![k] = b.flags[k] === 'on';
      if (n.flagsExtra?.[k] !== undefined) delete n.flagsExtra[k];
    }
    if (n.flagsExtra && !Object.keys(n.flagsExtra).length) n.flagsExtra = undefined;
  }
  if (b.category.mode === 'set') n.category = b.category.value;
  else if (b.category.mode === 'clear') n.category = undefined;
  n.usages = applyListOp(n.usages, b.usages);
  n.values = applyListOp(n.values, b.values);
  n.tags = applyListOp(n.tags, b.tags);
  return n;
}

export interface FieldDiff {
  field: string;
  before: string;
  after: string;
}

export function describeEntryField(e: TypeEntry, field: string): string {
  if ((NUMERIC_FIELDS as readonly string[]).includes(field)) {
    const v = e[field as NumericField];
    return v === undefined ? (e.invalid?.[field as NumericField] ?? '—') : String(v);
  }
  if (field === 'flags') return e.flags ? FLAG_KEYS.map((k) => (e.flags![k] ? 1 : 0)).join('') : '—';
  if (field === 'category') return e.category ?? '—';
  if (field === 'usages') return e.usages.join(', ') || '—';
  if (field === 'values') return e.values.join(', ') || '—';
  if (field === 'tags') return e.tags.join(', ') || '—';
  return '';
}

export const DIFF_FIELDS = [...NUMERIC_FIELDS, 'flags', 'category', 'usages', 'values', 'tags'] as const;

export function diffEntries(a: TypeEntry, b: TypeEntry): FieldDiff[] {
  const out: FieldDiff[] = [];
  for (const f of DIFF_FIELDS) {
    const x = describeEntryField(a, f),
      y = describeEntryField(b, f);
    if (x !== y) out.push({ field: f, before: x, after: y });
  }
  return out;
}

/* ---------------- Merging ---------------- */

export type Resolution = 'original' | 'imported' | 'skip' | { manual: Record<string, 'original' | 'imported'> };

export interface Conflict {
  name: string;
  existing: TypeEntry;
  incoming: TypeEntry;
  diffs: FieldDiff[];
}

export interface MergePlan {
  /** Incoming entries with no name clash: added directly. */
  additions: TypeEntry[];
  /** Same name and identical definition: nothing to do. */
  identical: TypeEntry[];
  conflicts: Conflict[];
  /** Duplicates inside the incoming batch itself (kept, the validator will flag them). */
  internalDuplicates: number;
}

const sameDefinition = (a: TypeEntry, b: TypeEntry) => {
  const fa = JSON.parse(fingerprint(a)),
    fb = JSON.parse(fingerprint(b));
  return JSON.stringify(fa) === JSON.stringify(fb);
};

export function planMerge(existing: TypeEntry[], incoming: TypeEntry[]): MergePlan {
  const map = new Map<string, TypeEntry>();
  for (const e of existing) if (!map.has(e.name)) map.set(e.name, e);
  const plan: MergePlan = { additions: [], identical: [], conflicts: [], internalDuplicates: 0 };
  const seenIncoming = new Set<string>();
  for (const inc of incoming) {
    if (seenIncoming.has(inc.name)) plan.internalDuplicates++;
    seenIncoming.add(inc.name);
    const ex = map.get(inc.name);
    if (!ex) plan.additions.push(inc);
    else if (sameDefinition(ex, inc)) plan.identical.push(inc);
    else plan.conflicts.push({ name: inc.name, existing: ex, incoming: inc, diffs: diffEntries(ex, inc) });
  }
  return plan;
}

function pickField(target: TypeEntry, from: TypeEntry, field: string) {
  if ((NUMERIC_FIELDS as readonly string[]).includes(field)) {
    const f = field as NumericField;
    target[f] = from[f];
    if (from.invalid?.[f] !== undefined) (target.invalid ??= {})[f] = from.invalid[f];
    else if (target.invalid) delete target.invalid[f];
  } else if (field === 'flags') {
    target.flags = from.flags ? { ...from.flags } : undefined;
    target.flagsExtra = from.flagsExtra ? { ...from.flagsExtra } : undefined;
  } else if (field === 'category') target.category = from.category;
  else if (field === 'usages') target.usages = [...from.usages];
  else if (field === 'values') target.values = [...from.values];
  else if (field === 'tags') target.tags = [...from.tags];
}

/**
 * Returns the new entry list. Originals are never mutated; "imported" keeps the
 * existing row position but takes the incoming definition (and source file).
 */
export function executeMerge(existing: TypeEntry[], plan: MergePlan, resolutions: Record<string, Resolution>): TypeEntry[] {
  const replace = new Map<string, TypeEntry>();
  for (const c of plan.conflicts) {
    const r = resolutions[c.name] ?? 'original';
    if (r === 'original' || r === 'skip') continue;
    if (r === 'imported') {
      replace.set(c.existing.uid, { ...cloneEntry(c.incoming), uid: c.existing.uid, baseline: c.existing.baseline });
    } else {
      const merged = cloneEntry(c.existing);
      for (const [field, side] of Object.entries(r.manual)) if (side === 'imported') pickField(merged, c.incoming, field);
      replace.set(c.existing.uid, merged);
    }
  }
  const out = existing.map((e) => replace.get(e.uid) ?? e);
  return [...out, ...plan.additions];
}
