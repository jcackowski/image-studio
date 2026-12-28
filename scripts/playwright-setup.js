// Safe starting point for browser tests with playwright-cli: nothing touches a real folder and nothing is spent.
// - The folder picker returns a browser-private folder (Playwright can't open the native picker).
// - Every openrouter.ai request is answered here: a two-model catalog, prices, a 1x1 PNG for each generation
//   ($0.041 reported), a six-model chat catalog, key usage, a failing cleanup, and fixed Plan image replies
//   (a story containing "[slow]" makes the free plan models wait 25 s, to show the paid-model offer), and a
//   reference name ("Red Fox Sketch") for a pasted image, after 4 s so a rename can be made first, and drafted
//   recipe Always lines for whichever aspects are asked for, after 1 s. A message containing "[slow]" makes Clean up
//   answer after 25 s on free models and 8 s on a paid one, to test stopping it.
// - Each image request is summed up on the page as `window.__lastImageRequest` (model, prompt, aspect, resolution,
//   and each image's type and size, and when it started as `at`) and added to `window.__imageRequests`, each chat request's model is added to `window.__chatModels`, and one whose prompt contains "[fail]" gets a 400 error, to test a failed send. One whose prompt
//   contains "[flaky]" gets a 503 from Nano Banana 2.1 only, so the model offer appears; "Edit Test Model" (which
//   takes 4 images) then answers, to test a retry with another model. Setting `window.__nextImage` (base64 PNG) on the
//   page answers the next image request with that picture instead of the 1x1 PNG, once. Marked changes send one
//   request per area's crop, each answered with the crop itself, so it lines up and saves; "[misfit]" in an area's
//   note answers it with the 1x1 PNG, which doesn't line up (held as Not saved yet), "[shifted]" answers with the crop
//   drawn 12 px lower (lined up automatically, then saved), and "[fail]" fails only that area.
//
// Usage (dev server on 5198 running):
//   playwright-cli open --headed
//   playwright-cli run-code --filename=scripts/playwright-setup.js
// Then choose Choose folder and Open library. On the dev server `?dev-key` stands in for an OpenRouter key; it is
// only kept in memory, so add it again after a full reload (navigation inside the app keeps it). The production
// build (`npm run start`, 5200) ignores it: paste any key under "Use my own API key", which the mock accepts.
// The mocks and init script stay on the browser context, so run this once per opened browser.
// Browser storage (the library kept in the browser, as in Firefox and Safari): open the app once with
// `browser-storage` in the address (`http://127.0.0.1:5198/?dev-key&browser-storage`). The picker is then removed for
// the rest of that tab's life, reloads included, and the library is the browser's own `library` folder.
async (page) => {
	const ctx = page.context();
	await ctx.addInitScript(() => {
		if (location.search.includes('browser-storage') || sessionStorage.getItem('pw-browser-storage')) {
			sessionStorage.setItem('pw-browser-storage', '1');
			window.showDirectoryPicker = undefined;
			return;
		}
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
		{ id: 'other/test-image', name: 'Test Image Model', supported_parameters: {} },
		{ id: 'other/edit-test', name: 'Edit Test Model', supported_parameters: { input_references: { type: 'range', min: 0, max: 4 } } }
	];
	/** Chat models that return JSON: four paid ones that read images (Claude Opus 5.6 is Clean up's default, Kimi K3.2 Flash its cheaper choice, GPT-6 Luna the default backup), a paid text-only one and a free one. */
	const chatModel = (id, name, price, inputs) => ({ id, name, pricing: { prompt: price, completion: price }, architecture: { input_modalities: inputs }, supported_parameters: ['structured_outputs'] });
	const chatModels = [
		chatModel('anthropic/claude-opus-5.6', 'Anthropic: Claude Opus 5.6', '0.000004', ['text', 'image']),
		chatModel('moonshotai/kimi-k3.2-flash', 'MoonshotAI: Kimi K3.2 Flash', '0.0000003', ['text', 'image']),
		chatModel('openai/gpt-6-luna', 'OpenAI: GPT-6 Luna', '0.0000002', ['text', 'image']),
		chatModel('acme/vision-pro', 'Acme: Vision Pro', '0.000001', ['text', 'image']),
		chatModel('acme/text-only', 'Acme: Text Only', '0.0000005', ['text']),
		chatModel('baidu/ernie-5.5-flash-preview:free', 'Baidu: ERNIE 5.5 Flash (free)', '0', ['text', 'image'])
	];
	const option = (label, detail) => ({ label, detail });
	/**
	 * Clean up's reply, when the request holds a marker: "[clear]" is settled at once, "[ask]" asks two questions first,
	 * "[ask twice]" a second round of one, and "[ask fail]" fails once it is answered. Anything else gets null, a failure.
	 */
	const cleanupReply = (body) => {
		const messages = body.messages ?? [];
		const ask = (messages[1]?.content ?? []).find((part) => part.type === 'text')?.text ?? '';
		const marker = ask.match(/\[(clear|ask|ask twice|ask fail)\]/)?.[1];
		if (!marker) return null;
		const rounds = messages.filter((m) => m.role === 'assistant').length;
		const last = JSON.stringify(messages.at(-1).content);
		if (marker === 'ask fail' && rounds) return null;
		const question = (marks, text, ...options) => ({ marks, question: text, options, default: 0 });
		const areas = ask.match(/^\d \(\w+ outline\): /gm)?.length ?? 0;
		const asks =
			marker === 'clear' || last.includes('Ask nothing more')
				? []
				: rounds === 0
					? [
							question(areas ? [1] : [], 'The lamp is asked to be both brighter and unchanged. Which should give way?', option('Brighten the lamp', 'The lamp glows warmly and lights the wall behind it.'), option('Keep the lamp as it is', 'Only the wall gets lighter.')),
							question(areas > 1 ? [1, 2] : [], 'How far should the warm light reach across the room?', option('Only the table', 'A small pool of light on the table top.'), option('The whole room', 'Every surface picks up the warm colour.'), option('Up to the window', 'The light fades out before it reaches the glass.'))
						]
					: marker === 'ask twice' && rounds === 1
						? [question(areas ? [1] : [], 'With the whole scene warmer, should the window stay cool blue?', option('Keep it blue', 'The window stands out against the warm room.'), option('Warm it too', 'The window matches the room.'))]
						: [];
		const rewrite = `Make the lamp glow warmly, lighting the wall behind it and the table top, after ${rounds} rounds. Keep the lamp's shape, the table, the window and everything else in the room exactly as they are, with the same colours and the same camera position.`;
		const reading = { goal: 'A warmer room.', conflicts: [], open: asks.length ? ['how bright the lamp is', 'how far its light reaches'] : [], questions: asks };
		return areas ? { ...reading, notes: Array.from({ length: areas }, (_, i) => `Area ${i + 1}: ${rewrite}`) } : { ...reading, prompt: rewrite, title: 'Warm lamp', suggested: { aspect_ratio: 'auto', resolution: 'auto' } };
	};
	/** Plan image's three steps, by the schema each request asks for. */
	const planReply = (schema) =>
		({
			plan_moment: {
				summary: 'You want a moody picture of the cartographer in her drowned city.',
				assumed: ['She is tall and thin, with black hair and a white streak.', 'She wears a long dark-green oilcloth coat and a red scarf.'],
				moment: { question: 'Which moment should the image show?', options: [option('At the map table', 'She bends over the huge map in the bell tower.'), option('At the night market', 'She stands at the raft edge among lanterns.'), option('Finding the cut map', 'She kneels by the rain barrel with the strips.')], default: 0 }
			},
			plan_questions: {
				questions: [
					{ topic: 'pose', question: 'How should she be posed?', options: [option('Leaning over the map', 'Pencil in hand, close to the paper.'), option('Looking out of the arch', 'Turned away, over the city.')], default: 0 },
					{ topic: 'lighting', question: 'What light?', options: [option('Cool daylight', 'Grey-blue light through the arches.'), option('Lamp light', 'One warm lamp on the table.')], default: 1 },
					{ topic: 'aspect', question: 'What shape?', options: [option('16:9', 'Wide, with the city around her.'), option('1:1', 'Square and close.')], default: 0 }
				]
			},
			reference_name: { name: 'Red Fox Sketch' },
			image_prompt: { title: 'Cartographer at her map', prompt: 'A painterly fantasy illustration of a tall, thin woman with black hair and a white streak, in a long dark-green oilcloth coat and a red scarf, leaning over a huge linen map in a stone bell tower, lit by one warm lamp, the drowned city visible through tall arches.' }
		})[schema];
	/** Recipe drafting: one line per aspect the request's schema asks for. */
	const recipeLines = {
		subject: 'A tall, thin woman in her thirties with black hair and a white streak, a narrow face, grey eyes and a small scar over her left brow, in a long dark-green oilcloth coat and a red scarf.',
		pose: 'Leaning forward over a table, weight on her left hand, pencil raised in her right.',
		composition: 'Figure in the left third, cut at the hips, with open space to the right.',
		camera: 'Eye level, medium shot, slightly wide lens.',
		setting: 'A stone bell tower with tall arches over a flooded city.',
		lighting: 'One warm lamp from the left, cool blue daylight from behind, deep soft shadows.',
		colour: 'Muted greens and slate blues with a single red accent.',
		style: 'Painterly digital illustration with visible brush strokes and fine paper grain.',
		text: 'No lettering.'
	};
	await ctx.route('https://openrouter.ai/**', async (route) => {
		const p = new URL(route.request().url()).pathname;
		if (p === '/api/v1/images/models') return route.fulfill(json({ data: models }));
		if (p.endsWith('/endpoints')) return route.fulfill(json({ endpoints: [{ pricing: [{ billable: 'output_image', unit: 'image', cost_usd: 0.041 }] }] }));
		if (p === '/api/v1/images') {
			const body = route.request().postDataJSON() ?? {};
			const images = (body.input_references ?? []).map((r) => {
				const url = r.image_url?.url ?? '';
				return { type: url.slice(5, url.indexOf(';')), kb: Math.round((url.length * 3) / 4 / 1024) };
			});
			const summary = { model: body.model, prompt: body.prompt, aspect: body.aspect_ratio ?? null, resolution: body.resolution ?? null, images, at: Date.now() };
			await page.evaluate((s) => ((window.__lastImageRequest = s), (window.__imageRequests ??= []).push(s)), summary).catch(() => {});
			if (String(body.prompt).includes('[flaky]') && body.model === 'google/gemini-nano-banana-2.1') return route.fulfill({ status: 503, body: 'mocked: [flaky]' });
			if (String(body.prompt).includes('[fail]')) return route.fulfill({ status: 400, contentType: 'application/json', body: JSON.stringify({ error: { message: 'mocked: [fail] in the prompt' } }) });
			// A test can set window.__nextImage (base64 PNG) to answer the next image request with a real picture, once.
			const next = await page.evaluate(() => { const n = window.__nextImage; window.__nextImage = undefined; return n; }).catch(() => undefined);
			// A marked area's crop (its prompt starts "Make these changes") is answered with the crop itself, so it lines
			// up; "[misfit]" in its note answers with the 1x1 PNG instead, which doesn't.
			const first = body.input_references?.[0]?.image_url?.url ?? '';
			let echo = String(body.prompt).startsWith('Make these changes') && !String(body.prompt).includes('[misfit]') && first.startsWith('data:image/png;base64,') ? first.slice(22) : null;
			// "[shifted]" answers with the crop drawn 12 px lower (its top rows kept), as a model that moved its picture.
			if (echo && String(body.prompt).includes('[shifted]')) {
				echo = await page
					.evaluate(async (b64) => {
						const bitmap = await createImageBitmap(new Blob([Uint8Array.from(atob(b64), (c) => c.charCodeAt(0))], { type: 'image/png' }));
						const canvas = document.createElement('canvas');
						canvas.width = bitmap.width;
						canvas.height = bitmap.height;
						const ctx = canvas.getContext('2d');
						ctx.drawImage(bitmap, 0, 0);
						ctx.drawImage(bitmap, 0, 12);
						return canvas.toDataURL('image/png').slice(22);
					}, echo)
					.catch(() => echo);
			}
			// Marked crops take a second, so crops sent one after another start a second or more apart (see `at`).
			if (String(body.prompt).startsWith('Make these changes')) await new Promise((r) => setTimeout(r, 1_000));
			return route.fulfill(json({ data: [{ b64_json: next || echo || png, media_type: 'image/png' }], usage: { cost: 0.041, total_tokens: 1290 } }));
		}
		if (p === '/api/v1/models') return route.fulfill(json({ data: chatModels }));
		if (p === '/api/v1/key') return route.fulfill(json({ data: { usage: 1.23, limit: 10, limit_remaining: 8.77 } }));
		if (p === '/api/v1/chat/completions') {
			const body = route.request().postDataJSON() ?? {};
			await page.evaluate((m) => (window.__chatModels = [...(window.__chatModels ?? []), m]), body.model).catch(() => {});
			// One line per call: the aspect and any current line are read from the request; an update is marked "Updated: ".
			if (body.response_format?.json_schema?.name === 'recipe_line') {
				const ask = (body.messages?.[1]?.content ?? []).find((part) => part.type === 'text')?.text ?? '';
				const aspect = Object.keys(recipeLines).find((a) => ask.toLowerCase().startsWith(`aspect: ${a}`)) ?? 'subject';
				const updating = ask.includes('Current line:');
				await new Promise((r) => setTimeout(r, 1_000));
				const line = `${updating ? 'Updated: ' : ''}${recipeLines[aspect]}`;
				return route.fulfill(json({ choices: [{ message: { content: JSON.stringify({ line }) } }], usage: { cost: 0, total_tokens: 900 } }));
			}
			const cleaned = body.response_format?.json_schema?.name === 'image_request' ? cleanupReply(body) : null;
			if (cleaned) {
				await new Promise((r) => setTimeout(r, 1_000));
				return route.fulfill(json({ choices: [{ message: { content: JSON.stringify(cleaned) } }], usage: { cost: body.model.endsWith(':free') ? 0 : 0.012, total_tokens: 2500 } })).catch(() => {});
			}
			const plan = planReply(body.response_format?.json_schema?.name);
			// A cleanup whose message contains "[slow]" answers after 25 s on a free model (past the paid-fallback
			// offer) or 8 s on a paid one, so it can be stopped at each stage; each answer it sends is counted in
			// `window.__cleanupsAnswered`. Any other cleanup without a marker of cleanupReply's fails at once.
			if (!plan && JSON.stringify(body.messages ?? []).includes('[slow]')) {
				await new Promise((r) => setTimeout(r, String(body.model).endsWith(':free') ? 25_000 : 8_000));
				await page.evaluate(() => (window.__cleanupsAnswered = (window.__cleanupsAnswered ?? 0) + 1)).catch(() => {});
				const draft = { title: 'Slow fox', prompt: 'Cleaned: a red fox curled up in snow at dusk.', references: [], suggested: {}, questions: [] };
				return route
					.fulfill(json({ choices: [{ message: { content: JSON.stringify(draft) } }], usage: { cost: body.model.endsWith(':free') ? 0 : 0.0004, total_tokens: 1500 } }))
					.catch(() => {});
			}
			if (!plan) return route.fulfill({ status: 503, body: 'mocked: no cleanup in tests' });
			// A story containing "[slow]" keeps free models waiting past the paid-fallback offer; the paid model answers at once.
			const text = JSON.stringify(body.messages ?? []);
			if (body.response_format?.json_schema?.name === 'reference_name') await new Promise((r) => setTimeout(r, 4_000));
			if (text.includes('[slow]') && String(body.model).endsWith(':free')) await new Promise((r) => setTimeout(r, 25_000));
			return route.fulfill(json({ choices: [{ message: { content: JSON.stringify(plan) } }], usage: { cost: body.model.endsWith(':free') ? 0 : 0.0004, total_tokens: 1500 } }));
		}
		return route.fulfill({ status: 404, body: 'not mocked' });
	});
	await page.goto('http://127.0.0.1:5198/?dev-key');
}
