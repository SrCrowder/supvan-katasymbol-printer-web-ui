<script lang="ts">
	import { Lock, LockOpen, Plus, Ruler, Trash2, X } from 'lucide-static';
	import Icon from './Icon.svelte';
	import { editor } from '../stores/editor.svelte';
	import type { Guides } from '../design/model';
	import { tr } from '../i18n/index.svelte';

	let open = $state(false);
	let root: HTMLDivElement;

	const count = $derived(editor.guides.v.length + editor.guides.h.length);
	const AXES = [
		{ axis: 'v', title: 'Vertical (from left)', guide: 'Vertical guide {n}', remove: 'Remove vertical guide {n}' },
		{ axis: 'h', title: 'Horizontal (from top)', guide: 'Horizontal guide {n}', remove: 'Remove horizontal guide {n}' }
	] as const;
	const sizeOf = (axis: keyof Guides) => (axis === 'v' ? editor.view.lengthMm : editor.view.widthMm);
	const round = (v: number) => Math.round(v * 100) / 100;

	/** Add a guide at the centre, or halfway into the widest gap when there is already one there. */
	function add(axis: keyof Guides) {
		const size = sizeOf(axis);
		let pos = size / 2;
		const taken = editor.guides[axis].filter((p) => p >= 0 && p <= size);
		if (taken.some((p) => Math.abs(p - pos) < 0.05)) {
			const edges = [0, ...taken, size].sort((a, b) => a - b);
			let widest = 0;
			for (let i = 1; i < edges.length; i++) {
				if (edges[i] - edges[i - 1] > widest + 1e-6) {
					widest = edges[i] - edges[i - 1];
					pos = round((edges[i] + edges[i - 1]) / 2);
				}
			}
		}
		editor.setGuidesVisible(true);
		editor.addGuide(axis, pos);
	}

	function setPos(e: Event, axis: keyof Guides, i: number) {
		const input = e.currentTarget as HTMLInputElement;
		const v = input.valueAsNumber;
		if (Number.isFinite(v)) editor.moveGuide(axis, i, Math.max(0, Math.min(sizeOf(axis), v)));
		// Show what was kept, also when that is what it was before.
		input.value = String(round(editor.guides[axis][i]));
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

<div class="menu" bind:this={root}>
	<button class="btn sm icon ghost" class:active={open} onclick={() => (open = !open)} title={tr('Guide lines (not printed)')} aria-label={tr('Guide lines')} aria-expanded={open}>
		<Icon svg={Ruler} size={15} />
	</button>
	{#if open}
		<div class="pop" role="dialog" aria-label={tr('Guide lines')}>
			<div class="line">
				<label class="show">
					<input type="checkbox" checked={editor.guidesVisible} onchange={(e) => editor.setGuidesVisible(e.currentTarget.checked)} />
					{tr('Show rulers and guides')}
				</label>
				<button
					class="btn sm icon ghost"
					class:active={editor.guidesLocked}
					onclick={() => editor.setGuidesLocked(!editor.guidesLocked)}
					title={editor.guidesLocked ? tr('Unlock the guides') : tr('Lock the guides so they can’t be dragged')}
					aria-label={tr('Lock guides')}
					aria-pressed={editor.guidesLocked}
				>
					<Icon svg={editor.guidesLocked ? Lock : LockOpen} size={14} />
				</button>
			</div>
			<div class="cols">
				{#each AXES as { axis, title, guide, remove } (axis)}
					<div class="col">
						<span class="label-sm">{tr(title)}</span>
						{#each editor.guides[axis] as pos, i (i)}
							<div class="line">
								<input class="input" type="number" min="0" max={sizeOf(axis)} step="0.5" value={round(pos)} onchange={(e) => setPos(e, axis, i)} aria-label={tr(guide, { n: i + 1 })} />
								<button class="btn sm icon ghost" onclick={() => editor.removeGuide(axis, i)} title={tr('Remove this guide')} aria-label={tr(remove, { n: i + 1 })}><Icon svg={X} size={14} /></button>
							</div>
						{/each}
						<button class="btn sm" onclick={() => add(axis)}><Icon svg={Plus} size={14} /> {tr('Add')}</button>
					</div>
				{/each}
			</div>
			<p>{tr('Positions in mm. Drag from a ruler to add a guide. Guides are never printed.')}</p>
			{#if count}
				<button class="btn sm ghost" onclick={() => editor.clearGuides()}><Icon svg={Trash2} size={14} /> {tr('Remove all guides')}</button>
			{/if}
		</div>
	{/if}
</div>

<style>
	.menu {
		position: relative;
	}

	.pop {
		position: absolute;
		z-index: 5;
		right: -3px;
		bottom: calc(100% + 10px);
		width: 300px;
		max-height: 300px;
		overflow-y: auto;
		display: grid;
		gap: 10px;
		padding: 12px;
		border: 1px solid var(--line);
		border-radius: 10px;
		background: var(--panel);
		box-shadow: var(--shadow);
	}

	.line,
	.show {
		display: flex;
		align-items: center;
		gap: 6px;
	}

	.show {
		flex: 1;
		font-size: 13px;
		font-weight: 500;
	}

	.cols {
		display: grid;
		grid-template-columns: 1fr 1fr;
		gap: 12px;
	}

	.col {
		display: grid;
		gap: 6px;
		align-content: start;
	}

	.col .input {
		height: 28px;
		min-width: 0;
		padding: 0 6px;
	}

	p {
		margin: 0;
		font-size: 12px;
		color: var(--muted);
	}
</style>
