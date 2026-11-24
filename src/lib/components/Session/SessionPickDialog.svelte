<script lang="ts">
	import { thumbUrl } from '#lib/client/library-image.ts';
	import { plural } from '#lib/client/format.ts';
	import type { SessionCard } from '#lib/types.ts';
	import Icon from '#lib/components/Icon.svelte';
	import Modal from '#lib/components/Modal.svelte';

	/** Picks which session an image goes to as a reference: the one it's in, another of the workspace's sessions, or a new one. */
	interface Props {
		/** What is being added, for the heading, e.g. "Fox in snow #3". */
		label: string;
		cards: SessionCard[];
		/** The session the image comes from, left out of the list. */
		exclude?: string;
		/** A session id, or null for a new session. A thrown error stays in the dialog. */
		onpick: (id: string | null) => Promise<void>;
		/** Puts the image on its own session's board; when given, "This session" is listed first. */
		onthis?: () => Promise<void>;
		onclose: () => void;
	}

	let { label, cards, exclude, onpick, onthis, onclose }: Props = $props();

	const uid = $props.id();
	let error = $state('');
	let working = $state(false);
	const shown = $derived(cards.filter((c) => c.session.id !== exclude));

	async function pick(id: string | null | 'this', close: () => void) {
		working = true;
		error = '';
		try {
			if (id === 'this') await onthis?.();
			else await onpick(id);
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
			<h2 id={headingId}>Use {label} as a reference</h2>
			<p class="hint" id="{uid}-hint">It goes on the chosen session's references board. Nothing else changes.</p>
			<ul>
				{#if onthis}
					<li>
						<button class="choice new" type="button" disabled={working} onclick={() => pick('this', close)}>
							<span class="thumb" aria-hidden="true"><Icon name="arrow" /></span>
							<span>This session</span>
						</button>
					</li>
				{/if}
				<li>
					<button class="choice new" type="button" disabled={working} onclick={() => pick(null, close)}>
						<span class="thumb" aria-hidden="true"><Icon name="plus" /></span>
						<span>New session</span>
					</button>
				</li>
				{#each shown as card (card.session.id)}
					{@const url = card.cover ? thumbUrl(card.cover.files[0], card.cover.sha256?.[0]) : undefined}
					<li>
						<button class="choice" type="button" disabled={working} onclick={() => pick(card.session.id, close)}>
							<span class="thumb" aria-hidden="true">{#if url}<img src={url} alt="" />{/if}</span>
							<span class="text">
								<span>{card.session.title || 'Untitled session'}</span>
								<span class="hint">{plural(card.images, 'image')}</span>
							</span>
						</button>
					</li>
				{/each}
			</ul>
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
		overflow-wrap: anywhere;
	}
	p {
		margin: 0;
	}
	ul {
		list-style: none;
		margin: 0;
		padding: 0;
		display: grid;
		gap: var(--s-1);
		overflow-y: auto;
	}
	.choice {
		display: flex;
		align-items: center;
		gap: var(--s-3);
		width: 100%;
		min-height: 44px;
		padding: var(--s-1) var(--s-2);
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
	.new {
		color: var(--accent);
		font-weight: 600;
	}
	.thumb {
		display: grid;
		place-items: center;
		flex: none;
		width: 2.5rem;
		height: 2.5rem;
		background: var(--surface-2);
		border-radius: var(--r-thumb);
		overflow: hidden;
	}
	.thumb img {
		width: 100%;
		height: 100%;
		object-fit: cover;
	}
	.text {
		display: grid;
		min-width: 0;
		overflow-wrap: anywhere;
	}
	.error {
		color: var(--danger);
	}
	.row {
		display: flex;
		justify-content: flex-end;
	}
</style>
