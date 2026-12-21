import { useState } from 'react';
import { Badge, Card, Icon, Modal, PageHeader } from '../components/ui';
import { EconomyForm } from './Generator';
import { isValidPreset, type EconomyPreset, type GenerateOptions } from '../lib/presets';
import { downloadText, stamp } from '../lib/storage';
import { FLAG_KEYS, NUMERIC_FIELDS, FIELD_LABELS } from '../lib/typesxml';
import { allPresets, useActiveProfile, useApp } from '../store/app';

const toForm = (p: EconomyPreset): GenerateOptions => ({ values: { ...p.values }, flags: { ...p.flags }, category: p.category, usages: p.usages ?? [], tiers: p.tiers ?? [], tags: p.tags ?? [] });

function PresetEditor({ initial, onClose }: { initial: EconomyPreset; onClose: () => void }) {
  const { savePreset, toast } = useApp();
  const profile = useActiveProfile();
  const [name, setName] = useState(initial.name);
  const [desc, setDesc] = useState(initial.description);
  const [form, setForm] = useState<GenerateOptions>(toForm(initial));
  return (
    <Modal
      open
      wide
      onClose={onClose}
      title={initial.builtin ? 'New preset' : `Edit ${initial.name}`}
      footer={
        <>
          <button className="btn" onClick={onClose}>
            Cancel
          </button>
          <button
            className="btn-primary"
            disabled={!name.trim()}
            onClick={() => {
              savePreset({ id: initial.builtin ? `p-${Date.now().toString(36)}` : initial.id, name: name.trim(), description: desc, values: form.values, flags: form.flags, category: form.category, usages: form.usages, tiers: form.tiers, tags: form.tags });
              toast('ok', `Saved preset ${name}`);
              onClose();
            }}
          >
            Save preset
          </button>
        </>
      }
    >
      <div className="mb-4 grid gap-3 sm:grid-cols-2">
        <div>
          <label className="label" htmlFor="pr-name">Name</label>
          <input id="pr-name" className="input" value={name} onChange={(e) => setName(e.target.value)} />
        </div>
        <div>
          <label className="label" htmlFor="pr-desc">Description</label>
          <input id="pr-desc" className="input" value={desc} onChange={(e) => setDesc(e.target.value)} />
        </div>
      </div>
      <EconomyForm value={form} onChange={setForm} profile={profile} idPrefix="pr" />
    </Modal>
  );
}

export default function Presets() {
  const { customPresets, deletePreset, savePreset, toast } = useApp();
  const presets = allPresets(customPresets);
  const [editing, setEditing] = useState<EconomyPreset | null>(null);
  const [renaming, setRenaming] = useState<string | null>(null);
  const [newName, setNewName] = useState('');
  return (
    <div>
      <PageHeader
        title="Configuration Presets"
        subtitle="Reusable sets of economy values for the Types Generator. The bundled presets are editable examples to start from, not official DayZ economy configurations. Custom presets are stored in this browser only; export them to keep a copy."
        actions={
          <>
            <label className="btn cursor-pointer">
              <Icon name="upload" /> Import
              <input
                type="file"
                accept=".json"
                className="hidden"
                onChange={async (e) => {
                  const f = e.target.files?.[0];
                  e.target.value = '';
                  if (!f) return;
                  try {
                    const data = JSON.parse(await f.text());
                    const list = (Array.isArray(data) ? data : [data]).filter(isValidPreset);
                    list.forEach((p, i) => savePreset({ ...p, id: `p-${Date.now().toString(36)}${i}`, builtin: false }));
                    toast(list.length ? 'ok' : 'error', list.length ? `Imported ${list.length} preset(s)` : 'No valid presets found in that file');
                  } catch {
                    toast('error', 'That file is not valid JSON');
                  }
                }}
              />
            </label>
            <button className="btn" disabled={!customPresets.length} onClick={() => downloadText(`vortex-presets-${stamp()}.json`, JSON.stringify(customPresets, null, 2), 'application/json')}>
              <Icon name="download" /> Export custom
            </button>
            <button className="btn-primary" onClick={() => setEditing({ ...presets[0], builtin: true, name: 'New preset', description: '' })}>
              <Icon name="plus" /> New preset
            </button>
          </>
        }
      />
      <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
        {presets.map((p) => (
          <Card
            key={p.id}
            title={
              renaming === p.id ? (
                <form
                  className="flex gap-1"
                  onSubmit={(e) => {
                    e.preventDefault();
                    if (newName.trim()) savePreset({ ...p, name: newName.trim() });
                    setRenaming(null);
                  }}
                >
                  <input autoFocus className="input h-7" value={newName} onChange={(e) => setNewName(e.target.value)} aria-label="New name" />
                  <button className="btn btn-sm">OK</button>
                </form>
              ) : (
                <span className="flex items-center gap-2">
                  {p.name} {p.builtin ? <Badge>Example</Badge> : <Badge tone="ok">Custom</Badge>}
                </span>
              )
            }
          >
            <p className="mb-2 text-sm text-muted">{p.description}</p>
            <div className="grid grid-cols-4 gap-1 text-xs">
              {NUMERIC_FIELDS.map((f) => (
                <div key={f} className="rounded bg-panel2 px-1.5 py-1">
                  <div className="text-[10px] text-muted">{FIELD_LABELS[f]}</div>
                  <div className="tabular-nums">{p.values[f]}</div>
                </div>
              ))}
              <div className="rounded bg-panel2 px-1.5 py-1" title={FLAG_KEYS.join(' / ')}>
                <div className="text-[10px] text-muted">Flags</div>
                <div className="font-mono">{FLAG_KEYS.map((k) => (p.flags[k] ? 1 : 0)).join('')}</div>
              </div>
            </div>
            {(p.category || p.usages?.length || p.tiers?.length) && (
              <div className="mt-2 text-xs text-muted">
                {[p.category, ...(p.usages ?? []), ...(p.tiers ?? []), ...(p.tags ?? [])].filter(Boolean).join(' · ')}
              </div>
            )}
            <div className="mt-3 flex flex-wrap gap-2">
              {!p.builtin && (
                <button className="btn btn-sm" onClick={() => setEditing(p)}>
                  Edit
                </button>
              )}
              {!p.builtin && (
                <button
                  className="btn btn-sm"
                  onClick={() => {
                    setRenaming(p.id);
                    setNewName(p.name);
                  }}
                >
                  Rename
                </button>
              )}
              <button
                className="btn btn-sm"
                onClick={() => {
                  savePreset({ ...p, id: `p-${Date.now().toString(36)}`, name: `${p.name} copy`, builtin: false });
                  toast('ok', 'Preset duplicated');
                }}
              >
                Duplicate
              </button>
              <button className="btn btn-sm" onClick={() => downloadText(`preset-${p.id}.json`, JSON.stringify(p, null, 2), 'application/json')}>
                Export
              </button>
              {!p.builtin && (
                <button className="btn-danger btn-sm" onClick={() => deletePreset(p.id)}>
                  Delete
                </button>
              )}
            </div>
          </Card>
        ))}
      </div>
      {editing && <PresetEditor initial={editing} onClose={() => setEditing(null)} />}
    </div>
  );
}
