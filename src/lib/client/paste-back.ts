import { renderGuide } from '#lib/client/marks-guide.ts';
import { MIME, sniffImage } from '#lib/data/library.ts';
import type { Crop } from '#lib/marked-crops.ts';
import type { Mark, Point } from '#lib/marks.ts';
import { aligned, composite, crop, cropMask, fit, GROW, putPart, sameShape, type Box, type Pixels, type Placement } from '#lib/paste-back.ts';

/** A 2D canvas of this size, for reading or writing pixels. */
function canvas2d(width: number, height: number): { canvas: HTMLCanvasElement; ctx: CanvasRenderingContext2D } {
	const canvas = document.createElement('canvas');
	canvas.width = width;
	canvas.height = height;
	const ctx = canvas.getContext('2d', { willReadFrequently: true });
	if (!ctx) throw new Error('This browser cannot draw images.');
	return { canvas, ctx };
}

/** An image's pixels as stored (or scaled to `size`), without colour conversion or premultiplied alpha. */
async function pixelsOf(image: Blob, size?: { width: number; height: number }): Promise<Pixels> {
	const resize: ImageBitmapOptions = size ? { resizeWidth: size.width, resizeHeight: size.height, resizeQuality: 'high' } : {};
	const bitmap = await createImageBitmap(image, { colorSpaceConversion: 'none', premultiplyAlpha: 'none', ...resize });
	const { width, height } = bitmap;
	const { ctx } = canvas2d(width, height);
	ctx.drawImage(bitmap, 0, 0);
	bitmap.close();
	return { width, height, data: ctx.getImageData(0, 0, width, height).data };
}

/** `before` with `image` drawn over it at `p`, so any edge the image doesn't reach keeps `before`'s pixels. */
async function placedPixels(before: Pixels, image: Blob, p: Placement): Promise<Pixels> {
	const { width, height } = before;
	const { ctx } = canvas2d(width, height);
	ctx.putImageData(new ImageData(new Uint8ClampedArray(before.data), width, height), 0, 0);
	const bitmap = await createImageBitmap(image, { colorSpaceConversion: 'none', premultiplyAlpha: 'none' });
	ctx.imageSmoothingQuality = 'high';
	ctx.drawImage(bitmap, p.x, p.y, p.w, p.h);
	bitmap.close();
	return { width, height, data: ctx.getImageData(0, 0, width, height).data };
}

/** How much of each pixel the marked areas cover (0 to 255), each area grown by GROW pixels all round. */
function areaMask(areas: readonly (readonly Point[])[], width: number, height: number): Uint8Array {
	const { ctx } = canvas2d(width, height);
	ctx.fillStyle = '#fff';
	ctx.strokeStyle = '#fff';
	ctx.lineWidth = 2 * GROW;
	ctx.lineJoin = 'round';
	for (const points of areas) {
		if (points.length < 2) continue;
		ctx.beginPath();
		points.forEach(([x, y], i) => (i ? ctx.lineTo(x * width, y * height) : ctx.moveTo(x * width, y * height)));
		ctx.closePath();
		ctx.fill();
		ctx.stroke();
	}
	const rgba = ctx.getImageData(0, 0, width, height).data;
	return Uint8Array.from({ length: width * height }, (_, i) => rgba[i * 4 + 3]);
}

async function encodePng(img: Pixels): Promise<Uint8Array> {
	const { canvas, ctx } = canvas2d(img.width, img.height);
	ctx.putImageData(new ImageData(new Uint8ClampedArray(img.data), img.width, img.height), 0, 0);
	const blob = await new Promise<Blob>((resolve, reject) => canvas.toBlob((b) => (b ? resolve(b) : reject(new Error('Could not save the pasted image.'))), 'image/png'));
	return new Uint8Array(await blob.arrayBuffer());
}

/** An image's bytes as a Blob of its own type. */
function blobOf(bytes: Uint8Array): Blob {
	return new Blob([bytes as Uint8Array<ArrayBuffer>], { type: MIME[sniffImage(bytes) ?? 'png'] });
}

/** The part of `image` inside `box`, as a PNG. */
async function cutPng(image: Blob, box: Box): Promise<Blob> {
	const bitmap = await createImageBitmap(image, box.x, box.y, box.w, box.h, { colorSpaceConversion: 'none', premultiplyAlpha: 'none' });
	const { canvas, ctx } = canvas2d(box.w, box.h);
	ctx.drawImage(bitmap, 0, 0);
	bitmap.close();
	return new Promise((resolve, reject) => canvas.toBlob((b) => (b ? resolve(b) : reject(new Error('Could not cut the marked area out.'))), 'image/png'));
}

/** A crop of the image as sent: the image cut to its box, and its guide (only that crop's areas, numbered from 1) cut the same way. */
export interface CutCrop {
	image: Blob;
	guide: Blob;
}

/**
 * Cuts crops from the image worked on and pastes the model's answers back, one crop at a time, into one copy of it:
 * a crop is cut from the copy as it is then, with the answers pasted before it in. Each answer is scaled to its crop
 * (or, when the model drew it a little moved or resized, placed where it matches best; see fit) and blended in on
 * that crop's areas only, so the rest stays exactly as it was; one of another shape, or one that still doesn't line
 * up with the copy's crop, isn't pasted. Crops sent at the same time must not overlap.
 */
export interface MarkedPaster {
	cut(i: number): Promise<CutCrop>;
	/** Pastes crop `i`'s answer; false when it didn't fit, so nothing changed. */
	paste(i: number, answer: Uint8Array): Promise<boolean>;
	/** The copy as a PNG, or null when nothing was pasted. */
	result(): Promise<Uint8Array | null>;
}

export async function markedPaster(base: Blob, marks: readonly Mark[], areas: readonly (readonly Point[])[], crops: readonly Crop[]): Promise<MarkedPaster> {
	const original = await pixelsOf(base);
	const { width, height } = original;
	const out = { width, height, data: new Uint8ClampedArray(original.data) };
	let pastes = 0;
	const current = async () => (pastes ? blobOf(await encodePng(out)) : base);
	return {
		async cut(i) {
			const c = crops[i];
			const image = await current();
			const guide = await renderGuide(image, c.areas.map((a) => marks[a]));
			return { image: await cutPng(image, c.box), guide: await cutPng(guide, c.box) };
		},
		async paste(i, answer) {
			const c = crops[i];
			const blob = blobOf(answer);
			const size = await createImageBitmap(blob);
			const shaped = sameShape(size, { width: c.box.w, height: c.box.h });
			size.close();
			if (!shaped) return false;
			const mask = cropMask(areaMask(c.areas.map((a) => areas[a]), width, height), width, c.box);
			const before = crop(out, c.box);
			let after = await pixelsOf(blob, { width: c.box.w, height: c.box.h });
			if (!aligned(before, after, mask)) {
				// Drawn a little moved or resized: placed where it matches best, then checked again.
				after = await placedPixels(before, blob, fit(before, await pixelsOf(blob), mask));
				if (!aligned(before, after, mask)) return false;
			}
			putPart(out, composite(before, after, mask), c.box);
			pastes++;
			return true;
		},
		async result() {
			return pastes ? encodePng(out) : null;
		}
	};
}
