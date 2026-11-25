import { describe, expect, it } from 'vitest';
import { candidates, hasRecipeLines, keepPlan, sendOrder, type CandidatesInput } from '#lib/request-plan.ts';
import type { Ref, RefRole, SessionRecipe } from '#lib/types.ts';

const ref = (id: string, role: RefRole = 'other', note = ''): Ref => ({ id, path: `refs/${id}.png`, label: `${id}-label`, role, note });
const recipe = (over: Partial<SessionRecipe> = {}): SessionRecipe => ({
	id: 'rc_mara',
	version: 1,
	name: 'Mara',
	always: [{ aspect: 'subject', detail: 'red hair, green coat' }],
	notes: '',
	references: [ref('mara-face', 'subject')],
	keepFromImage: [],
	on: true,
	...over
});
const input = (over: Partial<CandidatesInput> = {}): CandidatesInput => ({
	working: null,
	keep: [],
	recipes: [],
	board: [],
	refsOff: [],
	...over
});

describe('candidates', () => {
	it('lists the working image, then recipe references in recipe order, then the board in board order', () => {
		const theo = recipe({ id: 'rc_theo', name: 'Theo', references: [ref('theo-1', 'subject'), ref('theo-2', 'style')] });
		const list = candidates(input({ working: { ref: 'out', seq: 4 }, recipes: [recipe(), theo], board: [ref('b1'), ref('b2', 'style')] }));
		expect(list.map((c) => c.id)).toEqual(['out', 'mara-face', 'theo-1', 'theo-2', 'b1', 'b2']);
		expect(list.map((c) => c.source)).toEqual(['working', { recipe: 'rc_mara' }, { recipe: 'rc_theo' }, { recipe: 'rc_theo' }, 'board', 'board']);
		expect(list[1]).toEqual({ id: 'mara-face', label: 'mara-face-label', role: 'subject', note: '', source: { recipe: 'rc_mara' } });
	});

	it('gives the working image the role applyRefine gives it', () => {
		const subject = candidates(input({ working: { ref: 'out', seq: 4 }, keep: [{ aspect: 'subject', from: { kind: 'image' } }] }));
		expect(subject[0]).toEqual({ id: 'out', label: '', role: 'subject', note: 'result #4; keep only what the Keep lines list', source: 'working' });
		const none = candidates(input({ working: { ref: 'out', seq: 4 }, keep: [{ aspect: 'subject', from: { kind: 'recipe', id: 'rc_mara' } }] }));
		expect(none[0]).toMatchObject({ role: 'subject', note: 'result #4, for reference' });
		const layout = candidates(
			input({
				working: { ref: 'out', seq: 4 },
				keep: (['composition', 'camera', 'setting'] as const).map((aspect) => ({ aspect, from: { kind: 'image' as const } }))
			})
		);
		expect(layout[0]).toMatchObject({ role: 'edit-target', note: 'result #4, to be changed' });
	});

	it('makes no other reference the image to edit unless the working image is edited in place', () => {
		const board = [ref('b1', 'edit-target')];
		expect(candidates(input({ working: { ref: 'out', seq: 1 }, board }))[1].role).toBe('subject');
		expect(candidates(input({ board }))[0].role).toBe('edit-target');
	});

	it('leaves out recipes that are off', () => {
		const list = candidates(input({ recipes: [recipe({ on: false })], board: [ref('b1')] }));
		expect(list.map((c) => c.id)).toEqual(['b1']);
	});

	it('leaves out board and recipe references in refsOff, but never the working image', () => {
		const list = candidates(input({ working: { ref: 'out', seq: 1 }, recipes: [recipe()], board: [ref('b1'), ref('b2')], refsOff: ['out', 'mara-face', 'b1'] }));
		expect(list.map((c) => c.id)).toEqual(['out', 'b2']);
	});

	it('drops duplicates, keeping the first occurrence', () => {
		const theo = recipe({ id: 'rc_theo', references: [ref('shared', 'style')] });
		const list = candidates(
			input({ working: { ref: 'out', seq: 1 }, recipes: [recipe({ references: [ref('shared', 'subject')] }), theo], board: [ref('out'), ref('shared'), ref('b1')] })
		);
		expect(list.map((c) => [c.id, c.source])).toEqual([
			['out', 'working'],
			['shared', { recipe: 'rc_mara' }],
			['b1', 'board']
		]);
	});
});

describe('sendOrder', () => {
	const list = [
		{ id: 'out', role: 'subject' as RefRole },
		{ id: 'r1', role: 'subject' as RefRole },
		{ id: 'r2', role: 'style' as RefRole },
		{ id: 'b1', role: 'other' as RefRole },
		{ id: 'b2', role: 'edit-target' as RefRole },
		{ id: 'b3', role: 'composition' as RefRole }
	];

	it('sends everything sorted by role when under the limit, numbering badges in request order', () => {
		const { sent, dropped } = sendOrder(list, 14);
		expect(sent.map((s) => [s.id, s.badge])).toEqual([
			['b2', 1],
			['out', 2],
			['r1', 3],
			['r2', 4],
			['b3', 5],
			['b1', 6]
		]);
		expect(dropped).toEqual([]);
	});

	it('cuts from the end of the fixed order first, then sorts what is sent', () => {
		const { sent, dropped } = sendOrder(list, 4);
		expect(sent.map((s) => [s.id, s.badge])).toEqual([
			['out', 1],
			['r1', 2],
			['r2', 3],
			['b1', 4]
		]);
		expect(dropped.map((d) => d.id)).toEqual(['b2', 'b3']);
	});

	it('keeps the given order within a role', () => {
		expect(sendOrder([{ id: 'x', role: 'other' }, { id: 'y', role: 'other' }], 14).sent.map((s) => s.id)).toEqual(['x', 'y']);
	});

	it('drops everything for a model that takes no references', () => {
		const { sent, dropped } = sendOrder(list, 0);
		expect(sent).toEqual([]);
		expect(dropped).toEqual(list);
	});

	it('works on candidates and keeps their fields', () => {
		const c = candidates(input({ working: { ref: 'out', seq: 2 }, board: [ref('b1', 'edit-target')] }));
		const { sent } = sendOrder(c, 14);
		expect(sent).toEqual([
			{ ...c[0], badge: 1 },
			{ ...c[1], badge: 2 }
		]);
	});
});

describe('keepPlan', () => {
	const ink = recipe({
		id: 'rc_ink',
		name: 'Ink wash',
		always: [
			{ aspect: 'style', detail: 'loose ink wash' },
			{ aspect: 'colour', detail: 'indigo and sepia' }
		],
		notes: 'Sparse linework.'
	});

	it('lists lines in aspect order, each knowing its source', () => {
		const plan = keepPlan({
			working: 'out',
			keep: [
				{ aspect: 'subject', from: { kind: 'recipe', id: 'rc_mara' } },
				{ aspect: 'lighting', from: { kind: 'image' } },
				{ aspect: 'style', from: { kind: 'recipe', id: 'rc_ink' } },
				{ aspect: 'colour', from: { kind: 'recipe', id: 'rc_ink' } }
			],
			described: [{ aspect: 'lighting', detail: 'window light' }],
			recipes: [recipe(), ink]
		});
		expect(plan).toEqual({
			ref: 'out',
			lines: [
				{ aspect: 'subject', detail: 'red hair, green coat', from: { kind: 'recipe', id: 'rc_mara', name: 'Mara' } },
				{ aspect: 'lighting', detail: 'window light', from: { kind: 'image' } },
				{ aspect: 'colour', detail: 'indigo and sepia', from: { kind: 'recipe', id: 'rc_ink', name: 'Ink wash' } },
				{ aspect: 'style', detail: 'loose ink wash', from: { kind: 'recipe', id: 'rc_ink', name: 'Ink wash' } }
			],
			notes: [{ recipe: 'rc_ink', name: 'Ink wash', text: 'Sparse linework.' }]
		});
		expect(hasRecipeLines(plan)).toBe(true);
	});

	it('gives an undescribed image aspect an empty detail, and has no recipe lines with only image entries', () => {
		const plan = keepPlan({ working: 'out', keep: [{ aspect: 'pose', from: { kind: 'image' } }], described: [], recipes: [] });
		expect(plan.lines).toEqual([{ aspect: 'pose', detail: '', from: { kind: 'image' } }]);
		expect(hasRecipeLines(plan)).toBe(false);
	});

	it('leaves out image lines with no working image, recipes that are off or missing, and empty Always lines', () => {
		const plan = keepPlan({
			working: null,
			keep: [
				{ aspect: 'subject', from: { kind: 'recipe', id: 'rc_mara' } },
				{ aspect: 'pose', from: { kind: 'image' } },
				{ aspect: 'style', from: { kind: 'recipe', id: 'rc_ink' } },
				{ aspect: 'text', from: { kind: 'recipe', id: 'rc_gone' } }
			],
			described: [],
			recipes: [recipe({ always: [{ aspect: 'subject', detail: '  ' }], notes: 'Calm.' }), { ...ink, on: false }]
		});
		expect(plan).toEqual({ ref: null, lines: [], notes: [] });
	});

	it('sends notes only for recipes with a line, in recipe order', () => {
		const plan = keepPlan({
			working: null,
			keep: [
				{ aspect: 'subject', from: { kind: 'recipe', id: 'rc_theo' } },
				{ aspect: 'subject', from: { kind: 'recipe', id: 'rc_mara' } }
			],
			described: [],
			recipes: [recipe({ notes: 'Calm.' }), ink, recipe({ id: 'rc_theo', name: 'Theo', notes: 'Tall.' })]
		});
		expect(plan.lines.map((l) => l.from.kind === 'recipe' && l.from.name)).toEqual(['Theo', 'Mara']);
		expect(plan.notes.map((n) => n.name)).toEqual(['Mara', 'Theo']);
	});
});
