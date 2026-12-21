import { describe, expect, it } from 'vitest';
import { createHash } from 'node:crypto';
import { BUNDLED_DB, profilesFromDb } from '../src/lib/profiles';
import { runUpdate, directoryDiscoveries, type UpdateIO } from '../src/lib/updater';
import { checkDatabase } from '../src/lib/dbcheck';
import { checkDefinitionFiles, diffDefinitions, isStale, type MapDatabase } from '../src/lib/mapdb';

const clone = (): MapDatabase => JSON.parse(JSON.stringify(BUNDLED_DB));
const sha = (t: string) => createHash('sha256').update(t, 'utf8').digest('hex');
const NEW = 'a'.repeat(40);

const LIMITS = (usages: string[], values = ['Tier1', 'Tier2']) =>
  `<?xml version="1.0"?>\n<lists><categories><category name="tools"/></categories><tags><tag name="floor"/></tags><usageflags>${usages.map((u) => `<usage name="${u}"/>`).join('')}</usageflags><valueflags>${values.map((v) => `<value name="${v}"/>`).join('')}</valueflags></lists>`;
const USER = '<user_lists><usageflags><user name="Grp"><usage name="Military"/></user></usageflags><valueflags></valueflags></user_lists>';

/** Mock sources: every map is at its recorded commit unless overridden. */
function mockIO(db: MapDatabase, o: { latest?: Record<string, { sha: string; date: string } | null>; files?: Record<string, string | null>; workshop?: Record<string, string>; directory?: string } = {}): UpdateIO {
  const byRepoPath = new Map(db.sources.maps.filter((m) => m.repo).map((m) => [`${m.repo}:${m.limitsPath!.split('/').slice(0, -1).join('/')}`, m.id]));
  return {
    async latestCommit(repo, path) {
      const id = byRepoPath.get(`${repo}:${path}`)!;
      if (o.latest && id in o.latest) return o.latest[id];
      const cur = db.versions.maps[id].current!;
      return { sha: cur.commit, date: cur.commitDate };
    },
    async rawFile(_repo, commit, path) {
      const k = `${commit}:${path}`;
      if (o.files && k in o.files) return o.files[k];
      return null;
    },
    async workshopUpdated() {
      return o.workshop ?? {};
    },
    async directory() {
      return o.directory ?? null;
    },
    async sha256(t) {
      return sha(t);
    },
    now: () => new Date('2027-01-05T06:00:00Z'),
  };
}

describe('automated map updates', () => {
  it('records a check without changing anything when sources are unchanged', async () => {
    const db = clone();
    const r = await runUpdate(db, mockIO(db), { trigger: 'schedule' });
    expect(r.definitionsChanged).toBe(false);
    expect(r.run.updated).toEqual([]);
    expect(r.run.unchanged.length).toBe(db.sources.maps.filter((m) => m.repo).length);
    expect(r.db.versions.lastSuccessfulCheck).toBe('2027-01-05T06:00:00.000Z');
    expect(r.db.history.runs[0].trigger).toBe('schedule');
    expect(checkDatabase(r.db).errors).toEqual([]);
  });

  it('publishes a validated update, backs up the old version and records the changes', async () => {
    const db = clone();
    const src = db.sources.maps.find((m) => m.id === 'arsteinen')!;
    const old = db.versions.maps.arsteinen.current!;
    const io = mockIO(db, {
      latest: { arsteinen: { sha: NEW, date: '2027-01-04' } },
      files: { [`${NEW}:${src.limitsPath}`]: LIMITS(['Military', 'Town', 'Bunker']), [`${NEW}:${src.userPath}`]: USER },
    });
    const r = await runUpdate(db, io, { trigger: 'schedule' });
    const st = r.db.versions.maps.arsteinen;
    expect(r.definitionsChanged).toBe(true);
    expect(st.current!.commit).toBe(NEW);
    expect(st.current!.definitions!.usages).toEqual(['Military', 'Town', 'Bunker']);
    expect(st.current!.changes!.added).toContain('usage Bunker');
    expect(st.current!.changes!.removed.length).toBeGreaterThan(0);
    expect(st.history[0].commit).toBe(old.commit); // backup of the previous version
    expect(r.run.updated[0]).toMatchObject({ id: 'arsteinen', to: NEW });
    expect(checkDatabase(r.db).errors).toEqual([]);
    expect(profilesFromDb(r.db).find((p) => p.id === 'arsteinen')!.usages).toContain('Bunker');
  });

  it('never publishes invalid files and keeps the last verified version', async () => {
    const db = clone();
    const src = db.sources.maps.find((m) => m.id === 'yiprit')!;
    const io = mockIO(db, { latest: { yiprit: { sha: NEW, date: '2027-01-04' } }, files: { [`${NEW}:${src.limitsPath}`]: '<lists><usageflags>', [`${NEW}:${src.userPath}`]: USER } });
    const r = await runUpdate(db, io, { trigger: 'schedule' });
    const st = r.db.versions.maps.yiprit;
    expect(st.current!.commit).toBe(db.versions.maps.yiprit.current!.commit);
    expect(st.pending).toMatchObject({ kind: 'invalid', commit: NEW });
    expect(r.run.failed[0].id).toBe('yiprit');
    expect(r.definitionsChanged).toBe(false);
  });

  it('flags removed files and vanished repositories as pending without losing data', async () => {
    const db = clone();
    const r = await runUpdate(db, mockIO(db, { latest: { banov: { sha: NEW, date: '2027-01-04' }, deadfall: null } }), { trigger: 'schedule' });
    expect(r.db.versions.maps.banov.pending).toMatchObject({ kind: 'files-missing' });
    expect(r.db.versions.maps.banov.pending!.missingFiles![0]).toMatch(/cfglimitsdefinition\.xml$/);
    expect(r.db.versions.maps.banov.current!.commit).toBe(db.versions.maps.banov.current!.commit);
    expect(r.db.versions.maps.deadfall.pending!.detail).toMatch(/could not be found/);
    expect(r.db.versions.maps.deadfall.pending!.sourceUrl).toMatch(/github\.com\/RaytoneDeadfall/);
  });

  it('advances the revision without a new version when the economy files are identical', async () => {
    const db = clone();
    const src = db.sources.maps.find((m) => m.id === 'banov')!;
    const files = db.versions.maps.banov.current!.files;
    // Fake file contents whose hashes match the recorded ones by replacing the recorded hashes.
    db.versions.maps.banov.current!.files = files.map((f, i) => ({ ...f, sha256: sha(`file${i}`) }));
    const io = mockIO(db, { latest: { banov: { sha: NEW, date: '2027-01-04' } }, files: { [`${NEW}:${src.limitsPath}`]: 'file0', [`${NEW}:${src.userPath}`]: 'file1' } });
    const r = await runUpdate(db, io, { trigger: 'schedule' });
    expect(r.db.versions.maps.banov.current!.commit).toBe(NEW);
    expect(r.db.versions.maps.banov.history).toEqual([]);
    expect(r.definitionsChanged).toBe(false);
  });

  it('computes changes for license-restricted maps without storing their definitions', async () => {
    const db = clone();
    const src = db.sources.maps.find((m) => m.id === 'rostow')!;
    const cur = db.versions.maps.rostow.current!;
    const io = mockIO(db, {
      latest: { rostow: { sha: NEW, date: '2027-01-04' } },
      files: {
        [`${cur.commit}:${src.limitsPath}`]: LIMITS(['Military', 'Town']),
        [`${cur.commit}:${src.userPath}`]: USER,
        [`${NEW}:${src.limitsPath}`]: LIMITS(['Military', 'Town', 'Harbor']),
        [`${NEW}:${src.userPath}`]: USER,
      },
    });
    const r = await runUpdate(db, io, { trigger: 'schedule' });
    const st = r.db.versions.maps.rostow;
    expect(st.current!.definitions).toBeUndefined();
    expect(st.current!.changes).toEqual({ added: ['usage Harbor'], removed: [] });
    expect(checkDatabase(r.db).errors).toEqual([]);
  });

  it('marks Workshop updates with unavailable mission files as pending', async () => {
    const db = clone();
    db.versions.maps.lux.latestSeen = { workshopUpdated: '2026-12-01T00:00:00.000Z', checkedAt: '2026-12-21T00:00:00Z' };
    db.versions.maps.iztek.latestSeen = { ...db.versions.maps.iztek.latestSeen!, workshopUpdated: '2026-11-01T00:00:00.000Z' };
    const r = await runUpdate(db, mockIO(db, { workshop: { '3371742728': '2027-01-02T00:00:00.000Z', '2978912938': '2027-01-03T00:00:00.000Z' } }), { trigger: 'schedule' });
    expect(r.db.versions.maps.lux.pending).toMatchObject({ kind: 'workshop-update', sourceUrl: 'https://steamcommunity.com/sharedfiles/filedetails/?id=3371742728' });
    expect(r.db.versions.maps.lux.status).toBe('missing');
    expect(r.db.versions.maps.iztek.pending).toMatchObject({ kind: 'awaiting-files' });
    expect(r.db.versions.maps.iztek.status).toBe('verified');
  });

  it('rolls back to a previous version from history', async () => {
    const db = clone();
    const src = db.sources.maps.find((m) => m.id === 'arsteinen')!;
    const old = db.versions.maps.arsteinen.current!.commit;
    const up = await runUpdate(db, mockIO(db, { latest: { arsteinen: { sha: NEW, date: '2027-01-04' } }, files: { [`${NEW}:${src.limitsPath}`]: LIMITS(['Military']), [`${NEW}:${src.userPath}`]: USER } }), { trigger: 'schedule' });
    const rb = await runUpdate(up.db, mockIO(up.db), { trigger: 'workflow_dispatch', rollback: `arsteinen@${old.slice(0, 12)}` });
    expect(rb.db.versions.maps.arsteinen.current!.commit).toBe(old);
    expect(rb.db.versions.maps.arsteinen.history[0].commit).toBe(NEW);
    expect(rb.definitionsChanged).toBe(true);
    const bad = await runUpdate(up.db, mockIO(up.db), { trigger: 'x', rollback: 'arsteinen@ffffff' });
    expect(bad.run.ok).toBe(false);
  });

  it('can limit a run to selected maps', async () => {
    const db = clone();
    const r = await runUpdate(db, mockIO(db), { trigger: 'workflow_dispatch', only: ['banov', 'lux'] });
    expect(r.run.checked).toBe(2);
  });

  it('reports untracked maps and sources from the community directory', () => {
    const md = '# Tested\n### [Banov](x) ✅\nhttps://github.com/KubeloLive/Banov-Central-Economy.git\n### [Chiemsee](x)\nhttps://github.com/asorrycanadian/dayzoffline.chiemsee.git\n### [Raman](x)\n### [PripyatGamma](x)\n### [Brand New Map](x)\n';
    const d = directoryDiscoveries(md, BUNDLED_DB);
    expect(d).toContain('Map "Brand New Map" is listed in the community directory but not tracked.');
    expect(d.some((x) => x.includes('asorrycanadian/dayzoffline.chiemsee'))).toBe(true);
    expect(d.some((x) => /Banov|Raman|PripyatGamma"/.test(x) && x.startsWith('Map'))).toBe(false);
  });

  it('database checks block unlicensed definitions and unverified versions', () => {
    const db = clone();
    db.versions.maps.rostow.current!.definitions = { categories: ['x'], tags: [], usages: [], values: [], userUsages: [], userValues: [] };
    db.versions.maps.banov.current!.validation.ok = false;
    const errs = checkDatabase(db).errors.join('\n');
    expect(errs).toMatch(/rostow.*does not allow redistribution/);
    expect(errs).toMatch(/banov.*failed validation/);
  });

  it('detects a stale database (scheduled workflow paused)', () => {
    expect(isStale(BUNDLED_DB, new Date('2026-12-22T00:00:00Z'))).toBe(false);
    expect(isStale(BUNDLED_DB, new Date('2027-03-01T00:00:00Z'))).toBe(true);
  });

  it('validates definition files and diffs them', () => {
    expect(checkDefinitionFiles(LIMITS(['A', 'A']), null).warnings).toContain('duplicate usage "A"');
    expect(checkDefinitionFiles('<user_lists/>', null).ok).toBe(false);
    const a = checkDefinitionFiles(LIMITS(['A']), null).definitions!;
    const b = checkDefinitionFiles(LIMITS(['B'], ['Tier1']), null).definitions!;
    expect(diffDefinitions(a, b)).toEqual({ added: ['usage B'], removed: ['usage A', 'value Tier2'] });
  });

  it('pins an older version on this device without changing the published data', async () => {
    const db = clone();
    const src = db.sources.maps.find((m) => m.id === 'arsteinen')!;
    const old = db.versions.maps.arsteinen.current!.commit;
    const up = await runUpdate(db, mockIO(db, { latest: { arsteinen: { sha: NEW, date: '2027-01-04' } }, files: { [`${NEW}:${src.limitsPath}`]: LIMITS(['OnlyNew']), [`${NEW}:${src.userPath}`]: USER } }), { trigger: 'schedule' });
    const pinned = profilesFromDb(up.db, { arsteinen: old }).find((p) => p.id === 'arsteinen')!;
    expect(pinned.pinned).toBe(true);
    expect(pinned.usages).not.toContain('OnlyNew');
    expect(profilesFromDb(up.db).find((p) => p.id === 'arsteinen')!.usages).toEqual(['OnlyNew']);
  });
});
