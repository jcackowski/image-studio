import { ASPECTS } from '../types';
import type { Aspect, Draft, LibraryItem, RefineState } from '../types';

/**
 * Each workspace's work in progress, kept in browser storage (not the library folder) so it survives a
 * reload and a browser restart. References are stored by id and path; their previews are rebuilt from the files.
 */
export interface SavedDraft {
	target: string;
	idea: string;
	aspect: string;
	resolution: string;
	refs: { id: string; path: string; label: string }[];
	draft: Draft | null;
	cleanupModel: string | null;
	override: string | null;
	/** The result being refined, as it was listed. */
	refining: LibraryItem | null;
	/** The refined result's reference and the aspects pinned to keep from it. */
	refineState: RefineState | null;
}

/** The part of Storage these functions use, so tests can pass a plain object. */
export type DraftStore = Pick<Storage, 'getItem' | 'setItem' | 'removeItem' | 'key' | 'length'>;

const PREFIX = 'draft:';

export function saveDraft(store: DraftStore, workspace: string, draft: SavedDraft): void {
	store.setItem(PREFIX + workspace, JSON.stringify(draft));
}

/** A workspace's saved draft, or null when there is none or it can't be read. */
export function loadDraft(store: DraftStore, workspace: string): SavedDraft | null {
	try {
		const text = store.getItem(PREFIX + workspace);
		if (!text) return null;
		const d = JSON.parse(text) as Partial<SavedDraft>;
		if (typeof d.idea !== 'string' || !Array.isArray(d.refs)) return null;
		return {
			target: typeof d.target === 'string' ? d.target : '',
			idea: d.idea,
			aspect: typeof d.aspect === 'string' ? d.aspect : '',
			resolution: typeof d.resolution === 'string' ? d.resolution : '',
			refs: d.refs.filter((r) => r && typeof r.id === 'string' && typeof r.path === 'string').map((r) => ({ id: r.id, path: r.path, label: String(r.label ?? '') })),
			draft: d.draft ?? null,
			cleanupModel: d.cleanupModel ?? null,
			override: d.override ?? null,
			refining: d.refining ?? null,
			refineState: readRefineState(d.refineState)
		};
	} catch {
		return null;
	}
}

function readRefineState(v: unknown): RefineState | null {
	const r = v as Partial<RefineState> | null | undefined;
	if (!r || typeof r.id !== 'string' || typeof r.seq !== 'number' || typeof r.seriesId !== 'string') return null;
	const pins = Array.isArray(r.pins) ? ASPECTS.filter((a: Aspect) => (r.pins as unknown[]).includes(a)) : [];
	return { id: r.id, seq: r.seq, seriesId: r.seriesId, pins };
}

/** Removes every workspace's saved draft, e.g. when a different library folder is connected. */
export function clearDrafts(store: DraftStore): void {
	const keys: string[] = [];
	for (let i = 0; i < store.length; i++) {
		const k = store.key(i);
		if (k?.startsWith(PREFIX)) keys.push(k);
	}
	for (const k of keys) store.removeItem(k);
}

/** True when a draft holds nothing worth keeping. */
export function isEmptyDraft(d: SavedDraft): boolean {
	return !d.idea.trim() && d.refs.length === 0 && !d.draft && !d.refining && !d.aspect && !d.resolution;
}
