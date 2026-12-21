import { useState } from 'react';
import { Card, Modal, NumberInput, PageHeader } from '../components/ui';
import { idbClear } from '../lib/storage';
import { useApp } from '../store/app';

export default function Settings() {
  const { settings, setSettings, toast } = useApp();
  const [confirm, setConfirm] = useState(false);
  return (
    <div>
      <PageHeader title="Settings" subtitle="Preferences are stored in this browser only." />
      <div className="grid max-w-4xl gap-4">
        <Card title="Appearance">
          <div className="flex gap-2">
            {(['dark', 'light'] as const).map((t) => (
              <button key={t} className={settings.theme === t ? 'btn-primary' : 'btn'} onClick={() => setSettings({ theme: t })}>
                {t === 'dark' ? 'Dark' : 'Light'} theme
              </button>
            ))}
          </div>
        </Card>
        <Card title="File limits">
          <p className="mb-3 text-sm text-muted">Protects the browser from running out of memory. Files are processed on your device, so the practical limit depends on its RAM.</p>
          <div className="grid gap-3 sm:grid-cols-2">
            <div>
              <label className="label" htmlFor="set-pbo">Maximum PBO size (MB)</label>
              <NumberInput id="set-pbo" min={1} max={4096} value={settings.maxPboMB} onChange={(v) => v && setSettings({ maxPboMB: v })} />
            </div>
            <div>
              <label className="label" htmlFor="set-xml">Maximum XML size (MB)</label>
              <NumberInput id="set-xml" min={1} max={500} value={settings.maxXmlMB} onChange={(v) => v && setSettings({ maxXmlMB: v })} />
            </div>
          </div>
        </Card>
        <Card title="Projects & recovery">
          <label className="flex items-center gap-2 text-sm">
            <input type="checkbox" checked={settings.autosave} onChange={(e) => setSettings({ autosave: e.target.checked })} />
            Autosave the Adjust Types workspace so it can be recovered after closing or refreshing the page
          </label>
          <button className="btn-danger mt-4" onClick={() => setConfirm(true)}>
            Delete all local data
          </button>
        </Card>
        <Card title="Privacy">
          <p className="text-sm text-muted">VORTEX DayZ Tools has no server. PBO, XML and JSON files are read with the browser's File API and processed in memory and Web Workers on this device. Nothing is uploaded, and no analytics or tracking scripts are included.</p>
        </Card>
      </div>
      <Modal
        open={confirm}
        onClose={() => setConfirm(false)}
        title="Delete all local data?"
        footer={
          <>
            <button className="btn" onClick={() => setConfirm(false)}>Cancel</button>
            <button
              className="btn-danger"
              onClick={async () => {
                await idbClear();
                try {
                  Object.keys(localStorage).filter((k) => k.startsWith('vortex.')).forEach((k) => localStorage.removeItem(k));
                } catch {
                  /* ignore */
                }
                toast('ok', 'Local data deleted. Reloading…');
                setTimeout(() => location.reload(), 800);
              }}
            >
              Delete everything
            </button>
          </>
        }
      >
        <p className="text-sm">This removes saved projects, the autosaved workspace, custom map profiles, custom presets and settings from this browser. Files on your computer are not affected.</p>
      </Modal>
    </div>
  );
}
