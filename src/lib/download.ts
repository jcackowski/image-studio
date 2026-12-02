/** What Download saves: the library file as it is, or the image converted to PNG, JPEG or WebP. */
export type DownloadFormat = 'original' | 'png' | 'jpg' | 'webp';

export interface DownloadChoice {
	format: DownloadFormat;
	/** 10 to 100, used for JPEG and WebP. */
	quality: number;
}

export const DEFAULT_CHOICE: DownloadChoice = { format: 'original', quality: 85 };
export const MIN_QUALITY = 10;
export const MAX_QUALITY = 100;

export const FORMAT_LABEL: Record<Exclude<DownloadFormat, 'original'>, string> = { png: 'PNG', jpg: 'JPEG', webp: 'WebP' };

/** The library file's type from its name ("png", "jpg", "webp" or "gif"), jpeg spelled jpg. */
export function storedExt(path: string): string {
	return (path.split('.').pop() ?? '').toLowerCase().replace('jpeg', 'jpg');
}

/** The type's name for people: PNG, JPEG, WebP, GIF. */
export function typeLabel(ext: string): string {
	return ext in FORMAT_LABEL ? FORMAT_LABEL[ext as keyof typeof FORMAT_LABEL] : ext.toUpperCase();
}

/**
 * Whether the image has to be re-encoded. Original never is, and PNG from a PNG isn't (it is lossless, so the
 * file itself is the answer). JPEG and WebP always are, even from the same type, since the quality was chosen.
 */
export function needsConversion(stored: string, format: DownloadFormat): boolean {
	if (format === 'original') return false;
	return !(format === 'png' && stored === 'png');
}

/** The downloaded file's name: the library file's name with the chosen format's extension. */
export function downloadName(path: string, format: DownloadFormat): string {
	const name = path.split('/').pop() || 'image.png';
	if (format === 'original') return name;
	const dot = name.lastIndexOf('.');
	return `${dot > 0 ? name.slice(0, dot) : name}.${format}`;
}

/** The remembered choice from its stored text; anything unreadable gives the default. */
export function parseChoice(text: string | null): DownloadChoice {
	try {
		const v = JSON.parse(text ?? '') as Partial<DownloadChoice>;
		const format = (['original', 'png', 'jpg', 'webp'] as const).find((f) => f === v.format) ?? DEFAULT_CHOICE.format;
		const q = typeof v.quality === 'number' && Number.isFinite(v.quality) ? Math.round(v.quality) : DEFAULT_CHOICE.quality;
		return { format, quality: Math.min(MAX_QUALITY, Math.max(MIN_QUALITY, q)) };
	} catch {
		return { ...DEFAULT_CHOICE };
	}
}
