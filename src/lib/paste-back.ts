/*
 * Paste-back for marked changes: the image model re-paints the whole picture, so only its pixels inside the marked
 * areas are kept and blended into the image worked on. Pure maths on RGBA pixels; client/paste-back.ts decodes,
 * draws the areas and encodes.
 */

/** RGBA pixels, four bytes each, row by row. */
export interface Pixels {
	width: number;
	height: number;
	data: Uint8ClampedArray;
}

/** How far each marked area is grown before pasting, in pixels, so the edge of the old object is replaced too. */
export const GROW = 6;
/** The blur that softens the pasted edge, as a standard deviation in pixels. */
export const FEATHER = 8;
/** How wide the strip outside the areas is that the model's colours are matched on, in pixels. */
export const RING = 20;
/**
 * When checking that the model's image lines up: how far a shifted copy is looked for at full size and at a quarter
 * of the size (pixels at that size), and the largest average difference allowed where nothing was marked (grey
 * levels, after evening out the overall brightness). Measured on real marked edits: about 3 where it lines up,
 * 7 shifted by one pixel, 19 by eight.
 */
const SHIFT_FULL = 2;
const SHIFT_QUARTER = 3;
const MAX_DIFF = 16;

/** A box blur of `src` (one value per pixel) along rows or columns, with the window clamped at the edges. */
function boxPass(src: Float32Array, w: number, h: number, r: number, alongRows: boolean): Float32Array {
	const out = new Float32Array(src.length);
	const [lines, len, step, stride] = alongRows ? [h, w, 1, w] : [w, h, w, 1];
	for (let line = 0; line < lines; line++) {
		const start = line * stride;
		let sum = 0;
		let n = 0;
		for (let i = 0; i <= Math.min(r, len - 1); i++) {
			sum += src[start + i * step];
			n++;
		}
		for (let i = 0; i < len; i++) {
			out[start + i * step] = sum / n;
			const add = i + r + 1;
			const drop = i - r;
			if (add < len) {
				sum += src[start + add * step];
				n++;
			}
			if (drop >= 0) {
				sum -= src[start + drop * step];
				n--;
			}
		}
	}
	return out;
}

/** A blur close to a Gaussian with standard deviation `sigma`: three box blurs each way. */
export function blur(src: Float32Array, w: number, h: number, sigma: number): Float32Array {
	// Three box passes of width 2r+1 give a variance of 3((2r+1)^2 - 1)/12.
	const r = Math.max(1, Math.round((Math.sqrt(4 * sigma * sigma + 1) - 1) / 2));
	let out = src;
	for (let pass = 0; pass < 3; pass++) out = boxPass(boxPass(out, w, h, r, true), w, h, r, false);
	return out;
}

/** True where `mask` is set or lies within `r` pixels of a set pixel (a square neighbourhood). */
export function dilate(mask: Uint8Array, w: number, h: number, r: number): Uint8Array {
	const grown = boxPass(boxPass(Float32Array.from(mask), w, h, r, true), w, h, r, false);
	// The smallest true value is one set pixel in a full window; anything far below it is rounding left by the sums.
	const least = 0.5 / ((2 * r + 1) * (2 * r + 1));
	return Uint8Array.from(grown, (v) => (v >= least ? 1 : 0));
}

/** Greyscale at 1/`scale` of the size, each value the average of a scale×scale block. */
function grey(img: Pixels, scale: number): { w: number; h: number; v: Float32Array } {
	const w = Math.floor(img.width / scale);
	const h = Math.floor(img.height / scale);
	const v = new Float32Array(w * h);
	const share = 1 / (3 * scale * scale);
	for (let y = 0; y < h * scale; y++) {
		for (let x = 0; x < w * scale; x++) {
			const i = (y * img.width + x) * 4;
			v[Math.floor(y / scale) * w + Math.floor(x / scale)] += (img.data[i] + img.data[i + 1] + img.data[i + 2]) * share;
		}
	}
	return { w, h, v };
}

/**
 * The average difference between `a` and `b` shifted by each offset up to `shift`, where nothing is marked (with
 * `step` to compare every step-th pixel each way), after evening out the overall brightness. Indexed [dy][dx].
 */
function shiftedDiffs(a: Float32Array, b: Float32Array, w: number, h: number, marked: Uint8Array, shift: number, step: number): number[][] {
	const skip = dilate(marked, w, h, shift);
	let sa = 0;
	let sb = 0;
	let n = 0;
	for (let i = 0; i < w * h; i++) {
		if (skip[i]) continue;
		sa += a[i];
		sb += b[i];
		n++;
	}
	const lift = n ? (sa - sb) / n : 0;
	const diffs: number[][] = [];
	for (let dy = -shift; dy <= shift; dy++) {
		const row: number[] = [];
		for (let dx = -shift; dx <= shift; dx++) {
			let sum = 0;
			let count = 0;
			for (let y = shift; y < h - shift; y += step) {
				for (let x = shift; x < w - shift; x += step) {
					const i = y * w + x;
					if (skip[i]) continue;
					sum += Math.abs(a[i] - b[(y + dy) * w + x + dx] - lift);
					count++;
				}
			}
			row.push(count ? sum / count : Infinity);
		}
		diffs.push(row);
	}
	return diffs;
}

/** True when no shifted comparison beats the unshifted one, which is the middle of `diffs`. */
function bestUnshifted(diffs: number[][]): boolean {
	const mid = (diffs.length - 1) / 2;
	const here = diffs[mid][mid];
	return Number.isFinite(here) && diffs.every((row) => row.every((d) => d >= here));
}

/**
 * True when the model's image lines up with the image worked on: the same size, close where nothing was marked,
 * and a better match where it is than shifted by up to a few pixels (checked at full size, and at a quarter of the
 * size for larger shifts). A model that crops, pads, moves or redraws the picture fails this, and its whole image
 * is used instead.
 */
export function aligned(base: Pixels, edit: Pixels, mask: Uint8Array): boolean {
	const { width: w, height: h } = base;
	if (edit.width !== w || edit.height !== h) return false;
	if (w <= 8 * 4 * SHIFT_QUARTER || h <= 8 * 4 * SHIFT_QUARTER) return false;
	const marked = Uint8Array.from(mask, (v) => (v > 0 ? 1 : 0));
	const a = grey(base, 1);
	const b = grey(edit, 1);
	const full = shiftedDiffs(a.v, b.v, w, h, marked, SHIFT_FULL, 2);
	if (!bestUnshifted(full) || full[SHIFT_FULL][SHIFT_FULL] > MAX_DIFF) return false;
	const qa = grey(base, 4);
	const qb = grey(edit, 4);
	const quarterMarked = new Uint8Array(qa.w * qa.h);
	for (let y = 0; y < qa.h * 4; y++) for (let x = 0; x < qa.w * 4; x++) if (marked[y * w + x]) quarterMarked[(y >> 2) * qa.w + (x >> 2)] = 1;
	return bestUnshifted(shiftedDiffs(qa.v, qb.v, qa.w, qa.h, quarterMarked, SHIFT_QUARTER, 1));
}

/**
 * Per colour channel, the gain and offset that give the model's pixels in `ring` the same mean and spread as the
 * image worked on there, so a model that drifted darker or flatter doesn't leave a visible patch.
 */
export function colourMatch(base: Pixels, edit: Pixels, ring: Uint8Array): { gain: number; offset: number }[] {
	return [0, 1, 2].map((c) => {
		let n = 0;
		let sa = 0;
		let sb = 0;
		let qa = 0;
		let qb = 0;
		for (let i = 0; i < ring.length; i++) {
			if (!ring[i]) continue;
			const va = base.data[i * 4 + c];
			const vb = edit.data[i * 4 + c];
			n++;
			sa += va;
			sb += vb;
			qa += va * va;
			qb += vb * vb;
		}
		if (!n) return { gain: 1, offset: 0 };
		const ma = sa / n;
		const mb = sb / n;
		const da = Math.sqrt(Math.max(0, qa / n - ma * ma));
		const db = Math.sqrt(Math.max(0, qb / n - mb * mb));
		// A flat strip says nothing about contrast, so only the brightness is matched.
		const gain = db < 1 ? 1 : da / db;
		return { gain, offset: ma - mb * gain };
	});
}

/**
 * The image worked on with the model's pixels blended in where `mask` (coverage of the grown areas, 0 to 255) is
 * set: colour-matched on the strip outside the areas, with a soft edge. Pixels the soft edge doesn't reach are the
 * image worked on's, unchanged.
 */
export function composite(base: Pixels, edit: Pixels, mask: Uint8Array): Pixels {
	const { width: w, height: h } = base;
	const inside = Uint8Array.from(mask, (v) => (v > 0 ? 1 : 0));
	const near = dilate(inside, w, h, RING);
	const ring = Uint8Array.from(near, (v, i) => (v && !inside[i] ? 1 : 0));
	const match = colourMatch(base, edit, ring);
	const alpha = blur(Float32Array.from(mask, (v) => v / 255), w, h, FEATHER);
	const out = new Uint8ClampedArray(base.data);
	for (let i = 0; i < w * h; i++) {
		const a = alpha[i];
		// Below this the blend can't move a pixel by even one level; it also skips rounding left by the blur's sums.
		if (a < 1 / 512) continue;
		for (let c = 0; c < 3; c++) {
			const j = i * 4 + c;
			const patch = edit.data[j] * match[c].gain + match[c].offset;
			out[j] = base.data[j] * (1 - a) + patch * a;
		}
	}
	return { width: w, height: h, data: out };
}
