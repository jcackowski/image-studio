<script lang="ts">
	import { plural } from '#lib/client/format.ts';
	import type { UnreadableFile } from '#lib/data/api.ts';

	/**
	 * Files the app can't read, each with why, what goes with it, and Move to broken/. Listed in All trash, since a
	 * file can belong to any workspace or to none.
	 */
	interface Props {
		files: UnreadableFile[];
		/** The folder moved files go into, inside the library folder. */
		dir: string;
		busy: boolean;
		onmove: (f: UnreadableFile) => void;
	}

	let { files, dir, busy, onmove }: Props = $props();

	const uid = $props.id();

	const KIND = { session: 'Session', recipe: 'Recipe', workspace: 'Workspace' } as const;

	/** What moves along with the file. */
	function withIt(f: UnreadableFile): string {
		if (f.kind === 'workspace') return `Its sessions and ${plural(f.images, 'image')} move with it.`;
		if (f.kind === 'session') return f.images ? `Its ${plural(f.images, 'image')} move with it.` : 'It has no images.';
		return 'Sessions that used it keep their copy.';
	}
</script>

<section class="panel" aria-labelledby="{uid}-h">
	<h2 id="{uid}-h" class="panel-title">Unreadable files</h2>
	<p class="hint intro">
		These files are damaged, were written by another version of the app, or come from before a change to what they hold, so they are left out. Move to {dir}/ puts
		a file (and what goes with it) in a dated folder under {dir}/ in your library folder, where you can look at it or put it back by hand.
	</p>
	<ul class="gone-list">
		{#each files as f (f.path)}
			<li>
				<p>
					<span><strong>{KIND[f.kind]}</strong> <span class="mono path">{f.path}</span></span>
					<span class="hint">Problem: {f.reason}. {withIt(f)}</span>
				</p>
				<div class="row">
					<button class="btn small" type="button" disabled={busy} onclick={() => onmove(f)}>Move to {dir}/<span class="visually-hidden"> {f.path}</span></button>
				</div>
			</li>
		{/each}
	</ul>
</section>

<style>
	.intro {
		margin: 0 0 var(--s-2);
	}
	.path {
		font-size: var(--step--1);
		overflow-wrap: anywhere;
	}
</style>
