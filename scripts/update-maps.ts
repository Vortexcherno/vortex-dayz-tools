/**
 * Daily map update (run by .github/workflows/update-maps.yml).
 *
 *   npx vite-node scripts/update-maps.ts -- [--only id,id] [--rollback id@commit] [--trigger name] [--dry-run]
 *
 * Reads public sources only: the GitHub API / raw files and the public Steam Workshop
 * details endpoint. Set GITHUB_TOKEN for a higher GitHub rate limit (read-only use).
 * Writes data/*.json and sets the GitHub Actions output "changed" / "definitions_changed".
 */
import { appendFileSync, readFileSync, writeFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { join } from 'node:path';
import { runUpdate, type UpdateIO } from '../src/lib/updater';
import { checkDatabase } from '../src/lib/dbcheck';

const args = process.argv.slice(2);
const opt = (name: string) => {
  const i = args.indexOf(`--${name}`);
  return i >= 0 ? args[i + 1] : undefined;
};
const dryRun = args.includes('--dry-run');
const dir = join(__dirname, '..', 'data');
const files = { sources: 'map-sources.json', versions: 'map-versions.json', history: 'update-history.json' } as const;
const read = (f: string) => JSON.parse(readFileSync(join(dir, f), 'utf8'));
const db = { sources: read(files.sources), versions: read(files.versions), history: read(files.history) };

const token = process.env.GITHUB_TOKEN;
const gh = async (path: string) => {
  const r = await fetch(`https://api.github.com${path}`, {
    headers: { Accept: 'application/vnd.github+json', 'User-Agent': 'vortex-dayz-tools-updater', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
  });
  if (r.status === 404 || r.status === 422) return null;
  if (!r.ok) throw new Error(`GitHub API ${path}: HTTP ${r.status}`);
  return r.json();
};

const io: UpdateIO = {
  async latestCommit(repo, path, branch) {
    const q = new URLSearchParams({ path, per_page: '1', ...(branch ? { sha: branch } : {}) });
    const list = await gh(`/repos/${repo}/commits?${q}`);
    if (!list || !list.length) return null;
    return { sha: list[0].sha, date: String(list[0].commit.committer.date).slice(0, 10) };
  },
  async rawFile(repo, commit, path) {
    const r = await fetch(`https://raw.githubusercontent.com/${repo}/${commit}/${path.split('/').map(encodeURIComponent).join('/')}`);
    if (r.status === 404) return null;
    if (!r.ok) throw new Error(`raw ${repo}/${path}: HTTP ${r.status}`);
    return r.text();
  },
  async workshopUpdated(ids) {
    const body = new URLSearchParams({ itemcount: String(ids.length) });
    ids.forEach((id, i) => body.append(`publishedfileids[${i}]`, id));
    const r = await fetch('https://api.steampowered.com/ISteamRemoteStorage/GetPublishedFileDetails/v1/', { method: 'POST', body });
    if (!r.ok) throw new Error(`Steam HTTP ${r.status}`);
    const j = await r.json();
    const out: Record<string, string> = {};
    for (const d of j.response?.publishedfiledetails ?? []) if (d.time_updated) out[d.publishedfileid] = new Date(d.time_updated * 1000).toISOString();
    return out;
  },
  async directory(repo, path) {
    const r = await fetch(`https://raw.githubusercontent.com/${repo}/HEAD/${path}`);
    return r.ok ? r.text() : null;
  },
  async sha256(text) {
    return createHash('sha256').update(text, 'utf8').digest('hex');
  },
  now: () => new Date(),
  log: (m) => console.log(`  ${m}`),
};

const before = JSON.stringify(db);
const res = await runUpdate(db, io, {
  trigger: opt('trigger') ?? (process.env.GITHUB_EVENT_NAME || 'manual'),
  only: opt('only')?.split(',').map((s) => s.trim()).filter(Boolean),
  rollback: opt('rollback') || undefined,
});

const { errors } = checkDatabase(res.db);
if (errors.length) {
  // Never write a database that would not pass validation: keep the last known good files.
  console.error('✗ The updated database failed validation; nothing was written:');
  for (const e of errors) console.error(`  ✗ ${e}`);
  process.exit(1);
}

const r = res.run;
console.log(`Checked ${r.checked} maps: ${r.updated.length} updated, ${r.unchanged.length} unchanged, ${r.pending.length} pending, ${r.failed.length} failed.`);
for (const u of r.updated) console.log(`  ↑ ${u.id}: ${u.from?.slice(0, 12) ?? 'new'} → ${u.to.slice(0, 12)} (+${u.added} / -${u.removed})`);
for (const p of r.pending) console.log(`  … ${p.id} [${p.kind}]: ${p.detail}`);
for (const f of r.failed) console.log(`  ✗ ${f.id}: ${f.reason}`);
for (const d of r.discoveries) console.log(`  ? ${d}`);
for (const n of r.notes) console.log(`  · ${n}`);

if (!dryRun) {
  writeFileSync(join(dir, files.versions), JSON.stringify(res.db.versions, null, 1) + '\n');
  writeFileSync(join(dir, files.history), JSON.stringify(res.db.history, null, 1) + '\n');
}
const changed = JSON.stringify(res.db) !== before;
if (process.env.GITHUB_OUTPUT) appendFileSync(process.env.GITHUB_OUTPUT, `changed=${changed && !dryRun}\ndefinitions_changed=${res.definitionsChanged}\n`);
if (process.env.GITHUB_STEP_SUMMARY) {
  const lines = [`## Map update ${r.at.slice(0, 16).replace('T', ' ')} UTC`, '', `Checked **${r.checked}** · updated **${r.updated.length}** · pending **${r.pending.length}** · failed **${r.failed.length}**`, ''];
  for (const u of r.updated) lines.push(`- ⬆️ \`${u.id}\` ${u.from?.slice(0, 12) ?? 'new'} → ${u.to.slice(0, 12)} (+${u.added} / -${u.removed})`);
  for (const p of r.pending) lines.push(`- ⏳ \`${p.id}\` ${p.kind}: ${p.detail}`);
  for (const f of r.failed) lines.push(`- ❌ \`${f.id}\` ${f.reason}`);
  for (const d of r.discoveries) lines.push(`- 🔎 ${d}`);
  appendFileSync(process.env.GITHUB_STEP_SUMMARY, lines.join('\n') + '\n');
}
