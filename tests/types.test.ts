import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { isModified, parseTypesXml, serializeTypes } from '../src/lib/typesxml';
import { applyBulkEdit, emptyBulkEdit, executeMerge, planMerge } from '../src/lib/edit';
import { BUILTIN_PROFILES, parseLimitsDefinition } from '../src/lib/profiles';
import { applyFix, validateEntries, validateTypesSource } from '../src/lib/validate';
import { generateEntry, GENERIC_DEFAULTS, GENERIC_FLAGS } from '../src/lib/presets';

const sample = readFileSync(join(__dirname, 'fixtures/types_sample.xml'), 'utf8');
const cherno = BUILTIN_PROFILES.find((p) => p.id === 'chernarusplus')!;

describe('types.xml import/export', () => {
  it('parses all fields, user refs, unknown attrs and elements', () => {
    const { entries, error } = parseTypesXml(sample, 'sample.xml');
    expect(error).toBeNull();
    expect(entries).toHaveLength(3);
    const [rifle, jacket] = entries;
    expect(rifle).toMatchObject({ name: 'VTX_Rifle', nominal: 5, lifetime: 28800, quantmin: 30, category: 'weapons', usages: ['Military'], values: ['Tier3', 'Tier4'] });
    expect(rifle.comments).toEqual([' Example rifle ']);
    expect(jacket.usages).toEqual(['user:TownVillage']);
    expect(jacket.values).toEqual(['user:Tier12']);
    expect(jacket.extraAttrs).toEqual({ customattr: 'keep' });
    expect(jacket.extraXml?.[0]).toContain('<mycustom level="2">keep me</mycustom>');
  });

  it('round-trips: import -> export -> import preserves every value', () => {
    const a = parseTypesXml(sample, 's').entries;
    const out = serializeTypes(a);
    const b = parseTypesXml(out, 's').entries;
    const strip = (e: any) => ({ ...e, uid: 0, line: 0, baseline: 0 });
    expect(b.map(strip)).toEqual(a.map(strip));
    expect(serializeTypes(b)).toBe(out); // stable
    expect(out).toContain('<usage user="TownVillage"/>');
    expect(out).toContain('customattr="keep"');
    expect(a.every((e) => !isModified(e))).toBe(true);
  });

  it('escapes XML special characters on export', () => {
    const e = generateEntry('Bad"&<Name', { values: GENERIC_DEFAULTS, flags: GENERIC_FLAGS, usages: [], tiers: [], tags: [] });
    const xml = serializeTypes([e]);
    expect(xml).toContain('name="Bad&quot;&amp;&lt;Name"');
    expect(parseTypesXml(xml, 'x').entries[0].name).toBe('Bad"&<Name');
  });

  it('generates the documented default XML', () => {
    const e = generateEntry('Example_ClassName', { values: GENERIC_DEFAULTS, flags: GENERIC_FLAGS, usages: [], tiers: [], tags: [] });
    const xml = serializeTypes([e]);
    expect(xml).toContain('<nominal>10</nominal>');
    expect(xml).toContain('<lifetime>14400</lifetime>');
    expect(xml).toContain('<min>5</min>');
    expect(xml).toContain('count_in_map="1"');
    expect(xml).toContain('count_in_cargo="0"');
    expect(xml).not.toMatch(/<max>/);
  });
});

describe('bulk editing', () => {
  it('only changes selected fields; zero/false is distinct from unchanged', () => {
    const [rifle] = parseTypesXml(sample, 's').entries;
    const b = emptyBulkEdit();
    b.numeric.lifetime = { mode: 'set', value: 28800 * 2 };
    b.numeric.restock = { mode: 'set', value: 0 };
    b.flags.count_in_map = 'off';
    const r = applyBulkEdit(rifle, b);
    expect(r.lifetime).toBe(57600);
    expect(r.restock).toBe(0);
    expect(r.flags!.count_in_map).toBe(false);
    expect(r.nominal).toBe(rifle.nominal);
    expect(r.usages).toEqual(rifle.usages);
    expect(rifle.lifetime).toBe(28800); // original untouched
    expect(isModified(r)).toBe(true);
  });
  it('supports add, subtract, percent and leaves -1 quantities alone', () => {
    const [rifle, jacket] = parseTypesXml(sample, 's').entries;
    const b = emptyBulkEdit();
    b.numeric.nominal = { mode: 'percent', value: 50 };
    b.numeric.min = { mode: 'subtract', value: 10 };
    b.numeric.quantmax = { mode: 'add', value: 50 };
    const r = applyBulkEdit(rifle, b);
    expect(r.nominal).toBe(8); // 5 * 1.5 = 7.5 -> 8
    expect(r.min).toBe(0); // clamped
    expect(r.quantmax).toBe(100); // clamped to 100
    expect(applyBulkEdit(jacket, b).quantmax).toBe(-1);
  });
  it('adds, removes and replaces usage locations', () => {
    const [rifle] = parseTypesXml(sample, 's').entries;
    const b = emptyBulkEdit();
    b.usages = { mode: 'add', items: ['Police', 'Military'] };
    b.values = { mode: 'remove', items: ['Tier3'] };
    b.tags = { mode: 'replace', items: ['floor'] };
    const r = applyBulkEdit(rifle, b);
    expect(r.usages).toEqual(['Military', 'Police']);
    expect(r.values).toEqual(['Tier4']);
    expect(r.tags).toEqual(['floor']);
  });
  it('50 selected weapons get the new lifetime and nothing else changes', () => {
    const base = parseTypesXml(sample, 's').entries[0];
    const list = Array.from({ length: 80 }, (_, i) => ({ ...base, uid: 'u' + i, name: 'W' + i }));
    const selected = new Set(list.slice(0, 50).map((e) => e.uid));
    const b = emptyBulkEdit();
    b.numeric.lifetime = { mode: 'set', value: 28800 + 1 };
    const out = list.map((e) => (selected.has(e.uid) ? applyBulkEdit(e, b) : e));
    expect(out.filter((e) => e.lifetime === 28801)).toHaveLength(50);
    expect(out.slice(50).every((e) => e === list[out.indexOf(e)])).toBe(true);
  });
});

describe('merging', () => {
  it('detects conflicts and honours resolutions', () => {
    const existing = parseTypesXml(sample, 'a.xml').entries;
    const incomingXml = sample.replace('<nominal>5</nominal>', '<nominal>99</nominal>').replace('VTX_Apple', 'VTX_Pear');
    const incoming = parseTypesXml(incomingXml, 'b.xml').entries;
    const plan = planMerge(existing, incoming);
    expect(plan.conflicts.map((c) => c.name)).toEqual(['VTX_Rifle']);
    expect(plan.conflicts[0].diffs).toEqual([{ field: 'nominal', before: '5', after: '99' }]);
    expect(plan.identical.map((e) => e.name)).toEqual(['VTX_Jacket']);
    expect(plan.additions.map((e) => e.name)).toEqual(['VTX_Pear']);
    expect(executeMerge(existing, plan, { VTX_Rifle: 'original' }).find((e) => e.name === 'VTX_Rifle')!.nominal).toBe(5);
    expect(executeMerge(existing, plan, { VTX_Rifle: 'imported' }).find((e) => e.name === 'VTX_Rifle')!.nominal).toBe(99);
    expect(executeMerge(existing, plan, { VTX_Rifle: { manual: { nominal: 'imported' } } }).find((e) => e.name === 'VTX_Rifle')!.nominal).toBe(99);
    expect(executeMerge(existing, plan, { VTX_Rifle: 'skip' })).toHaveLength(4);
  });
});

describe('validation', () => {
  it('flags min>nominal, unknown refs, duplicates and fixes safely', () => {
    const { entries } = parseTypesXml(sample + '', 's');
    const dup = { ...entries[0], uid: 'dup' };
    const report = validateEntries([...entries, dup], cherno);
    const codes = report.issues.map((i) => i.code);
    expect(codes).toContain('minnom');
    expect(codes).toContain('ref');
    expect(codes).toContain('dup');
    const apple = entries[2];
    expect(applyFix(apple, 'clampMin', cherno).min).toBe(20);
    expect(applyFix(apple, 'dropUnknownRefs', cherno).usages).toEqual(['Farm']);
    expect(apple.min).toBe(25); // not silently modified
  });
  it('reports syntax errors with a line number', () => {
    const r = validateTypesSource('<types>\n<type name="a">\n<nominal>1</nominal>\n</types>', 'x', cherno);
    expect(r.counts.critical).toBe(1);
    expect(r.issues[0].line).toBe(4);
  });
  it('reports invalid numbers and flag values', () => {
    const r = validateTypesSource('<types><type name="a"><nominal>ten</nominal><flags count_in_map="yes"/></type></types>', 'x', cherno);
    expect(r.issues.some((i) => i.code === 'nan')).toBe(true);
    expect(r.issues.some((i) => i.code === 'flagval' && i.fix === 'normalizeFlags')).toBe(true);
  });
  it('knows Tier4 is invalid on Livonia', () => {
    const livonia = BUILTIN_PROFILES.find((p) => p.id === 'enoch')!;
    const r = validateEntries(parseTypesXml(sample, 's').entries.slice(0, 1), livonia);
    expect(r.issues.find((i) => i.code === 'ref')?.message).toContain('Tier4');
  });
});

describe('map profile import', () => {
  it('parses cfglimitsdefinition and user definitions', () => {
    const l = parseLimitsDefinition('<lists><categories><category name="weapons"/></categories><usageflags><usage name="Military"/></usageflags><valueflags><value name="Tier1"/></valueflags><tags><tag name="floor"/></tags></lists>');
    expect(l).toMatchObject({ categories: ['weapons'], usages: ['Military'], values: ['Tier1'], tags: ['floor'] });
    const u = parseLimitsDefinition('<user_lists><usageflags><user name="TV"><usage name="Town"/><usage name="Village"/></user></usageflags></user_lists>');
    expect(u.userUsages).toEqual([{ name: 'TV', members: ['Town', 'Village'] }]);
    expect(parseLimitsDefinition('<foo/>').errors.length).toBe(1);
  });
});
