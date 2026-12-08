/**
 * Whether a response is the built file that was asked for: a page only where a page was asked for (the site root
 * or an .html file), so a host's error page or app page sent under a script's or stylesheet's name never counts.
 * The service worker keeps only such responses, and the page replaces any other it finds in the worker's cache.
 */
export function isBuiltFile(href: string, root: string, response: Response): boolean {
	const page = (response.headers.get('content-type') ?? '').startsWith('text/html');
	return response.ok && (href === root || href.endsWith('.html')) === page;
}
