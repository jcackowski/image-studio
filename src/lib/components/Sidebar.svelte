<script lang="ts">
	import { onMount } from 'svelte';
	import Icon from './Icon.svelte';
	import type { Workspace } from '../types';

	type View = 'studio' | 'library' | 'trash' | 'usage' | 'alltrash';
	type Theme = 'system' | 'light' | 'dark';

	interface Props {
		view: View;
		libraryCount: number;
		trashCount: number;
		/** Trashed results across every workspace. */
		allTrashCount: number;
		/** Workspaces to list (not trashed), Default first. */
		workspaces: Workspace[];
		/** The id of the workspace Studio, Library and Trash act on. */
		current: string;
		/** True while the Library is loading or changing; switching, creating and renaming wait for it. */
		switchDisabled: boolean;
		/** Workspaces with a cleanup or generation running, and what it is ("generating", "cleaning up"). */
		working: Map<string, string>;
		onswitch: (id: string) => void;
		oncreate: () => void;
		onrename: () => void;
		/** Asks to delete the current workspace. For Default, the page explains why it can't be. */
		ondelete: () => void;
		/** Name of the connected library folder. */
		folderName: string;
		settingsDisabled: boolean;
		/** Opens the folder and key settings. */
		onsettings: () => void;
	}

	let {
		view,
		libraryCount,
		trashCount,
		allTrashCount,
		workspaces,
		current,
		switchDisabled,
		working,
		onswitch,
		oncreate,
		onrename,
		ondelete,
		folderName,
		settingsDisabled,
		onsettings
	}: Props = $props();

	/** One or two letters for a workspace's tile: the first letters of its first two words, or of its one word. */
	function initials(name: string): string {
		const words = name.trim().split(/\s+/);
		if (words.length > 1) return (words[0][0] + words[1][0]).toUpperCase();
		const s = [...words[0]].slice(0, 2).join('');
		return s.charAt(0).toUpperCase() + s.slice(1);
	}

	const busyNote = 'Wait for the Library to finish loading';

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
	</ul>

	<section class="workspaces" aria-labelledby={`ws-h-${where}`}>
		<h2 class="label-sm ws-heading" id={`ws-h-${where}`}>Workspaces</h2>
		<ul class="ws-list">
			{#each workspaces as w (w.id)}
				<li class="ws-row" class:current={w.id === current}>
					<button
						class="ws"
						type="button"
						aria-current={w.id === current ? 'true' : undefined}
						aria-label={working.has(w.id) ? `${w.name}, ${working.get(w.id)}` : undefined}
						disabled={switchDisabled && w.id !== current}
						title={switchDisabled && w.id !== current ? busyNote : working.has(w.id) ? `${w.name}, ${working.get(w.id)}` : w.name}
						onclick={() => {
							chose();
							if (w.id !== current) onswitch(w.id);
						}}
					>
						<span class="tile" aria-hidden="true">{initials(w.name)}{#if working.has(w.id)}<span class="working-dot"></span>{/if}</span><span class="label ws-name">{w.name}</span>
					</button>
					{#if w.id === current}
						<button class="ws-icon" type="button" disabled={switchDisabled} onclick={onrename} title={switchDisabled ? busyNote : `Rename ${w.name}`}>
							<Icon name="edit" size={16} /><span class="visually-hidden">Rename {w.name}</span>
						</button>
						<!-- Default stays focusable but unavailable, so its reason can be read and shown. -->
						<button
							class="ws-icon"
							type="button"
							disabled={switchDisabled}
							aria-disabled={w.id === 'default' ? 'true' : undefined}
							onclick={ondelete}
							title={w.id === 'default' ? "Default can't be deleted: there must always be one workspace" : `Delete ${w.name}`}
						>
							<Icon name="trash" size={16} /><span class="visually-hidden">{w.id === 'default' ? "Delete Default (unavailable: there must always be one workspace)" : `Delete ${w.name}`}</span>
						</button>
					{/if}
				</li>
			{/each}
			<li>
				<button class="ws new" type="button" disabled={switchDisabled} onclick={oncreate} title={switchDisabled ? busyNote : 'New workspace'}>
					<span class="tile plus" aria-hidden="true"><Icon name="plus" size={14} /></span><span class="label">New workspace…</span>
				</button>
			</li>
		</ul>
	</section>

	<ul class="nav">
		<li>
			<a href="#usage" aria-current={view === 'usage' ? 'page' : undefined} title="Usage" onclick={chose}>
				<Icon name="usage" /><span class="label">Usage</span>
			</a>
		</li>
		<li>
			<a href="#all-trash" aria-current={view === 'alltrash' ? 'page' : undefined} title="All trash" onclick={chose}>
				<Icon name="alltrash" /><span class="label">All trash</span>
				{#if allTrashCount}<span class="count mono" aria-label={`${allTrashCount} deleted in all workspaces`}>{allTrashCount}</span>{/if}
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
		grid-template-rows: auto auto auto auto 1fr;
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
	/* Workspaces: a tile and name per workspace; the current one is marked and has Rename. */
	.workspaces {
		display: grid;
		gap: var(--s-1);
		padding-block: var(--s-2);
		border-block: 1px solid var(--grid);
	}
	.ws-heading {
		margin: 0;
	}
	.ws-list {
		list-style: none;
		margin: 0;
		padding: 0;
		display: grid;
		gap: 2px;
	}
	.ws-row {
		display: flex;
		align-items: center;
		gap: 2px;
		border-radius: var(--r-control);
	}
	.ws-row.current {
		background: var(--accent-soft);
	}
	.ws {
		flex: 1;
		display: flex;
		align-items: center;
		gap: var(--s-3);
		min-width: 0;
		min-height: var(--target-main);
		padding: 0 var(--s-3);
		font: 500 var(--step-0) / 1.2 var(--font-ui);
		color: var(--text-2);
		text-align: left;
		background: transparent;
		border: 0;
		border-radius: var(--r-control);
		cursor: pointer;
	}
	.ws:hover:not(:disabled) {
		color: var(--text);
		background: var(--surface-2);
	}
	.ws[aria-current='true'] {
		color: var(--text);
	}
	.ws[aria-current='true']:hover {
		background: transparent;
	}
	.ws:disabled {
		cursor: not-allowed;
		opacity: 0.6;
	}
	.ws-name {
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
	}
	.tile {
		display: grid;
		place-items: center;
		flex: none;
		width: 22px;
		height: 22px;
		font-size: 0.6875rem;
		font-weight: 600;
		line-height: 1;
		color: var(--text-2);
		border: 1px solid var(--control);
		border-radius: 5px;
	}
	.ws[aria-current='true'] .tile {
		color: var(--accent-text);
		background: var(--accent);
		border-color: var(--accent);
	}
	/* A workspace with a cleanup or generation running. */
	.tile {
		position: relative;
	}
	.working-dot {
		position: absolute;
		top: -5px;
		right: -5px;
		width: 12px;
		height: 12px;
		background: var(--accent);
		border: 2px solid var(--bg);
		border-radius: 50%;
		animation: working 1.2s ease-in-out infinite alternate;
	}
	@keyframes working {
		to {
			opacity: 0.35;
		}
	}
	@media (prefers-reduced-motion: reduce) {
		.working-dot {
			animation: none;
		}
	}
	.tile.plus {
		border-style: dashed;
	}
	.ws-icon {
		display: grid;
		place-items: center;
		flex: none;
		width: var(--target-main);
		height: var(--target-main);
		color: var(--text-2);
		background: transparent;
		border: 0;
		border-radius: var(--r-control);
		cursor: pointer;
	}
	.ws-icon:hover:not(:disabled) {
		color: var(--text);
		background: var(--surface-2);
	}
	.ws-icon[aria-disabled='true'] {
		opacity: 0.5;
		cursor: not-allowed;
	}
	.ws-icon:disabled {
		cursor: not-allowed;
		opacity: 0.6;
	}
	.foot {
		align-self: end;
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
		/* "Workspaces" doesn't fit the rail; the divider lines mark the section and screen readers still get the heading. */
		.ws-heading {
			position: absolute;
			width: 1px;
			height: 1px;
			overflow: hidden;
			clip: rect(0 0 0 0);
			white-space: nowrap;
		}
		.ws-row {
			flex-direction: column;
		}
		.ws {
			justify-content: center;
			width: 100%;
			padding: 0;
		}
		.tile {
			width: 30px;
			height: 30px;
			font-size: var(--step--1);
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
