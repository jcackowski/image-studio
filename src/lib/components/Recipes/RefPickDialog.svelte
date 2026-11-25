<script lang="ts">
	import { tick } from 'svelte';
	import * as api from '#lib/data/api.ts';
	import { plural } from '#lib/client/format.ts';
	import { libUrl, thumbUrl } from '#lib/client/library-image.ts';
	import Icon from '#lib/components/Icon.svelte';
	import Modal from '#lib/components/Modal.svelte';
	import type { SessionCard, SessionItem } from '#lib/types.ts';

	/**
	 * Picks an image of the current workspace for a recipe's references: one from a session's history (choose the
	 * session, then the image) or a file in its source folder. Picking adds it and closes the dialog.
	 */
	interface Props {
		workspaceName: string;
		cards: SessionCard[];
		sourceFiles: { name: string; path: string }[];
		/** Adds a session's image; a thrown error stays in the dialog. */
		onresult: (item: SessionItem, sessionTitle: string) => Promise<void>;
		/** Adds a source folder file by name; a thrown error stays in the dialog. */
		onsource: (name: string) => Promise<void>;
		onclose: () => void;
	}

	let { workspaceName, cards, sourceFiles, onresult, onsource, onclose }: Props = $props();

	const uid = $props.id();
	let error = $state('');
	let working = $state(false);
	/** The session whose images are shown, and its images once read. */
	let open = $state<{ card: SessionCard; items: SessionItem[] | null } | null>(null);
	let backButton = $state<HTMLButtonElement>();
	let lastSession: string | null = null;

	const withImages = $derived(cards.filter((c) => c.images > 0));

	async function show(card: SessionCard) {
		error = '';
		lastSession = card.session.id;
		open = { card, items: null };
		await tick();
		backButton?.focus();
		try {
			const items = await api.sessionItems(card.session.workspace, card.session.id);
			if (open?.card === card) open = { card, items: [...items].reverse() };
		} catch (e) {
			error = `Couldn't read that session: ${(e as Error).message}`;
		}
	}

	async function back() {
		open = null;
		error = '';
		await tick();
		// Focus goes back to the session that was open.
		document.getElementById(`${uid}-s-${lastSession}`)?.focus();
	}

	async function run(task: () => Promise<void>, close: () => void) {
		working = true;
		error = '';
		try {
			await task();
			close();
		} catch (e) {
			error = (e as Error).message;
		} finally {
			working = false;
		}
	}
</script>

<Modal --modal-width="34rem" --modal-max-height="min(40rem, calc(100dvh - 2rem))" describedby="{uid}-hint" {onclose}>
	{#snippet children({ headingId, close })}
		<div class="layout">
			<h2 id={headingId}>{open ? (open.card.session.title || 'Untitled session') : `Pick from ${workspaceName}`}</h2>
			<p class="hint" id="{uid}-hint">
				{open ? 'Newest first. The image you pick is added to the recipe’s references.' : 'An image from one of its sessions, or a file in its source folder, becomes one of the recipe’s references.'}
			</p>
			<div class="body">
				{#if open}
					<button class="btn small back" type="button" bind:this={backButton} onclick={back}><Icon name="left" size={14} />All sessions</button>
					{#if open.items === null}
						<p class="hint" role="status">Reading its images…</p>
					{:else}
						<ul class="grid">
							{#each open.items as item (item.uid)}
								{@const url = thumbUrl(item.files[0], item.sha256[0])}
								<li>
									<button class="pick" type="button" disabled={working} onclick={() => run(() => onresult(item, open!.card.session.title), close)}>
										<span class="img">{#if url}<img src={url} alt="" />{/if}</span>
										<span>Add #{item.seq}</span>
									</button>
								</li>
							{/each}
						</ul>
					{/if}
				{:else}
					<section aria-labelledby="{uid}-sessions-h">
						<h3 class="panel-title" id="{uid}-sessions-h">Sessions</h3>
						{#if withImages.length}
							<ul class="sessions">
								{#each withImages as card (card.session.id)}
									{@const url = card.cover ? thumbUrl(card.cover.files[0], card.cover.sha256[0]) : undefined}
									<li>
										<button class="choice" id="{uid}-s-{card.session.id}" type="button" disabled={working} onclick={() => show(card)}>
											<span class="thumb" aria-hidden="true">{#if url}<img src={url} alt="" />{/if}</span>
											<span class="text">
												<span>{card.session.title || 'Untitled session'}</span>
												<span class="hint">{plural(card.images, 'image')}</span>
											</span>
											<Icon name="right" size={16} />
										</button>
									</li>
								{/each}
							</ul>
						{:else}
							<p class="hint">No images in this workspace yet.</p>
						{/if}
					</section>
					<section aria-labelledby="{uid}-source-h">
						<h3 class="panel-title" id="{uid}-source-h">Source folder</h3>
						{#if sourceFiles.length}
							<ul class="grid">
								{#each sourceFiles as file (file.path)}
									<li>
										<button class="pick" type="button" disabled={working} onclick={() => run(() => onsource(file.name), close)}>
											<span class="img"><img src={libUrl(file.path)} alt="" loading="lazy" /></span>
											<span>Add {file.name}</span>
										</button>
									</li>
								{/each}
							</ul>
						{:else}
							<p class="hint">Nothing in the source folder.</p>
						{/if}
					</section>
				{/if}
			</div>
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
		max-height: calc(min(40rem, 100dvh - 2rem) - 2 * var(--s-5) - 2px);
	}
	h2 {
		font-size: var(--step-1);
		overflow-wrap: anywhere;
	}
	.body {
		display: grid;
		align-content: start;
		gap: var(--s-4);
		min-height: 0;
		overflow-y: auto;
		padding: 2px;
	}
	section {
		display: grid;
		gap: var(--s-2);
	}
	.back {
		justify-self: start;
		gap: var(--s-1);
	}
	ul {
		list-style: none;
		margin: 0;
		padding: 0;
	}
	.sessions {
		display: grid;
		gap: var(--s-1);
	}
	.grid {
		display: grid;
		grid-template-columns: repeat(auto-fill, minmax(7rem, 1fr));
		gap: var(--s-2);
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
	.choice :global(svg) {
		flex: none;
		margin-left: auto;
		color: var(--text-2);
	}
	.choice:hover:not(:disabled),
	.pick:hover:not(:disabled) {
		border-color: var(--accent);
	}
	.choice:focus-visible,
	.pick:focus-visible {
		outline: var(--focus-ring);
		outline-offset: 2px;
	}
	.choice:disabled,
	.pick:disabled {
		cursor: not-allowed;
		opacity: 0.6;
	}
	.thumb {
		flex: none;
		width: 2.5rem;
		height: 2.5rem;
		background: var(--surface-2);
		border-radius: var(--r-thumb);
		overflow: hidden;
	}
	.thumb img,
	.img img {
		width: 100%;
		height: 100%;
		object-fit: cover;
	}
	.text {
		display: grid;
		min-width: 0;
		overflow-wrap: anywhere;
	}
	.pick {
		display: grid;
		gap: var(--s-1);
		width: 100%;
		padding: var(--s-1);
		font: inherit;
		font-size: var(--step--2);
		color: var(--text);
		text-align: left;
		background: var(--surface);
		border: 1px solid var(--grid);
		border-radius: var(--r-control);
		cursor: pointer;
		overflow-wrap: anywhere;
	}
	.img {
		display: block;
		aspect-ratio: 1;
		background: var(--surface-2);
		border-radius: var(--r-thumb);
		overflow: hidden;
	}
	.row {
		display: flex;
		justify-content: flex-end;
	}
</style>
