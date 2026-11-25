<script lang="ts" module>
	import type { RefRole } from '#lib/types.ts';

	/** Plain names for reference roles, in the order the picker lists them. */
	export const ROLE_NAMES: { role: RefRole; name: string }[] = [
		{ role: 'other', name: 'Any' },
		{ role: 'subject', name: 'Subject' },
		{ role: 'style', name: 'Style' },
		{ role: 'composition', name: 'Composition' },
		{ role: 'edit-target', name: 'Image to edit' }
	];

	export interface Props {
		role: RefRole;
		/** The reference's label, for the picker's name: "Role of mara-face". */
		label: string;
		disabled: boolean;
		onchange: (role: RefRole) => void;
	}
</script>

<script lang="ts">
	/** A reference tile's role: what the model should take from the image. */
	let { role, label, disabled, onchange }: Props = $props();

	const uid = $props.id();

	function change(e: Event & { currentTarget: HTMLSelectElement }) {
		const next = ROLE_NAMES.find((r) => r.role === e.currentTarget.value);
		if (next) onchange(next.role);
	}
</script>

<span class="role-picker">
	<label class="role-label" for="{uid}-role">Role<span class="visually-hidden"> of {label}</span></label>
	<select id="{uid}-role" value={role} {disabled} onchange={change}>
		{#each ROLE_NAMES as r (r.role)}
			<option value={r.role}>{r.name}</option>
		{/each}
	</select>
</span>

<style>
	.role-picker {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: var(--s-1) var(--s-2);
		min-width: 0;
	}
	.role-label {
		flex: none;
		font-size: var(--step--2);
		font-weight: 600;
		color: var(--text-2);
	}
	select {
		flex: 1 1 7rem;
		width: auto;
		min-height: 32px;
		padding: 0 var(--s-1) 0 var(--s-2);
		font-size: var(--step--1);
		cursor: pointer;
	}
	select:disabled {
		cursor: not-allowed;
		opacity: 0.5;
	}
</style>
