<script lang="ts">
	import { onDestroy, onMount } from 'svelte';
	import { readImage } from '#lib/data/api.ts';
	import { MIME } from '#lib/data/library.ts';
	import { convertImage } from '#lib/client/images.ts';
	import { readPref, writePref } from '#lib/client/prefs.ts';
	import { formatBytes } from '#lib/bytes.ts';
	import Modal from '#lib/components/Modal.svelte';
	import {
		downloadName,
		FORMAT_LABEL,
		MAX_QUALITY,
		MIN_QUALITY,
		needsConversion,
		parseChoice,
		storedExt,
		typeLabel,
		type DownloadChoice,
		type DownloadFormat
	} from '#lib/download.ts';

	/**
	 * Download for an image on the stage: Original saves the library file as it is; PNG, JPEG or WebP (with a quality)
	 * convert it in the browser first, with the size worked out as the choice changes. The library file is never
	 * changed. Opens with the last choice made in this browser, with Download focused.
	 */
	interface Props {
		/** The library file, e.g. outputs/2026-11/fox.png. */
		path: string;
		sha256: string;
		seq: number;
		onclose: () => void;
	}

	let { path, sha256, seq, onclose }: Props = $props();

	const uid = $props.id();
	const PREF = 'download-choice';
	const FORMATS: { value: DownloadFormat; label: string }[] = [
		{ value: 'original', label: 'Original' },
		...(Object.entries(FORMAT_LABEL) as [DownloadFormat, string][]).map(([value, label]) => ({ value, label }))
	];

	const stored = $derived(storedExt(path));
	let choice = $state<DownloadChoice>(parseChoice(readPref(PREF)));
	let source = $state<Blob | null>(null);
	let size = $state<{ width: number; height: number } | null>(null);
	let loadError = $state('');
	/** The last converted image, for the choice in `key`; reused by Download when the choice hasn't changed. */
	let converted = $state<{ key: string; blob: Blob } | null>(null);
	let estimating = $state(false);
	let saving = $state(false);
	let error = $state('');
	let downloadButton = $state<HTMLButtonElement>();

	const convert = $derived(needsConversion(stored, choice.format));
	const lossy = $derived(choice.format === 'jpg' || choice.format === 'webp');
	const key = $derived(`${choice.format}:${choice.quality}`);
	const fileName = $derived(downloadName(path, choice.format));
	const result = $derived(!source ? null : !convert ? source : converted?.key === key ? converted.blob : null);

	/** Counts estimates, so one that finishes after the choice moved on is dropped. */
	let run = 0;
	let timer: ReturnType<typeof setTimeout> | undefined;

	function toBlob(src: Blob, c: DownloadChoice): Promise<Blob> {
		return convertImage(src, MIME[c.format], c.quality / 100);
	}

	/** Works out the converted size once the choice has settled (`wait` ms with no change; the slider moves in steps). */
	function estimate(wait: number) {
		clearTimeout(timer);
		error = '';
		const mine = ++run;
		if (!source || !convert) {
			estimating = false;
			return;
		}
		estimating = true;
		const src = source;
		const c = $state.snapshot(choice);
		const k = key;
		timer = setTimeout(async () => {
			try {
				const blob = await toBlob(src, c);
				if (mine === run) converted = { key: k, blob };
			} catch (e) {
				if (mine === run) error = (e as Error).message;
			} finally {
				if (mine === run) estimating = false;
			}
		}, wait);
	}

	/** Settles once the image has been read (or failed to); Download waits for it, so it can be focused and pressed at once. */
	let loaded: Promise<void> = Promise.resolve();

	onMount(() => {
		loaded = load();
	});

	async function load() {
		try {
			const blob = await readImage(path, sha256);
			const bitmap = await createImageBitmap(blob);
			size = { width: bitmap.width, height: bitmap.height };
			bitmap.close();
			source = blob;
			estimate(0);
		} catch (e) {
			loadError = `Could not read the image: ${(e as Error).message}`;
		}
	}

	onDestroy(() => {
		clearTimeout(timer);
		run++;
	});

	function saveBlob(blob: Blob, name: string) {
		const url = URL.createObjectURL(blob);
		const a = document.createElement('a');
		a.href = url;
		a.download = name;
		a.click();
		// The download has read the blob well before this; the URL itself is no longer needed.
		setTimeout(() => URL.revokeObjectURL(url), 60_000);
	}

	async function download(close: () => void) {
		if (saving) return;
		saving = true;
		error = '';
		try {
			await loaded;
			if (!source) return;
			const blob = result ?? (await toBlob(source, $state.snapshot(choice)));
			writePref(PREF, JSON.stringify(choice));
			saveBlob(blob, fileName);
			close();
		} catch (e) {
			error = (e as Error).message;
		} finally {
			saving = false;
		}
	}

	function change(blob: Blob, original: Blob): string {
		const pct = Math.round((1 - blob.size / original.size) * 100);
		if (pct > 0) return `, ${pct}% smaller than the original`;
		if (pct < 0) return `, ${-pct}% larger than the original`;
		return ', about the same as the original';
	}
</script>

<Modal --modal-width="30rem" initialFocus={() => downloadButton} {onclose}>
	{#snippet children({ headingId, close })}
		<form
			onsubmit={(e) => {
				e.preventDefault();
				download(close);
			}}
		>
			<h2 id={headingId}>Download image #{seq}</h2>
			{#if loadError}
				<p class="error" role="alert">{loadError}</p>
			{:else}
				<p class="meta">
					<span class="mono name">{fileName}</span>
					{#if source && size}<span>{size.width} by {size.height} pixels, saved as {typeLabel(stored)} ({formatBytes(source.size)})</span>{/if}
				</p>

				<fieldset class="formats">
					<legend>Format</legend>
					<div class="seg">
						{#each FORMATS as f (f.value)}
							<label class="seg-item">
								<input type="radio" name="{uid}-format" value={f.value} bind:group={choice.format} onchange={() => estimate(0)} />
								<span>{f.label}</span>
							</label>
						{/each}
					</div>
				</fieldset>

				{#if lossy}
					<div class="quality">
						<label for="{uid}-quality">Quality</label>
						<output class="mono" for="{uid}-quality">{choice.quality}</output>
						<input id="{uid}-quality" type="range" min={MIN_QUALITY} max={MAX_QUALITY} step="5" bind:value={choice.quality} oninput={() => estimate(250)} />
					</div>
				{/if}

				<p class="estimate" aria-live="polite">
					{#if !source}
						Reading the image…
					{:else if !convert}
						{formatBytes(source.size)}, the file as it is saved.
					{:else if estimating || !result}
						Working out the size…
					{:else}
						About {formatBytes(result.size)}{change(result, source)}.
					{/if}
				</p>
				{#if error}<p class="error" role="alert">{error}</p>{/if}
			{/if}

			<div class="actions">
				<button bind:this={downloadButton} class="btn primary" type="submit" data-track="download_confirm" disabled={!!loadError}>{saving ? 'Converting…' : 'Download'}</button>
				<button class="btn" type="button" onclick={close}>Cancel</button>
			</div>
		</form>
	{/snippet}
</Modal>

<style>
	form {
		display: grid;
		gap: var(--s-4);
	}
	h2 {
		font-size: var(--step-2);
	}
	p {
		margin: 0;
	}
	.meta {
		display: grid;
		gap: var(--s-1);
		font-size: var(--step--1);
		color: var(--text-2);
	}
	.name {
		color: var(--text);
		overflow-wrap: anywhere;
	}
	.formats {
		display: grid;
		gap: var(--s-2);
		border: 0;
		margin: 0;
		padding: 0;
		min-width: 0;
		container-type: inline-size;
	}
	legend {
		font-weight: 600;
		padding: 0;
		margin-bottom: var(--s-2);
	}
	.seg {
		display: grid;
		grid-template-columns: repeat(4, minmax(0, 1fr));
		gap: 2px;
		padding: 2px;
		border: 1px solid var(--control);
		border-radius: var(--r-control);
	}
	/* Four in a row while each fits its label; two by two below that, never three and one. */
	@container (max-width: 18rem) {
		.seg {
			grid-template-columns: repeat(2, minmax(0, 1fr));
		}
	}
	.seg-item {
		position: relative;
		display: flex;
		align-items: center;
		justify-content: center;
		min-height: var(--target-main);
		font-size: var(--step--1);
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
	.quality {
		display: grid;
		grid-template-columns: 1fr auto;
		gap: var(--s-2);
		align-items: center;
	}
	.quality label {
		font-weight: 600;
	}
	.quality input {
		grid-column: 1 / -1;
		width: 100%;
		min-height: var(--target-min);
		margin: 0;
		background: transparent;
		accent-color: var(--accent);
	}
	.estimate {
		font-size: var(--step--1);
	}
	.actions {
		display: flex;
		flex-wrap: wrap;
		gap: var(--s-2);
	}
</style>
