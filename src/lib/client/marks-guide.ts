import { badgeAt, type Mark } from '#lib/marks.ts';

/** An area's colour, from its --mark-N token (tokens.css), so the copy matches the badges on screen. */
export function markColour(i: number): string {
	return getComputedStyle(document.documentElement).getPropertyValue(`--mark-${i + 1}`).trim() || '#d32f2f';
}

/**
 * The guide for marked changes: the working image at full size with each marked area's outline and numbered badge drawn
 * on, as a PNG. The image model is sent it beside the untouched image, so the marks never have to be removed.
 */
export async function renderGuide(source: Blob, marks: readonly Mark[]): Promise<Blob> {
	const bitmap = await createImageBitmap(source);
	const { width: w, height: h } = bitmap;
	const canvas = document.createElement('canvas');
	canvas.width = w;
	canvas.height = h;
	const ctx = canvas.getContext('2d');
	if (!ctx) throw new Error('This browser cannot draw images.');
	ctx.drawImage(bitmap, 0, 0);
	bitmap.close();

	const short = Math.min(w, h);
	const line = Math.max(3, Math.round(short * 0.006));
	const r = Math.max(12, Math.round(short * 0.022));
	const text = getComputedStyle(document.documentElement).getPropertyValue('--mark-text').trim() || '#ffffff';

	ctx.lineJoin = 'round';
	ctx.lineCap = 'round';
	marks.forEach((m, i) => {
		if (m.points.length < 2) return;
		ctx.beginPath();
		m.points.forEach(([x, y], j) => (j ? ctx.lineTo(x * w, y * h) : ctx.moveTo(x * w, y * h)));
		ctx.closePath();
		ctx.lineWidth = line;
		ctx.strokeStyle = markColour(i);
		ctx.stroke();
	});
	// Badges go on top of every outline, kept inside the image.
	marks.forEach((m, i) => {
		const [bx, by] = badgeAt(m.points);
		const cx = Math.min(w - r - 2, Math.max(r + 2, bx * w));
		const cy = Math.min(h - r - 2, Math.max(r + 2, by * h));
		ctx.beginPath();
		ctx.arc(cx, cy, r, 0, 2 * Math.PI);
		ctx.fillStyle = markColour(i);
		ctx.fill();
		ctx.lineWidth = Math.max(2, Math.round(r * 0.15));
		ctx.strokeStyle = text;
		ctx.stroke();
		ctx.fillStyle = text;
		ctx.font = `700 ${Math.round(r * 1.2)}px system-ui, sans-serif`;
		ctx.textAlign = 'center';
		ctx.textBaseline = 'middle';
		ctx.fillText(String(i + 1), cx, cy + r * 0.05);
	});

	return new Promise((resolve, reject) => canvas.toBlob((b) => (b ? resolve(b) : reject(new Error('Could not draw the marked copy.'))), 'image/png'));
}
