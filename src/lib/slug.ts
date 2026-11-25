/** Lowercase kebab-case for file names: ASCII letters, digits and single hyphens, at most `max` characters. */
export function slugify(text: string, max = 60): string {
	const slug = text
		.normalize('NFKD')
		.replace(/[̀-ͯ]/g, '')
		.toLowerCase()
		.replace(/[^a-z0-9]+/g, '-')
		.replace(/^-+|-+$/g, '');
	if (slug.length <= max) return slug;
	const cut = slug.slice(0, max + 1);
	const lastHyphen = cut.lastIndexOf('-');
	return (lastHyphen > max / 2 ? cut.slice(0, lastHyphen) : slug.slice(0, max)).replace(/-+$/, '');
}

/**
 * A reference's label in kebab case, as it is saved after a rename and named in prompts: no image extension,
 * and the app's own "Image #3" (a session image put on the board) becomes "result-3". Empty when nothing usable is left.
 */
export function refLabel(label: string): string {
	const text = label.trim().replace(/\.(png|jpe?g|webp|gif)$/i, '');
	const result = /^image #(\d+)$/i.exec(text);
	return result ? `result-${result[1]}` : slugify(text);
}

/** Local time as yyyymmdd-hhmmss. */
export function timestamp(d: Date): string {
	const p = (n: number) => String(n).padStart(2, '0');
	return `${d.getFullYear()}${p(d.getMonth() + 1)}${p(d.getDate())}-${p(d.getHours())}${p(d.getMinutes())}${p(d.getSeconds())}`;
}

/** "<title-in-kebab-case>-<yyyymmdd-hhmmss>", using the model name when there is no usable title. */
export function outputBaseName(title: string | undefined, model: string, when: Date): string {
	const name = slugify(title ?? '') || slugify(model.split('/').pop() ?? '') || 'image';
	return `${name}-${timestamp(when)}`;
}

/** A short title from the first words of a text, for when no model wrote one. */
export function fallbackTitle(text: string, words = 6): string {
	return text.trim().split(/\s+/).slice(0, words).join(' ');
}
