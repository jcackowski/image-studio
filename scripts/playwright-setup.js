// Safe starting point for browser tests with playwright-cli: nothing touches a real folder and nothing is spent.
// - The folder picker returns a browser-private folder (Playwright can't open the native picker).
// - Every openrouter.ai request is answered here: a two-model catalog, prices, a 1x1 PNG for each generation
//   ($0.041 reported), an empty cleanup catalog, key usage, and a failing cleanup.
//
// Usage (dev server on 5198 running):
//   playwright-cli open --headed
//   playwright-cli run-code --filename=scripts/playwright-setup.js
// Then choose Choose folder and Open library. On the dev server `?dev-key` stands in for an OpenRouter key; it is
// only kept in memory, so add it again after a full reload (navigation inside the app keeps it). The production
// build (`npm run start`, 5200) ignores it: paste any key under "Use my own API key", which the mock accepts.
// The mocks and init script stay on the browser context, so run this once per opened browser.
async (page) => {
	const ctx = page.context();
	await ctx.addInitScript(() => {
		window.showDirectoryPicker = async () => {
			const root = await navigator.storage.getDirectory();
			const dir = await root.getDirectoryHandle('pw-library', { create: true });
			dir.queryPermission = async () => 'granted';
			dir.requestPermission = async () => 'granted';
			return dir;
		};
	});
	const png = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==';
	const json = (body) => ({ status: 200, contentType: 'application/json', body: JSON.stringify(body) });
	const enumParam = (values) => ({ type: 'enum', values });
	const models = [
		{ id: 'google/gemini-nano-banana-2.1', name: 'Nano Banana 2.1', supported_parameters: { input_references: { type: 'range', min: 0, max: 14 }, aspect_ratio: enumParam(['1:1', '16:9']), resolution: enumParam(['1K', '2K']) } },
		{ id: 'other/test-image', name: 'Test Image Model', supported_parameters: {} }
	];
	await ctx.route('https://openrouter.ai/**', async (route) => {
		const p = new URL(route.request().url()).pathname;
		if (p === '/api/v1/images/models') return route.fulfill(json({ data: models }));
		if (p.endsWith('/endpoints')) return route.fulfill(json({ endpoints: [{ pricing: [{ billable: 'output_image', unit: 'image', cost_usd: 0.041 }] }] }));
		if (p === '/api/v1/images') return route.fulfill(json({ data: [{ b64_json: png, media_type: 'image/png' }], usage: { cost: 0.041, total_tokens: 1290 } }));
		if (p === '/api/v1/models') return route.fulfill(json({ data: [] }));
		if (p === '/api/v1/key') return route.fulfill(json({ data: { usage: 1.23, limit: 10, limit_remaining: 8.77 } }));
		if (p === '/api/v1/chat/completions') return route.fulfill({ status: 503, body: 'mocked: no cleanup in tests' });
		return route.fulfill({ status: 404, body: 'not mocked' });
	});
	await page.goto('http://127.0.0.1:5198/?dev-key');
}
