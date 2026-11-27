import bundledFile from '../../../static/whats-new.json';
import { parseWhatsNew, unseenReleases, type Unseen } from '#lib/whats-new.ts';

/** This build's own notes: Vite inlines the JSON, so the tab keeps the copy it was built with. */
export const bundled = parseWhatsNew(bundledFile) ?? { releases: [] };

/**
 * The deployed releases this tab hasn't seen, or null when the deployed notes can't be read. The query string
 * makes the request miss the service worker's precache, which would answer with this build's copy.
 */
export async function loadUnseen(): Promise<Unseen | null> {
	try {
		const response = await fetch(`/whats-new.json?fresh=${Date.now()}`, { cache: 'no-store' });
		if (!response.ok) return null;
		const deployed = parseWhatsNew(await response.json());
		return deployed && unseenReleases(bundled, deployed);
	} catch {
		return null;
	}
}
