import type { Box } from '#lib/paste-back.ts';
import type { Point } from '#lib/marks.ts';

export const REF_ROLES = ['edit-target', 'subject', 'style', 'composition', 'other'] as const;
export type RefRole = (typeof REF_ROLES)[number];

/** Parts of an image a recipe's Always lines can set, so they stay the same across images. */
export const ASPECTS = ['subject', 'pose', 'composition', 'camera', 'setting', 'lighting', 'colour', 'style', 'text'] as const;
export type Aspect = (typeof ASPECTS)[number];

/** An aspect and how it looks: a recipe's Always line, or a line drafted from an image. */
export interface KeepItem {
	aspect: Aspect;
	detail: string;
}

/**
 * The shape each kind of stored file is written in. When what a kind holds changes, its number goes up and a step in
 * data/migrate-steps.ts converts older files when a library opens; any other number was made by another version of
 * the app.
 */
export const FORMATS = { workspace: 3, session: 4, recipe: 2, record: 5, usage: 2 } as const;

/** The kinds of stored file, each with its own format number. */
export type FileKind = keyof typeof FORMATS;

/** A reference image as a session board or a recipe holds it. */
export interface Ref {
	/** Its id in refs/ (the SHA-256 of its bytes). */
	id: string;
	/** Its library path, refs/<id>.<ext>. */
	path: string;
	/** Kebab case, named next to its number in the prompt. */
	label: string;
	role: RefRole;
	/** At most a few words on what to take from it; may be empty. */
	note: string;
}

/**
 * Where a kept aspect came from, as a message and its image record it: a recipe in the session, or (in messages from
 * before recipes were the only source) the image worked on.
 */
export type KeepSource = { kind: 'image' } | { kind: 'recipe'; id: string };

/** One kept aspect as sent: at most one per aspect, except subject, which may come from several recipes. */
export interface KeepEntry {
	aspect: Aspect;
	from: KeepSource;
}

/** What the next message works on: an image of the session (its uid), or nothing, starting a new shot. */
export type Working = { kind: 'image'; result: string } | { kind: 'new-shot' };

/** A recipe as used by a message or an image: which one, and which version. */
export interface RecipeUse {
	id: string;
	version: number;
}

/** What a recipe holds: the parts that are copied into a session and kept for each earlier version. */
export interface RecipeContent {
	/** What must hold in every image made with it, one line per aspect. */
	always: KeepItem[];
	/** Extra instructions, sent after its lines; may be empty. */
	notes: string;
	references: Ref[];
	/** A first message put in the message box when a session starts from it; may be empty. */
	starter: string;
	/** Settings a session starts with; empty strings leave the session's own choice. */
	defaults: { target: string; aspect: string; resolution: string };
}

/** A reusable starting point. Stored in recipes/<id>.json. */
export interface Recipe extends RecipeContent {
	format: typeof FORMATS.recipe;
	/** rc_ plus 12 hex characters; never changes. */
	id: string;
	name: string;
	/** One line: what it makes. */
	summary: string;
	createdAt: string;
	updatedAt: string;
	/** When it went to the trash, or null. */
	trashedAt: string | null;
	/** Starts at 1; each save that changes its content adds one. */
	version: number;
	/** Earlier versions, newest first. */
	history: (RecipeContent & { version: number; at: string })[];
	/** The session it was first saved from, or null. */
	from: { workspace: string; session: string } | null;
}

/** A recipe as copied into a session. */
export interface SessionRecipe {
	id: string;
	version: number;
	name: string;
	always: KeepItem[];
	notes: string;
	references: Ref[];
}

/** What a message was sent with. */
export interface Setup {
	working: Working;
	keep: KeepEntry[];
	/** Reference ids in request order, as sent. */
	refIds: string[];
	/** For marked changes, the reference id of the guide (the image with the marked areas outlined); otherwise null. */
	guide: string | null;
	recipes: RecipeUse[];
	model: string;
	settings: Record<string, string>;
}

/** A message in a session's chat. */
export interface ChatMessageEntry {
	kind: 'message';
	id: string;
	at: string;
	/** What you sent: your message, or for marked changes their notes (marksSummary); the full prompt is in the image's record. */
	text: string;
	/** The model that cleaned the text up before it was sent, if any. */
	cleanedBy: string | null;
	setup: Setup;
	/** The image it made (its uid), once saved. */
	result: string | null;
	costUsd: number | null;
	error: string | null;
}

/** A one-line marker in a session's chat. */
export interface ChatMarker {
	kind: 'marker';
	id: string;
	at: string;
	marker: 'new-shot' | 'back-to' | 'applied';
	/** The image it refers to (its uid), for back-to. */
	result: string | null;
	recipe: { id: string; version: number; name: string } | null;
}

export type ChatEntry = ChatMessageEntry | ChatMarker;

/** A file in the library folder that couldn't be read or failed its check, and why. */
export interface SkippedFile {
	path: string;
	reason: string;
}

/** A chat model that returns schema-checked JSON, for Clean up (which also needs it to read images) or Plan. */
export interface CleanupModelInfo {
	id: string;
	name: string;
	free: boolean;
	/** US dollars per token, from OpenRouter's listing. */
	pricing: { prompt: number; completion: number };
	/** Whether it reads images; Clean up needs that, Plan doesn't. */
	vision: boolean;
	/** Request parameters it accepts, from OpenRouter's listing; seed and temperature are sent only when listed. */
	params: string[];
}

/** What Plan asks about after the moment, broad to specific: the aspects in that order, then the shape. */
export const PLAN_TOPICS = ['subject', 'pose', 'setting', 'composition', 'camera', 'lighting', 'colour', 'style', 'text', 'aspect'] as const;
export type PlanTopic = 'moment' | (typeof PLAN_TOPICS)[number];

export interface PlanOption {
	/** At most a few words. */
	label: string;
	/** One sentence on how the image would look. */
	detail: string;
}

export interface PlanQuestion {
	topic: PlanTopic;
	question: string;
	options: PlanOption[];
	/** The option the model would pick, preselected. */
	default: number;
}

/** An answer to a plan question: one of its options, your own words, or the model's choice. */
export type PlanAnswer = { choice: number } | { other: string } | { decide: true };

/** Plan's first step: what it understood, what the story settles, and which moment to show. */
export interface PlanStart {
	summary: string;
	assumed: string[];
	moment: PlanQuestion;
}

/** Plan's last step: the prompt and a short title. */
export interface PlanDraft {
	title: string;
	prompt: string;
}

/** A finished plan, kept with the session. `questions[0]` is the moment. */
export interface SessionPlan {
	story: string;
	model: string;
	summary: string;
	assumed: string[];
	questions: PlanQuestion[];
	answers: PlanAnswer[];
	prompt: string;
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
	/** Its board label in kebab case, named next to its number in the prompt. */
	label?: string;
}

export interface Draft {
	/** Short title written by the cleanup model; names the ticket and the saved files. */
	title?: string;
	prompt: string;
	references: DraftReference[];
	suggested: { aspect_ratio?: string; resolution?: string };
	questions: string[];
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
	role: RefRole;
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
	/** Best guess at what Send will cost, for all its images (one per marked area's crop), or null when there is no basis yet. */
	estimate: { usd: number; basis: string; images: number } | null;
}

export interface FallbackOption {
	id: string;
	name: string;
	price: PriceSummary;
	adjustments: Adjustment[];
	droppedRefIds: string[];
}

/**
 * The marked areas a send didn't change: each failed or unusable crop's areas (by index) and why, and the paid answers
 * that didn't line up with their crops, held unsaved to download or discard (discardHeld). Empty for other sends.
 */
export interface Missed {
	areas: { areas: number[]; reason: string }[];
	held: UnsavedResult[];
}

export type GenerateResult =
	| { kind: 'done'; sidecar: OutputSidecar; missed: Missed; attempts: Attempt[] }
	| { kind: 'error'; message: string; attempts: Attempt[] }
	| { kind: 'fallback'; options: FallbackOption[]; attempts: Attempt[] }
	| { kind: 'unsaved'; message: string; unsaved: UnsavedResult; missed: Missed; attempts: Attempt[] }
	/** A marked change none of whose areas could be pasted, though some answers were paid for (`missed.held`). */
	| { kind: 'notPasted'; message: string; missed: Missed; attempts: Attempt[] };

/** A generated, paid-for image that could not be written to the folder; kept in the page to save again or download. */
export interface UnsavedResult {
	images: ImageBytes[];
	/** The image model's own answers, one per pasted crop, when only the marked areas were taken from them; otherwise empty. */
	raw: ImageBytes[];
	meta: Omit<OutputSidecar, 'id' | 'uid' | 'files' | 'sha256' | 'createdAt' | 'workspace' | 'marked'> & { workspace: string; marked: MarkedUse | null };
}

/** An image's bytes as the image model returned them (or as pasted back), with the type it said, if any. */
export interface ImageBytes {
	bytes: Uint8Array;
	mediaType?: string;
}

/** One request of a marked change: the areas it carried (by index), the crop sent (0 to 1 of the image), and what it used and cost. */
export interface MarkedCrop {
	areas: number[];
	box: Box;
	model: string;
	settings: Record<string, string>;
	costUsd: number | null;
}

/** How a result made with marked changes used the image model's answers. */
export interface MarkedUse {
	/** Each marked area's outline, 0 to 1 across and down, as sent. */
	areas: Point[][];
	/** Each area's note as typed, in the same order; empty for results whose notes couldn't be recovered. */
	notes: string[];
	/** The note for all the areas, or empty. */
	note: string;
	/**
	 * 'areas': only the marked areas were taken from the model's answers and blended into the image worked on.
	 * 'whole': the model's whole image was kept (results made before the image worked on was always kept; new
	 * results are always 'areas').
	 */
	kept: 'areas' | 'whole';
	/** The requests whose answers were used, in order: one crop per marked area (or per group of close areas). */
	crops: MarkedCrop[];
}

/** A question Clean up asks about a request, with the numbers of the marked areas it concerns (none for a typed message). */
export interface CleanupQuestion {
	marks: number[];
	question: string;
	options: PlanOption[];
	/** The option the model would pick, preselected. */
	default: number;
}

/**
 * One reply from Clean up. The rewrite is always complete: it uses the answers so far and the model's own picks for
 * the rest, so it can be sent as it is. The request is settled when there are no questions.
 */
export interface CleanupReply {
	/** What the model takes the person to be after. */
	goal: string;
	/** What works against something else in the request. */
	conflicts: string[];
	/** Short names of what is still undecided. */
	open: string[];
	questions: CleanupQuestion[];
	/** The rewritten message; empty for marked changes. */
	prompt: string;
	/** The rewritten note of each marked area, in order; empty for a typed message. */
	notes: string[];
	/** A short title for the image; never for marked changes. */
	title?: string;
	suggested: Draft['suggested'];
}

/** A round of Clean up's questions and the answers to them, one per question. */
export interface CleanupRound {
	reply: CleanupReply;
	answers: PlanAnswer[];
}

export type CleanupResult =
	| { ok: true; reply: CleanupReply; model: string; cached: boolean; costUsd: number; attempts: Attempt[] }
	| { ok: false; attempts: Attempt[]; message: string; stopped?: boolean };

/** One line of usage/usage.jsonl in the library folder: a billable or free OpenRouter call. */
export interface UsageEntry {
	format: typeof FORMATS.usage;
	at: string;
	kind: 'image' | 'cleanup' | 'plan' | 'naming' | 'recipe';
	model: string;
	costUsd: number | null;
	tokens: number | null;
	/** The workspace the call was made for, or null when it wasn't made for one. */
	workspace: string | null;
	/** The session the call was made for (an image, or Clean up, Plan, naming or drafting in it), or null when none. */
	session: string | null;
	/** Image lines: the result's uid, or null when the image couldn't be saved. Null on other lines. */
	resultId: string | null;
	/** Image lines: the uid of the result it was refined from. Null on other lines and for a shot's first image. */
	parentId: string | null;
	/** Image lines: the result's title. Null on other lines. */
	title: string | null;
}

export interface UsageBucket {
	cost: number;
	tokens: number;
	images: number;
	cleanups: number;
	plans: number;
}

export interface UsageSummary {
	periods: { today: UsageBucket; week: UsageBucket; month: UsageBucket; all: UsageBucket };
	/** Oldest first, one entry per local calendar day. */
	daily: ({ date: string } & UsageBucket)[];
	/** Spend by local hour of day, 0 to 23. */
	byHour: { hour: number; cost: number; images: number }[];
	byModel: { model: string; kind: UsageEntry['kind']; count: number; tokens: number; cost: number }[];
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
	format: typeof FORMATS.record;
	/** The record's library path, e.g. outputs/2026-11/<stamp>-<model>.json. Set from where the file is; it can change if the file moves. */
	id: string;
	/** Random id that never changes, e.g. r_0123456789abcdef. Everything that links to a result uses it. */
	uid: string;
	/** The result this one was refined from (its uid), or null when it starts a shot. */
	parentId: string | null;
	/** The shot it belongs to (sh_ plus 12 hex): its parent's, or a new one when it has no parent. */
	shot: string;
	title: string;
	idea: string;
	/** The prompt as sent. */
	prompt: string;
	model: string;
	settings: Record<string, string>;
	/** Reference ids in request order, as sent. */
	refIds: string[];
	/** Aspects kept and where from, as sent. */
	keep: KeepEntry[];
	/** Recipes that were on, as sent. */
	recipes: RecipeUse[];
	cleanupModel: string | null;
	costUsd: number | null;
	/** usage.total_tokens from OpenRouter, or null when not reported. */
	tokens: number | null;
	createdAt: string;
	files: string[];
	/** SHA-256 of each image file, in the same order as files. */
	sha256: string[];
	/** For marked changes: the areas sent and how the model's image was used. Null for any other result. */
	marked: (MarkedUse & {
		/** The model's own answers, unchanged: one per crop when kept is 'areas', none when it is 'whole'. */
		raw: string[];
		/** SHA-256 of each raw image, in the same order. */
		rawSha256: string[];
	}) | null;
	/** For an image added from a file instead of made by a model: the file's name. Null for every made image. */
	imported: { name: string } | null;
	/** The workspace the result belongs to. */
	workspace: string;
	/** The session the result was made in. */
	session: string;
	/** When it went to the trash, or null. */
	trashedAt: string | null;
	/** True when it went to the trash because its whole workspace was deleted, so restoring the workspace brings it back. */
	trashedWithWorkspace: boolean;
	/** True when it went to the trash with its session, so it is listed, restored and deleted with that session. */
	trashedWithSession: boolean;
}

/** An image's aspect ratio ("16:9") and resolution ("1K"); each empty where the model takes no such parameter. */
export interface Shape {
	aspect: string;
	resolution: string;
}

/** One image being worked on. Stored in workspaces/<workspace id>/sessions/<id>.json. */
export interface Session {
	format: typeof FORMATS.session;
	/** s_ plus 12 hex characters; never changes. */
	id: string;
	workspace: string;
	title: string;
	/** True once the title was set by a cleanup or by you; until then the first cleanup may name the session. */
	named: boolean;
	createdAt: string;
	/** The last change to the session; the Library lists sessions by it, newest first. */
	updatedAt: string;
	/** When it went to the trash, or null. */
	trashedAt: string | null;
	/** What the next message works on. A new session starts with { kind: 'new-shot' }. */
	working: Working;
	/** The references board: only images you added. */
	references: Ref[];
	/** Reference ids (board or recipe) left out of the next message. */
	refsOff: string[];
	recipes: SessionRecipe[];
	/**
	 * The recipe (its id) the next message restyles the working image with, sending its Always lines; null otherwise.
	 * Set by Apply recipe on the current image, and cleared once the next image is saved or another image is chosen.
	 */
	restyle: string | null;
	/** Image model. */
	target: string;
	/**
	 * The aspect and resolution of the next new image (the first, or the first of a new shot). An image made from
	 * another keeps that image's, unless a whole-image change asks for others for that one message (Composer.reshape).
	 */
	newImage: Shape;
	/** Model tried first for prompt cleanup, or null for the free chain. */
	cleanupModel: string | null;
	/** Model tried first for Plan image, or null for the free chain. */
	planModel: string | null;
	/** The plan the first prompt came from, or null. */
	plan: SessionPlan | null;
	chat: ChatEntry[];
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

/** A workspace: its own Library and Trash. Stored in workspaces/<id>/workspace.json. */
export interface Workspace {
	format: typeof FORMATS.workspace;
	/** Short, random and never changes, e.g. ws_7f3a2c. Default's is "default". */
	id: string;
	name: string;
	createdAt: string;
	/** When it went to the trash, or null. */
	trashedAt: string | null;
	/** The model tried first for prompt cleanup in this workspace, or null for the free chain. */
	cleanupModel: string | null;
	/** What the workspace is for, as context for the helper models (never sent to the image model); empty for none. */
	description: string;
	/** Sent with every image request in the workspace, one per line, in order. */
	rules: string[];
}

/** What the helper models are told about a workspace. */
export type WorkspaceDetails = Pick<Workspace, 'description' | 'rules'>;

/** What the Workspace details dialog edits: the name, description and rules. */
export type WorkspaceEdit = Pick<Workspace, 'name' | 'description' | 'rules'>;
