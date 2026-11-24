import { describe, expect, it } from 'vitest';
import { computeSeries, resultKey, seriesInput } from '#lib/series.ts';

const item = (id: string, parentId: string | null, minute: number) => ({
	id,
	parentId,
	createdAt: `2026-11-23T10:${String(minute).padStart(2, '0')}:00.000Z`
});

describe('computeSeries', () => {
	it('numbers a series oldest first and links each result to its parent', () => {
		const s = computeSeries([item('c', 'b', 3), item('a', null, 1), item('b', 'a', 2)]);
		expect(s.get('a')).toEqual({ rootId: 'a', seq: 1, parentSeq: null, seriesSize: 3 });
		expect(s.get('b')).toEqual({ rootId: 'a', seq: 2, parentSeq: 1, seriesSize: 3 });
		expect(s.get('c')).toEqual({ rootId: 'a', seq: 3, parentSeq: 2, seriesSize: 3 });
	});

	it('keeps branches in the same series', () => {
		const s = computeSeries([item('a', null, 1), item('b', 'a', 2), item('c', 'a', 3)]);
		expect(s.get('c')).toMatchObject({ rootId: 'a', seq: 3, parentSeq: 1, seriesSize: 3 });
	});

	it('starts a new series when the parent is gone', () => {
		const s = computeSeries([item('b', 'trashed', 2), item('x', null, 1)]);
		expect(s.get('b')).toEqual({ rootId: 'b', seq: 1, parentSeq: null, seriesSize: 1 });
		expect(s.get('x')).toMatchObject({ seriesSize: 1 });
	});

	it('survives a parent loop without hanging', () => {
		const s = computeSeries([item('a', 'b', 1), item('b', 'a', 2)]);
		expect(s.get('a')?.seriesSize).toBe(2);
	});

	it('puts a chain that runs into a loop in the same series as the loop', () => {
		const s = computeSeries([item('0tail', 'b', 1), item('b', 'c', 2), item('c', 'b', 3)]);
		expect(new Set(['0tail', 'b', 'c'].map((id) => s.get(id)?.rootId))).toEqual(new Set(['b']));
	});
});

describe('resultKey and seriesInput', () => {
	it('uses the uid, or the path for an older record', () => {
		expect(resultKey({ id: 'outputs/2026-11/a.json', uid: 'r_1' })).toBe('r_1');
		expect(resultKey({ id: 'outputs/2026-11/a.json' })).toBe('outputs/2026-11/a.json');
	});

	it('resolves a link to a path even when that result has a uid', () => {
		const input = seriesInput([
			{ id: 'outputs/a.json', uid: 'r_a', parentId: null, createdAt: '2026-11-23T10:01:00.000Z' },
			{ id: 'outputs/b.json', uid: 'r_b', parentId: 'outputs/a.json', createdAt: '2026-11-23T10:02:00.000Z' },
			{ id: 'outputs/c.json', parentId: 'r_b', createdAt: '2026-11-23T10:03:00.000Z' }
		]);
		expect(input.map((i) => [i.id, i.parentId])).toEqual([
			['r_a', null],
			['r_b', 'r_a'],
			['outputs/c.json', 'r_b']
		]);
		expect(computeSeries(input).get('outputs/c.json')).toEqual({ rootId: 'r_a', seq: 3, parentSeq: 2, seriesSize: 3 });
	});
});
