<script lang="ts">
	import type { Attachment } from 'svelte/attachments';
	import type { Composer } from '#lib/client/composer.svelte.ts';
	import { costLabel, shortModel } from '#lib/client/format.ts';
	import { thumbUrl } from '#lib/client/library-image.ts';
	import { ASPECT_INFO } from '#lib/config.ts';
	import type { ChatMarker, ChatMessageEntry, CleanupModelInfo, SessionItem } from '#lib/types.ts';
	import { getStudio } from '#lib/components/Studio/studio.svelte.ts';
	import IconButton from '#lib/components/IconButton.svelte';
	import { retryOf } from '#lib/components/Session/session-actions.ts';
	import Progress from './Progress.svelte';

	/** The session's prompts and markers, oldest first, then the message being sent; an intro while there are none. */
	interface Props {
		c: Composer;
		/** Seconds the running generation has taken. */
		elapsed: number;
		/** Models Clean up can use, for their names. */
		cleanupOptions: CleanupModelInfo[];
		/** Shows a result image on the stage. */
		onview: (item: SessionItem) => void;
		/** Puts a message back to change and send again: its text in the box, or its marks on their image. */
		ontryagain: (m: ChatMessageEntry) => void;
	}

	let { c, elapsed, cleanupOptions, onview, ontryagain }: Props = $props();

	const studio = getStudio();
	const byKey = $derived(new Map(c.items.map((i) => [i.uid, i])));
	/** Labels of the board's and recipes' references, by id. */
	const labels = $derived(new Map([...c.session.recipes.flatMap((r) => r.references), ...c.session.references].map((r) => [r.id, r.label])));
	const recipeNames = $derived(new Map(c.session.recipes.map((r) => [r.id, r.name])));
	const shortName = (id: string) => cleanupOptions.find((m) => m.id === id)?.name ?? shortModel(id);

	let newest: HTMLElement | null = null;
	/**
	 * Each item scrolls into view when it appears, so a new message or the pending one is always visible. Of several
	 * appearing at once, as when a session opens, only the last scrolls, just before
	 * the page is drawn: each scroll makes the browser lay out the page, which it then does anyway.
	 */
	const revealed: Attachment<HTMLElement> = (el) => {
		if (!newest) {
			requestAnimationFrame(() => {
				newest?.scrollIntoView({ block: 'nearest' });
				newest = null;
			});
		}
		newest = el;
	};

	/**
	 * Which references a message sent besides the image it worked on, and what it kept. That image is always
	 * image 1 when it is sent (it is first in the fixed order, and sorts first), so it is left out of the names.
	 */
	function used(m: ChatMessageEntry): string {
		const parts = [];
		const refIds = m.setup.working.kind === 'image' ? m.setup.refIds.slice(1) : m.setup.refIds;
		// Marked changes send the image and the marked copy cut round each area, one request each.
		const cut = resultOf(m)?.marked?.crops.some((x) => x.box.w < 1 || x.box.h < 1) ?? false;
		const copy = cut ? 'the marked copy, cut round each area' : 'the marked copy';
		const names = refIds.map((id) => (id === m.setup.guide ? copy : (labels.get(id) ?? 'a removed reference')));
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
		{@const retry = retryOf(c, m)}
		<li class="message" {@attach revealed}>
			<p class="text">{m.text}</p>
			{#if note || m.cleanedBy}<p class="meta">{#if m.cleanedBy}Cleaned up by {shortName(m.cleanedBy)}.{/if} {note ? `${note}.` : ''}</p>{/if}
			{#if item || m.result || m.error || retry}
				<div class="result-row">
					{#if item}
						{@const url = thumbUrl(item.files[0], item.sha256[0])}
						<button class="result" type="button" data-track="view_result" onclick={() => onview(item)}>
							<span class="mini">{#if url}<img src={url} alt="" />{/if}</span>
							<span>
								<span class="seq">Image #{item.seq}</span>
								<span class="mono cost">{costLabel(item.costUsd)}</span>
							</span>
							<span class="visually-hidden">, show it large</span>
						</button>
					{:else if m.result}
						<p class="meta">Its image is no longer in this session.</p>
					{:else if m.error}
						<p class="error-line">{m.error}</p>
					{/if}
					{#if retry}
						<IconButton
							icon="refresh"
							label="Try again"
							detail={retry.kind === 'marks' ? `: put these marks back on #${retry.from.seq}` : `: put this message back in the box${item ? `, from image #${item.seq}` : ''}`}
							disabled={studio.isLocked}
							onclick={() => ontryagain(m)}
							track="try_again"
						/>
					{/if}
				</div>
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
			<p>After that, mark the areas to change with Mark changes, or say what to change in the whole image.</p>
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
	/* A line in place of the image wraps inside its own space, so Try again stays beside it. */
	.result-row > p {
		flex: 1;
		min-width: 0;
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
