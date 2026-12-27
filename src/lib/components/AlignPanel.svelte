<script lang="ts">
	import {
		AlignStartVertical, AlignCenterVertical, AlignEndVertical, AlignStartHorizontal, AlignCenterHorizontal, AlignEndHorizontal,
		AlignHorizontalSpaceBetween, AlignVerticalSpaceBetween
	} from 'lucide-static';
	import Icon from './Icon.svelte';
	import { editor } from '../stores/editor.svelte';
	import { arrange, type AlignTo } from '../stores/arrange.svelte';
	import type { AlignEdge } from '../design/arrange';
	import { tr, trText } from '../i18n/index.svelte';

	const many = $derived(editor.selectedIds.length > 1);
	const to = $derived(editor.alignTo);

	const EDGES: { edge: AlignEdge; icon: string; title: string }[][] = [
		[
			{ edge: 'left', icon: AlignStartVertical, title: 'Align left edges' },
			{ edge: 'center', icon: AlignCenterVertical, title: 'Center horizontally' },
			{ edge: 'right', icon: AlignEndVertical, title: 'Align right edges' }
		],
		[
			{ edge: 'top', icon: AlignStartHorizontal, title: 'Align top edges' },
			{ edge: 'middle', icon: AlignCenterHorizontal, title: 'Center vertically' },
			{ edge: 'bottom', icon: AlignEndHorizontal, title: 'Align bottom edges' }
		]
	];

	const TARGETS: { to: AlignTo; label: string; title: string }[] = [
		{ to: 'selection', label: 'Selection', title: 'Align the selected elements to each other' },
		{ to: 'label', label: 'Label', title: 'Align to the edges and centre of the label' },
		{ to: 'margins', label: 'Margins', title: 'Align to the dashed margins of the label' }
	];

	function setTarget(t: AlignTo) {
		if (many) arrange.set({ alignTo: t });
		else if (t !== 'selection') arrange.set({ alignOneTo: t });
	}
</script>

<div class="align">
	<div class="line">
		<span class="label-sm">{tr('Align to')}</span>
		<div class="segmented targets">
			{#each TARGETS as t (t.to)}
				{#if many || t.to !== 'selection'}
					<button class:on={to === t.to} aria-pressed={to === t.to} onclick={() => setTarget(t.to)} title={trText(t.title)}>{trText(t.label)}</button>
				{/if}
			{/each}
		</div>
	</div>
	<div class="line">
		{#each EDGES as group, i (i)}
			<div class="segmented">
				{#each group as b (b.edge)}
					<button onclick={() => editor.align(b.edge)} title={trText(b.title)} aria-label={trText(b.title)}><Icon svg={b.icon} size={15} /></button>
				{/each}
			</div>
		{/each}
		{#if many}
			<div class="segmented">
				<button onclick={() => editor.distribute('x')} disabled={!editor.canDistribute} title={tr('Equal horizontal spacing')} aria-label={tr('Equal horizontal spacing')}>
					<Icon svg={AlignHorizontalSpaceBetween} size={15} />
				</button>
				<button onclick={() => editor.distribute('y')} disabled={!editor.canDistribute} title={tr('Equal vertical spacing')} aria-label={tr('Equal vertical spacing')}>
					<Icon svg={AlignVerticalSpaceBetween} size={15} />
				</button>
			</div>
		{/if}
	</div>
</div>

<style>
	.align {
		display: grid;
		gap: 8px;
	}

	.line {
		display: flex;
		align-items: center;
		gap: 8px;
	}

	.targets {
		flex: 1;
	}

	.targets button {
		font-size: 13px;
	}

	.segmented button {
		min-width: 28px;
	}
</style>
