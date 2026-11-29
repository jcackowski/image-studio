<script lang="ts">
	import type { Attachment } from 'svelte/attachments';
	import type { Composer } from '#lib/client/composer.svelte.ts';
	import { costLabel, shortModel } from '#lib/client/format.ts';
	import { thumbUrl } from '#lib/client/library-image.ts';
	import { ASPECT_INFO } from '#lib/config.ts';
	import type { ChatMarker, ChatMessageEntry, CleanupModelInfo, SessionItem } from '#lib/types.ts';
	import { getStudio } from '#lib/components/Studio/studio.svelte.ts';
	import WorkOnButton from '#lib/components/Session/WorkOnButton.svelte';
	import { triedOn } from '#lib/components/Session/session-actions.ts';
	import Progress from './Progress.svelte';

	/** The chat's messages and markers, oldest first, then the message being sent; an intro while there are none. */
	interface Props {
		c: Composer;
		/** Seconds the running generation has taken. */
		elapsed: number;
		/** Models Clean up can use, for their names. */
		cleanupOptions: CleanupModelInfo[];
		/** Shows a result image on the stage. */
		onview: (item: SessionItem) => void;
		/** Makes an image the one the next message works on. */
		onworkon: (item: SessionItem) => void;
		/** Puts a marked result's areas and notes back on the image they were drawn on. */
		ontryagain: (item: SessionItem) => void;
	}

	let { c, elapsed, cleanupOptions, onview, onworkon, ontryagain }: Props = $props();

	const studio = getStudio();
	const byKey = $derived(new Map(c.items.map((i) => [i.uid, i])));
	/** The image the next message works on, if any. */
	const working = $derived(c.session.working.kind === 'image' ? c.session.working.result : null);
	/** Labels of the board's and recipes' references, by id. */
	const labels = $derived(new Map([...c.session.recipes.flatMap((r) => r.references), ...c.session.references].map((r) => [r.id, r.label])));
	const recipeNames = $derived(new Map(c.session.recipes.map((r) => [r.id, r.name])));
	const shortName = (id: string) => cleanupOptions.find((m) => m.id === id)?.name ?? shortModel(id);

	/** Each item scrolls into view when it appears, so a new message or the pending one is always visible. */
	const revealed: Attachment<HTMLElement> = (el) => {
		el.scrollIntoView({ block: 'nearest' });
	};

	/**
	 * Which references a message sent besides the image it worked on, and what it kept. That image is always
	 * image 1 when it is sent (it is first in the fixed order, and sorts first), so it is left out of the names.
	 */
	function used(m: ChatMessageEntry): string {
		const parts = [];
		const refIds = m.setup.working.kind === 'image' ? m.setup.refIds.slice(1) : m.setup.refIds;
		const names = refIds.map((id) => (id === m.setup.guide ? 'the marked copy' : (labels.get(id) ?? 'a removed reference')));
		if (names.length) parts.push(`With ${names.join(', ')}`);
		const kept = m.setup.keep.map((k) => {
			const aspect = ASPECT_INFO[k.aspect].label.toLowerCase();
			return k.from.kind === 'recipe' ? `${aspect} (${recipeNames.get(k.from.id) ?? 'a removed recipe'})` : aspect;
		});
		if (kept.length) parts.push(`Kept ${kept.join(', ')}`);
		return parts.join('. ');
	}

	function resultOf(m: ChatMessageEntry): SessionItem | undefined {
		return m.result ? byKey.get(m.result) : undefined;
	}

	/** A marker's one line. */
	function markerText(m: ChatMarker): string {
		const recipe = m.recipe?.name ?? 'a recipe';
		switch (m.marker) {
			case 'new-shot':
				return 'New shot';
			case 'back-to': {
				const item = m.result ? byKey.get(m.result) : undefined;
				return item ? `Back to #${item.seq}` : 'Back to an image no longer in this session';
			}
			case 'applied': {
				const name = `${recipe}${m.recipe ? ` v${m.recipe.version}` : ''}`;
				if (!m.result) return `Applied ${name} in a new shot`;
				const item = byKey.get(m.result);
				return item ? `Applied ${name} to #${item.seq}` : `Applied ${name}`;
			}
		}
	}
</script>

<ol class="messages">
	{#each c.chat as m (m.id)}
		{#if m.kind === 'marker'}
			<li class="marker" {@attach revealed}>{markerText(m)}</li>
		{:else}
		{@const item = resultOf(m)}
		{@const note = used(m)}
		<li class="message" {@attach revealed}>
			<p class="text">{m.text}</p>
			{#if note || m.cleanedBy}<p class="meta">{#if m.cleanedBy}Cleaned up by {shortName(m.cleanedBy)}.{/if} {note ? `${note}.` : ''}</p>{/if}
			{#if item}
				{@const url = thumbUrl(item.files[0], item.sha256[0])}
				{@const from = triedOn(c, item)}
				<div class="result-row">
					<button class="result" type="button" onclick={() => onview(item)}>
						<span class="mini">{#if url}<img src={url} alt="" />{/if}</span>
						<span>
							<span class="seq">Image #{item.seq}</span>
							<span class="mono cost">{costLabel(item.costUsd)}</span>
						</span>
						<span class="visually-hidden">, show it large</span>
					</button>
					<span class="result-actions">
						<WorkOnButton seq={item.seq} current={item.uid === working} disabled={studio.isBusy} onclick={() => item.uid === working || onworkon(item)} />
						{#if from}
							<button class="btn small" type="button" disabled={studio.isBusy} onclick={() => ontryagain(item)}>
								Try again<span class="visually-hidden">: put these marks back on #{from.seq}</span>
							</button>
						{/if}
					</span>
				</div>
			{:else if m.result}
				<p class="meta">Its image is no longer in this session.</p>
			{:else if m.error}
				<p class="error-line">{m.error}</p>
			{/if}
		</li>
		{/if}
	{/each}
	{#if c.pending}
		<li class="message pending" {@attach revealed}>
			<p class="text">{c.pending.text}</p>
			{#if c.busy === 'generate'}<p class="meta"><Progress label="Generating" seconds={elapsed} /></p>{:else}<p class="meta">Not sent yet: choose another model or close the dialog.</p>{/if}
		</li>
	{/if}
	{#if c.chat.length === 0 && !c.pending}
		<li class="intro" {@attach revealed}>
			<p>Describe the image you want. It's sent word for word, with the references you tick below.</p>
			<p>After that, draw on the image to change part of it, or say what to change in the whole image.</p>
		</li>
	{/if}
</ol>

<style>
	.messages {
		flex: 1 1 auto;
		list-style: none;
		margin: 0;
		padding: 0;
		display: flex;
		flex-direction: column;
		gap: var(--s-3);
	}
	.message {
		display: grid;
		gap: var(--s-2);
		padding: var(--s-3);
		background: var(--surface);
		border: 1px solid var(--grid);
		border-radius: 8px;
	}
	.pending {
		border-style: dashed;
	}
	.marker {
		font-size: var(--step--1);
		font-weight: 600;
		color: var(--text-2);
		text-align: center;
	}
	p {
		margin: 0;
	}
	.text {
		white-space: pre-wrap;
		overflow-wrap: anywhere;
	}
	.meta {
		font-size: var(--step--1);
		color: var(--text-2);
	}
	.error-line {
		font-size: var(--step--1);
		color: var(--danger);
		overflow-wrap: anywhere;
	}
	.intro {
		display: grid;
		gap: var(--s-2);
		margin-top: auto;
		padding: var(--s-3);
		color: var(--text-2);
		font-size: var(--step--1);
	}
	.result-row {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: var(--s-2);
	}
	/* Work on this and Try again stack beside their image, so both stay with it in a narrow chat. */
	.result-actions {
		display: flex;
		flex-direction: column;
		align-items: flex-start;
		gap: var(--s-1);
	}
	.result {
		display: flex;
		align-items: center;
		gap: var(--s-3);
		width: fit-content;
		min-height: 44px;
		padding: var(--s-1) var(--s-3) var(--s-1) var(--s-1);
		font: inherit;
		font-size: var(--step--1);
		color: var(--text);
		text-align: left;
		background: var(--bg);
		border: 1px solid var(--grid);
		border-radius: var(--r-control);
		cursor: pointer;
	}
	.result:hover {
		border-color: var(--accent);
	}
	.result:focus-visible {
		outline: var(--focus-ring);
		outline-offset: 2px;
	}
	.result > span:not(.mini) {
		display: grid;
	}
	.mini {
		display: block;
		width: 3rem;
		height: 3rem;
		background: var(--surface-2);
		border-radius: var(--r-thumb);
		overflow: hidden;
	}
	.mini img {
		width: 100%;
		height: 100%;
		object-fit: cover;
	}
	.seq {
		font-weight: 600;
	}
	.cost {
		color: var(--text-2);
	}
</style>
