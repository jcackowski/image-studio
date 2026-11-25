<script lang="ts">
	import { onMount } from 'svelte';
	import { formatDateTime, formatUsd, plural } from '#lib/client/format.ts';
	import { usage, workspaces as listWorkspaces } from '#lib/data/api.ts';
	import BarChart from './BarChart.svelte';
	import Icon from '#lib/components/Icon.svelte';
	import View from '#lib/components/Studio/View.svelte';
	import { getStudio } from '#lib/components/Studio/studio.svelte.ts';
	import type { AccountUsage, UsageBucket, UsageSummary, Workspace } from '#lib/types.ts';

	const studio = getStudio();
	const uid = $props.id();

	/** Every workspace, including deleted ones, for the filter. */
	let workspaceList = $state<Workspace[]>([]);
	let summary = $state<UsageSummary | null>(null);
	let account = $state<AccountUsage | null>(null);
	let accountError = $state<string | null>(null);
	let loadError = $state('');
	let loading = $state(true);

	async function load() {
		loading = true;
		loadError = '';
		try {
			const [res, ws] = await Promise.all([usage(studio.usageWorkspace), listWorkspaces()]);
			workspaceList = ws.workspaces;
			// A workspace deleted forever since it was chosen is no longer offered; fall back to all.
			if (studio.usageWorkspace && !ws.workspaces.some((w) => w.id === studio.usageWorkspace)) {
				studio.usageWorkspace = null;
				return load();
			}
			summary = res.summary;
			account = res.account;
			accountError = res.accountError;
		} catch (e) {
			loadError = (e as Error).message;
		} finally {
			loading = false;
		}
	}

	onMount(load);

	function chooseWorkspace(e: Event) {
		studio.usageWorkspace = (e.currentTarget as HTMLSelectElement).value || null;
		load();
	}

	const money = (v: number) => (v === 0 ? '$0' : formatUsd(v));
	const tokens = (n: number) => n.toLocaleString();
	/** Money, or "n/a" when OpenRouter didn't report the figure. */
	const moneyOrNa = (v: number | null) => (v === null ? 'n/a' : money(v));
	/** A token count, or "n/a" when none were recorded. */
	const tokensOrNa = (n: number) => (n ? tokens(n) : 'n/a');

	function dayLabel(date: string, long = false): string {
		const [y, m, d] = date.split('-').map(Number);
		return new Date(y, m - 1, d).toLocaleDateString(undefined, long ? { weekday: 'short', month: 'short', day: 'numeric' } : { month: 'short', day: 'numeric' });
	}

	function hourLabel(h: number): string {
		return new Date(2000, 0, 1, h).toLocaleTimeString(undefined, { hour: 'numeric' });
	}

	function bucketDetail(b: UsageBucket): string {
		const parts = [plural(b.images, 'image')];
		if (b.tokens) parts.push(`${tokens(b.tokens)} tokens`);
		if (b.cleanups) parts.push(plural(b.cleanups, 'cleanup'));
		if (b.plans) parts.push(plural(b.plans, 'planning call'));
		return parts.join(', ');
	}

	const periods = $derived(
		summary
			? ([
					['Today', summary.periods.today],
					['This week', summary.periods.week],
					['This month', summary.periods.month],
					['All time', summary.periods.all]
				] as const)
			: []
	);
</script>

<View heading="Usage">
	<section class="panel" aria-labelledby="{uid}-totals">
		<div class="panel-head">
			<h2 id="{uid}-totals" class="panel-title">Spending</h2>
			<div class="head-controls">
				<label class="filter" for="{uid}-ws">
					<span>Workspace</span>
					<span class="select">
						<select id="{uid}-ws" value={studio.usageWorkspace ?? ''} onchange={chooseWorkspace}>
							<option value="">All workspaces</option>
							{#each workspaceList as w (w.id)}
								<option value={w.id}>{w.trashedAt ? `${w.name} (deleted workspace)` : w.name}</option>
							{/each}
						</select>
						<span class="chevron" aria-hidden="true"><Icon name="right" size={14} /></span>
					</span>
				</label>
				<button class="btn small" type="button" disabled={loading} onclick={load}>Refresh</button>
			</div>
		</div>
		{#if loadError}
			<p class="error">Could not load usage: {loadError}</p>
		{:else if summary}
			<ul class="tiles">
				{#each periods as [name, b] (name)}
					<li class="tile">
						<span class="tile-name">{name}</span>
						<span class="tile-value mono">{money(b.cost)}</span>
						<span class="hint">{bucketDetail(b)}</span>
					</li>
				{/each}
			</ul>
			<p class="hint">
				Counted from this app's own log of OpenRouter calls (<code class="mono">usage/usage.jsonl</code> in your library folder), so deleted images still count.
				{#if studio.usageWorkspace}Images count under the workspace they're in now; deleted images under the one they were made in. Prompt cleanups and image planning count under Default.{/if}
				{#if summary.unreported.tokens}Token counts are missing for {plural(summary.unreported.tokens, 'call')} made before tokens were recorded.{/if}
			</p>
		{:else}
			<p class="hint">Loading…</p>
		{/if}
	</section>

	<section class="panel" aria-labelledby="{uid}-account">
		<h2 id="{uid}-account" class="panel-title">OpenRouter account</h2>
		{#if account}
			<dl class="account">
				<div><dt>Today (UTC)</dt><dd class="mono">{moneyOrNa(account.usageDaily)}</dd></div>
				<div><dt>This week (UTC)</dt><dd class="mono">{moneyOrNa(account.usageWeekly)}</dd></div>
				<div><dt>This month (UTC)</dt><dd class="mono">{moneyOrNa(account.usageMonthly)}</dd></div>
				<div><dt>All time</dt><dd class="mono">{moneyOrNa(account.usage)}</dd></div>
				<div>
					<dt>Key limit left</dt>
					<dd class={{ mono: account.limitRemaining !== null }}>{account.limitRemaining === null ? 'No limit set' : money(account.limitRemaining)}</dd>
				</div>
			</dl>
			<p class="hint">As reported by OpenRouter for this API key, including any use outside this app, across all workspaces. OpenRouter's days and weeks run on UTC.</p>
		{:else if accountError}
			<p class="hint">OpenRouter's figures are unavailable right now ({accountError}). The totals above still work.</p>
		{:else}
			<p class="hint">Loading…</p>
		{/if}
	</section>

	{#if summary}
		<section class="panel charts" aria-label="When you spend">
			<BarChart
				title="Daily spend, last 30 days"
				valueName="Spend"
				format={money}
				bars={summary.daily.map((d, i, all) => ({
					label: dayLabel(d.date, true),
					tick: i % 5 === (all.length - 1) % 5 ? dayLabel(d.date) : '',
					value: d.cost,
					detail: bucketDetail(d)
				}))}
			/>
			<BarChart
				title="Spend by time of day, all time"
				valueName="Spend"
				format={money}
				bars={summary.byHour.map((h) => ({
					label: `${hourLabel(h.hour)} to ${hourLabel((h.hour + 1) % 24)}`,
					tick: h.hour % 3 === 0 ? hourLabel(h.hour) : '',
					value: h.cost,
					detail: plural(h.images, 'image')
				}))}
			/>
		</section>

		<section class="panel" aria-labelledby="{uid}-model">
			<h2 id="{uid}-model" class="panel-title">By model</h2>
			<div class="table-wrap">
				<table>
					<thead>
						<tr><th scope="col">Model</th><th scope="col">Used for</th><th scope="col" class="num">Calls</th><th scope="col" class="num">Tokens</th><th scope="col" class="num">Spend</th><th scope="col" class="num">Per call</th></tr>
					</thead>
					<tbody>
						{#each summary.byModel as m (m.kind + m.model)}
							<tr>
								<td class="mono">{m.model}</td>
								<td>{m.kind === 'image' ? 'Images' : m.kind === 'plan' ? 'Image planning' : m.kind === 'naming' ? 'Reference naming' : m.kind === 'recipe' ? 'Recipe drafting' : 'Prompt cleanup'}</td>
								<td class="num mono">{m.count}</td>
								<td class="num mono">{tokensOrNa(m.tokens)}</td>
								<td class="num mono">{money(m.cost)}</td>
								<td class="num mono">{money(m.cost / m.count)}</td>
							</tr>
						{:else}
							<tr><td colspan="6" class="hint">No calls recorded yet.</td></tr>
						{/each}
					</tbody>
				</table>
			</div>
		</section>

		<section class="panel" aria-labelledby="{uid}-series">
			<h2 id="{uid}-series" class="panel-title">Most expensive series</h2>
			<p class="hint">A series is an image plus every version refined from it.</p>
			<div class="table-wrap">
				<table>
					<thead>
						<tr><th scope="col">Title</th><th scope="col" class="num">Images</th><th scope="col" class="num">Tokens</th><th scope="col" class="num">Spend</th><th scope="col">Last made</th></tr>
					</thead>
					<tbody>
						{#each summary.bySeries as s (s.rootId)}
							<tr>
								<td class="title-cell">{s.title || 'Untitled'}</td>
								<td class="num mono">{s.images}</td>
								<td class="num mono">{tokensOrNa(s.tokens)}</td>
								<td class="num mono">{money(s.cost)}</td>
								<td>{formatDateTime(s.lastAt)}</td>
							</tr>
						{:else}
							<tr><td colspan="5" class="hint">No images yet.</td></tr>
						{/each}
					</tbody>
				</table>
			</div>
		</section>
	{/if}
</View>

<style>
	.head-controls {
		display: flex;
		align-items: center;
		flex-wrap: wrap;
		gap: var(--s-3);
		min-width: 0;
	}
	.filter {
		display: flex;
		align-items: center;
		gap: var(--s-2);
		font-size: var(--step--1);
		color: var(--text-2);
		min-width: 0;
	}
	/* The same chevron as the studio's selects. */
	.select {
		position: relative;
		display: block;
		min-width: 0;
		max-width: 16rem;
	}
	.select select {
		appearance: none;
		padding-right: 2.5rem;
		cursor: pointer;
		text-overflow: ellipsis;
	}
	.chevron {
		position: absolute;
		top: 50%;
		right: 4px;
		translate: 0 -50%;
		display: grid;
		place-items: center;
		width: 32px;
		height: 32px;
		color: var(--text-2);
		rotate: 90deg;
		pointer-events: none;
	}
	.tiles {
		list-style: none;
		margin: 0;
		padding: 0;
		display: grid;
		grid-template-columns: repeat(auto-fit, minmax(11rem, 1fr));
		gap: var(--s-3);
	}
	.tile {
		display: grid;
		gap: 2px;
		padding: var(--s-3) var(--s-4);
		border: 1px solid var(--grid);
		border-radius: var(--r-control);
		min-width: 0;
	}
	.tile-name {
		font-size: var(--step--1);
		color: var(--text-2);
	}
	.tile-value {
		font-size: var(--step-2);
		font-weight: 500;
		letter-spacing: -0.01em;
	}
	.account {
		display: grid;
		grid-template-columns: repeat(auto-fit, minmax(9rem, 1fr));
		gap: var(--s-3);
		margin: 0;
	}
	.account dt {
		font-size: var(--step--1);
		color: var(--text-2);
	}
	.account dd {
		margin: 0;
		font-size: var(--step-1);
	}
	.charts {
		grid-template-columns: repeat(auto-fit, minmax(min(100%, 24rem), 1fr));
		gap: var(--s-5);
	}
	.table-wrap {
		overflow-x: auto;
	}
	table {
		width: 100%;
		border-collapse: collapse;
		font-size: var(--step--1);
	}
	th,
	td {
		text-align: left;
		padding: var(--s-2);
		border-bottom: 1px solid var(--grid);
		white-space: nowrap;
	}
	th {
		font-weight: 600;
		color: var(--text-2);
	}
	.num {
		text-align: right;
	}
	.title-cell {
		white-space: normal;
		min-width: 12rem;
	}
</style>
