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

/** A date in the reader's locale, e.g. "24 Nov 2026". */
export function formatDate(iso: string): string {
	return new Date(iso).toLocaleDateString(undefined, { dateStyle: 'medium' });
}

/** "1 image", "3 images", "1,200 tokens". The plural is the noun plus "s". */
export function plural(n: number, noun: string): string {
	return `${n.toLocaleString()} ${noun}${n === 1 ? '' : 's'}`;
}

export function formatBytes(n: number): string {
	if (n < 1024 * 1024) return `${Math.max(1, Math.round(n / 1024))} KB`;
	if (n < 1024 * 1024 * 1024) return `${(n / (1024 * 1024)).toFixed(1)} MB`;
	return `${(n / (1024 * 1024 * 1024)).toFixed(2)} GB`;
}

/** A model id without its provider: "google/gemini-3-pro-image" becomes "gemini-3-pro-image". */
export function shortModel(id: string): string {
	return id.split('/').pop() || id;
}

/** A chat model's price, "Free" or "$0.3 in, $1.2 out per million tokens". */
export function priceLabel(m: { free: boolean; pricing: { prompt: number; completion: number } }): string {
	if (m.free) return 'Free';
	const perM = (usd: number) => `$${+(usd * 1e6).toFixed(2)}`;
	return `${perM(m.pricing.prompt)} in, ${perM(m.pricing.completion)} out per million tokens`;
}

/**
 * A model's name and whether it is free or paid, "Gemma 4 (free)". OpenRouter's names for free models already end
 * in "(free)", and a model known only by its id ends in ":free"; either is dropped first.
 */
export function priceTagged(name: string, free: boolean): string {
	return `${name.replace(/(\s*\(free\)|:free)\s*$/i, '')} (${free ? 'free' : 'paid'})`;
}

/** An image's aspect ratio and resolution, e.g. "16:9, 2K", or "defaults" when neither was set. */
export function settingsLabel(settings: { aspect_ratio?: string; resolution?: string }): string {
	return [settings.aspect_ratio, settings.resolution].filter(Boolean).join(', ') || 'defaults';
}
