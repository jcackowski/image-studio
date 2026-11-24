/**
 * Connect OpenRouter: OpenRouter's OAuth PKCE flow, which signs the user in (or up) on openrouter.ai
 * and sends them back with a code that is exchanged for a new key with a spending limit and expiry.
 */
import { KEY_EXPIRATION } from '#lib/config.ts';
import { openrouter } from '#lib/data/openrouter.ts';

const AUTH = 'https://openrouter.ai/auth';

/** Pending Connect entries older than this are ignored: OpenRouter's codes expire after 10 minutes. */
export const PENDING_MAX_AGE_MS = 15 * 60 * 1000;

function base64url(bytes: Uint8Array): string {
	let s = '';
	for (const b of bytes) s += String.fromCharCode(b);
	return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

export function randomToken(bytes = 32): string {
	return base64url(crypto.getRandomValues(new Uint8Array(bytes)));
}

/** The S256 code challenge for a verifier. */
export async function challengeFor(verifier: string): Promise<string> {
	const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(verifier));
	return base64url(new Uint8Array(digest));
}

export function authUrl(opts: { callback: string; challenge: string; state: string; limit: number }): string {
	const q = new URLSearchParams({
		callback_url: opts.callback,
		code_challenge: opts.challenge,
		code_challenge_method: 'S256',
		limit: String(opts.limit),
		expiration: KEY_EXPIRATION,
		key_label: 'AI Image Studio',
		state: opts.state
	});
	return `${AUTH}?${q}`;
}

/** The code and state OpenRouter put on the callback URL, if it has a code. */
export function readCallback(url: URL): { code: string; state: string } | null {
	const code = url.searchParams.get('code');
	if (!code) return null;
	return { code, state: url.searchParams.get('state') ?? '' };
}

/** The address without the callback's code and state, to replace the one in the address bar. */
export function withoutCallback(url: URL): string {
	const clean = new URL(url);
	clean.searchParams.delete('code');
	clean.searchParams.delete('state');
	return clean.pathname + clean.search + clean.hash;
}

export interface Pending {
	verifier: string;
	state: string;
	remember: boolean;
	at: number;
}

/** Why a callback can't be used, or null when it matches the Connect that was started here. */
export function checkCallback(pending: Pending | null, state: string, now = Date.now()): string | null {
	if (!pending || now - pending.at > PENDING_MAX_AGE_MS) return 'The sign-in took too long or was started elsewhere.';
	if (!state || state !== pending.state) return 'The reply from OpenRouter did not match this sign-in.';
	return null;
}

export async function exchange(code: string, verifier: string): Promise<string> {
	const res = await openrouter<{ key?: string }>('/auth/keys', {
		body: { code, code_verifier: verifier, code_challenge_method: 'S256' },
		timeoutMs: 15_000
	});
	if (!res.key) throw new Error('OpenRouter did not send a key.');
	return res.key;
}
