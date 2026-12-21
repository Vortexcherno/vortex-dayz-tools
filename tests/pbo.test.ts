import { describe, expect, it } from 'vitest';
import { lzssCompress, lzssDecompress, readPbo, extractEntry, writePbo, PboError } from '../src/lib/pbo';
import { decodeRap, encodeRap, parseConfigCpp, newClass } from '../src/lib/config';
import { analyzePbos, parseClassnameList } from '../src/lib/analyzer';

const enc = new TextEncoder();

const MOD_CPP = `
#define VTX_SCOPE 2
class CfgPatches {
  class VTX_Weapons { units[] = {}; weapons[] = {"VTX_Rifle"}; requiredAddons[] = {"DZ_Data","DZ_Weapons_Firearms"}; };
};
class CfgWeapons {
  class Rifle_Base;
  class VTX_Rifle_Base: Rifle_Base { scope = 0; displayName = "VTX base"; };
  class VTX_Rifle: VTX_Rifle_Base { scope = VTX_SCOPE; displayName = "VTX Rifle"; }; // inherits from base
  class VTX_Rifle_Hidden: VTX_Rifle { scope = 1; };
};
class CfgMagazines {
  class Magazine_Base; class Ammunition_Base;
  class Mag_VTX_30Rnd: Magazine_Base { scope = 2; };
  class Ammo_VTX: Ammunition_Base { scope = 2; };
};
class CfgAmmo { class Bullet_Base; class Bullet_VTX: Bullet_Base { hit = 10; }; };
class CfgVehicles {
  class Clothing;
  class Inventory_Base;
  class VTX_Jacket: Clothing { scope = 2; inventorySlot[] = {"Body"}; displayName = "Jacket"; };
  class VTX_Bag: Clothing { scope = 2; inventorySlot[] = {"Back"}; };
  class VTX_Bandage: Inventory_Base { scope = 2; };
  class VTX_Orphan: SomeUnknownParent { displayName = "Orphan"; };
  class VTX_Thing: Inventory_Base { scope = 2; };
};
`;

describe('LZSS', () => {
  it('round-trips repetitive and random data and verifies checksum', () => {
    const text = enc.encode('class A { scope = 2; }; '.repeat(500));
    const c = lzssCompress(text);
    expect(c.length).toBeLessThan(text.length / 4);
    expect(lzssDecompress(c, text.length)).toEqual(text);
    const rnd = new Uint8Array(5000).map(() => Math.floor(Math.random() * 256));
    expect(lzssDecompress(lzssCompress(rnd), rnd.length)).toEqual(rnd);
    const bad = lzssCompress(text);
    bad[bad.length - 1] ^= 0xff;
    expect(() => lzssDecompress(bad, text.length)).toThrow(/Checksum/);
  });
  it('enforces decompression limits and truncated input', () => {
    expect(() => lzssDecompress(new Uint8Array([0xff, 1]), 10_000_000, 1000)).toThrow(/limit/);
    expect(() => lzssDecompress(new Uint8Array([0xff, 1]), 50)).toThrow(/ended early/);
  });
});

describe('PBO reader', () => {
  it('reads product properties, plain and compressed entries', () => {
    const pbo = writePbo(
      [
        { name: 'vtx/config.cpp', data: enc.encode(MOD_CPP), compress: true },
        { name: 'vtx/data/readme.txt', data: enc.encode('hello') },
      ],
      { prefix: 'vtx' },
    );
    const a = readPbo(pbo);
    expect(a.properties.prefix).toBe('vtx');
    expect(a.entries.map((e) => e.name)).toEqual(['vtx/config.cpp', 'vtx/data/readme.txt']);
    expect(a.entries[0].compressed).toBe(true);
    expect(new TextDecoder().decode(extractEntry(pbo, a.entries[0]))).toBe(MOD_CPP);
    expect(new TextDecoder().decode(extractEntry(pbo, a.entries[1]))).toBe('hello');
  });
  it('rejects truncated / malformed archives', () => {
    const pbo = writePbo([{ name: 'config.cpp', data: enc.encode(MOD_CPP) }]);
    expect(() => readPbo(pbo.subarray(0, 40))).toThrow(PboError);
    expect(() => readPbo(new Uint8Array([1, 2, 3]))).toThrow(PboError);
  });
});

describe('config parsing', () => {
  it('parses config.cpp with defines, arrays, inheritance and externs', () => {
    const { root } = parseConfigCpp(MOD_CPP);
    const w = root.classes.find((c) => c.name === 'CfgWeapons')!;
    expect(w.classes[0]).toMatchObject({ name: 'Rifle_Base', extern: true });
    expect(w.classes[2]).toMatchObject({ name: 'VTX_Rifle', parent: 'VTX_Rifle_Base', props: { scope: 2, displayName: 'VTX Rifle' } });
    const p = root.classes[0].classes[0];
    expect(p.props.requiredAddons).toEqual(['DZ_Data', 'DZ_Weapons_Firearms']);
  });
  it('resolves #include from inside the PBO', () => {
    const { root } = parseConfigCpp('#include "inc.hpp"\nclass B {};', { resolveInclude: (p) => (p === 'inc.hpp' ? 'class A { x = 1; };' : undefined) });
    expect(root.classes.map((c) => c.name)).toEqual(['A', 'B']);
  });
  it('encodes and decodes binarized config (raP)', () => {
    const { root } = parseConfigCpp(MOD_CPP);
    const bin = encodeRap(root);
    const back = decodeRap(bin);
    const w = back.classes.find((c) => c.name === 'CfgWeapons')!;
    expect(w.classes.find((c) => c.name === 'VTX_Rifle')).toMatchObject({ parent: 'VTX_Rifle_Base', props: { scope: 2 } });
    expect(w.classes[0].extern).toBe(true);
    const nested = newClass('');
    nested.props.arr = [1, 'a', [2.5, 'b']];
    expect(decodeRap(encodeRap(nested)).props.arr).toEqual([1, 'a', [2.5, 'b']]);
  });
  it('rejects damaged binarized configs safely', () => {
    const bin = encodeRap(parseConfigCpp(MOD_CPP).root);
    expect(() => decodeRap(bin.subarray(0, bin.length / 2))).toThrow();
    expect(() => decodeRap(enc.encode('not a config'))).toThrow(/signature/);
  });
});

describe('analyzer', () => {
  const textPbo = writePbo([{ name: 'vtx/config.cpp', data: enc.encode(MOD_CPP), compress: true }], { prefix: 'vtx' });
  it('classifies spawnability, categories and dependencies', () => {
    const r = analyzePbos([{ name: 'vtx.pbo', bytes: textPbo }]);
    const by = Object.fromEntries(r.items.map((i) => [i.name, i]));
    expect(by.VTX_Rifle).toMatchObject({ spawn: 'spawnable', category: 'Weapons', dependency: 'vanilla', section: 'CfgWeapons' });
    expect(by.VTX_Rifle_Base.spawn).toBe('abstract');
    expect(by.VTX_Rifle_Hidden.spawn).toBe('hidden');
    expect(by.Mag_VTX_30Rnd.category).toBe('Magazines');
    expect(by.Ammo_VTX.category).toBe('Ammunition');
    expect(by.Bullet_VTX.spawn).toBe('projectile');
    expect(by.VTX_Jacket.category).toBe('Clothing');
    expect(by.VTX_Bag.category).toBe('Backpacks');
    expect(by.VTX_Bandage.category).toBe('Medical');
    expect(by.VTX_Orphan).toMatchObject({ spawn: 'uncertain', dependency: 'missing' });
    expect(by.VTX_Thing.category).toBe('Miscellaneous');
    expect(r.reports[0].patches[0].requiredAddons).toContain('DZ_Data');
  });
  it('handles multiple PBOs, binarized configs, cross-PBO inheritance and duplicates', () => {
    const base = parseConfigCpp('class CfgVehicles { class Inventory_Base; class VTX_Parent: Inventory_Base { scope = 2; }; class VTX_Thing: Inventory_Base { scope = 2; }; };').root;
    const binPbo = writePbo([{ name: 'other/config.bin', data: encodeRap(base) }]);
    const child = writePbo([{ name: 'c/config.cpp', data: enc.encode('class CfgVehicles { class VTX_Parent; class VTX_Child: VTX_Parent { }; };') }]);
    const r = analyzePbos([
      { name: 'vtx.pbo', bytes: textPbo },
      { name: 'other.pbo', bytes: binPbo },
      { name: 'child.pbo', bytes: child },
    ]);
    const by = Object.fromEntries(r.items.map((i) => [i.name, i]));
    expect(by.VTX_Child).toMatchObject({ spawn: 'spawnable', scopeInherited: true, dependency: 'vanilla' });
    expect(by.VTX_Thing.duplicateOf).toEqual(['vtx.pbo', 'other.pbo']);
    expect(r.reports[1].configs[0]).toMatchObject({ kind: 'bin', status: 'ok' });
  });
  it('reports damaged archives without crashing', () => {
    const r = analyzePbos([{ name: 'bad.pbo', bytes: new Uint8Array([0x41, 0x42, 0, 1, 2]) }]);
    expect(r.reports[0].error).toBeTruthy();
    expect(r.items).toHaveLength(0);
  });
  it('handles a large config quickly', () => {
    const big = 'class CfgVehicles { class Inventory_Base; ' + Array.from({ length: 20000 }, (_, i) => `class Item_${i}: Inventory_Base { scope = 2; displayName = "Item ${i}"; };`).join('\n') + '};';
    const t = Date.now();
    const r = analyzePbos([{ name: 'big.pbo', bytes: writePbo([{ name: 'config.cpp', data: enc.encode(big), compress: true }]) }]);
    expect(r.items).toHaveLength(20000);
    expect(Date.now() - t).toBeLessThan(15000);
  });
});

describe('classname lists', () => {
  it('parses txt, csv and json', () => {
    expect(parseClassnameList('A\nB\n\nC')).toEqual(['A', 'B', 'C']);
    expect(parseClassnameList('classname,category\nA,x\nB,y', 'l.csv')).toEqual(['A', 'B']);
    expect(parseClassnameList('["A",{"classname":"B"}]', 'l.json')).toEqual(['A', 'B']);
  });
});
