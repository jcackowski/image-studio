import { describe, expect, it } from 'vitest';
import { clampWidth, readWidth, writeWidth, type WidthStore } from '#lib/client/panel-width.ts';

function memoryStore(): WidthStore & { map: Map<string, string> } {
	const map = new Map<string, string>();
	return { map, getItem: (k) => map.get(k) ?? null, setItem: (k, v) => void map.set(k, v) };
}

const throwing: WidthStore = {
	getItem: () => {
		throw new Error('blocked');
	},
	setItem: () => {
		throw new Error('blocked');
	}
};

describe('clampWidth', () => {
	it('keeps a width inside the range', () => {
		expect(clampWidth(300, 240, 384)).toBe(300);
	});
	it('raises a width below the minimum', () => {
		expect(clampWidth(100, 240, 384)).toBe(240);
	});
	it('lowers a width above the maximum', () => {
		expect(clampWidth(900, 240, 384)).toBe(384);
	});
	it('rounds to whole pixels', () => {
		expect(clampWidth(300.6, 240, 384)).toBe(301);
	});
});

describe('readWidth and writeWidth', () => {
	it('round-trips a saved width', () => {
		const store = memoryStore();
		writeWidth(store, 'sidebar-width', 312);
		expect(readWidth(store, 'sidebar-width')).toBe(312);
	});
	it('returns null when nothing is saved', () => {
		expect(readWidth(memoryStore(), 'sidebar-width')).toBeNull();
	});
	it('returns null for a value that is not a positive number', () => {
		const store = memoryStore();
		for (const bad of ['abc', '', '0', '-5', 'Infinity']) {
			store.map.set('w', bad);
			expect(readWidth(store, 'w')).toBeNull();
		}
	});
	it('treats missing or blocked storage as nothing saved', () => {
		expect(readWidth(null, 'w')).toBeNull();
		expect(readWidth(throwing, 'w')).toBeNull();
		expect(() => writeWidth(throwing, 'w', 300)).not.toThrow();
	});
});
