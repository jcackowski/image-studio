<script lang="ts">
	import type { Snippet } from 'svelte';
	import { routes } from '#lib/client/routes.ts';
	import { getStudio } from './studio.svelte.ts';

	/**
	 * A view's main region: its heading, with the workspace before it when the view belongs to one, the view's
	 * actions at the right, then its content. Focus moves here after each navigation.
	 */
	interface Props {
		heading: string;
		/** How the workspace's name shows before the heading: a link back to its Library, plain text, or not at all. */
		crumb?: 'link' | 'text' | 'none';
		/** Buttons at the right of the heading, such as Rename and Delete. */
		actions?: Snippet;
		children: Snippet;
	}

	let { heading, crumb = 'none', actions, children }: Props = $props();

	const studio = getStudio();
	const uid = $props.id();
	const headingId = `${uid}-h`;
</script>

<main id="main" class="main" tabindex="-1" aria-labelledby={headingId}>
	<header class="view-head">
		<div class="view-head-grid">
			<h1 id={headingId}>
				{#if crumb === 'link'}<a class="ws-crumb" href={routes.library}>{studio.currentWorkspace.name}<span class="visually-hidden"> Library</span></a><span class="ws-crumb sep" aria-hidden="true">/</span>{:else if crumb === 'text'}<span class="ws-crumb">{studio.currentWorkspace.name}<span aria-hidden="true">&nbsp;/</span><span class="visually-hidden"> workspace, </span></span>{/if}{heading}
			</h1>
			{#if actions}
				<div class="head-actions">{@render actions()}</div>
			{/if}
		</div>
	</header>
	{@render children()}
</main>

<style>
	.main:focus {
		outline: none;
	}
	.main:focus-visible {
		outline: var(--focus-ring);
		outline-offset: -2px;
	}
	@media (max-width: 50rem) {
		.main {
			background: var(--surface);
		}
	}

	/*
	 * Heading, then the view's actions pinned to the right.
	 * When the heading bar is narrow, the buttons get their own row under the heading.
	 */
	.view-head {
		container-type: inline-size;
		padding: var(--s-3) var(--s-5);
		border-bottom: 1px solid var(--grid);
	}
	.view-head-grid {
		display: grid;
		grid-template-columns: minmax(0, 1fr) auto;
		grid-template-areas: 'title actions';
		align-items: center;
		gap: var(--s-4);
		min-height: calc(3.5rem - 2 * var(--s-3));
	}
	h1 {
		grid-area: title;
		align-self: start;
		min-width: 0;
		overflow-wrap: anywhere;
		font-size: var(--step-1);
		font-weight: 600;
		letter-spacing: -0.01em;
	}
	/* Level with the heading's first line, however many lines a long name wraps to. */
	.head-actions {
		grid-area: actions;
		align-self: start;
		display: flex;
		align-items: center;
		gap: 2px;
		font-size: var(--step-1);
		margin-top: calc((1lh - var(--target-main)) / 2);
	}
	@container (max-width: 30rem) {
		.view-head-grid {
			grid-template-columns: minmax(0, 1fr);
			grid-template-areas:
				'title'
				'actions';
			row-gap: 0;
		}
		/* The first icon lines up with the heading text. */
		.head-actions {
			margin: var(--s-1) 0 0 calc((16px - var(--target-main)) / 2);
		}
	}
	.ws-crumb {
		margin-right: 0.3em;
		color: var(--text-2);
		font-weight: 500;
	}
	a.ws-crumb {
		text-decoration: underline;
		text-decoration-color: var(--control);
		text-underline-offset: 0.2em;
	}
	a.ws-crumb:hover {
		color: var(--text);
		text-decoration-color: currentColor;
	}
	a.ws-crumb:focus-visible {
		outline: var(--focus-ring);
		outline-offset: 2px;
		border-radius: 2px;
	}
</style>
