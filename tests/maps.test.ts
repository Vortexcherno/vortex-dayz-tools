import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { BUILTIN_PROFILES, BUNDLED_DB, buildMapReport, parseLimitsDefinition } from '../src/lib/profiles';
import { findCandidates, identifyMap, parseGithubUrl, readZip, terrainFromFolder } from '../src/lib/missionImport';
import { validateEntries } from '../src/lib/validate';
import { parseTypesXml } from '../src/lib/typesxml';

const VANILLA_USAGES = BUILTIN_PROFILES.find((p) => p.id === 'chernarusplus')!.usages;
const byId = (id: string) => BUILTIN_PROFILES.find((p) => p.id === id)!;

describe('map database', () => {
  it('covers every DayZ map on iZurvive with exactly one of the five statuses', () => {
    const names = ['Chernarus', 'Livonia', 'Sakhal', 'Nasdara (Badlands)', 'Namalsk', 'Deer Isle', 'Banov', 'Chiemsee', 'Rostow', 'Esseker', 'Takistan Plus', 'Swans Island', 'Pripyat', 'Iztek', 'Valning', 'Zagoria', 'Melkart', 'Stuart Island', 'Alteria', 'Yiprit', 'Vela', 'Nyheim', 'Lux', 'PNW (Summer)', 'Bitterroot', 'Anastara', 'Arland', 'Arsteinen', 'Green County', 'Deadfall'];
    for (const n of names) expect(BUILTIN_PROFILES.some((p) => p.name === n), n).toBe(true);
    for (const p of BUILTIN_PROFILES) expect(['verified', 'user-imported', 'outdated', 'unverified', 'missing']).toContain(p.status);
  });

  it('records source, files, hashes, revision and verification date for every retrieved map', () => {
    for (const src of BUNDLED_DB.sources.maps.filter((m) => m.repo)) {
      const v = BUNDLED_DB.versions.maps[src.id].current!;
      expect(src.limitsPath, src.id).toMatch(/cfglimitsdefinition\.xml$/i);
      expect(v.commit, src.id).toMatch(/^[0-9a-f]{40}$/);
      expect(v.files[0].sha256, src.id).toMatch(/^[0-9a-f]{64}$/);
      expect(v.verifiedAt).toMatch(/^2026-12-21/);
      expect(v.counts.categories + v.counts.usages + v.counts.values, src.id).toBeGreaterThan(0);
    }
  });

  it('never fills missing maps with another map (no silent fallback)', () => {
    for (const p of BUILTIN_PROFILES.filter((x) => x.status === 'missing')) {
      expect(p.usages, p.name).toEqual([]);
      expect(p.values, p.name).toEqual([]);
      expect(p.categories, p.name).toEqual([]);
      expect(p.needsImport).toBe(true);
      expect(p.missingReason).toBeTruthy();
    }
  });

  it('keeps map-specific definitions (not vanilla) for community maps', () => {
    expect(byId('enoch').values).toEqual(['Tier1', 'Tier2', 'Tier3', 'Unique']);
    expect(byId('arsteinen').usages).not.toEqual(VANILLA_USAGES);
    const yiprit = byId('yiprit');
    expect(yiprit.status).toBe('outdated');
    expect(yiprit.usages.length).toBe(BUNDLED_DB.versions.maps.yiprit.current!.counts.usages);
  });

  it('only bundles definitions whose license allows it', () => {
    for (const s of BUNDLED_DB.sources.maps) if (BUNDLED_DB.versions.maps[s.id].current?.definitions) expect(s.redistributable, s.id).toBe(true);
    expect(BUNDLED_DB.sources.maps.find((r) => r.id === 'rostow')!.license).toMatch(/NoDerivatives|no derivatives/i);
  });

  it('treats Nasdara and Badlands as one canonical profile', () => {
    const n = BUILTIN_PROFILES.filter((p) => /nasdara|badlands/i.test(p.name));
    expect(n).toHaveLength(1);
    expect(n[0].mapId).toBe('dayzOffline.nasdara');
  });

  it('the validator refuses to validate against a missing map instead of using another one', () => {
    const entries = parseTypesXml('<types><type name="A"><nominal>1</nominal><usage name="Military"/><value name="Tier9"/></type></types>', 'x').entries;
    const r = validateEntries(entries, byId('lux'));
    expect(r.issues.some((i) => i.code === 'noprofile' && i.severity === 'warning')).toBe(true);
    expect(r.issues.some((i) => i.code === 'ref')).toBe(false);
  });

  it('builds a report listing missing maps with the six required details', () => {
    const t = buildMapReport(BUILTIN_PROFILES, '2026-12-21');
    expect(t).toContain('MISSING (6)');
    expect(t).toContain('4. Source attempted: Steam Workshop 3371742728');
    expect(t).toContain('6. Manual upload needed: YES');
  });
});

describe('mission import', () => {
  const limits = readFileSync(join(__dirname, 'fixtures/maps/dayzOffline.testmap/cfglimitsdefinition.xml'), 'utf8');
  const user = readFileSync(join(__dirname, 'fixtures/maps/dayzOffline.testmap/cfglimitsdefinitionuser.xml'), 'utf8');

  it('identifies maps from mission folder names', () => {
    expect(terrainFromFolder('mpmissions/dayzOffline.chernarusplus')).toBe('chernarusplus');
    expect(identifyMap('srv/mpmissions/dayzOffline.chernarusplus', BUILTIN_PROFILES)).toEqual({ id: 'chernarusplus', confidence: 'exact' });
    expect(identifyMap('mpmissions/empty.deerisle', BUILTIN_PROFILES).id).toBe('deerisle');
    expect(identifyMap('Winter/empty.pnw', BUILTIN_PROFILES).id).toBe('pnw-winter');
    expect(identifyMap('random', BUILTIN_PROFILES).confidence).toBe('none');
  });

  it('finds files in nested folders, validates, and detects custom and duplicate definitions', () => {
    const cands = findCandidates(
      [
        { path: 'server/mpmissions/dayzOffline.chernarusplus/cfglimitsdefinition.xml', text: limits },
        { path: 'server/mpmissions/dayzOffline.chernarusplus/cfglimitsdefinitionuser.xml', text: user },
        { path: 'server/mpmissions/broken.map/cfglimitsdefinition.xml', text: '<lists><categories>' },
      ],
      BUILTIN_PROFILES,
      (id) => BUILTIN_PROFILES.find((p) => p.id === id),
    );
    expect(cands).toHaveLength(2);
    const broken = cands.find((c) => c.missionFolder === 'broken.map')!;
    expect(broken.errors[0]).toMatch(/line \d+/);
    const c = cands.find((x) => x.matchedId === 'chernarusplus')!;
    expect(c.matchConfidence).toBe('exact');
    expect(c.definitions.usages).toContain('MyCustomZone');
    expect(c.custom).toContain('usage MyCustomZone');
    expect(c.duplicates).toContain('usage "Military"');
    expect(c.definitions.userValues[0]).toEqual({ name: 'TierTop', members: ['Tier3', 'Tier4'] });
  });

  it('reads only the economy files out of a ZIP (stored and deflated)', async () => {
    const enc = new TextEncoder();
    const deflate = async (b: Uint8Array) => new Uint8Array(await new Response(new Blob([b]).stream().pipeThrough(new CompressionStream('deflate-raw'))).arrayBuffer());
    const files = [
      { name: 'Server/mpmissions/dayzOffline.testmap/cfglimitsdefinition.xml', data: enc.encode(limits), deflate: true },
      { name: 'Server/mpmissions/dayzOffline.testmap/cfglimitsdefinitionuser.xml', data: enc.encode(user), deflate: false },
      { name: 'Server/mpmissions/dayzOffline.testmap/db/types.xml', data: enc.encode('<types/>'), deflate: true },
    ];
    const local: number[] = [];
    const central: number[] = [];
    const u16 = (a: number[], n: number) => a.push(n & 255, (n >> 8) & 255);
    const u32 = (a: number[], n: number) => a.push(n & 255, (n >>> 8) & 255, (n >>> 16) & 255, (n >>> 24) & 255);
    for (const f of files) {
      const body = f.deflate ? await deflate(f.data) : f.data;
      const name = enc.encode(f.name);
      const off = local.length;
      u32(local, 0x04034b50); u16(local, 20); u16(local, 0); u16(local, f.deflate ? 8 : 0); u32(local, 0); u32(local, 0);
      u32(local, body.length); u32(local, f.data.length); u16(local, name.length); u16(local, 0);
      local.push(...name, ...body);
      u32(central, 0x02014b50); u16(central, 20); u16(central, 20); u16(central, 0); u16(central, f.deflate ? 8 : 0); u32(central, 0); u32(central, 0);
      u32(central, body.length); u32(central, f.data.length); u16(central, name.length); u16(central, 0); u16(central, 0); u16(central, 0); u16(central, 0); u32(central, 0); u32(central, off);
      central.push(...name);
    }
    const end: number[] = [];
    u32(end, 0x06054b50); u16(end, 0); u16(end, 0); u16(end, files.length); u16(end, files.length); u32(end, central.length); u32(end, local.length); u16(end, 0);
    const zip = new Uint8Array([...local, ...central, ...end]);
    const out = await readZip(zip, (p) => /cfglimitsdefinition(user)?\.xml$/i.test(p));
    expect(out.map((o) => o.path.split('/').pop())).toEqual(['cfglimitsdefinition.xml', 'cfglimitsdefinitionuser.xml']);
    expect(out[0].text).toBe(limits);
    await expect(readZip(new Uint8Array([1, 2, 3]), () => true)).rejects.toThrow(/Not a ZIP/);
  });

  it('parses GitHub links', () => {
    expect(parseGithubUrl('https://github.com/KubeloLive/Banov-Central-Economy')).toEqual({ owner: 'KubeloLive', repo: 'Banov-Central-Economy', ref: undefined, path: undefined });
    expect(parseGithubUrl('https://github.com/CypeR79/DayZ-Projects/tree/main/Rostow/mission')).toMatchObject({ ref: 'main', path: 'Rostow/mission' });
    expect(parseGithubUrl('owner/repo')).toEqual({ owner: 'owner', repo: 'repo' });
    expect(parseGithubUrl('not a link')).toBeNull();
  });

  it('parses user definition files', () => {
    expect(parseLimitsDefinition(user).kind).toBe('user');
  });
});
