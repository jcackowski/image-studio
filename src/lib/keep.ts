import { ASPECT_INFO } from '#lib/config.ts';
import { ASPECTS } from '#lib/types.ts';
import type { Aspect, KeepEntry, KeepSource } from '#lib/types.ts';

/*
 * The Keep list: which aspects the next image keeps and where each comes from. At most one entry per aspect,
 * except subject, which may come from several recipes (one per character) but never from the image and a
 * recipe together. Every function returns a new list in the fixed aspect order (ASPECTS); subject entries
 * keep the order they were added in.
 */

function sameSource(a: KeepSource, b: KeepSource): boolean {
	return a.kind === 'image' ? b.kind === 'image' : b.kind === 'recipe' && a.id === b.id;
}

/** The list in aspect order; entries of the same aspect stay in the order given. */
function ordered(keep: readonly KeepEntry[]): KeepEntry[] {
	return keep
		.map((entry, index) => ({ entry, index }))
		.sort((a, b) => ASPECTS.indexOf(a.entry.aspect) - ASPECTS.indexOf(b.entry.aspect) || a.index - b.index)
		.map((x) => x.entry);
}

function sourceName(source: KeepSource): string {
	return source.kind === 'image' ? 'the image' : `recipe ${source.id}`;
}

/**
 * A plain description of what is wrong with a Keep list, or null when it is valid. Image entries need an image
 * to work on; recipe entries need the recipe to be one of `recipeIds`.
 */
export function checkKeep(keep: readonly KeepEntry[], ctx: { hasImage: boolean; recipeIds: string[] }): string | null {
	const seen = new Map<Aspect, KeepSource[]>();
	for (const entry of keep) {
		if (!(ASPECTS as readonly string[]).includes(entry.aspect)) return `Unknown aspect "${String(entry.aspect)}".`;
		const label = ASPECT_INFO[entry.aspect].label;
		const from = entry.from as KeepSource | undefined;
		if (from?.kind === 'image') {
			if (!ctx.hasImage) return `${label} is kept from the image, but there is no image to work on.`;
		} else if (from?.kind === 'recipe') {
			if (typeof from.id !== 'string' || !ctx.recipeIds.includes(from.id)) {
				return `${label} is kept from recipe ${String(from.id)}, which is not in the session.`;
			}
		} else {
			return `${label} has an unknown source.`;
		}
		const sources = seen.get(entry.aspect) ?? [];
		if (sources.some((s) => sameSource(s, from))) return `${label} is kept from ${sourceName(from)} more than once.`;
		if (entry.aspect !== 'subject' && sources.length > 0) return `${label} has more than one source.`;
		if (entry.aspect === 'subject' && sources.length > 0 && (from.kind === 'image' || sources.some((s) => s.kind === 'image'))) {
			return 'Subject is kept from the image and from a recipe at the same time.';
		}
		seen.set(entry.aspect, [...sources, from]);
	}
	return null;
}

/**
 * Sets where an aspect comes from; null turns it off. A recipe source for subject is added beside the other
 * recipes and replaces the image; any other source replaces what the aspect had.
 */
export function setSource(keep: readonly KeepEntry[], aspect: Aspect, source: KeepSource | null): KeepEntry[] {
	if (source === null) return ordered(keep.filter((e) => e.aspect !== aspect));
	if (aspect === 'subject' && source.kind === 'recipe') {
		const rest = keep.filter((e) => e.aspect !== aspect || e.from.kind === 'recipe');
		if (rest.some((e) => e.aspect === aspect && sameSource(e.from, source))) return ordered(rest);
		return ordered([...rest, { aspect, from: { ...source } }]);
	}
	return ordered([...keep.filter((e) => e.aspect !== aspect), { aspect, from: { ...source } }]);
}

/** Removes one source of an aspect, such as one of several recipes keeping the subject. */
export function removeSource(keep: readonly KeepEntry[], aspect: Aspect, source: KeepSource): KeepEntry[] {
	return ordered(keep.filter((e) => e.aspect !== aspect || !sameSource(e.from, source)));
}

/** Turns a recipe on: the aspects it covers switch to it (subject joins any other recipes and replaces the image). */
export function recipeOn(keep: readonly KeepEntry[], recipeId: string, aspects: readonly Aspect[]): KeepEntry[] {
	const source: KeepSource = { kind: 'recipe', id: recipeId };
	return aspects.reduce<KeepEntry[]>((list, aspect) => setSource(list, aspect, source), ordered(keep));
}

/** Turns a recipe off: its aspects become off. Nothing they had before is restored. */
export function recipeOff(keep: readonly KeepEntry[], recipeId: string): KeepEntry[] {
	return ordered(keep.filter((e) => e.from.kind !== 'recipe' || e.from.id !== recipeId));
}

/** Restyle: the ticked aspects switch to the recipe, even those kept from the image; the rest stay as they are. */
export function restyle(keep: readonly KeepEntry[], recipeId: string, aspects: readonly Aspect[]): KeepEntry[] {
	return recipeOn(keep, recipeId, aspects);
}

/** Starting a new shot: there is no image yet, so nothing is kept from one. Recipe entries stay. */
export function newShot(keep: readonly KeepEntry[]): KeepEntry[] {
	return ordered(keep.filter((e) => e.from.kind !== 'image'));
}

/** The aspects kept from the image, in aspect order. */
export function fromImage(keep: readonly KeepEntry[]): Aspect[] {
	return ASPECTS.filter((a) => keep.some((e) => e.aspect === a && e.from.kind === 'image'));
}
