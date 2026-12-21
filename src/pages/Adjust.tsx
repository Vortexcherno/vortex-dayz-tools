import { useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Badge, Card, DropZone, Empty, Icon, Menu, Modal, MultiSelect, NumberInput, PageHeader, Tip, MapStatusBanner } from '../components/ui';
import { VirtualTable, useSorted, type Column } from '../components/VirtualTable';
import {
  applyBulkEdit,
  bulkEditIsEmpty,
  diffEntries,
  emptyBulkEdit,
  executeMerge,
  planMerge,
  type BulkEdit,
  type ListOp,
  type MergePlan,
  type NumOp,
  type Resolution,
} from '../lib/edit';
import { friendly, profileUsageOptions, profileValueOptions } from '../lib/profiles';
import { copyText, downloadText, stamp as safeFilenameStamp } from '../lib/storage';
import {
  FIELD_HELP,
  FIELD_LABELS,
  FLAG_HELP,
  FLAG_KEYS,
  NUMERIC_FIELDS,
  cloneEntry,
  isModified,
  newUid,
  parseTypesXml,
  safeFilename,
  serializeTypes,
  type FlagKey,
  type NumericField,
  type TypeEntry,
} from '../lib/typesxml';
import { saveProject, useActiveProfile, useApp } from '../store/app';

const saveTextAs = (name: string, text: string) => downloadText(safeFilename(name, 'types.xml'), text);

/* ------------------------------------------------------------------ */
/* Individual editor                                                   */
/* ------------------------------------------------------------------ */

function EntryEditor({ entry, onClose }: { entry: TypeEntry; onClose: () => void }) {
  const { entries, commit, toast } = useApp();
  const profile = useActiveProfile();
  const [d, setD] = useState<TypeEntry>(() => cloneEntry(entry));
  useEffect(() => setD(cloneEntry(entry)), [entry]);
  const dirty = diffEntries(entry, d).length > 0 || d.name !== entry.name;
  const save = () => {
    if (!d.name.trim()) return toast('error', 'Classname cannot be empty');
    commit(entries.map((e) => (e.uid === d.uid ? d : e)));
    toast('ok', `Saved ${d.name}`);
  };
  return (
    <div className="fixed inset-y-0 right-0 z-40 flex w-full max-w-lg flex-col border-l border-line bg-panel shadow-2xl">
      <header className="flex items-center justify-between gap-2 border-b border-line px-4 py-3">
        <div className="min-w-0">
          <div className="text-xs text-muted">
            Edit item · {entry.sourceFile}
            {entry.line ? ` line ${entry.line}` : ''}
          </div>
          <div className="truncate font-mono">{entry.name}</div>
        </div>
        <button className="btn btn-sm" onClick={onClose} aria-label="Close editor">
          <Icon name="x" />
        </button>
      </header>
      <div className="flex-1 space-y-4 overflow-auto p-4">
        <div>
          <label className="label" htmlFor="ed-name">
            Classname
          </label>
          <input id="ed-name" className="input font-mono" value={d.name} onChange={(e) => setD({ ...d, name: e.target.value })} />
        </div>
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
          {NUMERIC_FIELDS.map((f) => (
            <div key={f}>
              <label className="label flex items-center" htmlFor={`ed-${f}`}>
                {FIELD_LABELS[f]}
                <Tip text={FIELD_HELP[f]} />
              </label>
              <NumberInput
                id={`ed-${f}`}
                value={d[f]}
                placeholder={d.invalid?.[f] ? `"${d.invalid[f]}"` : 'absent'}
                onChange={(v) => {
                  const n = { ...d, [f]: v };
                  if (n.invalid?.[f] !== undefined && v !== undefined) {
                    n.invalid = { ...n.invalid };
                    delete n.invalid[f];
                  }
                  setD(n);
                }}
              />
            </div>
          ))}
        </div>
        <div>
          <div className="label mb-1.5 flex items-center justify-between">
            Economy flags
            {!d.flags && (
              <button className="btn btn-sm" onClick={() => setD({ ...d, flags: Object.fromEntries(FLAG_KEYS.map((k) => [k, k === 'count_in_map'])) as TypeEntry['flags'] })}>
                Add flags element
              </button>
            )}
          </div>
          {d.flags && (
            <div className="grid grid-cols-2 gap-2">
              {FLAG_KEYS.map((k) => (
                <label key={k} className="flex items-center gap-2 rounded border border-line px-2 py-1.5">
                  <input type="checkbox" checked={d.flags![k]} onChange={(e) => setD({ ...d, flags: { ...d.flags!, [k]: e.target.checked } })} />
                  <span className="font-mono text-xs">{k}</span>
                  <Tip text={FLAG_HELP[k]} />
                  {d.flagsExtra?.[k] !== undefined && <Badge tone="bad">“{d.flagsExtra[k]}”</Badge>}
                </label>
              ))}
            </div>
          )}
        </div>
        <div>
          <div className="label mb-1">Category</div>
          <MultiSelect single options={profile.categories} value={d.category ? [d.category] : []} onChange={(v) => setD({ ...d, category: v[0] })} placeholder="No category" />
        </div>
        <div>
          <div className="label mb-1">Usage locations</div>
          <MultiSelect options={profileUsageOptions(profile)} value={d.usages} labelFor={friendly} onChange={(v) => setD({ ...d, usages: v })} placeholder="None" />
        </div>
        <div>
          <div className="label mb-1">Tiers / values</div>
          <MultiSelect options={profileValueOptions(profile)} value={d.values} labelFor={friendly} onChange={(v) => setD({ ...d, values: v })} placeholder="None" />
        </div>
        <div>
          <div className="label mb-1">Tags</div>
          <MultiSelect options={profile.tags} value={d.tags} onChange={(v) => setD({ ...d, tags: v })} placeholder="None" />
        </div>
        {(d.extraXml?.length || d.extraAttrs) && (
          <div className="rounded border border-line bg-panel2 p-3 text-xs">
            <div className="mb-1 font-medium">Preserved custom data</div>
            {d.extraAttrs && <div className="font-mono text-muted">attributes: {Object.entries(d.extraAttrs).map(([k, v]) => `${k}="${v}"`).join(' ')}</div>}
            {d.extraXml?.map((x, i) => (
              <pre key={i} className="whitespace-pre-wrap font-mono text-muted">
                {x}
              </pre>
            ))}
          </div>
        )}
      </div>
      <footer className="flex flex-wrap gap-2 border-t border-line px-4 py-3">
        <button
          className="btn-danger"
          onClick={() => {
            commit(entries.filter((e) => e.uid !== entry.uid));
            toast('ok', `Deleted ${entry.name}`);
            onClose();
          }}
        >
          <Icon name="trash" /> Delete
        </button>
        <button
          className="btn"
          onClick={() => {
            const copy = { ...cloneEntry(d), uid: newUid(), name: `${d.name}_copy`, baseline: undefined };
            const idx = entries.findIndex((e) => e.uid === entry.uid);
            const next = [...entries];
            next.splice(idx + 1, 0, copy);
            commit(next);
            toast('ok', 'Duplicated');
          }}
        >
          Duplicate
        </button>
        <span className="flex-1" />
        <button className="btn" disabled={!dirty} onClick={() => setD(cloneEntry(entry))}>
          Reset
        </button>
        <button className="btn-primary" disabled={!dirty} onClick={save}>
          <Icon name="save" /> Save changes
        </button>
      </footer>
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Bulk editor                                                         */
/* ------------------------------------------------------------------ */

function NumOpRow({ field, op, onChange }: { field: NumericField; op: NumOp; onChange: (o: NumOp) => void }) {
  const val = op.mode === 'unchanged' ? undefined : op.value;
  return (
    <div className="grid grid-cols-[110px_1fr_110px] items-center gap-2">
      <span className="flex items-center text-sm">
        {FIELD_LABELS[field]}
        <Tip text={FIELD_HELP[field]} />
      </span>
      <select
        className="input h-8"
        value={op.mode}
        aria-label={`${field} operation`}
        onChange={(e) => {
          const m = e.target.value as NumOp['mode'];
          onChange(m === 'unchanged' ? { mode: 'unchanged' } : { mode: m, value: val ?? 0 });
        }}
      >
        <option value="unchanged">Leave unchanged</option>
        <option value="set">Set to</option>
        <option value="add">Increase by</option>
        <option value="subtract">Decrease by</option>
        <option value="percent">Adjust by %</option>
      </select>
      <NumberInput className="h-8" value={val} onChange={(v) => op.mode !== 'unchanged' && onChange({ ...op, value: v ?? 0 })} placeholder={op.mode === 'unchanged' ? '—' : '0'} />
    </div>
  );
}

function ListOpRow({ label, options, op, onChange, labelFor }: { label: string; options: string[]; op: ListOp; onChange: (o: ListOp) => void; labelFor?: (s: string) => string }) {
  return (
    <div className="grid gap-2 sm:grid-cols-[110px_150px_1fr] sm:items-start">
      <span className="pt-1.5 text-sm">{label}</span>
      <select className="input h-9" value={op.mode} aria-label={`${label} operation`} onChange={(e) => onChange(e.target.value === 'unchanged' ? { mode: 'unchanged' } : { mode: e.target.value as 'add', items: op.mode === 'unchanged' ? [] : op.items })}>
        <option value="unchanged">Leave unchanged</option>
        <option value="add">Add</option>
        <option value="remove">Remove</option>
        <option value="replace">Replace with</option>
      </select>
      <MultiSelect disabled={op.mode === 'unchanged'} options={options} labelFor={labelFor} value={op.mode === 'unchanged' ? [] : op.items} onChange={(items) => op.mode !== 'unchanged' && onChange({ ...op, items })} placeholder={op.mode === 'replace' ? 'Nothing (clears all)' : 'Choose…'} />
    </div>
  );
}

function BulkEditor({ open, onClose, targets }: { open: boolean; onClose: () => void; targets: TypeEntry[] }) {
  const { entries, commit, toast } = useApp();
  const profile = useActiveProfile();
  const [b, setB] = useState<BulkEdit>(emptyBulkEdit);
  const [preview, setPreview] = useState(false);
  useEffect(() => {
    if (open) {
      setB(emptyBulkEdit());
      setPreview(false);
    }
  }, [open]);
  const results = useMemo(() => (preview ? targets.map((t) => ({ before: t, after: applyBulkEdit(t, b) })) : []), [preview, targets, b]);
  const changed = results.filter((r) => diffEntries(r.before, r.after).length);
  const apply = () => {
    const map = new Map(results.map((r) => [r.before.uid, r.after]));
    commit(entries.map((e) => map.get(e.uid) ?? e));
    toast('ok', `Bulk edit applied to ${changed.length} item${changed.length === 1 ? '' : 's'}. Undo with Ctrl+Z.`);
    onClose();
  };
  const setNum = (f: NumericField, o: NumOp) => setB({ ...b, numeric: { ...b.numeric, [f]: o } });
  const setFlag = (k: FlagKey, v: BulkEdit['flags'][FlagKey]) => setB({ ...b, flags: { ...b.flags, [k]: v } });
  return (
    <Modal
      open={open}
      onClose={onClose}
      wide
      title={`Bulk edit ${targets.length} selected item${targets.length === 1 ? '' : 's'}`}
      footer={
        preview ? (
          <>
            <button className="btn" onClick={() => setPreview(false)}>
              Back to edit
            </button>
            <button className="btn-primary" disabled={!changed.length} onClick={apply}>
              Apply to {changed.length} item{changed.length === 1 ? '' : 's'}
            </button>
          </>
        ) : (
          <>
            <button className="btn" onClick={onClose}>
              Cancel
            </button>
            <button className="btn-primary" disabled={bulkEditIsEmpty(b) || !targets.length} onClick={() => setPreview(true)}>
              Preview changes
            </button>
          </>
        )
      }
    >
      {!preview ? (
        <div className="space-y-5">
          <p className="text-sm text-muted">Only fields you change are touched. “Leave unchanged” keeps each item’s current value; “Set to 0” or “Off” changes it. Increase, decrease and % never create a missing field and leave -1 quantities alone.</p>
          <div className="grid gap-x-8 gap-y-2 lg:grid-cols-2">
            {NUMERIC_FIELDS.map((f) => (
              <NumOpRow key={f} field={f} op={b.numeric[f]} onChange={(o) => setNum(f, o)} />
            ))}
          </div>
          <div>
            <div className="label mb-1.5">Economy flags</div>
            <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
              {FLAG_KEYS.map((k) => (
                <div key={k} className="flex items-center justify-between gap-2 rounded border border-line px-2 py-1">
                  <span className="flex items-center font-mono text-xs">
                    {k}
                    <Tip text={FLAG_HELP[k]} />
                  </span>
                  <div className="flex rounded border border-line text-xs" role="radiogroup" aria-label={k}>
                    {(['unchanged', 'on', 'off'] as const).map((v) => (
                      <button key={v} role="radio" aria-checked={b.flags[k] === v} className={`px-2 py-0.5 ${b.flags[k] === v ? 'bg-accent/15 text-accent' : 'text-muted'}`} onClick={() => setFlag(k, v)}>
                        {v === 'unchanged' ? '—' : v === 'on' ? '1' : '0'}
                      </button>
                    ))}
                  </div>
                </div>
              ))}
            </div>
          </div>
          <div className="space-y-2">
            <div className="grid gap-2 sm:grid-cols-[110px_150px_1fr] sm:items-start">
              <span className="pt-1.5 text-sm">Category</span>
              <select className="input h-9" value={b.category.mode} onChange={(e) => setB({ ...b, category: e.target.value === 'set' ? { mode: 'set', value: profile.categories[0] ?? '' } : { mode: e.target.value as 'unchanged' } })}>
                <option value="unchanged">Leave unchanged</option>
                <option value="set">Change to</option>
                <option value="clear">Remove category</option>
              </select>
              <MultiSelect single disabled={b.category.mode !== 'set'} options={profile.categories} value={b.category.mode === 'set' ? [b.category.value] : []} onChange={(v) => v[0] && setB({ ...b, category: { mode: 'set', value: v[0] } })} />
            </div>
            <ListOpRow label="Usage locations" options={profileUsageOptions(profile)} labelFor={friendly} op={b.usages} onChange={(o) => setB({ ...b, usages: o })} />
            <ListOpRow label="Tiers / values" options={profileValueOptions(profile)} labelFor={friendly} op={b.values} onChange={(o) => setB({ ...b, values: o })} />
            <ListOpRow label="Tags" options={profile.tags} op={b.tags} onChange={(o) => setB({ ...b, tags: o })} />
          </div>
        </div>
      ) : (
        <div>
          <p className="mb-3 text-sm">
            <b>{changed.length}</b> of {targets.length} selected items will change. {targets.length - changed.length > 0 && `${targets.length - changed.length} already have these values.`}
          </p>
          <div className="overflow-auto rounded border border-line">
            <table className="w-full text-xs">
              <thead>
                <tr>
                  <th className="th">Classname</th>
                  <th className="th">Field</th>
                  <th className="th">Before</th>
                  <th className="th">After</th>
                </tr>
              </thead>
              <tbody>
                {changed.slice(0, 200).flatMap((r) =>
                  diffEntries(r.before, r.after).map((d, i) => (
                    <tr key={r.before.uid + d.field} className="border-t border-line">
                      <td className="td font-mono">{i === 0 ? r.before.name : ''}</td>
                      <td className="td">{d.field}</td>
                      <td className="td text-muted">{d.before}</td>
                      <td className="td text-accent">{d.after}</td>
                    </tr>
                  )),
                )}
              </tbody>
            </table>
          </div>
          {changed.length > 200 && <p className="mt-2 text-xs text-muted">Showing the first 200 items.</p>}
        </div>
      )}
    </Modal>
  );
}

/* ------------------------------------------------------------------ */
/* Import + merge                                                      */
/* ------------------------------------------------------------------ */

function MergeDialog({ plan, fileNames, onDone }: { plan: MergePlan | null; fileNames: string[]; onDone: (res: Record<string, Resolution> | null) => void }) {
  const [res, setRes] = useState<Record<string, Resolution>>({});
  useEffect(() => setRes({}), [plan]);
  if (!plan) return null;
  const setAll = (r: Resolution) => setRes(Object.fromEntries(plan.conflicts.map((c) => [c.name, r])));
  const label = (r: Resolution | undefined) => (r === undefined || r === 'original' ? 'original' : r === 'imported' ? 'imported' : r === 'skip' ? 'skip' : 'manual');
  return (
    <Modal
      open
      wide
      onClose={() => onDone(null)}
      title={`Merge ${fileNames.join(', ')}`}
      footer={
        <>
          <button className="btn" onClick={() => onDone(null)}>
            Cancel import
          </button>
          <button className="btn-primary" onClick={() => onDone(res)}>
            Merge
          </button>
        </>
      }
    >
      <div className="mb-3 flex flex-wrap gap-2 text-sm">
        <Badge tone="ok">{plan.additions.length} new</Badge>
        <Badge>{plan.identical.length} identical (ignored)</Badge>
        <Badge tone="warn">{plan.conflicts.length} conflicting</Badge>
        {plan.internalDuplicates > 0 && <Badge tone="bad">{plan.internalDuplicates} duplicated inside the imported file</Badge>}
      </div>
      {plan.conflicts.length > 0 && (
        <>
          <div className="mb-2 flex flex-wrap items-center gap-2 text-xs">
            <span className="text-muted">Apply to all conflicts:</span>
            <button className="btn btn-sm" onClick={() => setAll('original')}>
              Keep original
            </button>
            <button className="btn btn-sm" onClick={() => setAll('imported')}>
              Keep imported
            </button>
            <button className="btn btn-sm" onClick={() => setAll('skip')}>
              Skip duplicates
            </button>
          </div>
          <div className="space-y-2">
            {plan.conflicts.map((c) => {
              const r = res[c.name];
              const manual = typeof r === 'object' ? r.manual : null;
              return (
                <div key={c.name} className="rounded border border-line p-2">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="flex-1 font-mono text-sm">{c.name}</span>
                    <span className="text-xs text-muted">
                      {c.existing.sourceFile} → {c.incoming.sourceFile}
                    </span>
                    <select
                      className="input h-8 w-52"
                      value={label(r)}
                      aria-label={`Resolution for ${c.name}`}
                      onChange={(e) => {
                        const v = e.target.value;
                        setRes({ ...res, [c.name]: v === 'manual' ? { manual: Object.fromEntries(c.diffs.map((d) => [d.field, 'original'])) } : (v as Resolution) });
                      }}
                    >
                      <option value="original">Keep original entry</option>
                      <option value="imported">Keep imported entry</option>
                      <option value="manual">Manually resolve</option>
                      <option value="skip">Skip duplicate</option>
                    </select>
                  </div>
                  <table className="mt-2 w-full text-xs">
                    <tbody>
                      {c.diffs.map((d) => (
                        <tr key={d.field} className="border-t border-line/60">
                          <td className="td w-24 text-muted">{d.field}</td>
                          <td className="td">
                            <label className="flex items-center gap-1.5">
                              {manual && <input type="radio" name={c.name + d.field} checked={manual[d.field] === 'original'} onChange={() => setRes({ ...res, [c.name]: { manual: { ...manual, [d.field]: 'original' } } })} />}
                              <span className={!manual && label(r) !== 'imported' ? 'text-fg' : 'text-muted'}>{d.before}</span>
                            </label>
                          </td>
                          <td className="td">
                            <label className="flex items-center gap-1.5">
                              {manual && <input type="radio" name={c.name + d.field} checked={manual[d.field] === 'imported'} onChange={() => setRes({ ...res, [c.name]: { manual: { ...manual, [d.field]: 'imported' } } })} />}
                              <span className={!manual && label(r) === 'imported' ? 'text-accent' : 'text-muted'}>{d.after}</span>
                            </label>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              );
            })}
          </div>
        </>
      )}
      {!plan.conflicts.length && <p className="text-sm text-muted">No conflicts. New entries will be appended to the workspace.</p>}
    </Modal>
  );
}

/* ------------------------------------------------------------------ */
/* Page                                                                */
/* ------------------------------------------------------------------ */

const flagString = (e: TypeEntry) => (e.flags ? FLAG_KEYS.map((k) => (e.flags![k] ? '1' : '0')).join('') : '');

export default function Adjust() {
  const nav = useNavigate();
  const s = useApp();
  const { entries, selection: sel, setSelection, commit, toast, sources, focusUid, setFocus, settings } = s;
  const profile = useActiveProfile();
  const [q, setQ] = useState('');
  const [fCat, setFCat] = useState<string[]>([]);
  const [fSrc, setFSrc] = useState<string[]>([]);
  const [fUse, setFUse] = useState<string[]>([]);
  const [fVal, setFVal] = useState<string[]>([]);
  const [onlyModified, setOnlyModified] = useState(false);
  const [sort, setSort] = useState<{ key: string; dir: 1 | -1 } | undefined>();
  const [editing, setEditing] = useState<string | null>(null);
  const [bulkOpen, setBulkOpen] = useState(false);
  const [pending, setPending] = useState<{ plan: MergePlan; names: string[]; texts: { name: string; text: string; count: number }[] } | null>(null);
  const [selCat, setSelCat] = useState<string[]>([]);
  const [selSrc, setSelSrc] = useState<string[]>([]);

  useEffect(() => {
    if (focusUid && entries.some((e) => e.uid === focusUid)) {
      setEditing(focusUid);
      setQ('');
    }
  }, [focusUid, entries]);

  const catOptions = useMemo(() => [...new Set([...profile.categories, ...entries.map((e) => e.category ?? '(none)')])], [entries, profile]);
  const srcOptions = useMemo(() => [...new Set(entries.map((e) => e.sourceFile))], [entries]);
  const useOptions = useMemo(() => [...new Set([...profileUsageOptions(profile), ...entries.flatMap((e) => e.usages)])], [entries, profile]);
  const valOptions = useMemo(() => [...new Set([...profileValueOptions(profile), ...entries.flatMap((e) => e.values)])], [entries, profile]);

  const filtered = useMemo(() => {
    const ql = q.toLowerCase();
    return entries.filter(
      (e) =>
        (!ql || e.name.toLowerCase().includes(ql)) &&
        (!fCat.length || fCat.includes(e.category ?? '(none)')) &&
        (!fSrc.length || fSrc.includes(e.sourceFile)) &&
        (!fUse.length || fUse.some((u) => e.usages.includes(u))) &&
        (!fVal.length || fVal.some((v) => e.values.includes(v))) &&
        (!onlyModified || isModified(e)),
    );
  }, [entries, q, fCat, fSrc, fUse, fVal, onlyModified]);

  const toggle = (uid: string) => {
    const n = new Set(sel);
    n.has(uid) ? n.delete(uid) : n.add(uid);
    setSelection(n);
  };

  const numCol = (f: NumericField, w = '78px'): Column<TypeEntry> => ({
    key: f,
    width: w,
    align: 'right',
    header: FIELD_LABELS[f].replace('Quantity ', 'Q'),
    sortValue: (r) => r[f] ?? -Infinity,
    render: (r) => (r.invalid?.[f] !== undefined ? <span className="text-bad">{r.invalid[f]}</span> : r[f] ?? <span className="text-muted">—</span>),
  });
  const columns: Column<TypeEntry>[] = [
    {
      key: 'sel',
      width: '40px',
      header: <input type="checkbox" aria-label="Select all shown" checked={filtered.length > 0 && filtered.every((e) => sel.has(e.uid))} onChange={(e) => { const n = new Set(sel); filtered.forEach((r) => (e.target.checked ? n.add(r.uid) : n.delete(r.uid))); setSelection(n); }} />,
      render: (r) => <input type="checkbox" aria-label={`Select ${r.name}`} checked={sel.has(r.uid)} onClick={(e) => e.stopPropagation()} onChange={() => toggle(r.uid)} />,
    },
    { key: 'name', width: 'minmax(200px,2fr)', header: 'Classname', sortValue: (r) => r.name, render: (r) => <span className="flex items-center gap-1.5 font-mono text-[13px]">{isModified(r) && <span className="h-1.5 w-1.5 shrink-0 rounded-full bg-accent" title="Modified" />}{r.name}</span> },
    numCol('nominal'),
    numCol('lifetime', '86px'),
    numCol('restock'),
    numCol('min', '64px'),
    numCol('quantmin', '64px'),
    numCol('quantmax', '64px'),
    numCol('cost', '60px'),
    { key: 'flags', width: '92px', header: <span title={FLAG_KEYS.join(' / ')}>Flags</span>, sortValue: flagString, render: (r) => <span className="font-mono text-xs tracking-widest" title={FLAG_KEYS.map((k) => `${k}=${r.flags?.[k] ? 1 : 0}`).join('\n')}>{flagString(r) || '—'}</span> },
    { key: 'cat', width: '96px', header: 'Category', sortValue: (r) => r.category ?? '', render: (r) => <span className={r.category && !profile.categories.includes(r.category) && !profile.needsImport ? 'text-warn' : ''}>{r.category ?? '—'}</span> },
    { key: 'usage', width: 'minmax(130px,1.3fr)', header: 'Usage', sortValue: (r) => r.usages.join(), render: (r) => <span className="text-xs">{r.usages.map(friendly).join(', ') || <span className="text-muted">—</span>}</span> },
    { key: 'value', width: 'minmax(100px,1fr)', header: 'Tiers', sortValue: (r) => r.values.join(), render: (r) => <span className="text-xs">{r.values.map(friendly).join(', ') || <span className="text-muted">—</span>}</span> },
    { key: 'tags', width: '80px', header: 'Tags', sortValue: (r) => r.tags.join(), render: (r) => <span className="text-xs">{r.tags.join(', ') || <span className="text-muted">—</span>}</span> },
    { key: 'src', width: '120px', header: 'Source', sortValue: (r) => r.sourceFile, render: (r) => <span className="text-xs text-muted">{r.sourceFile}</span> },
  ];
  const rows = useSorted(filtered, columns, sort);
  const selected = entries.filter((e) => sel.has(e.uid));

  const importFiles = async (files: File[]) => {
    const limit = settings.maxXmlMB * 1024 * 1024;
    const incoming: TypeEntry[] = [];
    const texts: { name: string; text: string; count: number }[] = [];
    for (const f of files) {
      if (f.size > limit) {
        toast('error', `${f.name} is larger than the ${settings.maxXmlMB} MB limit`);
        continue;
      }
      const text = await f.text();
      const res = parseTypesXml(text, f.name);
      if (res.error) {
        toast('error', `${f.name}: line ${res.error.line}: ${res.error.message}`);
        continue;
      }
      if (res.rootName !== 'types') toast('info', `${f.name}: root element is <${res.rootName}>, expected <types>`);
      incoming.push(...res.entries);
      texts.push({ name: f.name, text, count: res.entries.length });
    }
    if (!incoming.length) return;
    const plan = planMerge(entries, incoming);
    if (!entries.length && !plan.conflicts.length) finishImport(plan, {}, texts);
    else setPending({ plan, names: texts.map((t) => t.name), texts });
  };
  const finishImport = (plan: MergePlan, res: Record<string, Resolution>, texts: { name: string; text: string; count: number }[]) => {
    commit(executeMerge(entries, plan, res));
    for (const t of texts) s.addSource({ name: t.name, text: t.text, importedAt: Date.now(), entryCount: t.count });
    toast('ok', `Imported ${texts.map((t) => t.name).join(', ')}: ${plan.additions.length} added${plan.conflicts.length ? `, ${plan.conflicts.length} conflicts resolved` : ''}`);
  };

  const exportSet = (list: TypeEntry[], label: string) => {
    if (!list.length) return toast('error', 'No items in that export set');
    downloadText(`types-${label}-${safeFilenameStamp()}.xml`, serializeTypes(list));
    toast('ok', `Exported ${list.length} items`);
  };

  const editingEntry = entries.find((e) => e.uid === editing);

  return (
    <div>
      <PageHeader
        title="Adjust Types Files"
        subtitle={
          <>
            Import one or more types.xml files, select items and edit them individually or in bulk. Original files are kept untouched and can be downloaded as backups. Undo with <span className="kbd">Ctrl+Z</span>, redo with <span className="kbd">Ctrl+Shift+Z</span>.
          </>
        }
        actions={
          <>
            <button className="btn" onClick={s.undo} disabled={!s.past.length} title="Undo (Ctrl+Z)" aria-label="Undo">
              <Icon name="undo" />
            </button>
            <button className="btn" onClick={s.redo} disabled={!s.future.length} title="Redo (Ctrl+Shift+Z)" aria-label="Redo">
              <Icon name="redo" />
            </button>
            <button className="btn" disabled={!entries.length} onClick={() => nav('/validator?source=workspace')}>
              <Icon name="check" /> Validate
            </button>
            <Menu
              label="Export"
              icon="download"
              primary
              items={[
                { label: 'All items', hint: String(entries.length), onClick: () => exportSet(entries, 'all') },
                { label: 'Selected items only', hint: String(selected.length), onClick: () => exportSet(selected, 'selected') },
                { label: 'Filtered items only', hint: String(filtered.length), onClick: () => exportSet(filtered, 'filtered') },
                { label: 'Modified items only', hint: String(entries.filter(isModified).length), onClick: () => exportSet(entries.filter(isModified), 'modified') },
                ...srcOptions.map((src) => ({ label: `Source file: ${src}`, onClick: () => saveTextAs(src.replace(/\.xml$/i, '') + '-edited.xml', serializeTypes(entries.filter((e) => e.sourceFile === src))) })),
                { label: 'Combined types.xml', hint: 'all sources', onClick: () => saveTextAs('types.xml', serializeTypes(entries)) },
                { label: 'Copy all as XML', onClick: async () => ((await copyText(serializeTypes(entries))) ? toast('ok', 'Copied') : toast('error', 'Clipboard unavailable')) },
              ]}
            />
          </>
        }
      />

      <MapStatusBanner />
      <div className="mb-4 grid gap-3 lg:grid-cols-[1fr_auto]">
        <DropZone compact accept=".xml" onFiles={importFiles} title={entries.length ? 'Import more types.xml files (merge)' : 'Drop types.xml files here or click to browse'} hint="Duplicates and conflicts are detected before anything changes" />
        <div className="card flex flex-col justify-center gap-2 p-3">
          <div className="flex items-center gap-2">
            <input className="input h-8 w-56" value={s.projectName} onChange={(e) => s.setProjectName(e.target.value)} aria-label="Project name" />
            <button className="btn btn-sm" onClick={async () => ((await saveProject()) ? toast('ok', 'Project saved in this browser') : toast('error', 'Browser storage is unavailable'))}>
              <Icon name="save" className="h-3.5 w-3.5" /> Save
            </button>
          </div>
          <div className="flex flex-wrap gap-2">
            <Menu
              label="Backups"
              items={[
                ...sources.map((f) => ({ label: `Original: ${f.name}`, onClick: () => saveTextAs(`backup-${f.name}`, f.text) })),
                { label: 'Current workspace snapshot', onClick: () => downloadText(`vortex-backup-${safeFilenameStamp()}.xml`, serializeTypes(entries)), disabled: !entries.length },
              ]}
            />
            <button
              className="btn-danger btn-sm"
              disabled={!entries.length}
              onClick={() => {
                s.resetWorkspace();
                toast('info', 'Workspace cleared');
              }}
            >
              Clear workspace
            </button>
          </div>
        </div>
      </div>

      {!entries.length ? (
        <Card>
          <Empty icon="sliders" title="No types loaded">
            Import a types.xml from your mission folder (e.g. <span className="font-mono">mpmissions/dayzOffline.chernarusplus/db/types.xml</span>) or send entries from the Types Generator.
          </Empty>
        </Card>
      ) : (
        <Card bodyClass="p-0">
          <div className="grid gap-2 border-b border-line p-3 md:grid-cols-3 xl:grid-cols-6">
            <div className="relative xl:col-span-2">
              <Icon name="search" className="absolute left-2.5 top-2.5 h-4 w-4 text-muted" />
              <input className="input pl-8" placeholder="Search classnames" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Search classnames" />
            </div>
            <MultiSelect options={catOptions} value={fCat} onChange={setFCat} placeholder="All categories" />
            <MultiSelect options={useOptions} value={fUse} onChange={setFUse} labelFor={friendly} placeholder="Any usage" />
            <MultiSelect options={valOptions} value={fVal} onChange={setFVal} labelFor={friendly} placeholder="Any tier" />
            <MultiSelect options={srcOptions} value={fSrc} onChange={setFSrc} placeholder="All source files" />
          </div>
          <div className="flex flex-wrap items-center gap-2 border-b border-line px-3 py-2 text-sm">
            <span className="mr-1 text-muted">
              {filtered.length} shown · <b className="text-fg">{sel.size}</b> selected
            </span>
            <button className="btn btn-sm" onClick={() => setSelection(new Set(entries.map((e) => e.uid)))}>
              Select all
            </button>
            <button className="btn btn-sm" onClick={() => setSelection(new Set([...sel, ...filtered.map((e) => e.uid)]))}>
              Select filtered
            </button>
            <button className="btn btn-sm" onClick={() => setSelection(new Set(entries.filter((e) => !sel.has(e.uid)).map((e) => e.uid)))}>
              Invert
            </button>
            <button className="btn btn-sm" onClick={() => setSelection(new Set())}>
              Deselect all
            </button>
            <div className="flex items-center gap-1">
              <div className="w-36">
                <MultiSelect options={catOptions} value={selCat} onChange={setSelCat} placeholder="By category…" />
              </div>
              <button className="btn btn-sm" disabled={!selCat.length} onClick={() => setSelection(new Set([...sel, ...entries.filter((e) => selCat.includes(e.category ?? '(none)')).map((e) => e.uid)]))}>
                Select
              </button>
            </div>
            <div className="flex items-center gap-1">
              <div className="w-36">
                <MultiSelect options={srcOptions} value={selSrc} onChange={setSelSrc} placeholder="By source…" />
              </div>
              <button className="btn btn-sm" disabled={!selSrc.length} onClick={() => setSelection(new Set([...sel, ...entries.filter((e) => selSrc.includes(e.sourceFile)).map((e) => e.uid)]))}>
                Select
              </button>
            </div>
            <label className="flex items-center gap-1.5 text-xs text-muted">
              <input type="checkbox" checked={onlyModified} onChange={(e) => setOnlyModified(e.target.checked)} /> Modified only
            </label>
            <span className="flex-1" />
            <button
              className="btn-danger btn-sm"
              disabled={!sel.size}
              onClick={() => {
                commit(entries.filter((e) => !sel.has(e.uid)));
                toast('ok', `Deleted ${sel.size} items. Undo with Ctrl+Z.`);
              }}
            >
              <Icon name="trash" className="h-3.5 w-3.5" /> Delete
            </button>
            <button className="btn-primary btn-sm" disabled={!sel.size} onClick={() => setBulkOpen(true)}>
              <Icon name="edit" className="h-3.5 w-3.5" /> Bulk edit {sel.size || ''}
            </button>
          </div>
          <VirtualTable
            rows={rows}
            columns={columns}
            rowKey={(r) => r.uid}
            sort={sort}
            onSort={(k) => setSort((p) => (p?.key === k ? (p.dir === 1 ? { key: k, dir: -1 } : undefined) : { key: k, dir: 1 }))}
            onRowClick={(r) => setEditing(r.uid)}
            rowClass={(r) => (r.uid === editing ? 'bg-accent/10' : sel.has(r.uid) ? 'bg-accent/5' : '')}
            scrollToIndex={focusUid ? rows.findIndex((r) => r.uid === focusUid) : undefined}
          />
        </Card>
      )}

      {editingEntry && (
        <EntryEditor
          entry={editingEntry}
          onClose={() => {
            setEditing(null);
            setFocus(null);
          }}
        />
      )}
      <BulkEditor open={bulkOpen} onClose={() => setBulkOpen(false)} targets={selected} />
      <MergeDialog
        plan={pending?.plan ?? null}
        fileNames={pending?.names ?? []}
        onDone={(res) => {
          if (res && pending) finishImport(pending.plan, res, pending.texts);
          setPending(null);
        }}
      />
    </div>
  );
}
