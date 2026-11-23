<script lang="ts">
	/**
	 * A single-series bar chart: one accent colour, rounded data-ends on the baseline,
	 * faint gridlines, a hover tooltip, and a table view for keyboard and screen-reader use.
	 */
	interface Bar {
		label: string;
		/** Shorter axis label; empty to skip this tick. */
		tick: string;
		value: number;
		/** Extra line for the tooltip and table. */
		detail?: string;
	}

	interface Props {
		title: string;
		bars: Bar[];
		format: (v: number) => string;
		valueName: string;
		height?: number;
	}

	let { title, bars, format, valueName, height = 180 }: Props = $props();

	let width = $state(600);
	let hover = $state<number | null>(null);

	const pad = { top: 8, right: 8, bottom: 22, left: 52 };
	const plotW = $derived(Math.max(10, width - pad.left - pad.right));
	const plotH = $derived(height - pad.top - pad.bottom);

	function niceMax(v: number): number {
		if (v <= 0) return 1;
		const exp = 10 ** Math.floor(Math.log10(v));
		for (const m of [1, 2, 2.5, 5, 10]) if (m * exp >= v) return m * exp;
		return 10 * exp;
	}

	const max = $derived(niceMax(Math.max(...bars.map((b) => b.value), 0)));
	const ticks = $derived([0, max / 2, max]);
	const slot = $derived(plotW / Math.max(1, bars.length));
	const barW = $derived(Math.max(2, slot - 2));
	const y = (v: number) => pad.top + plotH - (v / max) * plotH;

	/** Axis labels are 11px mono (about 6.6px a character); keep every nth one so neighbours never touch. */
	const tickIndexes = $derived(bars.flatMap((b, i) => (b.tick ? [i] : [])));
	const tickEvery = $derived.by(() => {
		if (tickIndexes.length < 2) return 1;
		const longest = Math.max(...tickIndexes.map((i) => bars[i].tick.length));
		const needed = longest * 6.6 + 8;
		const spacing = (tickIndexes[1] - tickIndexes[0]) * slot;
		return Math.max(1, Math.ceil(needed / spacing));
	});
	const showTick = (i: number) => {
		const k = tickIndexes.indexOf(i);
		return k !== -1 && (tickIndexes.length - 1 - k) % tickEvery === 0;
	};

	/** A bar path with 4px rounded top corners and a square foot on the baseline. */
	function barPath(i: number, v: number): string {
		const x = pad.left + i * slot + 1;
		const top = y(v);
		const base = pad.top + plotH;
		const h = base - top;
		if (h <= 0) return '';
		const r = Math.min(4, barW / 2, h);
		return `M${x},${base} V${top + r} Q${x},${top} ${x + r},${top} H${x + barW - r} Q${x + barW},${top} ${x + barW},${top + r} V${base} Z`;
	}

	const empty = $derived(bars.every((b) => b.value === 0));
</script>

<figure class="chart">
	<figcaption class="panel-title">{title}</figcaption>
	<div class="plot" bind:clientWidth={width}>
		<svg {width} {height} role="img" aria-label={`${title}. Use "Show as table" for the values.`} onmouseleave={() => (hover = null)}>
			{#each ticks as t (t)}
				<line class="grid" x1={pad.left} x2={pad.left + plotW} y1={y(t)} y2={y(t)} />
				<text class="axis" x={pad.left - 6} y={y(t)} dy="0.32em" text-anchor="end">{format(t)}</text>
			{/each}
			{#each bars as b, i (b.label)}
				{#if b.value > 0}
					<path class="bar" class:dim={hover !== null && hover !== i} d={barPath(i, b.value)} />
				{/if}
				{#if showTick(i)}
					<text class="axis" x={pad.left + i * slot + slot / 2} y={height - 6} text-anchor="middle">{b.tick}</text>
				{/if}
				<!-- Hit target: the full column, wider and taller than the bar. -->
				<rect
					class="hit"
					x={pad.left + i * slot}
					y={pad.top}
					width={slot}
					height={plotH}
					role="presentation"
					onmouseenter={() => (hover = i)}
				/>
			{/each}
		</svg>
		{#if hover !== null}
			{@const b = bars[hover]}
			<div class="tip" style:left={`${Math.min(Math.max(pad.left + hover * slot + slot / 2, 70), width - 70)}px`} aria-hidden="true">
				<strong>{b.label}</strong>
				<span class="mono">{format(b.value)}</span>
				{#if b.detail}<span class="detail">{b.detail}</span>{/if}
			</div>
		{/if}
		{#if empty}<p class="empty hint">Nothing spent in this range yet.</p>{/if}
	</div>
	<details class="table-view">
		<summary>Show as table</summary>
		<div class="table-wrap">
			<table>
				<thead><tr><th scope="col">When</th><th scope="col" class="num">{valueName}</th><th scope="col">Details</th></tr></thead>
				<tbody>
					{#each bars as b (b.label)}
						<tr><td>{b.label}</td><td class="num mono">{format(b.value)}</td><td>{b.detail ?? ''}</td></tr>
					{/each}
				</tbody>
			</table>
		</div>
	</details>
</figure>

<style>
	.chart {
		margin: 0;
		display: grid;
		gap: var(--s-2);
		min-width: 0;
	}
	.plot {
		position: relative;
		min-width: 0;
	}
	svg {
		display: block;
		overflow: visible;
	}
	.grid {
		stroke: var(--grid);
		stroke-width: 1;
	}
	.axis {
		fill: var(--text-2);
		font-family: var(--font-mono);
		font-size: 11px;
	}
	.bar {
		fill: var(--accent);
		transition: opacity 120ms;
	}
	.bar.dim {
		opacity: 0.35;
	}
	.hit {
		fill: transparent;
	}
	.tip {
		position: absolute;
		top: 0;
		translate: -50% 0;
		display: grid;
		gap: 2px;
		padding: var(--s-2) var(--s-3);
		font-size: var(--step--1);
		color: var(--text);
		background: var(--surface);
		border: 1px solid var(--grid);
		border-radius: 6px;
		box-shadow: 0 6px 20px rgb(5 10 20 / 0.15);
		pointer-events: none;
		white-space: nowrap;
	}
	.detail {
		color: var(--text-2);
		font-size: var(--step--2);
	}
	.empty {
		position: absolute;
		inset: 0;
		display: grid;
		place-items: center;
	}
	.table-view summary {
		font-size: var(--step--1);
		color: var(--text-2);
		cursor: pointer;
		min-height: var(--target-min);
		display: inline-flex;
		align-items: center;
	}
	.table-wrap {
		overflow-x: auto;
		max-height: 18rem;
		overflow-y: auto;
		margin-top: var(--s-2);
	}
	table {
		width: 100%;
		border-collapse: collapse;
		font-size: var(--step--1);
	}
	th,
	td {
		text-align: left;
		padding: var(--s-1) var(--s-2);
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
</style>
