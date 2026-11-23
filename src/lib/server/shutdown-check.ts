import { timingSafeEqual } from 'node:crypto';

export function isAuthorizedShutdown(
	headers: { token: string | null; origin: string | null },
	expectedToken: string,
	port: number
): boolean {
	if (headers.origin !== null && headers.origin !== `http://127.0.0.1:${port}`) return false;
	if (!headers.token) return false;
	const a = Buffer.from(headers.token);
	const b = Buffer.from(expectedToken);
	return a.length === b.length && timingSafeEqual(a, b);
}
