// Copies a library folder on disk into the open playwright-cli browser's private test folder, so a run starts
// with real sessions, images and recipes. The folder on disk isn't changed. The dev server refuses files under
// .scratch (403), so Playwright serves them to the page itself while copying.
//
// Usage: node .claude/skills/browser-test/scripts/copy-library.mjs [folder] [target]
//   folder: default .scratch/recipes-test-library
//   target: pw-live-library (default, live runs) or pw-library (mocked runs)
// Then reload the app (playwright-cli goto <url>), so it reads the copied files.
import { spawnSync } from 'node:child_process';
import { existsSync, mkdtempSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, relative, resolve } from 'node:path';

const source = resolve(process.argv[2] ?? '.scratch/recipes-test-library');
const target = process.argv[3] ?? 'pw-live-library';
if (!existsSync(source)) {
	console.error(`No folder at ${source}.`);
	process.exit(1);
}

const files = [];
const walk = (dir) => {
	for (const name of readdirSync(dir)) {
		const path = join(dir, name);
		if (statSync(path).isDirectory()) walk(path);
		else files.push(relative(source, path).split('\\').join('/'));
	}
};
walk(source);
// Thumbnails and drafts in cache/ are made again as needed.
const copyable = files.filter((f) => !f.startsWith('cache/'));

const sourceUrl = `${source.split('\\').join('/')}/`;
const script = `async (page) => {
	const ctx = page.context();
	await ctx.route('**/__copy-library/**', (route) =>
		route.fulfill({ path: ${JSON.stringify(sourceUrl)} + decodeURIComponent(new URL(route.request().url()).pathname.slice('/__copy-library/'.length)) })
	);
	try {
		return await page.evaluate(async ({ files, target }) => {
			const root = await (await navigator.storage.getDirectory()).getDirectoryHandle(target, { create: true });
			let copied = 0;
			const failed = [];
			for (const path of files) {
				const res = await fetch('/__copy-library/' + path);
				if (!res.ok) {
					failed.push(path + ' ' + res.status);
					continue;
				}
				const parts = path.split('/');
				let d = root;
				for (const p of parts.slice(0, -1)) d = await d.getDirectoryHandle(p, { create: true });
				const w = await (await d.getFileHandle(parts.at(-1), { create: true })).createWritable();
				await w.write(await res.arrayBuffer());
				await w.close();
				copied++;
			}
			return { target, copied, failed };
		}, { files: ${JSON.stringify(copyable)}, target: ${JSON.stringify(target)} });
	} finally {
		await ctx.unroute('**/__copy-library/**');
	}
}`;

const tmp = mkdtempSync(join(tmpdir(), 'copy-library-'));
let res;
try {
	const file = join(tmp, 'copy.js');
	writeFileSync(file, script);
	res = spawnSync('playwright-cli', ['run-code', `--filename=${file}`], { encoding: 'utf8', shell: true });
} finally {
	rmSync(tmp, { recursive: true, force: true });
}
const out = `${res.stdout ?? ''}${res.stderr ?? ''}`;
const result = out.split('\n').find((l) => l.startsWith('{'));
console.log(result ?? out);
process.exit(res.status || (result && !result.includes('"failed":[]') ? 1 : 0));
