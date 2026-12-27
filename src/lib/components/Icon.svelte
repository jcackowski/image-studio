<script lang="ts">
	/** Small line icons drawn on a 20px grid. Decorative: the control carries the label. */
	interface Props {
		name: 'studio' | 'library' | 'usage' | 'trash' | 'list' | 'system' | 'light' | 'dark' | 'stop' | 'plus' | 'folder' | 'left' | 'right' | 'close' | 'menu' | 'edit' | 'alltrash' | 'gear' | 'eye' | 'arrow' | 'download' | 'external' | 'up' | 'down' | 'history' | 'prompts' | 'recipe' | 'info' | 'help' | 'checked' | 'unchecked' | 'check' | 'checklist' | 'move' | 'more' | 'zoom-in' | 'zoom-out' | 'check-circle' | 'refresh' | 'sparkle' | 'undo' | 'redo' | 'sliders' | 'sort';
		size?: number;
	}
	let { name, size = 18 }: Props = $props();
</script>

<svg width={size} height={size} viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false">
	{#if name === 'checked'}
		<rect x="3.5" y="3.5" width="13" height="13" rx="2.5" /><path d="M6.8 10.2l2.2 2.2 4.4-4.6" />
	{:else if name === 'unchecked'}
		<rect x="3.5" y="3.5" width="13" height="13" rx="2.5" />
	{:else if name === 'check'}
		<path d="M4 10.5l4 4 8-9" />
	{:else if name === 'checklist'}
		<path d="M3 5.5l1.4 1.4L7 4M3 13.5l1.4 1.4L7 12M10 5.5h7M10 10h7M10 14.5h7" />
	{:else if name === 'move'}
		<path d="M2.5 9V5.5a1 1 0 0 1 1-1h4.8L10 6.5h6.5a1 1 0 0 1 1 1V15a1 1 0 0 1-1 1h-13a1 1 0 0 1-1-1v-.5M2.5 11.8h8M8 9.3l2.5 2.5L8 14.3" />
	{:else if name === 'studio'}
		<rect x="3" y="3" width="14" height="14" rx="2" /><path d="M3 13l4-4 3 3 2-2 5 5" /><circle cx="13" cy="7" r="1.3" />
	{:else if name === 'library'}
		<rect x="3" y="3" width="6" height="6" rx="1" /><rect x="11" y="3" width="6" height="6" rx="1" /><rect x="3" y="11" width="6" height="6" rx="1" /><rect x="11" y="11" width="6" height="6" rx="1" />
	{:else if name === 'usage'}
		<path d="M3 17h14" /><rect x="4.5" y="10" width="2.5" height="5" rx="0.5" /><rect x="8.75" y="6" width="2.5" height="9" rx="0.5" /><rect x="13" y="3" width="2.5" height="12" rx="0.5" />
	{:else if name === 'trash'}
		<path d="M3.5 5.5h13M8 5.5V4a1 1 0 0 1 1-1h2a1 1 0 0 1 1 1v1.5M5 5.5l.8 10.6a1 1 0 0 0 1 .9h6.4a1 1 0 0 0 1-.9L15 5.5M8.5 9v5M11.5 9v5" />
	{:else if name === 'list'}
		<path d="M7 5h10M7 10h10M7 15h10" /><circle cx="3.75" cy="5" r="0.9" /><circle cx="3.75" cy="10" r="0.9" /><circle cx="3.75" cy="15" r="0.9" />
	{:else if name === 'system'}
		<rect x="2.5" y="4" width="15" height="10" rx="1.5" /><path d="M7 17h6M10 14v3" />
	{:else if name === 'light'}
		<circle cx="10" cy="10" r="3.2" /><path d="M10 2.5v2M10 15.5v2M2.5 10h2M15.5 10h2M4.7 4.7l1.4 1.4M13.9 13.9l1.4 1.4M4.7 15.3l1.4-1.4M13.9 6.1l1.4-1.4" />
	{:else if name === 'dark'}
		<path d="M16 12.5A6.5 6.5 0 0 1 7.5 4a6.5 6.5 0 1 0 8.5 8.5z" />
	{:else if name === 'stop'}
		<circle cx="10" cy="10" r="7" /><rect x="7.5" y="7.5" width="5" height="5" rx="0.5" />
	{:else if name === 'plus'}
		<path d="M10 4v12M4 10h12" />
	{:else if name === 'folder'}
		<path d="M2.5 6V15a1 1 0 0 0 1 1h13a1 1 0 0 0 1-1V7.5a1 1 0 0 0-1-1H10L8.3 4.5H3.5a1 1 0 0 0-1 1.5z" />
	{:else if name === 'gear'}
		<path d="M7.79 4.53 L8.55 2.54 L11.45 2.54 L12.21 4.53 L12.31 4.57 L14.25 3.70 L16.30 5.75 L15.43 7.69 L15.47 7.79 L17.46 8.55 L17.46 11.45 L15.47 12.21 L15.43 12.31 L16.30 14.25 L14.25 16.30 L12.31 15.43 L12.21 15.47 L11.45 17.46 L8.55 17.46 L7.79 15.47 L7.69 15.43 L5.75 16.30 L3.70 14.25 L4.57 12.31 L4.53 12.21 L2.54 11.45 L2.54 8.55 L4.53 7.79 L4.57 7.69 L3.70 5.75 L5.75 3.70 L7.69 4.57Z" /><circle cx="10" cy="10" r="2.5" />
	{:else if name === 'left'}
		<path d="M12 5l-5 5 5 5" />
	{:else if name === 'right'}
		<path d="M8 5l5 5-5 5" />
	{:else if name === 'close'}
		<path d="M5 5l10 10M15 5L5 15" />
	{:else if name === 'edit'}
		<path d="M12.5 4.5l3 3L7 16H4v-3l8.5-8.5zM11 6l3 3" />
	{:else if name === 'alltrash'}
		<path d="M3 11.5h3.5l1 2h5l1-2H17" /><path d="M5 4.5h10l2 7V16a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1v-4.5l2-7z" />
	{:else if name === 'sparkle'}
		<path d="M8.5 3.5Q9.1 9.4 15 10 9.1 10.6 8.5 16.5 7.9 10.6 2 10 7.9 9.4 8.5 3.5Z" /><path d="M15.5 1.5Q15.9 4.1 18.5 4.5 15.9 4.9 15.5 7.5 15.1 4.9 12.5 4.5 15.1 4.1 15.5 1.5Z" />
	{:else if name === 'refresh'}
		<path d="M16 10a6 6 0 0 1-10.4 4.1" /><path d="M4 10a6 6 0 0 1 10.4-4.1" /><path d="M14.4 3v3.1h-3.1" /><path d="M5.6 17v-3.1h3.1" />
	{:else if name === 'history'}
		<path d="M3.5 10a6.5 6.5 0 1 0 1.9-4.6" /><path d="M3.2 3.5v2.9h2.9" /><path d="M10 6.5V10l2.5 1.5" />
	{:else if name === 'prompts'}
		<rect x="3" y="3.5" width="14" height="13" rx="2" /><path d="M6.5 7.5h7M6.5 10.5h7M6.5 13.5h4" />
	{:else if name === 'up'}
		<path d="M5 12.5l5-5 5 5" />
	{:else if name === 'down'}
		<path d="M5 7.5l5 5 5-5" />
	{:else if name === 'eye'}
		<path d="M2 10s3-5.5 8-5.5S18 10 18 10s-3 5.5-8 5.5S2 10 2 10z" /><circle cx="10" cy="10" r="2.4" />
	{:else if name === 'arrow'}
		<path d="M4 10h12M11 5l5 5-5 5" />
	{:else if name === 'download'}
		<path d="M10 3v10M6 9l4 4 4-4M4 16.5h12" />
	{:else if name === 'external'}
		<path d="M11 3.5h5.5V9M16.5 3.5L9 11" /><path d="M14 12v3.5a1 1 0 0 1-1 1H4.5a1 1 0 0 1-1-1V7a1 1 0 0 1 1-1H8" />
	{:else if name === 'recipe'}
		<path d="M5 3.5h8.5a1.5 1.5 0 0 1 1.5 1.5v11.5H6.5A1.5 1.5 0 0 1 5 15V3.5z" /><path d="M5 15a1.5 1.5 0 0 1 1.5-1.5H15" /><path d="M8 6.5h4M8 9.5h4" />
	{:else if name === 'info'}
		<circle cx="10" cy="10" r="7" /><path d="M10 9v4.5" /><path d="M10 6.4v.1" />
	{:else if name === 'help'}
		<circle cx="10" cy="10" r="7" /><path d="M7.9 8a2.1 2.1 0 1 1 3 1.9c-.6.3-.9.8-.9 1.4v.3" /><path d="M10 13.9v.1" />
	{:else if name === 'more'}
		<circle cx="4.5" cy="10" r="0.6" /><circle cx="10" cy="10" r="0.6" /><circle cx="15.5" cy="10" r="0.6" />
	{:else if name === 'zoom-in'}
		<circle cx="8.5" cy="8.5" r="5.5" /><path d="M12.5 12.5l4.5 4.5M6 8.5h5M8.5 6v5" />
	{:else if name === 'zoom-out'}
		<circle cx="8.5" cy="8.5" r="5.5" /><path d="M12.5 12.5l4.5 4.5M6 8.5h5" />
	{:else if name === 'check-circle'}
		<circle cx="10" cy="10" r="7.5" /><path d="M6.6 10.2l2.4 2.4 4.4-4.8" />
	{:else if name === 'undo'}
		<path d="M7 4.5L3.5 8 7 11.5" /><path d="M3.5 8h8a4.5 4.5 0 0 1 0 9H9" />
	{:else if name === 'redo'}
		<path d="M13 4.5L16.5 8 13 11.5" /><path d="M16.5 8h-8a4.5 4.5 0 0 0 0 9H11" />
	{:else if name === 'sliders'}
		<path d="M3 6h6M13 6h4M3 14h4M11 14h6" /><circle cx="11" cy="6" r="2" /><circle cx="9" cy="14" r="2" />
	{:else if name === 'sort'}
		<path d="M6.5 16V4M3.5 7l3-3 3 3M13.5 4v12M10.5 13l3 3 3-3" />
	{:else if name === 'menu'}
		<path d="M3 5.5h14M3 10h14M3 14.5h14" />
	{/if}
</svg>
