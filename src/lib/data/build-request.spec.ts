import { describe, expect, it } from 'vitest';
import { buildRequest, composePrompt, rulesBlock, SUBJECT_FIRST, type BuildInput } from '#lib/data/build-request.ts';
import { stripReferenceLines } from '#lib/prompt.ts';
import { keepPlan } from '#lib/request-plan.ts';
import type { CatalogModel, Draft, KeepEntry, SessionRecipe } from '#lib/types.ts';

const nanoBanana: CatalogModel = {
	id: 'google/gemini-nano-banana-2.1',
	name: 'Nano Banana 2.1',
	supported_parameters: {
		resolution: { type: 'enum', values: ['1K', '2K', '4K'] },
		aspect_ratio: { type: 'enum', values: ['1:1', '3:2', '16:9'] },
		n: { type: 'range', min: 1, max: 1 },
		input_references: { type: 'range', min: 0, max: 14 }
	}
};

const flash25: CatalogModel = {
	id: 'google/gemini-2.5-flash-image',
	name: 'Nano Banana 1',
	supported_parameters: {
		aspect_ratio: { type: 'enum', values: ['1:1', '16:9'] },
		input_references: { type: 'range', min: 0, max: 3 }
	}
};

const draft: Draft = {
	prompt: 'A red fox in snow',
	references: [],
	suggested: {},
	questions: []
};

function input(over: Partial<BuildInput> = {}): BuildInput {
	return {
		model: nanoBanana,
		draft,
		refs: [],
		lead: 0,
		ui: {},
		defaults: { aspect_ratio: '1:1', resolution: '1K' },
		rules: [],
		...over
	};
}

describe('buildRequest', () => {
	it('drops parameters the model does not support and reports them', () => {
		const r = buildRequest(input({ model: flash25, ui: { resolution: '2K' } }));
		expect(r.body.resolution).toBeUndefined();
		expect(r.adjustments).toContainEqual({
			param: 'resolution',
			requested: '2K',
			used: null,
			reason: 'not supported by this model'
		});
	});

	it('does not report an unsupported parameter that only came from the defaults', () => {
		const r = buildRequest(input({ model: flash25 }));
		expect(r.adjustments).toEqual([]);
	});

	it('replaces an illegal value with the next legal one in precedence order', () => {
		const r = buildRequest(
			input({ ui: { aspect_ratio: '21:9' }, draft: { ...draft, suggested: { aspect_ratio: '16:9' } } })
		);
		expect(r.body.aspect_ratio).toBe('16:9');
		expect(r.adjustments[0]).toMatchObject({ param: 'aspect_ratio', requested: '21:9', used: '16:9' });
	});

	it('applies precedence: your choice, then suggestion, then default', () => {
		const d = { ...draft, suggested: { aspect_ratio: '3:2', resolution: '2K' } };
		expect(buildRequest(input({ draft: d, ui: { aspect_ratio: '16:9' } })).settings).toEqual({
			aspect_ratio: '16:9',
			resolution: '2K'
		});
		expect(buildRequest(input()).settings).toEqual({ aspect_ratio: '1:1', resolution: '1K' });
	});

	it('orders references by role', () => {
		const refs = ['a', 'b', 'c', 'd'].map((id) => ({ id, url: `data:${id}` }));
		const d: Draft = {
			...draft,
			references: [
				{ id: 'a', role: 'other', note: '' },
				{ id: 'b', role: 'style', note: 'brush texture' },
				{ id: 'c', role: 'subject', note: 'the fox' },
				{ id: 'd', role: 'edit-target', note: 'this photo' }
			]
		};
		const r = buildRequest(input({ refs, draft: d }));
		expect(r.usedRefIds).toEqual(['d', 'c', 'b', 'a']);
		expect(r.droppedRefIds).toEqual([]);
		expect(r.body.input_references?.map((x) => x.image_url.url)).toEqual(['data:d', 'data:c', 'data:b', 'data:a']);
		expect(r.prompt).toBe(
			'A red fox in snow\n\nImage 1 is the image to edit: this photo.\nImage 2 is the subject: the fox.\nImage 3 is the style reference: brush texture.\nImage 4 is a reference.'
		);
	});

	it('trims to the model maximum from the end of the given order, then sorts what is sent by role', () => {
		const refs = ['a', 'b', 'c', 'd', 'e'].map((id) => ({ id, url: `data:${id}` }));
		const d: Draft = {
			...draft,
			references: [
				{ id: 'a', role: 'other', note: '' },
				{ id: 'b', role: 'style', note: 'brush texture' },
				{ id: 'c', role: 'subject', note: 'the fox' },
				{ id: 'd', role: 'edit-target', note: 'this photo' },
				{ id: 'e', role: 'composition', note: '' }
			]
		};
		const r = buildRequest(input({ model: flash25, refs, draft: d }));
		expect(r.usedRefIds).toEqual(['c', 'b', 'a']);
		expect(r.droppedRefIds).toEqual(['d', 'e']);
		expect(r.body.input_references?.map((x) => x.image_url.url)).toEqual(['data:c', 'data:b', 'data:a']);
		expect(r.prompt).toBe(
			'A red fox in snow\n\nImage 1 is the subject: the fox.\nImage 2 is the style reference: brush texture.\nImage 3 is a reference.'
		);
	});

	it('keeps your order among references with the same role', () => {
		const refs = ['x', 'y'].map((id) => ({ id, url: id }));
		const r = buildRequest(input({ refs }));
		expect(r.usedRefIds).toEqual(['x', 'y']);
	});

	it('gives a byte-identical body for identical input', () => {
		const refs = [{ id: 'a', url: 'data:a' }];
		const a = JSON.stringify(buildRequest(input({ refs })).body);
		const b = JSON.stringify(buildRequest(input({ refs })).body);
		expect(a).toBe(b);
		expect(Object.keys(JSON.parse(a))).toEqual(['model', 'prompt', 'response_format', 'aspect_ratio', 'resolution', 'input_references']);
	});
});

describe('buildRequest with a Keep plan', () => {
	const refs = ['style', 'out'].map((id) => ({ id, url: id }));
	const base: Draft = {
		...draft,
		references: [
			{ id: 'style', role: 'style', note: 'grain' },
			{ id: 'out', role: 'edit-target', note: 'result #2, to be changed' }
		]
	};
	const recipe = (over: Partial<SessionRecipe> = {}): SessionRecipe => ({
		id: 'rc_mara',
		version: 3,
		name: 'Mara',
		always: [{ aspect: 'subject', detail: 'a red-haired woman in her thirties, scar over her left brow.' }],
		notes: '',
		references: [],
		...over
	});
	const inkWash = recipe({
		id: 'rc_ink',
		name: 'Ink wash',
		always: [
			{ aspect: 'style', detail: 'loose ink wash, visible brush texture' },
			{ aspect: 'colour', detail: 'muted indigo and sepia' }
		]
	});

	it('adds one block in aspect order, each line naming its recipe', () => {
		const keep: KeepEntry[] = [
			{ aspect: 'subject', from: { kind: 'recipe', id: 'rc_mara' } },
			{ aspect: 'colour', from: { kind: 'recipe', id: 'rc_ink' } },
			{ aspect: 'style', from: { kind: 'recipe', id: 'rc_ink' } }
		];
		const plan = keepPlan({ keep, recipes: [recipe(), inkWash] });
		expect(buildRequest(input({ refs, draft: base, keep: plan })).prompt).toBe(
			[
				'A red fox in snow',
				'',
				'Keep these in this image:',
				'- Subject (Mara): a red-haired woman in her thirties, scar over her left brow',
				'- Colour (Ink wash): muted indigo and sepia',
				'- Style (Ink wash): loose ink wash, visible brush texture',
				SUBJECT_FIRST,
				'Ensure these remain completely unchanged; everything else follows the description above.',
				'',
				'Image 1 is the image to edit: result #2, to be changed.',
				'Image 2 is the style reference: grain.'
			].join('\n')
		);
	});

	it('puts recipe notes after the lines, one sentence each', () => {
		const keep: KeepEntry[] = [
			{ aspect: 'subject', from: { kind: 'recipe', id: 'rc_mara' } },
			{ aspect: 'subject', from: { kind: 'recipe', id: 'rc_theo' } }
		];
		const theo = recipe({ id: 'rc_theo', name: 'Theo', always: [{ aspect: 'subject', detail: 'a tall man in a grey cap' }], notes: '  He is always\n  smiling ' });
		const plan = keepPlan({ keep, recipes: [recipe({ notes: 'Never shown barefoot.' }), theo] });
		expect(composePrompt('Two friends.', [], plan, [])).toBe(
			[
				'Two friends.',
				'',
				'Keep these in this image:',
				'- Subject (Mara): a red-haired woman in her thirties, scar over her left brow',
				'- Subject (Theo): a tall man in a grey cap',
				'Mara: Never shown barefoot.',
				'Theo: He is always smiling.',
				'Ensure these remain completely unchanged; everything else follows the description above.'
			].join('\n')
		);
	});

	it("says the subject's own colours win only when one recipe keeps the subject and another keeps colour or style", () => {
		const withLines = (keep: KeepEntry[], recipes: SessionRecipe[]) => composePrompt('A woman.', [], keepPlan({ keep, recipes }), []);
		const mara = recipe({ always: [{ aspect: 'subject', detail: 'red hair' }, { aspect: 'style', detail: 'gouache' }] });
		const own: KeepEntry[] = [
			{ aspect: 'subject', from: { kind: 'recipe', id: 'rc_mara' } },
			{ aspect: 'style', from: { kind: 'recipe', id: 'rc_mara' } }
		];
		expect(withLines(own, [mara])).not.toContain(SUBJECT_FIRST);
		const mixed: KeepEntry[] = [
			{ aspect: 'subject', from: { kind: 'recipe', id: 'rc_mara' } },
			{ aspect: 'colour', from: { kind: 'recipe', id: 'rc_ink' } }
		];
		expect(withLines(mixed, [mara, inkWash])).toContain(SUBJECT_FIRST);
	});

	it('has no Keep block without recipe lines', () => {
		expect(composePrompt('A fox.', [], keepPlan({ keep: [], recipes: [recipe()] }), [])).toBe('A fox.');
	});

	it('produces a block that stripReferenceLines removes', () => {
		const keep: KeepEntry[] = [{ aspect: 'subject', from: { kind: 'recipe', id: 'rc_mara' } }];
		const plan = keepPlan({ keep, recipes: [recipe({ notes: 'Calm.' })] });
		expect(stripReferenceLines(buildRequest(input({ refs, draft: base, keep: plan })).prompt)).toBe('A red fox in snow');
	});
});

describe("the workspace's rules", () => {
	const refs = [{ id: 'out', url: 'out' }];
	const refined: Draft = { ...draft, references: [{ id: 'out', role: 'edit-target', note: 'result #2, to be changed' }] };
	const keep = keepPlan({
		keep: [{ aspect: 'pose', from: { kind: 'recipe', id: 'rc_pose' } }],
		recipes: [{ id: 'rc_pose', version: 1, name: 'Pose', always: [{ aspect: 'pose', detail: 'arms crossed' }], notes: '', references: [] }]
	});
	const keepAndRefs = [
		'A red fox in snow',
		'',
		'Keep these in this image:',
		'- Pose (Pose): arms crossed',
		'Ensure these remain completely unchanged; everything else follows the description above.'
	];
	const imageLine = 'Image 1 is the image to edit: result #2, to be changed.';

	it('puts one line per rule after the Keep block and before the reference lines', () => {
		const prompt = buildRequest(input({ refs, draft: refined, keep, rules: ['No text or logos', '  Square crops  '] })).prompt;
		expect(prompt).toBe([...keepAndRefs, '', 'Rules for every image in this workspace:', '- No text or logos', '- Square crops', '', imageLine].join('\n'));
	});

	it('adds the rules to a first image with no Keep block or references', () => {
		expect(buildRequest(input({ rules: ['No text'] })).prompt).toBe('A red fox in snow\n\nRules for every image in this workspace:\n- No text');
	});

	it('leaves the prompt byte-identical without rules, empty ones included', () => {
		const plain = buildRequest(input({ refs, draft: refined, keep })).prompt;
		expect(plain).toBe([...keepAndRefs, '', imageLine].join('\n'));
		expect(buildRequest(input({ refs, draft: refined, keep, rules: ['', '  '] })).prompt).toBe(plain);
		expect(rulesBlock([' ', ''])).toBeNull();
	});

	it('puts a rule written over several lines on one', () => {
		expect(rulesBlock(['No text\n  anywhere'])).toBe('Rules for every image in this workspace:\n- No text anywhere');
	});

	it('is removed with the Keep block and reference lines for the alt text', () => {
		expect(stripReferenceLines(buildRequest(input({ refs, draft: refined, keep, rules: ['No text'] })).prompt)).toBe('A red fox in snow');
	});
});
