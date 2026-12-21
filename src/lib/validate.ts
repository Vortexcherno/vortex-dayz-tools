import { FLAG_KEYS, NUMERIC_FIELDS, USER_PREFIX, cloneEntry, parseTypesXml, type TypeEntry } from './typesxml';
import type { MapProfile } from './profiles';

export type Severity = 'critical' | 'warning' | 'info';

export type FixKind = 'clampMin' | 'swapQuant' | 'clampQuant' | 'normalizeFlags' | 'dropUnknownRefs';

export interface Issue {
  id: string;
  severity: Severity;
  code: string;
  message: string;
  suggestion?: string;
  line?: number;
  name?: string;
  uid?: string;
  fix?: FixKind;
  /** Text snippets that identify the exact offending line inside the item (for highlighting). */
  find?: string[];
}

export interface ValidationReport {
  issues: Issue[];
  counts: Record<Severity, number>;
  entries: number;
  parsed: boolean;
}

let issueSeq = 0;
const mk = (i: Omit<Issue, 'id'>): Issue => ({ id: `i${++issueSeq}`, ...i });

export const FIX_LABELS: Record<FixKind, string> = {
  clampMin: 'Set min equal to nominal',
  swapQuant: 'Swap quantmin and quantmax',
  clampQuant: 'Clamp quantity to the 0–100 range',
  normalizeFlags: 'Rewrite flag values as 0/1',
  dropUnknownRefs: 'Remove references not defined by the map profile',
};

export function validateEntries(entries: TypeEntry[], profile: MapProfile | null, rootName = 'types'): ValidationReport {
  const issues: Issue[] = [];
  if (rootName !== 'types')
    issues.push(mk({ severity: 'critical', code: 'root', message: `Root element is <${rootName}>; a types file must use <types>`, line: 1, suggestion: 'Rename the root element to <types>.' }));

  const byName = new Map<string, TypeEntry[]>();
  for (const e of entries) {
    const key = e.name.toLowerCase();
    (byName.get(key) ?? byName.set(key, []).get(key)!).push(e);
  }

  const useProfile = profile && !profile.needsImport && (profile.categories.length || profile.usages.length);
  if (!useProfile)
    issues.push(
      mk({
        severity: 'warning',
        code: 'noprofile',
        message: profile?.status === 'missing' ? `Map-specific validation could not be completed: ${profile.name}'s economy definitions are missing.` : `Map-specific validation could not be completed: ${profile?.name ?? 'the selected map'}'s economy definitions are not loaded.`,
        suggestion: 'Category, usage, value and tag references were not checked against any map. Import the map\'s cfglimitsdefinition.xml on Map Profiles (or reconnect to load it from its source).',
      }),
    );

  const usageSet = new Set(profile ? [...profile.usages, ...profile.userUsages.map((u) => USER_PREFIX + u.name)] : []);
  const valueSet = new Set(profile ? [...profile.values, ...profile.userValues.map((u) => USER_PREFIX + u.name)] : []);
  const catSet = new Set(profile?.categories ?? []);
  const tagSet = new Set(profile?.tags ?? []);

  for (const e of entries) {
    const base = { name: e.name || '(no name)', uid: e.uid, line: e.line };
    if (!e.name.trim()) issues.push(mk({ ...base, severity: 'critical', code: 'noname', message: '<type> element is missing its name attribute', suggestion: 'Add name="ClassName".' }));
    else if (/\s/.test(e.name)) issues.push(mk({ ...base, severity: 'warning', code: 'namews', message: `Classname "${e.name}" contains whitespace`, suggestion: 'DayZ classnames never contain spaces.' }));

    for (const f of NUMERIC_FIELDS) {
      if (e.invalid?.[f] !== undefined)
        issues.push(mk({ ...base, find: [`<${f}>`], severity: 'critical', code: 'nan', message: `<${f}> is "${e.invalid[f]}", which is not a whole number`, suggestion: `Enter an integer for ${f}.` }));
      else if (e[f] === undefined)
        issues.push(mk({ ...base, severity: f === 'cost' ? 'info' : 'warning', code: 'missing', message: `Missing <${f}>`, suggestion: `Add a <${f}> element.` }));
    }
    if (!e.flags) issues.push(mk({ ...base, severity: 'warning', code: 'noflags', message: 'Missing <flags> element', suggestion: 'Add <flags count_in_cargo="0" count_in_hoarder="0" count_in_map="1" count_in_player="0" crafted="0" deloot="0"/>.' }));

    for (const f of ['nominal', 'lifetime', 'restock', 'min', 'cost'] as const) {
      const v = e[f];
      if (v !== undefined && v < 0) issues.push(mk({ ...base, find: [`<${f}>`], severity: 'critical', code: 'neg', message: `<${f}> is negative (${v})`, suggestion: `${f} must be 0 or greater.` }));
    }
    if (e.nominal !== undefined && e.min !== undefined && e.min > e.nominal)
      issues.push(mk({ ...base, find: ['<min>'], severity: 'warning', code: 'minnom', message: `min (${e.min}) is greater than nominal (${e.nominal})`, suggestion: 'min should be less than or equal to nominal.', fix: 'clampMin' }));

    const qmin = e.quantmin,
      qmax = e.quantmax;
    const outOfRange = (q?: number) => q !== undefined && q !== -1 && (q < 0 || q > 100);
    if (outOfRange(qmin) || outOfRange(qmax))
      issues.push(mk({ ...base, find: ['<quantmin>', '<quantmax>'], severity: 'warning', code: 'quantrange', message: `Quantity values must be -1 or between 0 and 100 (quantmin ${qmin}, quantmax ${qmax})`, suggestion: 'Use -1 for "not applicable" or a percentage 0–100.', fix: 'clampQuant' }));
    if (qmin !== undefined && qmax !== undefined) {
      if ((qmin === -1) !== (qmax === -1))
        issues.push(mk({ ...base, find: ['<quantmin>'], severity: 'warning', code: 'quantpair', message: `Only one of quantmin/quantmax is -1 (quantmin ${qmin}, quantmax ${qmax})`, suggestion: 'Set both to -1, or both to percentages.' }));
      else if (qmin !== -1 && qmin > qmax)
        issues.push(mk({ ...base, find: ['<quantmin>'], severity: 'warning', code: 'quantorder', message: `quantmin (${qmin}) is greater than quantmax (${qmax})`, suggestion: 'quantmin should not exceed quantmax.', fix: 'swapQuant' }));
    }

    if (e.flagsExtra) {
      for (const [k, v] of Object.entries(e.flagsExtra)) {
        if ((FLAG_KEYS as readonly string[]).includes(k))
          issues.push(mk({ ...base, find: [`${k}=`], severity: 'critical', code: 'flagval', message: `Flag ${k}="${v}" must be 0 or 1`, suggestion: 'Economy flags only accept 0 or 1.', fix: /^(true|false|yes|no)$/i.test(v) ? 'normalizeFlags' : undefined }));
        else issues.push(mk({ ...base, find: [`${k}=`], severity: 'warning', code: 'flagunknown', message: `Unknown economy flag "${k}"`, suggestion: `Valid flags: ${FLAG_KEYS.join(', ')}.` }));
      }
    }

    if (e.nominal !== undefined && e.nominal > 0 && e.lifetime === 0)
      issues.push(mk({ ...base, find: ['<lifetime>'], severity: 'info', code: 'life0', message: 'lifetime is 0 while nominal is above 0; the item would despawn immediately', suggestion: 'Give the item a lifetime in seconds.' }));
    if (e.nominal !== undefined && e.nominal > 0 && !e.usages.length && !e.flags?.deloot && !e.flags?.crafted)
      issues.push(mk({ ...base, severity: 'info', code: 'nousage', message: 'nominal is above 0 but no usage locations are set, so the item has nowhere to spawn as loot', suggestion: 'Add usage locations, or this may be intended (e.g. spawned via cfgspawnabletypes or events).' }));
    if (e.extraXml?.length)
      issues.push(mk({ ...base, severity: 'info', code: 'extra', message: `${e.extraXml.length} non-standard child element(s) will be preserved as-is` }));

    if (useProfile) {
      const bad: string[] = [];
      const find: string[] = [];
      const xmlRef = (el: string, r: string) => (r.startsWith(USER_PREFIX) ? `<${el} user="${r.slice(USER_PREFIX.length)}"` : `<${el} name="${r}"`);
      if (e.category !== undefined && !catSet.has(e.category)) (bad.push(`category "${e.category}"`), find.push(xmlRef('category', e.category)));
      for (const u of e.usages) if (!usageSet.has(u)) (bad.push(`usage "${u.replace(USER_PREFIX, 'user ')}"`), find.push(xmlRef('usage', u)));
      for (const v of e.values) if (!valueSet.has(v)) (bad.push(`value "${v.replace(USER_PREFIX, 'user ')}"`), find.push(xmlRef('value', v)));
      for (const t of e.tags) if (!tagSet.has(t)) (bad.push(`tag "${t}"`), find.push(xmlRef('tag', t)));
      if (bad.length)
        issues.push(mk({ ...base, find, severity: 'warning', code: 'ref', message: `Not defined by the ${profile!.name} profile: ${bad.join(', ')}`, suggestion: profile!.status === 'outdated' ? `${profile!.name}'s published definitions may be from an older map version. If your server uses newer files, import them on Map Profiles.` : 'Check the spelling (identifiers are case-sensitive), or add the definition to cfglimitsdefinition.xml / the map profile.', fix: 'dropUnknownRefs' }));
    }
  }

  for (const [, group] of byName) {
    if (group.length < 2 || !group[0].name) continue;
    const exact = new Set(group.map((g) => g.name)).size === 1;
    for (const g of group.slice(1))
      issues.push(
        mk({
          severity: exact ? 'critical' : 'warning',
          code: 'dup',
          name: g.name,
          uid: g.uid,
          line: g.line,
          message: exact
            ? `Duplicate classname "${g.name}" (${group.length} entries${group[0].line ? `, first on line ${group[0].line}` : ''}${group[0].sourceFile !== g.sourceFile ? ` in ${group[0].sourceFile}` : ''})`
            : `Classname "${g.name}" differs only by letter case from "${group[0].name}"`,
          suggestion: 'Keep a single definition per classname. The economy uses only one of them.',
        }),
      );
  }

  const order: Record<Severity, number> = { critical: 0, warning: 1, info: 2 };
  issues.sort((a, b) => order[a.severity] - order[b.severity] || (a.line ?? 0) - (b.line ?? 0));
  const counts = { critical: 0, warning: 0, info: 0 };
  for (const i of issues) counts[i.severity]++;
  return { issues, counts, entries: entries.length, parsed: true };
}

export function validateTypesSource(src: string, fileName: string, profile: MapProfile | null): ValidationReport & { parsedEntries: TypeEntry[] } {
  const res = parseTypesXml(src, fileName);
  if (res.error) {
    return {
      issues: [mk({ severity: 'critical', code: 'syntax', message: `XML syntax error: ${res.error.message}`, line: res.error.line, suggestion: 'Fix the syntax error first; nothing else can be checked until the file parses.' })],
      counts: { critical: 1, warning: 0, info: 0 },
      entries: 0,
      parsed: false,
      parsedEntries: [],
    };
  }
  const report = validateEntries(res.entries, profile, res.rootName);
  for (const n of res.notes) report.issues.push(mk({ severity: 'info', code: 'note', message: n.message, line: n.line, name: n.name }));
  report.counts.info += res.notes.length;
  return { ...report, parsedEntries: res.entries };
}

/** Apply one safe automatic correction. Returns a new entry (never mutates). */
export function applyFix(e: TypeEntry, fix: FixKind, profile: MapProfile | null): TypeEntry {
  const n = cloneEntry(e);
  switch (fix) {
    case 'clampMin':
      if (n.nominal !== undefined && n.min !== undefined && n.min > n.nominal) n.min = n.nominal;
      break;
    case 'swapQuant':
      if (n.quantmin !== undefined && n.quantmax !== undefined && n.quantmin > n.quantmax) [n.quantmin, n.quantmax] = [n.quantmax, n.quantmin];
      break;
    case 'clampQuant': {
      const c = (q?: number) => (q === undefined || q === -1 ? q : Math.max(0, Math.min(100, q)));
      n.quantmin = c(n.quantmin);
      n.quantmax = c(n.quantmax);
      break;
    }
    case 'normalizeFlags':
      if (n.flagsExtra && n.flags) {
        for (const k of FLAG_KEYS) {
          const v = n.flagsExtra[k];
          if (v === undefined) continue;
          if (/^(true|yes)$/i.test(v)) n.flags[k] = true;
          else if (/^(false|no)$/i.test(v)) n.flags[k] = false;
          else continue;
          delete n.flagsExtra[k];
        }
        if (!Object.keys(n.flagsExtra).length) n.flagsExtra = undefined;
      }
      break;
    case 'dropUnknownRefs':
      if (profile) {
        const us = new Set([...profile.usages, ...profile.userUsages.map((u) => USER_PREFIX + u.name)]);
        const vs = new Set([...profile.values, ...profile.userValues.map((u) => USER_PREFIX + u.name)]);
        n.usages = n.usages.filter((u) => us.has(u));
        n.values = n.values.filter((v) => vs.has(v));
        n.tags = n.tags.filter((t) => profile.tags.includes(t));
        if (n.category !== undefined && !profile.categories.includes(n.category)) n.category = undefined;
      }
      break;
  }
  return n;
}

/** Longer plain-language explanations shown in the validator's notes panel. */
export const ISSUE_EXPLANATIONS: Record<string, { why: string; fix: string }> = {
  syntax: { why: 'The file is not valid XML, so DayZ cannot read it at all. Usually one missing or mistyped tag breaks the whole file.', fix: 'Go to the highlighted line. Check that every <type> has a matching </type>, every attribute is in quotes, and nothing was cut off when copying. The error often sits a few lines above where the parser noticed it.' },
  root: { why: 'A types file must start with <types> and end with </types>. Anything else is ignored by the Central Economy.', fix: 'Rename the outer element to <types>. Make sure you did not paste a different file (events.xml, cfgspawnabletypes.xml) by mistake.' },
  noname: { why: 'Every item needs name="ClassName" so the economy knows which object to spawn.', fix: 'Add the exact classname, for example <type name="AKM">. Classnames are case-sensitive and must match the mod config.' },
  namews: { why: 'DayZ classnames never contain spaces, so this item can never match a real object.', fix: 'Remove the spaces. Copy the classname from the Class Names tab or the mod documentation.' },
  nan: { why: 'Economy values must be whole numbers. Text or decimals make the server ignore or misread the item.', fix: 'Replace the value with an integer, e.g. 14400 instead of "4 hours" or 14400.5.' },
  missing: { why: 'Missing fields fall back to engine defaults, which are often not what you expect (for example nominal 0 means the item never spawns).', fix: 'Add the missing element. Vanilla items always include nominal, lifetime, restock, min, quantmin, quantmax, cost and flags.' },
  noflags: { why: 'Without <flags> the economy does not know where to count existing copies, so spawning can run away or stop.', fix: 'Add <flags count_in_cargo="0" count_in_hoarder="0" count_in_map="1" count_in_player="0" crafted="0" deloot="0"/>.' },
  neg: { why: 'Negative counts and times are not meaningful to the economy and can stop the item from spawning.', fix: 'Use 0 or a positive number. Only quantmin and quantmax may be -1.' },
  minnom: { why: 'min is the level that triggers respawning and nominal is the target. If min is higher than nominal the economy keeps trying to reach a number it will never keep, which wastes spawn cycles.', fix: 'Lower min to nominal or below. A common pattern is min at about half of nominal. The one-click fix sets min equal to nominal.' },
  quantrange: { why: 'Quantities are percentages (ammo in a magazine, liquid in a bottle). Values outside 0–100 are invalid; -1 means "not applicable".', fix: 'Use -1 for items without a quantity, otherwise a value from 0 to 100. The one-click fix clamps to 0–100.' },
  quantpair: { why: 'quantmin and quantmax work as a pair. Having only one set to -1 is almost always a typo.', fix: 'Set both to -1, or both to percentages (for example 30 and 80).' },
  quantorder: { why: 'The minimum fill is larger than the maximum, so the range is reversed.', fix: 'Swap the two values so quantmin is the smaller one. The one-click fix does this.' },
  flagval: { why: 'Economy flags only accept 0 or 1. Words like "true" or "yes" are not understood by the server.', fix: 'Replace the value with 1 (on) or 0 (off). The one-click fix converts true/false and yes/no.' },
  flagunknown: { why: 'This flag is not one of the six the Central Economy reads, so it does nothing. It is often a typo of a real flag.', fix: 'Check the spelling against count_in_cargo, count_in_hoarder, count_in_map, count_in_player, crafted and deloot.' },
  ref: { why: 'The category, usage, value or tag is not defined in this map\'s cfglimitsdefinition.xml, so the economy will ignore it and the item may not spawn where you expect.', fix: 'Check the spelling and capitalization (Military, not military). If you use custom definitions, import your map\'s cfglimitsdefinition.xml on Map Profiles. Also check you have the right map selected — Livonia, for example, has no Tier4.' },
  dup: { why: 'The same classname appears more than once. The economy only uses one of them, so edits to the other copy silently do nothing.', fix: 'Keep a single entry for this classname and delete the others. Use Go to item to compare them in the editor.' },
  life0: { why: 'With a lifetime of 0 the item is cleaned up almost as soon as it spawns.', fix: 'Set a lifetime in seconds, e.g. 14400 (4 hours) for common loot, 28800 (8 hours) for weapons.' },
  nousage: { why: 'The item is set to spawn (nominal above 0) but has no usage location, so there are no buildings it can appear in.', fix: 'Add usage locations such as Military or Town — or leave it if this item is spawned another way (events, cfgspawnabletypes, traders).' },
  extra: { why: 'These elements are not part of the vanilla format. They are kept exactly as they were.', fix: 'Nothing to do unless you did not add them on purpose.' },
  noprofile: { why: 'No definitions are available for the selected map, so category, usage, value and tag names could not be checked. Nothing was checked against a different map.', fix: 'Pick a map with definitions in the Map Profiles tab, or import your map\'s cfglimitsdefinition.xml.' },
  note: { why: 'Something unusual was found while reading the file.', fix: 'Review the highlighted line.' },
};
