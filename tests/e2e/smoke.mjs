// End-to-end smoke test of the full workflow against a built site.
// Usage: npm run build && npx vite preview --port 4173 & node tests/e2e/smoke.mjs [baseUrl] [screenshotDir]
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const { chromium } = require('playwright');
import { join } from 'node:path';
import { mkdirSync } from 'node:fs';

const base = process.argv[2] ?? 'http://localhost:4173/vortex-dayz-tools/';
const shots = process.argv[3];
if (shots) mkdirSync(shots, { recursive: true });
const fx = (f) => join(process.cwd(), 'tests/fixtures', f);
const errors = [];
const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
page.on('pageerror', (e) => errors.push(e.message));
page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
const shot = async (n) => shots && page.screenshot({ path: join(shots, `${n}.png`) });
const step = (s) => console.log('✓', s);

await page.goto(base + '#/');
await page.getByRole('heading', { name: 'Dashboard' }).waitFor();
await shot('01-dashboard');
step('dashboard renders');

await page.goto(base + '#/pbo');
await page.locator('input[type=file]').setInputFiles([fx('vtx_sample_weapons.pbo'), fx('vtx_sample_gear.pbo')]);
await page.getByRole('button', { name: /Open Class Names/ }).waitFor({ timeout: 15000 });
const decoded = await page.getByText('config.bin').count();
if (!decoded) throw new Error('config.bin not shown as decoded');
await shot('02-pbo');
step('PBOs analyzed (config.cpp + config.bin)');

await page.getByRole('button', { name: /Open Class Names/ }).click();
await page.getByText('VTX_M4_Custom_Black').waitFor();
if (await page.locator('[role=row] > div:nth-child(2)', { hasText: /^VTX_Rifle_Base$/ }).count()) throw new Error('base class shown under spawnable filter');
await page.getByRole('button', { name: 'Select filtered' }).click();
await shot('03-classnames');
step('classnames filtered to spawnable, selected');

await page.getByRole('button', { name: /Send .* to Types Generator/ }).click();
await page.getByRole('heading', { name: 'Types Generator' }).waitFor();
await page.getByRole('button', { name: 'Category presets' }).click();
await page.getByText('<type name="VTX_M4_Custom">').waitFor();
await shot('04-generator');
step('generator previews XML');

await page.getByRole('button', { name: /Send to Adjust Types Files/ }).click();
await page.getByRole('heading', { name: 'Adjust Types Files' }).waitFor();
await page.locator('input[type=file][accept=".xml"]').setInputFiles([fx('types_sample.xml')]);
await page.getByRole('dialog').getByRole('button', { name: 'Merge' }).click();
await page.getByText('VTX_Apple').first().waitFor();
step('types.xml merged into workspace');

await page.getByRole('button', { name: 'Select all', exact: true }).click();
await page.getByRole('button', { name: /Bulk edit/ }).click();
await page.getByLabel('lifetime operation').selectOption('set');
await page.locator('[role=dialog] input[inputmode=numeric]').nth(1).fill('28800');
await page.getByRole('button', { name: 'Preview changes' }).click();
await page.getByRole('button', { name: /Apply to \d+ item/ }).waitFor();
await shot('05-bulk-preview');
await page.getByRole('button', { name: /Apply to \d+ item/ }).click();
const lifetimes = await page.getByText('28800').count();
if (lifetimes < 5) throw new Error('bulk edit not applied');
await shot('06-adjust');
step('bulk edit preview + apply');

await page.getByRole('button', { name: 'Undo' }).click();
step('undo works');
await page.getByRole('button', { name: 'Redo' }).click();

await shot('06b-before-validate');
await page.getByRole('button', { name: 'Validate', exact: true }).click();
await page.getByRole('heading', { name: 'XML Validator' }).waitFor();
await page.getByText('Why it matters').waitFor();
await shot('07a-validator-file-view');
await page.getByRole('tab', { name: 'List view' }).click();
await page.getByText('min (25) is greater than nominal (20)').waitFor();
await shot('07-validator');
await page.getByRole('button', { name: /Set min equal to nominal/ }).click();
await page.getByRole('dialog').getByRole('button', { name: /Apply to/ }).click();
await page.getByText('min (25) is greater than nominal (20)').waitFor({ state: 'detached' });
step('validator finds and fixes min > nominal');

await page.goto(base + '#/');
await page.getByRole('button', { name: /Map profile .* values/ }).click();
await page.getByRole('option', { name: /Livonia/ }).click();
await page.getByText('Map switched to Livonia').waitFor();
await page.getByRole('button', { name: /Warnings/ }).click();
await page.getByText('Not defined by the Livonia profile', { exact: false }).first().waitFor();
await shot('11-dashboard-warnings-popup');
await page.getByRole('button', { name: 'Open file with highlighted problems' }).click();
await page.getByText('How to fix it').waitFor();
await shot('12-file-view-from-dashboard');
step('dashboard map picker, warnings popup and file view');

// Update Manager: published database, refresh from the deployed copy
await page.goto(base + '#/updates');
await page.getByRole('heading', { name: 'Update Manager' }).waitFor();
await page.getByText('Map versions').waitFor();
await page.getByRole('button', { name: /Refresh my copy/ }).click();
await page.getByText(/Already up to date|Updated to the map database|already newer/).first().waitFor();
await shot('13-update-manager');
step('update manager renders and refreshes the published database');

await page.goto(base + '#/maps');
await page.getByText('Livonia').first().waitFor();
await page.getByText('Deer Isle').first().waitFor();
if (await page.getByText('Vanilla-based').count()) throw new Error('vanilla fallback still shown');
await shot('08-maps');
// Import a map's files and assign them to a map with missing definitions
await page.locator('input[type=file][accept=".xml,.zip"]').setInputFiles([
  fx('maps/dayzOffline.testmap/cfglimitsdefinition.xml'),
  fx('maps/dayzOffline.testmap/cfglimitsdefinitionuser.xml'),
]);
await page.getByText('mission folder found').waitFor();
await page.getByText('Duplicates in the file').waitFor();
await page.getByLabel(/Map for/).selectOption({ label: 'Lux' });
await shot('08b-map-import');
await page.getByRole('button', { name: /Save as my Lux profile/ }).click();
await page.getByText('User imported').first().waitFor();
await page.getByRole('button', { name: 'Status report' }).click();
const report = await page.getByLabel('Report text').inputValue();
if (!report.includes('USER IMPORTED (1)') || !report.includes('MISSING (5)')) throw new Error('report did not update');
await page.keyboard.press('Escape');
step('map import, detection review, save and status report');
await page.setViewportSize({ width: 390, height: 844 });
await page.goto(base + '#/adjust');
await shot('09-mobile');
await page.evaluate(() => (document.documentElement.dataset.theme = 'light'));
await page.setViewportSize({ width: 1440, height: 900 });
await shot('10-light');
step('maps, mobile and light theme render');

await browser.close();
if (errors.length) {
  console.error('Console errors:\n' + errors.join('\n'));
  process.exit(1);
}
console.log('E2E smoke test passed');
