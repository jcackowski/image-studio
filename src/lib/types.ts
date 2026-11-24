export const REF_ROLES = ['edit-target', 'subject', 'style', 'composition', 'other'] as const;
export type RefRole = (typeof REF_ROLES)[number];

/** Parts of an image that can be pinned when refining, so they are kept while the rest changes. */
export const ASPECTS = ['subject', 'pose', 'composition', 'camera', 'setting', 'lighting', 'colour', 'style', 'text'] as const;
export type Aspect = (typeof ASPECTS)[number];

/** The result being refined: its reference id, its place in its series, and the aspects pinned to keep. */
export interface RefineState {
	id: string;
	seq: number;
	/** The series' first result, so pins carry over while refining within one series. */
	seriesId: string;
	pins: Aspect[];
}

/** A pinned aspect and how it looks in the refined image, as described by the cleanup model. */
export interface KeepItem {
	aspect: Aspect;
	detail: string;
}

/** A model that can clean up a prompt: reads images and returns schema-checked JSON. */
export interface CleanupModelInfo {
	id: string;
	name: string;
	free: boolean;
	/** US dollars per token, from OpenRouter's listing. */
	pricing: { prompt: number; completion: number };
}

export type ParamSpec =
	| { type: 'enum'; values: (string | number)[] }
	| { type: 'range'; min: number; max: number };

export interface CatalogModel {
	id: string;
	name: string;
	description?: string;
	architecture?: { input_modalities?: string[]; output_modalities?: string[] };
	supported_parameters: Record<string, ParamSpec>;
}

export interface PriceLine {
	billable: string;
	unit: string;
	cost_usd: number;
	variant?: string;
}

/** What the UI shows about a model's price. */
export type PriceSummary =
	| { kind: 'per-image'; usd: number; variant?: string }
	| { kind: 'per-token'; usdPerToken: number }
	| { kind: 'unknown' };

export interface DraftReference {
	id: string;
	role: RefRole;
	note: string;
}

export interface Draft {
	/** Short title written by the cleanup model; names the ticket and the saved files. */
	title?: string;
	prompt: string;
	references: DraftReference[];
	suggested: { aspect_ratio?: string; resolution?: string };
	questions: string[];
	/** When refining: the refined result's reference and each pinned aspect (detail is empty until described). */
	keep?: { ref: string; items: KeepItem[] };
}

export interface UiChoices {
	aspect_ratio?: string;
	resolution?: string;
}

export interface Adjustment {
	param: string;
	requested: string;
	used: string | null;
	reason: string;
}

export interface RefInfo {
	id: string;
	ext: string;
	/** Path under the library route, e.g. refs/<sha>.png */
	path: string;
}

/** A reference on the table in the browser: its stored id, library path and small preview. */
export interface ClientRef {
	id: string;
	path: string;
	preview: string;
	label: string;
}

export interface Attempt {
	model: string;
	error: string;
}

export interface Preview {
	model: string;
	modelName: string;
	prompt: string;
	settings: Record<string, string>;
	adjustments: Adjustment[];
	usedRefIds: string[];
	droppedRefIds: string[];
	price: PriceSummary;
	/** Best guess at what Send will cost, or null when there is no basis yet. */
	estimate: { usd: number; basis: string } | null;
}

export interface FallbackOption {
	id: string;
	name: string;
	price: PriceSummary;
	adjustments: Adjustment[];
	droppedRefIds: string[];
}

export type GenerateResult =
	| { kind: 'done'; sidecar: OutputSidecar; attempts: Attempt[] }
	| { kind: 'error'; message: string; attempts: Attempt[] }
	| { kind: 'fallback'; options: FallbackOption[]; attempts: Attempt[] }
	| { kind: 'unsaved'; message: string; unsaved: UnsavedResult; attempts: Attempt[] };

/** A generated, paid-for image that could not be written to the folder; kept in the page to save again or download. */
export interface UnsavedResult {
	images: { bytes: Uint8Array; mediaType?: string }[];
	meta: Omit<OutputSidecar, 'id' | 'uid' | 'files' | 'sha256' | 'createdAt' | 'workspace'> & { workspace: string };
}

export type CleanupResult =
	| { ok: true; draft: Draft; model: string; cached: boolean; attempts: Attempt[] }
	| { ok: false; attempts: Attempt[]; message: string };

export interface LibraryItem extends OutputSidecar {
	refs: RefInfo[];
	/** Id of the first result in this item's series (itself when it was not refined from anything). */
	rootId: string;
	/** 1-based position in the series, oldest first. */
	seq: number;
	/** Position of the result this was refined from, or null. */
	parentSeq: number | null;
	seriesSize: number;
	/** Sum over the series' saved results; null parts are left out. */
	seriesCost: number;
	seriesTokens: number;
}

/** One line of usage/usage.jsonl in the library folder: a billable or free OpenRouter call. */
export interface UsageEntry {
	at: string;
	kind: 'image' | 'cleanup';
	model: string;
	costUsd: number | null;
	tokens: number | null;
	/** Image entries only. */
	resultId?: string;
	/** The workspace the image was made in. Missing on lines written before workspaces existed. */
	workspace?: string;
	parentId?: string | null;
	title?: string;
}

export interface UsageBucket {
	cost: number;
	tokens: number;
	images: number;
	cleanups: number;
}

export interface UsageSummary {
	periods: { today: UsageBucket; week: UsageBucket; month: UsageBucket; all: UsageBucket };
	/** Oldest first, one entry per local calendar day. */
	daily: ({ date: string } & UsageBucket)[];
	/** Spend by local hour of day, 0 to 23. */
	byHour: { hour: number; cost: number; images: number }[];
	byModel: { model: string; kind: 'image' | 'cleanup'; count: number; tokens: number; cost: number }[];
	bySeries: { rootId: string; title: string; images: number; tokens: number; cost: number; lastAt: string }[];
	/** Entries with no reported cost or tokens. */
	unreported: { cost: number; tokens: number };
}

export interface AccountUsage {
	usageDaily: number | null;
	usageWeekly: number | null;
	usageMonthly: number | null;
	usage: number | null;
	limit: number | null;
	limitRemaining: number | null;
}

export interface ModelInfo {
	id: string;
	name: string;
	supported_parameters: Record<string, ParamSpec>;
}

export interface OutputSidecar {
	/** The record's library path, e.g. outputs/2026-11/<stamp>-<model>.json */
	id: string;
	/** Random id that never changes, e.g. r_0123456789abcdef. Missing on older records, whose path is their id. */
	uid?: string;
	/** The result this one was refined from (its uid, or its path for an older parent), if any. */
	parentId: string | null;
	/** Missing on results saved before titles existed. */
	title?: string;
	idea: string;
	prompt: string;
	model: string;
	settings: Record<string, string>;
	refIds: string[];
	cleanupModel: string | null;
	costUsd: number | null;
	/** Set while the result is in the trash: when it was deleted. */
	trashedAt?: string;
	/** Set when it went to the trash because its whole workspace was deleted, so restoring the workspace brings it back. */
	trashedWithWorkspace?: boolean;
	/** Set when it went to the trash with its session, so it is listed, restored and deleted with that session. */
	trashedWithSession?: boolean;
	/** usage.total_tokens from OpenRouter; missing on older results or when not reported. */
	tokens?: number | null;
	createdAt: string;
	files: string[];
	/** SHA-256 of each image file, in the same order as files. Missing on older records. */
	sha256?: string[];
	/** The workspace the result belongs to. Missing on older records, which belong to Default. */
	workspace?: string;
	/** The session the result was made in. Missing on results saved before sessions existed. */
	session?: string;
}

/** One message sent in a session's chat. */
export interface ChatMessage {
	id: string;
	at: string;
	/** The text as sent. */
	text: string;
	/** The model that cleaned the text up before it was sent, if any. */
	cleanedBy?: string;
	/** References from the board that were ticked for this message. */
	refIds: string[];
	pins: Aspect[];
	settings: Record<string, string>;
	model: string;
	/** The result this message made (its uid), once saved. */
	result?: string;
	costUsd?: number | null;
	error?: string;
}

/** A reference on a session's board, as stored: its id, library path and label. */
export interface BoardRef {
	id: string;
	path: string;
	label: string;
}

/** One image being worked on. Stored in workspaces/<workspace id>/sessions/<id>.json. */
export interface Session {
	/** s_ plus 12 hex characters; never changes. */
	id: string;
	workspace: string;
	title: string;
	/** True once the title was set by a cleanup or by you; until then the first cleanup may name the session. */
	named: boolean;
	createdAt: string;
	/** The last change to the session; the Library lists sessions by it, newest first. */
	updatedAt: string;
	/** The image you picked to refine (its uid); null means the latest image. */
	currentResult: string | null;
	/** Set while the session is in the trash: when it was deleted. */
	trashedAt?: string;
	/** The references board: only images the person added. */
	references: BoardRef[];
	/** Image model. */
	target: string;
	aspect: string;
	resolution: string;
	/** Model tried first for prompt cleanup; null means the free chain. */
	cleanupModel: string | null;
	pins: Aspect[];
	/** Board references left out of the next message; every other board reference is sent. */
	refsOff: string[];
	messages: ChatMessage[];
}

/** A result in a session, numbered oldest first. */
export interface SessionItem extends OutputSidecar {
	seq: number;
	/** The number of the image it was made from, or null. */
	parentSeq: number | null;
}

/** A session as the Library lists it. */
export interface SessionCard {
	session: Session;
	/** The image shown on its tile: its current image, else its latest; null before the first image. */
	cover: OutputSidecar | null;
	images: number;
	cost: number;
}

/** A session in the trash, with what went with it and its workspace's name. */
export interface TrashedSession {
	session: Session;
	/** Its latest image, for the Trash tile; null when it had none. */
	cover: OutputSidecar | null;
	images: number;
	workspaceName: string;
}

/** A trashed result in All trash, with the name of its workspace. */
export interface TrashedResult extends OutputSidecar {
	workspaceName: string;
}

/** A workspace: its own Library, Trash and source folder. Stored in workspaces/<id>/workspace.json. */
export interface Workspace {
	/** Short, random and never changes, e.g. ws_7f3a2c. Default's is "default". */
	id: string;
	name: string;
	/** Missing on Default until it has a file. */
	createdAt?: string;
	/** Set while the workspace is in the trash. */
	trashedAt?: string;
	/** Its source artwork folder, library-relative: source for Default, source/<name at creation> otherwise. */
	sourceDir: string;
	/** The model tried first for prompt cleanup in this workspace. Missing means the free chain. */
	cleanupModel?: string;
}
