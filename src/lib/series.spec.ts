import { describe, expect, it } from 'vitest';
import { computeSeries, shotGroups, shotOpen } from '#lib/series.ts';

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


describe('shotGroups', () => {
	const img = (uid: string, shot: string, minute: number) => ({ uid, shot, createdAt: `2026-11-25T10:${String(minute).padStart(2, '0')}:00.000Z` });
	const items = [img('a', 'sh_1', 1), img('b', 'sh_1', 2), img('c', 'sh_2', 3), img('d', 'sh_1', 4), img('e', 'sh_3', 5)];
	const shape = (current: string | null) => shotGroups(items, current).map((g) => [g.number, g.items.map((i) => i.uid).join(''), g.current]);

	it('numbers shots by their first image and lists each newest first', () => {
		expect(shape(null)).toEqual([
			[3, 'e', false],
			[1, 'dba', false],
			[2, 'c', false]
		]);
	});

	it('puts the shot with the working image first', () => {
		expect(shape('c')).toEqual([
			[2, 'c', true],
			[3, 'e', false],
			[1, 'dba', false]
		]);
	});
});

describe('shotOpen', () => {
	const group = (current: boolean) => ({ shot: 'sh_1', number: 1, items: [{ uid: 'a' }, { uid: 'b' }], current });

	it('is open for the shot with the working image or the shown one', () => {
		expect(shotOpen(group(true), 'x', undefined)).toBe(true);
		expect(shotOpen(group(false), 'b', undefined)).toBe(true);
	});

	it('is closed for other shots, and when nothing is shown', () => {
		expect(shotOpen(group(false), 'x', undefined)).toBe(false);
		expect(shotOpen(group(false), null, undefined)).toBe(false);
	});

	it("follows the user's choice whatever it holds", () => {
		expect(shotOpen(group(false), 'x', true)).toBe(true);
		expect(shotOpen(group(true), 'a', false)).toBe(false);
	});
});
