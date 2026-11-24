<script lang="ts">
	import { formatUsd, plural } from '#lib/client/format.ts';
	import Modal from '#lib/components/Modal.svelte';
	import type { FallbackOption, PriceSummary } from '#lib/types.ts';

	/** Offered when every model in the generation chain failed: pick another paid model, or cancel. Nothing is sent until you pick. */
	interface Props {
		options: FallbackOption[];
		failures: string[];
		onpick: (id: string) => void;
		onclose: () => void;
	}

	let { options, failures, onpick, onclose }: Props = $props();

	const id = $props.id();
	let filter = $state('');
	let chosen = $state('');

	const shown = $derived(
		options.filter((o) => {
			const q = filter.trim().toLowerCase();
			return !q || o.name.toLowerCase().includes(q) || o.id.toLowerCase().includes(q);
		})
	);

	function price(p: PriceSummary): string {
		if (p.kind === 'per-image') return `${formatUsd(p.usd)} per image`;
		if (p.kind === 'per-token') return `${formatUsd(p.usdPerToken)} per output token`;
		return 'price not listed';
	}

	function changes(o: FallbackOption): string {
		const parts = o.adjustments.map(
			(a) => `${a.param === 'aspect_ratio' ? 'aspect' : 'resolution'} ${a.requested} ${a.used ? `becomes ${a.used}` : 'dropped'}`
		);
		if (o.droppedRefIds.length) parts.push(`${plural(o.droppedRefIds.length, 'reference')} left out`);
		return parts.length ? parts.join('; ') : 'no changes to the request';
	}
</script>

<Modal --modal-width="40rem" {onclose}>
	{#snippet children({ headingId, close })}
		<form
			onsubmit={(e) => {
				e.preventDefault();
				if (chosen) onpick(chosen);
			}}
		>
			<h2 id={headingId}>The image models failed</h2>
			<p>Every model the app tries in turn failed. Nothing was charged for the failed attempts. You can try a different paid model. Nothing is sent until you choose one.</p>
			{#if failures.length}
				<details>
					<summary>What went wrong</summary>
					<ul class="failures">
						{#each failures as f, i (i)}<li>{f}</li>{/each}
					</ul>
				</details>
			{/if}

			<label class="field" for="{id}-filter">
				Filter models
				<input id="{id}-filter" type="search" bind:value={filter} autocomplete="off" />
			</label>

			<fieldset>
				<legend>Other image models</legend>
				<ul class="options">
					{#each shown as o (o.id)}
						<li>
							<label class="option">
								<input type="radio" name="{id}-model" value={o.id} bind:group={chosen} />
								<span>
									<strong>{o.name}</strong>
									<span class="meta">{price(o.price)}</span>
									<span class="meta">{changes(o)}</span>
								</span>
							</label>
						</li>
					{:else}
						<li class="meta">No model matches that filter.</li>
					{/each}
				</ul>
			</fieldset>

			<div class="actions">
				<button class="btn primary" type="submit" disabled={!chosen}>Send with this model</button>
				<button class="btn" type="button" onclick={close}>Cancel</button>
			</div>
		</form>
	{/snippet}
</Modal>

<style>
	form {
		display: grid;
		gap: var(--s-4);
	}
	h2 {
		font-size: var(--step-2);
	}
	fieldset {
		border: 1px solid var(--control);
		border-radius: var(--r-control);
		padding: var(--s-3);
		margin: 0;
		min-width: 0;
	}
	legend {
		font-weight: 600;
		padding: 0 var(--s-1);
	}
	.options {
		list-style: none;
		margin: 0;
		padding: 0;
		display: grid;
		gap: var(--s-2);
		max-height: 22rem;
		overflow-y: auto;
	}
	.option {
		display: grid;
		grid-template-columns: var(--target-min) minmax(0, 1fr);
		gap: var(--s-2);
		align-items: start;
		padding: var(--s-2);
		border-radius: var(--r-control);
		cursor: pointer;
	}
	.option input {
		width: 20px;
		height: 20px;
		margin: 2px 0 0;
	}
	.option span {
		display: grid;
	}
	.meta {
		font-size: var(--step--1);
		color: var(--text-2);
	}
	.failures {
		font-size: var(--step--1);
		overflow-wrap: anywhere;
	}
	.actions {
		display: flex;
		flex-wrap: wrap;
		gap: var(--s-2);
	}
</style>
