const MAX_EDGE = 1024;

/** A JPEG of at most 1024px on the long edge, for the cleanup model. The image model gets the original. */
export async function makePreview(source: Blob): Promise<string> {
	const bitmap = await createImageBitmap(source);
	const scale = Math.min(1, MAX_EDGE / Math.max(bitmap.width, bitmap.height));
	const w = Math.max(1, Math.round(bitmap.width * scale));
	const h = Math.max(1, Math.round(bitmap.height * scale));
	const canvas = document.createElement('canvas');
	canvas.width = w;
	canvas.height = h;
	const ctx = canvas.getContext('2d');
	if (!ctx) throw new Error('This browser cannot draw images.');
	// JPEG has no transparency; flatten onto white so transparent areas don't turn black.
	ctx.fillStyle = '#ffffff';
	ctx.fillRect(0, 0, w, h);
	ctx.drawImage(bitmap, 0, 0, w, h);
	bitmap.close();
	return canvas.toDataURL('image/jpeg', 0.85);
}

const THUMB_EDGE = 320;

/** A WebP of at most 320px on the long edge, for Library tiles. */
export async function makeThumb(source: Blob): Promise<Blob> {
	const bitmap = await createImageBitmap(source);
	const scale = Math.min(1, THUMB_EDGE / Math.max(bitmap.width, bitmap.height));
	const w = Math.max(1, Math.round(bitmap.width * scale));
	const h = Math.max(1, Math.round(bitmap.height * scale));
	const canvas = document.createElement('canvas');
	canvas.width = w;
	canvas.height = h;
	const ctx = canvas.getContext('2d');
	if (!ctx) throw new Error('This browser cannot draw images.');
	ctx.imageSmoothingQuality = 'high';
	ctx.drawImage(bitmap, 0, 0, w, h);
	bitmap.close();
	return new Promise((resolve, reject) =>
		canvas.toBlob((b) => (b ? resolve(b) : reject(new Error('Could not make a thumbnail.'))), 'image/webp', 0.8)
	);
}

/**
 * The image re-encoded as `type` (image/png, image/jpeg or image/webp) at `quality` (0 to 1, ignored for PNG), at
 * its own size. JPEG has no transparency, so it is flattened onto white.
 */
export async function convertImage(source: Blob, type: string, quality: number): Promise<Blob> {
	const bitmap = await createImageBitmap(source);
	const canvas = document.createElement('canvas');
	canvas.width = bitmap.width;
	canvas.height = bitmap.height;
	const ctx = canvas.getContext('2d');
	if (!ctx) throw new Error('This browser cannot draw images.');
	if (type === 'image/jpeg') {
		ctx.fillStyle = '#ffffff';
		ctx.fillRect(0, 0, canvas.width, canvas.height);
	}
	ctx.drawImage(bitmap, 0, 0);
	bitmap.close();
	const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, type, quality));
	// A browser that can't encode the type gives a PNG instead; that must not be saved under another name.
	if (!blob || blob.type !== type) throw new Error('This browser could not convert the image.');
	return blob;
}

export function isImageFile(file: File): boolean {
	return /^image\/(png|jpeg|webp|gif)$/.test(file.type);
}
