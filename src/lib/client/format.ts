/** Formatting shared by the views: money, dates, counts, sizes and model names. */

export function formatUsd(usd: number): string {
	if (usd === 0) return '$0';
	if (usd < 0.01) return `$${Number(usd.toPrecision(2))}`;
	return `$${usd.toFixed(usd < 1 ? 3 : 2).replace(/0$/, '')}`;
}

/** A cost, or "cost n/a" when the provider didn't report one. */
export function costLabel(usd: number | null | undefined): string {
	return usd == null ? 'cost n/a' : formatUsd(usd);
}

/** A date and time in the reader's locale, e.g. "24 Nov 2026, 14:05". */
export function formatDateTime(iso: string): string {
	return new Date(iso).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' });
}

/** "1 image", "3 images", "1,200 tokens". The plural is the noun plus "s". */
export function plural(n: number, noun: string): string {
	return `${n.toLocaleString()} ${noun}${n === 1 ? '' : 's'}`;
}

export function formatBytes(n: number): string {
	if (n < 1024 * 1024) return `${Math.max(1, Math.round(n / 1024))} KB`;
	return `${(n / (1024 * 1024)).toFixed(1)} MB`;
}

/** A model id without its provider: "google/gemini-3-pro-image" becomes "gemini-3-pro-image". */
export function shortModel(id: string): string {
	return id.split('/').pop() || id;
}

/** An image's aspect ratio and resolution, e.g. "16:9, 2K", or "defaults" when neither was set. */
export function settingsLabel(settings: { aspect_ratio?: string; resolution?: string }): string {
	return [settings.aspect_ratio, settings.resolution].filter(Boolean).join(', ') || 'defaults';
}
