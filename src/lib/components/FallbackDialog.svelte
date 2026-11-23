<script lang="ts">
	import { formatUsd } from '../client/api';
	import type { FallbackOption, PriceSummary } from '../types';

	interface Props {
		options: FallbackOption[];
		failures: string[];
		onpick: (id: string) => void;
		onclose: () => void;
	}

	let { options, failures, onpick, onclose }: Props = $props();

	let dialog: HTMLDialogElement;
	let filter = $state('');
	let chosen = $state('');

	const shown = $derived(
		options.filter((o) => {
			const q = filter.trim().toLowerCase();
			return !q || o.name.toLowerCase().includes(q) || o.id.toLowerCase().includes(q);
		})
	);

	$effect(() => {
		dialog.showModal();
	});

	function price(p: PriceSummary): string {
		if (p.kind === 'per-image') return `${formatUsd(p.usd)} per image`;
		if (p.kind === 'per-token') return `${formatUsd(p.usdPerToken)} per output token`;
		return 'price not listed';
	}

	function changes(o: FallbackOption): string {
		const parts = o.adjustments.map(
			(a) => `${a.param === 'aspect_ratio' ? 'aspect' : 'resolution'} ${a.requested} ${a.used ? `becomes ${a.used}` : 'dropped'}`
		);
		if (o.droppedRefIds.length) parts.push(`${o.droppedRefIds.length} reference${o.droppedRefIds.length === 1 ? '' : 's'} left out`);
		return parts.length ? parts.join('; ') : 'no changes to the request';
	}
</script>

<dialog bind:this={dialog} aria-labelledby="fb-h" onclose={onclose}>
	<form
		method="dialog"
		onsubmit={(e) => {
			e.preventDefault();
			if (chosen) onpick(chosen);
		}}
	>
		<h2 id="fb-h">Every Nano Banana model failed</h2>
		<p>Nothing was charged for the failed attempts. You can try a different paid model. Nothing is sent until you choose one.</p>
		{#if failures.length}
			<details>
				<summary>What went wrong</summary>
				<ul class="failures">
					{#each failures as f, i (i)}<li>{f}</li>{/each}
				</ul>
			</details>
		{/if}

		<label class="field" for="fb-filter">
			Filter models
			<input id="fb-filter" type="search" bind:value={filter} autocomplete="off" />
		</label>

		<fieldset>
			<legend>Other image models</legend>
			<ul class="options">
				{#each shown as o (o.id)}
					<li>
						<label class="option">
							<input type="radio" name="fb-model" value={o.id} bind:group={chosen} />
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
			<button class="btn" type="button" onclick={() => dialog.close()}>Cancel</button>
		</div>
	</form>
</dialog>

<style>
	dialog {
		width: min(40rem, calc(100vw - 2rem));
		max-height: calc(100vh - 2rem);
		padding: var(--s-5);
		color: var(--ink);
		background: var(--table-glow);
		border: 1px solid var(--line);
		border-radius: var(--r-control);
	}
	dialog::backdrop {
		background: rgb(0 0 0 / 0.45);
	}
	form {
		display: grid;
		gap: var(--s-4);
	}
	h2 {
		font-size: var(--step-2);
	}
	input[type='search'] {
		min-height: var(--target-main);
		padding: 0 var(--s-3);
		font: inherit;
		font-weight: 400;
		color: var(--ink);
		background: var(--mount);
		border: 1px solid var(--line);
		border-radius: var(--r-control);
	}
	fieldset {
		border: 1px solid var(--line);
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
		color: var(--ink-soft);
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
	.primary {
		color: var(--pencil-ink);
		background: var(--pencil);
		border-color: var(--pencil);
	}
</style>
