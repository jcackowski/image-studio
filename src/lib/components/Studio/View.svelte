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
		/** Text under the heading, shortened to a few lines; nothing shows when it is empty. */
		description?: string;
		/**
		 * On phones, a bar of the view's own in place of the app's top bar and this heading (which stays for screen
		 * readers): a session's back arrow, title menu and main menu.
		 */
		phoneHead?: Snippet;
		/** On phones, the content fills the rest of the screen as a column (a session's image above its dock). */
		fill?: boolean;
		children: Snippet;
	}

	let { heading, crumb = 'none', actions, description = '', phoneHead, fill = false, children }: Props = $props();

	const studio = getStudio();
	const uid = $props.id();
	const headingId = `${uid}-h`;
</script>

<main id="main" class={['main', { fill }]} tabindex="-1" aria-labelledby={headingId}>
	{#if phoneHead}
		<div class="phone-head">{@render phoneHead()}</div>
		<!-- Screen readers get the description from the hidden heading below. -->
		{#if description.trim()}<p class="phone-description" aria-hidden="true">{description.trim()}</p>{/if}
	{/if}
	<header class={['view-head', { 'phone-hidden': !!phoneHead }]}>
		<div class="view-head-grid">
			<h1 id={headingId}>
				{#if crumb === 'link'}<a class="ws-crumb" href={routes.library}>{studio.currentWorkspace.name}<span class="visually-hidden"> Library</span></a><span class="ws-crumb sep" aria-hidden="true">/</span>{:else if crumb === 'text'}<span class="ws-crumb">{studio.currentWorkspace.name}<span aria-hidden="true">&nbsp;/</span><span class="visually-hidden"> workspace, </span></span>{/if}{heading}
			</h1>
			{#if actions}
				<div class="head-actions">{@render actions()}</div>
			{/if}
			{#if description.trim()}
				<p class="view-description">{description.trim()}</p>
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
	.phone-head,
	.phone-description {
		display: none;
	}
	@media (max-width: 50rem) {
		.main {
			background: var(--surface);
		}
		.main.fill {
			display: flex;
			flex-direction: column;
			flex: 1;
			min-height: 0;
		}
		/* The view's own bar, where the app's top bar was; it stays at the top as the page scrolls. */
		.phone-head {
			position: sticky;
			top: 0;
			z-index: 5;
			display: flex;
			align-items: center;
			gap: var(--s-2);
			padding: var(--s-2) max(var(--s-3), env(safe-area-inset-right, 0px)) var(--s-2) max(var(--s-3), env(safe-area-inset-left, 0px));
			background: var(--bg);
			border-bottom: 1px solid var(--grid);
		}
		/* A title that starts the bar (no back button before it) lines its text up with the content below. */
		.phone-head > :global(.bar-title:first-child) {
			margin-inline-start: calc(var(--s-5) - var(--s-3) - var(--s-2));
		}
		/* The view's description under its bar, on one line. */
		.phone-description {
			display: block;
			margin: 0;
			padding: var(--s-2) max(var(--s-5), env(safe-area-inset-right, 0px)) var(--s-2) max(var(--s-5), env(safe-area-inset-left, 0px));
			color: var(--text-2);
			font-size: var(--step--1);
			overflow: hidden;
			text-overflow: ellipsis;
			white-space: nowrap;
			border-bottom: 1px solid var(--grid);
		}
		/* Still the main region's name for screen readers, but out of sight. */
		.view-head.phone-hidden {
			position: absolute;
			width: 1px;
			height: 1px;
			padding: 0;
			overflow: hidden;
			clip-path: inset(50%);
			white-space: nowrap;
			border: 0;
		}
	}

	/*
	 * Heading, then the view's actions pinned to the right.
	 * When the heading bar is narrow, the buttons get their own row under the heading.
	 */
	/* Named so the heading's buttons (HeadButton.svelte) can show their words when it is wide. */
	.view-head {
		container: view-head / inline-size;
		padding: var(--s-3) var(--s-5);
		border-bottom: 1px solid var(--grid);
	}
	.view-head-grid {
		display: grid;
		grid-template-columns: minmax(0, 1fr) auto;
		grid-template-areas:
			'title actions'
			'description description';
		align-items: center;
		gap: 0 var(--s-4);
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
				'description'
				'actions';
			row-gap: 0;
		}
		/* The first icon lines up with the heading text. */
		.head-actions {
			margin: var(--s-1) 0 0 calc((16px - var(--target-main)) / 2);
		}
	}
	/* The workspace's own words, run together and kept to three lines so the view's content stays near the top. */
	.view-description {
		grid-area: description;
		margin: var(--s-1) 0 0;
		max-width: 70ch;
		color: var(--text-2);
		font-size: var(--step--1);
		overflow-wrap: anywhere;
		display: -webkit-box;
		-webkit-box-orient: vertical;
		-webkit-line-clamp: 3;
		line-clamp: 3;
		overflow: hidden;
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
