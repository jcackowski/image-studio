import { applyRefine } from '#lib/prompt.ts';
import { refLabel } from '#lib/slug.ts';
import type { Aspect, Draft, KeepItem, UiChoices } from '#lib/types.ts';

export interface MessageInput {
	/** The message, sent word for word as the prompt. */
	text: string;
	title?: string;
	/** The current image as a reference (its ref id) and its number in the session, or null before the first image. */
	current: { ref: string; seq: number } | null;
	/** Board references ticked for this message, in board order. */
	refIds: string[];
	/** Board labels by reference id, named in the prompt in kebab case. */
	labels?: Record<string, string>;
	/** Aspects of the current image to keep; ignored without a current image. */
	pins: Aspect[];
	/** Descriptions of pinned aspects written by a cleanup; a pin without one points at the image. */
	keep?: KeepItem[];
	/** Aspect ratio and resolution a cleanup suggested; your own choices still win. */
	suggested?: Draft['suggested'];
}

/**
 * The draft a chat message is sent as. The message is the prompt; earlier messages and prompts are not
 * included. With a current image, it goes first and its role and Keep block follow the pins (applyRefine).
 * Returns the draft and the reference ids in request order.
 */
export function messageDraft(input: MessageInput): { draft: Draft; refIds: string[] } {
	const board = input.refIds.filter((id, i, all) => all.indexOf(id) === i && id !== input.current?.ref);
	const refIds = input.current ? [input.current.ref, ...board] : board;
	const draft: Draft = {
		...(input.title ? { title: input.title } : {}),
		prompt: input.text.trim(),
		references: refIds.map((id) => {
			const label = id === input.current?.ref ? '' : refLabel(input.labels?.[id] ?? '');
			return { id, role: 'other' as const, note: '', ...(label ? { label } : {}) };
		}),
		suggested: input.suggested ?? {},
		questions: [],
		...(input.current && input.keep?.length ? { keep: { ref: input.current.ref, items: input.keep } } : {})
	};
	return { draft: input.current ? applyRefine(draft, input.current.ref, input.current.seq, input.pins) : draft, refIds };
}

/** The aspect ratio and resolution you chose for a message, as request choices; empty ones are left out. */
export function uiChoices(c: { aspect: string; resolution: string }): UiChoices {
	return { ...(c.aspect ? { aspect_ratio: c.aspect } : {}), ...(c.resolution ? { resolution: c.resolution } : {}) };
}

/** The board's references ticked for the next message, in board order. */
export function tickedRefs(refs: { id: string }[], refsOff: string[]): string[] {
	return refs.filter((r) => !refsOff.includes(r.id)).map((r) => r.id);
}

/** What the last Clean up wrote that matters for sending: its Keep descriptions and suggestions, and the image it was written for. */
export interface CleanupNotes {
	model: string;
	keep: KeepItem[];
	suggested: Draft['suggested'];
	/** The current image's key when the cleanup ran, or null before the first image. */
	forCurrent: string | null;
}

/**
 * The Keep descriptions and suggestions a message is sent with. A refinement keeps the current image's aspect and
 * resolution unless a cleanup written for that same image suggested others; a cleanup for another image is ignored.
 */
export function fromCleanup(
	current: { key: string; settings: { aspect_ratio?: string; resolution?: string } } | null,
	cleaned: CleanupNotes | null
): { keep: KeepItem[]; suggested: Draft['suggested']; cleanedBy?: string } {
	const same: Draft['suggested'] = {};
	if (current?.settings.aspect_ratio) same.aspect_ratio = current.settings.aspect_ratio;
	if (current?.settings.resolution) same.resolution = current.settings.resolution;
	if (!cleaned || cleaned.forCurrent !== (current?.key ?? null)) return { keep: [], suggested: same };
	const suggested = { ...same };
	if (cleaned.suggested.aspect_ratio) suggested.aspect_ratio = cleaned.suggested.aspect_ratio;
	if (cleaned.suggested.resolution) suggested.resolution = cleaned.suggested.resolution;
	return { keep: cleaned.keep, suggested, cleanedBy: cleaned.model };
}
