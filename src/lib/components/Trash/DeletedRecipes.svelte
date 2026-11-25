<script lang="ts">
	import { formatDateTime, plural } from '#lib/client/format.ts';
	import type { Recipe } from '#lib/types.ts';

	/** Deleted recipes, each with Restore recipe and Delete forever. Listed in All trash, since recipes belong to no workspace. */
	interface Props {
		recipes: Recipe[];
		busy: boolean;
		onrestore: (r: Recipe) => void;
		ondeleteforever: (r: Recipe) => void;
	}

	let { recipes, busy, onrestore, ondeleteforever }: Props = $props();

	const uid = $props.id();
</script>

<section class="panel" aria-labelledby="{uid}-h">
	<h2 id="{uid}-h" class="panel-title">Deleted recipes</h2>
	<ul class="gone-list">
		{#each recipes as r (r.id)}
			<li>
				<p>
					<strong>{r.name}</strong>
					<span class="hint">Deleted {formatDateTime(r.trashedAt!)}, version {r.version}, {plural(r.references.length, 'reference')}</span>
				</p>
				<div class="row">
					<button class="btn small accent" type="button" disabled={busy} onclick={() => onrestore(r)}>Restore recipe<span class="visually-hidden"> {r.name}</span></button>
					<button class="btn small danger" type="button" disabled={busy} onclick={() => ondeleteforever(r)}>Delete forever<span class="visually-hidden"> {r.name}</span></button>
				</div>
			</li>
		{/each}
	</ul>
</section>
