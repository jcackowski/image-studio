<script lang="ts">
	import type { Composer } from '#lib/client/composer.svelte.ts';
	import { decide } from '#lib/client/fallback.ts';
	import { shortModel } from '#lib/client/format.ts';
	import { PAID_FALLBACK } from '#lib/config.ts';
	import { getStudio } from '#lib/components/Studio/studio.svelte.ts';

	/** Offers the paid model when free ones are slow or fail; "Don't ask again" makes the choice the setting. */
	interface Props {
		c: Composer;
	}

	let { c }: Props = $props();

	const studio = getStudio();
	const uid = $props.id();
	let remember = $state(false);

	const name = $derived(studio.chatModels.find((m) => m.id === PAID_FALLBACK)?.name ?? shortModel(PAID_FALLBACK));
	const what = $derived(c.slow?.task === 'plan' ? 'plan the image' : 'clean up the message');
</script>

{#if c.slow}
	<div class="notice" role="status" aria-labelledby="{uid}-msg">
		<p id="{uid}-msg">
			{#if c.slow.failed}The free models couldn't {what}.{:else}The free models are slow right now.{/if}
			Use {name} instead? It's paid, a fraction of a cent a call, and logged in Usage.
		</p>
		<div class="row">
			<button class="btn primary" type="button" onclick={() => decide(c, 'paid', remember)}>Use paid model</button>
			{#if c.slow.failed}
				<button class="btn" type="button" onclick={() => decide(c, 'cancel')}>Cancel</button>
			{:else}
				<button class="btn" type="button" onclick={() => decide(c, 'wait', remember)}>Keep waiting</button>
			{/if}
			<label class="remember"><input type="checkbox" bind:checked={remember} /> Don't ask again</label>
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
	.row {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: var(--s-2) var(--s-3);
	}
	.remember {
		display: inline-flex;
		align-items: center;
		gap: var(--s-1);
		font-size: var(--step--1);
		color: var(--text-2);
	}
</style>
