/** The app's addresses, in one place so links, redirects and navigation agree. */
export const routes = {
	library: '/',
	/** A session not saved yet; it moves to its own address once its file exists. */
	newSession: '/session',
	session: (id: string) => `/session/${id}`,
	trash: '/trash',
	allTrash: '/all-trash',
	usage: '/usage'
} as const;

export type View = 'library' | 'session' | 'trash' | 'alltrash' | 'usage';

/** The view a route id shows (`page.route.id` from $app/state). */
export function viewOf(routeId: string | null): View {
	if (routeId?.startsWith('/session')) return 'session';
	if (routeId === '/trash') return 'trash';
	if (routeId === '/all-trash') return 'alltrash';
	if (routeId === '/usage') return 'usage';
	return 'library';
}

/** The address for a link from the hash-based version of the app (#library, #session/<id>…), or null for any other hash. */
export function fromOldHash(hash: string): string | null {
	const session = /^#session\/(s_[a-f0-9]{12})$/.exec(hash);
	if (session) return routes.session(session[1]);
	const views: Record<string, string> = { '#library': routes.library, '#new': routes.newSession, '#trash': routes.trash, '#all-trash': routes.allTrash, '#usage': routes.usage };
	return views[hash] ?? null;
}
