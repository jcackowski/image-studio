import { describe, expect, it } from 'vitest';
import { formatBytes } from '#lib/bytes.ts';

describe('formatBytes', () => {
	it('uses KB, MB or GB', () => {
		expect(formatBytes(10)).toBe('1 KB');
		expect(formatBytes(3 * 1024 * 1024)).toBe('3.0 MB');
		expect(formatBytes(1.5 * 1024 * 1024 * 1024)).toBe('1.50 GB');
	});
});
