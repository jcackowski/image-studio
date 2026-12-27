import type { SessionCard } from '#lib/types.ts';

/** The orders the Library lists sessions in, as its Display menu offers them. The first is the default. Dates are when a session last changed. */
export const SESSION_SORTS = [
	{ value: 'newest', label: 'Newest first' },
	{ value: 'oldest', label: 'Oldest first' },
	{ value: 'name_az', label: 'Name, A to Z' },
	{ value: 'name_za', label: 'Name, Z to A' }
] as const;
export type SessionSort = (typeof SESSION_SORTS)[number]['value'];

/** A sort as read back from the browser: the default when it's missing or isn't one offered. */
export function sessionSortFrom(value: string | null): SessionSort {
	return SESSION_SORTS.find((s) => s.value === value)?.value ?? SESSION_SORTS[0].value;
}

/** Names as people order them: case ignored, numbers by value. */
const names = new Intl.Collator(undefined, { sensitivity: 'base', numeric: true });
const nameOf = (card: SessionCard) => card.session.title || 'Untitled session';
const newestFirst = (a: SessionCard, b: SessionCard) => b.session.updatedAt.localeCompare(a.session.updatedAt);

/** The sessions in this order, as a new list; those with the same name are newest first. */
export function sortSessions(cards: readonly SessionCard[], sort: SessionSort): SessionCard[] {
	if (sort === 'newest') return [...cards].sort(newestFirst);
	if (sort === 'oldest') return [...cards].sort((a, b) => newestFirst(b, a));
	const way = sort === 'name_az' ? 1 : -1;
	return [...cards].sort((a, b) => way * names.compare(nameOf(a), nameOf(b)) || newestFirst(a, b));
}
