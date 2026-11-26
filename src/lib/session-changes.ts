import { DEFAULT_PINS } from '#lib/config.ts';
import { checkKeep, newShot, recipeOff, recipeOn, removeSource, restyle, setSource } from '#lib/keep.ts';
import { recipeAspects } from '#lib/recipe-rules.ts';
import { refLabel } from '#lib/slug.ts';
import { FORMAT, REF_ROLES } from '#lib/types.ts';
import type { Aspect, ChatEntry, ChatMarker, ChatMessageEntry, KeepSource, Recipe, Ref, RefRole, Session, SessionPlan, SessionRecipe, Working } from '#lib/types.ts';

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

/** The rules between a session's fields: Keep follows keep.ts's rule, and refsOff names only references the session has. */
export function sessionProblem(s: Pick<Session, 'working' | 'keep' | 'recipes' | 'references' | 'refsOff'>): string | null {
	const keep = checkKeep(s.keep, { hasImage: s.working.kind === 'image', recipeIds: s.recipes.map((r) => r.id) });
	if (keep) return keep;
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
	Pick<Session, 'title' | 'named' | 'working' | 'references' | 'refsOff' | 'recipes' | 'keep' | 'target' | 'aspect' | 'resolution' | 'cleanupModel' | 'planModel' | 'plan' | 'chat'>
>;

/**
 * A new session. It starts as a new shot with nothing kept, since there is no image to keep anything from;
 * the default aspects are kept from the first image it works on (see setWorking).
 */
export function blankSession(workspace: string, id: string, now: string, init: SessionInit = {}): Session {
	return valid({
		format: FORMAT,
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
		keep: init.keep ?? [],
		target: init.target ?? '',
		aspect: init.aspect ?? '',
		resolution: init.resolution ?? '',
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

/**
 * Changes the image model. With `offers`, an aspect or resolution it doesn't offer goes back to automatic (empty);
 * without, both stay as they are.
 */
export function setTarget(s: Session, target: string, offers?: { aspect: readonly string[]; resolution: readonly string[] }): Session {
	if (!offers) return { ...s, target };
	const keep = (v: string, values: readonly string[]) => (values.includes(v) ? v : '');
	return { ...s, target, aspect: keep(s.aspect, offers.aspect), resolution: keep(s.resolution, offers.resolution) };
}

/** Empty means automatic. */
export function setAspect(s: Session, aspect: string): Session {
	return { ...s, aspect };
}

/** Empty means automatic. */
export function setResolution(s: Session, resolution: string): Session {
	return { ...s, resolution };
}

/** The model Clean up tries first; null for the free chain. */
export function setCleanupModel(s: Session, id: string | null): Session {
	return { ...s, cleanupModel: id || null };
}

/** The model Plan image tries first; null for the free chain. */
export function setPlanModel(s: Session, id: string | null): Session {
	return { ...s, planModel: id || null };
}

// ---------- Keep ----------

/** Sets where an aspect is kept from; null turns it off. See setSource in keep.ts. */
export function setKeepSource(s: Session, aspect: Aspect, source: KeepSource | null): Session {
	return valid({ ...s, keep: setSource(s.keep, aspect, source) });
}

/** Removes one source of an aspect, such as one of several recipes keeping the subject. */
export function removeKeepSource(s: Session, aspect: Aspect, source: KeepSource): Session {
	return valid({ ...s, keep: removeSource(s.keep, aspect, source) });
}

/** Keeps an aspect from the working image, or stops keeping it from there. Needs an image to work on. */
export function toggleKeepFromImage(s: Session, aspect: Aspect): Session {
	const kept = s.keep.some((e) => e.aspect === aspect && e.from.kind === 'image');
	if (!kept && s.working.kind !== 'image') throw new Error('There is no image to keep that from.');
	return kept ? removeKeepSource(s, aspect, { kind: 'image' }) : setKeepSource(s, aspect, { kind: 'image' });
}

// ---------- What the next message works on ----------

/**
 * What the next message works on. A new shot drops what was kept from the image (recipe entries stay).
 * Moving from no image to an image keeps aspects from it: those the session's recipes that are on ask for
 * (keepFromImage), or DEFAULT_PINS when none ask for any; each one only when nothing else keeps that aspect
 * already. Moving between images leaves Keep as it is.
 */
/** The aspects kept from a session's first image (or a new shot's): what its recipes that are on ask for, else DEFAULT_PINS. */
function firstImagePins(s: Session): readonly Aspect[] {
	const asked = s.recipes.filter((r) => r.on).flatMap((r) => r.keepFromImage);
	return asked.length ? [...new Set(asked)] : DEFAULT_PINS;
}

export function setWorking(s: Session, working: Working): Session {
	if (working.kind === 'new-shot') return valid({ ...s, working: { kind: 'new-shot' }, keep: newShot(s.keep) });
	if (!/^r_[a-f0-9]{16}$/.test(working.result)) throw new Error('That is not an image of this session.');
	let keep = s.keep;
	if (s.working.kind === 'new-shot') {
		for (const aspect of firstImagePins(s)) if (!keep.some((e) => e.aspect === aspect)) keep = setSource(keep, aspect, { kind: 'image' });
	}
	return valid({ ...s, working: { kind: 'image', result: working.result }, keep });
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
 * Copies a recipe into the session, turned on, and switches the aspects its Always lines cover to it (see
 * recipeOn: subject joins any other recipes). A recipe already in the session has its copy replaced by this
 * version, in the same place, and its aspects applied again; references it no longer has stop being left out.
 */
export function addRecipe(s: Session, recipe: Recipe): Session {
	if (recipe.trashedAt) throw new Error('That recipe is in the trash.');
	const copy: SessionRecipe = {
		id: recipe.id,
		version: recipe.version,
		name: recipe.name,
		always: recipe.always.map((l) => ({ ...l })),
		notes: recipe.notes,
		references: recipe.references.map((r) => ({ ...r })),
		keepFromImage: [...recipe.defaults.keepFromImage],
		on: true
	};
	const there = s.recipes.some((r) => r.id === recipe.id);
	const recipes = there ? s.recipes.map((r) => (r.id === recipe.id ? copy : r)) : [...s.recipes, copy];
	const keep = recipeOn(recipeOff(s.keep, recipe.id), recipe.id, recipeAspects(copy));
	return valid({ ...s, recipes, keep, refsOff: knownRefsOff({ ...s, recipes }) });
}

/**
 * Turns a recipe in the session on or off. On switches the aspects it covers to it; off turns them off,
 * restoring nothing, and its references stop being sent while it stays off.
 */
export function setRecipeOn(s: Session, id: string, on: boolean, stamp?: Stamp): Session {
	const recipe = sessionRecipe(s, id);
	const recipes = s.recipes.map((r) => (r.id === id ? { ...r, on } : r));
	const keep = on ? recipeOn(s.keep, id, recipeAspects(recipe)) : recipeOff(s.keep, id);
	const next = valid({ ...s, recipes, keep });
	return stamp && recipe.on !== on ? { ...next, chat: recipeMarked(s.chat, recipe, on, stamp) } : next;
}

/**
 * The chat with a "Mara on" or "Mara off" marker, once there are messages for it to stand between. Turning the
 * recipe back before the next message removes the first marker instead of adding a second.
 */
function recipeMarked(chat: readonly ChatEntry[], recipe: SessionRecipe, on: boolean, stamp: Stamp): ChatEntry[] {
	if (lastMessageIndex(chat) < 0) return [...chat];
	const isToggle = (m: ChatMarker) => (m.marker === 'recipe-on' || m.marker === 'recipe-off') && m.recipe?.id === recipe.id;
	const rest = dropSinceLastMessage(chat, isToggle);
	if (rest.length < chat.length) return rest;
	const marker: ChatMarker = { kind: 'marker', ...stamp, marker: on ? 'recipe-on' : 'recipe-off', result: null, recipe: { id: recipe.id, version: recipe.version, name: recipe.name } };
	return [...rest, marker];
}

/**
 * Replaces the session's copy of a recipe with a newer version, in the same place. A copy that is on has its aspects
 * applied again from the new version (see addRecipe); one that is off stays off. The chat gets an "Applied" marker
 * naming the working image, if any.
 */
export function useRecipeVersion(s: Session, recipe: Recipe, stamp: Stamp): Session {
	const old = sessionRecipe(s, recipe.id);
	let next = addRecipe(s, recipe);
	if (!old.on) next = setRecipeOn(next, recipe.id, false);
	const marker: ChatMarker = {
		kind: 'marker',
		...stamp,
		marker: 'applied',
		result: next.working.kind === 'image' ? next.working.result : null,
		recipe: { id: recipe.id, version: recipe.version, name: recipe.name }
	};
	return { ...next, chat: [...next.chat, marker] };
}

/** How Apply recipe uses a recipe in a session that has images: in a new shot, or on the current image for the ticked aspects. */
export type ApplyMode = { kind: 'new-shot' } | { kind: 'restyle'; aspects: Aspect[] };

/**
 * Applies a recipe to a session (see addRecipe for the copy). A new shot drops the working image and what was kept
 * from it, and the recipe's aspects switch to it. Restyle keeps the working image; only the ticked aspects switch
 * to the recipe, even those kept from the image, and the rest stay as they are. The chat gets an "Applied" marker
 * naming the image restyled, or none for a new shot.
 */
export function applyRecipe(s: Session, recipe: Recipe, mode: ApplyMode, stamp: Stamp): Session {
	let next = addRecipe(s, recipe);
	let chat = s.chat;
	if (mode.kind === 'restyle') {
		if (s.working.kind !== 'image') throw new Error('There is no image to restyle.');
		const covered = recipeAspects(recipe);
		next = valid({ ...next, keep: restyle(recipeOff(s.keep, recipe.id), recipe.id, mode.aspects.filter((a) => covered.includes(a))) });
	} else {
		next = setWorking(next, { kind: 'new-shot' });
		chat = dropSinceLastMessage(chat, isSteer);
	}
	const marker: ChatMarker = {
		kind: 'marker',
		...stamp,
		marker: 'applied',
		result: next.working.kind === 'image' ? next.working.result : null,
		recipe: { id: recipe.id, version: recipe.version, name: recipe.name }
	};
	return { ...next, chat: [...chat, marker] };
}

/** Takes a recipe out of the session: its aspects become off, and its references are no longer left out unless the board or another recipe has them. */
export function removeRecipe(s: Session, id: string): Session {
	sessionRecipe(s, id);
	const recipes = s.recipes.filter((r) => r.id !== id);
	return valid({ ...s, recipes, keep: recipeOff(s.keep, id), refsOff: knownRefsOff({ ...s, recipes }) });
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
