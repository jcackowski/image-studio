<script lang="ts">
	import type { Attachment } from 'svelte/attachments';
	import type { Composer } from '#lib/client/composer.svelte.ts';
	import { costLabel, shortModel } from '#lib/client/format.ts';
	import { thumbUrl } from '#lib/client/library-image.ts';
	import { ASPECT_INFO } from '#lib/config.ts';
	import { resultKey } from '#lib/series.ts';
	import type { Aspect, ChatMessage, CleanupModelInfo, SessionItem } from '#lib/types.ts';
	import Progress from './Progress.svelte';

	/** The chat's messages, oldest first, then the one being sent; an intro while there are none. */
	interface Props {
		c: Composer;
		/** Seconds the running generation has taken. */
		elapsed: number;
		/** Models Clean up can use, for their names. */
		cleanupOptions: CleanupModelInfo[];
		/** Moves focus to an image's frame in the refinement history. */
		onshowframe: (uid: string) => void;
	}

	let { c, elapsed, cleanupOptions, onshowframe }: Props = $props();

	const byKey = $derived(new Map(c.items.map((i) => [resultKey(i), i])));
	const refLabel = (id: string) => c.refs.find((r) => r.id === id)?.label;
	const shortName = (id: string) => cleanupOptions.find((m) => m.id === id)?.name ?? shortModel(id);

	/** Each item scrolls into view when it appears, so a new message or the pending one is always visible. */
	const revealed: Attachment<HTMLElement> = (el) => {
		el.scrollIntoView({ block: 'nearest' });
	};

	/** Which references and pins a message used. Pins are only stored when there was a current image. */
	function used(m: { refIds: string[]; pins: Aspect[] }): string {
		const parts = [];
		const names = m.refIds.map((id) => refLabel(id) ?? 'a removed reference');
		if (names.length) parts.push(`With ${names.join(', ')}`);
		if (m.pins.length) parts.push(`Kept ${m.pins.map((p) => ASPECT_INFO[p].label.toLowerCase()).join(', ')}`);
		return parts.join('. ');
	}

	function resultOf(m: ChatMessage): SessionItem | undefined {
		return m.result ? byKey.get(m.result) : undefined;
	}
</script>

<ol class="messages">
	{#each c.messages as m (m.id)}
		{@const item = resultOf(m)}
		{@const note = used(m)}
		<li class="message" {@attach revealed}>
			<p class="text">{m.text}</p>
			{#if note || m.cleanedBy}<p class="meta">{#if m.cleanedBy}Cleaned up by {shortName(m.cleanedBy)}.{/if} {note ? `${note}.` : ''}</p>{/if}
			{#if item}
				{@const url = thumbUrl(item.files[0], item.sha256?.[0])}
				<button class="result" type="button" onclick={() => onshowframe(resultKey(item))}>
					<span class="mini">{#if url}<img src={url} alt="" />{/if}</span>
					<span>
						<span class="seq">Image #{item.seq}</span>
						<span class="mono cost">{costLabel(item.costUsd)}</span>
					</span>
					<span class="visually-hidden">, show it in the refinement history</span>
				</button>
			{:else if m.result}
				<p class="meta">Its image is no longer in this session.</p>
			{:else if m.error}
				<p class="error-line">{m.error}</p>
			{/if}
		</li>
	{/each}
	{#if c.pending}
		<li class="message pending" {@attach revealed}>
			<p class="text">{c.pending.text}</p>
			{#if c.busy === 'generate'}<p class="meta"><Progress label="Generating" seconds={elapsed} /></p>{:else}<p class="meta">Not sent yet: choose another model or close the dialog.</p>{/if}
		</li>
	{/if}
	{#if c.messages.length === 0 && !c.pending}
		<li class="intro" {@attach revealed}>
			<p>Describe the image you want. It's sent word for word, with the references you tick below.</p>
			<p>After that, each message says what to change in the current image.</p>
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
