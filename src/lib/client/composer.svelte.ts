import type { CleanupNotes } from '#lib/session-request.ts';
import type { Aspect, ChatMessage, ClientRef, Draft, FallbackOption, KeepItem, PlanAnswer, PlanQuestion, Preview, Session, SessionItem, UnsavedResult } from '#lib/types.ts';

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

/** A message on its way: shown in the chat until its image is saved or it fails. */
export interface PendingMessage {
	text: string;
	refIds: string[];
	pins: Aspect[];
	at: string;
	keep: KeepItem[];
	suggested: Draft['suggested'];
	cleanedBy?: string;
}

/** What the last Clean up wrote, so it can be undone and its Keep descriptions and suggestions sent. */
export interface Cleaned extends CleanupNotes {
	/** Your text before the cleanup. */
	original: string;
}

/**
 * One session's work in the page: what the session file holds, the text being written, the task running,
 * and its messages. A new session has no file (`session` is null) until its first message or reference.
 * A task keeps a reference to the composer it started in, so it finishes there after you move away.
 */
export class Composer {
	/** The session id, or `new:<workspace>` before the file exists. */
	key = $state('');
	session = $state<Session | null>(null);
	/** The session's results, oldest first. */
	items = $state<SessionItem[]>([]);
	/** The references board. */
	refs = $state<ClientRef[]>([]);
	/** Board references left out of the next message. */
	refsOff = $state<string[]>([]);
	text = $state('');
	target = $state('');
	aspect = $state('');
	resolution = $state('');
	pins = $state<Aspect[]>([]);
	/** The model tried first for Clean up in this session. */
	cleanupModel = $state('');
	cleaned = $state<Cleaned | null>(null);
	/** The model tried first for Plan image in this session. */
	planModel = $state('');
	planning = $state<Planning | null>(null);
	planned = $state<Planned | null>(null);
	slow = $state<SlowNotice | null>(null);
	/** A title from a cleanup before the session has a file; used when the file is written. */
	newTitle = $state('');
	preview = $state<Preview | null>(null);
	pending = $state<PendingMessage | null>(null);

	busy = $state<Busy>('');
	/** When the current generation started, for the elapsed-time display. */
	startedAt = $state<number | null>(null);
	#status = $state('');
	#error = $state('');
	/** Told about every status and error change, to show it as a toast. */
	onmessage?: (kind: 'status' | 'error', text: string) => void;
	fallback = $state<{ options: FallbackOption[]; failures: string[] } | null>(null);
	/** A paid image that couldn't be saved; $state.raw so the image bytes aren't wrapped. */
	unsaved = $state.raw<{ result: UnsavedResult; message: string; messageId: string; images: { url: string; name: string }[] } | null>(null);

	constructor(readonly workspace: string) {
		this.key = `new:${workspace}`;
	}

	get messages(): ChatMessage[] {
		return this.session?.messages ?? [];
	}

	get title(): string {
		return this.session?.title || 'New session';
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

	fail(message: string) {
		this.error = message;
		this.status = '';
	}

	/** Fills in a session read from its file. Board previews start empty; the board shows the files. */
	load(s: Session, items: SessionItem[]) {
		this.key = s.id;
		this.session = s;
		this.items = items;
		this.refs = s.references.map((r) => ({ ...r, preview: '' }));
		this.refsOff = s.refsOff;
		this.target = s.target || this.target;
		this.aspect = s.aspect;
		this.resolution = s.resolution;
		this.pins = s.pins;
		this.cleanupModel = s.cleanupModel || this.cleanupModel;
		this.planModel = s.planModel || this.planModel;
	}

	/** The session fields this page changes, for writing back to the file. */
	fields(): Pick<Session, 'references' | 'refsOff' | 'target' | 'aspect' | 'resolution' | 'pins' | 'cleanupModel' | 'planModel'> {
		return {
			references: this.refs.map((r) => ({ id: r.id, path: r.path, label: r.label })),
			refsOff: [...this.refsOff],
			target: this.target,
			aspect: this.aspect,
			resolution: this.resolution,
			pins: [...this.pins],
			cleanupModel: this.cleanupModel || null,
			...(this.planModel ? { planModel: this.planModel } : {})
		};
	}
}
