import { ASPECT_INFO, ROLE_ORDER } from '#lib/config.ts';
import { refinedRef } from '#lib/prompt.ts';
import { ASPECTS } from '#lib/types.ts';
import type { Aspect, KeepEntry, Ref, RefRole, SessionRecipe } from '#lib/types.ts';

/*
 * Request shaping: which images a message sends and in what order, and which Keep lines go with them.
 * The request builder, the reference badges and the Working on header all read it, so what is shown is what is sent.
 */

/**
 * Where a reference comes from: the image being worked on, the session's board, one of the session's recipes, or
 * the guide for marked changes (the working image with the marked areas outlined).
 */
export type CandidateSource = 'working' | 'board' | 'guide' | { recipe: string };

/** A reference that may be sent with the next message. */
export interface Candidate {
	id: string;
	/** Kebab case; empty for the working image. */
	label: string;
	role: RefRole;
	note: string;
	source: CandidateSource;
}

export interface CandidatesInput {
	/** The working image as a reference (its ref id) and its number in the session, or null for a new shot. */
	working: { ref: string; seq: number } | null;
	recipes: readonly SessionRecipe[];
	/** The session's board, in board order. */
	board: readonly Ref[];
	/** Board or recipe reference ids left out of the next message. */
	refsOff: readonly string[];
}

/**
 * The references a message could send, in the fixed order: the working image, then the references of
 * the session's recipes (in recipe order), then the board (in board order). References in `refsOff` are left out,
 * except the working image, and a reference that appears twice is kept where it first appears. A working image is
 * always the image to edit (see refinedRef).
 */
export function candidates(input: CandidatesInput): Candidate[] {
	const out: Candidate[] = [];
	const seen = new Set<string>();
	const add = (c: Candidate) => {
		if (seen.has(c.id)) return;
		seen.add(c.id);
		out.push(c);
	};
	if (input.working) {
		const mine = refinedRef(input.working.ref, input.working.seq);
		add({ id: mine.id, label: '', role: mine.role, note: mine.note, source: 'working' });
	}
	const usable = (r: Ref) => !input.refsOff.includes(r.id);
	for (const recipe of input.recipes) {
		for (const r of recipe.references.filter(usable)) {
			add({ id: r.id, label: r.label, role: r.role, note: r.note, source: { recipe: recipe.id } });
		}
	}
	for (const r of input.board.filter(usable)) add({ id: r.id, label: r.label, role: r.role, note: r.note, source: 'board' });
	return out;
}

/**
 * What is sent: the first `max` references in the order given (the fixed order from `candidates`), the rest
 * dropped; then the sent ones sorted by role (ROLE_ORDER, keeping the given order within a role). The first `lead`
 * of them (the image to edit and the guide of marked changes) stay first, in their order, and are the last dropped.
 * That list is the request order, and each sent reference's badge is its 1-based place in it.
 */
export function sendOrder<T extends { role: RefRole }>(list: readonly T[], max: number, lead: number): { sent: (T & { badge: number })[]; dropped: T[] } {
	const cut = Math.max(0, max);
	const head = list.slice(0, lead);
	const rest = list.slice(lead);
	const room = Math.max(0, cut - head.length);
	const sorted = rest
		.slice(0, room)
		.map((item, index) => ({ item, index }))
		.sort((a, b) => ROLE_ORDER.indexOf(a.item.role) - ROLE_ORDER.indexOf(b.item.role) || a.index - b.index)
		.map(({ item }) => item);
	const sent = [...head.slice(0, cut), ...sorted].map((item, i) => ({ ...item, badge: i + 1 }));
	return { sent, dropped: [...head.slice(cut), ...rest.slice(room)] };
}

/** One line of the Keep block: an aspect, how it looks, and the recipe it comes from. */
export interface KeepLine {
	aspect: Aspect;
	detail: string;
	from: { kind: 'recipe'; id: string; name: string };
}

/** A recipe's free-text notes, sent under the Keep block after its lines. */
export interface RecipeNote {
	recipe: string;
	name: string;
	text: string;
}

/** What the Keep block is built from. */
export interface KeepPlan {
	lines: KeepLine[];
	notes: RecipeNote[];
}

export interface KeepPlanInput {
	/** The Keep list as sent (see recipeKeep). */
	keep: readonly KeepEntry[];
	recipes: readonly SessionRecipe[];
}

/**
 * The Keep lines in aspect order: each kept aspect takes its recipe's Always line. Notes come from each recipe
 * that has a line, in recipe order.
 */
export function keepPlan(input: KeepPlanInput): KeepPlan {
	const byId = new Map(input.recipes.map((r) => [r.id, r]));
	const lines: KeepLine[] = [];
	for (const aspect of ASPECTS) {
		for (const entry of input.keep.filter((e) => e.aspect === aspect)) {
			if (entry.from.kind !== 'recipe') continue;
			const recipe = byId.get(entry.from.id);
			if (!recipe) continue;
			for (const item of recipe.always.filter((k) => k.aspect === aspect && k.detail.trim() !== '')) {
				lines.push({ aspect, detail: item.detail, from: { kind: 'recipe', id: recipe.id, name: recipe.name } });
			}
		}
	}
	const used = new Set(lines.map((l) => l.from.id));
	const notes = input.recipes
		.filter((r) => used.has(r.id) && r.notes.trim() !== '')
		.map((r) => ({ recipe: r.id, name: r.name, text: r.notes }));
	return { lines, notes };
}

/** The recipe lines a message is sent with, as Clean up and Plan are told them so they don't contradict them. */
export interface RecipeLines {
	/** The Keep lines that come from recipes, in aspect order; `recipe` is the recipe's name. */
	lines: { aspect: Aspect; detail: string; recipe: string }[];
	/** The notes of the recipes those lines come from. */
	notes: { recipe: string; text: string }[];
}

/** The recipe lines of a Keep plan: what the Keep block will say from recipes. */
export function recipeLines(plan: KeepPlan): RecipeLines {
	return {
		lines: plan.lines.map((l) => ({ aspect: l.aspect, detail: l.detail, recipe: l.from.name })),
		notes: plan.notes.map((n) => ({ recipe: n.name, text: n.text }))
	};
}

/** Recipe lines as text for a chat model: "- Subject (Mara): …" per line, then "Mara: …" per note. */
export function recipeLinesText(r: RecipeLines): string[] {
	const sentence = (t: string) => {
		const s = t.trim().replace(/\s+/g, ' ');
		return /[.!?]$/.test(s) ? s : `${s}.`;
	};
	return [
		...r.lines.map((l) => `- ${ASPECT_INFO[l.aspect].label} (${l.recipe}): ${l.detail.trim().replace(/[.\s]+$/, '')}`),
		...r.notes.filter((n) => n.text.trim() !== '').map((n) => `${n.recipe}: ${sentence(n.text)}`)
	];
}
