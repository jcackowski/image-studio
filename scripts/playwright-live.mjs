// Browser tests against the real OpenRouter: every image costs money. Like playwright-setup.js, the folder picker
// returns a browser-private folder (`pw-live-library`), but nothing is mocked and the app is connected with a test key.
//
// The key is read from `.env.test.local` (gitignored) as OPENROUTER_TEST_KEY=sk-or-... Use a key made only for
// testing, with a small credit limit set on OpenRouter, never your main key. It reaches the browser through a
// temporary file that is deleted straight after, and it is blanked out of everything this script prints.
//
// Usage (dev server on 5198 running, in a browser opened for this, without playwright-setup.js):
//   playwright-cli open --headed
//   node scripts/playwright-live.mjs [url]        (default http://127.0.0.1:5198/)
// The key is remembered only by that browser's in-memory profile, so it is gone when the browser closes.
import { spawnSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const ENV_FILE = '.env.test.local';
const url = process.argv[2] ?? 'http://127.0.0.1:5198/';

function fail(message) {
	console.error(message);
	process.exit(1);
}

if (!existsSync(ENV_FILE)) fail(`No ${ENV_FILE}. Create it with one line: OPENROUTER_TEST_KEY=<a test key with a small credit limit>`);
const line = readFileSync(ENV_FILE, 'utf8')
	.split(/\r?\n/)
	.find((l) => l.startsWith('OPENROUTER_TEST_KEY='));
const key = line?.slice('OPENROUTER_TEST_KEY='.length).trim().replace(/^["']|["']$/g, '') ?? '';
if (!key) fail(`${ENV_FILE} has no OPENROUTER_TEST_KEY.`);
if (!key.startsWith('sk-or-')) fail(`OPENROUTER_TEST_KEY in ${ENV_FILE} doesn't look like an OpenRouter key (sk-or-...).`);

/** Runs in playwright-cli: no mocks, the browser-private folder, then setup with the test key. */
const pageScript = `async (page) => {
	const ctx = page.context();
	// Mocks from playwright-setup.js in this browser would answer instead of OpenRouter; drop any.
	await ctx.unrouteAll({ behavior: 'ignoreErrors' });
	await ctx.addInitScript(() => {
		window.showDirectoryPicker = async () => {
			const root = await navigator.storage.getDirectory();
			const dir = await root.getDirectoryHandle('pw-live-library', { create: true });
			dir.queryPermission = async () => 'granted';
			dir.requestPermission = async () => 'granted';
			return dir;
		};
	});
	await page.goto(${JSON.stringify(url)});
	const open = page.getByRole('button', { name: 'Open library' });
	await open.or(page.getByRole('main')).first().waitFor();
	if (!(await open.isVisible())) return 'Already set up: this browser has a key and folder. Open a new browser to start from a clean one.';
	await page.getByText('Use my own API key').click();
	await page.getByLabel('OpenRouter API key').fill(${JSON.stringify(key)});
	await page.getByRole('button', { name: 'Choose folder' }).click();
	await open.click();
	// While the key is checked the button reads "Checking…" and is disabled; setup is done when its form is gone.
	await page.waitForFunction(() => {
		const b = document.querySelector('main.setup button[type=submit]');
		return !b || !b.disabled;
	}, null, { timeout: 30000 });
	if (await page.locator('main.setup').count()) {
		const alert = (await page.getByRole('alert').allInnerTexts()).join(' ').trim();
		return 'Setup failed: ' + (alert || 'still on the setup screen');
	}
	return 'Connected with the test key and the folder pw-live-library. Image generation is live and paid.';
}`;

const dir = mkdtempSync(join(tmpdir(), 'pw-live-'));
const file = join(dir, 'connect.js');
let result;
try {
	writeFileSync(file, pageScript, { mode: 0o600 });
	result = spawnSync('playwright-cli', ['run-code', `--filename=${file}`], { encoding: 'utf8', shell: true });
} finally {
	rmSync(dir, { recursive: true, force: true });
}
const hide = (text) => (text ?? '').split(key).join('[test key]');
process.stdout.write(hide(result.stdout));
process.stderr.write(hide(result.stderr));
if (result.error) fail(`Couldn't run playwright-cli: ${result.error.message}`);
// A failed setup still runs to the end, so its message decides the exit code.
process.exit(result.status || (result.stdout ?? '').includes('"Setup failed') ? 1 : 0);
