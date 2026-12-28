<script lang="ts">
	import type { Composer } from '#lib/client/composer.svelte.ts';
	import { CHEAP_CLEANUP_MODEL, CLEANUP_CHAIN, DEFAULT_CLEANUP_MODEL, PLAN_CHAIN } from '#lib/config.ts';
	import type { ChatMessageEntry, CleanupModelInfo, SessionItem } from '#lib/types.ts';
	import { getStudio } from '#lib/components/Studio/studio.svelte.ts';
	import MessageBox from './MessageBox.svelte';
	import MessageList from './MessageList.svelte';

	/**
	 * A session's prompts: its messages, oldest first, and a text box that is always there. Above the box are
	 * the recipes and references for the next message; under it, Clean up, Send, and the request's models and image size.
	 */
	interface Props {
		c: Composer;
		current: SessionItem | null;
		maxRefs: number;
		/** Seconds the running generation has taken. */
		elapsed: number;
		/** Shows a result image on the stage. */
		onview: (item: SessionItem) => void;
		/** Puts a message back to change and send again: its text in the box, or its marks on their image. */
		ontryagain: (m: ChatMessageEntry) => void;
		/** Shows the References board (desktop); the message box's references chip uses it. */
		onshowrefs?: () => void;
		/** What to show: the messages and the box (the rail), the messages alone (a phone sheet), or the box alone (the phone dock). */
		part?: 'all' | 'messages' | 'box';
		/** The box is docked at the foot of a phone's screen (see MessageBox). */
		docked?: boolean;
	}

	let { c, current, maxRefs, elapsed, onview, ontryagain, onshowrefs, part = 'all', docked = false }: Props = $props();

	let box = $state<{ showRetried: () => Promise<void> }>();
	/** Opens the message box on a message Try again put back in it. */
	export async function showRetried() {
		await box?.showRetried();
	}

	const studio = getStudio();
	const uid = $props.id();

	/** A loaded model list, plus chain models and the session's choice when the list lacks them. */
	function withChain(loaded: CleanupModelInfo[], chain: string[], chosen: string): CleanupModelInfo[] {
		const known = new Set(loaded.map((m) => m.id));
		const extra = [...chain, chosen]
			.filter((id, i, all) => id && !known.has(id) && all.indexOf(id) === i)
			.map((id) => ({ id, name: id, free: id.endsWith(':free'), pricing: { prompt: 0, completion: 0 }, vision: false, params: [] }));
		return [...loaded, ...extra];
	}

	/** Models Clean up can use. */
	const cleanupOptions = $derived(withChain(studio.cleanupModels, [DEFAULT_CLEANUP_MODEL, CHEAP_CLEANUP_MODEL, ...CLEANUP_CHAIN], c.session.cleanupModel ?? ''));
	/** Models Plan image can use. */
	const planOptions = $derived(withChain(studio.chatModels, PLAN_CHAIN, c.session.planModel ?? ''));
</script>

<section class="prompts" aria-labelledby="{uid}-h">
	<h2 id="{uid}-h" class="visually-hidden">Prompts</h2>
	{#if part !== 'box'}<MessageList {c} {elapsed} {cleanupOptions} {onview} {ontryagain} />{/if}
	{#if part !== 'messages'}<MessageBox bind:this={box} {c} {current} {elapsed} {maxRefs} {cleanupOptions} {planOptions} {onshowrefs} {docked} />{/if}
</section>

<style>
	.prompts {
		display: flex;
		flex-direction: column;
		gap: var(--s-3);
		min-height: 100%;
	}
</style>
