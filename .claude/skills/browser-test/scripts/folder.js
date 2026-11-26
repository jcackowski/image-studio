// What the browser-private test folder holds (pw-live-library for live runs, else pw-library for mocked ones):
// file counts by top folder, recipes and session titles, and the last usage lines. Run it before a paid send.
async (page) =>
	page.evaluate(async () => {
		const root = await navigator.storage.getDirectory();
		const names = [];
		for await (const [n] of root.entries()) names.push(n);
		const name = names.includes('pw-live-library') ? 'pw-live-library' : names.includes('pw-library') ? 'pw-library' : null;
		if (!name) return { folder: null, found: names };
		const lib = await root.getDirectoryHandle(name);
		const files = [];
		const walk = async (d, prefix) => {
			for await (const [n, h] of d.entries()) {
				if (h.kind === 'directory') await walk(h, `${prefix}${n}/`);
				else files.push(`${prefix}${n}`);
			}
		};
		await walk(lib, '');
		const read = async (path) => {
			let d = lib;
			const parts = path.split('/');
			for (const p of parts.slice(0, -1)) d = await d.getDirectoryHandle(p);
			return (await (await d.getFileHandle(parts.at(-1))).getFile()).text();
		};
		const counts = {};
		for (const f of files) counts[f.split('/')[0]] = (counts[f.split('/')[0]] ?? 0) + 1;
		const recipes = [];
		for (const f of files.filter((x) => x.startsWith('recipes/'))) {
			const r = JSON.parse(await read(f));
			recipes.push(`${r.name} v${r.version}${r.trashedAt ? ' (trashed)' : ''}`);
		}
		const sessions = [];
		for (const f of files.filter((x) => /^workspaces\/[^/]+\/sessions\//.test(x))) sessions.push(JSON.parse(await read(f)).title || f);
		const lastUsage = files.includes('usage/usage.jsonl') ? (await read('usage/usage.jsonl')).trim().split('\n').slice(-3) : [];
		return { folder: name, counts, recipes, sessions, lastUsage };
	})
