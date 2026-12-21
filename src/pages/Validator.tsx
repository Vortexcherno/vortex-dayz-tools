import { useEffect, useMemo, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { Badge, Card, DropZone, Empty, Icon, Modal, PageHeader, Stat, MapStatusBanner } from '../components/ui';
import { downloadText, stamp } from '../lib/storage';
import { serializeType, serializeTypes, type TypeEntry } from '../lib/typesxml';
import { FileIssueView } from '../components/FileIssueView';
import { FIX_LABELS, applyFix, validateEntries, validateTypesSource, type FixKind, type Issue, type Severity, type ValidationReport } from '../lib/validate';
import { planMerge } from '../lib/edit';
import { useActiveProfile, useApp } from '../store/app';

type Mode = { kind: 'workspace' } | { kind: 'file'; name: string; text: string; entries: TypeEntry[]; fixed: boolean; parsed: boolean };

const sevTone: Record<Severity, 'bad' | 'warn' | 'accent'> = { critical: 'bad', warning: 'warn', info: 'accent' };

export default function Validator() {
  const [params] = useSearchParams();
  const nav = useNavigate();
  const s = useApp();
  const profile = useActiveProfile();
  const [mode, setMode] = useState<Mode | null>(params.get('source') === 'workspace' && s.entries.length ? { kind: 'workspace' } : null);
  const [paste, setPaste] = useState('');
  const fromDash = !!params.get('sev');
  const [show, setShow] = useState<Record<Severity, boolean>>({ critical: true, warning: true, info: !fromDash });
  const [view, setView] = useState<'file' | 'list'>(params.get('view') === 'list' ? 'list' : 'file');
  const focusUid = params.get('uid');
  const [pendingFix, setPendingFix] = useState<{ fix: FixKind; issues: Issue[] } | null>(null);
  const [report, setReport] = useState<ValidationReport | null>(null);

  useEffect(() => {
    if (!mode) return setReport(null);
    const r =
      mode.kind === 'workspace'
        ? validateEntries(s.entries, profile)
        : mode.fixed || mode.parsed
          ? fileReport(mode)
          : validateTypesSource(mode.text, mode.name, profile);
    setReport(r);
    s.setLastValidation({ ...r.counts, at: Date.now() });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mode, s.entries, profile]);

  // Re-validate the already-parsed entries so issue ids map onto the same entries the fixes change.
  function fileReport(m: Extract<Mode, { kind: 'file' }>): ValidationReport {
    const full = validateTypesSource(m.text, m.name, profile);
    if (!m.fixed) {
      const byUid = new Map(full.parsedEntries.map((e, i) => [e.uid, m.entries[i]?.uid]));
      return { ...full, issues: full.issues.map((i) => (i.uid ? { ...i, uid: byUid.get(i.uid) } : i)) };
    }
    const r = validateEntries(m.entries, profile);
    const notes = full.issues.filter((i) => i.code === 'note' || i.code === 'root');
    return { ...r, issues: [...r.issues, ...notes], counts: { ...r.counts, info: r.counts.info + notes.filter((n) => n.severity === 'info').length, critical: r.counts.critical + notes.filter((n) => n.severity === 'critical').length } };
  }

  // The text shown in the file view, and where each entry starts in it.
  const fileView = useMemo(() => {
    if (!mode) return null;
    if (mode.kind === 'file' && !mode.fixed) return { text: mode.text, starts: null as Map<string, number> | null };
    const list = mode.kind === 'workspace' ? s.entries : mode.entries;
    const starts = new Map<string, number>();
    let line = 3; // line 1: xml declaration, line 2: <types>
    for (const e of list) {
      starts.set(e.uid, line + (e.comments?.length ?? 0));
      line += serializeType(e).split('\n').length;
    }
    return { text: serializeTypes(list), starts };
  }, [mode, s.entries]);
  const fileLines = useMemo(() => fileView?.text.split('\n') ?? [], [fileView]);
  // Start at the item's <type> line, then look inside the item for the exact offending line.
  const lineFor = (i: Issue): number | undefined => {
    if (!fileView) return i.line;
    const start = fileView.starts ? (i.uid ? fileView.starts.get(i.uid) : i.code === 'root' ? 2 : undefined) ?? 1 : i.line;
    if (!start || !i.find?.length) return start;
    for (let n = start; n <= fileLines.length && n < start + 400; n++) {
      const t = fileLines[n - 1];
      if (i.find.some((f) => t.includes(f))) return n;
      if (n > start && t.includes('</type>')) break;
    }
    return start;
  };

  const issues = useMemo(() => report?.issues.filter((i) => show[i.severity]) ?? [], [report, show]);
  const fixable = useMemo(() => {
    const m = new Map<FixKind, Issue[]>();
    for (const i of report?.issues ?? []) if (i.fix && i.uid) (m.get(i.fix) ?? m.set(i.fix, []).get(i.fix)!).push(i);
    return m;
  }, [report]);

  const loadFile = async (files: File[]) => {
    const f = files[0];
    if (f.size > s.settings.maxXmlMB * 1024 * 1024) return s.toast('error', `${f.name} exceeds the ${s.settings.maxXmlMB} MB limit`);
    const text = await f.text();
    const r = validateTypesSource(text, f.name, profile);
    setMode({ kind: 'file', name: f.name, text, entries: r.parsedEntries, fixed: false, parsed: r.parsed });
  };

  const applyFixes = (fix: FixKind, list: Issue[]) => {
    const uids = new Set(list.map((i) => i.uid));
    if (mode?.kind === 'workspace') {
      s.commit(s.entries.map((e) => (uids.has(e.uid) ? applyFix(e, fix, profile) : e)));
      s.toast('ok', `${FIX_LABELS[fix]}: applied to ${uids.size} item(s). Undo with Ctrl+Z.`);
    } else if (mode?.kind === 'file') {
      setMode({ ...mode, entries: mode.entries.map((e) => (uids.has(e.uid) ? applyFix(e, fix, profile) : e)), fixed: true });
      s.toast('ok', `${FIX_LABELS[fix]}: applied to ${uids.size} item(s). Download the corrected copy when done; the original file is unchanged.`);
    }
  };

  return (
    <div>
      <PageHeader
        title="XML Validator"
        subtitle={`Checks syntax, structure, numbers, flags and ${profile.name} map references. Passing validation does not guarantee a file works in DayZ — it catches the mistakes that most often break a server.`}
        actions={
          mode && (
            <>
              {mode.kind === 'file' && (
                <>
                  <button
                    className="btn"
                    disabled={!mode.entries.length}
                    onClick={() => {
                      const plan = planMerge(s.entries, mode.entries);
                      s.commit([...s.entries, ...plan.additions]);
                      s.addSource({ name: mode.name, text: mode.text, importedAt: Date.now(), entryCount: mode.entries.length });
                      s.toast(plan.conflicts.length ? 'info' : 'ok', `Loaded ${plan.additions.length} items into Adjust Types Files${plan.conflicts.length ? `; ${plan.conflicts.length} already existed and were left as they were — import through Adjust Types Files to resolve them` : ''}`);
                      nav('/adjust');
                    }}
                  >
                    Load into Adjust Types Files
                  </button>
                  {mode.fixed && (
                    <button className="btn-primary" onClick={() => downloadText(`${mode.name.replace(/\.xml$/i, '')}-corrected-${stamp()}.xml`, serializeTypes(mode.entries))}>
                      <Icon name="download" /> Download corrected copy
                    </button>
                  )}
                </>
              )}
              <button className="btn" onClick={() => setMode(null)}>
                Validate something else
              </button>
            </>
          )
        }
      />

      <MapStatusBanner />
      {!mode ? (
        <div className="grid gap-4 lg:grid-cols-3">
          <Card title="Current workspace">
            <p className="mb-3 text-sm text-muted">{s.entries.length ? `${s.entries.length} items loaded in Adjust Types Files.` : 'No items loaded in Adjust Types Files yet.'}</p>
            <button className="btn-primary" disabled={!s.entries.length} onClick={() => setMode({ kind: 'workspace' })}>
              Validate workspace
            </button>
          </Card>
          <Card title="Upload a file">
            <DropZone compact multiple={false} accept=".xml" onFiles={loadFile} title="Drop a types.xml" hint="The file is read locally and never modified" />
          </Card>
          <Card title="Paste XML">
            <textarea className="input h-28 py-2 font-mono text-xs" value={paste} onChange={(e) => setPaste(e.target.value)} placeholder="<types> … </types>" aria-label="XML to validate" />
            <button
              className="btn mt-2"
              disabled={!paste.trim()}
              onClick={() => {
                const r = validateTypesSource(paste, 'pasted.xml', profile);
                setMode({ kind: 'file', name: 'pasted.xml', text: paste, entries: r.parsedEntries, fixed: false, parsed: r.parsed });
              }}
            >
              Validate pasted XML
            </button>
          </Card>
        </div>
      ) : (
        report && (
          <>
            <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
              <Stat label={mode.kind === 'workspace' ? 'Workspace items' : mode.name} value={report.entries} />
              <Stat label="Critical errors" value={report.counts.critical} tone={report.counts.critical ? 'bad' : 'ok'} />
              <Stat label="Warnings" value={report.counts.warning} tone={report.counts.warning ? 'warn' : 'ok'} />
              <Stat label="Recommendations" value={report.counts.info} tone="accent" />
            </div>

            {fixable.size > 0 && (
              <Card title="Safe automatic corrections" className="mt-4">
                <p className="mb-2 text-sm text-muted">Nothing is changed until you confirm. Workspace fixes can be undone with Ctrl+Z.</p>
                <div className="flex flex-wrap gap-2">
                  {[...fixable].map(([fix, list]) => (
                    <button key={fix} className="btn" onClick={() => setPendingFix({ fix, issues: list })}>
                      {FIX_LABELS[fix]} <Badge>{list.length}</Badge>
                    </button>
                  ))}
                </div>
              </Card>
            )}

            <div className="mt-4 flex flex-wrap items-center gap-3">
              <div className="flex rounded-md border border-line p-0.5 text-sm" role="tablist">
                {(['file', 'list'] as const).map((v) => (
                  <button key={v} role="tab" aria-selected={view === v} className={`rounded px-3 py-1 ${view === v ? 'bg-accent/15 text-accent' : 'text-muted'}`} onClick={() => setView(v)}>
                    {v === 'file' ? 'File view' : 'List view'}
                  </button>
                ))}
              </div>
              {(['critical', 'warning', 'info'] as Severity[]).map((sv) => (
                <label key={sv} className="flex items-center gap-1.5 text-xs">
                  <input type="checkbox" checked={show[sv]} onChange={(e) => setShow({ ...show, [sv]: e.target.checked })} />
                  {sv}
                </label>
              ))}
            </div>

            {view === 'file' && fileView ? (
              <div className="mt-3">
                <FileIssueView
                  text={fileView.text}
                  issues={issues}
                  lineFor={lineFor}
                  initialUid={focusUid}
                  onFix={(fix, i) => setPendingFix({ fix, issues: [i] })}
                  onGoTo={
                    mode.kind === 'workspace'
                      ? (i) => {
                          s.setFocus(i.uid!);
                          nav('/adjust');
                        }
                      : undefined
                  }
                />
              </div>
            ) : (
            <Card
              className="mt-3"
              bodyClass="p-0"
              title="Findings"
            >
              {issues.length ? (
                <ul className="max-h-[60vh] divide-y divide-line overflow-auto">
                  {issues.slice(0, 2000).map((i) => (
                    <li key={i.id} className="flex flex-wrap items-start gap-3 px-4 py-2.5">
                      <Badge tone={sevTone[i.severity]}>{i.severity}</Badge>
                      <div className="min-w-0 flex-1">
                        <div className="text-sm">
                          {i.name && <span className="mr-1.5 font-mono text-accent">{i.name}</span>}
                          {i.message}
                        </div>
                        {i.suggestion && <div className="text-xs text-muted">{i.suggestion}</div>}
                      </div>
                      {i.line && <span className="text-xs tabular-nums text-muted">line {i.line}</span>}
                      {i.fix && i.uid && (
                        <button className="btn btn-sm" onClick={() => setPendingFix({ fix: i.fix!, issues: [i] })}>
                          Fix
                        </button>
                      )}
                      {mode.kind === 'workspace' && i.uid && (
                        <button
                          className="btn btn-sm"
                          onClick={() => {
                            s.setFocus(i.uid!);
                            nav('/adjust');
                          }}
                        >
                          Go to item
                        </button>
                      )}
                    </li>
                  ))}
                  {issues.length > 2000 && <li className="px-4 py-2 text-xs text-muted">Showing the first 2000 findings.</li>}
                </ul>
              ) : (
                <Empty icon="check" title={report.issues.length ? 'All findings are hidden by the filters' : 'No problems found'}>
                  {!report.issues.length && 'The structure, values and references look correct for the selected map profile.'}
                </Empty>
              )}
            </Card>
            )}
          </>
        )
      )}

      <Modal
        open={!!pendingFix}
        onClose={() => setPendingFix(null)}
        title={pendingFix ? FIX_LABELS[pendingFix.fix] : ''}
        footer={
          <>
            <button className="btn" onClick={() => setPendingFix(null)}>
              Cancel
            </button>
            <button
              className="btn-primary"
              onClick={() => {
                if (pendingFix) applyFixes(pendingFix.fix, pendingFix.issues);
                setPendingFix(null);
              }}
            >
              Apply to {pendingFix?.issues.length} item(s)
            </button>
          </>
        }
      >
        <p className="mb-2 text-sm">These items will be changed:</p>
        <ul className="max-h-64 space-y-1 overflow-auto text-sm">
          {pendingFix?.issues.slice(0, 200).map((i) => (
            <li key={i.id}>
              <span className="font-mono text-accent">{i.name}</span> <span className="text-muted">— {i.message}</span>
            </li>
          ))}
        </ul>
      </Modal>
    </div>
  );
}
