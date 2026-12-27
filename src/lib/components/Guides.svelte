<script lang="ts">
	import { editor } from '../stores/editor.svelte';
	import { guideDrag } from '../stores/guides.svelte';
	import { tr } from '../i18n/index.svelte';

	/** The user's guide lines over the label. Only on screen: the printed bitmap has just the elements. */
	let { paper, scale }: { paper: HTMLElement; scale: number } = $props();

	const mm = (v: number) => `${Math.round(v * 10) / 10} mm`;

	const lines = $derived.by(() => {
		const d = guideDrag.current;
		const out: { key: string; axis: 'v' | 'h'; index: number | null; pos: number; dragging: boolean; leaving: boolean }[] = [];
		for (const axis of ['v', 'h'] as const) {
			const size = axis === 'v' ? editor.view.lengthMm : editor.view.widthMm;
			editor.guides[axis].forEach((p, index) => {
				const dragging = d?.axis === axis && d.index === index;
				// Off the label, e.g. after a roll label was cut shorter.
				if (!dragging && (p < 0 || p > size)) return;
				out.push({ key: axis + index, axis, index, pos: dragging ? (d.pos ?? p) : p, dragging, leaving: dragging && d.pos === null });
			});
		}
		if (d && d.index === null && d.pos !== null) out.push({ key: 'new', axis: d.axis, index: null, pos: d.pos, dragging: true, leaving: false });
		return out;
	});
</script>

{#each lines as l (l.key)}
	<!-- svelte-ignore a11y_no_static_element_interactions -->
	<div
		class="guide {l.axis}"
		class:locked={editor.guidesLocked}
		class:leaving={l.leaving}
		style:left={l.axis === 'v' ? `${l.pos * scale}px` : null}
		style:top={l.axis === 'h' ? `${l.pos * scale}px` : null}
		onpointerdown={(e) => guideDrag.start(e, l.axis, l.index)}
		onpointermove={(e) => guideDrag.move(e, paper, scale)}
		onpointerup={(e) => guideDrag.end(e)}
		onpointercancel={(e) => guideDrag.end(e)}
		title={tr('Guide at {pos}, not printed. Drag it off the label to remove it', { pos: mm(l.pos) })}
	>
		{#if l.dragging}<span class="pos">{l.leaving ? tr('Remove') : mm(l.pos)}</span>{/if}
	</div>
{/each}

<style>
	/* Runs past the label, so a guide under an element that fills the label can still be grabbed. */
	.guide {
		--past: 40px;
		--grab: 9px;
		position: absolute;
		touch-action: none;
	}

	.guide.v {
		top: calc(-1 * var(--past));
		bottom: calc(-1 * var(--past));
		width: var(--grab);
		transform: translateX(-50%);
		cursor: col-resize;
	}

	.guide.h {
		left: calc(-1 * var(--past));
		right: calc(-1 * var(--past));
		height: var(--grab);
		transform: translateY(-50%);
		cursor: row-resize;
	}

	.guide::before {
		content: '';
		position: absolute;
		background: var(--guide);
	}

	.guide.v::before {
		inset: 0 auto 0 calc(50% - 0.5px);
		width: 1px;
	}

	.guide.h::before {
		inset: calc(50% - 0.5px) 0 auto 0;
		height: 1px;
	}

	.guide.locked {
		pointer-events: none;
	}

	.guide.leaving::before {
		opacity: 0.3;
	}

	.pos {
		position: absolute;
		z-index: 1;
		padding: 1px 6px;
		border-radius: 5px;
		background: var(--guide);
		color: #fff;
		font-size: 11px;
		font-variant-numeric: tabular-nums;
		white-space: nowrap;
		pointer-events: none;
	}

	.v .pos {
		left: calc(50% + 5px);
		top: 18px;
	}

	.h .pos {
		left: 44px;
		top: calc(50% + 4px);
	}

	@media (pointer: coarse) {
		.guide {
			--grab: 24px;
		}
	}

	@media (max-width: 640px) {
		.guide {
			--past: 14px;
		}
	}
</style>
