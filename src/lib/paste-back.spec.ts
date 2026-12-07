import { describe, expect, it } from 'vitest';
import { aligned, areaBox, blur, colourMatch, composite, COMPOSITE_MARGIN, crop, cropMask, dilate, FEATHER, fit, followed, putPart, REACH, RING, sameShape, type Pixels, type Placement } from '#lib/paste-back.ts';

describe('sameShape', () => {
	it("is true for the same shape at any size, within 3%", () => {
		expect(sameShape({ width: 461, height: 461 }, { width: 1024, height: 1024 })).toBe(true);
		expect(sameShape({ width: 1287, height: 552 }, { width: 1584, height: 672 })).toBe(true);
		expect(sameShape({ width: 1200, height: 896 }, { width: 1200, height: 896 })).toBe(true);
	});

	it('is false for another shape', () => {
		expect(sameShape({ width: 4032, height: 3024 }, { width: 1376, height: 768 })).toBe(false);
		expect(sameShape({ width: 1000, height: 1000 }, { width: 1040, height: 1000 })).toBe(false);
	});
});

const W = 160;
const H = 120;

/** A textured test picture: smooth gradients with some fine detail, so a shifted copy differs from the original. */
function picture(w = W, h = H, shift = 0): Pixels {
	const data = new Uint8ClampedArray(w * h * 4);
	for (let y = 0; y < h; y++) {
		for (let x = 0; x < w; x++) {
			const sx = x + shift;
			const i = (y * w + x) * 4;
			data[i] = (sx * 3 + y) % 256;
			data[i + 1] = 128 + 100 * Math.sin(sx / 5) * Math.cos(y / 7);
			data[i + 2] = ((sx >> 3) + (y >> 3)) % 2 ? 200 : 40;
			data[i + 3] = 255;
		}
	}
	return { width: w, height: h, data };
}

/** The picture made darker and flatter, as the image model tends to return it. */
function drifted(p: Pixels): Pixels {
	return { ...p, data: Uint8ClampedArray.from(p.data, (v, i) => (i % 4 === 3 ? v : v * 0.8 + 5)) };
}

/** A filled rectangle as a mask (255 inside). */
function rect(x0: number, y0: number, x1: number, y1: number, w = W, h = H): Uint8Array {
	const m = new Uint8Array(w * h);
	for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) m[y * w + x] = 255;
	return m;
}

describe('blur', () => {
	it('keeps the total and spreads a point to about the given standard deviation', () => {
		const w = 101;
		const src = new Float32Array(w * w);
		src[50 * w + 50] = 1;
		const out = blur(src, w, w, 8);
		const total = out.reduce((a, b) => a + b, 0);
		expect(total).toBeCloseTo(1, 4);
		let variance = 0;
		for (let x = 0; x < w; x++) variance += out[50 * w + x] * (x - 50) ** 2;
		variance /= out.slice(50 * w, 51 * w).reduce((a, b) => a + b, 0);
		expect(Math.sqrt(variance)).toBeGreaterThan(7);
		expect(Math.sqrt(variance)).toBeLessThan(10);
	});
});

describe('dilate', () => {
	it('grows a mask by exactly r pixels each way', () => {
		const m = new Uint8Array(W * H);
		m[60 * W + 80] = 1;
		const d = dilate(m, W, H, 5);
		expect(d[60 * W + 85]).toBe(1);
		expect(d[60 * W + 86]).toBe(0);
		expect(d[65 * W + 75]).toBe(1);
		expect(d[66 * W + 80]).toBe(0);
	});
});

describe('aligned', () => {
	const mask = rect(60, 40, 100, 80);

	it('is true for an image that lines up, even when the model changed the marked area and the colours', () => {
		const edit = drifted(picture());
		for (let i = 0; i < W * H; i++) if (mask[i]) edit.data[i * 4] = 255 - edit.data[i * 4];
		expect(aligned(picture(), edit, mask)).toBe(true);
	});

	it('is false when the model moved the picture by a pixel', () => {
		expect(aligned(picture(), picture(W, H, 1), mask)).toBe(false);
	});

	it('is false when the model moved the picture further than the full-size search reaches', () => {
		expect(aligned(picture(), picture(W, H, 10), mask)).toBe(false);
		expect(aligned(picture(), picture(W, H, 40), mask)).toBe(false);
	});

	it('is false when the sizes differ', () => {
		expect(aligned(picture(), picture(W - 4, H), mask)).toBe(false);
		expect(aligned(picture(), picture(1, 1), mask)).toBe(false);
	});
});

describe('fit', () => {
	/** A smooth scene with detail at several sizes, seen at full-size position (x, y). */
	const scene = (x: number, y: number) => [
		128 + 60 * Math.sin(x / 23) * Math.cos(y / 17) + 30 * Math.sin((x + 2 * y) / 7),
		128 + 70 * Math.cos(x / 31 + y / 13) + 20 * Math.sin(x / 5),
		128 + 50 * Math.sin((x - y) / 19) + 25 * Math.cos(y / 6)
	];

	/** The scene as a w × h image showing it with its top left at (p.x, p.y) and p.w × p.h of it, in base pixels. */
	function render(w: number, h: number, p: Placement = { x: 0, y: 0, w, h }): Pixels {
		const data = new Uint8ClampedArray(w * h * 4);
		for (let v = 0; v < h; v++) {
			for (let u = 0; u < w; u++) {
				// The base pixel this pixel of the model's image lands on, drawn at p.
				const [r, g, b] = scene(p.x + ((u + 0.5) * p.w) / w - 0.5, p.y + ((v + 0.5) * p.h) / h - 0.5);
				const i = (v * w + u) * 4;
				data.set([r, g, b, 255], i);
			}
		}
		return { width: w, height: h, data };
	}

	const BW = 400;
	const BH = 240;
	/** A marked square in the middle, where the model's image is free to differ. */
	const mask = new Uint8Array(BW * BH);
	for (let y = 100; y < 140; y++) for (let x = 180; x < 220; x++) mask[y * BW + x] = 255;

	/** What the crop looks like with a model's image that shows `truth` drawn over it at `at` (see client placedPixels). */
	const drawnAt = (truth: Placement, at: Placement) =>
		render(BW, BH, { x: truth.x - (at.x * truth.w) / at.w, y: truth.y - (at.y * truth.h) / at.h, w: (BW * truth.w) / at.w, h: (BH * truth.h) / at.h });

	// A model answering at 600 × 362 (its own shape, 0.6% wider) with the picture a little larger or smaller, and moved.
	it.each([
		{ x: -3, y: 10, w: BW * 1.015, h: BH * 1.02 },
		{ x: 6, y: -8, w: BW * 0.985, h: BH * 0.98 },
		{ x: 0, y: 12, w: BW * 1.004, h: BH }
	])('finds a model image drawn at %o, at its own size', (truth: Placement) => {
		const p = fit(render(BW, BH), render(600, 362, truth), mask);
		expect(Math.abs(p.x - truth.x)).toBeLessThanOrEqual(1);
		expect(Math.abs(p.y - truth.y)).toBeLessThanOrEqual(1);
		expect(Math.abs(p.w / truth.w - 1)).toBeLessThanOrEqual(0.005);
		expect(Math.abs(p.h / truth.h - 1)).toBeLessThanOrEqual(0.005);
	});

	it('leaves an image that already lines up where it is', () => {
		const p = fit(render(BW, BH), render(BW, BH), mask);
		expect(p.x).toBeCloseTo(0, 5);
		expect(p.y).toBeCloseTo(0, 5);
		expect(p.w).toBeCloseTo(BW, 5);
		expect(p.h).toBeCloseTo(BH, 5);
	});

	it('lines up a picture drawn 12 px higher, which aligned rejects when only scaled', () => {
		const truth: Placement = { x: 0, y: 12, w: BW, h: BH };
		expect(aligned(render(BW, BH), render(BW, BH, truth), mask)).toBe(false);
		const p = fit(render(BW, BH), render(BW, BH, truth), mask);
		expect(aligned(render(BW, BH), drawnAt(truth, p), mask)).toBe(true);
	});

	it('leaves a picture moved far past FIT_SHIFT not lining up', () => {
		const truth: Placement = { x: 0, y: 60, w: BW, h: BH };
		const p = fit(render(BW, BH), render(BW, BH, truth), mask);
		expect(aligned(render(BW, BH), drawnAt(truth, p), mask)).toBe(false);
	});
});

describe('colourMatch', () => {
	it('undoes a gain and offset measured on the strip', () => {
		const base = picture();
		const edit = drifted(base);
		const ring = Uint8Array.from({ length: W * H }, () => 1);
		const [r] = colourMatch(base, edit, ring);
		const i = (30 * W + 40) * 4;
		expect(edit.data[i] * r.gain + r.offset).toBeCloseTo(base.data[i], 0);
	});

	it('leaves the colours as they are when there is no strip to measure', () => {
		expect(colourMatch(picture(), drifted(picture()), new Uint8Array(W * H))).toEqual([
			{ gain: 1, offset: 0 },
			{ gain: 1, offset: 0 },
			{ gain: 1, offset: 0 }
		]);
	});
});

describe('composite', () => {
	const base = picture();
	const mask = rect(60, 40, 100, 80);
	// The model's image: drifted everywhere, and solid red inside the marked area.
	const edit = drifted(picture());
	for (let i = 0; i < W * H; i++) if (mask[i]) edit.data.set([250, 0, 0], i * 4);
	const out = composite(base, edit, mask);

	it("keeps every pixel beyond the soft edge exactly as the image worked on's", () => {
		const reach = 4 * FEATHER;
		let changed = 0;
		for (let y = 0; y < H; y++) {
			for (let x = 0; x < W; x++) {
				const far = x < 60 - reach || x >= 100 + reach || y < 40 - reach || y >= 80 + reach;
				if (!far) continue;
				for (let c = 0; c < 4; c++) if (out.data[(y * W + x) * 4 + c] !== base.data[(y * W + x) * 4 + c]) changed++;
			}
		}
		expect(changed).toBe(0);
	});

	it("uses the model's pixels in the middle of the area", () => {
		const i = (60 * W + 80) * 4;
		expect(out.data[i]).toBeGreaterThan(200);
		expect(out.data[i + 1]).toBeLessThan(60);
	});

	it('blends across the edge instead of cutting', () => {
		const at = (x: number) => out.data[(60 * W + x) * 4 + 1];
		const before = base.data[(60 * W + 50) * 4 + 1];
		expect(at(60)).not.toBe(before);
		expect(Math.abs(at(60) - before)).toBeLessThan(Math.abs(at(80) - before) + 1);
	});

	it('matches the colours on the strip within the ring width', () => {
		expect(RING).toBeGreaterThan(0);
		// Just outside the area, the drifted edit was matched back, so the blend lands close to the original.
		const i = (60 * W + 56) * 4 + 1;
		expect(Math.abs(out.data[i] - base.data[i])).toBeLessThan(40);
	});
});

/** A copy of `p` with the pixels where `paint` is true set to a strong red. */
function painted(p: Pixels, paint: (x: number, y: number) => boolean): Pixels {
	const data = new Uint8ClampedArray(p.data);
	for (let y = 0; y < p.height; y++) for (let x = 0; x < p.width; x++) if (paint(x, y)) data.set([250, 0, 0], (y * p.width + x) * 4);
	return { ...p, data };
}

describe('followed', () => {
	const base = picture();
	const inside = Uint8Array.from(rect(60, 40, 100, 80), (v) => (v ? 1 : 0));
	const same = [0, 1, 2].map(() => ({ gain: 1, offset: 0 }));
	const count = (m: Uint8Array) => m.reduce((a, b) => a + b, 0);

	it('follows a thin object the model drew from the marked area out past it', () => {
		// A 3-pixel-wide bar from the middle of the area out to x = 130, 30 pixels past it.
		const edit = painted(base, (x, y) => y >= 59 && y <= 61 && x >= 80 && x < 130);
		const added = followed(base, edit, inside, same);
		expect(added[60 * W + 120]).toBe(1);
		expect(added[60 * W + 128]).toBe(1);
		expect(added[20 * W + 120]).toBe(0);
	});

	it('leaves out changes that do not touch the marked area, and tiny bits that do', () => {
		const apart = painted(base, (x, y) => x >= 110 && x < 120 && y >= 55 && y < 65);
		expect(count(followed(base, apart, inside, same))).toBe(0);
		const speck = painted(base, (x, y) => x >= 100 && x < 102 && y >= 60 && y < 62);
		expect(count(followed(base, speck, inside, same))).toBe(0);
	});

	it('adds nothing when the model changed far more around the area than inside it', () => {
		const big = painted(base, (x, y) => !(x >= 60 && x < 100 && y >= 40 && y < 80) && x >= 20 && x < 150 && y >= 5 && y < 115);
		expect(count(followed(base, big, inside, same))).toBe(0);
	});

	it('reaches at most REACH pixels past the area', () => {
		const long = picture(400, 120);
		const area = new Uint8Array(400 * 120);
		for (let y = 40; y < 80; y++) for (let x = 60; x < 100; x++) area[y * 400 + x] = 1;
		const edit = painted(long, (x, y) => y >= 58 && y <= 62 && x >= 80 && x < 390);
		const added = followed(long, edit, area, same);
		expect(added[60 * 400 + 100 + REACH - 2]).toBe(1);
		expect(added[60 * 400 + 100 + REACH + 5]).toBe(0);
	});
});

describe('composite, following the model past the outline', () => {
	it('pastes a thin object drawn past the outline at full strength, and nothing else outside', () => {
		const base = picture();
		const mask = rect(60, 40, 100, 80);
		const edit = painted(drifted(picture()), (x, y) => y >= 59 && y <= 61 && x >= 70 && x < 130);
		const out = composite(base, edit, mask);
		const i = (60 * W + 125) * 4;
		expect(out.data[i]).toBeGreaterThan(230);
		expect(out.data[i + 1]).toBeLessThan(25);
		// Above and below the bar, beyond the soft edge of the area, nothing changed.
		for (const y of [10, 110]) for (let x = 0; x < W; x++) expect(out.data[(y * W + x) * 4]).toBe(base.data[(y * W + x) * 4]);
	});
});

describe('areaBox and composite on a part', () => {
	it('bounds the set pixels, grown and kept inside the image', () => {
		expect(areaBox(rect(40, 30, 60, 50), W, H, 10)).toEqual({ x: 30, y: 20, w: 40, h: 40 });
		expect(areaBox(rect(0, 0, 5, 5), W, H, 10)).toEqual({ x: 0, y: 0, w: 15, h: 15 });
		expect(areaBox(new Uint8Array(W * H), W, H, 10)).toBeNull();
	});

	it('gives the same pixels on a part COMPOSITE_MARGIN round the area as on the whole image', () => {
		const w = 400;
		const h = 360;
		const base = picture(w, h);
		const edit = drifted(picture(w, h, 1));
		const mask = rect(180, 160, 220, 200, w, h);
		const whole = composite(base, edit, mask);
		const box = areaBox(mask, w, h, COMPOSITE_MARGIN)!;
		const out = { ...base, data: new Uint8ClampedArray(base.data) };
		putPart(out, composite(crop(base, box), crop(edit, box), cropMask(mask, w, box)), box);
		expect(out.data).toEqual(whole.data);
	});
});
