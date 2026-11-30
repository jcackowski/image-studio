import { describe, expect, it } from 'vitest';
import { candidates, keepPlan, sendOrder, type CandidatesInput } from '#lib/request-plan.ts';
import type { Ref, RefRole, SessionRecipe } from '#lib/types.ts';

const ref = (id: string, role: RefRole = 'other', note = ''): Ref => ({ id, path: `refs/${id}.png`, label: `${id}-label`, role, note });
const recipe = (over: Partial<SessionRecipe> = {}): SessionRecipe => ({
	id: 'rc_mara',
	version: 1,
	name: 'Mara',
	always: [{ aspect: 'subject', detail: 'red hair, green coat' }],
	notes: '',
	references: [ref('mara-face', 'subject')],
	...over
});
const input = (over: Partial<CandidatesInput> = {}): CandidatesInput => ({
	working: null,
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

	it('makes the working image the image to edit, and leaves other references their roles', () => {
		const list = candidates(input({ working: { ref: 'out', seq: 4 }, board: [ref('b1', 'edit-target')] }));
		expect(list[0]).toEqual({ id: 'out', label: '', role: 'edit-target', note: 'result #4, to be changed', source: 'working' });
		expect(list[1].role).toBe('edit-target');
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
		const { sent, dropped } = sendOrder(list, 14, 0);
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
		const { sent, dropped } = sendOrder(list, 4, 0);
		expect(sent.map((s) => [s.id, s.badge])).toEqual([
			['out', 1],
			['r1', 2],
			['r2', 3],
			['b1', 4]
		]);
		expect(dropped.map((d) => d.id)).toEqual(['b2', 'b3']);
	});

	it('keeps the given order within a role', () => {
		expect(sendOrder([{ id: 'x', role: 'other' }, { id: 'y', role: 'other' }], 14, 0).sent.map((s) => s.id)).toEqual(['x', 'y']);
	});

	it('keeps the lead first and in its order, sorting and cutting only the rest', () => {
		const lead = [
			{ id: 'img', role: 'edit-target' as RefRole },
			{ id: 'guide', role: 'other' as RefRole }
		];
		const all = [...lead, { id: 's', role: 'style' as RefRole }, { id: 'x', role: 'subject' as RefRole }, { id: 'y', role: 'other' as RefRole }];
		expect(sendOrder(all, 14, 2).sent.map((s) => [s.id, s.badge])).toEqual([
			['img', 1],
			['guide', 2],
			['x', 3],
			['s', 4],
			['y', 5]
		]);
		const cut = sendOrder(all, 3, 2);
		expect(cut.sent.map((s) => s.id)).toEqual(['img', 'guide', 's']);
		expect(cut.dropped.map((d) => d.id)).toEqual(['x', 'y']);
		const tight = sendOrder(all, 1, 2);
		expect(tight.sent.map((s) => s.id)).toEqual(['img']);
		expect(tight.dropped.map((d) => d.id)).toEqual(['guide', 's', 'x', 'y']);
	});

	it('drops everything for a model that takes no references', () => {
		const { sent, dropped } = sendOrder(list, 0, 0);
		expect(sent).toEqual([]);
		expect(dropped).toEqual(list);
	});

	it('works on candidates and keeps their fields', () => {
		const c = candidates(input({ working: { ref: 'out', seq: 2 }, board: [ref('b1', 'edit-target')] }));
		const { sent } = sendOrder(c, 14, 0);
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

	it('lists lines in aspect order, each knowing its recipe', () => {
		const plan = keepPlan({
			keep: [
				{ aspect: 'subject', from: { kind: 'recipe', id: 'rc_mara' } },
				{ aspect: 'style', from: { kind: 'recipe', id: 'rc_ink' } },
				{ aspect: 'colour', from: { kind: 'recipe', id: 'rc_ink' } }
			],
			recipes: [recipe(), ink]
		});
		expect(plan).toEqual({
			lines: [
				{ aspect: 'subject', detail: 'red hair, green coat', from: { kind: 'recipe', id: 'rc_mara', name: 'Mara' } },
				{ aspect: 'colour', detail: 'indigo and sepia', from: { kind: 'recipe', id: 'rc_ink', name: 'Ink wash' } },
				{ aspect: 'style', detail: 'loose ink wash', from: { kind: 'recipe', id: 'rc_ink', name: 'Ink wash' } }
			],
			notes: [{ recipe: 'rc_ink', name: 'Ink wash', text: 'Sparse linework.' }]
		});
	});

	it('leaves out entries from the image (old messages), missing recipes, and empty Always lines', () => {
		const plan = keepPlan({
			keep: [
				{ aspect: 'subject', from: { kind: 'recipe', id: 'rc_mara' } },
				{ aspect: 'pose', from: { kind: 'image' } },
				{ aspect: 'style', from: { kind: 'recipe', id: 'rc_ink' } },
				{ aspect: 'text', from: { kind: 'recipe', id: 'rc_gone' } }
			],
			recipes: [recipe({ always: [{ aspect: 'subject', detail: '  ' }], notes: 'Calm.' })]
		});
		expect(plan).toEqual({ lines: [], notes: [] });
	});

	it('sends notes only for recipes with a line, in recipe order', () => {
		const plan = keepPlan({
			keep: [
				{ aspect: 'subject', from: { kind: 'recipe', id: 'rc_theo' } },
				{ aspect: 'subject', from: { kind: 'recipe', id: 'rc_mara' } }
			],
			recipes: [recipe({ notes: 'Calm.' }), ink, recipe({ id: 'rc_theo', name: 'Theo', notes: 'Tall.' })]
		});
		expect(plan.lines.map((l) => l.from.name)).toEqual(['Theo', 'Mara']);
		expect(plan.notes.map((n) => n.name)).toEqual(['Mara', 'Theo']);
	});
});
