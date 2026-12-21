import { decodeRap, getProp, isRap, parseConfigCpp, type CfgClass, type CfgValue } from './config';
import { DEFAULT_PBO_LIMITS, PboError, extractEntry, readPbo, type PboLimits } from './pbo';

export const ITEM_CATEGORIES = [
  'Weapons',
  'Ammunition',
  'Magazines',
  'Attachments',
  'Clothing',
  'Backpacks',
  'Food',
  'Drinks',
  'Medical',
  'Tools',
  'Building supplies',
  'Containers',
  'Vehicles',
  'Vehicle parts',
  'Miscellaneous',
  'Unknown',
] as const;
export type ItemCategory = (typeof ITEM_CATEGORIES)[number];

export const SECTIONS = ['CfgVehicles', 'CfgWeapons', 'CfgMagazines', 'CfgAmmo'] as const;
export type Section = (typeof SECTIONS)[number];

export type Spawnability = 'spawnable' | 'hidden' | 'abstract' | 'projectile' | 'world' | 'uncertain';
export type DependencyStatus = 'resolved' | 'vanilla' | 'missing' | 'root';

export const SPAWN_LABELS: Record<Spawnability, string> = {
  spawnable: 'Spawnable',
  hidden: 'Hidden (scope 1)',
  abstract: 'Base / abstract',
  projectile: 'Projectile (CfgAmmo)',
  world: 'World object / AI',
  uncertain: 'Uncertain',
};
export const DEP_LABELS: Record<DependencyStatus, string> = {
  resolved: 'Resolved',
  vanilla: 'Vanilla parent',
  missing: 'Missing parent',
  root: 'No parent',
};

export interface ClassItem {
  id: string;
  name: string;
  displayName: string;
  parent: string;
  category: ItemCategory;
  /** true when the user changed the category manually */
  manualCategory?: boolean;
  scope: number | null;
  scopeInherited: boolean;
  sourcePbo: string;
  section: Section;
  spawn: Spawnability;
  dependency: DependencyStatus;
  /** names of parents in the resolved chain, nearest first */
  chain: string[];
  duplicateOf?: string[];
  notes: string[];
}

export interface PboReport {
  fileName: string;
  size: number;
  prefix?: string;
  properties: Record<string, string>;
  files: { name: string; size: number; compressed: boolean; encrypted: boolean }[];
  configs: { path: string; kind: 'cpp' | 'bin'; status: 'ok' | 'error' | 'skipped'; message?: string }[];
  patches: { name: string; requiredAddons: string[]; units: string[]; weapons: string[] }[];
  warnings: string[];
  error?: string;
  errorKind?: 'damaged' | 'protected' | 'limit';
}

export interface AnalysisResult {
  reports: PboReport[];
  items: ClassItem[];
  stats: { total: number; spawnable: number; uncertain: number; duplicates: number };
}

export interface InputFile {
  name: string;
  bytes: Uint8Array;
}

export interface AnalyzeOptions {
  limits?: PboLimits;
  onProgress?: (fraction: number, message: string) => void;
  isCancelled?: () => boolean;
}

/* ---------- Vanilla knowledge: base classes mods commonly inherit from ---------- */

const VANILLA_CATEGORY: Record<string, ItemCategory> = {
  rifle_base: 'Weapons',
  riflecore: 'Weapons',
  rifleboltfree_base: 'Weapons',
  rifleboltlock_base: 'Weapons',
  riflesingleshot_base: 'Weapons',
  riflesingleshotmanual_base: 'Weapons',
  boltactionrifle_base: 'Weapons',
  boltactionrifle_externalmagazine_base: 'Weapons',
  boltactionrifle_internalmagazine_base: 'Weapons',
  boltrifle_base: 'Weapons',
  pistol_base: 'Weapons',
  shotgun_base: 'Weapons',
  doublebarrel_base: 'Weapons',
  launcher_base: 'Weapons',
  weapon_base: 'Weapons',
  ak74_base: 'Weapons',
  akm_base: 'Weapons',
  m4a1_base: 'Weapons',
  fal_base: 'Weapons',
  sks_base: 'Weapons',
  mosin9130_base: 'Weapons',
  cz527_base: 'Weapons',
  cz61_base: 'Weapons',
  mp5k_base: 'Weapons',
  ump45_base: 'Weapons',
  svd_base: 'Weapons',
  vss_base: 'Weapons',
  aug_base: 'Weapons',
  famas_base: 'Weapons',
  winchester70_base: 'Weapons',
  b95_base: 'Weapons',
  izh18_base: 'Weapons',
  ruger1022_base: 'Weapons',
  repeater_base: 'Weapons',
  magnum_base: 'Weapons',
  deagle_base: 'Weapons',
  fnx45_base: 'Weapons',
  glock19_base: 'Weapons',
  cz75_base: 'Weapons',
  makarovij70_base: 'Weapons',
  mkii_base: 'Weapons',
  colt1911_base: 'Weapons',
  longhorn_base: 'Weapons',
  magazine_base: 'Magazines',
  ammunition_base: 'Ammunition',
  clothing_base: 'Clothing',
  clothing: 'Clothing',
  top_base: 'Clothing',
  pants_base: 'Clothing',
  shoes_base: 'Clothing',
  headgear_base: 'Clothing',
  helmetbase: 'Clothing',
  hatbase: 'Clothing',
  mask_base: 'Clothing',
  gloves_base: 'Clothing',
  vest_base: 'Clothing',
  glasses_base: 'Clothing',
  armband_colorbase: 'Clothing',
  backpack_base: 'Backpacks',
  edible_base: 'Food',
  fruit: 'Food',
  meat: 'Food',
  bottle_base: 'Drinks',
  sodacan_colorbase: 'Drinks',
  canteen: 'Drinks',
  waterbottle: 'Drinks',
  container_base: 'Containers',
  worldcontainer_base: 'Containers',
  deployablecontainer_base: 'Containers',
  tentbase: 'Containers',
  barrel_colorbase: 'Containers',
  carscript: 'Vehicles',
  car: 'Vehicles',
  offroadhatchback: 'Vehicles',
  boatscript: 'Vehicles',
  carwheel: 'Vehicle parts',
  cardoor: 'Vehicle parts',
  carradiator: 'Vehicle parts',
  carbattery: 'Vehicle parts',
  truckbattery: 'Vehicle parts',
  sparkplug: 'Vehicle parts',
  glowplug: 'Vehicle parts',
  headlighth7: 'Vehicle parts',
  itemoptics: 'Attachments',
  itemoptics_base: 'Attachments',
  itemsuppressor: 'Attachments',
  suppressorbase: 'Attachments',
  buttstock_base: 'Attachments',
  handguard_base: 'Attachments',
  bayonet_base: 'Attachments',
  inventory_base: 'Miscellaneous',
  itembase: 'Miscellaneous',
};

/** Vanilla classes that are never loot items. */
const VANILLA_NON_ITEM = new Set(
  [
    'house',
    'housenodestruct',
    'building',
    'buildingbase',
    'buildingsuper',
    'static',
    'man',
    'survivorbase',
    'playerbase',
    'dayzplayer',
    'dayzinfected',
    'zombiebase',
    'zombiemalebase',
    'zombiefemalebase',
    'animalbase',
    'animal_base',
    'dz_lightai',
    'bulletbase',
    'shellbase',
    'grenadecore',
    'default',
  ].map((s) => s.toLowerCase()),
);

const SLOT_CATEGORY: [RegExp, ItemCategory][] = [
  [/^back$/i, 'Backpacks'],
  [/^(body|legs|feet|headgear|mask|gloves|vest|eyewear|hips|armband)$/i, 'Clothing'],
  [/^(weaponoptics|weaponopticsaug|weaponopticscrossbow|weaponmuzzle|weaponmuzzlem4|weaponmuzzleak|weaponbuttstock|weaponbuttstockak|weaponbuttstockm4|weaponhandguard|weaponhandguardak|weaponhandguardm4|weaponflashlight|weaponbayonet|weaponbayonetak|weaponbayonetmosin|weaponbayonetsks|weaponwrap|pistolmuzzle|pistoloptics|pistolflashlight|weaponopticsmosin|weaponopticsak)/i, 'Attachments'],
  [/^(carwheel|truckwheel|cardoor|carradiator|carbattery|truckbattery|sparkplug|glowplug|reflector|hatchback_|sedan_|civsedan|offroad|truck_|v3s|hatchback02)/i, 'Vehicle parts'],
  [/^(shoulder|melee)$/i, 'Weapons'],
];

const NAME_KEYWORDS: [RegExp, ItemCategory][] = [
  [/(bandage|morphine|epinephrine|saline|bloodbag|bloodtest|vitamin|tetracycline|charcoal|painkiller|splint|disinfectant|iodine|medkit|firstaid|antipox|antichem|thermometer|startkitiv|syringe|chelating|purification)/i, 'Medical'],
  [/(nail|plank|woodenlog|metalplate|barbedwire|metalwire|fencekit|watchtowerkit|territoryflagkit|shelterkit|codelock|combinationlock|stone|firewood)/i, 'Building supplies'],
  [/(knife|hatchet|axe|shovel|pickaxe|hammer|pliers|screwdriver|wrench|saw|lockpick|crowbar|flashlight|compass|map$|binoculars|rangefinder|matchbox|lighter|sewingkit|leathersewingkit|whetstone|duct ?tape|electronicrepairkit|toolbox|blowtorch|handdrill)/i, 'Tools'],
  [/(canned|can$|tacticalbacon|bakedbeans|peaches|spaghetti|sardines|tuna|rice|cereal|chips|crackers|powderedmilk|apple|pear|plum|banana|kiwi|orange|tomato|pepper|potato|zucchini|pumpkin|mushroom|steak|meat|fillet|lard)/i, 'Food'],
  [/(soda|water|canteen|bottle|kvass|wine|vodka|beer)/i, 'Drinks'],
  [/(barrel|crate|seachest|woodencrate|tent|stash|protectorcase|ammobox|firstaidkit|smallprotector)/i, 'Containers'],
  [/^(ammo_|ammobox)/i, 'Ammunition'],
  [/^mag_/i, 'Magazines'],
];

function str(v: CfgValue | undefined): string | undefined {
  return typeof v === 'string' ? v : typeof v === 'number' ? String(v) : undefined;
}
function num(v: CfgValue | undefined): number | undefined {
  if (typeof v === 'number') return v;
  if (typeof v === 'string' && /^-?\d+(\.\d+)?$/.test(v.trim())) return parseFloat(v);
  return undefined;
}
function strArray(v: CfgValue | undefined): string[] {
  if (Array.isArray(v)) return v.flat(4).filter((x): x is string => typeof x === 'string');
  if (typeof v === 'string') return [v];
  return [];
}

interface Def {
  cls: CfgClass;
  section: Section;
  source: string;
}

const textDecoder = new TextDecoder('utf-8');

/** Read and decode all configs from a set of PBOs. */
export function extractConfigs(files: InputFile[], opts: AnalyzeOptions = {}): { reports: PboReport[]; roots: { root: CfgClass; source: string }[] } {
  const limits = opts.limits ?? DEFAULT_PBO_LIMITS;
  const reports: PboReport[] = [];
  const roots: { root: CfgClass; source: string }[] = [];
  files.forEach((f, idx) => {
    opts.onProgress?.(idx / files.length, `Reading ${f.name}`);
    if (opts.isCancelled?.()) throw new Error('cancelled');
    const report: PboReport = { fileName: f.name, size: f.bytes.length, properties: {}, files: [], configs: [], patches: [], warnings: [] };
    reports.push(report);
    try {
      const pbo = readPbo(f.bytes, limits);
      report.properties = pbo.properties;
      report.prefix = pbo.properties.prefix;
      report.warnings.push(...pbo.warnings);
      report.files = pbo.entries.map((e) => ({ name: e.name, size: e.compressed ? e.originalSize : e.dataSize, compressed: e.compressed, encrypted: e.encrypted }));
      const byPath = new Map(pbo.entries.map((e) => [e.name.toLowerCase(), e]));
      const textCache = new Map<string, string | undefined>();
      const readText = (path: string): string | undefined => {
        const key = path.toLowerCase();
        if (textCache.has(key)) return textCache.get(key);
        const e = byPath.get(key);
        let txt: string | undefined;
        if (e && !e.encrypted && (e.compressed ? e.originalSize : e.dataSize) < 32 * 1024 * 1024) {
          try {
            txt = textDecoder.decode(extractEntry(f.bytes, e, limits));
          } catch {
            txt = undefined;
          }
        }
        textCache.set(key, txt);
        return txt;
      };
      const prefix = (pbo.properties.prefix ?? '').replace(/\\/g, '/').toLowerCase();
      const resolveInclude = (inc: string, from: string): string | undefined => {
        const clean = inc.replace(/\\/g, '/').replace(/^\/+/, '');
        const dir = from.includes('/') ? from.slice(0, from.lastIndexOf('/') + 1) : '';
        const candidates = [dir + clean, clean];
        if (prefix && clean.toLowerCase().startsWith(prefix + '/')) candidates.push(clean.slice(prefix.length + 1));
        for (const c of candidates) {
          const norm = normalizePath(c);
          const t = readText(norm);
          if (t !== undefined) return t;
        }
        return undefined;
      };
      const configs = pbo.entries.filter((e) => /(^|\/)config\.(cpp|bin)$/i.test(e.name));
      if (!configs.length) report.warnings.push('No config.cpp or config.bin found in this archive.');
      // Prefer config.bin when both exist in the same folder
      const chosen = configs.filter((e) => !(e.name.toLowerCase().endsWith('.cpp') && byPath.has(e.name.toLowerCase().replace(/\.cpp$/, '.bin'))));
      for (const e of configs) if (!chosen.includes(e)) report.configs.push({ path: e.name, kind: 'cpp', status: 'skipped', message: 'config.bin in the same folder was used instead' });
      for (const e of chosen) {
        if (opts.isCancelled?.()) throw new Error('cancelled');
        const isBin = e.name.toLowerCase().endsWith('.bin');
        try {
          if (e.encrypted) throw new PboError('Entry is encrypted', 'protected');
          const data = extractEntry(f.bytes, e, limits);
          let root: CfgClass;
          if (isRap(data)) root = decodeRap(data);
          else if (isBin) throw new Error('config.bin does not have a valid binarized header (damaged or protected)');
          else {
            const res = parseConfigCpp(textDecoder.decode(data), { fileName: e.name, resolveInclude });
            root = res.root;
            report.warnings.push(...res.warnings.map((w) => `${e.name}: ${w}`));
          }
          roots.push({ root, source: f.name });
          report.configs.push({ path: e.name, kind: isBin ? 'bin' : 'cpp', status: 'ok' });
          const patches = root.classes.find((c) => c.name.toLowerCase() === 'cfgpatches');
          for (const p of patches?.classes ?? [])
            report.patches.push({ name: p.name, requiredAddons: strArray(getProp(p, 'requiredAddons')), units: strArray(getProp(p, 'units')), weapons: strArray(getProp(p, 'weapons')) });
        } catch (err) {
          report.configs.push({ path: e.name, kind: isBin ? 'bin' : 'cpp', status: 'error', message: (err as Error).message });
        }
      }
    } catch (err) {
      if ((err as Error).message === 'cancelled') throw err;
      report.error = (err as Error).message;
      report.errorKind = err instanceof PboError ? err.kind : 'damaged';
    }
  });
  return { reports, roots };
}

function normalizePath(p: string): string {
  const parts: string[] = [];
  for (const seg of p.split('/')) {
    if (seg === '..') parts.pop();
    else if (seg && seg !== '.') parts.push(seg);
  }
  return parts.join('/');
}

export function analyzeRoots(roots: { root: CfgClass; source: string }[]): ClassItem[] {
  // Collect definitions per section; key = lowercase name
  const defs = new Map<string, Def[]>();
  const externs = new Set<string>();
  for (const { root, source } of roots) {
    for (const sec of root.classes) {
      const section = SECTIONS.find((s) => s.toLowerCase() === sec.name.toLowerCase());
      if (!section) continue;
      for (const c of sec.classes) {
        const key = `${section}:${c.name.toLowerCase()}`;
        if (c.extern || c.deleted) {
          externs.add(key);
          continue;
        }
        (defs.get(key) ?? defs.set(key, []).get(key)!).push({ cls: c, section, source });
      }
    }
  }

  const lookup = (section: Section, name: string): Def | undefined => {
    const list = defs.get(`${section}:${name.toLowerCase()}`);
    return list?.[list.length - 1];
  };

  const items: ClassItem[] = [];
  let seq = 0;
  for (const [, list] of defs) {
    const def = list[list.length - 1]; // later definitions (patches) win
    const c = def.cls;
    const notes: string[] = [];
    // Merge properties of all definitions (later wins)
    const props: Record<string, CfgValue> = {};
    for (const d of list) Object.assign(props, d.cls.props);
    // Walk inheritance
    const chain: string[] = [];
    let dependency: DependencyStatus = 'root';
    let scope: number | null = num(props.scope) ?? null;
    let scopeInherited = false;
    const getInherited = (key: string): CfgValue | undefined => {
      if (props[key] !== undefined) return props[key];
      for (const k of Object.keys(props)) if (k.toLowerCase() === key.toLowerCase()) return props[k];
      return undefined;
    };
    const inheritedProps: Record<string, CfgValue>[] = [];
    let parentName = list.map((d) => d.cls.parent).filter(Boolean).pop();
    const seen = new Set<string>([c.name.toLowerCase()]);
    let vanillaHit: string | undefined;
    let nonItem = false;
    while (parentName) {
      const lower = parentName.toLowerCase();
      if (seen.has(lower)) {
        notes.push(`Circular inheritance detected at ${parentName}`);
        break;
      }
      seen.add(lower);
      chain.push(parentName);
      if (VANILLA_NON_ITEM.has(lower)) nonItem = true;
      const pd = lookup(def.section, parentName);
      if (!pd) {
        if (VANILLA_CATEGORY[lower] || VANILLA_NON_ITEM.has(lower)) {
          vanillaHit = lower;
          dependency = 'vanilla';
        } else if (externs.has(`${def.section}:${lower}`)) {
          dependency = 'vanilla';
          notes.push(`Parent "${parentName}" is declared externally (defined in another addon, likely vanilla or a dependency)`);
        } else {
          dependency = 'missing';
          notes.push(`Parent class "${parentName}" was not found in the imported files`);
        }
        break;
      }
      dependency = 'resolved';
      inheritedProps.push(pd.cls.props);
      if (scope === null) {
        const s = num(getProp(pd.cls, 'scope'));
        if (s !== undefined) {
          scope = s;
          scopeInherited = true;
        }
      }
      parentName = pd.cls.parent;
    }
    const inh = (key: string): CfgValue | undefined => {
      const own = getInherited(key);
      if (own !== undefined) return own;
      for (const p of inheritedProps) {
        for (const k of Object.keys(p)) if (k.toLowerCase() === key.toLowerCase()) return p[k];
      }
      return undefined;
    };

    const displayName = str(inh('displayName')) ?? '';
    // ----- spawnability
    let spawn: Spawnability;
    if (def.section === 'CfgAmmo') spawn = 'projectile';
    else if (nonItem) spawn = 'world';
    else if (scope === 2) spawn = 'spawnable';
    else if (scope === 1) spawn = 'hidden';
    else if (scope === 0) spawn = 'abstract';
    else if (/(_base|colorbase|_basic)$/i.test(c.name)) spawn = 'abstract';
    else spawn = 'uncertain';
    if (scope === null && spawn === 'uncertain') notes.push(dependency === 'missing' ? 'Scope could not be resolved because a parent class is missing' : 'No scope defined in this class or its loaded parents (DayZ defaults to 0 = not spawnable)');

    // ----- category
    let category: ItemCategory = 'Unknown';
    const chainLower = chain.map((x) => x.toLowerCase());
    if (def.section === 'CfgWeapons') category = 'Weapons';
    else if (def.section === 'CfgAmmo') category = 'Ammunition';
    else if (def.section === 'CfgMagazines') {
      category = chainLower.includes('ammunition_base') || /^ammo_/i.test(c.name) ? 'Ammunition' : 'Magazines';
    } else {
      // Inventory slots are the most specific signal (a backpack inherits from Clothing but uses the Back slot)
      const slots = [...strArray(inh('inventorySlot')), ...strArray(inh('inventorySlots'))];
      for (const [re, cat] of SLOT_CATEGORY)
        if (slots.some((s) => re.test(s))) {
          category = cat;
          break;
        }
      if (category === 'Unknown')
        for (const p of [c.name.toLowerCase(), ...chainLower]) {
          if (VANILLA_CATEGORY[p] && VANILLA_CATEGORY[p] !== 'Miscellaneous') {
            category = VANILLA_CATEGORY[p];
            break;
          }
        }
      if (category === 'Unknown') {
        for (const [re, cat] of NAME_KEYWORDS)
          if (re.test(c.name)) {
            category = cat;
            break;
          }
      }
      if (category === 'Unknown' && (chainLower.some((p) => VANILLA_CATEGORY[p] === 'Miscellaneous') || vanillaHit === 'inventory_base' || vanillaHit === 'itembase')) category = 'Miscellaneous';
      if (category === 'Unknown' && spawn === 'spawnable') category = 'Miscellaneous';
    }
    if (spawn === 'world') category = 'Unknown';

    const sources = [...new Set(list.map((d) => d.source))];
    if (sources.length > 1) notes.push(`Defined in ${sources.length} PBOs: ${sources.join(', ')} (the last one loaded wins)`);
    if (list.length > 1 && sources.length === 1) notes.push(`Defined ${list.length} times in ${sources[0]}`);

    items.push({
      id: `c${++seq}`,
      name: c.name,
      displayName: displayName.replace(/^\$STR_/i, '$STR_'),
      parent: list.map((d) => d.cls.parent).filter(Boolean).pop() ?? '',
      category,
      scope,
      scopeInherited,
      sourcePbo: def.source,
      section: def.section,
      spawn,
      dependency,
      chain,
      duplicateOf: list.length > 1 ? sources : undefined,
      notes,
    });
  }

  // Same classname in different sections (e.g. CfgVehicles and CfgWeapons)
  const byName = new Map<string, ClassItem[]>();
  for (const it of items) (byName.get(it.name.toLowerCase()) ?? byName.set(it.name.toLowerCase(), []).get(it.name.toLowerCase())!).push(it);
  for (const [, group] of byName)
    if (group.length > 1)
      for (const it of group) {
        it.duplicateOf = [...new Set([...(it.duplicateOf ?? []), ...group.filter((g) => g !== it).map((g) => `${g.section} in ${g.sourcePbo}`)])];
        it.notes.push(`Classname also appears in ${group.filter((g) => g !== it).map((g) => g.section).join(', ')}`);
      }

  items.sort((a, b) => a.name.localeCompare(b.name));
  return items;
}

export function analyzePbos(files: InputFile[], opts: AnalyzeOptions = {}): AnalysisResult {
  const { reports, roots } = extractConfigs(files, opts);
  opts.onProgress?.(0.95, 'Resolving inheritance and classifying');
  const items = analyzeRoots(roots);
  opts.onProgress?.(1, 'Done');
  return {
    reports,
    items,
    stats: {
      total: items.length,
      spawnable: items.filter((i) => i.spawn === 'spawnable').length,
      uncertain: items.filter((i) => i.spawn === 'uncertain' || i.dependency === 'missing').length,
      duplicates: items.filter((i) => i.duplicateOf?.length).length,
    },
  };
}

/** Parse a plain classname list (TXT one-per-line, CSV first column / "classname" column, or JSON). */
export function parseClassnameList(text: string, fileName = ''): string[] {
  const t = text.trim();
  const out: string[] = [];
  const push = (s: unknown) => {
    if (typeof s !== 'string') return;
    const v = s.trim().replace(/^"|"$/g, '');
    if (/^[A-Za-z_][\w]*$/.test(v) && !out.includes(v)) out.push(v);
  };
  if (/\.json$/i.test(fileName) || t.startsWith('[') || t.startsWith('{')) {
    try {
      const data = JSON.parse(t);
      const arr = Array.isArray(data) ? data : Array.isArray(data.classnames) ? data.classnames : Array.isArray(data.items) ? data.items : [];
      for (const x of arr) push(typeof x === 'string' ? x : (x?.classname ?? x?.name));
      return out;
    } catch {
      /* fall through */
    }
  }
  const lines = t.split(/\r?\n/);
  const isCsv = /\.csv$/i.test(fileName) || lines.slice(0, 3).some((l) => l.includes(','));
  if (isCsv) {
    const header = lines[0].split(',').map((h) => h.trim().replace(/^"|"$/g, '').toLowerCase());
    const col = Math.max(0, header.findIndex((h) => h === 'classname' || h === 'name' || h === 'class'));
    const start = header.some((h) => ['classname', 'name', 'class'].includes(h)) ? 1 : 0;
    for (const l of lines.slice(start)) push(l.split(',')[col]);
    return out;
  }
  for (const l of lines) for (const w of l.split(/[\s;]+/)) push(w);
  return out;
}
