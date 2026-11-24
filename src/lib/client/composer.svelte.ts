import type { Attempt, ClientRef, Draft, FallbackOption, LibraryItem, Preview, RefineState, UnsavedResult } from '../types';
import type { SavedDraft } from './drafts';

export type Busy = '' | 'loading' | 'upload' | 'cleanup' | 'preview' | 'generate';

/**
 * One workspace's Studio: its work in progress, the task running in it, and its messages.
 * A task keeps a reference to the composer it started in, so it finishes there even after a switch.
 */
export class Composer {
	target = $state('');
	refs = $state<ClientRef[]>([]);
	idea = $state('');
	aspect = $state('');
	resolution = $state('');
	draft = $state<Draft | null>(null);
	cleanupModel = $state<string | null>(null);
	override = $state<string | null>(null);
	preview = $state<Preview | null>(null);
	/** The result being refined; new results record it as their parent. */
	refining = $state<LibraryItem | null>(null);
	/** The refined result's reference and the aspects pinned to keep; set together with `refining`. */
	refineState = $state<RefineState | null>(null);
	reviseSignal = $state(0);

	busy = $state<Busy>('');
	/** When the current cleanup or generation started, for the elapsed-time display. */
	startedAt = $state<number | null>(null);
	#status = $state('');
	#error = $state('');
	/** Told about every status and error change, to show it as a toast. */
	onmessage?: (kind: 'status' | 'error', text: string) => void;
	cleanupFailure = $state<{ message: string; attempts: Attempt[] } | null>(null);
	fallback = $state<{ options: FallbackOption[]; failures: string[] } | null>(null);
	/** A paid image that couldn't be saved; $state.raw so the image bytes aren't wrapped. */
	unsaved = $state.raw<{ result: UnsavedResult; message: string; images: { url: string; name: string }[] } | null>(null);

	constructor(readonly workspace: string) {}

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

	/** True while a cleanup or generation runs: the work that continues in the background. */
	get working(): boolean {
		return this.busy === 'cleanup' || this.busy === 'generate';
	}

	fail(message: string) {
		this.error = message;
		this.status = '';
	}

	/** What is saved in browser storage. */
	snapshot(): SavedDraft {
		return {
			target: this.target,
			idea: this.idea,
			aspect: this.aspect,
			resolution: this.resolution,
			refs: this.refs.map((r) => ({ id: r.id, path: r.path, label: r.label })),
			draft: $state.snapshot(this.draft),
			cleanupModel: this.cleanupModel,
			override: this.override,
			refining: $state.snapshot(this.refining),
			refineState: $state.snapshot(this.refineState)
		};
	}

	/** Fills in a saved draft. Reference previews start empty and are rebuilt from the files by the caller. */
	restore(d: SavedDraft) {
		this.target = d.target;
		this.idea = d.idea;
		this.aspect = d.aspect;
		this.resolution = d.resolution;
		this.refs = d.refs.map((r) => ({ ...r, preview: '' }));
		this.draft = d.draft;
		this.cleanupModel = d.cleanupModel;
		this.override = d.override;
		this.refining = d.refining;
		this.refineState = d.refining ? d.refineState : null;
	}
}
