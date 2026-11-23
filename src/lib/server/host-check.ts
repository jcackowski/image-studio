/**
 * Only requests addressed to this app's own loopback address are allowed.
 * A DNS-rebinding page still sends its own domain in Host, so it is refused.
 */
export function isAllowedHost(host: string | null, port: number): boolean {
	return host === `127.0.0.1:${port}`;
}
