import { ASPECT_INFO } from '#lib/config.ts';
import { recipeKeep } from '#lib/keep.ts';
import { candidates, keepPlan, recipeLines, sendOrder, type Candidate, type KeepLine, type KeepPlan, type RecipeLines } from '#lib/request-plan.ts';
import { refLabel } from '#lib/slug.ts';
import { guideNote, marksPrompt, type Mark } from '#lib/marks.ts';
import type { Draft, DraftReference, KeepEntry, RecipeUse, Session, SessionItem, Setup, Shape, UiChoices, Working } from '#lib/types.ts';

/*
 * The next message of a session, worked out from the session alone: what it works on, which references it
 * sends and in what order, and its Keep lines. The UI shows it (badges, the Working on header), and Send,
 * the estimate, Clean up and Plan all build what they send from it, so what is shown is what is sent.
 */

/** What the last Clean up wrote that matters for sending: its suggestions, and the image it was written for. */
export interface CleanupNotes {
	model: string;
	suggested: Draft['suggested'];
	/** The working image's uid when the cleanup ran, or null when there was none. */
	forCurrent: string | null;
}

/**
 * The suggestions a message is sent with, and the cleanup that wrote its prompt. A message about an image keeps that
 * image's aspect and resolution unless you ask for others (askedShape); a cleanup's suggested shape was already put
 * into your choice when it ran. A cleanup written for another image is ignored.
 */
export function fromCleanup(
	current: { key: string; settings: { aspect_ratio?: string; resolution?: string } } | null,
	cleaned: CleanupNotes | null
): { suggested: Draft['suggested']; cleanedBy?: string } {
	const suggested: Draft['suggested'] = {};
	if (current?.settings.aspect_ratio) suggested.aspect_ratio = current.settings.aspect_ratio;
	if (current?.settings.resolution) suggested.resolution = current.settings.resolution;
	if (!cleaned || cleaned.forCurrent !== (current?.key ?? null)) return { suggested };
	return { suggested, cleanedBy: cleaned.model };
}

/**
 * The aspect ratio and resolution the next message asks for: a new image the session's shape for new images; a
 * marked change none, since each crop asks for its own; a whole-image change or restyle `reshape`, whose empty
 * values keep the working image's (see fromCleanup).
 */
export function askedShape(next: { working: boolean; marked: boolean; newImage: Shape; reshape: Shape }): Shape {
	if (!next.working) return next.newImage;
	return next.marked ? { aspect: '', resolution: '' } : next.reshape;
}

/**
 * Whether a new image's shape is settled before Send: you chose every field the model offers (aspect, resolution)
 * yourself. A model that offers neither has nothing to choose.
 */
export function shapeSettled(chosen: { aspect: boolean; resolution: boolean }, offers: { aspect: readonly string[]; resolution: readonly string[] }): boolean {
	return (offers.aspect.length === 0 || chosen.aspect) && (offers.resolution.length === 0 || chosen.resolution);
}

/** An aspect ratio and resolution as request choices; empty ones are left out. */
export function uiChoices(c: Shape): UiChoices {
	return { ...(c.aspect ? { aspect_ratio: c.aspect } : {}), ...(c.resolution ? { resolution: c.resolution } : {}) };
}

/** A reference the next message may send, with what the UI needs to show it. */
export interface PlannedRef extends Candidate {
	/** How the UI names it: "#4" for the working image, otherwise its label. */
	name: string;
	/** The recipe it comes from, by name; null for the working image and board references. */
	recipeName: string | null;
	/** Its image in the library folder: the working image's own file, or the reference's file in refs/. */
	path: string;
	/** The checksum the working image's file must match; null for references. */
	sha256: string | null;
}

/** A reference that is sent: `badge` is its number in the request ("Image 2"), which the prompt uses too. */
export type SentRef = PlannedRef & { badge: number };

/** A Keep line as the UI shows it: the aspect's label and its recipe's name. */
export interface PlannedKeepLine extends KeepLine {
	label: string;
	sourceName: string;
}

export interface NextMessageInput {
	session: Pick<Session, 'working' | 'restyle' | 'references' | 'refsOff' | 'recipes'>;
	/** The session's live images, numbered (sessionItems). */
	items: readonly SessionItem[];
	/** The most references the image model takes (0 when it takes none or isn't known). */
	maxRefs: number;
	/** The last Clean up, whose suggestions are used when it was written for the working image. */
	cleaned: CleanupNotes | null;
}

/** The next message's plan: see nextMessage. */
export interface NextMessage {
	/**
	 * The image it changes and its reference id (the SHA-256 of its file, as refs/ stores it). Null for a new shot, or
	 * when the image it named is no longer in the session.
	 */
	working: { item: SessionItem; ref: string } | null;
	/** The recipe it restyles the working image with (see Session.restyle), or null. */
	restyle: { id: string; name: string } | null;
	/** True when the session works on an image that isn't among its live images; the message then starts a new shot. */
	missing: boolean;
	/** Every reference it could send, in the fixed order (working image, recipe references, board); see candidates. */
	order: PlannedRef[];
	/** What is sent, in request order, numbered by badge. */
	sent: SentRef[];
	/** What the image model's limit leaves out, from the end of the fixed order. */
	dropped: PlannedRef[];
	/** What it keeps, as sent: every recipe's lines for a new image, the restyling recipe's for a restyle, else none. */
	keep: KeepEntry[];
	/** The Keep lines in aspect order, each with its source's name. */
	lines: PlannedKeepLine[];
	/** The Keep block as the request builder takes it. */
	keepPlan: KeepPlan;
	/** The session's recipes, as records store them. */
	recipes: RecipeUse[];
	/** Aspect ratio and resolution the message suggests (your own choices still win); see fromCleanup. */
	suggested: Draft['suggested'];
	/** The model whose cleanup is used, or null. */
	cleanedBy: string | null;
	/** True for marked changes (markedMessage): the working image is edited only in its marked areas. */
	marked: boolean;
}

/**
 * Every reference a message about `item` (or a new shot, when null) could send, in the fixed order: the working image,
 * then the recipes' references and the board's, without those switched off (candidates in request-plan.ts).
 */
function plannedOrder(session: NextMessageInput['session'], item: SessionItem | null): PlannedRef[] {
	const ref = item ? item.sha256[0] : null;
	const names = new Map(session.recipes.map((r) => [r.id, r.name]));
	const paths = new Map([...session.recipes.flatMap((r) => r.references), ...session.references].map((r) => [r.id, r.path]));
	return candidates({
		working: item && ref ? { ref, seq: item.seq } : null,
		recipes: session.recipes,
		board: session.references,
		refsOff: session.refsOff
	}).map((c) => {
		if (c.source === 'working') return { ...c, name: `#${item!.seq}`, recipeName: null, path: item!.files[0], sha256: ref };
		const recipeName = typeof c.source === 'object' ? (names.get(c.source.recipe) ?? null) : null;
		return { ...c, name: c.label, recipeName, path: paths.get(c.id) ?? '', sha256: null };
	});
}

/**
 * Works out the next message from a session: its working image (looked up among `items`), always sent as the image
 * to edit; the references in the fixed order cut at `maxRefs` and sorted by role (request-plan.ts); and the recipe
 * lines, which go with a new image, or with a restyle of the working image, but not with other changes to it.
 */
export function nextMessage(input: NextMessageInput): NextMessage {
	const { session } = input;
	const w = session.working;
	const item = w.kind === 'image' ? (input.items.find((i) => i.uid === w.result) ?? null) : null;
	const ref = item ? item.sha256[0] : null;
	const restyling = item && session.restyle !== null ? (session.recipes.find((r) => r.id === session.restyle) ?? null) : null;
	const keep = !item ? recipeKeep(session.recipes) : restyling ? recipeKeep([restyling]) : [];
	const notes = fromCleanup(item ? { key: item.uid, settings: item.settings } : null, input.cleaned);
	const order = plannedOrder(session, item);
	const { sent, dropped } = sendOrder(order, input.maxRefs, 0);

	const plan = keepPlan({ keep, recipes: session.recipes });
	const lines = plan.lines.map((l) => ({ ...l, label: ASPECT_INFO[l.aspect].label, sourceName: l.from.name }));

	return {
		working: item && ref ? { item, ref } : null,
		restyle: restyling ? { id: restyling.id, name: restyling.name } : null,
		missing: w.kind === 'image' && !item,
		order,
		sent,
		dropped,
		keep,
		lines,
		keepPlan: plan,
		recipes: session.recipes.map((r) => ({ id: r.id, version: r.version })),
		suggested: notes.suggested,
		cleanedBy: notes.cleanedBy ?? null,
		marked: false
	};
}

/** How many images lead marked changes in a fixed order: the image to edit, then its guide. */
export const MARKED_LEAD = 2;

/** The id the guide for marked changes is planned under until Send draws and saves it (the preview needs only the order). */
export const GUIDE_PLACEHOLDER = 'marks-guide';

/**
 * The next message as marked changes: the working image, as the image to edit, and the guide (the image with the
 * marked areas outlined; `guide` is null until Send saves it) always as Image 1 and 2, then the references switched
 * on, as nextMessage orders them, cut at what the model takes after those two. Keep and recipe lines are set aside,
 * and the image keeps its own aspect ratio and resolution. Without a working image it is the usual next message.
 */
export function markedMessage(input: NextMessageInput, guide: { id: string; path: string } | null): NextMessage {
	const w = input.session.working;
	const item = w.kind === 'image' ? (input.items.find((i) => i.uid === w.result) ?? null) : null;
	if (!item) return nextMessage(input);
	const ref = item.sha256[0];
	const head: PlannedRef[] = [
		{ id: ref, label: '', role: 'edit-target', note: `result #${item.seq}, to be changed`, source: 'working', name: `#${item.seq}`, recipeName: null, path: item.files[0], sha256: ref },
		{ id: guide?.id ?? GUIDE_PLACEHOLDER, label: 'marks', role: 'other', note: guideNote(1), source: 'guide', name: 'marks', recipeName: null, path: guide?.path ?? '', sha256: null }
	];
	const order = [...head, ...plannedOrder(input.session, item).filter((r) => r.source !== 'working')];
	const { sent, dropped } = sendOrder(order, input.maxRefs, MARKED_LEAD);
	return {
		working: { item, ref },
		restyle: null,
		missing: false,
		order,
		sent,
		dropped,
		keep: [],
		lines: [],
		keepPlan: { lines: [], notes: [] },
		recipes: [],
		suggested: fromCleanup({ key: item.uid, settings: item.settings }, null).suggested,
		cleanedBy: fromCleanup({ key: item.uid, settings: item.settings }, input.cleaned).cleanedBy ?? null,
		marked: true
	};
}

/** True when a plan for marked changes sends the image and its guide, so it can be sent (references may be cut). */
export function markedSendable(plan: NextMessage): boolean {
	return plan.marked && ['working', 'guide'].every((s) => plan.sent.some((r) => r.source === s));
}

/** The prompt marked changes send: the changes and the note for all of them, with the images' numbers in the request. */
export function markedText(plan: NextMessage, marks: readonly Mark[], note: string): string {
	const image = plan.sent.find((r) => r.source === 'working')?.badge ?? 1;
	const guide = plan.sent.find((r) => r.source === 'guide')?.badge ?? 2;
	return marksPrompt(marks, note, image, guide);
}

/** What the next message works on, as a Setup records it. */
export function sentWorking(plan: NextMessage): Working {
	return plan.working ? { kind: 'image', result: plan.working.item.uid } : { kind: 'new-shot' };
}

/**
 * The image request for a message: the draft (its prompt is the text, word for word; earlier messages are not
 * included), every reference in the fixed order, and what records store. References are named by their labels in
 * kebab case (the working image is not named), and a recipe reference without a note gets its recipe's name.
 * The request builder cuts and sorts the references for the model it sends to, as nextMessage did for the UI, keeping
 * the first `lead` in place (marked changes' image and guide).
 */
export function messageRequest(plan: NextMessage, text: string, title?: string) {
	const references: DraftReference[] = plan.order.map((r) => {
		const label = r.source === 'working' ? '' : refLabel(r.label);
		return { id: r.id, role: r.role, note: r.note.trim() || (r.recipeName ?? ''), ...(label ? { label } : {}) };
	});
	const draft: Draft = { ...(title ? { title } : {}), prompt: text.trim(), references, suggested: plan.suggested, questions: [] };
	return {
		draft,
		refIds: plan.order.map((r) => r.id),
		lead: plan.marked ? MARKED_LEAD : 0,
		keepPlan: plan.keepPlan,
		keep: plan.keep,
		recipes: plan.recipes,
		parentId: plan.working?.item.uid ?? null
	};
}

/** What a sent message records: the plan's working image, Keep and recipes, and what the image request actually used. */
export function messageSetup(plan: NextMessage, sent: { refIds: string[]; model: string; settings: Record<string, string> }): Setup {
	const guide = plan.marked ? (plan.sent.find((r) => r.source === 'guide')?.id ?? null) : null;
	return { working: sentWorking(plan), keep: plan.keep, refIds: [...sent.refIds], guide, recipes: plan.recipes, model: sent.model, settings: { ...sent.settings } };
}

/**
 * What Clean up is sent: the same images as the image request, in the same order, so "image N" means the same
 * image to both. With a working image that is sent, the reply is an instruction for what to change in it
 * (`edit`). `recipes` are the recipe lines and notes the message is sent with, which the rewrite must not contradict.
 */
export function cleanupInput(plan: NextMessage): { refs: SentRef[]; edit: boolean; recipes: RecipeLines } {
	const ref = plan.working?.ref;
	const sendsWorking = ref !== undefined && plan.sent.some((r) => r.id === ref);
	return { refs: plan.sent, edit: sendsWorking, recipes: recipeLines(plan.keepPlan) };
}
