import { describe, expect, it } from 'vitest';
import { nearestAspect, ratioOf, thumbAspect } from '#lib/aspect.ts';

describe('ratioOf', () => {
	it('reads W:H and nothing else', () => {
		expect(ratioOf('16:9')).toBeCloseTo(16 / 9);
		expect(ratioOf('auto')).toBeNull();
		expect(ratioOf('0:1')).toBeNull();
	});
});

describe('thumbAspect', () => {
	it("keeps a landscape image's shape", () => {
		expect(thumbAspect('16:9')).toBeCloseTo(16 / 9);
	});

	it('is a square for square and portrait images, and when the shape is not known', () => {
		for (const aspect of ['1:1', '9:16', 'auto', undefined]) expect(thumbAspect(aspect)).toBe(1);
	});
});

describe('nearestAspect', () => {
	const values = ['auto', '1:1', '3:2', '4:3', '16:9', '9:16', '21:9'];

	it("picks the ratio closest to the image's shape", () => {
		expect(nearestAspect(4032, 3024, values)).toBe('4:3');
		expect(nearestAspect(1920, 1080, values)).toBe('16:9');
		expect(nearestAspect(1080, 1920, values)).toBe('9:16');
		expect(nearestAspect(1000, 1010, values)).toBe('1:1');
	});

	it('is null when the model has no ratios', () => {
		expect(nearestAspect(100, 100, [])).toBeNull();
		expect(nearestAspect(100, 100, ['auto'])).toBeNull();
	});
});
