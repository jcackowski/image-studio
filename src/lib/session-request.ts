import { applyRefine } from './prompt';
import type { Aspect, Draft, KeepItem } from './types';

export interface MessageInput {
	/** The message, sent word for word as the prompt. */
	text: string;
	title?: string;
	/** The current image as a reference (its ref id) and its number in the session, or null before the first image. */
	current: { ref: string; seq: number } | null;
	/** Board references ticked for this message, in board order. */
	refIds: string[];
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
		references: refIds.map((id) => ({ id, role: 'other' as const, note: '' })),
		suggested: input.suggested ?? {},
		questions: [],
		...(input.current && input.keep?.length ? { keep: { ref: input.current.ref, items: input.keep } } : {})
	};
	return { draft: input.current ? applyRefine(draft, input.current.ref, input.current.seq, input.pins) : draft, refIds };
}
