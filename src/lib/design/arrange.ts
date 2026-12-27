/** Geometry for selecting, aligning and snapping elements. Everything is in millimetres. */
import type { DesignElement } from './model';

export interface Box {
	x: number;
	y: number;
	w: number;
	h: number;
}

export type AlignEdge = 'left' | 'center' | 'right' | 'top' | 'middle' | 'bottom';
export type Axis = 'x' | 'y';

/** The smallest box around all `items`. */
export function boundsOf(items: Box[]): Box {
	if (!items.length) return { x: 0, y: 0, w: 0, h: 0 };
	const x = Math.min(...items.map((b) => b.x));
	const y = Math.min(...items.map((b) => b.y));
	return { x, y, w: Math.max(...items.map((b) => b.x + b.w)) - x, h: Math.max(...items.map((b) => b.y + b.h)) - y };
}

/** Split into what moves as one: the elements of a group together, every other element by itself. */
export function unitsOf(els: DesignElement[]): DesignElement[][] {
	const units = new Map<string, DesignElement[]>();
	for (const el of els) {
		const key = el.group ? `group ${el.group}` : el.id;
		units.set(key, [...(units.get(key) ?? []), el]);
	}
	return [...units.values()];
}

/** Where `b` goes when its `edge` lines up with the same edge of `frame`. */
export function alignedTo(b: Box, frame: Box, edge: AlignEdge): { x: number; y: number } {
	switch (edge) {
		case 'left':
			return { x: frame.x, y: b.y };
		case 'center':
			return { x: frame.x + (frame.w - b.w) / 2, y: b.y };
		case 'right':
			return { x: frame.x + frame.w - b.w, y: b.y };
		case 'top':
			return { x: b.x, y: frame.y };
		case 'middle':
			return { x: b.x, y: frame.y + (frame.h - b.h) / 2 };
		case 'bottom':
			return { x: b.x, y: frame.y + frame.h - b.h };
	}
}

/**
 * Positions along `axis` that spread `items` over `frame` with equal gaps, in the order they are
 * now. The outer ones touch the frame; the gap is negative when they don't fit side by side.
 */
export function distributed(items: Box[], frame: Box, axis: Axis): number[] {
	const size = axis === 'x' ? 'w' : 'h';
	const order = items.map((_, i) => i).sort((a, b) => items[a][axis] + items[a][size] / 2 - (items[b][axis] + items[b][size] / 2));
	const gap = (frame[size] - items.reduce((sum, b) => sum + b[size], 0)) / Math.max(1, items.length - 1);
	const out = items.map((b) => b[axis]);
	let at = frame[axis];
	for (const i of order) {
		out[i] = at;
		at += items[i][size] + gap;
	}
	return out;
}

/** A frame with nothing inside its border: what is behind it stays reachable through it. */
export const isHollow = (el: DesignElement) => el.type === 'shape' && el.shape !== 'line' && !el.fill && !el.invert;

/** The selection rectangle touches the element. Inside a hollow frame it doesn't touch the frame. */
export function marqueeHits(el: DesignElement, m: Box): boolean {
	if (m.x > el.x + el.w || m.x + m.w < el.x || m.y > el.y + el.h || m.y + m.h < el.y) return false;
	if (el.type !== 'shape' || !isHollow(el)) return true;
	const rx = el.w / 2 - el.thickness;
	const ry = el.h / 2 - el.thickness;
	if (rx <= 0 || ry <= 0) return true;
	const cx = el.x + el.w / 2;
	const cy = el.y + el.h / 2;
	// The rectangle's farthest reach from the frame's centre, as a fraction of the frame's inside.
	const dx = Math.max(cx - m.x, m.x + m.w - cx) / rx;
	const dy = Math.max(cy - m.y, m.y + m.h - cy) / ry;
	return el.shape === 'ellipse' ? Math.hypot(dx, dy) >= 1 : Math.max(dx, dy) >= 1;
}

/**
 * Snap a span (start, size) to the closest of `targets` with its start, middle or end. Null when
 * none is within `threshold`.
 */
export function snapSpan(start: number, size: number, targets: number[], threshold: number): { start: number; at: number } | null {
	let best: { start: number; at: number } | null = null;
	for (const off of [0, size / 2, size]) {
		for (const at of targets) {
			const d = Math.abs(start + off - at);
			if (d <= threshold && (!best || d < Math.abs(best.start - start) - 1e-9)) best = { start: at - off, at };
		}
	}
	return best;
}
