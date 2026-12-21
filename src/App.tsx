import { Suspense, useEffect, useState } from 'react';
import { NavLink, Route, Routes, useLocation } from 'react-router-dom';
import { MODULES } from './modules';
import { Icon, MapPicker, Toasts } from './components/ui';
import { loadAutosave, refreshRecent, restoreWorkspace, useApp } from './store/app';

function Sidebar({ mobileOpen, onClose }: { mobileOpen: boolean; onClose: () => void }) {
  const { settings, setSettings, entries, classItems } = useApp();
  const collapsed = settings.sidebarCollapsed && !mobileOpen;
  const groups: [string, typeof MODULES][] = [
    ['Tools', MODULES.filter((m) => m.section === 'main')],
    ['Configuration', MODULES.filter((m) => m.section === 'config')],
    ['Help', MODULES.filter((m) => m.section === 'help')],
  ];
  const count = (path: string) => (path === '/adjust' ? entries.length : path === '/classnames' ? classItems.length : 0);
  return (
    <aside
      className={`fixed inset-y-0 left-0 z-40 flex flex-col border-r border-line bg-panel transition-transform md:static md:translate-x-0 ${
        mobileOpen ? 'translate-x-0' : '-translate-x-full'
      } ${collapsed ? 'w-[60px]' : 'w-[232px]'}`}
    >
      <div className="flex h-14 items-center gap-2.5 border-b border-line px-3.5">
        <svg viewBox="0 0 32 32" className="h-7 w-7 shrink-0" aria-hidden>
          <rect width="32" height="32" rx="7" fill="rgb(var(--panel2))" />
          <path d="M7 8l9 17 9-17" stroke="rgb(var(--accent))" strokeWidth="3.5" fill="none" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
        {!collapsed && (
          <div className="min-w-0 leading-tight">
            <div className="text-sm font-bold tracking-wide">VORTEX</div>
            <div className="text-[11px] text-muted">DayZ Tools</div>
          </div>
        )}
      </div>
      <nav className="flex-1 overflow-y-auto px-2 py-3">
        {groups.map(([g, mods]) => (
          <div key={g} className="mb-4">
            {!collapsed && <div className="mb-1 px-2 text-[11px] font-medium text-muted/80">{g}</div>}
            {mods.map((m) => (
              <NavLink
                key={m.path}
                to={m.path}
                end={m.path === '/'}
                onClick={onClose}
                title={collapsed ? m.label : undefined}
                className={({ isActive }) =>
                  `mb-0.5 flex items-center gap-2.5 rounded-md px-2.5 py-2 text-sm ${isActive ? 'bg-accent/15 text-accent' : 'text-fg/80 hover:bg-panel2 hover:text-fg'}`
                }
              >
                <Icon name={m.icon} className="h-4 w-4 shrink-0" />
                {!collapsed && <span className="flex-1 truncate">{m.label}</span>}
                {!collapsed && count(m.path) > 0 && <span className="rounded bg-panel2 px-1.5 text-[11px] tabular-nums text-muted">{count(m.path)}</span>}
              </NavLink>
            ))}
          </div>
        ))}
      </nav>
      <div className="border-t border-line p-2">
        {!collapsed && (
          <div className="mb-2">
            <MapPicker variant="sidebar" onPicked={onClose} />
          </div>
        )}
        <div className={`flex ${collapsed ? 'flex-col' : ''} gap-1`}>
          <button className="btn btn-sm flex-1" onClick={() => setSettings({ theme: settings.theme === 'dark' ? 'light' : 'dark' })} title="Toggle light/dark theme" aria-label="Toggle theme">
            <Icon name={settings.theme === 'dark' ? 'sun' : 'moon'} className="h-3.5 w-3.5" />
            {!collapsed && (settings.theme === 'dark' ? 'Light' : 'Dark')}
          </button>
          <button className="btn btn-sm hidden md:inline-flex" onClick={() => setSettings({ sidebarCollapsed: !settings.sidebarCollapsed })} title={collapsed ? 'Expand sidebar' : 'Collapse sidebar'} aria-label="Collapse sidebar">
            <Icon name="chevron" className={`h-3.5 w-3.5 ${collapsed ? '-rotate-90' : 'rotate-90'}`} />
          </button>
        </div>
      </div>
    </aside>
  );
}

export default function App() {
  const [mobileOpen, setMobileOpen] = useState(false);
  const [recovery, setRecovery] = useState<Awaited<ReturnType<typeof loadAutosave>> | null>(null);
  const loc = useLocation();
  const { undo, redo, activeProfileId, loadRemote } = useApp();
  useEffect(() => {
    loadRemote(activeProfileId.replace(/^custom-/, ''));
  }, [activeProfileId, loadRemote]);

  useEffect(() => {
    document.documentElement.dataset.theme = useApp.getState().settings.theme;
    refreshRecent();
    loadAutosave().then((w) => {
      if (w && w.entries?.length && !useApp.getState().entries.length) setRecovery(w);
    });
  }, []);

  useEffect(() => {
    const h = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement;
      if (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA') return;
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z') {
        e.preventDefault();
        e.shiftKey ? redo() : undo();
      } else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'y') {
        e.preventDefault();
        redo();
      }
    };
    window.addEventListener('keydown', h);
    return () => window.removeEventListener('keydown', h);
  }, [undo, redo]);

  const current = MODULES.find((m) => (m.path === '/' ? loc.pathname === '/' : loc.pathname.startsWith(m.path)));

  return (
    <div className="flex h-full overflow-hidden">
      {mobileOpen && <div className="fixed inset-0 z-30 bg-black/50 md:hidden" onClick={() => setMobileOpen(false)} />}
      <Sidebar mobileOpen={mobileOpen} onClose={() => setMobileOpen(false)} />
      <div className="flex min-w-0 flex-1 flex-col">
        <header className="flex h-14 shrink-0 items-center gap-3 border-b border-line bg-panel/60 px-4 md:hidden">
          <button className="btn btn-sm" onClick={() => setMobileOpen(true)} aria-label="Open navigation">
            <Icon name="menu" />
          </button>
          <span className="font-semibold">{current?.label ?? 'VORTEX DayZ Tools'}</span>
        </header>
        {recovery && (
          <div className="flex flex-wrap items-center gap-3 border-b border-accent/40 bg-accent/10 px-4 py-2 text-sm">
            <Icon name="info" className="h-4 w-4 text-accent" />
            <span className="flex-1">
              Unsaved work from {new Date(recovery.savedAt).toLocaleString()} was found: <b>{recovery.name}</b> ({recovery.entries.length} items).
            </span>
            <button
              className="btn-primary btn-sm"
              onClick={() => {
                restoreWorkspace(recovery);
                setRecovery(null);
                useApp.getState().toast('ok', 'Workspace restored');
              }}
            >
              Restore
            </button>
            <button className="btn btn-sm" onClick={() => setRecovery(null)}>
              Dismiss
            </button>
          </div>
        )}
        <main className="min-h-0 flex-1 overflow-auto">
          <div className="mx-auto max-w-[1600px] px-4 py-5 md:px-6">
            <Suspense fallback={<div className="p-8 text-muted">Loading…</div>}>
              <Routes>
                {MODULES.map((m) => (
                  <Route key={m.path} path={m.path} element={<m.component />} />
                ))}
                <Route path="*" element={<div className="p-8">Page not found.</div>} />
              </Routes>
            </Suspense>
          </div>
        </main>
      </div>
      <Toasts />
    </div>
  );
}
