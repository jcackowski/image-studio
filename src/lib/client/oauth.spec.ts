import { describe, expect, it } from 'vitest';
import { authUrl, challengeFor, checkCallback, PENDING_MAX_AGE_MS, randomToken, readCallback, withoutCallback } from '#lib/client/oauth.ts';

describe('challengeFor', () => {
	it('matches the S256 example in RFC 7636', async () => {
		expect(await challengeFor('dBjftJeZ4CVP-mB92K27uhbUJU1p1r_wW1gFWFOEjXk')).toBe('E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM');
	});
});

describe('randomToken', () => {
	it('is base64url and different each time', () => {
		const a = randomToken(48);
		expect(a).toMatch(/^[A-Za-z0-9_-]+$/);
		expect(a.length).toBe(64);
		expect(randomToken(48)).not.toBe(a);
	});
});

describe('authUrl', () => {
	it('asks for an S256 key with the chosen limit, a 90-day expiry, a label and the state', () => {
		const url = new URL(authUrl({ callback: 'http://127.0.0.1:5198/', challenge: 'abc', state: 'xyz', limit: 10 }));
		expect(url.origin + url.pathname).toBe('https://openrouter.ai/auth');
		expect(Object.fromEntries(url.searchParams)).toEqual({
			callback_url: 'http://127.0.0.1:5198/',
			code_challenge: 'abc',
			code_challenge_method: 'S256',
			limit: '10',
			expiration: '90-days',
			key_label: 'AI Image Studio',
			state: 'xyz'
		});
	});
});

describe('readCallback and withoutCallback', () => {
	it('reads the code and state and strips only them from the address', () => {
		const url = new URL('https://example.test/?code=c1&state=s1&keep=1#top');
		expect(readCallback(url)).toEqual({ code: 'c1', state: 's1' });
		expect(withoutCallback(url)).toBe('/?keep=1#top');
	});

	it('is null without a code', () => {
		expect(readCallback(new URL('https://example.test/?state=s1'))).toBeNull();
	});
});

describe('checkCallback', () => {
	const pending = { verifier: 'v', state: 's1', remember: true, at: 1_000 };

	it('accepts a matching state in time', () => {
		expect(checkCallback(pending, 's1', 2_000)).toBeNull();
	});

	it('rejects a different or missing state', () => {
		expect(checkCallback(pending, 's2', 2_000)).toMatch(/did not match/);
		expect(checkCallback(pending, '', 2_000)).toMatch(/did not match/);
	});

	it('rejects a missing or stale sign-in', () => {
		expect(checkCallback(null, 's1')).toMatch(/too long/);
		expect(checkCallback(pending, 's1', 1_000 + PENDING_MAX_AGE_MS + 1)).toMatch(/too long/);
	});
});
