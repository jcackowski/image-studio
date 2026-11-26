<script lang="ts">
	/** What the next message keeps, in brief, grouped by where each part comes from: "Keep Subject · Lighting (#4)". */
	interface Props {
		/** Kept aspects and where each comes from: `#4` for the image, or a recipe's name. */
		keep: { label: string; source: string }[];
	}

	let { keep }: Props = $props();

	/** Kept aspects grouped by source, in the order the sources first appear. */
	const groups = $derived.by(() => {
		const out: { source: string; labels: string[] }[] = [];
		for (const k of keep) {
			const g = out.find((x) => x.source === k.source);
			if (g) g.labels.push(k.label);
			else out.push({ source: k.source, labels: [k.label] });
		}
		return out;
	});
</script>

<p class="line">
	<span class="key">Keep</span>
	{#if keep.length}
		{#each groups as g (g.source)}
			<span class="group">{#each g.labels as label, i (i)}{#if i}<span class="sep" aria-hidden="true"> · </span>{/if}<span>{label}</span>{/each}
				<span class="source">({g.source})</span></span>
		{/each}
	{:else}
		<span class="none">Nothing kept</span>
	{/if}
</p>

<style>
	.line {
		display: flex;
		flex-wrap: wrap;
		align-items: baseline;
		gap: 2px var(--s-2);
		min-width: 0;
		margin: 0;
		font-size: var(--step--1);
		color: var(--text);
		line-height: 1.4;
	}
	.key {
		font-weight: 600;
		color: var(--text-2);
	}
	.group {
		min-width: 0;
		overflow-wrap: anywhere;
	}
	.sep,
	.source,
	.none {
		color: var(--text-2);
	}
</style>
