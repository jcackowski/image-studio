import { describe, expect, it } from 'vitest';
import { classifyStatus } from './openrouter';
import { isAllowedHost } from './host-check';
import { isAuthorizedShutdown } from './shutdown-check';

describe('classifyStatus', () => {
	it.each([408, 429, 500, 502, 503, 504, 524, 529])('%i is transient', (s) => {
		expect(classifyStatus(s)).toBe('transient');
	});
	it.each([400, 401, 402, 403, 404, 413])('%i is terminal', (s) => {
		expect(classifyStatus(s)).toBe('terminal');
	});
});

describe('isAllowedHost', () => {
	it('accepts the loopback address on the right port', () => {
		expect(isAllowedHost('127.0.0.1:5199', 5199)).toBe(true);
	});
	it.each([null, '', 'localhost:5199', '127.0.0.1:5198', '127.0.0.1', 'evil.example', 'evil.example:5199'])(
		'rejects %s',
		(host) => {
			expect(isAllowedHost(host, 5199)).toBe(false);
		}
	);
});

describe('isAuthorizedShutdown', () => {
	const token = 'a'.repeat(64);
	it('accepts the right token from the app or with no Origin', () => {
		expect(isAuthorizedShutdown({ token, origin: 'http://127.0.0.1:5199' }, token, 5199)).toBe(true);
		expect(isAuthorizedShutdown({ token, origin: null }, token, 5199)).toBe(true);
	});
	it('rejects a missing or wrong token', () => {
		expect(isAuthorizedShutdown({ token: null, origin: null }, token, 5199)).toBe(false);
		expect(isAuthorizedShutdown({ token: 'b'.repeat(64), origin: null }, token, 5199)).toBe(false);
		expect(isAuthorizedShutdown({ token: 'short', origin: null }, token, 5199)).toBe(false);
	});
	it('rejects a foreign Origin even with the right token', () => {
		expect(isAuthorizedShutdown({ token, origin: 'https://evil.example' }, token, 5199)).toBe(false);
	});
});
