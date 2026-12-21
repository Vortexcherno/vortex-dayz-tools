import { useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Badge, Card, Empty, Icon, Menu, MultiSelect, PageHeader } from '../components/ui';
import { VirtualTable, useSorted, type Column } from '../components/VirtualTable';
import { DEP_LABELS, ITEM_CATEGORIES, SECTIONS, SPAWN_LABELS, type ClassItem, type ItemCategory, type Spawnability } from '../lib/analyzer';
import { copyText, downloadText, stamp } from '../lib/storage';
import { useApp } from '../store/app';

const spawnTone: Record<Spawnability, 'ok' | 'warn' | 'bad' | 'muted' | 'accent'> = {
  spawnable: 'ok',
  hidden: 'muted',
  abstract: 'muted',
  projectile: 'muted',
  world: 'muted',
  uncertain: 'warn',
};

function toCsv(items: ClassItem[]) {
  const esc = (s: string | number | null) => {
    const v = s === null ? '' : String(s);
    return /[",\n]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v;
  };
  const head = ['classname', 'display_name', 'parent', 'category', 'scope', 'source_pbo', 'section', 'spawnability', 'dependency'];
  return [head.join(','), ...items.map((i) => [i.name, i.displayName, i.parent, i.category, i.scope, i.sourcePbo, i.section, i.spawn, i.dependency].map(esc).join(','))].join('\n') + '\n';
}

export default function ClassNames() {
  const nav = useNavigate();
  const { classItems, classSelection: sel, setClassSelection, setClassCategory, removeClassItems, setGeneratorItems, generatorItems, toast } = useApp();
  const [q, setQ] = useState('');
  const [cats, setCats] = useState<string[]>([]);
  const [spawns, setSpawns] = useState<string[]>(['spawnable']);
  const [sections, setSections] = useState<string[]>([]);
  const [sources, setSources] = useState<string[]>([]);
  const [sort, setSort] = useState<{ key: string; dir: 1 | -1 }>({ key: 'name', dir: 1 });
  const [detail, setDetail] = useState<ClassItem | null>(null);
  const [bulkCat, setBulkCat] = useState<string[]>([]);

  const sourceOptions = useMemo(() => [...new Set(classItems.map((i) => i.sourcePbo))], [classItems]);

  const filtered = useMemo(() => {
    const ql = q.toLowerCase();
    return classItems.filter(
      (i) =>
        (!ql || i.name.toLowerCase().includes(ql) || i.displayName.toLowerCase().includes(ql) || i.parent.toLowerCase().includes(ql)) &&
        (!cats.length || cats.includes(i.category)) &&
        (!spawns.length || spawns.includes(i.spawn)) &&
        (!sections.length || sections.includes(i.section)) &&
        (!sources.length || sources.includes(i.sourcePbo)),
    );
  }, [classItems, q, cats, spawns, sections, sources]);

  const toggle = (id: string) => {
    const n = new Set(sel);
    n.has(id) ? n.delete(id) : n.add(id);
    setClassSelection(n);
  };

  const columns: Column<ClassItem>[] = [
    {
      key: 'sel',
      width: '40px',
      header: (
        <input
          type="checkbox"
          aria-label="Select all shown"
          checked={filtered.length > 0 && filtered.every((i) => sel.has(i.id))}
          onChange={(e) => {
            const n = new Set(sel);
            filtered.forEach((i) => (e.target.checked ? n.add(i.id) : n.delete(i.id)));
            setClassSelection(n);
          }}
        />
      ),
      render: (r) => <input type="checkbox" aria-label={`Select ${r.name}`} checked={sel.has(r.id)} onClick={(e) => e.stopPropagation()} onChange={() => toggle(r.id)} />,
    },
    { key: 'name', width: 'minmax(200px,2fr)', header: 'Classname', sortValue: (r) => r.name, render: (r) => <span className="font-mono text-[13px]">{r.name}</span> },
    { key: 'display', width: 'minmax(140px,1.4fr)', header: 'Display name', sortValue: (r) => r.displayName, render: (r) => <span className="text-muted">{r.displayName || '—'}</span> },
    { key: 'parent', width: 'minmax(130px,1.2fr)', header: 'Parent', sortValue: (r) => r.parent, render: (r) => <span className="font-mono text-xs text-muted">{r.parent || '—'}</span> },
    { key: 'cat', width: '130px', header: 'Category', sortValue: (r) => r.category, render: (r) => <span className={r.manualCategory ? 'text-accent' : ''}>{r.category}</span> },
    { key: 'scope', width: '70px', header: 'Scope', align: 'right', sortValue: (r) => r.scope ?? -1, render: (r) => (r.scope === null ? '—' : `${r.scope}${r.scopeInherited ? '*' : ''}`) },
    { key: 'src', width: '140px', header: 'Source PBO', sortValue: (r) => r.sourcePbo, render: (r) => <span className="text-xs">{r.sourcePbo}</span> },
    { key: 'sec', width: '120px', header: 'Section', sortValue: (r) => r.section, render: (r) => <span className="text-xs text-muted">{r.section}</span> },
    { key: 'spawn', width: '140px', header: 'Spawnability', sortValue: (r) => r.spawn, render: (r) => <Badge tone={spawnTone[r.spawn]}>{SPAWN_LABELS[r.spawn]}</Badge> },
    {
      key: 'dep',
      width: '130px',
      header: 'Dependencies',
      sortValue: (r) => r.dependency,
      render: (r) => (
        <span className="flex items-center gap-1">
          <Badge tone={r.dependency === 'missing' ? 'warn' : r.dependency === 'resolved' ? 'ok' : 'muted'}>{DEP_LABELS[r.dependency]}</Badge>
          {r.duplicateOf?.length ? <Badge tone="warn" title={r.duplicateOf.join('\n')}>dup</Badge> : null}
        </span>
      ),
    },
  ];
  const rows = useSorted(filtered, columns, sort);
  const selectedItems = classItems.filter((i) => sel.has(i.id));

  const exportList = (items: ClassItem[], fmt: 'txt' | 'csv' | 'json', label: string) => {
    if (!items.length) return toast('error', 'Nothing to export');
    const base = `vortex-classnames-${label}-${stamp()}`;
    if (fmt === 'txt') downloadText(`${base}.txt`, items.map((i) => i.name).join('\n') + '\n', 'text/plain');
    else if (fmt === 'csv') downloadText(`${base}.csv`, toCsv(items), 'text/csv');
    else downloadText(`${base}.json`, JSON.stringify(items.map(({ id: _id, chain: _c, ...rest }) => rest), null, 2), 'application/json');
    toast('ok', `Exported ${items.length} classnames as ${fmt.toUpperCase()}`);
  };
  const copy = async (items: ClassItem[]) => {
    if (!items.length) return toast('error', 'Nothing to copy');
    (await copyText(items.map((i) => i.name).join('\n'))) ? toast('ok', `Copied ${items.length} classnames`) : toast('error', 'Clipboard is not available in this browser');
  };
  const removeDuplicates = () => {
    const seen = new Set<string>();
    const drop: string[] = [];
    for (const i of classItems) {
      const k = i.name.toLowerCase();
      if (seen.has(k)) drop.push(i.id);
      seen.add(k);
    }
    removeClassItems(drop);
    toast(drop.length ? 'ok' : 'info', drop.length ? `Removed ${drop.length} duplicate rows (kept the first of each)` : 'No duplicate classnames');
  };

  if (!classItems.length)
    return (
      <div>
        <PageHeader title="Class Names" />
        <Card>
          <Empty icon="list" title="No classnames yet">
            Analyze PBO files first, or type/import a classname list directly in the Types Generator.
            <div className="mt-3 flex justify-center gap-2">
              <button className="btn-primary" onClick={() => nav('/pbo')}>
                Open PBO Analyzer
              </button>
              <button className="btn" onClick={() => nav('/generator')}>
                Types Generator
              </button>
            </div>
          </Empty>
        </Card>
      </div>
    );

  return (
    <div>
      <PageHeader
        title="Class Names"
        subtitle={`${classItems.length} classes extracted. The Spawnable filter is on by default: base classes, hidden items, projectiles and world objects usually do not belong in types.xml. Scope values marked * are inherited.`}
        actions={
          <>
            <Menu
              label="Copy / export"
              icon="download"
              items={[
                { label: 'Copy selected classnames', onClick: () => copy(selectedItems), hint: String(selectedItems.length) },
                { label: 'Copy all classnames', onClick: () => copy(classItems), hint: String(classItems.length) },
                { label: 'Export selected · TXT', onClick: () => exportList(selectedItems, 'txt', 'selected') },
                { label: 'Export selected · CSV', onClick: () => exportList(selectedItems, 'csv', 'selected') },
                { label: 'Export selected · JSON', onClick: () => exportList(selectedItems, 'json', 'selected') },
                { label: 'Export all · TXT', onClick: () => exportList(classItems, 'txt', 'all') },
                { label: 'Export all · CSV', onClick: () => exportList(classItems, 'csv', 'all') },
                { label: 'Export all · JSON', onClick: () => exportList(classItems, 'json', 'all') },
              ]}
            />
            <button
              className="btn-primary"
              disabled={!sel.size}
              onClick={() => {
                const existing = new Set(generatorItems.map((g) => g.name));
                const add = selectedItems.filter((i) => !existing.has(i.name)).map((i) => ({ name: i.name, category: i.category }));
                setGeneratorItems([...generatorItems, ...add]);
                toast('ok', `Sent ${add.length} items to the Types Generator`);
                nav('/generator');
              }}
            >
              Send {sel.size || ''} to Types Generator <Icon name="arrow" />
            </button>
          </>
        }
      />

      <Card bodyClass="p-0">
        <div className="grid gap-2 border-b border-line p-3 md:grid-cols-2 xl:grid-cols-5">
          <div className="relative">
            <Icon name="search" className="absolute left-2.5 top-2.5 h-4 w-4 text-muted" />
            <input className="input pl-8" placeholder="Search classname, display name, parent" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Search" />
          </div>
          <MultiSelect options={[...ITEM_CATEGORIES]} value={cats} onChange={setCats} placeholder="All categories" />
          <MultiSelect options={Object.keys(SPAWN_LABELS)} value={spawns} onChange={setSpawns} labelFor={(s) => SPAWN_LABELS[s as Spawnability]} placeholder="Any spawnability" />
          <MultiSelect options={[...SECTIONS]} value={sections} onChange={setSections} placeholder="All sections" />
          <MultiSelect options={sourceOptions} value={sources} onChange={setSources} placeholder="All source PBOs" />
        </div>
        <div className="flex flex-wrap items-center gap-2 border-b border-line px-3 py-2 text-sm">
          <span className="mr-2 text-muted">
            {filtered.length} shown · <b className="text-fg">{sel.size}</b> selected
          </span>
          <button className="btn btn-sm" onClick={() => setClassSelection(new Set(classItems.map((i) => i.id)))}>
            Select all
          </button>
          <button className="btn btn-sm" onClick={() => setClassSelection(new Set([...sel, ...filtered.map((i) => i.id)]))}>
            Select filtered
          </button>
          <button className="btn btn-sm" onClick={() => setClassSelection(new Set())}>
            Deselect all
          </button>
          <button className="btn btn-sm" onClick={removeDuplicates}>
            Remove duplicates
          </button>
          <span className="mx-1 h-5 w-px bg-line" />
          <div className="w-48">
            <MultiSelect single options={[...ITEM_CATEGORIES]} value={bulkCat} onChange={setBulkCat} placeholder="Set category…" />
          </div>
          <button
            className="btn btn-sm"
            disabled={!sel.size || !bulkCat.length}
            onClick={() => {
              setClassCategory([...sel], bulkCat[0] as ItemCategory);
              toast('ok', `Set ${sel.size} items to ${bulkCat[0]}`);
            }}
          >
            Apply to selected
          </button>
          <button
            className="btn-danger btn-sm ml-auto"
            disabled={!sel.size}
            onClick={() => {
              removeClassItems([...sel]);
              toast('ok', 'Removed selected rows');
            }}
          >
            <Icon name="trash" className="h-3.5 w-3.5" /> Remove selected
          </button>
        </div>
        <VirtualTable
          rows={rows}
          columns={columns}
          rowKey={(r) => r.id}
          sort={sort}
          onSort={(k) => setSort((s) => ({ key: k, dir: s.key === k ? ((-s.dir) as 1 | -1) : 1 }))}
          onRowClick={setDetail}
          rowClass={(r) => (sel.has(r.id) ? 'bg-accent/5' : '')}
        />
      </Card>

      {detail && (
        <div className="fixed inset-y-0 right-0 z-40 w-full max-w-md overflow-auto border-l border-line bg-panel p-5 shadow-2xl">
          <div className="mb-3 flex items-start justify-between gap-2">
            <div className="min-w-0">
              <div className="break-all font-mono text-base">{detail.name}</div>
              <div className="text-sm text-muted">{detail.displayName}</div>
            </div>
            <button className="btn btn-sm" onClick={() => setDetail(null)} aria-label="Close">
              <Icon name="x" />
            </button>
          </div>
          <dl className="grid grid-cols-[110px_1fr] gap-x-3 gap-y-2 text-sm">
            <dt className="text-muted">Section</dt>
            <dd>{detail.section}</dd>
            <dt className="text-muted">Source PBO</dt>
            <dd>{detail.sourcePbo}</dd>
            <dt className="text-muted">Scope</dt>
            <dd>{detail.scope ?? 'not defined'}{detail.scopeInherited ? ' (inherited)' : ''}</dd>
            <dt className="text-muted">Spawnability</dt>
            <dd>{SPAWN_LABELS[detail.spawn]}</dd>
            <dt className="text-muted">Inheritance</dt>
            <dd className="break-all font-mono text-xs">{[detail.name, ...detail.chain].join(' → ') || '—'}</dd>
            <dt className="text-muted">Dependency</dt>
            <dd>{DEP_LABELS[detail.dependency]}</dd>
            <dt className="text-muted">Category</dt>
            <dd>
              <MultiSelect
                single
                options={[...ITEM_CATEGORIES]}
                value={[detail.category]}
                onChange={(v) => {
                  if (!v[0]) return;
                  setClassCategory([detail.id], v[0] as ItemCategory);
                  setDetail({ ...detail, category: v[0] as ItemCategory, manualCategory: true });
                }}
              />
            </dd>
          </dl>
          {detail.notes.length > 0 && (
            <ul className="mt-4 space-y-1 rounded border border-line bg-panel2 p-3 text-xs text-muted">
              {detail.notes.map((n, i) => (
                <li key={i}>{n}</li>
              ))}
            </ul>
          )}
        </div>
      )}
    </div>
  );
}
