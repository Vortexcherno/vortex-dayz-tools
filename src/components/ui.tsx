import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { allProfiles, useApp } from '../store/app';
import { STATUS_LABELS, type MapProfile, type VerificationStatus } from '../lib/profiles';

export const STATUS_DOT: Record<VerificationStatus, string> = { verified: 'bg-ok', 'user-imported': 'bg-accent/70', outdated: 'bg-warn', unverified: 'bg-warn', missing: 'bg-bad' };
export const STATUS_TONE: Record<VerificationStatus, 'ok' | 'warn' | 'bad' | 'accent'> = { verified: 'ok', 'user-imported': 'accent', outdated: 'warn', unverified: 'warn', missing: 'bad' };

/* ---------------- Icons (inline, stroke-based) ---------------- */

const ICONS: Record<string, string> = {
  dashboard: 'M3 3h7v9H3zM14 3h7v5h-7zM14 12h7v9h-7zM3 16h7v5H3z',
  archive: 'M3 4h18v4H3zM5 8v12h14V8M10 12h4',
  list: 'M8 6h13M8 12h13M8 18h13M3 6h.01M3 12h.01M3 18h.01',
  wand: 'M15 4V2M15 16v-2M8 9h2M20 9h2M17.8 11.8L19 13M17.8 6.2L19 5M3 21l9-9M12.2 6.2L11 5',
  sliders: 'M4 21v-7M4 10V3M12 21v-9M12 8V3M20 21v-5M20 12V3M1 14h6M9 8h6M17 16h6',
  check: 'M22 11.1V12a10 10 0 1 1-5.9-9.1M22 4L12 14l-3-3',
  map: 'M1 6v16l7-4 8 4 7-4V2l-7 4-8-4-7 4zM8 2v16M16 6v16',
  layers: 'M12 2L2 7l10 5 10-5-10-5zM2 17l10 5 10-5M2 12l10 5 10-5',
  settings: 'M12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6zM19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z',
  book: 'M4 19.5A2.5 2.5 0 0 1 6.5 17H20M4 19.5A2.5 2.5 0 0 0 6.5 22H20V2H6.5A2.5 2.5 0 0 0 4 4.5v15z',
  upload: 'M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4M17 8l-5-5-5 5M12 3v12',
  download: 'M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4M7 10l5 5 5-5M12 15V3',
  copy: 'M20 9h-9a2 2 0 0 0-2 2v9a2 2 0 0 0 2 2h9a2 2 0 0 0 2-2v-9a2 2 0 0 0-2-2zM5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1',
  x: 'M18 6L6 18M6 6l12 12',
  chevron: 'M6 9l6 6 6-6',
  menu: 'M3 12h18M3 6h18M3 18h18',
  undo: 'M3 7v6h6M3 13a9 9 0 1 0 3-7.7L3 8',
  redo: 'M21 7v6h-6M21 13a9 9 0 1 1-3-7.7L21 8',
  info: 'M12 22a10 10 0 1 0 0-20 10 10 0 0 0 0 20zM12 16v-4M12 8h.01',
  alert: 'M10.3 3.9L1.8 18a2 2 0 0 0 1.7 3h17a2 2 0 0 0 1.7-3L13.7 3.9a2 2 0 0 0-3.4 0zM12 9v4M12 17h.01',
  trash: 'M3 6h18M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6M8 6V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2',
  plus: 'M12 5v14M5 12h14',
  edit: 'M12 20h9M16.5 3.5a2.1 2.1 0 1 1 3 3L7 19l-4 1 1-4 12.5-12.5z',
  search: 'M11 19a8 8 0 1 0 0-16 8 8 0 0 0 0 16zM21 21l-4.3-4.3',
  sun: 'M12 17a5 5 0 1 0 0-10 5 5 0 0 0 0 10zM12 1v2M12 21v2M4.2 4.2l1.4 1.4M18.4 18.4l1.4 1.4M1 12h2M21 12h2M4.2 19.8l1.4-1.4M18.4 5.6l1.4-1.4',
  moon: 'M21 12.8A9 9 0 1 1 11.2 3a7 7 0 0 0 9.8 9.8z',
  save: 'M19 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h11l5 5v11a2 2 0 0 1-2 2zM17 21v-8H7v8M7 3v5h8',
  arrow: 'M5 12h14M12 5l7 7-7 7',
  merge: 'M18 21a3 3 0 1 0 0-6 3 3 0 0 0 0 6zM6 9a3 3 0 1 0 0-6 3 3 0 0 0 0 6zM6 21V9a9 9 0 0 0 9 9',
};

export function Icon({ name, className = 'h-4 w-4' }: { name: keyof typeof ICONS | string; className?: string }) {
  return (
    <svg viewBox="0 0 24 24" className={className} fill="none" stroke="currentColor" strokeWidth={1.8} strokeLinecap="round" strokeLinejoin="round" aria-hidden>
      <path d={ICONS[name] ?? ICONS.info} />
    </svg>
  );
}

/* ---------------- Layout primitives ---------------- */

export function PageHeader({ title, subtitle, actions }: { title: string; subtitle?: ReactNode; actions?: ReactNode }) {
  return (
    <div className="mb-4 flex flex-wrap items-end justify-between gap-3">
      <div className="min-w-0">
        <h1 className="h1">{title}</h1>
        {subtitle && <p className="mt-1 max-w-3xl text-sm text-muted">{subtitle}</p>}
      </div>
      {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
    </div>
  );
}

export function Card({ title, actions, children, className = '', bodyClass = 'p-4' }: { title?: ReactNode; actions?: ReactNode; children: ReactNode; className?: string; bodyClass?: string }) {
  return (
    <section className={`card ${className}`}>
      {(title || actions) && (
        <header className="flex flex-wrap items-center justify-between gap-2 border-b border-line px-4 py-2.5">
          <h2 className="text-sm font-semibold">{title}</h2>
          {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
        </header>
      )}
      <div className={bodyClass}>{children}</div>
    </section>
  );
}

export function Badge({ tone = 'muted', children, title }: { tone?: 'ok' | 'warn' | 'bad' | 'accent' | 'muted'; children: ReactNode; title?: string }) {
  const tones = {
    ok: 'border-ok/40 text-ok bg-ok/10',
    warn: 'border-warn/40 text-warn bg-warn/10',
    bad: 'border-bad/40 text-bad bg-bad/10',
    accent: 'border-accent/40 text-accent bg-accent/10',
    muted: 'border-line text-muted bg-panel2',
  };
  return (
    <span title={title} className={`inline-flex items-center whitespace-nowrap rounded border px-1.5 py-px text-[11px] font-medium ${tones[tone]}`}>
      {children}
    </span>
  );
}

export function Tip({ text, children }: { text: string; children?: ReactNode }) {
  return (
    <span className="group relative inline-flex items-center">
      {children ?? (
        <span tabIndex={0} className="ml-1 inline-flex text-muted hover:text-accent focus:text-accent" aria-label={text}>
          <Icon name="info" className="h-3.5 w-3.5" />
        </span>
      )}
      <span role="tooltip" className="pointer-events-none absolute bottom-full left-1/2 z-50 mb-1.5 hidden w-64 -translate-x-1/2 rounded-md border border-line bg-panel2 p-2 text-xs font-normal leading-snug text-fg shadow-xl group-hover:block group-focus-within:block">
        {text}
      </span>
    </span>
  );
}

export function Progress({ value, label }: { value: number; label?: string }) {
  return (
    <div>
      {label && <div className="mb-1 flex justify-between text-xs text-muted"><span className="truncate">{label}</span><span>{Math.round(value * 100)}%</span></div>}
      <div className="h-1.5 overflow-hidden rounded bg-panel2">
        <div className="h-full bg-accent transition-[width]" style={{ width: `${Math.max(2, value * 100)}%` }} />
      </div>
    </div>
  );
}

export function Stat({ label, value, tone, hint, onClick, title }: { label: string; value: ReactNode; tone?: 'ok' | 'warn' | 'bad' | 'accent'; hint?: ReactNode; onClick?: () => void; title?: string }) {
  const color = tone ? { ok: 'text-ok', warn: 'text-warn', bad: 'text-bad', accent: 'text-accent' }[tone] : 'text-fg';
  const body = (
    <>
      <div className="flex items-center justify-between gap-1 text-xs text-muted">
        <span className="truncate">{label}</span>
        {onClick && <Icon name="arrow" className="h-3 w-3 shrink-0 opacity-0 transition-opacity group-hover:opacity-100" />}
      </div>
      <div className={`mt-1 text-2xl font-semibold tabular-nums ${color}`}>{value}</div>
      {hint && <div className="mt-0.5 truncate text-xs text-muted">{hint}</div>}
    </>
  );
  if (!onClick) return <div className="card p-3">{body}</div>;
  return (
    <button type="button" onClick={onClick} title={title} className="card group block w-full p-3 text-left hover:border-accent/60 focus-visible:border-accent">
      {body}
    </button>
  );
}

/** Clickable map name that opens a popover to switch the active map profile. */
export function MapPicker({ variant = 'tile', onPicked }: { variant?: 'tile' | 'sidebar'; onPicked?: () => void }) {
  const { customProfiles, activeProfileId, setActiveProfile, toast } = useApp();
  const profiles = allProfiles(customProfiles);
  const active = profiles.find((p) => p.id === activeProfileId) ?? profiles[0];
  const [open, setOpen] = useState(false);
  const [q, setQ] = useState('');
  const shown = profiles.filter((p) => p.name.toLowerCase().includes(q.toLowerCase()));
  const groups = ['Official', 'Community', 'Custom'].map((g) => [g, shown.filter((p) => (p.group ?? 'Custom') === g)] as [string, MapProfile[]]).filter(([, l]) => l.length);
  const remoteState = useApp((st) => st.remoteState);
  const status = (p: MapProfile) => {
    const label = STATUS_LABELS[p.status];
    if (p.status === 'missing') return { text: 'Missing · import its files', cls: 'text-bad' };
    if (remoteState[p.id]?.loading) return { text: `${label} · loading definitions…`, cls: 'text-muted' };
    if (remoteState[p.id]?.error) return { text: `${label} · could not load, retry`, cls: 'text-bad' };
    const c = p.needsImport ? p.counts : { usages: p.usages.length, values: p.values.length };
    return { text: `${label} · ${c?.usages ?? 0} usages · ${c?.values ?? 0} values`, cls: p.status === 'outdated' || p.status === 'unverified' ? 'text-warn' : 'text-muted' };
  };
  const ref = useRef<HTMLDivElement>(null);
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
  const hint = status(active).text;
  return (
    <div className="relative" ref={ref}>
      <button
        type="button"
        onClick={() => setOpen(!open)}
        aria-haspopup="listbox"
        aria-expanded={open}
        className={
          variant === 'tile'
            ? 'card block w-full p-3 text-left hover:border-accent/60 focus-visible:border-accent'
            : 'block w-full rounded-md bg-panel2 px-2.5 py-2 text-left text-xs hover:ring-1 hover:ring-accent/50'
        }
      >
        <div className="flex items-center justify-between gap-1 text-xs text-muted">
          <span>Map profile</span>
          <Icon name="chevron" className={`h-3.5 w-3.5 transition-transform ${open ? 'rotate-180' : ''}`} />
        </div>
        <div className={`truncate font-semibold ${variant === 'tile' ? 'mt-1 text-base' : 'font-medium'}`}>{active.name}</div>
        {variant === 'tile' && <div className={`mt-0.5 truncate text-xs ${status(active).cls}`}>{hint}</div>}
      </button>
      {open && (
        <div
          role="listbox"
          aria-label="Choose map"
          className={`absolute z-50 w-72 rounded-lg border border-line bg-panel p-1.5 shadow-2xl ${variant === 'tile' ? 'right-0 top-full mt-1.5' : 'bottom-full left-0 mb-1.5'}`}
        >
          <div className="p-1 pb-1.5">
            <input autoFocus className="input h-8" placeholder={`Search ${profiles.length} maps…`} value={q} onChange={(e) => setQ(e.target.value)} aria-label="Search maps" />
          </div>
          <div className="max-h-80 overflow-auto">
            {groups.map(([g, list]) => (
              <div key={g}>
                <div className="px-2 pb-1 pt-2 text-[11px] font-medium text-muted">{g}</div>
                {list.map((p) => {
                  const isActive = p.id === active.id;
                  const st = status(p);
                  return (
                    <button
                      key={p.id}
                      role="option"
                      aria-selected={isActive}
                      type="button"
                      onClick={() => {
                        setActiveProfile(p.id);
                        setOpen(false);
                        setQ('');
                        onPicked?.();
                        if (!isActive)
                          toast(
                            p.status === 'missing' ? 'error' : p.status === 'outdated' ? 'info' : 'ok',
                            p.status === 'missing'
                              ? `${p.name}'s economy files could not be obtained. Map-specific validation is off until you import them on Map Profiles.`
                              : p.status === 'outdated'
                                ? `Map switched to ${p.name}. Its published files are older and may not match the current map version.`
                                : `Map switched to ${p.name}`,
                          );
                      }}
                      className={`flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-left text-sm ${isActive ? 'bg-accent/15 text-accent' : 'hover:bg-panel2'}`}
                    >
                      <span className={`h-2 w-2 shrink-0 rounded-full ${isActive ? 'bg-accent' : STATUS_DOT[p.status]}`} />
                      <span className="min-w-0 flex-1">
                        <span className="block truncate font-medium">{p.name}</span>
                        <span className={`block truncate text-[11px] ${st.cls}`}>{st.text}</span>
                      </span>
                    </button>
                  );
                })}
              </div>
            ))}
            {!shown.length && <div className="px-2 py-3 text-center text-xs text-muted">No map matches. Add it under Manage map profiles.</div>}
          </div>
          <a href="#/maps" onClick={() => setOpen(false)} className="mt-1 block border-t border-line px-2 pb-1 pt-2 text-xs text-accent hover:underline">
            Manage map profiles
          </a>
        </div>
      )}
    </div>
  );
}

export function Empty({ icon = 'info', title, children }: { icon?: string; title: string; children?: ReactNode }) {
  return (
    <div className="flex flex-col items-center justify-center gap-2 px-6 py-12 text-center">
      <div className="rounded-full border border-line bg-panel2 p-3 text-muted">
        <Icon name={icon} className="h-5 w-5" />
      </div>
      <div className="font-medium">{title}</div>
      {children && <div className="max-w-md text-sm text-muted">{children}</div>}
    </div>
  );
}

/* ---------------- Drop zone ---------------- */

export function DropZone({
  accept,
  multiple = true,
  onFiles,
  title,
  hint,
  compact,
}: {
  accept: string;
  multiple?: boolean;
  onFiles: (files: File[]) => void;
  title: string;
  hint?: string;
  compact?: boolean;
}) {
  const [over, setOver] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  const exts = accept.split(',').map((s) => s.trim().toLowerCase());
  const filter = (list: FileList | null) => [...(list ?? [])].filter((f) => exts.some((e) => f.name.toLowerCase().endsWith(e)));
  return (
    <div
      role="button"
      tabIndex={0}
      onClick={() => input.current?.click()}
      onKeyDown={(e) => (e.key === 'Enter' || e.key === ' ') && input.current?.click()}
      onDragOver={(e) => {
        e.preventDefault();
        setOver(true);
      }}
      onDragLeave={() => setOver(false)}
      onDrop={(e) => {
        e.preventDefault();
        setOver(false);
        const files = filter(e.dataTransfer.files);
        if (files.length) onFiles(multiple ? files : files.slice(0, 1));
        else useApp.getState().toast('error', `Unsupported file type. Expected ${accept}`);
      }}
      className={`flex cursor-pointer flex-col items-center justify-center gap-1.5 rounded-lg border border-dashed text-center transition-colors ${
        over ? 'border-accent bg-accent/10' : 'border-line bg-panel hover:border-accent/60'
      } ${compact ? 'px-4 py-4' : 'px-6 py-10'}`}
    >
      <Icon name="upload" className={`${compact ? 'h-5 w-5' : 'h-7 w-7'} text-accent`} />
      <div className="font-medium">{title}</div>
      {hint && <div className="text-xs text-muted">{hint}</div>}
      <input
        ref={input}
        type="file"
        accept={accept}
        multiple={multiple}
        className="hidden"
        onChange={(e) => {
          const files = filter(e.target.files);
          if (files.length) onFiles(files);
          e.target.value = '';
        }}
      />
    </div>
  );
}

/* ---------------- Searchable multi-select dropdown ---------------- */

export function MultiSelect({
  options,
  value,
  onChange,
  placeholder = 'Select…',
  labelFor = (s: string) => s,
  single,
  id,
  disabled,
}: {
  options: string[];
  value: string[];
  onChange: (v: string[]) => void;
  placeholder?: string;
  labelFor?: (s: string) => string;
  single?: boolean;
  id?: string;
  disabled?: boolean;
}) {
  const [open, setOpen] = useState(false);
  const [q, setQ] = useState('');
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const h = (e: MouseEvent) => !ref.current?.contains(e.target as Node) && setOpen(false);
    document.addEventListener('mousedown', h);
    return () => document.removeEventListener('mousedown', h);
  }, [open]);
  const filtered = useMemo(() => options.filter((o) => (o + labelFor(o)).toLowerCase().includes(q.toLowerCase())), [options, q, labelFor]);
  const unknown = value.filter((v) => !options.includes(v));
  const toggle = (o: string) => {
    if (single) {
      onChange(value[0] === o ? [] : [o]);
      setOpen(false);
    } else onChange(value.includes(o) ? value.filter((v) => v !== o) : [...value, o]);
  };
  return (
    <div className="relative" ref={ref}>
      <button
        id={id}
        type="button"
        disabled={disabled}
        onClick={() => setOpen(!open)}
        className="input flex h-auto min-h-9 items-center gap-1 py-1 text-left disabled:opacity-50"
        aria-haspopup="listbox"
        aria-expanded={open}
      >
        <span className="flex min-w-0 flex-1 flex-wrap gap-1">
          {value.length ? (
            value.map((v) => (
              <span key={v} className={`chip ${!options.includes(v) ? 'border-warn/60 text-warn' : ''}`} title={!options.includes(v) ? 'Not defined by the active map profile' : v}>
                {labelFor(v)}
              </span>
            ))
          ) : (
            <span className="text-muted/80">{placeholder}</span>
          )}
        </span>
        <Icon name="chevron" className="h-4 w-4 shrink-0 text-muted" />
      </button>
      {open && (
        <div className="absolute left-0 right-0 z-40 mt-1 min-w-[220px] rounded-md border border-line bg-panel shadow-2xl">
          <div className="border-b border-line p-1.5">
            <input autoFocus className="input h-8" placeholder="Search…" value={q} onChange={(e) => setQ(e.target.value)} />
          </div>
          {!single && (
            <div className="flex gap-1 border-b border-line p-1.5">
              <button type="button" className="btn btn-sm" onClick={() => onChange([...new Set([...value, ...filtered])])}>
                Select all{q ? ' shown' : ''}
              </button>
              <button type="button" className="btn btn-sm" onClick={() => onChange([])}>
                Clear
              </button>
            </div>
          )}
          <ul role="listbox" className="max-h-64 overflow-auto p-1">
            {filtered.map((o) => (
              <li key={o}>
                <label className="flex cursor-pointer items-center gap-2 rounded px-2 py-1.5 text-sm hover:bg-panel2">
                  <input type={single ? 'radio' : 'checkbox'} checked={value.includes(o)} onChange={() => toggle(o)} />
                  <span className="flex-1">{labelFor(o)}</span>
                  {labelFor(o) !== o && <span className="font-mono text-[11px] text-muted">{o.replace('user:', '')}</span>}
                </label>
              </li>
            ))}
            {!filtered.length && <li className="px-2 py-3 text-center text-xs text-muted">{options.length ? 'No matches' : 'No values defined by the active map profile'}</li>}
            {unknown.length > 0 && (
              <li className="mt-1 border-t border-line px-2 pt-2 text-[11px] text-warn">
                {unknown.length} selected value(s) are not defined by this map profile. They are kept unless you{' '}
                <button type="button" className="underline" onClick={() => onChange(value.filter((v) => options.includes(v)))}>
                  remove them
                </button>
                .
              </li>
            )}
          </ul>
        </div>
      )}
    </div>
  );
}

/* ---------------- Modal ---------------- */

export function Modal({ open, onClose, title, children, footer, wide }: { open: boolean; onClose: () => void; title: string; children: ReactNode; footer?: ReactNode; wide?: boolean }) {
  useEffect(() => {
    if (!open) return;
    const h = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', h);
    return () => window.removeEventListener('keydown', h);
  }, [open, onClose]);
  if (!open) return null;
  return (
    <div className="fixed inset-0 z-50 flex items-start justify-center overflow-auto bg-black/60 p-4 pt-[6vh]" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div role="dialog" aria-modal aria-label={title} className={`card w-full ${wide ? 'max-w-5xl' : 'max-w-xl'} shadow-2xl`}>
        <header className="flex items-center justify-between border-b border-line px-4 py-3">
          <h2 className="font-semibold">{title}</h2>
          <button className="btn btn-sm" onClick={onClose} aria-label="Close">
            <Icon name="x" />
          </button>
        </header>
        <div className="max-h-[70vh] overflow-auto p-4">{children}</div>
        {footer && <footer className="flex flex-wrap justify-end gap-2 border-t border-line px-4 py-3">{footer}</footer>}
      </div>
    </div>
  );
}

/* ---------------- Toasts ---------------- */

export function Toasts() {
  const { toasts, dismissToast } = useApp();
  return (
    <div className="pointer-events-none fixed bottom-4 right-4 z-[60] flex w-[min(380px,calc(100vw-2rem))] flex-col gap-2" aria-live="polite">
      {toasts.map((t) => (
        <div
          key={t.id}
          className={`pointer-events-auto flex items-start gap-2 rounded-md border bg-panel p-3 text-sm shadow-xl ${
            t.kind === 'ok' ? 'border-ok/50' : t.kind === 'error' ? 'border-bad/60' : 'border-accent/50'
          }`}
        >
          <Icon name={t.kind === 'ok' ? 'check' : t.kind === 'error' ? 'alert' : 'info'} className={`mt-0.5 h-4 w-4 shrink-0 ${t.kind === 'ok' ? 'text-ok' : t.kind === 'error' ? 'text-bad' : 'text-accent'}`} />
          <div className="flex-1">{t.text}</div>
          <button onClick={() => dismissToast(t.id)} className="text-muted hover:text-fg" aria-label="Dismiss">
            <Icon name="x" className="h-3.5 w-3.5" />
          </button>
        </div>
      ))}
    </div>
  );
}

/* ---------------- Dropdown menu ---------------- */

export function Menu({ label, items, icon, primary }: { label: string; icon?: string; primary?: boolean; items: { label: string; onClick: () => void; disabled?: boolean; hint?: string }[] }) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const h = (e: MouseEvent) => !ref.current?.contains(e.target as Node) && setOpen(false);
    document.addEventListener('mousedown', h);
    return () => document.removeEventListener('mousedown', h);
  }, [open]);
  return (
    <div className="relative" ref={ref}>
      <button className={primary ? 'btn-primary' : 'btn'} onClick={() => setOpen(!open)} aria-haspopup="menu" aria-expanded={open}>
        {icon && <Icon name={icon} />}
        {label}
        <Icon name="chevron" className="h-3.5 w-3.5" />
      </button>
      {open && (
        <div role="menu" className="absolute right-0 z-40 mt-1 min-w-[240px] rounded-md border border-line bg-panel p-1 shadow-2xl">
          {items.map((it) => (
            <button
              key={it.label}
              role="menuitem"
              disabled={it.disabled}
              onClick={() => {
                setOpen(false);
                it.onClick();
              }}
              className="flex w-full items-center justify-between gap-3 rounded px-2.5 py-1.5 text-left text-sm hover:bg-panel2 disabled:opacity-40"
            >
              <span>{it.label}</span>
              {it.hint && <span className="text-xs text-muted">{it.hint}</span>}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

export function NumberInput({ value, onChange, id, min, max, placeholder, className = '' }: { value: number | undefined; onChange: (v: number | undefined) => void; id?: string; min?: number; max?: number; placeholder?: string; className?: string }) {
  const [txt, setTxt] = useState(value === undefined ? '' : String(value));
  useEffect(() => setTxt(value === undefined ? '' : String(value)), [value]);
  return (
    <input
      id={id}
      inputMode="numeric"
      className={`input tabular-nums ${className}`}
      value={txt}
      placeholder={placeholder}
      onChange={(e) => {
        const t = e.target.value;
        if (!/^-?\d*$/.test(t)) return;
        setTxt(t);
        if (t === '' || t === '-') onChange(undefined);
        else {
          let n = parseInt(t, 10);
          if (min !== undefined) n = Math.max(min, n);
          if (max !== undefined) n = Math.min(max, n);
          onChange(n);
        }
      }}
    />
  );
}

/** Shown on editors when the selected map's definitions can't be used for validation. */
export function MapStatusBanner() {
  const { customProfiles, activeProfileId, remoteDefs, remoteState, loadRemote } = useApp();
  const p = allProfiles(customProfiles, remoteDefs).find((x) => x.id === activeProfileId || x.id === `custom-${activeProfileId}`);
  if (!p) return null;
  const rs = remoteState[p.id];
  let text = '';
  let tone = 'border-warn/40 bg-warn/10 text-warn';
  if (p.status === 'missing') {
    text = `${p.name}'s economy definitions are missing, so map-specific dropdowns and validation are unavailable. Import the map's cfglimitsdefinition.xml on Map Profiles.`;
    tone = 'border-bad/40 bg-bad/10 text-bad';
  } else if (p.needsImport && rs?.loading) {
    text = `Loading ${p.name}'s definitions from its verified source…`;
    tone = 'border-accent/40 bg-accent/10 text-accent';
  } else if (p.needsImport) {
    text = rs?.error ? `${rs.error}. Map-specific validation can't be completed until they load or you import them.` : `${p.name}'s definitions haven't been loaded yet.`;
  } else if (p.status === 'outdated') {
    text = `${p.name}'s published definitions were last updated ${p.commitDate ?? 'a while ago'} and may not match the newest map version. If your server's files differ, import them on Map Profiles.`;
  } else return null;
  return (
    <div className={`mb-4 flex flex-wrap items-center gap-2 rounded-md border px-3 py-2 text-sm ${tone}`} role="status">
      <Icon name="alert" className="h-4 w-4 shrink-0" />
      <span className="min-w-0 flex-1">{text}</span>
      {p.needsImport && p.remote && !rs?.loading && (
        <button className="btn btn-sm" onClick={() => loadRemote(p.id)}>
          {rs?.error ? 'Retry' : 'Load now'}
        </button>
      )}
      <a className="btn btn-sm" href="#/maps">
        Map Profiles
      </a>
    </div>
  );
}
