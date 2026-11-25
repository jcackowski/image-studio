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
