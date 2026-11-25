<script lang="ts">
	import { onMount } from 'svelte';
	import Icon from '#lib/components/Icon.svelte';
	import { getStudio } from '#lib/components/Studio/studio.svelte.ts';
	import { plural } from '#lib/client/format.ts';
	import { routes, type View } from '#lib/client/routes.ts';
	import { readTheme } from '#lib/client/theme.ts';
	import { SETTINGS_LABEL } from '#lib/labels.ts';
	import NavItem from './NavItem.svelte';
	import ThemeSwitch from './ThemeSwitch.svelte';
	import WorkspaceList from './WorkspaceList.svelte';

	interface Props {
		view: View;
		/** Opens Settings: the library folder and OpenRouter key. */
		onsettings: () => void;
	}

	let { view, onsettings }: Props = $props();

	const studio = getStudio();
	const uid = $props.id();

	const libraryCount = $derived(studio.cards.length);
	const trashCount = $derived(studio.trash.current.results + studio.trash.current.sessions.length);
	const allTrashCount = $derived(studio.trash.all.length + studio.trash.allSessions.length + studio.trash.recipes.length);
	const recipeCount = $derived(studio.recipes.length);

	let theme = $state(readTheme());
	let menu = $state<HTMLDialogElement>();
	let menuOpen = $state(false);

	function openMenu() {
		menu?.showModal();
		menuOpen = true;
	}

	function closeMenu() {
		menu?.close();
	}

	/** Choosing an item in the flyout closes it. Does nothing for the desktop sidebar. */
	function chose() {
		if (menu?.open) closeMenu();
	}

	onMount(() => {
		// The flyout only exists on phones; widening the window past the phone layout closes it.
		const phone = matchMedia('(max-width: 50rem)');
		const onChange = () => {
			if (!phone.matches) closeMenu();
		};
		phone.addEventListener('change', onChange);
		return () => phone.removeEventListener('change', onChange);
	});
</script>

<!-- The app icon (static/icon.svg), drawn inline at sidebar size. -->
{#snippet mark()}
	<svg class="mark" viewBox="0 0 512 512" aria-hidden="true" focusable="false"><rect width="512" height="512" rx="112" fill="#1d5bf0" /><g transform="translate(96 96) scale(16)" fill="none" stroke="#fff" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="3" width="14" height="14" rx="2" /><path d="M3 13l4-4 3 3 2-2 5 5" /><circle cx="13" cy="7" r="1.3" /></g></svg>
{/snippet}

{#snippet contents()}
	<a class="brand" href={routes.library} onclick={chose}>
		{@render mark()}
		<span class="label">AI Image Studio</span>
	</a>

	<ul class="nav">
		<NavItem
			href={routes.library}
			icon="library"
			label="Library"
			current={view === 'library' ? 'page' : view === 'session' ? 'true' : undefined}
			count={libraryCount}
			countLabel={plural(libraryCount, 'session')}
			showZero
			onclick={chose}
		/>
		<NavItem
			href={routes.trash}
			icon="trash"
			label="Trash"
			current={view === 'trash' ? 'page' : undefined}
			count={trashCount}
			countLabel={plural(trashCount, 'deleted item')}
			onclick={chose}
		/>
	</ul>

	<WorkspaceList onchose={chose} global={view === 'usage' || view === 'alltrash' || view === 'recipes'} />

	<!-- Recipes belong to no workspace, so they have their own group outside the workspace list. -->
	<ul class="nav">
		<NavItem
			href={routes.recipes}
			icon="recipe"
			label="Recipes"
			current={view === 'recipes' ? 'page' : undefined}
			count={recipeCount}
			countLabel={plural(recipeCount, 'recipe')}
			showZero
			onclick={chose}
		/>
	</ul>

	<ul class="nav">
		<NavItem href={routes.usage} icon="usage" label="Usage" current={view === 'usage' ? 'page' : undefined} onclick={chose} />
		<NavItem
			href={routes.allTrash}
			icon="alltrash"
			label="All trash"
			current={view === 'alltrash' ? 'page' : undefined}
			count={allTrashCount}
			countLabel={`${plural(allTrashCount, 'deleted item')} in all workspaces`}
			onclick={chose}
		/>
	</ul>

	<div class="foot">
		<ThemeSwitch bind:theme />
		<button
			class="folder"
			type="button"
			disabled={studio.anyTaskRunning || studio.libBusy}
			onclick={() => {
				chose();
				onsettings();
			}}
			title={`Library folder: ${studio.folderName}`}
		>
			<Icon name="gear" /><span class="label">{SETTINGS_LABEL}</span>
		</button>
	</div>
{/snippet}

<nav class="sidebar" aria-label="Main">
	{@render contents()}
</nav>

<!-- Phone: a top bar with a Menu button that opens the same sidebar as a flyout. -->
<div class="topbar">
	<button class="menu-button" type="button" aria-expanded={menuOpen} aria-controls={`${uid}-flyout`} onclick={openMenu}>
		<Icon name="menu" /><span class="visually-hidden">Menu</span>
	</button>
	<a class="brand" href={routes.library}>
		{@render mark()}
		<span>AI Image Studio</span>
	</a>
</div>

<dialog
	bind:this={menu}
	id={`${uid}-flyout`}
	class="flyout"
	aria-label="Menu"
	onclose={() => (menuOpen = false)}
	onclick={(e) => {
		// A click on the backdrop lands on the dialog itself.
		if (e.target === menu) closeMenu();
	}}
>
	<nav class="sidebar" aria-label="Main">
		{@render contents()}
	</nav>
	<button class="close-button" type="button" onclick={closeMenu}>
		<Icon name="close" /><span class="visually-hidden">Close menu</span>
	</button>
</dialog>

<style>
	.sidebar {
		display: grid;
		grid-template-rows: auto auto auto auto auto 1fr;
		/* minmax(0, …) keeps a long workspace name from widening the column; the name truncates instead. */
		grid-template-columns: minmax(0, 1fr);
		gap: var(--s-4);
		height: 100%;
		padding: var(--s-4) var(--s-3);
		background: var(--bg);
	}
	.brand {
		display: flex;
		align-items: center;
		gap: var(--s-2);
		min-height: var(--target-main);
		padding: 0 var(--s-2);
		color: var(--text);
		font-weight: 600;
		font-size: var(--step-1);
		text-decoration: none;
		letter-spacing: -0.01em;
		border-radius: var(--r-control);
	}
	.mark {
		width: 22px;
		height: 22px;
		flex: none;
	}
	.nav {
		list-style: none;
		margin: 0;
		padding: 0;
		display: grid;
		gap: 2px;
		align-content: start;
	}
	.foot {
		align-self: end;
		display: grid;
		gap: var(--s-3);
	}
	.folder {
		display: flex;
		align-items: center;
		gap: var(--s-3);
		min-height: var(--target-main);
		padding: 0 var(--s-3);
		font: 500 var(--step-0) / 1 var(--font-ui);
		color: var(--text-2);
		background: transparent;
		border: 1px solid var(--grid);
		border-radius: var(--r-control);
		cursor: pointer;
	}
	.folder:hover:not(:disabled) {
		color: var(--text);
		background: var(--surface-2);
	}
	.folder:disabled {
		opacity: 0.5;
		cursor: not-allowed;
	}

	/* Icon rail between phone and wide desktop */
	@media (min-width: 50.01rem) and (max-width: 75rem) {
		.label {
			position: absolute;
			width: 1px;
			height: 1px;
			overflow: hidden;
			clip: rect(0 0 0 0);
			white-space: nowrap;
		}
		.sidebar {
			padding-inline: var(--s-2);
		}
		.brand,
		.folder {
			justify-content: center;
			padding: 0;
		}
	}

	/* Phone: a top bar with a Menu button; the sidebar opens from it as a flyout. */
	.topbar,
	.flyout {
		display: none;
	}
	@media (max-width: 50rem) {
		.sidebar {
			display: none;
		}
		.topbar {
			display: flex;
			align-items: center;
			gap: var(--s-2);
			padding: var(--s-2) max(var(--s-3), env(safe-area-inset-right, 0px)) var(--s-2) max(var(--s-3), env(safe-area-inset-left, 0px));
			background: var(--bg);
			border-bottom: 1px solid var(--grid);
		}
		.menu-button,
		.close-button {
			display: grid;
			place-items: center;
			width: var(--target-main);
			height: var(--target-main);
			flex: none;
			color: var(--text);
			background: transparent;
			border: 1px solid var(--grid);
			border-radius: var(--r-control);
			cursor: pointer;
		}
		.menu-button:hover,
		.close-button:hover {
			background: var(--surface-2);
		}
		.topbar .brand {
			padding: 0 var(--s-1);
			min-width: 0;
		}
		.flyout[open] {
			display: block;
			position: fixed;
			inset: 0 auto 0 0;
			width: min(18rem, calc(100vw - var(--target-main) - var(--s-4)));
			max-width: none;
			height: 100dvh;
			max-height: none;
			margin: 0;
			padding: 0;
			color: var(--text);
			background: var(--bg);
			border: 0;
			border-right: 1px solid var(--grid);
			overflow-y: auto;
			overscroll-behavior: contain;
			animation: slide-in 180ms ease-out;
		}
		.flyout::backdrop {
			background: var(--backdrop);
		}
		.flyout .sidebar {
			display: grid;
			min-height: 100%;
			padding-top: var(--s-3);
			padding-left: max(var(--s-3), env(safe-area-inset-left, 0px));
		}
		/* The brand row leaves room on its right for the Close button. */
		.flyout .brand {
			margin-right: calc(var(--target-main) + var(--s-2));
		}
		.close-button {
			position: absolute;
			top: var(--s-3);
			right: var(--s-3);
		}
	}
	@keyframes slide-in {
		from {
			transform: translateX(-100%);
		}
	}
	@media (prefers-reduced-motion: reduce) {
		.flyout[open] {
			animation: none;
		}
	}
</style>
