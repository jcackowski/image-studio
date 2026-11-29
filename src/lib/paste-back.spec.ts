import { describe, expect, it } from 'vitest';
import { aligned, blur, colourMatch, composite, dilate, FEATHER, RING, type Pixels } from '#lib/paste-back.ts';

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
