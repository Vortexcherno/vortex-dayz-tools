import { Card, PageHeader } from '../components/ui';
import { FIELD_HELP, FIELD_LABELS, FLAG_HELP, FLAG_KEYS, NUMERIC_FIELDS } from '../lib/typesxml';

const sections: { id: string; title: string; body: JSX.Element }[] = [
  {
    id: 'workflow',
    title: 'Workflow',
    body: (
      <ol className="list-decimal space-y-1 pl-5">
        <li><b>PBO Analyzer</b> — drop the mod's PBO files (and any PBOs it depends on). Configs are decoded locally.</li>
        <li><b>Class Names</b> — review classes. By default only <i>spawnable</i> (scope = 2) items are shown. Fix categories, then send the selection to the generator.</li>
        <li><b>Types Generator</b> — choose economy values or category presets, then send the entries to Adjust Types Files.</li>
        <li><b>Adjust Types Files</b> — merge with your existing types.xml, bulk edit, set usages and tiers.</li>
        <li><b>XML Validator</b> — check the result, apply safe fixes, then export.</li>
      </ol>
    ),
  },
  {
    id: 'pbo',
    title: 'PBO support and limitations',
    body: (
      <ul className="list-disc space-y-1 pl-5">
        <li>Reads standard PBO headers, product properties (prefix) and both stored and LZSS-compressed entries. Decompression is size-limited and checksum-verified.</li>
        <li>config.bin (binarized, “raP”) is decoded; config.cpp is parsed with a lightweight preprocessor that supports comments, <code>#include</code> of files inside the same PBO, object-like <code>#define</code> and <code>#ifdef</code>. Function-like macros are not expanded and are reported.</li>
        <li>Encrypted, obfuscated or deliberately damaged archives are reported as protected or damaged. The tool does not attempt to bypass protection.</li>
        <li>Inheritance is resolved across all PBOs loaded together. When a parent is a known vanilla base class (e.g. <code>Rifle_Base</code>, <code>Clothing</code>) it is marked “Vanilla parent”. Unknown parents are marked “Missing parent” and the item is flagged as uncertain.</li>
        <li>Scripts inside PBOs are never executed. Only config files are read.</li>
        <li>Spawnability: scope 2 = spawnable, scope 1 = hidden, scope 0 or a *_Base / *ColorBase name = base class, CfgAmmo = projectile definition. Categories are inferred from the section, vanilla parent classes, inventory slots and name patterns — always review them.</li>
      </ul>
    ),
  },
  {
    id: 'fields',
    title: 'types.xml field reference',
    body: (
      <div className="space-y-3">
        <table className="w-full text-sm">
          <tbody>
            {NUMERIC_FIELDS.map((f) => (
              <tr key={f} className="border-t border-line">
                <td className="td w-40 font-mono">&lt;{f}&gt;</td>
                <td className="td text-muted">{FIELD_LABELS[f]} — {FIELD_HELP[f]}</td>
              </tr>
            ))}
            {FLAG_KEYS.map((k) => (
              <tr key={k} className="border-t border-line">
                <td className="td font-mono">{k}</td>
                <td className="td text-muted">{FLAG_HELP[k]}</td>
              </tr>
            ))}
            <tr className="border-t border-line"><td className="td font-mono">&lt;category&gt;</td><td className="td text-muted">One economy category from cfglimitsdefinition.xml.</td></tr>
            <tr className="border-t border-line"><td className="td font-mono">&lt;usage&gt;</td><td className="td text-muted">Where the item spawns. <code>name=</code> for a single flag, <code>user=</code> for a group from cfglimitsdefinitionuser.xml.</td></tr>
            <tr className="border-t border-line"><td className="td font-mono">&lt;value&gt;</td><td className="td text-muted">Map tier/area value (e.g. Tier1–Tier4, Unique). Livonia defines only Tier1–Tier3.</td></tr>
            <tr className="border-t border-line"><td className="td font-mono">&lt;tag&gt;</td><td className="td text-muted">Spawn point type: floor, shelves or ground.</td></tr>
          </tbody>
        </table>
        <p className="text-sm text-muted">There is no separate “maximum” element: <code>nominal</code> is the target population.</p>
      </div>
    ),
  },
  {
    id: 'bulk',
    title: 'Bulk editing rules',
    body: (
      <ul className="list-disc space-y-1 pl-5">
        <li>Only fields set to something other than “Leave unchanged” are modified. Setting a value to 0 or a flag to 0 is an explicit change.</li>
        <li>Increase, decrease and % adjustments round to whole numbers, never go below 0, clamp quantities to 0–100, and leave -1 quantities and missing fields alone.</li>
        <li>Every bulk edit shows a before/after preview and can be undone.</li>
      </ul>
    ),
  },
  {
    id: 'export',
    title: 'Merging, exporting and preservation',
    body: (
      <ul className="list-disc space-y-1 pl-5">
        <li>Importing a second file detects identical entries (ignored), new entries (added) and conflicts. Resolve each conflict by keeping the original, keeping the imported entry, picking field by field, or skipping it.</li>
        <li>Unknown attributes and child elements, and comments before a <code>&lt;type&gt;</code>, are preserved on export. Values are XML-escaped.</li>
        <li>Imported files are never modified. Download the originals any time from Backups.</li>
        <li>Exports: all, selected, filtered, modified only, per source file, or one combined types.xml.</li>
      </ul>
    ),
  },
  {
    id: 'security',
    title: 'Security',
    body: (
      <ul className="list-disc space-y-1 pl-5">
        <li>XML is parsed by a strict built-in parser. DOCTYPE declarations and custom entities are rejected, so external entity (XXE) and entity-expansion attacks are impossible. Nesting depth and file size are bounded.</li>
        <li>PBO parsing checks every offset and size against the file, limits entry counts and decompressed sizes, and detects circular class references.</li>
        <li>Downloaded filenames are sanitized.</li>
      </ul>
    ),
  },
  {
    id: 'maps',
    title: 'Map profiles',
    body: (
      <p>
        Every DayZ map listed on iZurvive has a profile built from that map's own cfglimitsdefinition.xml and cfglimitsdefinitionuser.xml, with its source repository, file paths, revision and verification date. Statuses: Verified (retrieved and validated), User imported (from your server), Outdated (authentic but the source predates 2024), Unverified, and Missing (files could not be obtained). A missing map never borrows another map's values: map-specific checks are switched off and you are told why. Import your own files, a mission folder, a ZIP or a GitHub repository on the Map Profiles page.
      </p>
    ),
  },
];

export default function Docs() {
  return (
    <div>
      <PageHeader title="Documentation" subtitle="How the tools work, what they support, and where their limits are." />
      <nav className="mb-4 flex flex-wrap gap-2">
        {sections.map((s) => (
          <a key={s.id} href={`#/docs`} onClick={(e) => { e.preventDefault(); document.getElementById(s.id)?.scrollIntoView({ behavior: 'smooth' }); }} className="btn btn-sm">
            {s.title}
          </a>
        ))}
      </nav>
      <div className="grid max-w-5xl gap-4 text-sm leading-relaxed">
        {sections.map((s) => (
          <div id={s.id} key={s.id}>
            <Card title={s.title}>{s.body}</Card>
          </div>
        ))}
      </div>
    </div>
  );
}
