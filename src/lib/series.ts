/**
 * Groups results into series by following "refined from" links back to the first result,
 * and numbers each series oldest first. A missing parent (for example, deleted forever)
 * makes that result the start of its own series.
 */
export interface SeriesInfo {
	rootId: string;
	seq: number;
	parentSeq: number | null;
	seriesSize: number;
}

export function computeSeries(items: { id: string; parentId: string | null; createdAt: string }[]): Map<string, SeriesInfo> {
	const byId = new Map(items.map((i) => [i.id, i]));

	const rootOf = (id: string): string => {
		const seen = new Set<string>();
		let cur = byId.get(id)!;
		while (cur.parentId && byId.has(cur.parentId)) {
			if (seen.has(cur.id)) {
				// A parent loop (damaged records): everything reaching it uses the loop's smallest id as root.
				const loop = [cur.id];
				for (let n = byId.get(cur.parentId)!; n.id !== cur.id; n = byId.get(n.parentId!)!) loop.push(n.id);
				return loop.sort()[0];
			}
			seen.add(cur.id);
			cur = byId.get(cur.parentId)!;
		}
		return cur.id;
	};

	const series = new Map<string, typeof items>();
	for (const item of items) {
		const root = rootOf(item.id);
		if (!series.has(root)) series.set(root, []);
		series.get(root)!.push(item);
	}

	const out = new Map<string, SeriesInfo>();
	for (const [rootId, members] of series) {
		const ordered = [...members].sort((a, b) => a.createdAt.localeCompare(b.createdAt));
		const seqOf = new Map(ordered.map((m, i) => [m.id, i + 1]));
		for (const m of ordered) {
			out.set(m.id, {
				rootId,
				seq: seqOf.get(m.id)!,
				parentSeq: m.parentId ? (seqOf.get(m.parentId) ?? null) : null,
				seriesSize: ordered.length
			});
		}
	}
	return out;
}
