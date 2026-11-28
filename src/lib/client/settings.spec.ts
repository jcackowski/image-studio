import { describe, expect, it } from 'vitest';
import { chooseSource } from '#lib/client/settings.ts';

const all = { picker: true, opfs: true, writable: true, indexedDB: true };

describe('chooseSource', () => {
	it('uses the folder picker wherever it exists', () => {
		expect(chooseSource(all)).toBe('picked');
		expect(chooseSource({ ...all, opfs: false, writable: false })).toBe('picked');
	});

	it('uses browser storage where there is no picker but files can be written there', () => {
		expect(chooseSource({ ...all, picker: false })).toBe('browser');
	});

	it('gives up without a write path, browser storage or IndexedDB', () => {
		expect(chooseSource({ ...all, picker: false, writable: false })).toBeNull();
		expect(chooseSource({ ...all, picker: false, opfs: false })).toBeNull();
		expect(chooseSource({ ...all, indexedDB: false })).toBeNull();
	});
});
