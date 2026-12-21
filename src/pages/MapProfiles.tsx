import { useMemo, useRef, useState } from 'react';
import { Badge, Card, DropZone, Icon, Modal, MultiSelect, PageHeader, STATUS_TONE } from '../components/ui';
import {
  STATUS_HELP,
  STATUS_LABELS,
  buildMapReport,
  emptyProfile,
  fetchRemoteDefinitions,
  isValidProfile,
  type MapDefinitions,
  type MapProfile,
  type UserDefinition,
  type VerificationStatus,
} from '../lib/profiles';
import { fetchFromGithub, findCandidates, parseGithubUrl, readPickedFiles, type ImportCandidate } from '../lib/missionImport';
import { copyText, downloadText, stamp } from '../lib/storage';
import { safeFilename } from '../lib/typesxml';
import { allProfiles, useApp } from '../store/app';

const today = () => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};

/* ---------------- small pieces ---------------- */

function ListEditor({ label, values, onChange }: { label: string; values: string[]; onChange: (v: string[]) => void }) {
  const [txt, setTxt] = useState('');
  return (
    <div>
      <div className="label mb-1">
        {label} <span className="text-muted">({values.length})</span>
      </div>
      <div className="mb-1.5 flex min-h-[38px] flex-wrap gap-1 rounded-md border border-line bg-bg p-1.5">
        {values.map((v) => (
          <span key={v} className="chip">
            {v}
            <button aria-label={`Remove ${v}`} className="text-muted hover:text-bad" onClick={() => onChange(values.filter((x) => x !== v))}>
              <Icon name="x" className="h-3 w-3" />
            </button>
          </span>
        ))}
      </div>
      <form
        className="flex gap-1"
        onSubmit={(e) => {
          e.preventDefault();
          const add = txt.split(/[\s,]+/).filter((x) => x && !values.includes(x));
          if (add.length) onChange([...values, ...add]);
          setTxt('');
        }}
      >
        <input className="input h-8" value={txt} onChange={(e) => setTxt(e.target.value)} placeholder="Add exact XML identifier" aria-label={`Add ${label}`} />
        <button className="btn btn-sm h-8">Add</button>
      </form>
    </div>
  );
}

function UserDefs({ label, defs }: { label: string; defs: UserDefinition[] }) {
  if (!defs.length) return null;
  return (
    <div>
      <div className="label mb-1">{label}</div>
      <ul className="space-y-1 text-xs">
        {defs.map((d) => (
          <li key={d.name}>
            <span className="font-mono text-accent">{d.name}</span> <span className="text-muted">= {d.members.join(' + ')}</span>
          </li>
        ))}
      </ul>
    </div>
  );
}

function DefinitionPreview({ d }: { d: MapDefinitions }) {
  const rows: [string, string[]][] = [
    ['Categories', d.categories],
    ['Usage flags', d.usages],
    ['Value flags / tiers', d.values],
    ['Tags', d.tags],
  ];
  return (
    <div className="space-y-1.5 text-xs">
      {rows.map(([k, v]) => (
        <div key={k}>
          <span className="text-muted">{k} ({v.length}):</span> {v.length ? v.join(', ') : <span className="text-muted">none</span>}
        </div>
      ))}
      {(d.userUsages.length > 0 || d.userValues.length > 0) && (
        <div>
          <span className="text-muted">User groups ({d.userUsages.length + d.userValues.length}):</span> {[...d.userUsages, ...d.userValues].map((u) => u.name).join(', ')}
        </div>
      )}
    </div>
  );
}

/* ---------------- manual editor ---------------- */

function ProfileEditor({ initial, onClose }: { initial: MapProfile; onClose: () => void }) {
  const { saveProfile, toast, setActiveProfile } = useApp();
  const [p, setP] = useState<MapProfile>(initial);
  return (
    <Modal
      open
      wide
      onClose={onClose}
      title={initial.categories.length || initial.usages.length ? `Edit ${initial.name}` : 'New custom map'}
      footer={
        <>
          <button className="btn" onClick={onClose}>
            Cancel
          </button>
          <button
            className="btn-primary"
            disabled={!p.name.trim()}
            onClick={() => {
              const saved: MapProfile = { ...p, status: 'user-imported', needsImport: !(p.categories.length || p.usages.length || p.values.length), verifiedOn: today() };
              saveProfile(saved);
              setActiveProfile(saved.id);
              toast('ok', `Saved profile ${p.name}`);
              onClose();
            }}
          >
            Save profile
          </button>
        </>
      }
    >
      <div className="grid gap-4">
        <p className="text-sm text-muted">Manual editing is for custom server setups. To load a map's real files, close this and use Import map files instead.</p>
        <div className="grid gap-3 sm:grid-cols-3">
          <div>
            <label className="label" htmlFor="mp-name">Profile name</label>
            <input id="mp-name" className="input" value={p.name} onChange={(e) => setP({ ...p, name: e.target.value })} />
          </div>
          <div>
            <label className="label" htmlFor="mp-id">Mission folder</label>
            <input id="mp-id" className="input font-mono" value={p.mapId} onChange={(e) => setP({ ...p, mapId: e.target.value })} placeholder="dayzOffline.mymap" />
          </div>
          <div>
            <label className="label" htmlFor="mp-ver">Version</label>
            <input id="mp-ver" className="input" value={p.version} onChange={(e) => setP({ ...p, version: e.target.value })} />
          </div>
        </div>
        <div className="grid gap-4 md:grid-cols-2">
          <ListEditor label="Categories" values={p.categories} onChange={(v) => setP({ ...p, categories: v })} />
          <ListEditor label="Tags" values={p.tags} onChange={(v) => setP({ ...p, tags: v })} />
          <ListEditor label="Usage flags" values={p.usages} onChange={(v) => setP({ ...p, usages: v })} />
          <ListEditor label="Value flags (tiers)" values={p.values} onChange={(v) => setP({ ...p, values: v })} />
        </div>
        <div className="grid gap-4 md:grid-cols-2">
          <UserDefs label="User usage groups" defs={p.userUsages} />
          <UserDefs label="User value groups" defs={p.userValues} />
        </div>
      </div>
    </Modal>
  );
}

/* ---------------- import system ---------------- */

interface Provenance {
  source: string;
  commit?: string;
  commitDate?: string;
}

const NEW_MAP = '__new__';

function CandidateCard({ c, profiles, provenance, onSaved }: { c: ImportCandidate; profiles: MapProfile[]; provenance: Provenance; onSaved: () => void }) {
  const { saveProfile, setActiveProfile, toast } = useApp();
  const [target, setTarget] = useState<string>(c.matchedId ?? NEW_MAP);
  const [newName, setNewName] = useState(c.missionFolder.replace(/^[^.]*\./, '').replace(/^\w/, (x) => x.toUpperCase()));
  const [show, setShow] = useState(false);
  const syntaxBad = c.errors.some((e) => /line \d+:|not a limits|missing from this folder/.test(e));
  const targetProfile = profiles.find((p) => p.id === target);
  const save = () => {
    const base = target === NEW_MAP ? emptyProfile(newName.trim() || c.missionFolder) : targetProfile!;
    const id = target === NEW_MAP ? base.id : base.builtin ? `custom-${base.id}` : base.id;
    const saved: MapProfile = {
      ...base,
      ...c.definitions,
      id,
      builtin: false,
      remote: undefined,
      needsImport: false,
      status: 'user-imported',
      mapId: c.missionFolder,
      source: provenance.source,
      sourcePaths: [c.limitsPath, c.userPath].filter(Boolean) as string[],
      commit: provenance.commit,
      commitDate: provenance.commitDate,
      verifiedOn: today(),
      version: provenance.commit ? `commit ${provenance.commit.slice(0, 12)}` : today(),
      notes: c.errors.length ? `Imported with notes: ${c.errors.join('; ')}` : undefined,
      missingReason: undefined,
      sourceAttempted: undefined,
    };
    saveProfile(saved);
    setActiveProfile(target !== NEW_MAP && targetProfile?.builtin ? targetProfile.id : saved.id);
    toast('ok', `${saved.name} saved from ${c.missionFolder} and selected.`);
    onSaved();
  };
  return (
    <div className="rounded-lg border border-line p-3">
      <div className="flex flex-wrap items-start gap-3">
        <div className="min-w-0 flex-1">
          <div className="break-all font-mono text-sm">{c.folder}</div>
          <div className="mt-0.5 text-xs text-muted">
            {[c.limitsPath && 'cfglimitsdefinition.xml', c.userPath && 'cfglimitsdefinitionuser.xml', ...c.related].filter(Boolean).join(' · ')}
          </div>
        </div>
        <Badge tone={syntaxBad ? 'bad' : c.errors.length || c.duplicates.length ? 'warn' : 'ok'}>{syntaxBad ? 'Invalid XML' : c.errors.length || c.duplicates.length ? 'Valid, with notes' : 'Valid'}</Badge>
      </div>

      <div className="mt-3 grid gap-2 sm:grid-cols-2">
        <div>
          <div className="label mb-1">
            Map {c.matchConfidence === 'exact' ? '(detected)' : c.matchConfidence === 'likely' ? '(probable match, please confirm)' : '(not detected, please choose)'}
          </div>
          <select className="input" value={target} onChange={(e) => setTarget(e.target.value)} aria-label={`Map for ${c.folder}`}>
            <option value={NEW_MAP}>New custom map…</option>
            {profiles.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name}
              </option>
            ))}
          </select>
        </div>
        {target === NEW_MAP && (
          <div>
            <label className="label" htmlFor={`nm-${c.folder}`}>New map name</label>
            <input id={`nm-${c.folder}`} className="input" value={newName} onChange={(e) => setNewName(e.target.value)} />
          </div>
        )}
      </div>

      {c.errors.length > 0 && (
        <ul className="mt-3 space-y-1 rounded border border-bad/40 bg-bad/5 p-2 text-xs text-bad">
          {c.errors.map((e, i) => (
            <li key={i}>{e}</li>
          ))}
        </ul>
      )}
      {c.duplicates.length > 0 && <p className="mt-2 text-xs text-warn">Duplicates in the file: {c.duplicates.join(', ')}</p>}
      {targetProfile && !targetProfile.needsImport && (c.custom.length > 0 || c.removed.length > 0) && (
        <p className="mt-2 text-xs">
          <span className="text-accent">Custom definitions compared with {targetProfile.name}:</span> {c.custom.length ? `adds ${c.custom.join(', ')}` : ''}
          {c.custom.length && c.removed.length ? '; ' : ''}
          {c.removed.length ? `does not have ${c.removed.join(', ')}` : ''}
        </p>
      )}
      {targetProfile && !targetProfile.needsImport && !c.custom.length && !c.removed.length && !syntaxBad && <p className="mt-2 text-xs text-ok">Identical to the {targetProfile.name} profile.</p>}

      <div className="mt-3 flex flex-wrap items-center gap-2">
        <button className="btn btn-sm" onClick={() => setShow(!show)}>
          {show ? 'Hide' : 'Preview'} definitions
        </button>
        <span className="flex-1" />
        <button className="btn-primary btn-sm" disabled={syntaxBad} onClick={save}>
          {target !== NEW_MAP && targetProfile?.builtin ? `Save as my ${targetProfile.name} profile` : 'Save profile'}
        </button>
      </div>
      {show && (
        <div className="mt-3 rounded border border-line bg-panel2 p-3">
          <DefinitionPreview d={c.definitions} />
        </div>
      )}
    </div>
  );
}

function ImportPanel({ profiles }: { profiles: MapProfile[] }) {
  const { toast } = useApp();
  const [busy, setBusy] = useState<string | null>(null);
  const [url, setUrl] = useState('');
  const [result, setResult] = useState<{ candidates: ImportCandidate[]; provenance: Provenance } | null>(null);
  const folderInput = useRef<HTMLInputElement>(null);
  const reference = (id?: string) => profiles.find((p) => p.id === id);

  const run = async (label: string, job: () => Promise<{ files: Awaited<ReturnType<typeof readPickedFiles>>; provenance: Provenance }>) => {
    setBusy(label);
    setResult(null);
    try {
      const { files, provenance } = await job();
      const candidates = findCandidates(files, profiles, reference);
      if (!candidates.length) toast('error', 'No cfglimitsdefinition.xml or cfglimitsdefinitionuser.xml was found in what you imported.');
      else toast('ok', `Found ${candidates.length} mission folder${candidates.length === 1 ? '' : 's'} with economy definitions.`);
      setResult({ candidates, provenance });
    } catch (e) {
      toast('error', (e as Error).message);
    } finally {
      setBusy(null);
    }
  };

  const fromFiles = (files: File[]) =>
    run('Reading files', async () => ({
      files: await readPickedFiles(files),
      provenance: { source: files.length === 1 ? `Imported file: ${files[0].name}` : `Imported ${files.length} files` },
    }));

  return (
    <Card title="Import map files" className="mb-5">
      <p className="mb-3 text-sm text-muted">
        Drop a map's <span className="font-mono">cfglimitsdefinition.xml</span> (and <span className="font-mono">cfglimitsdefinitionuser.xml</span>), a whole mission folder, a ZIP of the mission or server files, or paste a GitHub link. The files are found automatically, even in nested folders, checked for errors, matched to a map, and shown for review before anything is saved.
      </p>
      <div className="grid gap-3 lg:grid-cols-[1fr_1fr]">
        <div className="space-y-2">
          <DropZone compact accept=".xml,.zip" onFiles={fromFiles} title="Drop XML files or a ZIP archive" hint="Only the economy files are read; nothing is uploaded" />
          <button className="btn w-full" onClick={() => folderInput.current?.click()}>
            <Icon name="upload" /> Choose a mission or server folder
          </button>
          <input
            ref={folderInput}
            type="file"
            className="hidden"
            // @ts-expect-error non-standard but widely supported folder picker
            webkitdirectory=""
            multiple
            onChange={(e) => {
              const fs = [...(e.target.files ?? [])];
              e.target.value = '';
              if (fs.length) fromFiles(fs);
            }}
          />
        </div>
        <form
          className="flex flex-col gap-2 rounded-lg border border-line p-3"
          onSubmit={(e) => {
            e.preventDefault();
            const g = parseGithubUrl(url);
            if (!g) return toast('error', 'Enter a GitHub link like https://github.com/owner/repository');
            run('Contacting GitHub', async () => {
              const r = await fetchFromGithub(g, (s) => setBusy(s));
              return { files: r.files, provenance: { source: `https://github.com/${r.repo}`, commit: r.commit, commitDate: r.commitDate } };
            });
          }}
        >
          <label className="label" htmlFor="gh-url">GitHub repository</label>
          <input id="gh-url" className="input" placeholder="https://github.com/owner/mission-files" value={url} onChange={(e) => setUrl(e.target.value)} />
          <p className="text-xs text-muted">Public repositories only. The whole repository is searched for economy files. This contacts GitHub from your browser.</p>
          <button className="btn-primary self-start" disabled={!url.trim() || !!busy}>
            Import from GitHub
          </button>
        </form>
      </div>
      {busy && <p className="mt-3 text-sm text-accent">{busy}…</p>}
      {result && (
        <div className="mt-4 space-y-3">
          <div className="flex items-center justify-between">
            <span className="text-sm font-medium">
              {result.candidates.length} mission folder{result.candidates.length === 1 ? '' : 's'} found
            </span>
            <button className="btn btn-sm" onClick={() => setResult(null)}>
              Clear
            </button>
          </div>
          {result.candidates.map((c) => (
            <CandidateCard key={c.folder} c={c} profiles={profiles} provenance={result.provenance} onSaved={() => setResult((r) => (r ? { ...r, candidates: r.candidates.filter((x) => x !== c) } : r))} />
          ))}
        </div>
      )}
    </Card>
  );
}

/* ---------------- profile card ---------------- */

function ProfileCard({ p, active, onEdit }: { p: MapProfile; active: boolean; onEdit: (p: MapProfile) => void }) {
  const { setActiveProfile, deleteProfile, loadRemote, remoteState, toast } = useApp();
  const [updates, setUpdates] = useState<string | null>(null);
  const [show, setShow] = useState(false);
  const rs = remoteState[p.id];
  const ref = p.sourceRef;
  const checkUpdates = async () => {
    if (!ref) return;
    setUpdates('Checking…');
    try {
      const latest = await fetchRemoteDefinitions(ref, 'HEAD');
      const now = p.needsImport ? null : JSON.stringify([p.categories, p.tags, p.usages, p.values, p.userUsages, p.userValues]);
      const theirs = JSON.stringify([latest.categories, latest.tags, latest.usages, latest.values, latest.userUsages, latest.userValues]);
      setUpdates(now === null ? 'Load the definitions first to compare.' : now === theirs ? 'Up to date: the latest source files match this profile.' : 'The source has changed since this profile was verified. Import the repository to review the new definitions.');
    } catch (e) {
      setUpdates(`Could not check: ${(e as Error).message}`);
    }
  };
  return (
    <Card
      className={active ? 'border-accent/70' : ''}
      title={
        <span className="flex flex-wrap items-center gap-1.5">
          {p.name}
          {active && <Badge tone="accent">Active</Badge>}
          <Badge tone={STATUS_TONE[p.status]} title={STATUS_HELP[p.status]}>
            {STATUS_LABELS[p.status]}
          </Badge>
        </span>
      }
    >
      <div className="space-y-1.5 text-xs">
        <div>
          <span className="text-muted">Mission folder:</span> <span className="font-mono">{p.mapId || 'unknown'}</span>
          {p.terrain && (
            <>
              {' '}
              <span className="text-muted">· terrain</span> <span className="font-mono">{p.terrain}</span>
            </>
          )}
        </div>
        {p.status === 'missing' ? (
          <>
            <div className="text-bad">{p.missingReason}</div>
            <div>
              <span className="text-muted">Source tried:</span> {p.sourceAttempted}
            </div>
            <div>
              <span className="text-muted">Needed:</span> cfglimitsdefinition.xml (+ cfglimitsdefinitionuser.xml if present). Import them above.
            </div>
          </>
        ) : (
          <>
            {p.needsImport ? (
              <div className={rs?.error ? 'text-bad' : 'text-muted'}>
                {rs?.loading ? 'Loading definitions from the verified source…' : rs?.error ? rs.error : `${p.counts?.categories ?? 0} categories · ${p.counts?.usages ?? 0} usages · ${p.counts?.values ?? 0} values · ${p.counts?.tags ?? 0} tags (loaded from source when used)`}
              </div>
            ) : (
              <div>
                {p.categories.length} categories · {p.usages.length} usages · {p.values.length} values · {p.tags.length} tags · {p.userUsages.length + p.userValues.length} user groups
              </div>
            )}
            <div className="break-all">
              <span className="text-muted">Source:</span> {/^https?:/.test(p.source) ? <a className="text-accent hover:underline" href={p.source} target="_blank" rel="noreferrer">{p.source.replace('https://github.com/', '')}</a> : p.source}
            </div>
            {p.sourcePaths?.length ? <div className="break-all font-mono text-muted">{p.sourcePaths.join(' · ')}</div> : null}
            {p.commit && (
              <div>
                <span className="text-muted">Revision:</span> <span className="font-mono">{p.commit.slice(0, 12)}</span>
                {p.commitDate && ` (${p.commitDate})`}
              </div>
            )}
            {p.verifiedOn && (
              <div>
                <span className="text-muted">{p.status === 'user-imported' ? 'Imported' : 'Verified'}:</span> {p.verifiedOn}
              </div>
            )}
            {p.license && (
              <div>
                <span className="text-muted">License:</span> {p.license}
              </div>
            )}
            {p.notes && <div className={p.status === 'outdated' ? 'text-warn' : 'text-muted'}>{p.notes}</div>}
            {p.status === 'outdated' && <div className="text-warn">{STATUS_HELP.outdated}</div>}
          </>
        )}
        {updates && <div className="text-accent">{updates}</div>}
      </div>
      {show && !p.needsImport && (
        <div className="mt-3 rounded border border-line bg-panel2 p-3">
          <DefinitionPreview d={p} />
          {p.userUsages.length + p.userValues.length > 0 && (
            <div className="mt-2 grid gap-2 sm:grid-cols-2">
              <UserDefs label="User usage groups" defs={p.userUsages} />
              <UserDefs label="User value groups" defs={p.userValues} />
            </div>
          )}
        </div>
      )}
      <div className="mt-3 flex flex-wrap gap-2">
        {!active && (
          <button className="btn btn-sm" onClick={() => setActiveProfile(p.id)}>
            Use this map
          </button>
        )}
        {!p.needsImport && (
          <button className="btn btn-sm" onClick={() => setShow(!show)}>
            {show ? 'Hide' : 'Show'} definitions
          </button>
        )}
        {p.needsImport && p.remote && (
          <button className="btn btn-sm" onClick={() => loadRemote(p.id)} disabled={rs?.loading}>
            {rs?.error ? 'Retry loading' : 'Load definitions'}
          </button>
        )}
        {ref && p.status !== 'user-imported' && (
          <button className="btn btn-sm" onClick={checkUpdates}>
            Check for updates
          </button>
        )}
        {!p.needsImport && (
          <button className="btn btn-sm" onClick={() => onEdit(p.builtin ? { ...p, id: `custom-${p.id}-${Date.now().toString(36)}`, builtin: false, name: `${p.name} (custom)`, group: 'Custom', remote: undefined } : p)}>
            {p.builtin ? 'Duplicate & edit' : 'Edit'}
          </button>
        )}
        {!p.needsImport && (
          <button className="btn btn-sm" onClick={() => downloadText(safeFilename(`map-profile-${p.name}-${stamp()}.json`), JSON.stringify(p, null, 2), 'application/json')}>
            Export
          </button>
        )}
        {!p.builtin && (
          <button
            className="btn-danger btn-sm"
            onClick={() => {
              deleteProfile(p.id);
              toast('info', p.id.startsWith('custom-') && !p.id.slice(7).includes('custom-') ? `Removed your import. ${p.name} is back to its verified source.` : `Deleted ${p.name}`);
            }}
          >
            {p.group !== 'Custom' ? 'Remove my import' : 'Delete'}
          </button>
        )}
      </div>
    </Card>
  );
}

/* ---------------- page ---------------- */

export default function MapProfiles() {
  const { customProfiles, activeProfileId, saveProfile, toast, remoteDefs } = useApp();
  const { mapDb, pins } = useApp();
  const profiles = useMemo(() => allProfiles(customProfiles, remoteDefs), [customProfiles, remoteDefs, mapDb, pins]); // eslint-disable-line react-hooks/exhaustive-deps
  const [editing, setEditing] = useState<MapProfile | null>(null);
  const [q, setQ] = useState('');
  const [statuses, setStatuses] = useState<string[]>([]);
  const [report, setReport] = useState(false);
  const shown = profiles.filter((p) => p.name.toLowerCase().includes(q.toLowerCase()) && (!statuses.length || statuses.includes(p.status)));
  const counts = (s: VerificationStatus) => profiles.filter((p) => p.status === s).length;
  const reportText = useMemo(() => (report ? buildMapReport(profiles) : ''), [report, profiles]);

  return (
    <div>
      <PageHeader
        title="Map Profiles"
        subtitle="Each map's allowed categories, usages, values and tags come from its own cfglimitsdefinition.xml. Every editor and the validator use the selected map. Nothing is copied from one map to another."
        actions={
          <>
            <button className="btn" onClick={() => setReport(true)}>
              <Icon name="list" /> Status report
            </button>
            <button className="btn" disabled={!customProfiles.length} onClick={() => downloadText(`vortex-map-profiles-backup-${stamp()}.json`, JSON.stringify(customProfiles, null, 2), 'application/json')}>
              <Icon name="download" /> Back up my profiles
            </button>
            <label className="btn cursor-pointer">
              <Icon name="upload" /> Restore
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
                    const list = (Array.isArray(data) ? data : [data]).filter(isValidProfile);
                    for (const p of list) saveProfile({ ...emptyProfile(), ...p, id: p.id?.startsWith('custom-') ? p.id : `custom-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 5)}`, builtin: false, status: p.status ?? 'user-imported', userUsages: p.userUsages ?? [], userValues: p.userValues ?? [] });
                    toast(list.length ? 'ok' : 'error', list.length ? `Restored ${list.length} profile(s)` : 'No valid map profiles in that file');
                  } catch {
                    toast('error', 'That file is not valid JSON');
                  }
                }}
              />
            </label>
            <button className="btn-primary" onClick={() => setEditing(emptyProfile())}>
              <Icon name="plus" /> New custom map
            </button>
          </>
        }
      />

      <ImportPanel profiles={profiles} />

      <div className="mb-3 flex flex-wrap items-center gap-2">
        <div className="relative w-full max-w-xs">
          <Icon name="search" className="absolute left-2.5 top-2.5 h-4 w-4 text-muted" />
          <input className="input pl-8" placeholder={`Search ${profiles.length} maps`} value={q} onChange={(e) => setQ(e.target.value)} aria-label="Search maps" />
        </div>
        <div className="w-60">
          <MultiSelect options={Object.keys(STATUS_LABELS)} value={statuses} onChange={setStatuses} labelFor={(s) => `${STATUS_LABELS[s as VerificationStatus]} (${counts(s as VerificationStatus)})`} placeholder="All statuses" />
        </div>
        <span className="text-xs text-muted">
          {counts('verified')} verified · {counts('user-imported')} imported · {counts('outdated')} outdated · {counts('missing')} missing
        </span>
      </div>

      <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
        {shown.map((p) => (
          <ProfileCard key={p.id} p={p} active={p.id === activeProfileId || p.id === `custom-${activeProfileId}`} onEdit={setEditing} />
        ))}
      </div>
      <p className="mt-4 text-xs text-muted">
        Map list follows iZurvive. Definitions are bundled only where the source allows redistribution (Bohemia's official files and MIT-licensed maps). Other maps load their definitions in your browser from the exact GitHub revision that was verified. Your own server's files are always the most accurate: import them to replace any profile.
      </p>
      {editing && <ProfileEditor initial={editing} onClose={() => setEditing(null)} />}
      <Modal
        open={report}
        onClose={() => setReport(false)}
        wide
        title="Map definitions report"
        footer={
          <>
            <button className="btn" onClick={() => downloadText(`vortex-map-report-${stamp()}.txt`, reportText, 'text/plain')}>
              Download
            </button>
            <button className="btn-primary" onClick={async () => ((await copyText(reportText)) ? toast('ok', 'Report copied') : toast('error', 'Clipboard unavailable — select the text and copy it'))}>
              <Icon name="copy" /> Copy report
            </button>
          </>
        }
      >
        <textarea readOnly className="input h-[55vh] py-2 font-mono text-xs" value={reportText} aria-label="Report text" onFocus={(e) => e.target.select()} />
      </Modal>
    </div>
  );
}

