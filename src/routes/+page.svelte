<script lang="ts">
	import { onMount, tick } from 'svelte';
	import { getJson, postJson, formatUsd } from '#lib/client/api.ts';
	import { isImageFile, makePreview } from '#lib/client/images.ts';
	import LightTable from '#lib/components/LightTable.svelte';
	import Ticket from '#lib/components/Ticket.svelte';
	import ContactSheet from '#lib/components/ContactSheet.svelte';
	import FallbackDialog from '#lib/components/FallbackDialog.svelte';
	import type {
		Attempt,
		CleanupResult,
		ClientRef,
		Draft,
		DraftReference,
		FallbackOption,
		GenerateResult,
		LibraryItem,
		ModelInfo,
		Preview,
		RefInfo
	} from '#lib/types.ts';
	import type { PageProps } from './$types';

	let { data }: PageProps = $props();

	type Busy = '' | 'loading' | 'upload' | 'cleanup' | 'preview' | 'generate' | 'stopping';

	let models = $state<ModelInfo[]>([]);
	let chain = $state<string[]>([]);
	let target = $state('');
	let refs = $state<ClientRef[]>([]);
	let idea = $state('');
	let aspect = $state('');
	let resolution = $state('');
	let draft = $state<Draft | null>(null);
	let cleanupModel = $state<string | null>(null);
	let override = $state<string | null>(null);
	let preview = $state<Preview | null>(null);
	let items = $state<LibraryItem[]>([]);
	let sourceFiles = $state<string[]>([]);
	let busy = $state<Busy>('loading');
	let status = $state('');
	let error = $state('');
	let cleanupFailure = $state<{ message: string; attempts: Attempt[] } | null>(null);
	let fallback = $state<{ options: FallbackOption[]; failures: string[] } | null>(null);
	let stopped = $state(false);
	let confirmStop = $state(false);
	let sendButton = $state<HTMLButtonElement>();
	let stopButton = $state<HTMLButtonElement>();
	let stopDialog = $state<HTMLDialogElement>();
	let ideaArea = $state<HTMLTextAreaElement>();

	const model = $derived(models.find((m) => m.id === target));
	const maxRefs = $derived(model?.supported_parameters.input_references?.type === 'range' ? model.supported_parameters.input_references.max : 0);
	const aspectValues = $derived(enumValues('aspect_ratio'));
	const resolutionValues = $derived(enumValues('resolution'));
	const roles = $derived(new Map<string, DraftReference>((draft?.references ?? []).map((r) => [r.id, r])));
	const isBusy = $derived(busy !== '');

	function enumValues(name: string): string[] {
		const spec = model?.supported_parameters[name];
		return spec?.type === 'enum' ? spec.values.map(String) : [];
	}

	function fail(message: string) {
		error = message;
		status = '';
	}

	onMount(async () => {
		try {
			const [m, lib] = await Promise.all([
				getJson<{ models: ModelInfo[]; chain: string[] }>('/api/models'),
				getJson<{ items: LibraryItem[] }>('/api/library')
			]);
			models = [...m.models].sort((a, b) => a.name.localeCompare(b.name));
			chain = m.chain;
			target = m.chain[0];
			items = lib.items;
		} catch (e) {
			fail((e as Error).message);
		} finally {
			busy = '';
		}
	});

	async function reloadLibrary() {
		items = (await getJson<{ items: LibraryItem[] }>('/api/library')).items;
	}

	// ---------- References ----------

	function addRef(info: RefInfo, preview: string, label: string) {
		if (refs.some((r) => r.id === info.id)) return;
		refs = [...refs, { id: info.id, path: info.path, preview, label }];
	}

	async function addFiles(files: File[]) {
		const images = files.filter(isImageFile);
		const skipped = files.length - images.length;
		if (images.length === 0) {
			fail('Those files are not PNG, JPEG, WebP or GIF images.');
			return;
		}
		busy = 'upload';
		error = '';
		status = `Adding ${images.length} image${images.length === 1 ? '' : 's'}…`;
		try {
			for (const file of images) {
				const body = new FormData();
				body.append('file', file);
				const res = await fetch('/api/refs', { method: 'POST', body });
				const info = (await res.json()) as RefInfo & { error?: string };
				if (!res.ok) throw new Error(info.error ?? `Could not add ${file.name}.`);
				addRef(info, await makePreview(file), file.name);
			}
			status = `Added ${images.length} image${images.length === 1 ? '' : 's'}.${skipped ? ` Skipped ${skipped} file${skipped === 1 ? '' : 's'} that were not images.` : ''}`;
			await refreshPreview();
		} catch (e) {
			fail((e as Error).message);
		} finally {
			busy = '';
		}
	}

	async function loadSource() {
		try {
			sourceFiles = (await getJson<{ files: string[] }>('/api/refs')).files;
		} catch (e) {
			fail((e as Error).message);
		}
	}

	async function addSource(name: string) {
		busy = 'upload';
		error = '';
		try {
			const info = await postJson<RefInfo & { error?: string }>('/api/refs', { source: name });
			const blob = await (await fetch(`/library/${info.path}`)).blob();
			addRef(info, await makePreview(blob), name);
			status = `Added ${name}.`;
			await refreshPreview();
		} catch (e) {
			fail((e as Error).message);
		} finally {
			busy = '';
		}
	}

	async function moveRef(i: number, by: -1 | 1) {
		const next = [...refs];
		[next[i], next[i + by]] = [next[i + by], next[i]];
		refs = next;
		status = `Moved image to position ${i + by + 1}.`;
		await refreshPreview();
	}

	async function removeRef(i: number) {
		const label = refs[i].label;
		refs = refs.filter((_, k) => k !== i);
		status = `Removed ${label}.`;
		await refreshPreview();
	}

	function onPaste(e: ClipboardEvent) {
		const files = [...(e.clipboardData?.files ?? [])].filter(isImageFile);
		if (files.length === 0) return;
		e.preventDefault();
		addFiles(files);
	}

	// ---------- Cleanup ----------

	async function runCleanup(extra: { instructions?: string; previous?: Draft } = {}) {
		if (!idea.trim() && refs.length === 0) {
			fail('Type an idea or add at least one reference first.');
			return;
		}
		busy = 'cleanup';
		error = '';
		cleanupFailure = null;
		status = extra.instructions ? 'Revising the prompt with a free model…' : 'Cleaning up your idea with a free model…';
		try {
			const res = await postJson<CleanupResult>('/api/cleanup', {
				idea,
				refs: refs.map((r) => ({ id: r.id, preview: r.preview })),
				targetModel: target,
				...extra
			});
			if (!res.ok) {
				cleanupFailure = { message: res.message, attempts: res.attempts };
				status = '';
				error = `${res.message} Nothing paid was used.`;
				return;
			}
			draft = res.draft;
			cleanupModel = res.model;
			override = null;
			status = res.cached ? 'Prompt ready (same input as before, so the saved draft was reused).' : 'Prompt ready. Check the work ticket.';
			await refreshPreview(true);
		} catch (e) {
			fail((e as Error).message);
		} finally {
			busy = '';
		}
	}

	function useAsIs() {
		draft = { prompt: idea.trim(), references: refs.map((r) => ({ id: r.id, role: 'other', note: '' })), suggested: {}, questions: [] };
		cleanupModel = null;
		override = null;
		cleanupFailure = null;
		error = '';
		status = 'Using your text as the prompt.';
		refreshPreview(true);
	}

	function revise(instructions: string) {
		if (!draft) return;
		runCleanup({ instructions, previous: { ...draft, prompt: override ?? draft.prompt } });
	}

	// ---------- Review ----------

	function requestBody() {
		return {
			idea,
			draft,
			ui: { ...(aspect ? { aspect_ratio: aspect } : {}), ...(resolution ? { resolution } : {}) },
			...(override !== null ? { promptOverride: override } : {}),
			refIds: refs.map((r) => r.id),
			cleanupModel,
			model: target
		};
	}

	async function refreshPreview(alreadyBusy = false) {
		if (!draft) return;
		const prev = busy;
		if (!alreadyBusy) busy = 'preview';
		try {
			preview = await postJson<Preview>('/api/generate', { ...requestBody(), dryRun: true });
		} catch (e) {
			preview = null;
			fail(`Could not prepare the request: ${(e as Error).message}`);
		} finally {
			if (!alreadyBusy) busy = prev === 'preview' ? '' : prev;
		}
	}

	async function onSettingChange() {
		await refreshPreview();
	}

	async function onTargetChange() {
		const keep = (v: string, values: string[]) => (values.includes(v) ? v : '');
		aspect = keep(aspect, enumValues('aspect_ratio'));
		resolution = keep(resolution, enumValues('resolution'));
		await refreshPreview();
	}

	function saveEdit(text: string | null) {
		override = text;
		status = text === null ? 'Back to the cleaned-up prompt.' : 'Prompt edited. Send will use your text word for word.';
		refreshPreview();
	}

	// ---------- Generate ----------

	async function send(modelId = target) {
		if (!draft) return;
		busy = 'generate';
		error = '';
		const name = models.find((m) => m.id === modelId)?.name ?? modelId;
		status = `Generating with ${name}. This can take a minute…`;
		try {
			const res = await postJson<GenerateResult>('/api/generate', { ...requestBody(), model: modelId });
			const failures = res.attempts.map((a) => `${a.model}: ${a.error}`);
			if (res.kind === 'done') {
				await reloadLibrary();
				const used = res.sidecar.model.split('/').pop();
				const cost = res.sidecar.costUsd === null ? 'Cost not reported' : `Cost ${formatUsd(res.sidecar.costUsd)}`;
				status = `Saved ${res.sidecar.files.length} image${res.sidecar.files.length === 1 ? '' : 's'} from ${used}. ${cost}.${res.attempts.length ? ` ${res.attempts.length} model${res.attempts.length === 1 ? '' : 's'} failed first and were skipped.` : ''}`;
				await refreshPreview();
			} else if (res.kind === 'fallback') {
				status = '';
				fallback = { options: res.options, failures };
			} else {
				fail(`${res.message}${failures.length ? ` (${failures.join(' | ')})` : ''}`);
			}
		} catch (e) {
			fail((e as Error).message);
		} finally {
			busy = '';
		}
	}

	async function closeFallback() {
		fallback = null;
		await tick();
		sendButton?.focus();
	}

	async function pickFallback(id: string) {
		fallback = null;
		target = id;
		await tick();
		sendButton?.focus();
		await send(id);
	}

	// ---------- Library ----------

	async function reuse(item: LibraryItem) {
		busy = 'loading';
		error = '';
		try {
			idea = item.idea;
			const loaded: ClientRef[] = [];
			for (const r of item.refs) {
				const blob = await (await fetch(`/library/${r.path}`)).blob();
				loaded.push({ id: r.id, path: r.path, preview: await makePreview(blob), label: `Reference ${loaded.length + 1}` });
			}
			refs = loaded;
			if (models.some((m) => m.id === item.model)) target = item.model;
			aspect = item.settings.aspect_ratio ?? '';
			resolution = item.settings.resolution ?? '';
			draft = null;
			preview = null;
			override = null;
			status = 'Loaded the idea, references and settings. Clean up to make a new work ticket.';
			await tick();
			ideaArea?.focus();
		} catch (e) {
			fail((e as Error).message);
		} finally {
			busy = '';
		}
	}

	// ---------- Stop server ----------

	async function requestStop() {
		if (busy === 'generate' || busy === 'cleanup' || busy === 'upload') {
			confirmStop = true;
			await tick();
			stopDialog?.showModal();
			return;
		}
		await stopServer();
	}

	async function stopServer() {
		stopDialog?.close();
		busy = 'stopping';
		try {
			await postJson('/api/shutdown', {}, { 'x-shutdown-token': data.shutdownToken ?? '' });
			stopped = true;
			status = 'Server stopped. Use the Start shortcut to run it again.';
		} catch (e) {
			busy = '';
			fail(`Could not stop the server: ${(e as Error).message}`);
		}
	}
</script>

<svelte:window onpaste={onPaste} />

<div class="page">
	<header class="top">
		<h1>Image Studio</h1>
		{#if data.shutdownToken}
			<button class="btn" type="button" bind:this={stopButton} disabled={stopped || busy === 'stopping'} onclick={requestStop}>Stop server</button>
		{/if}
	</header>

	<div class="messages">
		<p role="status" class="status">{status}</p>
		<div role="alert" class="alert">
			{#if error}<p class="error">{error}</p>{/if}
		</div>
	</div>

	{#if !stopped}
		<main class="work">
			<div class="left">
				<LightTable
					{refs}
					{roles}
					{maxRefs}
					{sourceFiles}
					busy={isBusy}
					onfiles={addFiles}
					onsource={addSource}
					onmove={moveRef}
					onremove={removeRef}
					onopensource={loadSource}
				/>

				<section class="compose" aria-labelledby="idea-h">
					<h2 id="idea-h" class="visually-hidden">Your idea</h2>
					<label class="field" for="idea">
						Your idea <span class="hint">Rough is fine. Describe what you want; the free model writes the full prompt.</span>
						<textarea id="idea" bind:this={ideaArea} bind:value={idea} rows="4"></textarea>
					</label>

					<div class="settings">
						<label class="field" for="model">
							Image model
							<select id="model" bind:value={target} disabled={isBusy || models.length === 0} onchange={onTargetChange}>
								{#each chain as id (id)}
									{@const m = models.find((x) => x.id === id)}
									{#if m}<option value={id}>{m.name}</option>{/if}
								{/each}
								<optgroup label="Other models">
									{#each models.filter((m) => !chain.includes(m.id)) as m (m.id)}
										<option value={m.id}>{m.name}</option>
									{/each}
								</optgroup>
							</select>
						</label>
						<label class="field" for="aspect">
							Aspect
							<select id="aspect" bind:value={aspect} disabled={isBusy || aspectValues.length === 0} onchange={onSettingChange}>
								<option value="">{aspectValues.length ? 'Auto' : 'Not offered'}</option>
								{#each aspectValues as v (v)}<option value={v}>{v}</option>{/each}
							</select>
						</label>
						<label class="field" for="resolution">
							Resolution
							<select id="resolution" bind:value={resolution} disabled={isBusy || resolutionValues.length === 0} onchange={onSettingChange}>
								<option value="">{resolutionValues.length ? 'Auto' : 'Not offered'}</option>
								{#each resolutionValues as v (v)}<option value={v}>{v}</option>{/each}
							</select>
						</label>
					</div>
					{#if target && !chain.includes(target)}
						<p class="hint">This model is outside the Nano Banana chain, so it is tried on its own with no automatic fallback.</p>
					{/if}

					<div class="actions">
						<button class="btn" type="button" disabled={isBusy} onclick={() => runCleanup()}>Clean up prompt</button>
					</div>

					{#if cleanupFailure}
						<div class="failure">
							<p>The free cleanup models could not write a prompt. You can send your own text instead.</p>
							<details>
								<summary>What went wrong</summary>
								<ul>
									{#each cleanupFailure.attempts as a (a.model)}<li><strong>{a.model}</strong>: {a.error}</li>{/each}
								</ul>
							</details>
							<div class="actions">
								<button class="btn" type="button" disabled={!idea.trim()} onclick={useAsIs}>Use my text as-is</button>
								<button class="btn" type="button" onclick={() => runCleanup()}>Try again</button>
							</div>
						</div>
					{/if}
				</section>
			</div>

			<div class="right">
				{#if draft}
					<Ticket
						{draft}
						{preview}
						ticketNo={items.length + 1}
						{cleanupModel}
						busy={isBusy}
						{maxRefs}
						refCount={refs.length}
						{override}
						bind:sendButton
						onsend={() => send()}
						onsaveedit={saveEdit}
						onrevise={revise}
					/>
				{:else}
					<div class="ticket-empty">
						<h2>Work ticket</h2>
						<p>Clean up your idea to fill in a ticket. You'll see the exact prompt, settings and cost before anything is sent.</p>
					</div>
				{/if}
			</div>
		</main>

		<ContactSheet {items} busy={isBusy} onreuse={reuse} />
	{/if}
</div>

{#if fallback}
	<FallbackDialog options={fallback.options} failures={fallback.failures} onpick={pickFallback} onclose={closeFallback} />
{/if}

{#if confirmStop}
	<dialog
		class="confirm"
		bind:this={stopDialog}
		aria-labelledby="stop-h"
		onclose={() => {
			confirmStop = false;
			stopButton?.focus();
		}}
	>
		<h2 id="stop-h">Stop the server now?</h2>
		<p>Something is still running. Stopping now may lose that result.</p>
		<div class="actions">
			<button class="btn danger" type="button" onclick={stopServer}>Stop server</button>
			<button class="btn" type="button" onclick={() => stopDialog?.close()}>Keep running</button>
		</div>
	</dialog>
{/if}

<style>
	.page {
		max-width: 80rem;
		margin: 0 auto;
		padding-block: var(--s-5) var(--s-7);
		padding-inline: max(16px, env(safe-area-inset-left, 0px)) max(16px, env(safe-area-inset-right, 0px));
		display: grid;
		gap: var(--s-5);
	}
	.top {
		display: flex;
		justify-content: space-between;
		align-items: center;
		gap: var(--s-3);
		flex-wrap: wrap;
	}
	h1 {
		font-size: var(--step-3);
		font-weight: 700;
	}
	.messages {
		display: grid;
		gap: var(--s-2);
		margin-block: calc(-1 * var(--s-3));
	}
	.messages:has(.status:empty):has(.alert:empty) {
		margin-block: calc(-1 * var(--s-5)) 0;
	}
	.status {
		color: var(--ink-soft);
	}
	.alert :global(.error) {
		max-width: var(--measure);
		overflow-wrap: anywhere;
	}
	.work {
		display: grid;
		gap: var(--s-6);
		grid-template-columns: minmax(0, 1fr) minmax(0, 28rem);
		align-items: start;
	}
	.left {
		display: grid;
		gap: var(--s-5);
		min-width: 0;
	}
	.right {
		position: sticky;
		top: var(--s-4);
		max-height: calc(100vh - 2 * var(--s-4));
		overflow-y: auto;
		min-width: 0;
		/* Room so the ticket's shadow and the tilted Send button aren't clipped. */
		padding: var(--s-1);
		margin: calc(-1 * var(--s-1));
	}
	@media (max-width: 56rem) {
		.work {
			grid-template-columns: minmax(0, 1fr);
		}
		.right {
			position: static;
		}
	}
	.compose {
		display: grid;
		gap: var(--s-4);
	}
	.settings {
		display: grid;
		grid-template-columns: minmax(0, 2fr) repeat(2, minmax(0, 1fr));
		gap: var(--s-3);
	}
	@media (max-width: 36rem) {
		.settings {
			grid-template-columns: minmax(0, 1fr);
		}
	}
	.actions {
		display: flex;
		flex-wrap: wrap;
		gap: var(--s-2);
	}
	.failure {
		display: grid;
		gap: var(--s-3);
		padding: var(--s-4);
		border: 2px solid var(--pencil);
		border-radius: var(--r-control);
		background: var(--mount);
	}
	.failure ul {
		font-size: var(--step--1);
		overflow-wrap: anywhere;
	}
	.ticket-empty {
		display: grid;
		gap: var(--s-3);
		padding: var(--s-5);
		border: 2px dashed var(--line);
		border-radius: var(--r-control);
		color: var(--ink-soft);
	}
	.ticket-empty h2 {
		font-family: var(--font-ticket);
		font-size: var(--step-2);
		color: var(--ink);
	}
	.confirm {
		width: min(28rem, calc(100vw - 2rem));
		padding: var(--s-5);
		color: var(--ink);
		background: var(--table-glow);
		border: 1px solid var(--line);
		border-radius: var(--r-control);
	}
	.confirm h2 {
		font-size: var(--step-2);
		margin-bottom: var(--s-2);
	}
	.confirm p {
		margin-bottom: var(--s-4);
	}
	.confirm::backdrop {
		background: rgb(0 0 0 / 0.45);
	}
	.danger {
		color: var(--pencil-ink);
		background: var(--pencil);
		border-color: var(--pencil);
	}
</style>
