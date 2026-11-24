<script lang="ts">
	import { formatDateTime, plural } from '#lib/client/format.ts';
	import type { TrashedSession } from '#lib/types.ts';

	/** Deleted sessions, each with Restore session and Delete forever. */
	interface Props {
		sessions: TrashedSession[];
		/** In All trash: say which workspace each session is in. */
		showWorkspace: boolean;
		busy: boolean;
		onrestore: (t: TrashedSession) => void;
		ondeleteforever: (t: TrashedSession) => void;
	}

	let { sessions, showWorkspace, busy, onrestore, ondeleteforever }: Props = $props();

	const uid = $props.id();
</script>

<section class="panel" aria-labelledby="{uid}-h">
	<h2 id="{uid}-h" class="panel-title">Deleted sessions</h2>
	<ul class="gone-list">
		{#each sessions as t (t.session.id)}
			{@const name = t.session.title || 'Untitled session'}
			<li>
				<p>
					<strong>{name}</strong>
					<span class="hint">{showWorkspace ? `${t.workspaceName}, deleted` : 'Deleted'} {formatDateTime(t.session.trashedAt!)}, {plural(t.images, 'image')}</span>
				</p>
				<div class="row">
					<button class="btn small accent" type="button" disabled={busy} onclick={() => onrestore(t)}>Restore session<span class="visually-hidden"> {name}</span></button>
					<button class="btn small danger" type="button" disabled={busy} onclick={() => ondeleteforever(t)}>Delete forever<span class="visually-hidden"> {name}</span></button>
				</div>
			</li>
		{/each}
	</ul>
</section>
