import { describe, expect, it } from 'vitest';
import { entriesForWorkspace, summarizeUsage } from '#lib/usage-summary.ts';
import type { UsageEntry } from '#lib/types.ts';

// Wednesday 2026-11-25, 15:00 local.
const now = new Date(2026, 10, 25, 15, 0, 0);
const at = (y: number, m: number, d: number, h = 12) => new Date(y, m, d, h).toISOString();

const img = (when: string, cost: number | null, tokens: number | null, resultId: string, parentId: string | null = null, title = ''): UsageEntry => ({
	at: when,
	kind: 'image',
	model: 'google/gemini-nano-banana-2.1',
	costUsd: cost,
	tokens,
	resultId,
	parentId,
	title
});

const entries: UsageEntry[] = [
	img(at(2026, 10, 25, 9), 0.04, 1300, 'a', null, 'Fox'), // today
	img(at(2026, 10, 25, 10), 0.05, 1400, 'b', 'a', 'Fox at night'), // today, refined from a
	img(at(2026, 10, 23, 22), 0.045, null, 'c', null, 'Lighthouse'), // Monday this week
	img(at(2026, 10, 2), null, 1000, 'd'), // earlier this month
	img(at(2026, 9, 30), 0.1, 3000, 'e', null, 'Old'), // last month
	{ at: at(2026, 10, 25, 9), kind: 'cleanup', model: 'nvidia/nemotron-3.5-super-vl:free', costUsd: 0, tokens: 800 },
	{ at: at(2026, 10, 2, 9), kind: 'plan', model: 'openai/gpt-6-luna', costUsd: 0.001, tokens: 2000 }
];

describe('summarizeUsage', () => {
	const s = summarizeUsage(entries, now, 30);

	it('totals each period, counting images and cleanups separately', () => {
		expect(s.periods.today).toEqual({ cost: 0.09, tokens: 3500, images: 2, cleanups: 1, plans: 0 });
		expect(s.periods.week.images).toBe(3);
		expect(s.periods.month.images).toBe(4);
		expect(s.periods.all.images).toBe(5);
		expect(s.periods.all.cost).toBeCloseTo(0.235);
	});

	it('fills 30 local days, oldest first, ending today', () => {
		expect(s.daily).toHaveLength(30);
		expect(s.daily.at(-1)).toMatchObject({ date: '2026-11-25', images: 2 });
		expect(s.daily.find((d) => d.date === '2026-11-23')?.cost).toBeCloseTo(0.045);
	});

	it('buckets spend by hour of day', () => {
		expect(s.byHour[22].cost).toBeCloseTo(0.045);
		expect(s.byHour[9]).toMatchObject({ images: 1 });
	});

	it('groups by model and kind, most expensive first', () => {
		expect(s.byModel[0]).toMatchObject({ model: 'google/gemini-nano-banana-2.1', kind: 'image', count: 5 });
		expect(s.byModel[1]).toMatchObject({ kind: 'plan', tokens: 2000, cost: 0.001 });
		expect(s.byModel[2]).toMatchObject({ kind: 'cleanup', tokens: 800, cost: 0 });
	});

	it('totals a refined series under its first result and title', () => {
		const fox = s.bySeries.find((x) => x.rootId === 'a');
		expect(fox).toMatchObject({ title: 'Fox', images: 2, tokens: 2700 });
		expect(fox?.cost).toBeCloseTo(0.09);
	});

	it('totals a series that mixes older path ids and newer uids', () => {
		const mixed = summarizeUsage(
			[
				img(at(2026, 10, 20), 0.04, 100, 'outputs/2026-11/old.json', null, 'Old fox'),
				img(at(2026, 10, 21), 0.04, 100, 'r_0000000000000001', 'outputs/2026-11/old.json'),
				img(at(2026, 10, 22), 0.04, 100, 'r_0000000000000002', 'r_0000000000000001')
			],
			now
		);
		expect(mixed.bySeries).toHaveLength(1);
		expect(mixed.bySeries[0]).toMatchObject({ rootId: 'outputs/2026-11/old.json', title: 'Old fox', images: 3 });
	});

	it('counts entries with no reported cost or tokens', () => {
		expect(s.unreported).toEqual({ cost: 1, tokens: 1 });
	});
});

describe('entriesForWorkspace', () => {
	const line = (resultId: string | undefined, workspace?: string, kind: 'image' | 'cleanup' = 'image'): UsageEntry => ({
		at: at(2026, 10, 25),
		kind,
		model: 'm',
		costUsd: 0.04,
		tokens: 10,
		...(resultId ? { resultId } : {}),
		...(workspace ? { workspace } : {})
	});
	const lines = [
		line('r_moved', 'default'), // made in Default, its result since moved to ws_a
		line('r_stays', 'ws_a'),
		line('r_gone', 'ws_b'), // result deleted forever
		line('outputs/2026-10/old.json'), // older record keyed by path, no workspace on the line
		line('r_gone_old'), // deleted, no workspace on the line
		line(undefined, 'ws_a'), // unsaved image
		line(undefined, undefined, 'cleanup'),
		line(undefined, 'ws_b', 'cleanup')
	];
	const records = [
		{ id: 'outputs/2026-11/moved.json', uid: 'r_moved', workspace: 'ws_a' },
		{ id: 'outputs/2026-11/stays.json', uid: 'r_stays', workspace: 'ws_a' },
		{ id: 'outputs/2026-10/old.json', workspace: 'ws_b' }
	];
	const pick = (ws: string) => entriesForWorkspace(lines, records, ws).map((e) => lines.indexOf(e));

	it('counts an image under the workspace its result is in now, by uid or path', () => {
		expect(pick('ws_a')).toEqual([0, 1, 5]);
		expect(pick('ws_b')).toEqual([2, 3, 7]);
	});

	it('counts deleted results and cleanups under their recorded workspace, or Default', () => {
		expect(pick('default')).toEqual([4, 6]);
	});

	it('puts every line in exactly one workspace, so the parts add up to the total', () => {
		const parts = ['default', 'ws_a', 'ws_b'].map((ws) => summarizeUsage(entriesForWorkspace(lines, records, ws), now).periods.all.cost);
		const total = summarizeUsage(lines, now).periods.all.cost;
		expect(parts.reduce((a, b) => a + b, 0)).toBeCloseTo(total);
		expect(parts.flatMap((_, i) => pick(['default', 'ws_a', 'ws_b'][i])).sort()).toEqual(lines.map((_, i) => i));
	});
});
