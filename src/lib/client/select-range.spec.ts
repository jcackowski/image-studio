import { describe, expect, it } from 'vitest';
import { rangeTo } from '#lib/client/select-range.ts';

describe('rangeTo', () => {
	const order = ['a', 'b', 'c', 'd'];
	it('covers both ends, in either direction', () => {
		expect(rangeTo(order, 'b', 'd')).toEqual(['b', 'c', 'd']);
		expect(rangeTo(order, 'd', 'b')).toEqual(['b', 'c', 'd']);
		expect(rangeTo(order, 'c', 'c')).toEqual(['c']);
	});
	it('is the one clicked when there is no start in view', () => {
		expect(rangeTo(order, null, 'c')).toEqual(['c']);
		expect(rangeTo(order, 'gone', 'c')).toEqual(['c']);
	});
});
