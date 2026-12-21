import { useEffect, useMemo, useRef, useState } from 'react';
import { useVirtualizer } from '@tanstack/react-virtual';
import { Badge, Icon } from './ui';
import { ISSUE_EXPLANATIONS, FIX_LABELS, type Issue, type Severity, type FixKind } from '../lib/validate';

const LINE_H = 20;
const sevRank: Record<Severity, number> = { critical: 0, warning: 1, info: 2 };
const lineBg: Record<Severity, string> = { critical: 'bg-bad/15', warning: 'bg-warn/10', info: 'bg-accent/5' };
const gutterMark: Record<Severity, string> = { critical: 'bg-bad', warning: 'bg-warn', info: 'bg-accent' };

/**
 * Shows the XML with problem lines highlighted, and a notes panel on the right
 * that explains the selected problem and how to fix it.
 */
export function FileIssueView({
  text,
  issues,
  lineFor,
  initialUid,
  onFix,
  onGoTo,
}: {
  text: string;
  issues: Issue[];
  lineFor: (i: Issue) => number | undefined;
  initialUid?: string | null;
  onFix?: (fix: FixKind, issue: Issue) => void;
  onGoTo?: (issue: Issue) => void;
}) {
  const lines = useMemo(() => text.split('\n'), [text]);
  const located = useMemo(() => issues.map((i) => ({ issue: i, line: lineFor(i) })).filter((x) => x.line !== undefined) as { issue: Issue; line: number }[], [issues, lineFor]);
  const byLine = useMemo(() => {
    const m = new Map<number, Issue[]>();
    for (const { issue, line } of located) (m.get(line) ?? m.set(line, []).get(line)!).push(issue);
    return m;
  }, [located]);
  const ordered = useMemo(() => [...located].sort((a, b) => sevRank[a.issue.severity] - sevRank[b.issue.severity] || a.line - b.line), [located]);
  const [sel, setSel] = useState<Issue | null>(null);

  const parent = useRef<HTMLDivElement>(null);
  const v = useVirtualizer({ count: lines.length, getScrollElement: () => parent.current, estimateSize: () => LINE_H, overscan: 30 });

  const select = (i: Issue) => {
    setSel(i);
    const l = lineFor(i);
    if (l) v.scrollToIndex(Math.max(0, l - 4), { align: 'start' });
  };
  useEffect(() => {
    const start = (initialUid && ordered.find((o) => o.issue.uid === initialUid)) || ordered[0];
    if (start) setTimeout(() => select(start.issue), 0);
    else setSel(null);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [initialUid, text]);

  const idx = sel ? ordered.findIndex((o) => o.issue.id === sel.id) : -1;
  const step = (d: number) => {
    if (!ordered.length) return;
    const n = ordered[(idx + d + ordered.length) % ordered.length];
    select(n.issue);
  };
  const selLine = sel ? lineFor(sel) : undefined;
  const ex = sel ? ISSUE_EXPLANATIONS[sel.code] : undefined;
  const sameLine = selLine ? (byLine.get(selLine) ?? []).filter((i) => i.id !== sel?.id) : [];

  return (
    <div className="grid gap-3 lg:grid-cols-[minmax(0,1fr)_360px]">
      <div className="card min-w-0 overflow-hidden">
        <div className="flex items-center gap-3 border-b border-line px-3 py-2 text-xs text-muted">
          <span>{lines.length} lines</span>
          <span className="flex items-center gap-1"><span className="h-2 w-2 rounded-sm bg-bad" /> critical</span>
          <span className="flex items-center gap-1"><span className="h-2 w-2 rounded-sm bg-warn" /> warning</span>
          <span className="flex items-center gap-1"><span className="h-2 w-2 rounded-sm bg-accent" /> info</span>
        </div>
        <div ref={parent} className="overflow-auto font-mono text-xs" style={{ height: 'calc(100vh - 300px)', minHeight: 360 }}>
          <div style={{ height: v.getTotalSize(), position: 'relative', minWidth: 'max-content' }}>
            {v.getVirtualItems().map((vi) => {
              const n = vi.index + 1;
              const here = byLine.get(n);
              const worst = here?.reduce<Severity>((w, i) => (sevRank[i.severity] < sevRank[w] ? i.severity : w), 'info');
              const isSel = selLine === n;
              return (
                <div
                  key={vi.index}
                  onClick={() => here && select(here[0])}
                  className={`absolute left-0 right-0 flex whitespace-pre ${here ? `cursor-pointer ${lineBg[worst!]}` : ''} ${isSel ? 'outline outline-1 outline-accent' : ''}`}
                  style={{ transform: `translateY(${vi.start}px)`, height: LINE_H, lineHeight: `${LINE_H}px` }}
                >
                  <span className={`w-1 shrink-0 ${here ? gutterMark[worst!] : ''}`} />
                  <span className="w-12 shrink-0 select-none pr-3 text-right text-muted/70">{n}</span>
                  <span className="pr-6 text-fg/90">{lines[vi.index] || ' '}</span>
                </div>
              );
            })}
          </div>
        </div>
      </div>

      <aside className="card flex min-h-[360px] flex-col lg:sticky lg:top-0 lg:max-h-[calc(100vh-240px)]">
        <header className="flex items-center justify-between gap-2 border-b border-line px-3 py-2">
          <span className="flex items-center gap-2 text-sm font-semibold">
            <Icon name="book" className="h-4 w-4 text-accent" /> Notes
          </span>
          <span className="flex items-center gap-1 text-xs text-muted">
            {ordered.length ? `${idx + 1} of ${ordered.length}` : 'nothing to show'}
            <button className="btn btn-sm" disabled={!ordered.length} onClick={() => step(-1)} aria-label="Previous problem">‹</button>
            <button className="btn btn-sm" disabled={!ordered.length} onClick={() => step(1)} aria-label="Next problem">›</button>
          </span>
        </header>
        {sel ? (
          <div className="flex-1 space-y-3 overflow-auto p-3 text-sm">
            <div className="flex flex-wrap items-center gap-2">
              <Badge tone={sel.severity === 'critical' ? 'bad' : sel.severity === 'warning' ? 'warn' : 'accent'}>{sel.severity}</Badge>
              {selLine && <span className="text-xs text-muted">line {selLine}</span>}
              {sel.name && <span className="truncate font-mono text-xs text-accent">{sel.name}</span>}
            </div>
            <p className="font-medium">{sel.message}</p>
            {ex && (
              <div>
                <div className="label mb-0.5">Why it matters</div>
                <p className="text-muted">{ex.why}</p>
              </div>
            )}
            <div className="rounded-md border border-accent/40 bg-accent/5 p-2.5">
              <div className="label mb-0.5 text-accent">How to fix it</div>
              <p>{ex?.fix ?? sel.suggestion}</p>
              {ex && sel.suggestion && <p className="mt-1.5 text-xs text-muted">{sel.suggestion}</p>}
            </div>
            <div className="flex flex-wrap gap-2">
              {sel.fix && sel.uid && onFix && (
                <button className="btn-primary btn-sm" onClick={() => onFix(sel.fix!, sel)}>
                  <Icon name="check" className="h-3.5 w-3.5" /> {FIX_LABELS[sel.fix]}
                </button>
              )}
              {sel.uid && onGoTo && (
                <button className="btn btn-sm" onClick={() => onGoTo(sel)}>
                  <Icon name="edit" className="h-3.5 w-3.5" /> Edit this item
                </button>
              )}
            </div>
            {sameLine.length > 0 && (
              <div>
                <div className="label mb-1">Also on this line</div>
                <ul className="space-y-1">
                  {sameLine.map((i) => (
                    <li key={i.id}>
                      <button className="text-left text-xs hover:text-accent" onClick={() => select(i)}>
                        {i.message}
                      </button>
                    </li>
                  ))}
                </ul>
              </div>
            )}
          </div>
        ) : (
          <div className="p-4 text-sm text-muted">No problems with the current filters. Click a highlighted line to see its note.</div>
        )}
      </aside>
    </div>
  );
}
