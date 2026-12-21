import { useEffect, useMemo, useRef, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { Card, Icon, MapPicker, PageHeader, Stat, Empty } from '../components/ui';
import { MODULES } from '../modules';
import { allPresets, deleteProject, openProject, useActiveProfile, useApp } from '../store/app';
import { validateEntries, type Severity } from '../lib/validate';
import { isModified } from '../lib/typesxml';

/** Error / warning tile that pops up the actual findings for the current workspace. */
function IssuesTile({ severity }: { severity: Extract<Severity, 'critical' | 'warning'> }) {
  const nav = useNavigate();
  const { entries, setLastValidation } = useApp();
  const profile = useActiveProfile();
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  const report = useMemo(() => (entries.length ? validateEntries(entries, profile) : null), [entries, profile]);
  useEffect(() => {
    if (report) setLastValidation({ ...report.counts, at: Date.now() });
  }, [report, setLastValidation]);
  useEffect(() => {
    if (!open) return;
    const h = (e: MouseEvent) => !ref.current?.contains(e.target as Node) && setOpen(false);
    const k = (e: KeyboardEvent) => e.key === 'Escape' && setOpen(false);
    document.addEventListener('mousedown', h);
    window.addEventListener('keydown', k);
    return () => {
      document.removeEventListener('mousedown', h);
      window.removeEventListener('keydown', k);
    };
  }, [open]);
  const list = report?.issues.filter((i) => i.severity === severity) ?? [];
  const count = report ? list.length : '—';
  const isCrit = severity === 'critical';
  const tone = !report ? 'text-fg' : list.length ? (isCrit ? 'text-bad' : 'text-warn') : 'text-ok';
  return (
    <div className="relative" ref={ref}>
      <button type="button" onClick={() => setOpen(!open)} aria-expanded={open} className="card block w-full p-3 text-left hover:border-accent/60 focus-visible:border-accent">
        <div className="flex items-center justify-between gap-1 text-xs text-muted">
          <span>{isCrit ? 'Critical errors' : 'Warnings'}</span>
          <Icon name="chevron" className={`h-3.5 w-3.5 transition-transform ${open ? 'rotate-180' : ''}`} />
        </div>
        <div className={`mt-1 text-2xl font-semibold tabular-nums ${tone}`}>{count}</div>
        <div className="mt-0.5 truncate text-xs text-muted">{report ? `${profile.name} · live` : 'no types loaded'}</div>
      </button>
      {open && (
        <div className="absolute left-0 top-full z-50 mt-1.5 w-[min(360px,85vw)] rounded-lg border border-line bg-panel shadow-2xl">
          <div className="flex items-center justify-between border-b border-line px-3 py-2">
            <span className="text-sm font-semibold">{isCrit ? 'Critical errors' : 'Warnings'}</span>
            <span className="text-xs text-muted">{report ? `${list.length} found` : ''}</span>
          </div>
          {!report ? (
            <div className="p-3 text-sm text-muted">
              Load a types.xml in Adjust Types Files and its problems show up here.
              <button className="btn-primary btn-sm mt-2 w-full" onClick={() => nav('/adjust')}>
                Open Adjust Types Files
              </button>
            </div>
          ) : list.length ? (
            <ul className="max-h-72 divide-y divide-line overflow-auto">
              {list.slice(0, 50).map((i) => (
                <li key={i.id}>
                  <button
                    className="block w-full px-3 py-2 text-left hover:bg-panel2"
                    title="Show this problem in the file"
                    onClick={() => nav(`/validator?source=workspace&view=file&sev=${severity}${i.uid ? `&uid=${encodeURIComponent(i.uid)}` : ''}`)}
                  >
                    {i.name && <span className="block truncate font-mono text-xs text-accent">{i.name}</span>}
                    <span className="block text-xs">{i.message}</span>
                  </button>
                </li>
              ))}
              {list.length > 50 && <li className="px-3 py-2 text-xs text-muted">…and {list.length - 50} more</li>}
            </ul>
          ) : (
            <div className="p-3 text-sm text-ok">{isCrit ? 'No critical errors.' : 'No warnings.'}</div>
          )}
          {report && (
            <div className="border-t border-line p-2">
              <button className="btn-primary btn-sm w-full" onClick={() => nav(`/validator?source=workspace&view=file&sev=${severity}`)}>
                Open file with highlighted problems
              </button>
            </div>
          )}
        </div>
      )}
    </div>
  );
}

export default function Dashboard() {
  const nav = useNavigate();
  const s = useApp();
  const modified = s.entries.filter(isModified).length;
  const spawnable = s.classItems.filter((i) => i.spawn === 'spawnable').length;
  const presets = allPresets(s.customPresets);
  return (
    <div>
      <PageHeader
        title="Dashboard"
        subtitle="Everything runs in your browser. PBO, XML and JSON files you open are processed on this device and never uploaded."
        actions={
          <>
            <button className="btn" onClick={() => nav('/pbo')}>
              <Icon name="archive" /> Import PBO
            </button>
            <button className="btn" onClick={() => nav('/generator')}>
              <Icon name="wand" /> Generate types
            </button>
            <button className="btn-primary" onClick={() => nav('/adjust')}>
              <Icon name="sliders" /> Edit types.xml
            </button>
          </>
        }
      />

      <div className="grid grid-cols-2 gap-3 md:grid-cols-4 xl:grid-cols-8">
        <Stat onClick={() => nav('/adjust')} title="Open Adjust Types Files" label="Imported files" value={s.sources.length + (s.analysis?.reports.length ?? 0)} hint={`${s.sources.length} XML · ${s.analysis?.reports.length ?? 0} PBO`} />
        <Stat onClick={() => nav(s.classItems.length ? '/classnames' : '/pbo')} title="Open Class Names" label="Extracted classnames" value={s.classItems.length} hint={`${spawnable} spawnable`} tone="accent" />
        <Stat onClick={() => nav('/adjust')} title="Open Adjust Types Files" label="Workspace items" value={s.entries.length} hint={`${modified} modified`} />
        <Stat onClick={() => nav('/generator')} title="Open Types Generator" label="Generated entries" value={s.generatedCount} hint="all time, this browser" />
        <IssuesTile severity="critical" />
        <IssuesTile severity="warning" />
        <MapPicker />
        <Stat onClick={() => nav('/presets')} title="Open Configuration Presets" label="Saved presets" value={presets.length} hint={`${s.customPresets.length} custom`} />
      </div>

      <div className="mt-5 grid gap-4 lg:grid-cols-3">
        <Card title="Workflow" className="lg:col-span-2" bodyClass="p-0">
          <ol className="grid gap-px bg-line sm:grid-cols-2 xl:grid-cols-4">
            {[
              ['1', 'Import PBO', 'Read mod archives and decode config.cpp / config.bin', '/pbo'],
              ['2', 'Select classnames', 'Filter spawnable items, fix categories', '/classnames'],
              ['3', 'Generate & adjust', 'Create entries, bulk edit economy values', '/generator'],
              ['4', 'Validate & export', 'Catch errors before your server does', '/validator'],
            ].map(([n, t, d, to]) => (
              <li key={n} className="bg-panel">
                <Link to={to} className="flex h-full flex-col gap-1 p-4 hover:bg-panel2">
                  <span className="flex h-6 w-6 items-center justify-center rounded-full border border-accent/50 text-xs text-accent">{n}</span>
                  <span className="mt-1 font-medium">{t}</span>
                  <span className="text-xs text-muted">{d}</span>
                </Link>
              </li>
            ))}
          </ol>
        </Card>

        <Card title="Recent projects">
          {s.recent.length ? (
            <ul className="divide-y divide-line">
              {s.recent.slice(0, 6).map((r) => (
                <li key={r.id} className="flex items-center gap-2 py-2">
                  <button
                    className="min-w-0 flex-1 text-left"
                    onClick={async () => {
                      if (await openProject(r.id)) {
                        s.toast('ok', `Opened ${r.name}`);
                        nav('/adjust');
                      }
                    }}
                  >
                    <div className="truncate font-medium hover:text-accent">{r.name}</div>
                    <div className="truncate text-xs text-muted">
                      {r.entries} items · {new Date(r.savedAt).toLocaleString()}
                    </div>
                  </button>
                  <button className="btn btn-sm" aria-label={`Delete ${r.name}`} onClick={() => deleteProject(r.id)}>
                    <Icon name="trash" className="h-3.5 w-3.5" />
                  </button>
                </li>
              ))}
            </ul>
          ) : (
            <Empty icon="save" title="No saved projects">
              Save a workspace from Adjust Types Files and it shows up here.
            </Empty>
          )}
        </Card>
      </div>

      <h2 className="mb-2 mt-6 text-sm font-semibold text-muted">Tools</h2>
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-5">
        {MODULES.filter((m) => m.path !== '/').map((m) => (
          <Link key={m.path} to={m.path} className="card flex gap-3 p-3 hover:border-accent/60">
            <Icon name={m.icon} className="mt-0.5 h-5 w-5 shrink-0 text-accent" />
            <div className="min-w-0">
              <div className="font-medium">{m.label}</div>
              <div className="text-xs text-muted">{m.description}</div>
            </div>
          </Link>
        ))}
      </div>

      {s.sources.length > 0 && (
        <Card title="Imported XML files" className="mt-5">
          <ul className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
            {s.sources.map((f) => (
              <li key={f.name} className="flex items-center gap-2 rounded border border-line px-3 py-2 text-sm">
                <Icon name="list" className="h-4 w-4 text-muted" />
                <span className="flex-1 truncate">{f.name}</span>
                <span className="text-xs text-muted">{f.entryCount} items</span>
              </li>
            ))}
          </ul>
        </Card>
      )}
    </div>
  );
}
