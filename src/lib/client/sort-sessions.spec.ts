import { describe, expect, it } from 'vitest';
import { sessionSortFrom, sortSessions } from '#lib/client/sort-sessions.ts';
import type { SessionCard } from '#lib/types.ts';

const card = (title: string, day: number) => ({ session: { title, updatedAt: `2026-12-0${day}T00:00:00.000Z` } }) as SessionCard;
const order = (cards: SessionCard[]) => cards.map((c) => `${c.session.title}@${c.session.updatedAt[9]}`);

describe('sortSessions', () => {
	const cards = [card('Shot 10', 2), card('apple', 4), card('Shot 2', 3), card('Banana', 1)];

	it('sorts by when a session last changed', () => {
		expect(order(sortSessions(cards, 'newest'))).toEqual(['apple@4', 'Shot 2@3', 'Shot 10@2', 'Banana@1']);
		expect(order(sortSessions(cards, 'oldest'))).toEqual(['Banana@1', 'Shot 10@2', 'Shot 2@3', 'apple@4']);
	});

	it('sorts by name, ignoring case and counting numbers by value', () => {
		expect(order(sortSessions(cards, 'name_az'))).toEqual(['apple@4', 'Banana@1', 'Shot 2@3', 'Shot 10@2']);
		expect(order(sortSessions(cards, 'name_za'))).toEqual(['Shot 10@2', 'Shot 2@3', 'Banana@1', 'apple@4']);
	});

	it('puts sessions with the same name newest first either way, and untitled ones under the name shown', () => {
		const same = [card('Tent', 1), card('', 2), card('Tent', 3), card('Zoo', 4)];
		expect(order(sortSessions(same, 'name_az'))).toEqual(['Tent@3', 'Tent@1', '@2', 'Zoo@4']);
		expect(order(sortSessions(same, 'name_za'))).toEqual(['Zoo@4', '@2', 'Tent@3', 'Tent@1']);
	});

	it('leaves the list it was given alone', () => {
		sortSessions(cards, 'name_az');
		expect(order(cards)[0]).toBe('Shot 10@2');
	});
});

describe('sessionSortFrom', () => {
	it('reads a kept sort, else newest first', () => {
		expect(sessionSortFrom('name_za')).toBe('name_za');
		expect(sessionSortFrom('by-cost')).toBe('newest');
		expect(sessionSortFrom(null)).toBe('newest');
	});
});
