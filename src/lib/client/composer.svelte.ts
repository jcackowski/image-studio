import type { BeforeRestore } from '#lib/session-changes.ts';
import type { CleanupNotes, NextMessage } from '#lib/session-request.ts';
import type { Mark } from '#lib/marks.ts';
import type { RecipeLines } from '#lib/request-plan.ts';
import type { ChatEntry, CleanupReply, CleanupRound, ClientRef, FallbackOption, PlanAnswer, PlanQuestion, Preview, Session, SessionItem, Shape, UnsavedResult } from '#lib/types.ts';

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
 * A marked change's paid answers that didn't line up with their crops, held unsaved to download or discard, so the
 * image worked on is never replaced by them. Their areas' marks stay to send again.
 */
export interface Held {
	/** Each answer and its object URL. */
	answers: { held: UnsavedResult; url: string }[];
	/** The number of the image the areas were marked on. */
	from: number;
	/** Why nothing was saved from them. */
	reason: string;
	/** The message as it goes in the chat once they are discarded, when nothing else from it was saved; else null. */
	message: { id: string; at: string; text: string; plan: NextMessage } | null;
}

/** What the last Clean up wrote, so it can be undone and its Keep descriptions and suggestions sent. */
export interface Cleaned extends CleanupNotes {
	/** Your text before the cleanup. */
	original: string;
	/** Your marks before it, when it rewrote their notes; null when it rewrote the text. */
	marks: Mark[] | null;
	/** What its calls cost together; 0 for free models and reused replies. */
	costUsd: number;
	/** The shape it chose for the image, or empty when it left yours. */
	shape: string;
}

/** What a cleanup was started from, kept so later rounds and Undo use the same. */
export interface CleanupSource {
	text: string;
	/** The marked changes it is about, or null for the text. */
	marks: Mark[] | null;
	/** The area numbers that go to the image model in one request, for each request. */
	groups: number[][];
	/** The images it is sent, in the image request's order. */
	refs: { id: string; preview: string }[];
	edit: boolean;
	recipes: RecipeLines;
	/** The image model. */
	target: string;
	/** The working image's uid, or null for a new image. */
	working: string | null;
}

/** Clean up's questions on screen: one round of them, after the rounds already answered. */
export interface Cleaning {
	source: CleanupSource;
	rounds: CleanupRound[];
	/** The reply asking the questions, with a rewrite that takes the suggested answers. */
	reply: CleanupReply;
	/** One per question, starting at the model's pick. */
	answers: PlanAnswer[];
	/** The question on screen. */
	step: number;
	/** The model that asked. */
	model: string;
	/** What the calls so far cost. */
	costUsd: number;
	/** Why the last answers couldn't be sent, shown with the questions; empty otherwise. */
	error: string;
}

/** What a message put back in the box with Try again replaced, so it can be undone. */
export interface Replaced {
	session: BeforeRestore;
	text: string;
	cleaned: Cleaned | null;
	planned: Planned | null;
	marks: Mark[];
	wholeImage: boolean;
	reshape: Shape;
	shapeChosen: { aspect: boolean; resolution: boolean };
	retried: Retried | null;
}

/** A sent message put back in the box with Try again. */
export interface Retried {
	/** The number of the image it made, or null when that is gone or it made none. */
	seq: number | null;
	/** The image model it was sent to. */
	model: string;
	/** The cleanup that wrote it, which it is still credited to. */
	cleaned: CleanupNotes | null;
	before: Replaced;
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
	/** Clean up's open questions; each change replaces the whole object. */
	cleaning = $state.raw<Cleaning | null>(null);
	/** The first Clean up in this browser is asking whether to use the paid model. */
	choosingCleanup = $state(false);
	planning = $state<Planning | null>(null);
	planned = $state<Planned | null>(null);
	/** The sent message in the box, put there by Try again, until it is sent or another image is worked on. */
	retried = $state.raw<Retried | null>(null);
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
	/**
	 * The aspect and resolution a whole-image change or restyle asks for; each empty keeps the working image's. Like
	 * a whole-image change, it lasts one message.
	 */
	reshape = $state<Shape>({ aspect: '', resolution: '' });

	/**
	 * Which of the new image's aspect and resolution you chose in Advanced for this shot; once every field the model
	 * offers is chosen, Send doesn't ask (shapeSettled). Plan image, Clean up and recipe defaults only fill them in.
	 */
	shapeChosen = $state({ aspect: false, resolution: false });

	/**
	 * Ends what belongs to the image worked on or the shot: marked areas, a whole-image change, a reshape, a chosen
	 * shape, a message put back to try again, and a cleanup of the marked notes or its open questions.
	 */
	endChange() {
		this.marks = [];
		this.cleaning = null;
		if (this.cleaned?.marks) this.cleaned = null;
		this.retried = null;
		this.wholeImage = false;
		this.reshape = { aspect: '', resolution: '' };
		this.shapeChosen = { aspect: false, resolution: false };
	}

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
	/** A marked change's paid answers held unsaved (see Held); $state.raw so the image bytes aren't wrapped. */
	held = $state.raw<Held | null>(null);

	/** `session` is a new session not yet written (see blankSession). */
	constructor(session: Session) {
		this.key = `new:${session.workspace}`;
		this.session = session;
	}

	get chat(): ChatEntry[] {
		return this.session.chat;
	}

	/** The workspace the session is in. */
	get workspace(): string {
		return this.session.workspace;
	}

	/** The cleanup the marked notes, or the text in the box, are credited to: the last Clean up, or for text the one a message being tried again had. */
	get cleanupNotes(): CleanupNotes | null {
		if (this.marks.length) return this.cleaned?.marks ? this.cleaned : null;
		return this.cleaned ?? this.retried?.cleaned ?? null;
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
