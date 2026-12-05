import { renderGuide } from '#lib/client/marks-guide.ts';
import { MIME, sniffImage } from '#lib/data/library.ts';
import type { Crop } from '#lib/marked-crops.ts';
import type { Mark, Point } from '#lib/marks.ts';
import { aligned, composite, crop, cropMask, GROW, putPart, sameShape, type Box, type Pixels } from '#lib/paste-back.ts';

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

/**
 * What each crop is sent as: the image worked on cut to its box, and its guide (the image with only that crop's
 * areas outlined and numbered from 1) cut the same way.
 */
export async function cutCrops(base: Blob, marks: readonly Mark[], crops: readonly Crop[]): Promise<{ image: Blob; guide: Blob }[]> {
	return Promise.all(
		crops.map(async (c) => {
			const guide = await renderGuide(base, c.areas.map((i) => marks[i]));
			return { image: await cutPng(base, c.box), guide: await cutPng(guide, c.box) };
		})
	);
}

/** The model's answers pasted back: the image as a PNG (null when none was pasted), and which crops were pasted or didn't fit. */
export interface PastedCrops {
	bytes: Uint8Array | null;
	pasted: number[];
	misfit: number[];
}

/**
 * The image worked on (`base`) with each crop's areas taken from the model's answer for it (null when its request
 * failed): the answer is scaled to the crop and blended in on that crop's areas only, so the rest stays exactly as it
 * was. An answer of another shape, or one that doesn't line up with its crop once scaled, isn't pasted.
 */
export async function pasteCrops(base: Blob, areas: readonly (readonly Point[])[], crops: readonly Crop[], answers: readonly (Uint8Array | null)[]): Promise<PastedCrops> {
	const original = await pixelsOf(base);
	const { width, height } = original;
	const out = { width, height, data: new Uint8ClampedArray(original.data) };
	const pasted: number[] = [];
	const misfit: number[] = [];
	for (const [i, c] of crops.entries()) {
		const answer = answers[i];
		if (!answer) continue;
		const blob = blobOf(answer);
		const size = await createImageBitmap(blob);
		const shaped = sameShape(size, { width: c.box.w, height: c.box.h });
		size.close();
		const after = shaped ? await pixelsOf(blob, { width: c.box.w, height: c.box.h }) : null;
		const mask = cropMask(areaMask(c.areas.map((a) => areas[a]), width, height), width, c.box);
		if (!after || !aligned(crop(original, c.box), after, mask)) {
			misfit.push(i);
			continue;
		}
		putPart(out, composite(crop(out, c.box), after, mask), c.box);
		pasted.push(i);
	}
	return { bytes: pasted.length ? await encodePng(out) : null, pasted, misfit };
}
