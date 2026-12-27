<script lang="ts">
	import { editor } from '../stores/editor.svelte';
	import { guideDrag } from '../stores/guides.svelte';
	import { tr } from '../i18n/index.svelte';

	/** Millimetre rulers along the stage's top and left edges. Dragging out of one adds a guide line. */
	let { paper, scale, stageWidth, stageHeight }: { paper: HTMLElement; scale: number; stageWidth: number; stageHeight: number } = $props();

	const SIZE = 18;
	let root: HTMLDivElement;
	/** The label's top-left corner on the stage, in px. */
	let origin = $state({ x: 0, y: 0 });

	function locate() {
		if (!paper || !root) return;
		const p = paper.getBoundingClientRect();
		const r = root.getBoundingClientRect();
		origin = { x: p.left - r.left, y: p.top - r.top };
	}

	// The label moves on the stage when either is resized, and when the zoomed-in stage is scrolled.
	$effect(() => {
		void [scale, stageWidth, stageHeight, editor.view.lengthMm, editor.view.widthMm];
		locate();
	});
	$effect(() => {
		const viewport = paper?.parentElement;
		viewport?.addEventListener('scroll', locate, { passive: true });
		return () => viewport?.removeEventListener('scroll', locate);
	});

	/** Millimetres between numbers, so they are at least 36 px apart. */
	const major = $derived([5, 10, 20, 50, 100].find((s) => s * scale >= 36) ?? 200);
	const minor = $derived([1, 5, 10, 50].find((s) => s < major && s * scale >= 4) ?? major);

	/** Ticks over the label, only the ones in view: a roll label can be very long. */
	function ticks(from: number, lengthMm: number, visible: number) {
		const out: { px: number; mm: number; major: boolean }[] = [];
		const last = Math.min(lengthMm, (visible - from) / scale);
		for (let mm = Math.max(0, Math.ceil((SIZE - from) / scale / minor) * minor); mm <= last + 1e-6; mm += minor) {
			out.push({ px: from + mm * scale, mm, major: mm % major === 0 });
		}
		return out;
	}
	const top = $derived(ticks(origin.x, editor.view.lengthMm, stageWidth));
	const left = $derived(ticks(origin.y, editor.view.widthMm, stageHeight));
</script>

<div class="rulers" bind:this={root}>
	<!-- svelte-ignore a11y_no_static_element_interactions -->
	<div
		class="ruler top"
		style:height="{SIZE}px"
		onpointerdown={(e) => guideDrag.start(e, 'h')}
		onpointermove={(e) => guideDrag.move(e, paper, scale)}
		onpointerup={(e) => guideDrag.end(e)}
		onpointercancel={(e) => guideDrag.end(e)}
		title={tr('Drag down onto the label to add a guide line')}
	>
		<svg width="100%" height={SIZE} aria-hidden="true">
			{#each top as t (t.mm)}
				<line x1={t.px} x2={t.px} y1={t.major ? 6 : 13} y2={SIZE} />
				{#if t.major}<text x={t.px + 3} y="10">{t.mm}</text>{/if}
			{/each}
		</svg>
	</div>
	<!-- svelte-ignore a11y_no_static_element_interactions -->
	<div
		class="ruler left"
		style:width="{SIZE}px"
		onpointerdown={(e) => guideDrag.start(e, 'v')}
		onpointermove={(e) => guideDrag.move(e, paper, scale)}
		onpointerup={(e) => guideDrag.end(e)}
		onpointercancel={(e) => guideDrag.end(e)}
		title={tr('Drag right onto the label to add a guide line')}
	>
		<svg width={SIZE} height="100%" aria-hidden="true">
			{#each left as t (t.mm)}
				<line y1={t.px} y2={t.px} x1={t.major ? 6 : 13} x2={SIZE} />
				{#if t.major}<text transform="translate(10 {t.px - 3}) rotate(-90)">{t.mm}</text>{/if}
			{/each}
		</svg>
	</div>
	<div class="corner" style:width="{SIZE}px" style:height="{SIZE}px"></div>
</div>

<style>
	.rulers {
		position: absolute;
		inset: 0;
		pointer-events: none;
	}

	.ruler,
	.corner {
		position: absolute;
		left: 0;
		top: 0;
		background: var(--panel);
	}

	.ruler {
		pointer-events: auto;
		touch-action: none;
		user-select: none;
	}

	.ruler.top {
		right: 0;
		border-bottom: 1px solid var(--line);
		cursor: row-resize;
	}

	.ruler.left {
		bottom: 0;
		border-right: 1px solid var(--line);
		cursor: col-resize;
	}

	svg {
		display: block;
		overflow: hidden;
	}

	line {
		stroke: var(--line-strong);
		shape-rendering: crispEdges;
	}

	text {
		fill: var(--muted);
		font-size: 9px;
		font-variant-numeric: tabular-nums;
	}
</style>
