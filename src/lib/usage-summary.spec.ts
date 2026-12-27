import { describe, expect, it } from 'vitest';
import { entriesForWorkspace, summarizeUsage } from '#lib/usage-summary.ts';
import type { UsageEntry } from '#lib/types.ts';
import { usageLine } from '#lib/data/test-library.ts';

// Wednesday 2026-11-25, 15:00 local.
const now = new Date(2026, 10, 25, 15, 0, 0);
const at = (y: number, m: number, d: number, h = 12) => new Date(y, m, d, h).toISOString();

const img = (when: string, cost: number | null, tokens: number | null, resultId: string, parentId: string | null = null, title = ''): UsageEntry =>
	usageLine({ at: when, kind: 'image', model: 'google/gemini-nano-banana-2.1', costUsd: cost, tokens, workspace: 'default', resultId, parentId, title });

const entries: UsageEntry[] = [
	img(at(2026, 10, 25, 9), 0.04, 1300, 'r_a', null, 'Fox'), // today
	img(at(2026, 10, 25, 10), 0.05, 1400, 'r_b', 'r_a', 'Fox at night'), // today, refined from r_a
	img(at(2026, 10, 23, 22), 0.045, null, 'r_c', null, 'Lighthouse'), // Monday this week
	img(at(2026, 10, 2), null, 1000, 'r_d'), // earlier this month
	img(at(2026, 9, 30), 0.1, 3000, 'r_e', null, 'Old'), // last month
	usageLine({ at: at(2026, 10, 25, 9), kind: 'cleanup', model: 'nvidia/nemotron-3.5-super-vl:free', costUsd: 0, tokens: 800 }),
	usageLine({ at: at(2026, 10, 2, 9), kind: 'plan', model: 'openai/gpt-6-luna', costUsd: 0.001, tokens: 2000 }),
	usageLine({ at: at(2026, 10, 2, 9), kind: 'recipe', model: 'nvidia/nemotron-3.5-super-vl:free', costUsd: 0, tokens: 600 })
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
		expect(s.byModel[3]).toMatchObject({ kind: 'recipe', count: 1, tokens: 600, cost: 0 });
	});

	it('counts recipe drafting in spend and tokens but not as images, cleanups or plans', () => {
		expect(s.periods.month).toMatchObject({ images: 4, cleanups: 1, plans: 1 });
		expect(s.periods.month.tokens).toBe(1300 + 1400 + 1000 + 800 + 2000 + 600);
	});

	it('totals a refined series under its first result and title', () => {
		const fox = s.bySeries.find((x) => x.rootId === 'r_a');
		expect(fox).toMatchObject({ title: 'Fox', images: 2, tokens: 2700 });
		expect(fox?.cost).toBeCloseTo(0.09);
	});

	it('counts entries with no reported cost or tokens', () => {
		expect(s.unreported).toEqual({ cost: 1, tokens: 1 });
	});
});

describe('entriesForWorkspace', () => {
	const line = (resultId: string | null, workspace: string | null, kind: 'image' | 'cleanup' = 'image'): UsageEntry =>
		usageLine({ at: at(2026, 10, 25), kind, model: 'm', costUsd: 0.04, tokens: 10, resultId, workspace });
	const lines = [
		line('r_moved', 'default'), // made in Default, its result since moved to ws_a
		line('r_stays', 'ws_a'),
		line('r_gone', 'ws_b'), // result deleted forever
		line('r_gone_too', 'default'), // deleted from Default
		line(null, 'ws_a'), // unsaved image
		line(null, null, 'cleanup'), // made for no workspace
		line(null, 'ws_b', 'cleanup')
	];
	const records = [
		{ uid: 'r_moved', workspace: 'ws_a' },
		{ uid: 'r_stays', workspace: 'ws_a' }
	];
	const sessions = new Map<string, string>();
	const pick = (ws: string) => entriesForWorkspace(lines, records, sessions, ws).map((e) => lines.indexOf(e));

	it('counts an image under the workspace its result is in now', () => {
		expect(pick('ws_a')).toEqual([0, 1, 4]);
		expect(pick('ws_b')).toEqual([2, 6]);
	});

	it('counts deleted results under their recorded workspace, and lines made for no workspace under Default', () => {
		expect(pick('default')).toEqual([3, 5]);
	});

	it('counts a line under the workspace its session is in now, once its result is gone or when it has none', () => {
		const moved: UsageEntry[] = [{ ...line(null, 'default', 'cleanup'), session: 's_moved' }, { ...line('r_gone', 'default'), session: 's_moved' }, { ...line(null, 'ws_b', 'cleanup'), session: 's_gone' }];
		const under = (ws: string) => entriesForWorkspace(moved, records, new Map([['s_moved', 'ws_a']]), ws).map((e) => moved.indexOf(e));
		expect(under('ws_a')).toEqual([0, 1]);
		expect(under('ws_b')).toEqual([2]);
		expect(under('default')).toEqual([]);
	});

	it('puts every line in exactly one workspace, so the parts add up to the total', () => {
		const parts = ['default', 'ws_a', 'ws_b'].map((ws) => summarizeUsage(entriesForWorkspace(lines, records, sessions, ws), now).periods.all.cost);
		const total = summarizeUsage(lines, now).periods.all.cost;
		expect(parts.reduce((a, b) => a + b, 0)).toBeCloseTo(total);
		expect(parts.flatMap((_, i) => pick(['default', 'ws_a', 'ws_b'][i])).sort()).toEqual(lines.map((_, i) => i));
	});
});
