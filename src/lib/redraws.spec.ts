import { describe, expect, it } from 'vitest';
import { redraws } from '#lib/redraws.ts';
import { resultMeta } from '#lib/data/test-library.ts';
import type { SessionItem } from '#lib/types.ts';

const uid = (seq: number) => `r_${String(seq).padStart(16, '0')}`;
const marked = (kept: 'areas' | 'whole'): SessionItem['marked'] => ({ areas: [], notes: [], note: '', kept, crops: [], raw: [], rawSha256: [] });

/** Image `seq`, made from image `parent` (or starting a shot for null). */
function item(seq: number, parent: number | null, over: Partial<SessionItem> = {}): SessionItem {
	return {
		...resultMeta(`Image ${seq}`, { parentId: parent === null ? null : uid(parent) }),
		id: `outputs/2026-11/i${seq}.json`,
		uid: uid(seq),
		createdAt: '2026-11-29T10:00:00.000Z',
		files: [`outputs/2026-11/i${seq}.png`],
		sha256: ['a'.repeat(64)],
		seq,
		parentSeq: parent,
		marked: null,
		...over
	};
}

describe('redraws', () => {
	it('is 0 for the first image of a shot', () => {
		const first = item(1, null);
		expect(redraws(first, [first])).toBe(0);
	});

	it('counts each typed change since the start of the shot', () => {
		const items = [item(1, null), item(2, 1), item(3, 2), item(4, 3)];
		expect(redraws(items[3], items)).toBe(3);
		expect(redraws(items[1], items)).toBe(1);
	});

	it("doesn't count a marked change whose areas were blended in", () => {
		const items = [item(1, null), item(2, 1), item(3, 2, { marked: marked('areas') }), item(4, 3)];
		expect(redraws(items[3], items)).toBe(2);
		expect(redraws(items[2], items)).toBe(1);
	});

	it("counts a marked change that kept the model's whole image", () => {
		const items = [item(1, null), item(2, 1, { marked: marked('whole') })];
		expect(redraws(items[1], items)).toBe(1);
	});

	it('starts again from an imported image', () => {
		const items = [item(1, null, { imported: { name: 'photo.jpg' } }), item(2, 1), item(3, 2)];
		expect(redraws(items[0], items)).toBe(0);
		expect(redraws(items[2], items)).toBe(2);
	});

	it('follows the branch of an older image worked on again', () => {
		// #4 was made from #2 after going back to it, so #3 isn't on its way back.
		const items = [item(1, null), item(2, 1), item(3, 2), item(4, 2)];
		expect(redraws(items[3], items)).toBe(2);
	});

	it('stops at a parent that is no longer in the session', () => {
		const items = [item(3, 2), item(4, 3)];
		expect(redraws(items[1], items)).toBe(2);
	});

	it('counts each image once if the parents loop', () => {
		const a = item(1, 2);
		const b = item(2, 1);
		expect(redraws(a, [a, b])).toBe(2);
	});
});
