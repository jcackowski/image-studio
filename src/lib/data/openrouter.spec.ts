import { describe, expect, it } from 'vitest';
import { classifyStatus } from '#lib/data/openrouter.ts';

describe('classifyStatus', () => {
	it.each([408, 429, 500, 502, 503, 504, 524, 529])('%i is transient', (s) => {
		expect(classifyStatus(s)).toBe('transient');
	});
	it.each([400, 401, 402, 403, 404, 413])('%i is terminal', (s) => {
		expect(classifyStatus(s)).toBe('terminal');
	});
});
