import { FLAG_KEYS, newUid, type Flags, type NumericField, type TypeEntry } from './typesxml';
import type { ItemCategory } from './analyzer';

export interface EconomyPreset {
  id: string;
  name: string;
  description: string;
  builtin?: boolean;
  values: Record<NumericField, number>;
  flags: Flags;
  /** Optional XML category / usages / values / tags. Only applied when the active map profile defines them. */
  category?: string;
  usages?: string[];
  tiers?: string[];
  tags?: string[];
}

const flags = (bits: string): Flags => Object.fromEntries(FLAG_KEYS.map((k, i) => [k, bits[i] === '1'])) as Flags;

export const GENERIC_DEFAULTS: Record<NumericField, number> = {
  nominal: 10,
  lifetime: 14400,
  restock: 0,
  min: 5,
  quantmin: -1,
  quantmax: -1,
  cost: 100,
};
export const GENERIC_FLAGS: Flags = flags('001000');

const p = (id: string, name: string, description: string, v: Partial<Record<NumericField, number>>, f = '001000', extra: Partial<EconomyPreset> = {}): EconomyPreset => ({
  id,
  name,
  description,
  builtin: true,
  values: { ...GENERIC_DEFAULTS, ...v },
  flags: flags(f),
  ...extra,
});

/** Example presets — editable starting points, NOT official DayZ economy values. */
export const BUILTIN_PRESETS: EconomyPreset[] = [
  p('generic', 'Generic default', 'The application default for new entries.', {}),
  p('vanilla', 'Vanilla-style loot', 'Moderate counts and long lifetimes, similar in spirit to vanilla loot.', { nominal: 8, min: 4, lifetime: 7200 }),
  p('vanillaplus', 'Vanilla Plus', 'About 50% more loot than the vanilla-style example.', { nominal: 12, min: 6, lifetime: 10800 }),
  p('pvp', 'High-loot PvP', 'Plentiful, fast-respawning loot for PvP servers.', { nominal: 25, min: 15, lifetime: 7200, restock: 0 }),
  p('hardcore', 'Hardcore survival', 'Scarce loot with slow restocks.', { nominal: 3, min: 1, lifetime: 3600, restock: 1800 }),
  p('lowloot', 'Low-loot economy', 'Reduced counts across the board.', { nominal: 5, min: 2, lifetime: 7200 }),
  p('weapons', 'Weapons', 'Example weapon defaults: low counts, long lifetime, spawn partly loaded.', { nominal: 5, min: 2, lifetime: 28800, restock: 1800, quantmin: 30, quantmax: 80 }, '001000', { category: 'weapons', tiers: ['Tier3', 'Tier4'], usages: ['Military'] }),
  p('ammo', 'Ammunition', 'Example ammunition defaults.', { nominal: 15, min: 8, lifetime: 14400, quantmin: 20, quantmax: 60 }, '001000', { category: 'weapons' }),
  p('clothing', 'Clothing', 'Example clothing defaults.', { nominal: 10, min: 5, lifetime: 28800 }, '001000', { category: 'clothes', tags: ['shelves'] }),
  p('medical', 'Medical supplies', 'Example medical defaults.', { nominal: 12, min: 6, lifetime: 14400 }, '001000', { category: 'tools', usages: ['Medic'] }),
  p('building', 'Building supplies', 'Example base-building defaults; counted in hoarder storage.', { nominal: 20, min: 10, lifetime: 14400 }, '011000', { category: 'tools', usages: ['Industrial', 'Farm'] }),
  p('containers', 'Containers', 'Example container defaults (barrels, crates, tents).', { nominal: 6, min: 3, lifetime: 3888000 }, '011000', { category: 'containers' }),
  p('vehicles', 'Vehicles', 'Vehicles are usually spawned through events.xml; nominal 0 keeps them out of loot.', { nominal: 0, min: 0, lifetime: 3888000, quantmin: -1, quantmax: -1 }, '000000'),
  p('crafted', 'Crafted only', 'Items that should never spawn as loot.', { nominal: 0, min: 0, lifetime: 14400 }, '000010'),
];

/** Which example preset to suggest for an analyzer category. Editable in the Generator. */
export const CATEGORY_PRESET_MAP: Partial<Record<ItemCategory, string>> = {
  Weapons: 'weapons',
  Ammunition: 'ammo',
  Magazines: 'ammo',
  Attachments: 'weapons',
  Clothing: 'clothing',
  Backpacks: 'clothing',
  Food: 'generic',
  Drinks: 'generic',
  Medical: 'medical',
  Tools: 'generic',
  'Building supplies': 'building',
  Containers: 'containers',
  Vehicles: 'vehicles',
  'Vehicle parts': 'generic',
};

/** Suggested vanilla XML category for an analyzer category (only used if the map profile defines it). */
export const CATEGORY_XML_MAP: Partial<Record<ItemCategory, string>> = {
  Weapons: 'weapons',
  Ammunition: 'weapons',
  Magazines: 'weapons',
  Attachments: 'weapons',
  Clothing: 'clothes',
  Backpacks: 'clothes',
  Food: 'food',
  Drinks: 'food',
  Medical: 'tools',
  Tools: 'tools',
  'Building supplies': 'tools',
  Containers: 'containers',
};

export interface GenerateOptions {
  values: Record<NumericField, number>;
  flags: Flags;
  category?: string;
  usages: string[];
  tiers: string[];
  tags: string[];
}

export function generateEntry(name: string, o: GenerateOptions, sourceFile = 'generated'): TypeEntry {
  return {
    uid: newUid(),
    name,
    ...o.values,
    flags: { ...o.flags },
    category: o.category || undefined,
    usages: [...o.usages],
    values: [...o.tiers],
    tags: [...o.tags],
    sourceFile,
  };
}

export function isValidPreset(x: unknown): x is EconomyPreset {
  if (!x || typeof x !== 'object') return false;
  const o = x as EconomyPreset;
  return typeof o.name === 'string' && !!o.values && typeof o.values.nominal === 'number' && !!o.flags;
}
