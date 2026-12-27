import { computeSeries } from '#lib/series.ts';
import type { UsageBucket, UsageEntry, UsageSummary } from '#lib/types.ts';

const empty = (): UsageBucket => ({ cost: 0, tokens: 0, images: 0, cleanups: 0, plans: 0 });

function add(b: UsageBucket, e: UsageEntry) {
	b.cost += e.costUsd ?? 0;
	b.tokens += e.tokens ?? 0;
	if (e.kind === 'image') b.images += 1;
	else if (e.kind === 'plan') b.plans += 1;
	else if (e.kind === 'cleanup') b.cleanups += 1;
}

/** Local calendar date as yyyy-mm-dd. */
export function localDate(d: Date): string {
	const p = (n: number) => String(n).padStart(2, '0');
	return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}

function startOfDay(d: Date): Date {
	return new Date(d.getFullYear(), d.getMonth(), d.getDate());
}

/** Monday 00:00 local, matching OpenRouter's weeks starting on Monday. */
function startOfWeek(d: Date): Date {
	const s = startOfDay(d);
	s.setDate(s.getDate() - ((s.getDay() + 6) % 7));
	return s;
}

/**
 * The workspace each line's spend counts under: the one its result is in now, else the one its session is in now.
 * When both are gone it counts under the workspace recorded in the line, and a line made for none under Default.
 */
export function workspaceOfEntry(e: UsageEntry, resultWorkspace: ReadonlyMap<string, string>, sessionWorkspace: ReadonlyMap<string, string>): string {
	return (e.resultId ? resultWorkspace.get(e.resultId) : undefined) ?? (e.session ? sessionWorkspace.get(e.session) : undefined) ?? e.workspace ?? 'default';
}

/** Lines whose spend counts under this workspace. Records are every existing result, and `sessions` every session's workspace, trashed or not. */
export function entriesForWorkspace(entries: UsageEntry[], records: { uid: string; workspace: string }[], sessions: ReadonlyMap<string, string>, workspace: string): UsageEntry[] {
	const resultWorkspace = new Map(records.map((r) => [r.uid, r.workspace]));
	return entries.filter((e) => workspaceOfEntry(e, resultWorkspace, sessions) === workspace);
}

/** Totals by period, the last `days` days, hour of day, model and series. Pure, for testing. */
export function summarizeUsage(entries: UsageEntry[], now: Date, days = 30): UsageSummary {
	const today = startOfDay(now);
	const week = startOfWeek(now);
	const month = new Date(now.getFullYear(), now.getMonth(), 1);
	const periods = { today: empty(), week: empty(), month: empty(), all: empty() };

	const firstDay = new Date(today);
	firstDay.setDate(firstDay.getDate() - (days - 1));
	const daily = new Map<string, UsageBucket>();
	for (let i = 0; i < days; i++) {
		const d = new Date(firstDay);
		d.setDate(d.getDate() + i);
		daily.set(localDate(d), empty());
	}

	const byHour = Array.from({ length: 24 }, (_, hour) => ({ hour, cost: 0, images: 0 }));
	const byModel = new Map<string, UsageSummary['byModel'][number]>();
	const unreported = { cost: 0, tokens: 0 };

	for (const e of entries) {
		const at = new Date(e.at);
		if (Number.isNaN(at.getTime())) continue;
		add(periods.all, e);
		if (at >= month) add(periods.month, e);
		if (at >= week) add(periods.week, e);
		if (at >= today) add(periods.today, e);
		const day = daily.get(localDate(at));
		if (day) add(day, e);
		byHour[at.getHours()].cost += e.costUsd ?? 0;
		if (e.kind === 'image') byHour[at.getHours()].images += 1;

		const key = `${e.kind}:${e.model}`;
		const m = byModel.get(key) ?? { model: e.model, kind: e.kind, count: 0, tokens: 0, cost: 0 };
		m.count += 1;
		m.tokens += e.tokens ?? 0;
		m.cost += e.costUsd ?? 0;
		byModel.set(key, m);

		if (e.costUsd === null) unreported.cost += 1;
		if (e.tokens === null) unreported.tokens += 1;
	}

	const images = entries.filter((e) => e.kind === 'image' && e.resultId);
	const series = computeSeries(images.map((e) => ({ id: e.resultId!, parentId: e.parentId, createdAt: e.at })));
	const bySeries = new Map<string, UsageSummary['bySeries'][number]>();
	for (const e of images) {
		const rootId = series.get(e.resultId!)?.rootId ?? e.resultId!;
		const s = bySeries.get(rootId) ?? { rootId, title: '', images: 0, tokens: 0, cost: 0, lastAt: e.at };
		s.images += 1;
		s.tokens += e.tokens ?? 0;
		s.cost += e.costUsd ?? 0;
		if (e.at >= s.lastAt) s.lastAt = e.at;
		if (rootId === e.resultId || !s.title) s.title = e.title || s.title;
		bySeries.set(rootId, s);
	}

	return {
		periods,
		daily: [...daily].map(([date, b]) => ({ date, ...b })),
		byHour,
		byModel: [...byModel.values()].sort((a, b) => b.cost - a.cost || b.tokens - a.tokens),
		bySeries: [...bySeries.values()].sort((a, b) => b.cost - a.cost).slice(0, 10),
		unreported
	};
}
