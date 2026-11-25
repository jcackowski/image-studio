import { DEFAULT_PINS } from '#lib/config.ts';
import { checkKeep, newShot, removeSource, setSource } from '#lib/keep.ts';
import { refLabel } from '#lib/slug.ts';
import { FORMAT, REF_ROLES } from '#lib/types.ts';
import type { Aspect, ChatEntry, ChatMessageEntry, KeepSource, Ref, RefRole, Session, SessionPlan, Working } from '#lib/types.ts';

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
 * Moving from no image to an image keeps the default aspects (DEFAULT_PINS) from it, each one only when
 * nothing else keeps that aspect already; moving between images leaves Keep as it is.
 */
export function setWorking(s: Session, working: Working): Session {
	if (working.kind === 'new-shot') return valid({ ...s, working: { kind: 'new-shot' }, keep: newShot(s.keep) });
	if (!/^r_[a-f0-9]{16}$/.test(working.result)) throw new Error('That is not an image of this session.');
	let keep = s.keep;
	if (s.working.kind === 'new-shot') {
		for (const aspect of DEFAULT_PINS) if (!keep.some((e) => e.aspect === aspect)) keep = setSource(keep, aspect, { kind: 'image' });
	}
	return valid({ ...s, working: { kind: 'image', result: working.result }, keep });
}

/** After a message's image is saved: the new image becomes the working one. */
export function resultSaved(s: Session, uid: string): Session {
	return setWorking(s, { kind: 'image', result: uid });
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
