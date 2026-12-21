import { useMemo, useState } from 'react';
import { Badge, Card, Empty, Icon, Modal, PageHeader, Stat, STATUS_TONE } from '../components/ui';
import { daysSince, diffDefinitions, isStale, sourceUrl, type MapSource, type MapVersion, type MapVersionState, type PendingKind, type UpdateRun } from '../lib/mapdb';
import { STATUS_LABELS, fetchRemoteDefinitions, type MapDefinitions } from '../lib/profiles';
import { copyText } from '../lib/storage';
import { useApp } from '../store/app';

const PENDING_LABEL: Record<PendingKind, string> = {
  'files-missing': 'Files missing',
  invalid: 'Update failed validation',
  'awaiting-files': 'Awaiting mission files',
  'workshop-update': 'Workshop update, files unavailable',
};

const fmt = (iso?: string | null) => (iso ? iso.slice(0, 16).replace('T', ' ') + (iso.length > 10 ? ' UTC' : '') : '—');
const short = (c?: string) => (c ? c.slice(0, 12) : '—');
const commitUrl = (s: MapSource, c: string) => (s.repo ? `https://github.com/${s.repo}/commit/${c}` : '');

/** owner/repo of this deployment: from the registry, or worked out from a *.github.io address. */
function deploymentRepo(configured: string): string | null {
  if (!/YOUR-GITHUB-USERNAME/.test(configured)) return configured;
  try {
    const m = /^([\w-]+)\.github\.io$/.exec(location.hostname);
    const seg = location.pathname.split('/').filter(Boolean)[0];
    if (m && seg) return `${m[1]}/${seg}`;
  } catch {
    /* not in a browser */
  }
  return null;
}

async function definitionsFor(s: MapSource, v: MapVersion): Promise<MapDefinitions> {
  if (v.definitions) return v.definitions;
  if (!s.repo || !s.limitsPath) throw new Error('No source to load from');
  return fetchRemoteDefinitions({ repo: s.repo, commit: v.commit, limitsPath: s.limitsPath, userPath: s.userPath ?? null });
}

function Changes({ v }: { v: MapVersion }) {
  const [all, setAll] = useState(false);
  if (!v.changes) return <span className="text-muted">First verified version</span>;
  if (!v.changes.added.length && !v.changes.removed.length) return <span className="text-muted">No definition changes</span>;
  const lines = [...v.changes.added.map((a) => ['+', a]), ...v.changes.removed.map((r) => ['−', r])];
  const shown = all ? lines : lines.slice(0, 10);
  return (
    <div className="space-y-0.5">
      <div className="text-muted">
        {v.changes.added.length} added · {v.changes.removed.length} removed
      </div>
      {shown.map(([sign, t]) => (
        <div key={sign + t} className={sign === '+' ? 'text-ok' : 'text-bad'}>
          {sign} {t}
        </div>
      ))}
      {lines.length > 10 && (
        <button className="text-accent hover:underline" onClick={() => setAll(!all)}>
          {all ? 'Show fewer' : `Show all ${lines.length}`}
        </button>
      )}
    </div>
  );
}

function MapDetail({ s, st, onClose }: { s: MapSource; st: MapVersionState; onClose: () => void }) {
  const { pins, setPin, toast } = useApp();
  const versions = [st.current, ...st.history].filter(Boolean) as MapVersion[];
  const [a, setA] = useState(versions[1]?.commit ?? '');
  const [b, setB] = useState(versions[0]?.commit ?? '');
  const [cmp, setCmp] = useState<{ added: string[]; removed: string[] } | string | null>(null);
  const compare = async () => {
    const va = versions.find((v) => v.commit === a);
    const vb = versions.find((v) => v.commit === b);
    if (!va || !vb) return;
    setCmp('Loading…');
    try {
      setCmp(diffDefinitions(await definitionsFor(s, va), await definitionsFor(s, vb)));
    } catch (e) {
      setCmp(`Could not load one of the versions: ${(e as Error).message}`);
    }
  };
  const pinned = pins[s.id];
  return (
    <Modal open wide onClose={onClose} title={`${s.name} · versions and updates`}>
      <div className="space-y-4 text-sm">
        <div className="flex flex-wrap items-center gap-2">
          <Badge tone={STATUS_TONE[st.status]}>{STATUS_LABELS[st.status]}</Badge>
          {pinned && <Badge tone="accent">Older version pinned on this device</Badge>}
          <span className="text-muted">Mission folder</span> <span className="font-mono">{s.missionFolder}</span>
          {sourceUrl(s) && (
            <a className="text-accent hover:underline" href={sourceUrl(s)} target="_blank" rel="noreferrer">
              Source
            </a>
          )}
          {s.workshopId && (
            <a className="text-accent hover:underline" href={`https://steamcommunity.com/sharedfiles/filedetails/?id=${s.workshopId}`} target="_blank" rel="noreferrer">
              Workshop
            </a>
          )}
        </div>

        {st.pending && (
          <div className="rounded-md border border-warn/40 bg-warn/10 p-3">
            <div className="font-medium text-warn">{PENDING_LABEL[st.pending.kind]}</div>
            <p className="mt-1">{st.pending.detail}</p>
            {st.pending.missingFiles && <p className="mt-1 text-xs">Files needed: {st.pending.missingFiles.join(', ')}</p>}
            <p className="mt-1 text-xs text-muted">
              Detected {fmt(st.pending.detectedAt)} ·{' '}
              <a className="text-accent hover:underline" href={st.pending.sourceUrl} target="_blank" rel="noreferrer">
                original source
              </a>{' '}
              · <a className="text-accent hover:underline" href="#/maps">import files manually</a>
            </p>
          </div>
        )}
        {!st.current && s.manual && (
          <div className="rounded-md border border-bad/40 bg-bad/10 p-3">
            <div className="font-medium text-bad">No verified version</div>
            <p className="mt-1">{s.manual.reason}</p>
            <p className="mt-1 text-xs">Tried: {s.manual.sourceAttempted}. Needed: cfglimitsdefinition.xml and cfglimitsdefinitionuser.xml (if present). <a className="text-accent hover:underline" href="#/maps">Import them on Map Profiles.</a></p>
          </div>
        )}

        {versions.length > 0 && (
          <div>
            <div className="label mb-1.5">Version history (newest first)</div>
            <div className="overflow-x-auto rounded border border-line">
              <table className="w-full text-xs">
                <thead>
                  <tr>
                    <th className="th">Revision</th>
                    <th className="th">Source date</th>
                    <th className="th">Verified</th>
                    <th className="th">Definitions</th>
                    <th className="th">Changes</th>
                    <th className="th"></th>
                  </tr>
                </thead>
                <tbody>
                  {versions.map((v, i) => {
                    const isPinned = pinned === v.commit;
                    const inUse = pinned ? isPinned : i === 0;
                    return (
                      <tr key={v.commit} className="border-t border-line align-top">
                        <td className="td font-mono">
                          {commitUrl(s, v.commit) ? (
                            <a className="text-accent hover:underline" href={commitUrl(s, v.commit)} target="_blank" rel="noreferrer">
                              {short(v.commit)}
                            </a>
                          ) : (
                            short(v.commit)
                          )}
                          <div className="mt-1 flex gap-1">
                            {i === 0 && <Badge tone="ok">published</Badge>}
                            {inUse && <Badge tone="accent">in use here</Badge>}
                          </div>
                        </td>
                        <td className="td whitespace-nowrap">{v.commitDate}</td>
                        <td className="td whitespace-nowrap">{fmt(v.verifiedAt)}</td>
                        <td className="td whitespace-nowrap">
                          {v.counts.categories} cat · {v.counts.usages} use · {v.counts.values} val · {v.counts.tags} tag
                          {v.validation.warnings.length > 0 && <div className="mt-1 text-warn">{v.validation.warnings.length} source warning(s)</div>}
                        </td>
                        <td className="td max-w-[280px]">
                          <Changes v={v} />
                        </td>
                        <td className="td whitespace-nowrap">
                          {!inUse && (
                            <button
                              className="btn btn-sm"
                              onClick={() => {
                                setPin(s.id, i === 0 ? null : v.commit);
                                toast('ok', i === 0 ? `${s.name}: back to the published version on this device.` : `${s.name}: using ${short(v.commit)} on this device. The published database is unchanged.`);
                              }}
                            >
                              {i === 0 ? 'Use published' : 'Use on this device'}
                            </button>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
            <p className="mt-1.5 text-xs text-muted">Choosing an older version only affects this browser. To roll back the published site, run the update workflow with rollback <span className="font-mono">{s.id}@&lt;revision&gt;</span>.</p>
          </div>
        )}

        {versions.length > 1 && (
          <div>
            <div className="label mb-1.5">Compare two versions</div>
            <div className="flex flex-wrap items-center gap-2">
              {[a, b].map((val, k) => (
                <select key={k} className="input h-8 w-56" value={val} onChange={(e) => (k ? setB : setA)(e.target.value)} aria-label={k ? 'Newer version' : 'Older version'}>
                  {versions.map((v) => (
                    <option key={v.commit} value={v.commit}>
                      {short(v.commit)} · {v.commitDate}
                    </option>
                  ))}
                </select>
              ))}
              <button className="btn btn-sm" onClick={compare} disabled={a === b}>
                Compare
              </button>
            </div>
            {typeof cmp === 'string' && <p className="mt-2 text-xs text-muted">{cmp}</p>}
            {cmp && typeof cmp === 'object' && (
              <div className="mt-2 rounded border border-line p-2 text-xs">
                {!cmp.added.length && !cmp.removed.length ? <span className="text-muted">No differences in the economy definitions.</span> : <Changes v={{ changes: cmp } as MapVersion} />}
              </div>
            )}
          </div>
        )}
      </div>
    </Modal>
  );
}

function RunRow({ r }: { r: UpdateRun }) {
  const [open, setOpen] = useState(false);
  return (
    <li className="px-4 py-2.5">
      <button className="flex w-full flex-wrap items-center gap-2 text-left" onClick={() => setOpen(!open)} aria-expanded={open}>
        <span className="tabular-nums">{fmt(r.at)}</span>
        <Badge>{r.trigger}</Badge>
        <Badge tone={r.ok ? 'ok' : 'bad'}>{r.ok ? 'OK' : 'Problems'}</Badge>
        <span className="text-xs text-muted">
          {r.checked} checked · {r.updated.length} updated · {r.pending.length} pending · {r.failed.length} failed{r.discoveries.length ? ` · ${r.discoveries.length} discoveries` : ''}
        </span>
        <Icon name="chevron" className={`ml-auto h-4 w-4 text-muted ${open ? 'rotate-180' : ''}`} />
      </button>
      {open && (
        <ul className="mt-2 space-y-1 text-xs">
          {r.updated.map((u) => (
            <li key={u.id} className="text-ok">
              ⬆ {u.id}: {short(u.from ?? undefined)} → {short(u.to)} (+{u.added} / −{u.removed})
            </li>
          ))}
          {r.pending.map((p) => (
            <li key={p.id} className="text-warn">
              … {p.id} ({PENDING_LABEL[p.kind]}): {p.detail}
            </li>
          ))}
          {r.failed.map((f) => (
            <li key={f.id} className="text-bad">
              ✗ {f.id}: {f.reason}
            </li>
          ))}
          {r.discoveries.map((d) => (
            <li key={d} className="text-accent">
              ? {d}
            </li>
          ))}
          {r.notes.map((n) => (
            <li key={n} className="text-muted">
              · {n}
            </li>
          ))}
          {!r.updated.length && !r.pending.length && !r.failed.length && !r.discoveries.length && !r.notes.length && <li className="text-muted">No changes.</li>}
        </ul>
      )}
    </li>
  );
}

export default function Updates() {
  const { mapDb: db, mapDbOrigin, mapDbFetchedAt, refreshMapDb, pins, toast } = useApp();
  const [busy, setBusy] = useState(false);
  const [detail, setDetail] = useState<string | null>(null);
  const [filter, setFilter] = useState<'all' | 'attention'>('all');
  const repo = deploymentRepo(db.sources.repository);
  const stale = isStale(db);
  const rows = useMemo(
    () =>
      db.sources.maps.map((s) => {
        const st = db.versions.maps[s.id];
        const latest = st?.latestSeen;
        const updateAvailable = !!(latest?.commit && st.current && latest.commit !== st.current.commit);
        return { s, st, latest, updateAvailable, attention: !!st?.pending || st?.status === 'missing' || updateAvailable };
      }),
    [db],
  );
  const lastRun = db.history.runs[0];
  const failedRuns = db.history.runs.filter((r) => !r.ok).length;
  const pendingCount = rows.filter((r) => r.st?.pending).length;
  const shown = filter === 'all' ? rows : rows.filter((r) => r.attention);
  const manual = rows.filter((r) => r.st?.status === 'missing' || r.st?.pending);
  const detailRow = rows.find((r) => r.s.id === detail);

  const manualText = () =>
    [
      'VORTEX DayZ Tools - Manual import requirements',
      `Generated ${new Date().toISOString().slice(0, 10)}`,
      '',
      ...manual.flatMap(({ s, st }) => [
        `[ ] ${s.name} (${s.missionFolder})`,
        `    Needed: ${(st.pending?.missingFiles ?? ['cfglimitsdefinition.xml', 'cfglimitsdefinitionuser.xml (if present)']).join(', ')}`,
        `    Why: ${st.pending?.detail ?? s.manual?.reason ?? ''}`,
        `    Source: ${st.pending?.sourceUrl || sourceUrl(s) || s.manual?.sourceAttempted || 'unknown'}`,
        '',
      ]),
      'Import on Map Profiles > Import map files (XML, mission folder, ZIP or GitHub link).',
    ].join('\n');

  return (
    <div>
      <PageHeader
        title="Update Manager"
        subtitle="Map definitions are checked against their sources every day by a free GitHub Actions workflow. Valid changes are archived, compared, tested and published with the site; anything that fails keeps the last verified version. Profiles you imported yourself are never touched."
        actions={
          <>
            <button
              className="btn"
              disabled={busy}
              onClick={async () => {
                setBusy(true);
                const r = await refreshMapDb();
                setBusy(false);
                toast(r.ok ? 'ok' : 'error', r.message);
              }}
            >
              <Icon name="redo" /> {busy ? 'Refreshing…' : 'Refresh my copy'}
            </button>
            {repo ? (
              <a className="btn-primary" href={`https://github.com/${repo}/actions/workflows/update-maps.yml`} target="_blank" rel="noreferrer" title="Opens GitHub; choose Run workflow (repository owner only)">
                <Icon name="arrow" /> Run update now
              </a>
            ) : (
              <span className="btn-primary pointer-events-none opacity-50" title="Set the repository in data/map-sources.json">
                Run update now
              </span>
            )}
          </>
        }
      />

      {stale && (
        <div className="mb-4 rounded-md border border-warn/50 bg-warn/10 p-3 text-sm text-warn" role="status">
          <div className="font-medium">Automatic updates may be paused</div>
          <p className="mt-1">
            The last successful check was {Math.floor(daysSince(db.versions.lastSuccessfulCheck))} days ago ({fmt(db.versions.lastSuccessfulCheck)}). GitHub pauses scheduled workflows in public repositories after 60 days without activity; the daily commit normally prevents that, but a failing workflow or a disabled schedule stops it. Repository owner: open Actions → "Update map definitions", re-enable it if prompted, and run it.
            {mapDbOrigin === 'bundled' && ' You can also try Refresh my copy in case this page is older than the published data.'}
          </p>
        </div>
      )}

      <div className="grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-6">
        <Stat label="Map database" value={<span className="text-base">{fmt(db.versions.generatedAt)}</span>} hint={mapDbOrigin === 'refreshed' ? `refreshed copy${mapDbFetchedAt ? ` · ${fmt(mapDbFetchedAt)}` : ''}` : 'included with this site'} />
        <Stat label="Last successful check" value={<span className="text-base">{fmt(db.versions.lastSuccessfulCheck)}</span>} tone={stale ? 'warn' : undefined} hint={lastRun ? `last run: ${lastRun.trigger}` : ''} />
        <Stat label="Verified maps" value={rows.filter((r) => r.st?.status === 'verified').length} tone="ok" hint={`${rows.filter((r) => r.st?.status === 'outdated').length} outdated`} />
        <Stat label="Pending updates" value={pendingCount} tone={pendingCount ? 'warn' : undefined} hint="kept on last verified version" />
        <Stat label="Missing" value={rows.filter((r) => r.st?.status === 'missing').length} tone="bad" hint="manual import needed" />
        <Stat label="Failed runs" value={failedRuns} tone={failedRuns ? 'bad' : undefined} hint={`of ${db.history.runs.length} recorded`} />
      </div>

      <Card
        className="mt-5"
        bodyClass="p-0"
        title="Map versions"
        actions={
          <div className="flex rounded-md border border-line p-0.5 text-xs">
            {(['all', 'attention'] as const).map((f) => (
              <button key={f} className={`rounded px-2.5 py-1 ${filter === f ? 'bg-accent/15 text-accent' : 'text-muted'}`} onClick={() => setFilter(f)}>
                {f === 'all' ? `All (${rows.length})` : `Needs attention (${rows.filter((r) => r.attention).length})`}
              </button>
            ))}
          </div>
        }
      >
        <div className="overflow-x-auto">
          <table className="w-full min-w-[900px] text-sm">
            <thead>
              <tr>
                <th className="th">Map</th>
                <th className="th">Status</th>
                <th className="th">Installed version</th>
                <th className="th">Latest available</th>
                <th className="th">Last checked</th>
                <th className="th">Source</th>
                <th className="th">Notes</th>
                <th className="th"></th>
              </tr>
            </thead>
            <tbody>
              {shown.map(({ s, st, latest, updateAvailable }) => (
                <tr key={s.id} className="border-t border-line align-top">
                  <td className="td font-medium">{s.name}</td>
                  <td className="td">{st && <Badge tone={STATUS_TONE[st.status]}>{STATUS_LABELS[st.status]}</Badge>}</td>
                  <td className="td whitespace-nowrap text-xs">
                    {st?.current ? (
                      <>
                        <span className="font-mono">{short(st.current.commit)}</span> · {st.current.commitDate}
                        {pins[s.id] && <div className="text-accent">this device: {short(pins[s.id])}</div>}
                      </>
                    ) : (
                      <span className="text-muted">none</span>
                    )}
                  </td>
                  <td className="td whitespace-nowrap text-xs">
                    {latest?.commit ? (
                      <span className={updateAvailable ? 'text-warn' : ''}>
                        <span className="font-mono">{short(latest.commit)}</span> · {latest.commitDate}
                      </span>
                    ) : (
                      <span className="text-muted">no public files</span>
                    )}
                    {latest?.workshopUpdated && <div className="text-muted">Workshop: {latest.workshopUpdated.slice(0, 10)}</div>}
                  </td>
                  <td className="td whitespace-nowrap text-xs">{fmt(st?.lastChecked)}</td>
                  <td className="td text-xs">
                    {sourceUrl(s) ? (
                      <a className="text-accent hover:underline" href={sourceUrl(s)} target="_blank" rel="noreferrer">
                        {s.repo ?? `Workshop ${s.workshopId}`}
                      </a>
                    ) : (
                      <span className="text-muted">{s.manual?.sourceAttempted}</span>
                    )}
                  </td>
                  <td className="td text-xs">
                    {st?.pending ? <span className="text-warn">{PENDING_LABEL[st.pending.kind]}</span> : st?.status === 'missing' ? <span className="text-bad">Manual import needed</span> : updateAvailable ? <span className="text-warn">Newer revision seen</span> : <span className="text-muted">Up to date</span>}
                  </td>
                  <td className="td">
                    <button className="btn btn-sm" onClick={() => setDetail(s.id)}>
                      Details
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Card>

      <div className="mt-5 grid gap-4 lg:grid-cols-2">
        <Card title="Update history" bodyClass="p-0">
          {db.history.runs.length ? (
            <ul className="max-h-[420px] divide-y divide-line overflow-auto">
              {db.history.runs.map((r) => (
                <RunRow key={r.at + r.trigger} r={r} />
              ))}
            </ul>
          ) : (
            <Empty title="No update runs recorded yet" />
          )}
        </Card>
        <Card
          title="Manual import requirements"
          actions={
            manual.length > 0 && (
              <button className="btn btn-sm" onClick={async () => ((await copyText(manualText())) ? toast('ok', 'List copied') : toast('error', 'Clipboard unavailable'))}>
                <Icon name="copy" className="h-3.5 w-3.5" /> Copy list
              </button>
            )
          }
        >
          {manual.length ? (
            <ul className="space-y-3 text-sm">
              {manual.map(({ s, st }) => (
                <li key={s.id}>
                  <div className="font-medium">
                    {s.name} <span className="font-mono text-xs text-muted">{s.missionFolder}</span>
                  </div>
                  <div className="text-xs text-muted">{st.pending?.detail ?? s.manual?.reason}</div>
                  <div className="text-xs">
                    Needed: {(st.pending?.missingFiles ?? ['cfglimitsdefinition.xml', 'cfglimitsdefinitionuser.xml (if present)']).join(', ')} ·{' '}
                    {(st.pending?.sourceUrl || sourceUrl(s)) && (
                      <a className="text-accent hover:underline" href={st.pending?.sourceUrl || sourceUrl(s)} target="_blank" rel="noreferrer">
                        source
                      </a>
                    )}
                  </div>
                </li>
              ))}
            </ul>
          ) : (
            <Empty icon="check" title="Nothing needs a manual import" />
          )}
          <a className="btn btn-sm mt-3" href="#/maps">
            Go to Map Profiles import
          </a>
        </Card>
      </div>

      <Card title="For the repository owner" className="mt-5">
        <ul className="list-disc space-y-1 pl-5 text-sm text-muted">
          <li>The workflow runs daily at 07:17 UTC. To run it now: GitHub → Actions → “Update map definitions” → Run workflow. Leave the fields empty to check every map, or enter map ids to check only those.</li>
          <li>
            To roll back the published site, run it with <span className="font-mono">rollback</span> set to <span className="font-mono">map-id@revision</span> (revisions are listed in each map's Details).
          </li>
          <li>Add or change sources in <span className="font-mono">data/map-sources.json</span>. Set its <span className="font-mono">repository</span> field to your owner/repo so the Run update now button links correctly.</li>
          <li>Each run commits the database and redeploys the site directly (a GITHUB_TOKEN push cannot trigger the deploy workflow on its own). Invalid data fails validation and is never published.</li>
        </ul>
      </Card>

      {detailRow && detailRow.st && <MapDetail s={detailRow.s} st={detailRow.st} onClose={() => setDetail(null)} />}
    </div>
  );
}
