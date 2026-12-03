import type { CleanupNotes, NextMessage } from '#lib/session-request.ts';
import type { Mark } from '#lib/marks.ts';
import type { ChatEntry, ClientRef, FallbackOption, PlanAnswer, PlanQuestion, Preview, Session, SessionItem, UnsavedResult } from '#lib/types.ts';
import type { Offset, Placer } from '#lib/client/paste-back.ts';

export type Busy = '' | 'loading' | 'upload' | 'cleanup' | 'plan' | 'generate';

/** A plan in progress: what the model understood, its questions so far, your answers, and the question shown. */
export interface Planning {
	story: string;
	/** The model that answered the first step. */
	model: string;
	summary: string;
	assumed: string[];
	/** The moment question first, then the rest once a moment is chosen. */
	questions: PlanQuestion[];
	/** One per question, starting at the model's pick. */
	answers: PlanAnswer[];
	/** The question on screen. */
	step: number;
	/** The moment answer the later questions were written for, so changing it asks again. */
	restFor: string | null;
}

/** What Plan wrote into the box, so it can be undone. */
export interface Planned {
	/** Your story before the plan. */
	original: string;
	model: string;
}

/** A free model taking too long (or failing), with the paid model on offer. */
export interface SlowNotice {
	task: 'cleanup' | 'plan';
	/** True when every free model failed, rather than just being slow. */
	failed: boolean;
}

/** A message on its way: shown in Prompts until its image is saved or it fails. */
export interface PendingMessage {
	text: string;
	at: string;
	/** The cleanup it was sent with, so a retry with another model sends the same Keep descriptions and suggestions. */
	cleaned: CleanupNotes | null;
	/** Its marked changes, the note for all of them and the guide once saved, so a retry sends the same; null for a plain message. */
	marked: { marks: Mark[]; note: string; guide: { id: string; path: string } | null } | null;
}

/**
 * A marked change whose image from the model didn't line up: the areas pasted after fitting it, and its whole
 * image, held in the page until you save one or discard both, with what its message needs once you do.
 */
/**
 * A marked change's paid image held unsaved: its areas pasted where the model's image was fitted, to line each one
 * up by hand (`placer`), or, when they couldn't be pasted at all (`failed`), the model's own image to download or
 * discard. The image worked on is never replaced by the model's whole image.
 */
export interface Placing {
	held: UnsavedResult;
	/** Shows and pastes each area at an offset; null when the areas couldn't be pasted. */
	placer: Placer | null;
	/** Why the areas couldn't be pasted, or null. */
	failed: string | null;
	/** Each area's offset from where it was fitted, in image pixels. */
	offsets: Offset[];
	/** The area being lined up. */
	area: number;
	/** An object URL of the held image: the areas pasted as fitted, or the model's own image when failed. */
	url: string;
	/** The number of the image the areas were marked on. */
	from: number;
	/** The message as it goes in the chat once it is saved or discarded. */
	message: { id: string; at: string; text: string; plan: NextMessage };
	/** The dialog is showing; closed, the session shows a Not saved yet panel instead. */
	open: boolean;
}

/** What the last Clean up wrote, so it can be undone and its Keep descriptions and suggestions sent. */
export interface Cleaned extends CleanupNotes {
	/** Your text before the cleanup. */
	original: string;
}

/**
 * One session's work in the page: the session itself, and beside it what only the page has (the text being
 * written, previews, the task running and its progress). A new session lives only in the page (`saved` is
 * false) until its first message or reference writes its file.
 * A task keeps a reference to the composer it started in, so it finishes there after you move away.
 */
export class Composer {
	/** The session id, or `new:<workspace>` before the file exists. */
	key = $state('');
	/**
	 * The one copy of the session in the page. It is never changed in place: each change replaces it with what a
	 * function from session-changes.ts returns (StudioState.change), so it is kept raw rather than deeply reactive.
	 */
	session: Session = $state.raw(undefined as unknown as Session);
	/** True once the session's file exists; until then changes stay in the page. */
	saved = $state(false);
	/** The session's results, oldest first. */
	items = $state<SessionItem[]>([]);
	/** Small previews of board references added in this visit, by reference id; the others show their file. */
	previews = $state<Record<string, string>>({});
	text = $state('');
	cleaned = $state<Cleaned | null>(null);
	planning = $state<Planning | null>(null);
	planned = $state<Planned | null>(null);
	slow = $state<SlowNotice | null>(null);
	preview = $state<Preview | null>(null);
	pending = $state<PendingMessage | null>(null);
	/**
	 * Areas marked on the working image for the next message, in number order. While there are any, the message
	 * changes only those areas (markedMessage) and recipes, references and Keep wait. Only the page has them: they
	 * are cleared once a message is sent and when another image is worked on. Each change replaces the list.
	 */
	marks = $state.raw<Mark[]>([]);
	/** The Mark changes dialog is open. */
	marking = $state(false);
	/**
	 * The next message changes the whole working image as typed, instead of only marked areas. It lasts one message:
	 * cleared once an image is made and when another image is worked on, as marks are.
	 */
	wholeImage = $state(false);

	busy = $state<Busy>('');
	/** When the current generation started, for the elapsed-time display. */
	startedAt = $state<number | null>(null);
	/** Ends the running Clean up (stop); null when nothing can be stopped. */
	stopper: AbortController | null = null;
	#status = $state('');
	#error = $state('');
	/** Told about every status and error change, to show it as a toast. */
	onmessage?: (kind: 'status' | 'error', text: string) => void;
	fallback = $state<{ options: FallbackOption[]; failures: string[] } | null>(null);
	/** A paid image that couldn't be saved; $state.raw so the image bytes aren't wrapped. */
	unsaved = $state.raw<{ result: UnsavedResult; message: string; messageId: string; images: { url: string; name: string }[] } | null>(null);
	/**
	 * A marked change's paid image held unsaved, to line up by hand or discard (see Placing); $state.raw so
	 * the image bytes and the placer aren't wrapped, so it changes by being replaced.
	 */
	placing = $state.raw<Placing | null>(null);

	/** `session` is a new session not yet written (see blankSession). */
	constructor(
		readonly workspace: string,
		session: Session
	) {
		this.key = `new:${workspace}`;
		this.session = session;
	}

	get chat(): ChatEntry[] {
		return this.session.chat;
	}

	get title(): string {
		return this.session.title || 'New session';
	}

	/** The references board, with the previews the page has. */
	get boardRefs(): ClientRef[] {
		return this.session.references.map((r) => ({ id: r.id, path: r.path, label: r.label, role: r.role, preview: this.previews[r.id] ?? '' }));
	}

	/** What is happening or just happened. Empty clears it. */
	get status(): string {
		return this.#status;
	}
	set status(text: string) {
		this.#status = text;
		this.onmessage?.('status', text);
	}

	/** The last failure. Empty clears it. */
	get error(): string {
		return this.#error;
	}
	set error(text: string) {
		this.#error = text;
		this.onmessage?.('error', text);
	}

	/** True while a cleanup, plan step or generation runs: the work that continues in the background. */
	get working(): boolean {
		return this.busy === 'cleanup' || this.busy === 'plan' || this.busy === 'generate';
	}

	/** Stops the running Clean up: its model calls are aborted and the paid model is not offered. */
	stop() {
		this.stopper?.abort();
	}

	fail(message: string) {
		this.error = message;
		this.status = '';
	}

	/** Fills in a session read from its file. Board previews start empty; the board shows the files. */
	load(s: Session, items: SessionItem[]) {
		this.key = s.id;
		this.session = s;
		this.saved = true;
		this.items = items;
	}
}
