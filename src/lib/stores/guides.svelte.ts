import type { Guides } from '../design/model';
import { arrange } from './arrange.svelte';
import { editor } from './editor.svelte';

/** Snapping distance while dragging a guide, in screen pixels. */
const SNAP_PX = 6;

interface GuideDrag {
	axis: keyof Guides;
	/** The guide being moved, or null for a new one pulled out of a ruler. */
	index: number | null;
	/** Position in mm; null while the pointer is off the label, where letting go drops the guide. */
	pos: number | null;
	startX: number;
	startY: number;
	moved: boolean;
}

/** Dragging a guide line: a new one out of a ruler, or one already on the label. */
class GuideDragging {
	/** The design only changes when the pointer is released, so a cancelled drag leaves no trace. */
	current = $state<GuideDrag | null>(null);

	start(e: PointerEvent, axis: keyof Guides, index: number | null = null) {
		if (e.button !== 0) return;
		e.stopPropagation();
		e.preventDefault();
		this.current = { axis, index, pos: index === null ? null : editor.guides[axis][index], startX: e.clientX, startY: e.clientY, moved: false };
		try {
			(e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
		} catch {
			// Pointer already released (e.g. synthetic events).
		}
	}

	move(e: PointerEvent, paper: HTMLElement, scale: number) {
		const d = this.current;
		if (!d) return;
		if (!d.moved && Math.hypot(e.clientX - d.startX, e.clientY - d.startY) < 3) return;
		d.moved = true;
		const rect = paper.getBoundingClientRect();
		const raw = (d.axis === 'v' ? e.clientX - rect.left : e.clientY - rect.top) / scale;
		const size = d.axis === 'v' ? editor.view.lengthMm : editor.view.widthMm;
		const slack = SNAP_PX / scale;
		if (raw < -slack || raw > size + slack) {
			d.pos = null;
			return;
		}
		const near = e.altKey || !arrange.settings.snap ? [] : this.targets(d.axis, size).filter((t) => Math.abs(t - raw) <= slack);
		// Free positions go by tenths of a millimetre, about a printer dot.
		d.pos = near.length ? near.reduce((a, b) => (Math.abs(b - raw) < Math.abs(a - raw) ? b : a)) : Math.max(0, Math.min(size, Math.round(raw * 10) / 10));
	}

	end(e: PointerEvent) {
		const d = this.current;
		this.current = null;
		if (!d?.moved || e.type !== 'pointerup') return;
		if (d.index === null) {
			if (d.pos !== null) editor.addGuide(d.axis, d.pos);
		} else if (d.pos === null) editor.removeGuide(d.axis, d.index);
		else editor.moveGuide(d.axis, d.index, d.pos);
	}

	/** The label's edges and centre, and those of every element. */
	private targets(axis: keyof Guides, size: number): number[] {
		const out = [0, size / 2, size];
		for (const el of editor.elements) {
			const [at, len] = axis === 'v' ? [el.x, el.w] : [el.y, el.h];
			out.push(at, at + len / 2, at + len);
		}
		return out.filter((t) => t >= 0 && t <= size);
	}
}

export const guideDrag = new GuideDragging();
