import { describe, expect, it } from 'vitest';
import { boxShare, cropsFor, MIN_CROP } from '#lib/marked-crops.ts';
import type { Point } from '#lib/marks.ts';

const NANO = { ratios: ['1:1', '1:4', '1:8', '2:3', '3:2', '3:4', '4:1', '4:3', '4:5', '5:4', '8:1', '9:16', '16:9', '21:9'], resolutions: ['1K', '2K', '4K'] };
const W = 1376;
const H = 768;

/** A rectangle outline from pixel corners, as shares of the image. */
function rect(x0: number, y0: number, x1: number, y1: number, w = W, h = H): Point[] {
	return [
		[x0 / w, y0 / h],
		[x1 / w, y0 / h],
		[x1 / w, y1 / h],
		[x0 / w, y1 / h]
	];
}

describe('cropsFor', () => {
	it('crops round an area at three times its larger side, square, at the smallest resolution covering it', () => {
		const [c] = cropsFor([rect(600, 300, 700, 380)], W, H, NANO);
		expect(c).toEqual({ areas: [0], box: { x: 500, y: 190, w: 300, h: 300 }, aspect: '1:1', resolution: '1K' });
	});

	it('keeps the crop inside the image at an edge', () => {
		const [c] = cropsFor([rect(1196, 3, 1295, 87)], W, H, NANO);
		expect(c.box.y).toBe(0);
		expect(c.box.x + c.box.w).toBeLessThanOrEqual(W);
		expect(c.box.w).toBe(c.box.h);
	});

	it('gives a tiny area at least the smallest crop', () => {
		const [c] = cropsFor([rect(600, 300, 610, 310)], W, H, NANO);
		expect(c.box.w).toBe(MIN_CROP);
	});

	it('crops areas far apart on their own, and areas whose crops overlap together', () => {
		const apart = cropsFor([rect(1000, 100, 1130, 260), rect(0, 360, 90, 490)], W, H, NANO);
		expect(apart.map((c) => c.areas)).toEqual([[0], [1]]);
		const near = cropsFor([rect(500, 300, 560, 360), rect(600, 320, 660, 380), rect(1250, 650, 1300, 700)], W, H, NANO);
		expect(near.map((c) => c.areas)).toEqual([[0, 1], [2]]);
		const [both] = near;
		for (const r of [rect(500, 300, 560, 360), rect(600, 320, 660, 380)]) {
			for (const [x, y] of r) {
				expect(x * W).toBeGreaterThanOrEqual(both.box.x);
				expect(x * W).toBeLessThanOrEqual(both.box.x + both.box.w);
				expect(y * H).toBeGreaterThanOrEqual(both.box.y);
				expect(y * H).toBeLessThanOrEqual(both.box.y + both.box.h);
			}
		}
	});

	it('shapes a crop too wide for a square to the nearest wider ratio the model takes', () => {
		const [c] = cropsFor([rect(100, 300, 1200, 420)], W, H, NANO);
		expect(c.aspect).not.toBe('1:1');
		const [a, b] = c.aspect!.split(':').map(Number);
		expect(Math.abs(c.box.w / c.box.h / (a / b) - 1)).toBeLessThan(0.01);
		expect(c.box.x).toBeLessThanOrEqual(100);
		expect(c.box.x + c.box.w).toBeGreaterThanOrEqual(1200);
	});

	it('asks a large crop of a large image for a larger resolution', () => {
		const [c] = cropsFor([rect(1000, 1000, 1600, 1600, 4000, 3000)], 4000, 3000, NANO);
		expect(c.box.w).toBe(1800);
		expect(c.resolution).toBe('2K');
	});

	it("asks a crop of the whole 1K image for 1K, since a model's 1K is about a megapixel at any shape", () => {
		const [c] = cropsFor([rect(300, 100, 1000, 600)], W, H, NANO);
		expect(c.box).toMatchObject({ y: 0, h: H });
		expect(c.box.w).toBeGreaterThan(W * 0.99);
		expect(c.resolution).toBe('1K');
	});

	it('leaves the shape and resolution unset for a model that takes neither', () => {
		const [c] = cropsFor([rect(600, 300, 700, 380)], W, H, { ratios: null, resolutions: null });
		expect(c).toMatchObject({ aspect: null, resolution: null, box: { w: 300, h: 300 } });
	});

	it('ignores ratios like auto', () => {
		const [c] = cropsFor([rect(600, 300, 700, 380)], W, H, { ratios: ['auto', '1:1'], resolutions: null });
		expect(c.aspect).toBe('1:1');
	});
});

describe('boxShare', () => {
	it('gives a box as shares of the image', () => {
		expect(boxShare({ x: 688, y: 0, w: 344, h: 384 }, W, H)).toEqual({ x: 0.5, y: 0, w: 0.25, h: 0.5 });
	});
});
