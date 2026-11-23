<script lang="ts">
	import { onMount } from 'svelte';
	import Icon from './Icon.svelte';

	type View = 'studio' | 'library' | 'trash' | 'usage';
	type Theme = 'system' | 'light' | 'dark';

	interface Props {
		view: View;
		libraryCount: number;
		trashCount: number;
		/** Name of the connected library folder. */
		folderName: string;
		settingsDisabled: boolean;
		/** Opens the folder and key settings. */
		onsettings: () => void;
	}

	let { view, libraryCount, trashCount, folderName, settingsDisabled, onsettings }: Props = $props();

	let theme = $state<Theme>('system');
	let menu = $state<HTMLDialogElement>();
	let menuButton = $state<HTMLButtonElement>();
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

	const THEMES: { value: Theme; label: string }[] = [
		{ value: 'system', label: 'System' },
		{ value: 'light', label: 'Light' },
		{ value: 'dark', label: 'Dark' }
	];

	onMount(() => {
		const pinned = document.documentElement.dataset.theme;
		theme = pinned === 'light' || pinned === 'dark' ? pinned : 'system';
		// The flyout only exists on phones; widening the window past the phone layout closes it.
		const phone = matchMedia('(max-width: 50rem)');
		const onChange = () => {
			if (!phone.matches) closeMenu();
		};
		phone.addEventListener('change', onChange);
		return () => phone.removeEventListener('change', onChange);
	});

	function setTheme(next: Theme) {
		theme = next;
		const root = document.documentElement;
		if (next === 'system') delete root.dataset.theme;
		else root.dataset.theme = next;
		try {
			if (next === 'system') localStorage.removeItem('theme');
			else localStorage.setItem('theme', next);
		} catch {
			// Storage can be unavailable; the theme still applies for this visit.
		}
	}
</script>

{#snippet contents(where: 'side' | 'menu')}
	<a class="brand" href="#studio" onclick={chose}>
		<span class="mark" aria-hidden="true"></span>
		<span class="label">AI Image Studio</span>
	</a>

	<ul class="nav">
		<li>
			<a href="#studio" aria-current={view === 'studio' ? 'page' : undefined} title="Studio" onclick={chose}>
				<Icon name="studio" /><span class="label">Studio</span>
			</a>
		</li>
		<li>
			<a href="#library" aria-current={view === 'library' ? 'page' : undefined} title="Library" onclick={chose}>
				<Icon name="library" /><span class="label">Library</span>
				<span class="count mono" aria-label={`${libraryCount} saved`}>{libraryCount}</span>
			</a>
		</li>
		<li>
			<a href="#trash" aria-current={view === 'trash' ? 'page' : undefined} title="Trash" onclick={chose}>
				<Icon name="trash" /><span class="label">Trash</span>
				{#if trashCount}<span class="count mono" aria-label={`${trashCount} deleted`}>{trashCount}</span>{/if}
			</a>
		</li>
		<li>
			<a href="#usage" aria-current={view === 'usage' ? 'page' : undefined} title="Usage" onclick={chose}>
				<Icon name="usage" /><span class="label">Usage</span>
			</a>
		</li>
	</ul>

	<div class="foot">
		<fieldset class="theme">
			<legend class="label-sm">Theme</legend>
			<div class="seg">
				{#each THEMES as t (t.value)}
					<label class="seg-item" title={t.label}>
						<!-- Each copy of the sidebar has its own group name, so the two sets of radios don't merge. -->
						<input type="radio" name={`theme-${where}`} value={t.value} checked={theme === t.value} onchange={() => setTheme(t.value)} />
						<Icon name={t.value} size={16} /><span class="label">{t.label}</span>
					</label>
				{/each}
			</div>
		</fieldset>
		<button
			class="folder"
			type="button"
			disabled={settingsDisabled}
			onclick={() => {
				chose();
				onsettings();
			}}
			title={`Library folder: ${folderName}`}
		>
			<Icon name="folder" /><span class="label">Folder and key</span>
		</button>
	</div>
{/snippet}

<nav class="sidebar" aria-label="Main">
	{@render contents('side')}
</nav>

<!-- Phone: a top bar with a Menu button that opens the same sidebar as a flyout. -->
<div class="topbar">
	<button
		bind:this={menuButton}
		class="menu-button"
		type="button"
		aria-expanded={menuOpen}
		aria-controls="menu-flyout"
		onclick={openMenu}
	>
		<Icon name="menu" /><span class="visually-hidden">Menu</span>
	</button>
	<a class="brand" href="#studio">
		<span class="mark" aria-hidden="true"></span>
		<span>AI Image Studio</span>
	</a>
</div>

<dialog
	bind:this={menu}
	id="menu-flyout"
	class="flyout"
	aria-label="Menu"
	onclose={() => (menuOpen = false)}
	onclick={(e) => {
		// A click on the backdrop lands on the dialog itself.
		if (e.target === menu) closeMenu();
	}}
>
	<nav class="sidebar" aria-label="Main">
		{@render contents('menu')}
	</nav>
	<button class="close-button" type="button" onclick={closeMenu}>
		<Icon name="close" /><span class="visually-hidden">Close menu</span>
	</button>
</dialog>

<style>
	.sidebar {
		display: grid;
		grid-template-rows: auto 1fr auto;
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
		border-radius: 5px;
		background:
			linear-gradient(var(--accent), var(--accent)) 0 0 / 10px 10px no-repeat,
			linear-gradient(var(--accent), var(--accent)) 12px 12px / 10px 10px no-repeat,
			linear-gradient(var(--control), var(--control)) 12px 0 / 10px 10px no-repeat,
			linear-gradient(var(--control), var(--control)) 0 12px / 10px 10px no-repeat;
	}
	.nav {
		list-style: none;
		margin: 0;
		padding: 0;
		display: grid;
		gap: 2px;
		align-content: start;
	}
	.nav a {
		display: flex;
		align-items: center;
		gap: var(--s-3);
		min-height: var(--target-main);
		padding: 0 var(--s-3);
		color: var(--text-2);
		font-weight: 500;
		text-decoration: none;
		border-radius: var(--r-control);
	}
	.nav a:hover {
		color: var(--text);
		background: var(--surface-2);
	}
	.nav a[aria-current='page'] {
		color: var(--text);
		background: var(--accent-soft);
	}
	.nav a[aria-current='page'] :global(svg) {
		color: var(--accent);
	}
	.count {
		margin-left: auto;
		font-size: var(--step--2);
		color: var(--text-2);
	}
	.foot {
		display: grid;
		gap: var(--s-3);
	}
	.theme {
		border: 0;
		margin: 0;
		padding: 0;
		min-width: 0;
	}
	.label-sm {
		padding: 0 var(--s-2);
		margin-bottom: var(--s-1);
		font-size: var(--step--2);
		font-weight: 500;
		color: var(--text-2);
	}
	.seg {
		display: grid;
		grid-template-columns: repeat(3, minmax(0, 1fr));
		gap: 2px;
		padding: 2px;
		border: 1px solid var(--control);
		border-radius: var(--r-control);
	}
	.seg-item {
		position: relative;
		display: flex;
		align-items: center;
		justify-content: center;
		gap: var(--s-1);
		min-height: 32px;
		font-size: var(--step--2);
		font-weight: 500;
		color: var(--text-2);
		border-radius: 4px;
		cursor: pointer;
	}
	.seg-item input {
		position: absolute;
		inset: 0;
		opacity: 0;
		margin: 0;
		cursor: pointer;
	}
	.seg-item:has(input:checked) {
		color: var(--text);
		background: var(--surface-2);
	}
	.seg-item:has(input:focus-visible) {
		outline: var(--focus-ring);
		outline-offset: 1px;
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
		.label,
		.count {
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
		.nav a,
		.folder {
			justify-content: center;
			padding: 0;
		}
		.seg {
			grid-template-columns: minmax(0, 1fr);
		}
		.label-sm {
			text-align: center;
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
			background: rgb(0 0 0 / 0.45);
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
