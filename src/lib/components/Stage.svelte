<script lang="ts">
	import { Maximize, Minus, Plus, Redo2, Undo2, Grid3x3, Sparkles, RectangleHorizontal, RectangleVertical } from 'lucide-static';
	import { onMount } from 'svelte';
	import Icon from './Icon.svelte';
	import Guides from './Guides.svelte';
	import GuidesMenu from './GuidesMenu.svelte';
	import Rulers from './Rulers.svelte';
	import SnapMenu from './SnapMenu.svelte';
	import { editor } from '../stores/editor.svelte';
	import { arrange } from '../stores/arrange.svelte';
	import { series } from '../stores/series.svelte';
	import { printer } from '../stores/printer.svelte';
	import { templates } from '../stores/templates.svelte';
	import { bitmapToCanvas, prepareAssets, renderBitmap, renderDesign } from '../design/render';
	import { labelShape } from '../catalog';
	import { boundsOf, isHollow, marqueeHits, snapSpan, type Box } from '../design/arrange';
	import { cellAt, contentSize, tableEdges, type DesignElement, type TableElement } from '../design/model';
	import type { LabelSpec } from '../printer/types';
	import { tr } from '../i18n/index.svelte';

	type Mode = 'dots' | 'smooth';
	const MODE_KEY = 'katasymbol-web:stage-mode';

	let cw = $state(0);
	let ch = $state(0);
	let zoom = $state<number | 'fit'>('fit');
	let mode = $state<Mode>(readMode());
	let canvas: HTMLCanvasElement;
	let paper = $state<HTMLDivElement>()!;
	let guides = $state<{ v: number[]; h: number[] }>({ v: [], h: [] });

	function readMode(): Mode {
		try {
			return localStorage.getItem(MODE_KEY) === 'smooth' ? 'smooth' : 'dots';
		} catch {
			return 'dots';
		}
	}

	function setMode(m: Mode) {
		mode = m;
		try {
			localStorage.setItem(MODE_KEY, m);
		} catch {
			// ignore
		}
	}

	// Everything on the stage is in the editor's frame, which may be the label turned (orientation).
	const W = $derived(editor.view.lengthMm);
	const H = $derived(editor.view.widthMm);
	const fitScale = $derived.by(() => {
		const small = cw < 640;
		return Math.max(1, Math.min((cw - (small ? 40 : 96)) / W, (ch - (small ? 96 : 120)) / H));
	});
	const scale = $derived(zoom === 'fit' ? fitScale : zoom);
	const shape = $derived(labelShape(editor.label));
	const pad = $derived(editor.view.padding);

	/** Strips the print head cannot reach, shaded on the label. */
	const deadZones = $derived(printer.unprintable(editor.view));

	// Render whenever the design, label, mode or zoom changes.
	let token = 0;
	$effect(() => {
		// With a series, the label of it that is showing.
		const design = { elements: series.elements() };
		const label = $state.snapshot(editor.view) as LabelSpec;
		const turned = editor.turned;
		const m = mode;
		const s = scale;
		const full = printer.canvasSize($state.snapshot(editor.label) as LabelSpec);
		// The printed dots, seen in the editor's frame (PrintPanel turns them back for printing).
		const size = turned ? { width: full.height, height: full.width } : full;
		const dpmm = printer.dpmm;
		const my = ++token;
		requestAnimationFrame(async () => {
			if (my !== token || !canvas) return;
			await prepareAssets(design);
			if (my !== token) return;
			if (m === 'dots') {
				const bmp = await renderBitmap(design, label.lengthMm, label.widthMm, size.width, size.height, dpmm);
				if (my === token) bitmapToCanvas(bmp, canvas);
			} else {
				const dpr = Math.min(3, window.devicePixelRatio || 1);
				canvas.width = Math.round(label.lengthMm * s * dpr);
				canvas.height = Math.round(label.widthMm * s * dpr);
				renderDesign(canvas.getContext('2d')!, design, label.lengthMm, label.widthMm, s * dpr, dpmm);
			}
		});
	});

	// ---- Pointer interaction ----
	type Handle = 'nw' | 'n' | 'ne' | 'e' | 'se' | 's' | 'sw' | 'w';
	const HANDLES: Handle[] = ['nw', 'n', 'ne', 'e', 'se', 's', 'sw', 'w'];
	let drag: {
		id: string;
		kind: 'move' | Handle;
		startX: number;
		startY: number;
		/** Bounds of everything being dragged, and where each element started. */
		orig: Box;
		starts: Map<string, { x: number; y: number }>;
		moved: boolean;
	} | null = null;

	/** The selection rectangle being drawn (mm), and what was selected before it when adding to that. */
	let marquee = $state<Box | null>(null);
	let marqueeStart: { x: number; y: number; clientX: number; clientY: number; keep: string[] } | null = null;

	const adds = (e: MouseEvent) => e.shiftKey || e.ctrlKey || e.metaKey;

	function toLabel(clientX: number, clientY: number) {
		const rect = paper.getBoundingClientRect();
		return { x: (clientX - rect.left) / scale, y: (clientY - rect.top) / scale };
	}

	function startMarquee(e: PointerEvent) {
		if (e.button !== 0) return;
		if (!adds(e)) editor.selectedId = null;
		// A finger scrolls the stage instead.
		if (e.pointerType === 'touch') return;
		const view = e.currentTarget as HTMLElement;
		const rect = view.getBoundingClientRect();
		// On a scrollbar.
		if (e.clientX >= rect.left + view.clientWidth || e.clientY >= rect.top + view.clientHeight) return;
		marqueeStart = { ...toLabel(e.clientX, e.clientY), clientX: e.clientX, clientY: e.clientY, keep: editor.selectedIds };
		try {
			view.setPointerCapture(e.pointerId);
		} catch {
			// See startDrag.
		}
	}

	function moveMarquee(e: PointerEvent) {
		const m = marqueeStart;
		if (!m) return;
		if (!marquee && Math.hypot(e.clientX - m.clientX, e.clientY - m.clientY) < 3) return;
		const p = toLabel(e.clientX, e.clientY);
		const box = { x: Math.min(m.x, p.x), y: Math.min(m.y, p.y), w: Math.abs(p.x - m.x), h: Math.abs(p.y - m.y) };
		marquee = box;
		editor.selectedIds = editor.withGroups(editor.elements.filter((el) => m.keep.includes(el.id) || (!el.locked && marqueeHits(el, box))).map((el) => el.id));
	}

	function endMarquee() {
		marqueeStart = null;
		marquee = null;
	}

	/** Only the border of a hollow frame takes the pointer, unless it is too small to have an inside worth reaching. */
	const seeThrough = (el: DesignElement) => isHollow(el) && Math.min(el.w, el.h) * scale >= 32;

	/** Outline around everything selected, when that is more than one element. */
	const group = $derived(editor.selectedIds.length > 1 ? boundsOf(editor.selection) : null);

	/** A table column/row border being dragged: sizes in mm along the table's own axes. */
	let divider: {
		id: string;
		axis: 'col' | 'row';
		i: number;
		startX: number;
		startY: number;
		rotation: number;
		orig: number[];
		moved: boolean;
	} | null = null;

	/** Screen movement (mm) turned into the element's unrotated axes. */
	function toLocal(dx: number, dy: number, rotation: number) {
		const a = (rotation * Math.PI) / 180;
		return { x: dx * Math.cos(a) + dy * Math.sin(a), y: -dx * Math.sin(a) + dy * Math.cos(a) };
	}

	const sizes = (weights: number[], total: number) => {
		const e = tableEdges(weights, total);
		return weights.map((_, i) => e[i + 1] - e[i]);
	};

	function startDivider(e: PointerEvent, el: TableElement, axis: 'col' | 'row', i: number) {
		if (e.button !== 0) return;
		e.stopPropagation();
		const box = contentSize(el);
		divider = {
			id: el.id,
			axis,
			i,
			startX: e.clientX,
			startY: e.clientY,
			rotation: el.rotation,
			orig: axis === 'col' ? sizes(el.colWidths, box.w) : sizes(el.rowHeights, box.h),
			moved: false
		};
		try {
			(e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
		} catch {
			// See startDrag.
		}
	}

	function moveDivider(e: PointerEvent) {
		const d = divider!;
		const local = toLocal((e.clientX - d.startX) / scale, (e.clientY - d.startY) / scale, d.rotation);
		if (!d.moved) {
			editor.checkpoint();
			d.moved = true;
		}
		const a = d.orig[d.i - 1];
		const b = d.orig[d.i];
		// Neither side goes below 1 mm, or below its own size if it is already smaller (many rows on
		// a narrow tape): a fixed 1 mm there would push the other side negative.
		const min = Math.min(1, a, b);
		const delta = Math.max(min - a, Math.min(b - min, d.axis === 'col' ? local.x : local.y));
		const next = [...d.orig];
		next[d.i - 1] = a + delta;
		next[d.i] = b - delta;
		editor.update(d.id, d.axis === 'col' ? { colWidths: next } : { rowHeights: next }, false);
	}

	/** Select the table cell under a click (client coordinates) and send typing to it. */
	function pickCell(el: TableElement, clientX: number, clientY: number) {
		const rect = paper.getBoundingClientRect();
		const box = contentSize(el);
		const p = toLocal((clientX - rect.left) / scale - (el.x + el.w / 2), (clientY - rect.top) / scale - (el.y + el.h / 2), el.rotation);
		// The cell whose edges enclose v; on or past the last edge that is the last cell, not the first.
		const find = (edges: number[], v: number) => {
			const i = edges.findIndex((x) => x > v);
			return i < 0 ? edges.length - 2 : Math.max(0, i - 1);
		};
		const xs = tableEdges(el.colWidths, box.w);
		const ys = tableEdges(el.rowHeights, box.h);
		const hit = cellAt(el, find(ys, p.y + box.h / 2), find(xs, p.x + box.w / 2));
		if (!hit) return;
		editor.tableCell = { id: el.id, r: hit.r, c: hit.c };
		editor.cellFocusRequest++;
	}

	/** The selected table cell's rect in the table's own (unrotated) frame, in mm. */
	function cellRect(el: TableElement) {
		const sel = editor.tableCell;
		if (!sel || sel.id !== el.id) return null;
		const hit = cellAt(el, sel.r, sel.c);
		if (!hit) return null;
		const box = contentSize(el);
		const xs = tableEdges(el.colWidths, box.w);
		const ys = tableEdges(el.rowHeights, box.h);
		return { x: xs[hit.c], y: ys[hit.r], w: xs[hit.c + hit.cs] - xs[hit.c], h: ys[hit.r + hit.rs] - ys[hit.r] };
	}

	const keepsAspect = (el: DesignElement) => el.type === 'icon' || el.type === 'qr' || el.type === 'image';

	function startDrag(e: PointerEvent, el: DesignElement, kind: 'move' | Handle) {
		if (e.button !== 0) return;
		e.stopPropagation();
		if (kind === 'move' && adds(e)) {
			editor.toggleSelected(el.id);
			if (!editor.selectedIds.includes(el.id)) return;
		} else if (!editor.selectedIds.includes(el.id)) {
			editor.selectedIds = editor.withGroups([el.id]);
		}
		const els = editor.movable;
		drag = { id: el.id, kind, startX: e.clientX, startY: e.clientY, orig: boundsOf(els), starts: new Map(els.map((x) => [x.id, { x: x.x, y: x.y }])), moved: false };
		try {
			(e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
		} catch {
			// Pointer already released (e.g. synthetic events); dragging still works without capture.
		}
	}

	const cfg = $derived(arrange.settings);
	const gridMm = $derived(cfg.gridMm);
	/** Lines closer than this would only grey out the label. */
	const gridShown = $derived(cfg.snap && cfg.snapGrid && gridMm * scale >= 4);

	/** Lines (mm) that elements snap to while they are moved: x of the vertical ones, y of the horizontal ones. */
	function snapTargets(moving: { has(id: string): boolean }) {
		const x: number[] = [];
		const y: number[] = [];
		if (cfg.snapLabel) {
			x.push(0, W / 2, W);
			y.push(0, H / 2, H);
		}
		if (cfg.snapMargins) {
			x.push(pad.left, W - pad.right);
			y.push(pad.top, H - pad.bottom);
		}
		if (cfg.snapElements) {
			for (const el of editor.elements) {
				if (moving.has(el.id)) continue;
				x.push(el.x, el.x + el.w / 2, el.x + el.w);
				y.push(el.y, el.y + el.h / 2, el.y + el.h);
			}
		}
		if (cfg.snapGuides) {
			const own = editor.activeGuides;
			x.push(...own.v);
			y.push(...own.h);
		}
		return { x, y };
	}

	function onMove(e: PointerEvent) {
		if (divider) return moveDivider(e);
		if (!drag) return;
		const el = editor.elements.find((x) => x.id === drag!.id);
		if (!el) return;
		const dx = (e.clientX - drag.startX) / scale;
		const dy = (e.clientY - drag.startY) / scale;
		if (!drag.moved) {
			if (Math.hypot(dx * scale, dy * scale) < 3) return;
			editor.checkpoint();
			drag.moved = true;
		}
		const o = drag.orig;
		const th = 6 / scale;
		const gv: number[] = [];
		const gh: number[] = [];
		if (drag.kind === 'move') {
			let x = o.x + dx;
			let y = o.y + dy;
			if (cfg.snap && !e.altKey) {
				const { x: vx, y: hy } = snapTargets(drag.starts);
				const sx = snapSpan(x, o.w, vx, th);
				const sy = snapSpan(y, o.h, hy, th);
				if (sx) {
					x = sx.start;
					gv.push(sx.at);
				} else if (cfg.snapGrid) x = Math.round(x / gridMm) * gridMm;
				if (sy) {
					y = sy.start;
					gh.push(sy.at);
				} else if (cfg.snapGrid) y = Math.round(y / gridMm) * gridMm;
			}
			for (const item of editor.elements) {
				const start = drag.starts.get(item.id);
				if (!start) continue;
				item.x = start.x + x - o.x;
				item.y = start.y + y - o.y;
			}
		} else {
			const k = drag.kind;
			let { x, y, w, h } = o;
			if (k.includes('e')) w = Math.max(1, o.w + dx);
			if (k.includes('s')) h = Math.max(1, o.h + dy);
			if (k.includes('w')) {
				w = Math.max(1, o.w - dx);
				x = o.x + o.w - w;
			}
			if (k.includes('n')) {
				h = Math.max(1, o.h - dy);
				y = o.y + o.h - h;
			}
			// Corner handles lock the aspect ratio for icons/QR/images; Shift toggles it.
			if (k.length === 2 && keepsAspect(el) !== e.shiftKey) {
				const ratio = o.w / o.h;
				if (w / h > ratio) w = h * ratio;
				else h = w / ratio;
				if (k.includes('w')) x = o.x + o.w - w;
				if (k.includes('n')) y = o.y + o.h - h;
			}
			Object.assign(el, { x, y, w, h });
		}
		guides = { v: gv, h: gh };
	}

	function endDrag(e?: PointerEvent) {
		if (divider) {
			divider = null;
			return;
		}
		if (drag && !drag.moved && e?.type === 'pointerup') {
			const el = editor.elements.find((x) => x.id === drag!.id);
			if (!adds(e)) {
				// A plain click on one of several selected elements selects just that one, with its group.
				if (editor.selectedId !== drag.id) editor.selectedIds = editor.withGroups([drag.id]);
				if (el?.type === 'table' && drag.kind === 'move' && editor.selectedId === el.id) pickCell(el, e.clientX, e.clientY);
			}
		}
		if (drag?.moved) editor.persist();
		drag = null;
		guides = { v: [], h: [] };
	}

	/** Double-click picks one element out of its group, and starts editing a text. */
	function onDoubleClick(e: MouseEvent, el: DesignElement) {
		if (adds(e)) return;
		if (editor.selectedId !== el.id) {
			editor.selectedId = el.id;
			if (el.type === 'table') pickCell(el, e.clientX, e.clientY);
		}
		if (el.type === 'text') editor.focusRequest++;
	}

	function onKey(e: KeyboardEvent) {
		// The templates dialog covers the stage: Delete, arrows or undo there are not for the design behind it.
		if (templates.open) return;
		const t = e.target as HTMLElement;
		if (t.closest('input, textarea, select, [contenteditable]')) return;
		const mod = e.metaKey || e.ctrlKey;
		if (mod && e.key.toLowerCase() === 'z') {
			e.preventDefault();
			if (e.shiftKey) editor.redo();
			else editor.undo();
			return;
		}
		if (mod && e.key.toLowerCase() === 'y') {
			e.preventDefault();
			editor.redo();
			return;
		}
		if (mod && e.key.toLowerCase() === 'v') {
			e.preventDefault();
			editor.paste();
			return;
		}
		if (mod && e.key.toLowerCase() === 'a') {
			e.preventDefault();
			editor.selectAll();
			return;
		}
		if (!editor.selectedIds.length) return;
		// Set when a single element is selected.
		const el = editor.selected;
		if (mod && e.key.toLowerCase() === 'c') {
			// Selected page text (e.g. the print log) keeps the browser's own copy.
			if (window.getSelection()?.isCollapsed === false) return;
			editor.copy();
		} else if (e.key === 'Delete' || e.key === 'Backspace') {
			e.preventDefault();
			editor.remove();
		} else if (mod && e.key.toLowerCase() === 'd') {
			e.preventDefault();
			editor.duplicate();
		} else if (mod && e.key.toLowerCase() === 'g') {
			e.preventDefault();
			if (e.shiftKey) editor.ungroup();
			else editor.group();
		} else if (mod && e.shiftKey && e.key.toLowerCase() === 'l') {
			e.preventDefault();
			editor.toggleLock();
		} else if (e.key === 'Escape') {
			editor.selectedId = null;
		} else if (e.key.startsWith('Arrow')) {
			e.preventDefault();
			const step = e.shiftKey ? 2 : 0.5;
			const dx = e.key === 'ArrowLeft' ? -step : e.key === 'ArrowRight' ? step : 0;
			const dy = e.key === 'ArrowUp' ? -step : e.key === 'ArrowDown' ? step : 0;
			editor.nudge(dx, dy);
		} else if (e.key === 'Enter' && el?.type === 'text') {
			e.preventDefault();
			editor.focusRequest++;
		} else if (e.key === 'Enter' && el?.type === 'table') {
			e.preventDefault();
			if (editor.tableCell?.id !== el.id) editor.tableCell = { id: el.id, r: 0, c: 0 };
			editor.cellFocusRequest++;
		}
	}

	onMount(() => {
		window.addEventListener('keydown', onKey);
		return () => window.removeEventListener('keydown', onKey);
	});

	function zoomBy(f: number) {
		zoom = Math.min(60, Math.max(2, Math.round(scale * f * 10) / 10));
	}

	const pct = $derived(Math.round((scale / (96 / 25.4)) * 100));
</script>

<div class="stage" bind:clientWidth={cw} bind:clientHeight={ch}>
	<!-- svelte-ignore a11y_no_static_element_interactions -->
	<div class="viewport" onpointerdown={startMarquee} onpointermove={moveMarquee} onpointerup={endMarquee} onpointercancel={endMarquee} ondragstart={(e) => e.preventDefault()}>
		<div
			class="paper"
			bind:this={paper}
			class:rounded={shape === 'rounded'}
			class:round={shape === 'round'}
			style:width="{W * scale}px"
			style:height="{H * scale}px"
			style:--r="{2.5 * scale}px"
		>
			<canvas bind:this={canvas} class:dots={mode === 'dots'}></canvas>

			<svg class="guides" viewBox="0 0 {W} {H}" preserveAspectRatio="none" aria-hidden="true">
				<rect
					x={pad.left}
					y={pad.top}
					width={Math.max(0, W - pad.left - pad.right)}
					height={Math.max(0, H - pad.top - pad.bottom)}
					class="safe"
					vector-effect="non-scaling-stroke"
				/>
				{#if deadZones}
					<defs>
						<pattern id="hatch" width="1.2" height="1.2" patternUnits="userSpaceOnUse" patternTransform="rotate(45)">
							<rect width="0.35" height="1.2" class="hatch" />
						</pattern>
					</defs>
					{#if deadZones.acrossX}
						<rect x="0" y="0" width={deadZones.mm} height={H} fill="url(#hatch)" />
						<rect x={W - deadZones.mm} y="0" width={deadZones.mm} height={H} fill="url(#hatch)" />
					{:else}
						<rect x="0" y="0" width={W} height={deadZones.mm} fill="url(#hatch)" />
						<rect x="0" y={H - deadZones.mm} width={W} height={deadZones.mm} fill="url(#hatch)" />
					{/if}
					{#if deadZones.endMm}
						<!-- Label ends the printer feeds blank, along the tape. -->
						{#if deadZones.acrossX}
							<rect x="0" y="0" width={W} height={deadZones.endMm} fill="url(#hatch)" />
							<rect x="0" y={H - deadZones.endMm} width={W} height={deadZones.endMm} fill="url(#hatch)" />
						{:else}
							<rect x="0" y="0" width={deadZones.endMm} height={H} fill="url(#hatch)" />
							<rect x={W - deadZones.endMm} y="0" width={deadZones.endMm} height={H} fill="url(#hatch)" />
						{/if}
					{/if}
				{/if}
				{#if gridShown}
					<defs>
						<pattern id="snap-grid" width={gridMm} height={gridMm} patternUnits="userSpaceOnUse">
							<rect width={1 / scale} height={gridMm} class="grid-line" />
							<rect width={gridMm} height={1 / scale} class="grid-line" />
						</pattern>
					</defs>
					<rect x="0" y="0" width={W} height={H} fill="url(#snap-grid)" />
				{/if}
				{#each guides.v as gx (gx)}<line x1={gx} x2={gx} y1="0" y2={H} class="snap" vector-effect="non-scaling-stroke" />{/each}
				{#each guides.h as gy (gy)}<line y1={gy} y2={gy} x1="0" x2={W} class="snap" vector-effect="non-scaling-stroke" />{/each}
			</svg>

			<div class="overlay" onpointermove={onMove} onpointerup={endDrag} onpointercancel={endDrag}>
				{#if editor.guidesVisible}
					<!-- First, so that elements stay on top and can be picked where a guide crosses them. -->
					<Guides {paper} {scale} />
				{/if}
				{#each editor.elements as el (el.id)}
					<div
						class="box"
						class:selected={editor.selectedIds.includes(el.id)}
						class:hollow={seeThrough(el)}
						class:locked={el.locked}
						style:left="{el.x * scale}px"
						style:top="{el.y * scale}px"
						style:width="{el.w * scale}px"
						style:height="{el.h * scale}px"
						onpointerdown={(e) => startDrag(e, el, 'move')}
						ondblclick={(e) => onDoubleClick(e, el)}
						role="button"
						tabindex="-1"
						aria-label={tr('{type} element', { type: tr(el.type) })}
					>
						{#if el.type === 'shape' && seeThrough(el) && !el.locked}
							{@const inner = Math.max(8, el.thickness * scale)}
							{@const inset = (inner - 6) / 2}
							{@const bw = Math.max(0, el.w * scale - inset * 2)}
							{@const bh = Math.max(0, el.h * scale - inset * 2)}
							<svg class="border-hit" aria-hidden="true">
								{#if el.shape === 'ellipse'}
									<ellipse cx={(el.w * scale) / 2} cy={(el.h * scale) / 2} rx={bw / 2} ry={bh / 2} stroke-width={inner + 6} />
								{:else}
									<rect x={inset} y={inset} width={bw} height={bh} stroke-width={inner + 6} />
								{/if}
							</svg>
						{/if}
						{#if el.id === editor.selectedId}
							{#if el.type === 'table'}
								{@const box = contentSize(el)}
								{@const xs = tableEdges(el.colWidths, box.w)}
								{@const ys = tableEdges(el.rowHeights, box.h)}
								{@const cell = cellRect(el)}
								<!-- The table's own frame, turned with the element, for cell and border handles. -->
								<div
									class="table-frame"
									style:width="{box.w * scale}px"
									style:height="{box.h * scale}px"
									style:transform="translate(-50%, -50%) rotate({el.rotation}deg)"
								>
									{#if cell}
										<div class="cell-sel" style:left="{cell.x * scale}px" style:top="{cell.y * scale}px" style:width="{cell.w * scale}px" style:height="{cell.h * scale}px"></div>
									{/if}
									{#if !el.locked}
										{#each xs.slice(1, -1) as x, i (i)}
											<span class="divider col" style:left="{x * scale}px" onpointerdown={(e) => startDivider(e, el, 'col', i + 1)} title={tr('Drag to resize columns')}></span>
										{/each}
										{#each ys.slice(1, -1) as y, i (i)}
											<span class="divider row" style:top="{y * scale}px" onpointerdown={(e) => startDivider(e, el, 'row', i + 1)} title={tr('Drag to resize rows')}></span>
										{/each}
									{/if}
								</div>
							{/if}
							{#if !el.locked}
								{#each HANDLES as hd (hd)}
									<span class="handle {hd}" onpointerdown={(e) => startDrag(e, el, hd)}></span>
								{/each}
							{/if}
						{/if}
					</div>
				{/each}
				{#each [{ box: group, name: 'group' }, { box: marquee, name: 'marquee' }] as { box, name } (name)}
					{#if box}
						<div class={name} style:left="{box.x * scale}px" style:top="{box.y * scale}px" style:width="{box.w * scale}px" style:height="{box.h * scale}px"></div>
					{/if}
				{/each}
			</div>
		</div>
	</div>

	{#if editor.guidesVisible}
		<Rulers {paper} {scale} stageWidth={cw} stageHeight={ch} />
	{/if}

	{#if !editor.elements.length}
		<div class="empty-hint">{tr('Add text or pick an icon on the left to start your label')}</div>
	{/if}

	<div class="toolbar">
		<div class="row">
			<button class="btn sm icon ghost" onclick={() => editor.undo()} disabled={!editor.canUndo} title={tr('Undo (⌘Z)')}><Icon svg={Undo2} size={15} /></button>
			<button class="btn sm icon ghost" onclick={() => editor.redo()} disabled={!editor.canRedo} title={tr('Redo (⇧⌘Z)')}><Icon svg={Redo2} size={15} /></button>
			<SnapMenu />
		</div>
		<!-- How the label is shown: orientation and preview mode, as one control in the middle. -->
		<div class="view">
			<div class="segmented orient">
				<button class:on={editor.orientation === 'portrait'} onclick={() => editor.setOrientation('portrait')} title={tr('Edit the label upright (portrait)')} aria-label={tr('Portrait')}>
					<Icon svg={RectangleVertical} size={15} />
				</button>
				<button class:on={editor.orientation === 'landscape'} onclick={() => editor.setOrientation('landscape')} title={tr('Edit the label sideways (landscape)')} aria-label={tr('Landscape')}>
					<Icon svg={RectangleHorizontal} size={15} />
				</button>
			</div>
			<span class="sep"></span>
			<div class="segmented mode">
				<button class:on={mode === 'dots'} onclick={() => setMode('dots')} title={tr('Exactly the dots the printer will print')}>
					<Icon svg={Grid3x3} size={14} /> {tr('Print dots')}
				</button>
				<button class:on={mode === 'smooth'} onclick={() => setMode('smooth')} title={tr('Smooth preview')}>
					<Icon svg={Sparkles} size={14} /> {tr('Smooth')}
				</button>
			</div>
		</div>
		<div class="row">
			<GuidesMenu />
			<button class="btn sm icon ghost zoom-out" onclick={() => zoomBy(1 / 1.25)} title={tr('Zoom out')}><Icon svg={Minus} size={15} /></button>
			<button class="btn sm ghost zoom" onclick={() => (zoom = 'fit')} title={tr('Fit to screen')}>{pct}%</button>
			<button class="btn sm icon ghost zoom-in" onclick={() => zoomBy(1.25)} title={tr('Zoom in')}><Icon svg={Plus} size={15} /></button>
			<button class="btn sm icon ghost" class:active={zoom === 'fit'} class:fitted={zoom === 'fit'} onclick={() => (zoom = 'fit')} title={tr('Fit')}><Icon svg={Maximize} size={14} /></button>
		</div>
	</div>
</div>

<style>
	.stage {
		position: relative;
		min-width: 0;
		min-height: 0;
		background-color: var(--stage);
		background-image: radial-gradient(var(--stage-dots) 1px, transparent 1px);
		background-size: 16px 16px;
		display: flex;
		flex-direction: column;
		overflow: hidden;
	}

	.viewport {
		flex: 1;
		overflow: auto;
		display: grid;
		place-items: center;
		padding: 48px 48px 72px;
		min-height: 0;
		/* Shift+click selects elements, not the page's text (which the browser would then drag along). */
		user-select: none;
		-webkit-user-select: none;
	}

	.paper {
		position: relative;
		background: var(--paper);
		box-shadow:
			0 0 0 1px rgb(0 0 0 / 0.08),
			0 2px 6px rgb(0 0 0 / 0.08),
			0 12px 32px rgb(0 0 0 / 0.12);
		flex: none;
	}

	.paper.rounded,
	.paper.rounded canvas {
		border-radius: var(--r);
	}

	.paper.round,
	.paper.round canvas {
		border-radius: 50%;
	}

	canvas {
		position: absolute;
		inset: 0;
		width: 100%;
		height: 100%;
		display: block;
	}

	canvas.dots {
		image-rendering: pixelated;
	}

	.guides {
		position: absolute;
		inset: 0;
		width: 100%;
		height: 100%;
		pointer-events: none;
		overflow: visible;
	}

	.safe {
		fill: none;
		stroke: #2f6fe4;
		stroke-opacity: 0.35;
		stroke-dasharray: 4 3;
		stroke-width: 1;
	}

	.hatch {
		fill: #c2362b;
		fill-opacity: 0.25;
	}

	.grid-line {
		fill: #2f6fe4;
		fill-opacity: 0.16;
	}

	.snap {
		stroke: #e8542b;
		stroke-width: 1;
	}

	.overlay {
		position: absolute;
		inset: 0;
	}

	.box {
		position: absolute;
		cursor: move;
		outline: 1px dashed transparent;
		touch-action: none;
	}

	.box:hover {
		outline-color: color-mix(in oklab, var(--select), transparent 40%);
	}

	.box.selected {
		outline: 1.5px solid var(--select);
	}

	/* The hollow frame lets the pointer through, except on its border and handles. */
	.box.hollow {
		pointer-events: none;
	}

	/* A locked background must not be in the way of what is on it; it is picked in the layers list. */
	.box.locked {
		pointer-events: none;
	}

	.box.locked.selected {
		outline-style: dashed;
	}

	.border-hit {
		position: absolute;
		inset: 0;
		width: 100%;
		height: 100%;
		overflow: visible;
	}

	.border-hit > * {
		fill: none;
		stroke: transparent;
		pointer-events: stroke;
	}

	.group,
	.marquee {
		position: absolute;
		pointer-events: none;
	}

	.group {
		outline: 1px dashed var(--select);
		outline-offset: 4px;
	}

	.marquee {
		border: 1px solid var(--select);
		background: color-mix(in oklab, var(--select), transparent 88%);
	}

	.handle {
		pointer-events: auto;
		position: absolute;
		width: 10px;
		height: 10px;
		background: #fff;
		border: 1.5px solid var(--select);
		border-radius: 2px;
		touch-action: none;
	}

	.handle.nw { left: -5px; top: -5px; cursor: nwse-resize; }
	.handle.n { left: calc(50% - 5px); top: -5px; cursor: ns-resize; }
	.handle.ne { right: -5px; top: -5px; cursor: nesw-resize; }
	.handle.e { right: -5px; top: calc(50% - 5px); cursor: ew-resize; }
	.handle.se { right: -5px; bottom: -5px; cursor: nwse-resize; }
	.handle.s { left: calc(50% - 5px); bottom: -5px; cursor: ns-resize; }
	.handle.sw { left: -5px; bottom: -5px; cursor: nesw-resize; }
	.handle.w { left: -5px; top: calc(50% - 5px); cursor: ew-resize; }

	.empty-hint {
		position: absolute;
		left: 50%;
		bottom: 64px;
		transform: translateX(-50%);
		padding: 6px 12px;
		border-radius: 999px;
		background: var(--panel);
		color: var(--muted);
		font-size: 13px;
		box-shadow: var(--shadow);
		pointer-events: none;
		white-space: nowrap;
	}

	.toolbar {
		position: absolute;
		left: 12px;
		right: 12px;
		bottom: 12px;
		/* Equal side columns keep the middle control in the centre of the stage. */
		display: grid;
		grid-template-columns: 1fr auto 1fr;
		align-items: center;
		gap: 8px;
		pointer-events: none;
	}

	.toolbar > * {
		pointer-events: auto;
		background: var(--panel);
		border-radius: 10px;
		box-shadow: var(--shadow);
		padding: 3px;
	}

	.toolbar > :first-child {
		justify-self: start;
	}

	.toolbar > :last-child {
		justify-self: end;
	}

	.view {
		display: flex;
		align-items: center;
		gap: 3px;
	}

	.view .segmented {
		padding: 0;
		border: 0;
		background: transparent;
	}

	.sep {
		align-self: stretch;
		width: 1px;
		margin: 5px 2px;
		background: var(--line);
	}

	.orient button {
		padding: 0 8px;
	}

	.table-frame {
		position: absolute;
		left: 50%;
		top: 50%;
		pointer-events: none;
	}

	.cell-sel {
		position: absolute;
		outline: 2px solid var(--select);
		outline-offset: -2px;
		background: color-mix(in oklab, var(--select), transparent 88%);
	}

	.divider {
		position: absolute;
		pointer-events: auto;
		touch-action: none;
	}

	.divider.col {
		top: 0;
		bottom: 0;
		width: 9px;
		margin-left: -4.5px;
		cursor: col-resize;
	}

	.divider.row {
		left: 0;
		right: 0;
		height: 9px;
		margin-top: -4.5px;
		cursor: row-resize;
	}

	.divider:hover {
		background: color-mix(in oklab, var(--select), transparent 60%);
	}

	.mode button {
		padding: 0 10px;
		font-size: 13px;
	}

	.zoom {
		min-width: 56px;
		font-variant-numeric: tabular-nums;
	}

	@media (max-width: 640px) {
		.viewport {
			padding: 16px 16px 64px;
		}

		.toolbar {
			left: 8px;
			right: 8px;
			bottom: 8px;
			gap: 4px;
		}

		.mode button {
			padding: 0 6px;
			font-size: 12px;
		}

		.toolbar .row {
			gap: 0;
		}

		/* No room to zoom here; only the way back to fit is left, when it is needed. */
		.zoom-in,
		.zoom-out,
		.zoom,
		.fitted {
			display: none;
		}
	}

	/* The narrowest phones: the mode buttons keep only their text. */
	@media (max-width: 385px) {
		.mode :global(.icon) {
			display: none;
		}
	}
</style>
