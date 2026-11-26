import { describe, expect, it } from 'vitest';
import { buildCleanupBody, cacheKey, parseDraft, systemPrompt, type CleanupInput } from '#lib/data/cleanup-core.ts';
import type { CatalogModel } from '#lib/types.ts';

const target: CatalogModel = {
	id: 'google/gemini-nano-banana-2.1',
	name: 'Nano Banana 2.1',
	supported_parameters: {
		resolution: { type: 'enum', values: ['1K', '2K', '4K'] },
		aspect_ratio: { type: 'enum', values: ['1:1', '16:9'] },
		input_references: { type: 'range', min: 0, max: 14 }
	}
};

const input: CleanupInput = {
	idea: 'fox in snow',
	recipes: { lines: [], notes: [] },
	refs: [
		{ id: 'aaa', url: 'data:image/jpeg;base64,AA' },
		{ id: 'bbb', url: 'data:image/jpeg;base64,BB' }
	],
	target,
	workspace: { description: '', rules: [] }
};

describe('parseDraft', () => {
	it('maps image numbers back to ids, fills missing refs, and drops illegal suggestions', () => {
		const content = JSON.stringify({
			prompt: ' A fox. ',
			references: [{ image: 2, role: 'style', note: 'colors' }, { image: 9, role: 'subject', note: 'x' }],
			suggested: { aspect_ratio: '4:3', resolution: '2K' },
			questions: ['', 'Day or night?']
		});
		expect(parseDraft(content, input)).toEqual({
			prompt: 'A fox.',
			references: [
				{ id: 'bbb', role: 'style', note: 'colors' },
				{ id: 'aaa', role: 'other', note: '' }
			],
			suggested: { resolution: '2K' },
			questions: ['Day or night?']
		});
	});

	it('keeps one Keep detail per pinned aspect and ignores the rest', () => {
		const content = JSON.stringify({
			prompt: 'p',
			references: [],
			suggested: {},
			questions: [],
			keep: [
				{ aspect: 'lighting', detail: ' hard neon from the left ' },
				{ aspect: 'pose', detail: 'not pinned' },
				{ aspect: 'lighting', detail: 'second answer' }
			]
		});
		const d = parseDraft(content, { ...input, refine: { ref: 'bbb', pins: ['subject', 'lighting'] } });
		expect(d.keep).toEqual({
			ref: 'bbb',
			items: [
				{ aspect: 'subject', detail: '' },
				{ aspect: 'lighting', detail: 'hard neon from the left' }
			]
		});
		expect(parseDraft(content, input).keep).toBeUndefined();
	});

	it('keeps a tidied title and omits an empty one', () => {
		const withTitle = JSON.stringify({ title: ' "Red fox asleep in snow." ', prompt: 'p', references: [], suggested: {}, questions: [] });
		expect(parseDraft(withTitle, { ...input, refs: [] }).title).toBe('Red fox asleep in snow');
		const noTitle = JSON.stringify({ title: '', prompt: 'p', references: [], suggested: {}, questions: [] });
		expect('title' in parseDraft(noTitle, { ...input, refs: [] })).toBe(false);
	});

	it('accepts a fenced JSON reply', () => {
		const content = '```json\n{"prompt":"p","references":[],"suggested":{},"questions":[]}\n```';
		expect(parseDraft(content, { ...input, refs: [] }).prompt).toBe('p');
	});

	it('throws when there is no prompt', () => {
		expect(() => parseDraft('{"prompt":""}', input)).toThrow();
		expect(() => parseDraft('not json', input)).toThrow();
	});
});

describe('buildCleanupBody', () => {
	it('sends text first, then images, with deterministic settings', () => {
		const body = buildCleanupBody(input, 'm', ['temperature', 'seed', 'structured_outputs']);
		expect(body.temperature).toBe(0);
		expect(body.seed).toBe(7);
		expect(body.provider).toEqual({ require_parameters: true });
		const content = body.messages[1].content as { type: string }[];
		expect(content.map((c) => c.type)).toEqual(['text', 'image_url', 'image_url']);
	});

	it('asks for a Keep entry per pinned aspect only when refining with pins', () => {
		const plain = buildCleanupBody(input, 'm').response_format.json_schema.schema;
		expect(plain.required).not.toContain('keep');
		expect('keep' in plain.properties).toBe(false);

		const refining = buildCleanupBody({ ...input, refine: { ref: 'bbb', pins: ['subject', 'lighting'] } }, 'm');
		const schema = refining.response_format.json_schema.schema as { required: string[]; properties: { keep: { items: { properties: { aspect: { enum: string[] } } } } } };
		expect(schema.required).toContain('keep');
		expect(schema.properties.keep.items.properties.aspect.enum).toEqual(['subject', 'lighting']);
		const text = (refining.messages[1].content as { type: string; text?: string }[])[0].text!;
		expect(text).toContain('Refining image 2. The person pinned these aspects of image 2 to keep: subject (');
		expect(text).toContain('These aspects are not pinned and may change: pose, composition, camera, setting, colour, style, text.');

		const unpinned = buildCleanupBody({ ...input, refine: { ref: 'bbb', pins: [] } }, 'm');
		expect(unpinned.response_format.json_schema.schema.required).not.toContain('keep');
	});

	it('asks for an instruction about image 1 when the message is about the current image', () => {
		const body = buildCleanupBody({ ...input, edit: true, refine: { ref: 'aaa', pins: ['subject'] } }, 'm');
		const system = body.messages[0].content as string;
		expect(system).toContain('Image 1 is the current image, the one to change.');
		expect(system).toContain('what to change in image 1');
		expect(system).not.toContain('rewrite or remove the earlier sentences');
		const text = (body.messages[1].content as { type: string; text?: string }[])[0].text!;
		expect(text.startsWith('Requested change to image 1:\nfox in snow')).toBe(true);
		expect(body.response_format.json_schema.schema.required).toContain('keep');

		const plain = buildCleanupBody(input, 'm');
		expect(plain.messages[0].content as string).not.toContain('the one to change');
		expect(plain.messages[0].content as string).not.toContain('previous draft');
		expect((plain.messages[1].content as { text?: string }[])[0].text!.startsWith('Idea:\nfox in snow')).toBe(true);
	});

	it('tells it the recipe lines, which it must not contradict, and describes only the aspects kept from the image', () => {
		const recipes = {
			lines: [
				{ aspect: 'subject' as const, detail: 'red hair, scar over the left brow.', recipe: 'Mara' },
				{ aspect: 'style' as const, detail: 'loose ink wash', recipe: 'Ink wash' }
			],
			notes: [{ recipe: 'Ink wash', text: 'Leave the paper showing' }]
		};
		const body = buildCleanupBody({ ...input, edit: true, refine: { ref: 'aaa', pins: ['lighting'] }, recipes }, 'm');
		const text = (body.messages[1].content as { type: string; text?: string }[])[0].text!;
		expect(text).toContain(
			[
				'These aspects are set by recipes: subject, style. The image request adds these lines after your prompt, word for word:',
				'- Subject (Mara): red hair, scar over the left brow',
				'- Style (Ink wash): loose ink wash',
				'Ink wash: Leave the paper showing.',
				'- Do not contradict these lines anywhere in the prompt, and do not repeat them: describe only what the idea adds.',
				'- Describe only the pinned aspects from image 1. Do not describe the recipe aspects from image 1, and do not add them to "keep".'
			].join('\n')
		);
		expect(text).toContain('These aspects are not pinned and may change: pose, composition, camera, setting, colour, text.');
		const schema = body.response_format.json_schema.schema as { properties: { keep: { items: { properties: { aspect: { enum: string[] } } } } } };
		expect(schema.properties.keep.items.properties.aspect.enum).toEqual(['lighting']);

		const first = (buildCleanupBody({ ...input, recipes }, 'm').messages[1].content as { text?: string }[])[0].text!;
		expect(first).toContain('- Subject (Mara): red hair');
		expect(first).not.toContain('pinned aspects');

		const none = (buildCleanupBody({ ...input, recipes: { lines: [], notes: [] } }, 'm').messages[1].content as { text?: string }[])[0].text!;
		expect(none).toBe((buildCleanupBody(input, 'm').messages[1].content as { text?: string }[])[0].text!);
	});

	it("tells it what the workspace is for and its rules, for a new image and a change alike", () => {
		const workspace = { description: 'Stickers for a cafe.', rules: ['White background', 'Flat colours only'] };
		for (const edit of [false, true]) {
			const body = buildCleanupBody({ ...input, edit, workspace }, 'm');
			expect(body.messages[0].content).toBe(
				[
					systemPrompt(target, edit, { description: '', rules: [] }),
					'',
					'This workspace:',
					"What it is for, in the person's words: Stickers for a cafe.",
					'Every image in it is sent with these rules after the prompt, word for word:',
					'- White background',
					'- Flat colours only',
					'Nothing you write may contradict these rules. Do not repeat them: the image request already has them.'
				].join('\n')
			);
			expect(body.messages[1]).toEqual(buildCleanupBody({ ...input, edit }, 'm').messages[1]);
		}
		const onlyRules = buildCleanupBody({ ...input, workspace: { description: '', rules: ['White background'] } }, 'm').messages[0].content;
		expect(onlyRules).not.toContain('What it is for');
		const onlyDescription = buildCleanupBody({ ...input, workspace: { description: 'Stickers.', rules: [] } }, 'm').messages[0].content;
		expect(onlyDescription).toContain("What it is for, in the person's words: Stickers.");
		expect(onlyDescription).not.toContain('sent with these rules');
	});

	it('has no workspace section when the workspace has neither a description nor rules', () => {
		const system = buildCleanupBody({ ...input, workspace: { description: ' ', rules: ['  '] } }, 'm').messages[0].content;
		expect(system).not.toContain('This workspace');
		expect(system).toMatch(/- Reply with JSON only, matching the schema\.$/);
	});

	it('leaves out seed and temperature for a model that does not list them, so it is not ruled out', () => {
		const body = buildCleanupBody(input, 'm', ['structured_outputs']);
		expect('seed' in body).toBe(false);
		expect('temperature' in body).toBe(false);
	});

	it('limits suggestions to the target model values, with "auto" for none', () => {
		const schema = buildCleanupBody(input, 'm').response_format.json_schema.schema as { properties: { suggested: { properties: Record<string, unknown> } } };
		expect(schema.properties.suggested.properties.aspect_ratio).toEqual({ type: 'string', enum: ['1:1', '16:9', 'auto'] });
	});

	it('treats "auto" in a reply as no suggestion', () => {
		const content = JSON.stringify({ prompt: 'p', references: [], suggested: { aspect_ratio: 'auto', resolution: '2K' }, questions: [] });
		expect(parseDraft(content, { ...input, refs: [] }).suggested).toEqual({ resolution: '2K' });
	});
});

describe('cacheKey', () => {
	it('is stable and changes with the inputs that matter', async () => {
		expect(await cacheKey(input, 'm')).toBe(await cacheKey(input, 'm'));
		expect(await cacheKey(input, 'm')).not.toBe(await cacheKey(input, 'other'));
		expect(await cacheKey(input, 'm')).not.toBe(await cacheKey({ ...input, idea: 'brighter' }, 'm'));
		expect(await cacheKey({ ...input, refine: { ref: 'bbb', pins: ['subject'] } }, 'm')).not.toBe(
			await cacheKey({ ...input, refine: { ref: 'bbb', pins: ['subject', 'lighting'] } }, 'm')
		);
		expect(await cacheKey(input, 'm')).not.toBe(await cacheKey({ ...input, edit: true }, 'm'));
		const recipes = { lines: [{ aspect: 'style' as const, detail: 'ink', recipe: 'Ink wash' }], notes: [] };
		expect(await cacheKey(input, 'm')).not.toBe(await cacheKey({ ...input, recipes }, 'm'));
		expect(await cacheKey(input, 'm')).toBe(await cacheKey({ ...input, recipes: { lines: [], notes: [] } }, 'm'));
		expect(await cacheKey(input, 'm')).not.toBe(await cacheKey({ ...input, workspace: { description: 'Stickers.', rules: [] } }, 'm'));
		expect(await cacheKey(input, 'm')).not.toBe(await cacheKey({ ...input, workspace: { description: '', rules: ['White background'] } }, 'm'));
		expect(await cacheKey(input, 'm')).toBe(await cacheKey({ ...input, workspace: { description: ' ', rules: [''] } }, 'm'));
		expect(await cacheKey(input, 'm')).toMatch(/^[a-f0-9]{64}$/);
	});
});
