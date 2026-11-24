/** Whether a collapsible section was left closed in this browser. Storage can be unavailable; it then starts open. */
export function readCollapsed(key: string): boolean {
	try {
		return localStorage.getItem(key) === '1';
	} catch {
		return false;
	}
}

/** Remembers a collapsible section's state; without storage it lasts until the page closes. */
export function writeCollapsed(key: string, collapsed: boolean): void {
	try {
		localStorage.setItem(key, collapsed ? '1' : '0');
	} catch {
		// Nothing to do: the section still opens and closes.
	}
}
