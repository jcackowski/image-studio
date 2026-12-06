import { describe, expect, it } from 'vitest';
import { boxShare, cropsFor as plan, MIN_CROP, type CropModel } from '#lib/marked-crops.ts';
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

/** Only the crops of a plan, for tests about their boxes. */
const cropsFor = (areas: Point[][], w: number, h: number, model: CropModel) => plan(areas, w, h, model).crops;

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

	it('sends areas far apart at the same time, each in a crop of its own', () => {
		const p = plan([rect(1000, 100, 1130, 260), rect(0, 360, 90, 490)], W, H, NANO);
		expect(p.crops.map((c) => c.areas)).toEqual([[0], [1]]);
		expect(p.chains).toEqual([[0], [1]]);
	});

	it('gives areas whose crops overlap a crop each, sent one after another', () => {
		const p = plan([rect(300, 300, 450, 450), rect(720, 300, 870, 450), rect(1250, 20, 1300, 70)], W, H, NANO);
		expect(p.crops.map((c) => c.areas)).toEqual([[0], [1], [2]]);
		expect(p.chains).toEqual([[0, 1], [2]]);
	});

	it('shares a crop between areas whose pastes could touch, holding both', () => {
		const areas = [rect(400, 300, 480, 380), rect(600, 300, 680, 380)];
		const p = plan(areas, W, H, NANO);
		expect(p.crops.map((c) => c.areas)).toEqual([[0, 1]]);
		const [both] = p.crops;
		for (const [x, y] of areas.flat()) {
			expect(x * W).toBeGreaterThanOrEqual(both.box.x);
			expect(x * W).toBeLessThanOrEqual(both.box.x + both.box.w);
			expect(y * H).toBeGreaterThanOrEqual(both.box.y);
			expect(y * H).toBeLessThanOrEqual(both.box.y + both.box.h);
		}
	});

	it("caps a large area's crop below the whole image, keeping room for its paste", () => {
		const [c] = cropsFor([rect(538, 234, 838, 534)], W, H, NANO);
		expect(c.box).toMatchObject({ w: 568, h: 568 });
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

	it("gives an area too big for the cap the whole image, at 1K, since a model's 1K is about a megapixel at any shape", () => {
		const [c] = cropsFor([rect(100, 100, 1300, 700)], W, H, NANO);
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
