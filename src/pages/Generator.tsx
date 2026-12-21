import { useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Card, DropZone, Empty, Icon, MultiSelect, NumberInput, PageHeader, Tip, MapStatusBanner } from '../components/ui';
import { ITEM_CATEGORIES, parseClassnameList, type ItemCategory } from '../lib/analyzer';
import { CATEGORY_PRESET_MAP, CATEGORY_XML_MAP, GENERIC_DEFAULTS, GENERIC_FLAGS, generateEntry, type EconomyPreset, type GenerateOptions } from '../lib/presets';
import { friendly, profileUsageOptions, profileValueOptions, type MapProfile } from '../lib/profiles';
import { copyText, downloadText, stamp } from '../lib/storage';
import { FIELD_HELP, FIELD_LABELS, FLAG_HELP, FLAG_KEYS, NUMERIC_FIELDS, serializeTypes, type TypeEntry } from '../lib/typesxml';
import { allPresets, useActiveProfile, useApp } from '../store/app';

function filterToProfile(p: EconomyPreset, profile: MapProfile, fallbackCategory?: string): GenerateOptions {
  const us = profileUsageOptions(profile),
    vs = profileValueOptions(profile);
  const cat = p.category ?? fallbackCategory;
  return {
    values: { ...p.values },
    flags: { ...p.flags },
    category: cat && profile.categories.includes(cat) ? cat : undefined,
    usages: (p.usages ?? []).filter((u) => us.includes(u)),
    tiers: (p.tiers ?? []).filter((v) => vs.includes(v)),
    tags: (p.tags ?? []).filter((t) => profile.tags.includes(t)),
  };
}

export function EconomyForm({ value, onChange, profile, idPrefix }: { value: GenerateOptions; onChange: (v: GenerateOptions) => void; profile: MapProfile; idPrefix: string }) {
  return (
    <div className="space-y-4">
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        {NUMERIC_FIELDS.map((f) => (
          <div key={f}>
            <label className="label flex items-center" htmlFor={`${idPrefix}-${f}`}>
              {FIELD_LABELS[f]}
              <Tip text={FIELD_HELP[f]} />
            </label>
            <NumberInput id={`${idPrefix}-${f}`} value={value.values[f]} onChange={(v) => onChange({ ...value, values: { ...value.values, [f]: v ?? 0 } })} />
          </div>
        ))}
      </div>
      <div>
        <div className="label mb-1.5">Economy flags</div>
        <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
          {FLAG_KEYS.map((k) => (
            <label key={k} className="flex items-center gap-2 rounded border border-line px-2 py-1.5 text-sm">
              <input type="checkbox" checked={value.flags[k]} onChange={(e) => onChange({ ...value, flags: { ...value.flags, [k]: e.target.checked } })} />
              <span className="font-mono text-xs">{k}</span>
              <Tip text={FLAG_HELP[k]} />
            </label>
          ))}
        </div>
      </div>
      <div className="grid gap-3 sm:grid-cols-2">
        <div>
          <div className="label mb-1">Category</div>
          <MultiSelect single options={profile.categories} value={value.category ? [value.category] : []} onChange={(v) => onChange({ ...value, category: v[0] })} placeholder="No category" />
        </div>
        <div>
          <div className="label mb-1">Tags</div>
          <MultiSelect options={profile.tags} value={value.tags} onChange={(v) => onChange({ ...value, tags: v })} placeholder="No tags" />
        </div>
        <div>
          <div className="label mb-1">Usage locations</div>
          <MultiSelect options={profileUsageOptions(profile)} value={value.usages} onChange={(v) => onChange({ ...value, usages: v })} labelFor={friendly} placeholder="No usage" />
        </div>
        <div>
          <div className="label mb-1">Tiers / values</div>
          <MultiSelect options={profileValueOptions(profile)} value={value.tiers} onChange={(v) => onChange({ ...value, tiers: v })} labelFor={friendly} placeholder="No tiers" />
        </div>
      </div>
      {profile.needsImport && <p className="text-xs text-warn">{profile.name}'s definitions aren't available right now, so categories, usages, tiers and tags can't be offered. Nothing from another map is used in their place.</p>}
    </div>
  );
}

export default function Generator() {
  const nav = useNavigate();
  const { generatorItems: items, setGeneratorItems, customPresets, toast, entries, commit, bumpGenerated } = useApp();
  const profile = useActiveProfile();
  const presets = allPresets(customPresets);
  const [input, setInput] = useState('');
  const [mode, setMode] = useState<'uniform' | 'category'>('uniform');
  const [form, setForm] = useState<GenerateOptions>({ values: { ...GENERIC_DEFAULTS }, flags: { ...GENERIC_FLAGS }, usages: [], tiers: [], tags: [] });
  const [catMap, setCatMap] = useState<Record<string, string>>({ ...CATEGORY_PRESET_MAP });
  const [presetId, setPresetId] = useState<string[]>([]);

  const generated: TypeEntry[] = useMemo(() => {
    return items.map((it) => {
      if (mode === 'uniform') return generateEntry(it.name, form);
      const pid = catMap[it.category ?? 'Unknown'] ?? 'generic';
      const preset = presets.find((p) => p.id === pid) ?? presets[0];
      return generateEntry(it.name, filterToProfile(preset, profile, it.category ? CATEGORY_XML_MAP[it.category] : undefined));
    });
  }, [items, mode, form, catMap, presets, profile]);
  const xml = useMemo(() => serializeTypes(generated), [generated]);
  const previewXml = useMemo(() => (generated.length > 150 ? serializeTypes(generated.slice(0, 150)).replace('</types>', `    <!-- …${generated.length - 150} more entries not shown in the preview -->\n</types>`) : xml), [generated, xml]);

  const addNames = (names: string[]) => {
    const existing = new Set(items.map((i) => i.name));
    const fresh = names.filter((n) => !existing.has(n));
    setGeneratorItems([...items, ...fresh.map((name) => ({ name }))]);
    toast(fresh.length ? 'ok' : 'info', fresh.length ? `Added ${fresh.length} classnames${names.length - fresh.length ? ` (${names.length - fresh.length} already listed)` : ''}` : 'No new valid classnames found');
  };
  const categoriesInUse = [...new Set(items.map((i) => i.category ?? 'Unknown'))] as ItemCategory[];

  const sendToAdjust = () => {
    const have = new Set(entries.map((e) => e.name));
    const fresh = generated.filter((g) => !have.has(g.name));
    commit([...entries, ...fresh]);
    bumpGenerated(fresh.length);
    toast('ok', `Added ${fresh.length} entries to Adjust Types Files${generated.length - fresh.length ? `; skipped ${generated.length - fresh.length} that already exist there` : ''}`);
    nav('/adjust');
  };

  return (
    <div>
      <PageHeader
        title="Types Generator"
        subtitle="Build types.xml entries from classnames. Default values are editable application defaults, not official recommendations. Only categories, usages, tiers and tags defined by the active map profile can be assigned."
        actions={
          <>
            <button className="btn" disabled={!items.length} onClick={async () => ((await copyText(xml)) ? toast('ok', 'XML copied') : toast('error', 'Clipboard unavailable'))}>
              <Icon name="copy" /> Copy XML
            </button>
            <button
              className="btn"
              disabled={!items.length}
              onClick={() => {
                downloadText(`types-generated-${stamp()}.xml`, xml);
                bumpGenerated(generated.length);
              }}
            >
              <Icon name="download" /> Download
            </button>
            <button className="btn-primary" disabled={!items.length} onClick={sendToAdjust}>
              Send to Adjust Types Files <Icon name="arrow" />
            </button>
          </>
        }
      />
      <MapStatusBanner />
      <div className="grid gap-4 xl:grid-cols-[minmax(300px,380px)_1fr]">
        <div className="space-y-4">
          <Card title={`Classnames (${items.length})`} actions={items.length > 0 && <button className="btn btn-sm" onClick={() => setGeneratorItems([])}>Clear</button>}>
            <textarea className="input h-24 py-2 font-mono text-xs" placeholder={'One classname per line, or separated by spaces/commas\nVTX_Rifle\nVTX_Jacket'} value={input} onChange={(e) => setInput(e.target.value)} aria-label="Classnames to add" />
            <div className="mt-2 flex gap-2">
              <button
                className="btn-primary btn-sm"
                disabled={!input.trim()}
                onClick={() => {
                  addNames(parseClassnameList(input.replace(/,/g, '\n')));
                  setInput('');
                }}
              >
                <Icon name="plus" className="h-3.5 w-3.5" /> Add
              </button>
              <button className="btn btn-sm" onClick={() => nav('/classnames')}>
                From Class Names
              </button>
            </div>
            <div className="mt-3">
              <DropZone compact accept=".txt,.csv,.json" title="Import TXT, CSV or JSON list" onFiles={async (fs) => addNames((await Promise.all(fs.map(async (f) => parseClassnameList(await f.text(), f.name)))).flat())} />
            </div>
            {items.length > 0 && (
              <ul className="mt-3 max-h-80 divide-y divide-line overflow-auto rounded border border-line">
                {items.map((it, idx) => (
                  <li key={it.name} className="flex items-center gap-2 px-2 py-1">
                    <span className="min-w-0 flex-1 truncate font-mono text-xs">{it.name}</span>
                    <select
                      className="h-7 rounded border border-line bg-bg px-1 text-xs"
                      value={it.category ?? 'Unknown'}
                      aria-label={`Category for ${it.name}`}
                      onChange={(e) => {
                        const n = [...items];
                        n[idx] = { ...it, category: e.target.value as ItemCategory };
                        setGeneratorItems(n);
                      }}
                    >
                      {ITEM_CATEGORIES.map((c) => (
                        <option key={c}>{c}</option>
                      ))}
                    </select>
                    <button className="text-muted hover:text-bad" aria-label={`Remove ${it.name}`} onClick={() => setGeneratorItems(items.filter((_, i) => i !== idx))}>
                      <Icon name="x" className="h-3.5 w-3.5" />
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </Card>
        </div>

        <div className="min-w-0 space-y-4">
          <Card
            title="Economy settings"
            actions={
              <div className="flex rounded-md border border-line p-0.5 text-xs">
                {(['uniform', 'category'] as const).map((m) => (
                  <button key={m} className={`rounded px-2.5 py-1 ${mode === m ? 'bg-accent/15 text-accent' : 'text-muted'}`} onClick={() => setMode(m)}>
                    {m === 'uniform' ? 'Same for all items' : 'Category presets'}
                  </button>
                ))}
              </div>
            }
          >
            {mode === 'uniform' ? (
              <>
                <div className="mb-4 flex flex-wrap items-end gap-2">
                  <div className="w-64">
                    <div className="label mb-1">Start from a preset</div>
                    <MultiSelect single options={presets.map((p) => p.id)} labelFor={(id) => presets.find((p) => p.id === id)?.name ?? id} value={presetId} onChange={setPresetId} placeholder="Choose preset…" />
                  </div>
                  <button
                    className="btn"
                    disabled={!presetId.length}
                    onClick={() => {
                      const p = presets.find((x) => x.id === presetId[0]);
                      if (p) {
                        setForm(filterToProfile(p, profile));
                        toast('ok', `Applied preset "${p.name}"`);
                      }
                    }}
                  >
                    Apply preset
                  </button>
                </div>
                <EconomyForm value={form} onChange={setForm} profile={profile} idPrefix="gen" />
              </>
            ) : (
              <div>
                <p className="mb-3 text-sm text-muted">Each item uses the preset mapped to its category. Preset categories, usages, tiers and tags that the {profile.name} profile does not define are left out.</p>
                {categoriesInUse.length ? (
                  <div className="grid gap-2 sm:grid-cols-2">
                    {categoriesInUse.map((c) => (
                      <label key={c} className="flex items-center gap-2 rounded border border-line px-2 py-1.5 text-sm">
                        <span className="w-32 shrink-0">{c}</span>
                        <select className="input h-8" value={catMap[c] ?? 'generic'} onChange={(e) => setCatMap({ ...catMap, [c]: e.target.value })}>
                          {presets.map((p) => (
                            <option key={p.id} value={p.id}>
                              {p.name}
                            </option>
                          ))}
                        </select>
                      </label>
                    ))}
                  </div>
                ) : (
                  <p className="text-sm text-muted">Add classnames to map their categories to presets.</p>
                )}
                <p className="mt-3 text-xs text-muted">Edit or create presets on the Configuration Presets page.</p>
              </div>
            )}
          </Card>

          <Card title="XML preview" bodyClass="p-0">
            {items.length ? (
              <pre className="max-h-[520px] overflow-auto p-4 font-mono text-xs leading-relaxed text-fg/90">{previewXml}</pre>
            ) : (
              <Empty icon="wand" title="Nothing to generate yet">
                Add classnames on the left, or send selected items from Class Names.
              </Empty>
            )}
          </Card>
        </div>
      </div>
    </div>
  );
}
