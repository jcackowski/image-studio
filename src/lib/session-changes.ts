import { nearestAspect, ratioOf } from '#lib/aspect.ts';
import { DEFAULTS } from '#lib/config.ts';
import { refLabel } from '#lib/slug.ts';
import { FORMATS, REF_ROLES } from '#lib/types.ts';
import type { ChatEntry, ChatMarker, ChatMessageEntry, Recipe, Ref, RefRole, Session, SessionPlan, SessionRecipe, Shape, Working } from '#lib/types.ts';

/*
 * Every change the app makes to a session, as pure functions: each takes a session and returns the next one,
 * which is valid (see sessionProblem), or throws an Error saying why the change can't be made. The page keeps
 * one session object and replaces it with what these return; saving writes it as it is.
 */

export const MAX_TITLE_LENGTH = 100;

/** Why a title can't be used, or null when it can. */
export function titleProblem(title: string): string | null {
	const t = title.trim();
	if (!t) return 'Enter a title for the session.';
	if (t.length > MAX_TITLE_LENGTH) return `Use at most ${MAX_TITLE_LENGTH} characters.`;
	return null;
}

/**
 * The rules between a session's fields: refsOff names only references the session has, and a restyle names one of
 * its recipes and has an image to restyle.
 */
export function sessionProblem(s: Pick<Session, 'working' | 'restyle' | 'recipes' | 'references' | 'refsOff'>): string | null {
	if (s.restyle !== null) {
		if (!s.recipes.some((r) => r.id === s.restyle)) return 'The recipe to restyle with is not in the session.';
		if (s.working.kind !== 'image') return 'There is no image to restyle.';
	}
	const board = s.references.map((r) => r.id);
	if (new Set(board).size !== board.length) return 'A reference is on the board more than once.';
	const known = new Set([...board, ...s.recipes.flatMap((r) => r.references.map((x) => x.id))]);
	if (new Set(s.refsOff).size !== s.refsOff.length) return 'A reference is left out more than once.';
	if (s.refsOff.some((id) => !known.has(id))) return 'A reference that is left out is not in the session.';
	return null;
}

function valid(s: Session): Session {
	const problem = sessionProblem(s);
	if (problem) throw new Error(problem);
	return s;
}

/** What a new session can start with; everything else gets a default. */
export type SessionInit = Partial<
	Pick<Session, 'title' | 'named' | 'working' | 'references' | 'refsOff' | 'recipes' | 'target' | 'newImage' | 'cleanupModel' | 'planModel' | 'plan' | 'chat'>
>;

/** A new session. It starts as a new shot, so its first message makes a new image. */
export function blankSession(workspace: string, id: string, now: string, init: SessionInit = {}): Session {
	return valid({
		format: FORMATS.session,
		id,
		workspace,
		title: init.title?.trim().slice(0, MAX_TITLE_LENGTH) ?? '',
		named: init.named ?? false,
		createdAt: now,
		updatedAt: now,
		trashedAt: null,
		working: init.working ?? { kind: 'new-shot' },
		references: init.references ?? [],
		refsOff: init.refsOff ?? [],
		recipes: init.recipes ?? [],
		restyle: null,
		target: init.target ?? '',
		newImage: init.newImage ?? DEFAULT_SHAPE,
		cleanupModel: init.cleanupModel ?? null,
		planModel: init.planModel ?? null,
		plan: init.plan ?? null,
		chat: init.chat ?? []
	});
}

// ---------- The references board ----------

/** Adds a reference at the end of the board. A reference already there is left as it is (`s` is returned). */
export function addRef(s: Session, ref: Pick<Ref, 'id' | 'path' | 'label'> & Partial<Pick<Ref, 'role' | 'note'>>): Session {
	if (s.references.some((r) => r.id === ref.id)) return s;
	const added: Ref = { id: ref.id, path: ref.path, label: ref.label, role: ref.role ?? 'other', note: ref.note ?? '' };
	return valid({ ...s, references: [...s.references, added] });
}

function boardRef(s: Session, id: string): Ref {
	const ref = s.references.find((r) => r.id === id);
	if (!ref) throw new Error('That reference is not on the board.');
	return ref;
}

function changeRef(s: Session, id: string, change: Partial<Pick<Ref, 'label' | 'role' | 'note'>>): Session {
	boardRef(s, id);
	return valid({ ...s, references: s.references.map((r) => (r.id === id ? { ...r, ...change } : r)) });
}

/** Takes a reference off the board; it is no longer left out either. */
export function removeRef(s: Session, id: string): Session {
	boardRef(s, id);
	return valid({ ...s, references: s.references.filter((r) => r.id !== id), refsOff: s.refsOff.filter((x) => x !== id) });
}

/** Renames a board reference; the label is saved in kebab case, as prompts name it. */
export function renameRef(s: Session, id: string, name: string): Session {
	const label = refLabel(name);
	if (!label) throw new Error('Use at least one letter or digit.');
	return changeRef(s, id, { label });
}

export function setRefRole(s: Session, id: string, role: RefRole): Session {
	if (!(REF_ROLES as readonly string[]).includes(role)) throw new Error(`Unknown role "${role}".`);
	return changeRef(s, id, { role });
}

/** Ticks a reference (board or recipe) for the next message, or leaves it out. */
export function setRefOn(s: Session, id: string, on: boolean): Session {
	const known = s.references.some((r) => r.id === id) || s.recipes.some((r) => r.references.some((x) => x.id === id));
	if (!known) throw new Error('That reference is not in the session.');
	const rest = s.refsOff.filter((x) => x !== id);
	return valid({ ...s, refsOff: on ? rest : [...rest, id] });
}

export function toggleRef(s: Session, id: string): Session {
	return setRefOn(s, id, s.refsOff.includes(id));
}

// ---------- Settings ----------

/** The aspect ratios and resolutions a model offers. */
export interface Offers {
	aspect: readonly string[];
	resolution: readonly string[];
}

/** What a new image is made at when nothing else chose: the app's defaults. */
export const DEFAULT_SHAPE: Shape = { aspect: DEFAULTS.aspect_ratio, resolution: DEFAULTS.resolution };

/**
 * `want` as a model takes it: each value it offers is kept; an aspect it doesn't is replaced by the one it offers
 * nearest in shape, a resolution by `fallback`'s or else its first; empty where it offers none.
 */
export function fitShape(want: Shape, offers: Offers, fallback: Shape = DEFAULT_SHAPE): Shape {
	const fit = (value: string, values: readonly string[], nearest: () => string | null) =>
		values.length === 0 ? '' : values.includes(value) ? value : (nearest() ?? values[0]);
	return {
		aspect: fit(want.aspect, offers.aspect, () => nearestAspect(ratioOf(want.aspect) ?? ratioOf(fallback.aspect) ?? 1, 1, offers.aspect)),
		resolution: fit(want.resolution, offers.resolution, () => (offers.resolution.includes(fallback.resolution) ? fallback.resolution : null))
	};
}

/** Changes the image model. With `offers`, the shape for new images is fitted to what it takes (fitShape); without, it stays as it is. */
export function setTarget(s: Session, target: string, offers?: Offers): Session {
	return offers ? { ...s, target, newImage: fitShape(s.newImage, offers) } : { ...s, target };
}

/** The aspect ratio of the next new image. */
export function setAspect(s: Session, aspect: string): Session {
	return { ...s, newImage: { ...s.newImage, aspect } };
}

/** The resolution of the next new image. */
export function setResolution(s: Session, resolution: string): Session {
	return { ...s, newImage: { ...s.newImage, resolution } };
}

/** The model Clean up tries first; null for the free chain. */
export function setCleanupModel(s: Session, id: string | null): Session {
	return { ...s, cleanupModel: id || null };
}

/** The model Plan image tries first; null for the free chain. */
export function setPlanModel(s: Session, id: string | null): Session {
	return { ...s, planModel: id || null };
}

// ---------- What the next message works on ----------

/** What the next message works on: an image, or a new shot. Any restyle waiting for the next message is dropped. */
export function setWorking(s: Session, working: Working): Session {
	if (working.kind === 'new-shot') return valid({ ...s, working: { kind: 'new-shot' }, restyle: null });
	if (!/^r_[a-f0-9]{16}$/.test(working.result)) throw new Error('That is not an image of this session.');
	return valid({ ...s, working: { kind: 'image', result: working.result }, restyle: null });
}

/** After a message's image is saved: the new image becomes the working one. */
export function resultSaved(s: Session, uid: string): Session {
	return setWorking(s, { kind: 'image', result: uid });
}

// ---------- Chat markers ----------

/** A new chat entry's id and time. */
export interface Stamp {
	id: string;
	at: string;
}

function sameWorking(a: Working, b: Working): boolean {
	return a.kind === 'image' ? b.kind === 'image' && a.result === b.result : b.kind === 'new-shot';
}

function lastMessageIndex(chat: readonly ChatEntry[]): number {
	return chat.findLastIndex((e) => e.kind === 'message');
}

/**
 * What a message sent now would look like it follows on from, reading the chat: the last message's image, or
 * what that message worked on when it made none; a new shot before the first message.
 */
function followsOn(chat: readonly ChatEntry[]): Working {
	const last = chat[lastMessageIndex(chat)];
	if (last?.kind !== 'message') return { kind: 'new-shot' };
	return last.result ? { kind: 'image', result: last.result } : last.setup.working;
}

/** The chat without the markers after its last message that `drop` matches: changes since then that a newer one replaces. */
function dropSinceLastMessage(chat: readonly ChatEntry[], drop: (m: ChatMarker) => boolean): ChatEntry[] {
	const last = lastMessageIndex(chat);
	return chat.filter((e, i) => i <= last || e.kind !== 'marker' || !drop(e));
}

const isSteer = (m: ChatMarker) => m.marker === 'new-shot' || m.marker === 'back-to';

/**
 * You chose what the next message works on: an image, or a new shot. The chat gets a one-line marker ("New shot",
 * "Back to #4") when the next message would otherwise read as following on from the one above it. Choosing again
 * before sending replaces that marker, and choosing what the chat already follows on from removes it.
 */
export function steer(s: Session, working: Working, stamp: Stamp): Session {
	const next = setWorking(s, working);
	const chat = dropSinceLastMessage(s.chat, isSteer);
	if (sameWorking(followsOn(chat), next.working)) return { ...next, chat };
	const marker: ChatMarker =
		next.working.kind === 'image'
			? { kind: 'marker', ...stamp, marker: 'back-to', result: next.working.result, recipe: null }
			: { kind: 'marker', ...stamp, marker: 'new-shot', result: null, recipe: null };
	return { ...next, chat: [...chat, marker] };
}

// ---------- Trying a message again ----------

/** What of a message's setup is no longer in the session, so trying it again goes without it. */
export interface NotRestored {
	refs: number;
	recipes: number;
}

/**
 * The recipe a message restyled its image with: the one whose lines it sent. Null for a new image, a plain change,
 * or lines from several recipes (which only messages from before restyles have).
 */
function restyledWith(m: ChatMessageEntry): string | null {
	if (m.setup.working.kind !== 'image') return null;
	const ids = new Set(m.setup.keep.map((k) => (k.from.kind === 'recipe' ? k.from.id : null)));
	const [id] = ids;
	return ids.size === 1 ? id : null;
}

/**
 * Sets the session up as a sent message had it: what it worked on, its restyle, and the references it sent switched
 * on with every other one off. `workingRef` is the reference id its image was sent under, which isn't counted as
 * missing. What the session no longer has is counted, not brought back.
 */
export function restoreMessage(s: Session, m: ChatMessageEntry, workingRef: string | null, stamp: Stamp): { session: Session; missing: NotRestored } {
	const { working, refIds, guide, recipes } = m.setup;
	const sent = new Set(refIds);
	const known = new Set([...s.references.map((r) => r.id), ...s.recipes.flatMap((r) => r.references.map((x) => x.id))]);
	const inSession = (id: string) => s.recipes.some((r) => r.id === id);
	const restyle = restyledWith(m);
	// Recipe lines go with a new image and a restyle only, so a recipe gone since matters only to those.
	const needed = working.kind === 'new-shot' ? recipes.map((r) => r.id) : restyle ? [restyle] : [];
	return {
		session: valid({
			...steer(s, working, stamp),
			restyle: restyle && inSession(restyle) ? restyle : null,
			refsOff: [...known].filter((id) => !sent.has(id))
		}),
		missing: {
			refs: [...sent].filter((id) => id !== workingRef && id !== guide && !known.has(id)).length,
			recipes: needed.filter((id) => !inSession(id)).length
		}
	};
}

/** What restoreMessage changes, kept so it can be undone. */
export type BeforeRestore = Pick<Session, 'working' | 'restyle' | 'refsOff' | 'newImage'>;

/**
 * Puts back what the session had before a message was restored. When the image it worked on has gone since (`live`
 * says which are left), the session stays on the one it works on now.
 */
export function undoRestore(s: Session, before: BeforeRestore, live: (uid: string) => boolean, stamp: Stamp): Session {
	const w = before.working;
	const there = w.kind === 'new-shot' || live(w.result);
	const next = there ? steer(s, w, stamp) : setWorking(s, s.working);
	return valid({
		...next,
		restyle: there && s.recipes.some((r) => r.id === before.restyle) ? before.restyle : null,
		refsOff: knownRefsOff({ ...s, refsOff: before.refsOff }),
		newImage: before.newImage
	});
}

// ---------- Recipes ----------

function sessionRecipe(s: Session, id: string): SessionRecipe {
	const recipe = s.recipes.find((r) => r.id === id);
	if (!recipe) throw new Error('That recipe is not in the session.');
	return recipe;
}

/** refsOff without the ids no longer on the board or in any of the session's recipes. */
function knownRefsOff(s: Pick<Session, 'references' | 'recipes' | 'refsOff'>): string[] {
	const known = new Set([...s.references.map((r) => r.id), ...s.recipes.flatMap((r) => r.references.map((x) => x.id))]);
	return s.refsOff.filter((id) => known.has(id));
}

/**
 * Copies a recipe into the session; its Always lines go with the next new image (see recipeKeep). A recipe already
 * in the session has its copy replaced by this version, in the same place; references it no longer has stop being
 * left out.
 */
export function addRecipe(s: Session, recipe: Recipe): Session {
	if (recipe.trashedAt) throw new Error('That recipe is in the trash.');
	const copy: SessionRecipe = {
		id: recipe.id,
		version: recipe.version,
		name: recipe.name,
		always: recipe.always.map((l) => ({ ...l })),
		notes: recipe.notes,
		references: recipe.references.map((r) => ({ ...r }))
	};
	const there = s.recipes.some((r) => r.id === recipe.id);
	const recipes = there ? s.recipes.map((r) => (r.id === recipe.id ? copy : r)) : [...s.recipes, copy];
	return valid({ ...s, recipes, refsOff: knownRefsOff({ ...s, recipes }) });
}

/** Replaces the session's copy of a recipe with a newer version, in the same place (see addRecipe). */
export function useRecipeVersion(s: Session, recipe: Recipe): Session {
	sessionRecipe(s, recipe.id);
	return addRecipe(s, recipe);
}

/** How Apply recipe uses a recipe in a session that has images: in a new shot, or restyling the current image. */
export type ApplyMode = { kind: 'add' } | { kind: 'new-shot' } | { kind: 'restyle' };

/**
 * Applies a recipe to a session (see addRecipe for the copy). Add keeps the working image as it is: the recipe's
 * references go with whole-image changes, and its lines with a later new shot or restyle. A new shot drops the
 * working image, so the next message makes a new image with every recipe's lines. Restyle keeps the working image,
 * and the next message changes it with this recipe's lines. The chat is marked when the next message is sent (see addMessage).
 */
export function applyRecipe(s: Session, recipe: Recipe, mode: ApplyMode): Session {
	const next = addRecipe(s, recipe);
	if (mode.kind === 'add') return next;
	if (mode.kind === 'restyle') {
		if (s.working.kind !== 'image') throw new Error('There is no image to restyle.');
		return valid({ ...next, restyle: recipe.id });
	}
	return { ...setWorking(next, { kind: 'new-shot' }), chat: dropSinceLastMessage(s.chat, isSteer) };
}

/** Takes a recipe out of the session, and any restyle with it; its references are no longer left out unless the board or another recipe has them. */
export function removeRecipe(s: Session, id: string): Session {
	sessionRecipe(s, id);
	const recipes = s.recipes.filter((r) => r.id !== id);
	return valid({ ...s, recipes, restyle: s.restyle === id ? null : s.restyle, refsOff: knownRefsOff({ ...s, recipes }) });
}

/**
 * A brand-new session set up from a recipe: the recipe is added (addRecipe), its default image model, aspect
 * and resolution are used where it sets them, and a session not yet named takes the recipe's name, not marked
 * as named, so a cleanup may still name it.
 */
export function sessionFromRecipe(s: Session, recipe: Recipe): Session {
	let next = addRecipe(s, recipe);
	const d = recipe.defaults;
	if (d.target) next = setTarget(next, d.target);
	if (d.aspect) next = setAspect(next, d.aspect);
	if (d.resolution) next = setResolution(next, d.resolution);
	return next.named ? next : setTitle(next, recipe.name, false);
}

// ---------- Chat ----------

/**
 * Adds a sent message to the chat. When an earlier message is there, an "Applied" marker goes before it for each
 * recipe (or recipe version) it uses that the message before it didn't, naming the image it changes, or none for a
 * new shot, which replaces an unsent New shot marker. `stamp` gives each marker its id; it takes the message's time.
 */
export function addMessage(s: Session, entry: ChatMessageEntry, stamp: () => Stamp): Session {
	const last = s.chat[lastMessageIndex(s.chat)];
	if (last?.kind !== 'message') return addChat(s, entry);
	const before = new Set(last.setup.recipes.map((r) => `${r.id}@${r.version}`));
	const added = entry.setup.recipes.filter((r) => !before.has(`${r.id}@${r.version}`));
	if (!added.length) return addChat(s, entry);
	const working = entry.setup.working;
	const result = working.kind === 'image' ? working.result : null;
	const markers: ChatMarker[] = added.map((r) => ({
		kind: 'marker',
		...stamp(),
		at: entry.at,
		marker: 'applied',
		result,
		recipe: { id: r.id, version: r.version, name: s.recipes.find((x) => x.id === r.id)?.name ?? 'A recipe' }
	}));
	const chat = result ? s.chat : dropSinceLastMessage(s.chat, (m) => m.marker === 'new-shot');
	return addChat({ ...s, chat: [...chat, ...markers] }, entry);
}

export function addChat(s: Session, entry: ChatEntry): Session {
	if (s.chat.some((e) => e.id === entry.id)) throw new Error('That chat entry is already in the session.');
	return { ...s, chat: [...s.chat, entry] };
}

/** Changes a message after it was sent: its result, cost or error. */
export function updateMessage(s: Session, id: string, change: Partial<Pick<ChatMessageEntry, 'result' | 'costUsd' | 'error'>>): Session {
	if (!s.chat.some((e) => e.id === id && e.kind === 'message')) throw new Error('That message is not in the session.');
	return { ...s, chat: s.chat.map((e) => (e.id === id && e.kind === 'message' ? { ...e, ...change } : e)) };
}

// ---------- Title and plan ----------

/** Sets the title, trimmed. `named` marks a title you or a cleanup chose, which a later cleanup won't replace. */
export function setTitle(s: Session, title: string, named: boolean): Session {
	const problem = titleProblem(title);
	if (problem) throw new Error(problem);
	return { ...s, title: title.trim(), named };
}

/** A title written by a model (Clean up or Plan): used only while the session hasn't been named. */
export function suggestTitle(s: Session, title: string): Session {
	return s.named || titleProblem(title) ? s : setTitle(s, title, true);
}

/** An image's title for a session that has none yet; not marked as named, so the first cleanup may still rename it. */
export function titleFromImage(s: Session, title: string): Session {
	const t = title.trim().slice(0, MAX_TITLE_LENGTH);
	return s.title || !t ? s : setTitle(s, t, false);
}

export function setPlan(s: Session, plan: SessionPlan | null): Session {
	return { ...s, plan };
}
