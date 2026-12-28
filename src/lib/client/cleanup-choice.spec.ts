import { describe, expect, it } from 'vitest';
import { CHEAP_CLEANUP_MODEL, CLEANUP_CHAIN, DEFAULT_CLEANUP_MODEL } from '#lib/config.ts';
import { cleanupModelFor, mustAsk } from './cleanup-choice.ts';

describe('the model Clean up starts with', () => {
	it('is the session model when it has one, whatever the browser choice', () => {
		expect(cleanupModelFor('a/b', 'free')).toBe('a/b');
		expect(mustAsk('a/b', null)).toBe(false);
	});

	it('follows the browser choice otherwise', () => {
		expect(cleanupModelFor(null, 'free')).toBe(CLEANUP_CHAIN[0]);
		expect(cleanupModelFor(null, 'cheap')).toBe(CHEAP_CLEANUP_MODEL);
		expect(cleanupModelFor(null, 'paid')).toBe(DEFAULT_CLEANUP_MODEL);
	});

	it('asks once before using the paid default', () => {
		expect(mustAsk(null, null)).toBe(true);
		expect(mustAsk(null, 'paid')).toBe(false);
		expect(mustAsk(null, 'cheap')).toBe(false);
		expect(mustAsk(null, 'free')).toBe(false);
	});
});
