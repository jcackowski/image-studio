/**
 * The ids a Shift+click on `id` covers, in `order`: from the last one clicked to it, both included. Just `id` when
 * there is no last one, or it isn't shown any more.
 */
export function rangeTo(order: readonly string[], last: string | null, id: string): string[] {
	const from = last === null ? -1 : order.indexOf(last);
	const to = order.indexOf(id);
	if (from < 0 || to < 0) return [id];
	return order.slice(Math.min(from, to), Math.max(from, to) + 1);
}
