import { useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Badge, Card, DropZone, Empty, Icon, PageHeader, Progress, Stat } from '../components/ui';
import { runAnalysis, type AnalysisHandle } from '../lib/runAnalysis';
import { useApp } from '../store/app';
import type { PboReport } from '../lib/analyzer';

function fmtBytes(n: number) {
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(1)} KB`;
  return `${(n / 1024 / 1024).toFixed(1)} MB`;
}

function ReportCard({ r }: { r: PboReport }) {
  const [showFiles, setShowFiles] = useState(false);
  const ok = r.configs.filter((c) => c.status === 'ok').length;
  return (
    <Card
      title={
        <span className="flex flex-wrap items-center gap-2">
          <Icon name="archive" className="h-4 w-4 text-accent" />
          {r.fileName}
          <span className="font-normal text-muted">{fmtBytes(r.size)}</span>
          {r.error ? <Badge tone="bad">{r.errorKind === 'protected' ? 'Protected' : r.errorKind === 'limit' ? 'Over limit' : 'Damaged'}</Badge> : <Badge tone={ok ? 'ok' : 'warn'}>{ok} config{ok === 1 ? '' : 's'} decoded</Badge>}
        </span>
      }
      actions={
        !r.error && (
          <button className="btn btn-sm" onClick={() => setShowFiles(!showFiles)}>
            {showFiles ? 'Hide' : 'Show'} {r.files.length} files
          </button>
        )
      }
    >
      {r.error && <p className="text-sm text-bad">{r.error}</p>}
      <div className="grid gap-4 md:grid-cols-2">
        <div>
          {r.prefix && (
            <p className="mb-2 text-xs text-muted">
              Prefix <span className="font-mono text-fg">{r.prefix}</span>
            </p>
          )}
          {r.configs.length > 0 && (
            <ul className="space-y-1 text-sm">
              {r.configs.map((c) => (
                <li key={c.path} className="flex items-start gap-2">
                  <Badge tone={c.status === 'ok' ? 'ok' : c.status === 'skipped' ? 'muted' : 'bad'}>{c.kind === 'bin' ? 'config.bin' : 'config.cpp'}</Badge>
                  <span className="min-w-0 flex-1">
                    <span className="break-all font-mono text-xs">{c.path}</span>
                    {c.message && <span className={`block text-xs ${c.status === 'error' ? 'text-bad' : 'text-muted'}`}>{c.message}</span>}
                  </span>
                </li>
              ))}
            </ul>
          )}
        </div>
        <div>
          {r.patches.length > 0 && (
            <div className="text-sm">
              <div className="label mb-1">CfgPatches</div>
              {r.patches.map((p) => (
                <div key={p.name} className="mb-1.5">
                  <span className="font-mono text-xs">{p.name}</span>
                  {p.requiredAddons.length > 0 && <div className="text-xs text-muted">requires {p.requiredAddons.join(', ')}</div>}
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
      {r.warnings.length > 0 && (
        <ul className="mt-3 space-y-1 rounded border border-warn/30 bg-warn/5 p-2 text-xs text-warn">
          {r.warnings.slice(0, 20).map((w, i) => (
            <li key={i}>{w}</li>
          ))}
          {r.warnings.length > 20 && <li>…and {r.warnings.length - 20} more</li>}
        </ul>
      )}
      {showFiles && (
        <div className="mt-3 max-h-72 overflow-auto rounded border border-line">
          <table className="w-full text-xs">
            <thead>
              <tr>
                <th className="th">Path</th>
                <th className="th text-right">Size</th>
                <th className="th">Storage</th>
              </tr>
            </thead>
            <tbody>
              {r.files.map((f) => (
                <tr key={f.name} className="border-t border-line">
                  <td className="td break-all font-mono">{f.name}</td>
                  <td className="td text-right tabular-nums">{fmtBytes(f.size)}</td>
                  <td className="td">{f.encrypted ? <Badge tone="bad">encrypted</Badge> : f.compressed ? 'LZSS' : 'stored'}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </Card>
  );
}

export default function PboAnalyzer() {
  const nav = useNavigate();
  const { analysis, setAnalysis, settings, toast } = useApp();
  const [busy, setBusy] = useState(false);
  const [progress, setProgress] = useState({ f: 0, m: '' });
  const [append, setAppend] = useState(false);
  const handle = useRef<AnalysisHandle | null>(null);

  const start = async (files: File[]) => {
    const limit = settings.maxPboMB * 1024 * 1024;
    const tooBig = files.filter((f) => f.size > limit);
    if (tooBig.length) toast('error', `Skipped ${tooBig.map((f) => f.name).join(', ')}: larger than the ${settings.maxPboMB} MB limit (change it in Settings).`);
    const ok = files.filter((f) => f.size <= limit);
    if (!ok.length) return;
    setBusy(true);
    setProgress({ f: 0, m: 'Starting' });
    const h = runAnalysis(ok, (f, m) => setProgress({ f, m }));
    handle.current = h;
    try {
      const res = await h.promise;
      setAnalysis(res, append);
      const errs = res.reports.filter((r) => r.error).length;
      toast(errs ? 'info' : 'ok', `Analyzed ${res.reports.length} PBO${res.reports.length === 1 ? '' : 's'}: ${res.items.length} classes found${errs ? `, ${errs} could not be read` : ''}.`);
    } catch (e) {
      if ((e as Error).message === 'cancelled') toast('info', 'Analysis cancelled');
      else toast('error', `Analysis failed: ${(e as Error).message}`);
    } finally {
      setBusy(false);
      handle.current = null;
    }
  };

  return (
    <div>
      <PageHeader
        title="PBO Analyzer"
        subtitle="Open one or more mod PBOs. Archives are read locally: config.cpp and config.bin are decoded, inheritance is resolved and every class is classified. Protected or encrypted archives are reported, never bypassed."
        actions={
          analysis && (
            <>
              <button className="btn" onClick={() => setAnalysis(null)}>
                Clear results
              </button>
              <button className="btn-primary" onClick={() => nav('/classnames')}>
                Open Class Names <Icon name="arrow" />
              </button>
            </>
          )
        }
      />
      {busy ? (
        <Card>
          <div className="flex items-center gap-4">
            <div className="flex-1">
              <Progress value={progress.f} label={progress.m} />
            </div>
            <button className="btn-danger" onClick={() => handle.current?.cancel()}>
              Cancel
            </button>
          </div>
        </Card>
      ) : (
        <>
          <DropZone accept=".pbo" onFiles={start} title="Drop .pbo files here or click to browse" hint={`Multiple files supported · up to ${settings.maxPboMB} MB each · nothing is uploaded`} />
          {analysis && (
            <label className="mt-2 flex items-center gap-2 text-sm text-muted">
              <input type="checkbox" checked={append} onChange={(e) => setAppend(e.target.checked)} />
              Add new PBOs to the current results instead of replacing them
            </label>
          )}
        </>
      )}

      {analysis ? (
        <>
          <div className="mt-5 grid grid-cols-2 gap-3 md:grid-cols-4">
            <Stat label="Classes found" value={analysis.items.length} tone="accent" />
            <Stat label="Spawnable" value={analysis.items.filter((i) => i.spawn === 'spawnable').length} tone="ok" />
            <Stat label="Uncertain / missing parents" value={analysis.items.filter((i) => i.spawn === 'uncertain' || i.dependency === 'missing').length} tone="warn" />
            <Stat label="Duplicate classnames" value={analysis.items.filter((i) => i.duplicateOf?.length).length} />
          </div>
          <div className="mt-5 space-y-3">
            {analysis.reports.map((r, i) => (
              <ReportCard key={r.fileName + i} r={r} />
            ))}
          </div>
        </>
      ) : (
        !busy && (
          <Card className="mt-5">
            <Empty icon="archive" title="No PBOs analyzed yet">
              Supported: standard and LZSS-compressed PBO entries, text config.cpp (with #include and simple #define), and binarized config.bin. CfgVehicles, CfgWeapons, CfgMagazines, CfgAmmo and CfgPatches are analyzed. Load the PBOs a mod depends on together so inherited properties can be resolved.
            </Empty>
          </Card>
        )
      )}
    </div>
  );
}
