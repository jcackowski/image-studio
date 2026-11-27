<script lang="ts">
	import { onMount } from 'svelte';
	import Icon from '#lib/components/Icon.svelte';
	import { getStudio } from '#lib/components/Studio/studio.svelte.ts';
	import { plural } from '#lib/client/format.ts';
	import { routes, type View } from '#lib/client/routes.ts';
	import { bundled } from '#lib/client/whats-new.ts';
	import Tip from '#lib/components/Tip.svelte';
	import WhatsNewDialog from '#lib/components/WhatsNewDialog.svelte';
	import { HELP_LABEL, SETTINGS_LABEL } from '#lib/labels.ts';
	import NavItem from './NavItem.svelte';
	import WorkspaceList from './WorkspaceList.svelte';

	interface Props {
		view: View;
	}

	let { view }: Props = $props();

	const studio = getStudio();
	const uid = $props.id();

	const libraryCount = $derived(studio.cards.length);
	const trashCount = $derived(studio.trash.current.results + studio.trash.current.sessions.length);
	const allTrashCount = $derived(studio.trash.all.length + studio.trash.allSessions.length + studio.trash.recipes.length);
	const recipeCount = $derived(studio.recipes.length);

	let whatsNewOpen = $state(false);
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
		studio.menuOpener = openMenu;
		// The flyout only exists on phones; widening the window past the phone layout closes it.
		const phone = matchMedia('(max-width: 50rem)');
		const onChange = () => {
			if (!phone.matches) closeMenu();
		};
		phone.addEventListener('change', onChange);
		return () => {
			phone.removeEventListener('change', onChange);
			if (studio.menuOpener === openMenu) studio.menuOpener = null;
		};
	});
</script>

<!-- The app icon (static/icon.svg), drawn inline at sidebar size. -->
{#snippet mark()}
	<svg class="mark" viewBox="0 0 512 512" aria-hidden="true" focusable="false"><rect width="512" height="512" rx="112" fill="#1d5bf0" /><g transform="translate(96 96) scale(16)" fill="none" stroke="#fff" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="3" width="14" height="14" rx="2" /><path d="M3 13l4-4 3 3 2-2 5 5" /><circle cx="13" cy="7" r="1.3" /></g></svg>
{/snippet}

{#snippet contents()}
	<a class="brand" href={routes.library} onclick={chose}>
		{@render mark()}
		<span class="rail-hidden">AI Image Studio</span>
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

	<!-- Recipes, Usage and All trash span every workspace, so they are one group outside the workspace list. -->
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
		<Tip text={SETTINGS_LABEL}>
			<a class="foot-button" href={routes.settings} aria-current={view === 'settings' ? 'page' : undefined} onclick={chose}>
				<Icon name="gear" /><span class="visually-hidden">{SETTINGS_LABEL}</span>
			</a>
		</Tip>
		<Tip text={HELP_LABEL}>
			<a class="foot-button" href={routes.help} aria-current={view === 'help' ? 'page' : undefined} onclick={chose}>
				<Icon name="help" /><span class="visually-hidden">{HELP_LABEL}</span>
			</a>
		</Tip>
		<Tip text="What's new">
			<button
				class="foot-button"
				type="button"
				onclick={() => {
					chose();
					whatsNewOpen = true;
				}}
			>
				<Icon name="megaphone" /><span class="visually-hidden">What's new</span>
			</button>
		</Tip>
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

{#if whatsNewOpen}
	<WhatsNewDialog releases={bundled.releases} onclose={() => (whatsNewOpen = false)} />
{/if}

<style>
	.sidebar {
		display: grid;
		grid-template-rows: auto auto auto auto 1fr;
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
	/* Settings, Help and What's new: icon buttons that look like the navigation links above them. */
	.foot {
		align-self: end;
		display: flex;
		gap: var(--s-1);
	}
	.foot-button {
		display: grid;
		place-items: center;
		width: var(--target-main);
		height: var(--target-main);
		padding: 0;
		color: var(--text-2);
		background: transparent;
		border: 0;
		border-radius: var(--r-control);
		cursor: pointer;
	}
	.foot-button:hover {
		color: var(--text);
		background: var(--surface-2);
	}
	.foot-button[aria-current='page'] {
		color: var(--accent);
		background: var(--accent-soft);
	}

	/* Icon rail: the sidebar column (Studio.svelte) is icon-wide */
	@container sidebar (width < 10rem) {
		.sidebar {
			padding-inline: var(--s-2);
		}
		.brand {
			justify-content: center;
			padding: 0;
		}
		.foot {
			flex-direction: column;
			align-items: center;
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
			padding: var(--s-2) max(var(--gutter), env(safe-area-inset-right, 0px)) var(--s-2) max(var(--gutter), env(safe-area-inset-left, 0px));
			background: var(--bg);
			border-bottom: 1px solid var(--grid);
		}
		.menu-button,
		.close-button {
			display: grid;
			place-items: center;
			width: var(--target-main);
			height: var(--target-main);
			padding: 0;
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
		/* A view with its own phone bar (View's phoneHead, such as a session's) takes this bar's place. */
		:global(.shell:has(.phone-head)) .topbar {
			display: none;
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
