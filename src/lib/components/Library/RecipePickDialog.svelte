<script lang="ts">
	import { routes } from '#lib/client/routes.ts';
	import Icon from '#lib/components/Icon.svelte';
	import Modal from '#lib/components/Modal.svelte';
	import type { Recipe } from '#lib/types.ts';

	/** Picks a recipe to start a new session from, in the current workspace. */
	interface Props {
		recipes: Recipe[];
		workspaceName: string;
		/** Starts the session; a thrown error stays in the dialog. */
		onpick: (recipe: Recipe) => Promise<void>;
		onclose: () => void;
	}

	let { recipes, workspaceName, onpick, onclose }: Props = $props();

	const uid = $props.id();
	let error = $state('');
	let working = $state(false);

	async function pick(r: Recipe, close: () => void) {
		working = true;
		error = '';
		try {
			await onpick(r);
			close();
		} catch (e) {
			error = (e as Error).message;
		} finally {
			working = false;
		}
	}
</script>

<Modal --modal-max-height="min(36rem, calc(100dvh - 2rem))" describedby="{uid}-hint" {onclose}>
	{#snippet children({ headingId, close })}
		<div class="layout">
			<h2 id={headingId}>New session from a recipe</h2>
			<p class="hint" id="{uid}-hint">
				{recipes.length
					? `The session starts in ${workspaceName} with the recipe on: its Always lines kept, its references and settings, and its starter message in the box.`
					: 'There are no recipes yet. A recipe keeps a character, style or place the same across sessions.'}
			</p>
			{#if recipes.length}
				<ul>
					{#each recipes as r (r.id)}
						<li>
							<button class="choice" type="button" disabled={working} onclick={() => pick(r, close)}>
								<span class="text">
									<span class="name">{r.name} <span class="mono version">v{r.version}</span></span>
									{#if r.summary}<span class="hint">{r.summary}</span>{/if}
								</span>
							</button>
						</li>
					{/each}
				</ul>
			{:else}
				<a class="btn" href={routes.recipes} onclick={close}><Icon name="recipe" size={16} />Go to Recipes</a>
			{/if}
			{#if error}<p class="error" role="alert">{error}</p>{/if}
			<div class="row">
				<button class="btn" type="button" onclick={close}>Cancel</button>
			</div>
		</div>
	{/snippet}
</Modal>

<style>
	/* The list scrolls between a fixed heading and Cancel; the height is the dialog's, less its padding and border. */
	.layout {
		display: grid;
		grid-template-rows: auto auto minmax(0, 1fr) auto auto;
		gap: var(--s-3);
		max-height: calc(min(36rem, 100dvh - 2rem) - 2 * var(--s-5) - 2px);
	}
	h2 {
		font-size: var(--step-1);
	}
	.layout > .btn {
		justify-self: start;
	}
	ul {
		list-style: none;
		margin: 0;
		padding: 2px;
		display: grid;
		gap: var(--s-1);
		overflow-y: auto;
	}
	.choice {
		display: flex;
		align-items: center;
		width: 100%;
		min-height: 44px;
		padding: var(--s-2) var(--s-3);
		font: inherit;
		color: var(--text);
		text-align: left;
		background: var(--surface);
		border: 1px solid var(--grid);
		border-radius: var(--r-control);
		cursor: pointer;
	}
	.choice:hover:not(:disabled) {
		border-color: var(--accent);
	}
	.choice:focus-visible {
		outline: var(--focus-ring);
		outline-offset: 2px;
	}
	.choice:disabled {
		cursor: not-allowed;
		opacity: 0.6;
	}
	.text {
		display: grid;
		gap: 2px;
		min-width: 0;
		overflow-wrap: anywhere;
	}
	.name {
		font-weight: 600;
	}
	.version {
		font-weight: 400;
		color: var(--text-2);
	}
	.row {
		display: flex;
		justify-content: flex-end;
	}
</style>
