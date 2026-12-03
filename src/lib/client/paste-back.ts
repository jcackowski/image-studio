import { MIME, sniffImage } from '#lib/data/library.ts';
import type { Point } from '#lib/marks.ts';
import { aligned, composite, differences, fit, GROW, sameShapeOtherSize, type Pixels } from '#lib/paste-back.ts';
import type { Pasted } from '#lib/data/generate.ts';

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

/** A colour token's value as [r, g, b] (tokens.css gives these as #rrggbb), or `fallback` if it isn't one. */
function tokenRgb(name: string, fallback: number[]): number[] {
	const hex = /^#([0-9a-f]{6})$/i.exec(getComputedStyle(document.documentElement).getPropertyValue(name).trim())?.[1];
	return hex ? [0, 2, 4].map((i) => parseInt(hex.slice(i, i + 2), 16)) : fallback;
}

/** The model's image drawn over the image worked on (so anything it doesn't cover stays as it was) at `p`. */
async function placedOver(base: Blob, edit: Blob, p: { x: number; y: number; w: number; h: number }): Promise<Pixels> {
	const [under, over] = await Promise.all([
		createImageBitmap(base, { colorSpaceConversion: 'none', premultiplyAlpha: 'none' }),
		createImageBitmap(edit, { colorSpaceConversion: 'none', premultiplyAlpha: 'none' })
	]);
	const { width, height } = under;
	const { ctx } = canvas2d(width, height);
	ctx.imageSmoothingQuality = 'high';
	ctx.drawImage(under, 0, 0);
	ctx.drawImage(over, p.x, p.y, p.w, p.h);
	under.close();
	over.close();
	return { width, height, data: ctx.getImageData(0, 0, width, height).data };
}

/**
 * The image worked on (`base`) with only the marked areas taken from the model's image (`edit`), as a PNG so the
 * rest stays exactly as it was. When the model's image is the same shape at another size, the image worked on is
 * scaled to its size first, so the result is at the model's size. When the model's image doesn't line up with it,
 * the model's image is fitted over the image worked on (see fit) and the areas pasted from that, at the image
 * worked on's size, for you to choose between it and the model's whole image; the fitted image and where it differs
 * (see differences) come back too, to compare them.
 */
export async function pasteMarked(base: Blob, edit: Uint8Array, areas: readonly (readonly Point[])[]): Promise<Pasted> {
	const editBlob = new Blob([edit as Uint8Array<ArrayBuffer>], { type: MIME[sniffImage(edit) ?? 'png'] });
	const after = await pixelsOf(editBlob);
	const original = await pixelsOf(base);
	const before = sameShapeOtherSize(original, after) ? await pixelsOf(base, after) : original;
	const mask = areaMask(areas, before.width, before.height);
	if (aligned(before, after, mask)) return { kind: 'areas', bytes: await encodePng(composite(before, after, mask)) };
	const own = before === original ? mask : areaMask(areas, original.width, original.height);
	const fitted = await placedOver(base, editBlob, fit(original, after, own));
	const [pasted, whole, changed] = await Promise.all([
		encodePng(composite(original, fitted, own)),
		encodePng(fitted),
		encodePng(differences(original, fitted, own, tokenRgb('--mark-1', [211, 47, 47]), tokenRgb('--mark-text', [255, 255, 255])))
	]);
	return { kind: 'misaligned', pasted, fitted: whole, differences: changed };
}
