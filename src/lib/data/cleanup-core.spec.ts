import { describe, expect, it } from 'vitest';
import { CLEANUP_MAX_ROUNDS } from '#lib/config.ts';
import { buildCleanupBody, cacheKey, parseReply, systemPrompt, type CleanupInput } from '#lib/data/cleanup-core.ts';
import type { CatalogModel, CleanupRound } from '#lib/types.ts';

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

const marked: CleanupInput = { ...input, idea: '', marks: { notes: ['Make it blue', 'Remove this'], groups: [[1], [2]] } };

const question = { marks: [1], question: 'Which blue?', options: [{ label: 'Navy', detail: 'A dark blue.' }, { label: 'Sky', detail: 'A pale blue.' }], default: 1 };
const reply = (over: Record<string, unknown> = {}) =>
	JSON.stringify({ goal: 'g', conflicts: [], open: [], questions: [], prompt: 'p', title: '', suggested: { aspect_ratio: 'auto', resolution: 'auto' }, ...over });
const round = (over: Partial<CleanupRound> = {}): CleanupRound => ({
	reply: { goal: 'g', conflicts: [], open: ['shade'], questions: [question], prompt: '', notes: ['a', 'b'], suggested: {} },
	answers: [{ choice: 0 }],
	...over
});

type Part = { type: string; text?: string; cache_control?: unknown };
/** The text of the first user message. */
const asked = (i: CleanupInput) => (buildCleanupBody(i, 'm').messages[1].content as Part[]).at(-1)!.text!;

describe('the request', () => {
	it('keeps image numbers out of the questions, for every kind of message', () => {
		for (const i of [input, { ...input, edit: true }, marked]) expect(systemPrompt(i)).toContain('The person does not see image numbers.');
	});

	it('leaves room for models that think at length', () => {
		expect(buildCleanupBody(marked, 'm').max_tokens).toBe(8000);
	});
});

describe('parseReply', () => {
	it('keeps a tidied prompt and title, and only suggestions the image model accepts', () => {
		const r = parseReply(reply({ prompt: ' A fox. ', title: ' "Red fox asleep in snow." ', suggested: { aspect_ratio: '4:3', resolution: '2K' } }), input);
		expect(r).toMatchObject({ prompt: 'A fox.', title: 'Red fox asleep in snow', suggested: { resolution: '2K' }, notes: [], questions: [] });
		expect('title' in parseReply(reply(), input)).toBe(false);
	});

	it('accepts a fenced JSON reply, and throws without a prompt', () => {
		expect(parseReply('```json\n' + reply() + '\n```', input).prompt).toBe('p');
		expect(() => parseReply(reply({ prompt: '' }), input)).toThrow();
		expect(() => parseReply('not json', input)).toThrow();
	});

	it('needs one note for each marked area', () => {
		expect(parseReply(reply({ notes: [' one ', 'two'] }), marked)).toMatchObject({ notes: ['one', 'two'], prompt: '', suggested: {} });
		expect(() => parseReply(reply({ notes: ['one'] }), marked)).toThrow();
		expect(() => parseReply(reply({ notes: ['one', ' '] }), marked)).toThrow();
		expect(() => parseReply(reply({ notes: undefined }), marked)).toThrow();
	});

	it('drops questions that cannot be asked, and repairs a default or area out of range', () => {
		const bad = [{ ...question, question: '' }, { ...question, options: [question.options[0]] }, null];
		const r = parseReply(reply({ notes: ['a', 'b'], questions: [...bad, { ...question, marks: [2, 2, 7], default: 9 }] }), marked);
		expect(r.questions).toEqual([{ ...question, marks: [2], default: 0 }]);
	});

	it('asks at most three questions, and lists nothing as open once it asks nothing', () => {
		expect(parseReply(reply({ open: ['a'], questions: [question, question, question, question] }), input).questions).toHaveLength(3);
		expect(parseReply(reply({ open: ['a'] }), input).open).toEqual([]);
	});

	it('asks nothing more when told to finish, or after the last round', () => {
		const asks = reply({ questions: [question], open: ['a'] });
		expect(parseReply(asks, { ...input, finish: true }).questions).toEqual([]);
		const rounds = Array.from({ length: CLEANUP_MAX_ROUNDS - 1 }, () => round());
		expect(parseReply(asks, { ...input, rounds }).questions).toEqual([]);
		expect(parseReply(asks, { ...input, rounds: rounds.slice(1) }).questions).toHaveLength(1);
	});
});

describe('buildCleanupBody', () => {
	it('sends the images, then the request, with deterministic settings', () => {
		const body = buildCleanupBody(input, 'm', ['temperature', 'seed', 'structured_outputs']);
		expect(body.temperature).toBe(0);
		expect(body.seed).toBe(7);
		expect(body.provider).toEqual({ require_parameters: true });
		expect((body.messages[1].content as Part[]).map((c) => c.type)).toEqual(['image_url', 'image_url', 'text']);
	});

	it('says what each kind of message is and asks for that rewrite', () => {
		expect(systemPrompt(input)).toContain('The person wants a new image.');
		expect(asked(input).startsWith('Idea:\nfox in snow')).toBe(true);
		expect(systemPrompt({ ...input, edit: true })).toContain('Image 1 is that image.');
		expect(asked({ ...input, edit: true }).startsWith('Requested change to image 1:\nfox in snow')).toBe(true);
		expect(Object.keys(buildCleanupBody(input, 'm').response_format.json_schema.schema.properties)).toContain('prompt');
	});

	it('reads marked changes together, and asks for one note each', () => {
		const text = asked(marked);
		expect(text).toContain('1 (red outline): Make it blue\n2 (blue outline): Remove this');
		expect(text).toContain('2 separate requests: area 1; area 2.');
		expect(asked({ ...marked, marks: { ...marked.marks!, groups: [[1, 2]] } })).not.toContain('separate requests');
		const keys = Object.keys(buildCleanupBody(marked, 'm').response_format.json_schema.schema.properties);
		expect(keys).toContain('notes');
		expect(keys).not.toContain('prompt');
	});

	it('asks for short rewrites of changes, but not of a new image', () => {
		expect(systemPrompt(marked)).toContain('Keep it short');
		expect(systemPrompt({ ...input, edit: true })).toContain('Keep it short');
		expect(systemPrompt(input)).not.toContain('Keep it short');
	});

	it('picks a moment from a story, and questions text with nothing to picture, only for a new image', () => {
		for (const rule of ['One image shows one moment.', 'does not describe anything to picture', 'describe only the chosen moment']) {
			expect(systemPrompt(input)).toContain(rule);
			expect(systemPrompt({ ...input, edit: true })).not.toContain(rule);
			expect(systemPrompt(marked)).not.toContain(rule);
		}
	});

	it('carries on the conversation with each reply and its answers', () => {
		const messages = buildCleanupBody({ ...marked, rounds: [round()] }, 'm').messages;
		expect(messages.map((m) => m.role)).toEqual(['system', 'user', 'assistant', 'user']);
		expect(JSON.parse(messages[2].content as string)).toMatchObject({ questions: [question], notes: ['a', 'b'] });
		expect((messages[3].content as Part[] | string)).toBe('Q: Which blue?\nA: Navy: A dark blue.');
		const other = buildCleanupBody({ ...marked, rounds: [round({ answers: [] })] }, 'm').messages;
		expect(other[3].content).toBe('Q: Which blue?\nA: Sky: A pale blue.');
	});

	it('tells the model to finish when asked to, and on the last round', () => {
		expect(asked({ ...input, finish: true })).toContain('Ask nothing more.');
		expect(asked(input)).not.toContain('Ask nothing more.');
		const rounds = Array.from({ length: CLEANUP_MAX_ROUNDS - 1 }, () => round());
		expect(buildCleanupBody({ ...marked, rounds }, 'm').messages.at(-1)!.content).toContain('Ask nothing more.');
		expect(buildCleanupBody({ ...marked, rounds: rounds.slice(1) }, 'm').messages.at(-1)!.content).not.toContain('Ask nothing more.');
	});

	it('marks the first message for the prompt cache on Anthropic models only', () => {
		const last = (model: string) => (buildCleanupBody(input, model).messages[1].content as Part[]).at(-1)!;
		expect(last('anthropic/claude-sonnet-5.6').cache_control).toEqual({ type: 'ephemeral' });
		expect('cache_control' in last('openai/gpt-6-luna')).toBe(false);
	});

	it('tells it the recipe lines, which it must not contradict', () => {
		const recipes = {
			lines: [
				{ aspect: 'subject' as const, detail: 'red hair, scar over the left brow.', recipe: 'Mara' },
				{ aspect: 'style' as const, detail: 'loose ink wash', recipe: 'Ink wash' }
			],
			notes: [{ recipe: 'Ink wash', text: 'Leave the paper showing' }]
		};
		const body = buildCleanupBody({ ...input, edit: true, recipes }, 'm');
		const text = (body.messages[1].content as Part[]).at(-1)!.text!;
		expect(text).toContain(
			[
				'These aspects are set by recipes: subject, style. The image request adds these lines after your prompt, word for word:',
				'- Subject (Mara): red hair, scar over the left brow',
				'- Style (Ink wash): loose ink wash',
				'Ink wash: Leave the paper showing.',
				'- Do not contradict these lines anywhere in the prompt, and do not repeat them: describe only what the idea adds.'
			].join('\n')
		);
		expect(text).not.toContain('pinned');

		const first = asked({ ...input, recipes });
		expect(first).toContain('- Subject (Mara): red hair');

		const none = asked({ ...input, recipes: { lines: [], notes: [] } });
		expect(none).toBe(asked(input));
	});

	it("tells it what the workspace is for and its rules, for a new image and a change alike", () => {
		const workspace = { description: 'Stickers for a cafe.', rules: ['White background', 'Flat colours only'] };
		for (const edit of [false, true]) {
			const body = buildCleanupBody({ ...input, edit, workspace }, 'm');
			expect(body.messages[0].content).toBe(
				[
					systemPrompt({ ...input, edit }),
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
		expect(parseReply(reply({ suggested: { aspect_ratio: 'auto', resolution: '2K' } }), input).suggested).toEqual({ resolution: '2K' });
	});
});

describe('cacheKey', () => {
	it('is stable and changes with the inputs that matter', async () => {
		expect(await cacheKey(input, 'm')).toBe(await cacheKey(input, 'm'));
		expect(await cacheKey(input, 'm')).not.toBe(await cacheKey(input, 'other'));
		expect(await cacheKey(input, 'm')).not.toBe(await cacheKey({ ...input, idea: 'brighter' }, 'm'));
		expect(await cacheKey(input, 'm')).not.toBe(await cacheKey({ ...input, edit: true }, 'm'));
		const recipes = { lines: [{ aspect: 'style' as const, detail: 'ink', recipe: 'Ink wash' }], notes: [] };
		expect(await cacheKey(input, 'm')).not.toBe(await cacheKey({ ...input, recipes }, 'm'));
		expect(await cacheKey(input, 'm')).toBe(await cacheKey({ ...input, recipes: { lines: [], notes: [] } }, 'm'));
		expect(await cacheKey(input, 'm')).not.toBe(await cacheKey({ ...input, workspace: { description: 'Stickers.', rules: [] } }, 'm'));
		expect(await cacheKey(input, 'm')).not.toBe(await cacheKey({ ...input, workspace: { description: '', rules: ['White background'] } }, 'm'));
		expect(await cacheKey(input, 'm')).toBe(await cacheKey({ ...input, workspace: { description: ' ', rules: [''] } }, 'm'));
		expect(await cacheKey(marked, 'm')).not.toBe(await cacheKey({ ...marked, marks: { notes: ['Make it red', 'Remove this'], groups: [[1], [2]] } }, 'm'));
		expect(await cacheKey(marked, 'm')).not.toBe(await cacheKey({ ...marked, rounds: [round()] }, 'm'));
		expect(await cacheKey({ ...marked, rounds: [round()] }, 'm')).not.toBe(await cacheKey({ ...marked, rounds: [round({ answers: [{ choice: 1 }] })] }, 'm'));
		expect(await cacheKey(input, 'm')).not.toBe(await cacheKey({ ...input, finish: true }, 'm'));
		expect(await cacheKey(input, 'm')).toMatch(/^[a-f0-9]{64}$/);
	});
});
