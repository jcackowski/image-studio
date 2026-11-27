import { getContext, setContext } from 'svelte';

/** Where floating menus open: a panel in the browser's top layer (Popup), or the page body when there is none. */
export interface PortalTarget {
	readonly el: HTMLElement | undefined;
}

const KEY = Symbol('portal');

/**
 * Makes menus inside a top-layer panel open inside it. bits-ui portals its menus to the body by default, which the
 * top layer covers, so they would open behind the panel.
 */
export function setPortal(target: PortalTarget): void {
	setContext(KEY, target);
}

/** The enclosing panel, if any; call while a component starts. Pass `portal?.el ?? 'body'` to a bits-ui Portal's `to`. */
export function getPortal(): PortalTarget | undefined {
	return getContext<PortalTarget | undefined>(KEY);
}
