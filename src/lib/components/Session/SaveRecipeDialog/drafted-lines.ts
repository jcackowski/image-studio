import { ASPECTS } from '#lib/types.ts';
import type { Aspect, KeepItem } from '#lib/types.ts';

/** The aspects of lines with nothing written yet: what drafting is asked to describe. */
export function emptyAspects(lines: readonly KeepItem[]): Aspect[] {
	return lines.filter((l) => !l.detail.trim()).map((l) => l.aspect);
}

/**
 * Puts drafted lines into the lines being edited: a drafted aspect fills its line when that line is still empty,
 * and is added when the aspect has no line. Text written meanwhile is never replaced. Returns the aspects filled
 * and the ones kept as written; the new lines are in aspect order after the existing ones.
 */
export function mergeDrafted(lines: KeepItem[], drafted: readonly KeepItem[]): { filled: Aspect[]; kept: Aspect[] } {
	const filled: Aspect[] = [];
	const kept: Aspect[] = [];
	const added: KeepItem[] = [];
	for (const d of drafted) {
		const detail = d.detail.trim();
		if (!detail) continue;
		const line = lines.find((l) => l.aspect === d.aspect);
		if (!line) {
			added.push({ aspect: d.aspect, detail });
			filled.push(d.aspect);
		} else if (!line.detail.trim()) {
			line.detail = detail;
			filled.push(d.aspect);
		} else kept.push(d.aspect);
	}
	added.sort((a, b) => ASPECTS.indexOf(a.aspect) - ASPECTS.indexOf(b.aspect));
	lines.push(...added);
	return { filled, kept };
}
