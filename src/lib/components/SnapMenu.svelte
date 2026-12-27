<script lang="ts">
	import { Magnet } from 'lucide-static';
	import Icon from './Icon.svelte';
	import { GRID_MAX, GRID_MIN, arrange } from '../stores/arrange.svelte';
	import { tr } from '../i18n/index.svelte';

	let open = $state(false);
	let root: HTMLDivElement;
	const s = $derived(arrange.settings);

	function setGrid(e: Event) {
		const input = e.currentTarget as HTMLInputElement;
		const v = parseFloat(input.value);
		if (Number.isFinite(v)) arrange.set({ gridMm: Math.min(GRID_MAX, Math.max(GRID_MIN, v)) });
		// Show what was stored, also when it is the same value as before.
		input.value = String(s.gridMm);
	}
</script>

<svelte:window
	onpointerdowncapture={(e) => {
		if (open && !root.contains(e.target as Node)) open = false;
	}}
	onkeydowncapture={(e) => {
		if (!open || e.key !== 'Escape') return;
		// Only closes the menu; the selection stays.
		e.stopPropagation();
		open = false;
	}}
/>

<div class="snap-menu" bind:this={root}>
	<button class="btn sm icon ghost" class:active={s.snap} aria-expanded={open} onclick={() => (open = !open)} title={tr('Snapping settings')} aria-label={tr('Snapping settings')}>
		<Icon svg={Magnet} size={15} />
	</button>
	{#if open}
		<div class="menu" role="group" aria-label={tr('Snapping settings')}>
			<label class="check main"><input type="checkbox" checked={s.snap} onchange={(e) => arrange.set({ snap: e.currentTarget.checked })} /> {tr('Snap while moving')}</label>
			<fieldset disabled={!s.snap}>
				<label class="check"><input type="checkbox" checked={s.snapLabel} onchange={(e) => arrange.set({ snapLabel: e.currentTarget.checked })} /> {tr('Label edges and centre')}</label>
				<label class="check"><input type="checkbox" checked={s.snapMargins} onchange={(e) => arrange.set({ snapMargins: e.currentTarget.checked })} /> {tr('Label margins')}</label>
				<label class="check"><input type="checkbox" checked={s.snapElements} onchange={(e) => arrange.set({ snapElements: e.currentTarget.checked })} /> {tr('Other elements')}</label>
				<label class="check"><input type="checkbox" checked={s.snapGuides} onchange={(e) => arrange.set({ snapGuides: e.currentTarget.checked })} /> {tr('Guide lines')}</label>
				<div class="grid-row">
					<label class="check"><input type="checkbox" checked={s.snapGrid} onchange={(e) => arrange.set({ snapGrid: e.currentTarget.checked })} /> {tr('Grid')}</label>
					<label class="size">
						<input class="input" type="number" min={GRID_MIN} max={GRID_MAX} step="0.25" value={s.gridMm} disabled={!s.snapGrid} onchange={setGrid} aria-label={tr('Grid size in mm')} />
						mm
					</label>
				</div>
			</fieldset>
			<p>{tr('Hold Alt while dragging to move freely.')}</p>
		</div>
	{/if}
</div>

<style>
	.snap-menu {
		position: relative;
	}

	.menu {
		position: absolute;
		left: 0;
		bottom: calc(100% + 10px);
		width: 230px;
		padding: 10px 12px;
		border: 1px solid var(--line);
		border-radius: 10px;
		background: var(--panel);
		box-shadow: var(--shadow);
		z-index: 5;
	}

	fieldset {
		margin: 4px 0 0;
		padding: 4px 0 0;
		border: 0;
		border-top: 1px solid var(--line);
	}

	fieldset:disabled {
		opacity: 0.5;
	}

	.check {
		display: flex;
		align-items: center;
		gap: 8px;
		height: 30px;
		font-size: 13px;
	}

	.main {
		font-weight: 500;
	}

	.grid-row,
	.size {
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: 6px;
		font-size: 13px;
	}

	.size .input {
		width: 64px;
		height: 28px;
		padding: 0 6px;
	}

	p {
		margin: 6px 0 0;
		font-size: 12px;
		color: var(--muted);
	}
</style>
