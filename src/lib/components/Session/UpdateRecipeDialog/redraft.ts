import type { Aspect, KeepItem } from '#lib/types.ts';

/**
 * Puts redrafted lines in place of the ones being edited: a line still as it was when drafting started (`before`)
 * takes the drafted text; a line edited meanwhile is kept. Returns the aspects replaced and the ones kept.
 */
export function applyRedraft(lines: KeepItem[], before: ReadonlyMap<Aspect, string>, drafted: readonly KeepItem[]): { replaced: Aspect[]; kept: Aspect[] } {
	const replaced: Aspect[] = [];
	const kept: Aspect[] = [];
	for (const d of drafted) {
		const detail = d.detail.trim();
		const line = lines.find((l) => l.aspect === d.aspect);
		if (!detail || !line) continue;
		if (line.detail === (before.get(d.aspect) ?? line.detail)) {
			line.detail = detail;
			replaced.push(d.aspect);
		} else kept.push(d.aspect);
	}
	return { replaced, kept };
}
