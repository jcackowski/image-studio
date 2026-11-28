import { describe, expect, it } from 'vitest';
import { clampScale, fitSize, imagePoint, MAX_SCALE, MIN_SCALE, scrollFor } from '#lib/zoom.ts';

describe('fitSize', () => {
	it('fits a tall image by its height and a wide one by its width', () => {
		expect(fitSize({ w: 400, h: 600 }, 2 / 3)).toEqual({ w: 400, h: 600 });
		expect(fitSize({ w: 400, h: 400 }, 2 / 3)).toEqual({ w: 266, h: 399 });
		expect(fitSize({ w: 400, h: 400 }, 2)).toEqual({ w: 400, h: 200 });
	});

	it('is empty before the viewport or the image is measured', () => {
		expect(fitSize({ w: 0, h: 300 }, 1)).toEqual({ w: 0, h: 0 });
		expect(fitSize({ w: 300, h: 300 }, Number.NaN)).toEqual({ w: 0, h: 0 });
	});
});

describe('clampScale', () => {
	it(`keeps the scale between ${MIN_SCALE} and ${MAX_SCALE}`, () => {
		expect(clampScale(0.5)).toBe(MIN_SCALE);
		expect(clampScale(2)).toBe(2);
		expect(clampScale(9)).toBe(MAX_SCALE);
	});
});

describe('zooming around a point', () => {
	const view = { w: 400, h: 400 };
	const fit = { w: 400, h: 200 };

	it('finds the image point under the focal point while the image is centred', () => {
		// At scale 1 the 200-high image starts 100 down.
		expect(imagePoint({ x: 0, y: 0 }, { x: 100, y: 150 }, view, fit, 1)).toEqual({ x: 100, y: 50 });
	});

	it('keeps that point under the focal point at the new scale', () => {
		const focal = { x: 100, y: 150 };
		const point = imagePoint({ x: 0, y: 0 }, focal, view, fit, 1);
		const scroll = scrollFor(point, focal, view, fit, 3);
		expect(imagePoint(scroll, focal, view, fit, 3)).toEqual(point);
		// At 3x the image is 1200 by 600, larger than the viewport, so it is no longer centred.
		expect(scroll).toEqual({ x: 200, y: 0 });
	});

	it('follows a moving focal point (a pinch that pans)', () => {
		const point = { x: 200, y: 100 };
		const a = scrollFor(point, { x: 200, y: 200 }, view, fit, 2);
		const b = scrollFor(point, { x: 150, y: 200 }, view, fit, 2);
		expect(b.x - a.x).toBe(50);
	});
});
