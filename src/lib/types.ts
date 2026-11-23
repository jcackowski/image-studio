export const REF_ROLES = ['edit-target', 'subject', 'style', 'composition', 'other'] as const;
export type RefRole = (typeof REF_ROLES)[number];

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
	| { kind: 'fallback'; options: FallbackOption[]; attempts: Attempt[] };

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
}

export interface ModelInfo {
	id: string;
	name: string;
	supported_parameters: Record<string, ParamSpec>;
}

export interface OutputSidecar {
	/** The record's library path, e.g. outputs/2026-11/<stamp>-<model>.json */
	id: string;
	/** The result this one was refined from, if any. */
	parentId: string | null;
	idea: string;
	prompt: string;
	model: string;
	settings: Record<string, string>;
	refIds: string[];
	cleanupModel: string | null;
	costUsd: number | null;
	createdAt: string;
	files: string[];
}
