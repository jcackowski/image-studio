import { describe, expect, it } from 'vitest';
import { summarizeUsage } from './usage-summary';
import type { UsageEntry } from './types';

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
	{ at: at(2026, 10, 25, 9), kind: 'cleanup', model: 'nvidia/nemotron-3.5-super-vl:free', costUsd: 0, tokens: 800 }
];

describe('summarizeUsage', () => {
	const s = summarizeUsage(entries, now, 30);

	it('totals each period, counting images and cleanups separately', () => {
		expect(s.periods.today).toEqual({ cost: 0.09, tokens: 3500, images: 2, cleanups: 1 });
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
		expect(s.byModel[1]).toMatchObject({ kind: 'cleanup', tokens: 800, cost: 0 });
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
