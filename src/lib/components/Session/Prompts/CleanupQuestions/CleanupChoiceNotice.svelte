<script lang="ts">
	import type { Composer } from '#lib/client/composer.svelte.ts';
	import type { CleanupChoice } from '#lib/client/cleanup-choice.ts';
	import { CHEAP_CLEANUP_COST, DEFAULT_CLEANUP_COST } from '#lib/config.ts';
	import { getStudio } from '#lib/components/Studio/studio.svelte.ts';

	/** Asks, the first time Clean up is used in this browser, which model to use, since the default is paid. */
	interface Props {
		c: Composer;
		onchoose: (choice: CleanupChoice) => void;
	}

	let { c, onchoose }: Props = $props();

	const studio = getStudio();
	const uid = $props.id();
</script>

{#if c.choosingCleanup && studio.asksCleanupModel(c)}
	<div class="notice" role="group" aria-labelledby="{uid}-msg">
		<p id="{uid}-msg" tabindex="-1" {@attach (el) => el.focus()}>
			Which model should Clean up use? {studio.cleanupDefaultName} costs {DEFAULT_CLEANUP_COST} each time. {studio.cleanupCheapName} is slower but costs {CHEAP_CLEANUP_COST} a reply. Both are charged to your OpenRouter key. Free models are less reliable. You can change this in Settings.
		</p>
		<div class="row">
			<button class="btn primary" type="button" data-track="cleanup_use_paid" disabled={studio.isBusy} onclick={() => onchoose('paid')}>Use {studio.cleanupDefaultName}</button>
			<button class="btn" type="button" data-track="cleanup_use_cheap" disabled={studio.isBusy} onclick={() => onchoose('cheap')}>Use {studio.cleanupCheapName}</button>
			<button class="btn" type="button" data-track="cleanup_use_free" disabled={studio.isBusy} onclick={() => onchoose('free')}>Use a free model</button>
		</div>
	</div>
{/if}

<style>
	.notice {
		display: grid;
		gap: var(--s-2);
		padding: var(--s-3);
		background: var(--surface);
		border: 1px solid var(--accent);
		border-radius: var(--r-control);
	}
	p {
		margin: 0;
		font-size: var(--step--1);
	}
	p:focus-visible {
		outline: var(--focus-ring);
		outline-offset: 2px;
	}
	.row {
		display: flex;
		flex-wrap: wrap;
		gap: var(--s-2);
	}
</style>
