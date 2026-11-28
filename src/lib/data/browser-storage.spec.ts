import { describe, expect, it } from 'vitest';
import { libraryName } from '#lib/data/browser-storage.ts';

describe('libraryName', () => {
	it('is library until a restore names another folder', () => {
		expect(libraryName(null)).toBe('library');
		expect(libraryName('library-2026-11-28T12-00-00-000Z\n')).toBe('library-2026-11-28T12-00-00-000Z');
	});

	it('ignores anything that is not a library folder name', () => {
		expect(libraryName('../x')).toBe('library');
		expect(libraryName('backup.zip')).toBe('library');
		expect(libraryName('')).toBe('library');
	});
});
