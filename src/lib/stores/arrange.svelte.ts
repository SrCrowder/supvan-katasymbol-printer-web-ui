/** How elements are aligned and what they snap to: preferences of this browser, not of a design. */
const STORAGE_KEY = 'katasymbol-web:arrange';

/** What a group of elements is aligned to: its own bounds, the label, or the label's margins. */
export type AlignTo = 'selection' | 'label' | 'margins';

export interface ArrangeSettings {
	/** Snap while dragging. */
	snap: boolean;
	/** Snap to the label's edges and centre. */
	snapLabel: boolean;
	snapMargins: boolean;
	/** Snap to the edges and centres of the other elements. */
	snapElements: boolean;
	/** Snap to the guide lines, while they are showing. */
	snapGuides: boolean;
	/** Move in steps of `gridMm`, and show the grid. */
	snapGrid: boolean;
	gridMm: number;
	alignTo: AlignTo;
	/** The same for a single element, which can't be aligned to itself. */
	alignOneTo: Exclude<AlignTo, 'selection'>;
}

const DEFAULTS: ArrangeSettings = {
	snap: true,
	snapLabel: true,
	snapMargins: true,
	snapElements: true,
	snapGuides: true,
	snapGrid: false,
	gridMm: 1,
	alignTo: 'selection',
	alignOneTo: 'label'
};

export const GRID_MIN = 0.25;
export const GRID_MAX = 20;

function load(): ArrangeSettings {
	const out = { ...DEFAULTS };
	try {
		const s = JSON.parse(localStorage.getItem(STORAGE_KEY) ?? '{}');
		for (const k of ['snap', 'snapLabel', 'snapMargins', 'snapElements', 'snapGuides', 'snapGrid'] as const) if (typeof s[k] === 'boolean') out[k] = s[k];
		if (s.gridMm >= GRID_MIN && s.gridMm <= GRID_MAX) out.gridMm = Number(s.gridMm);
		if (['selection', 'label', 'margins'].includes(s.alignTo)) out.alignTo = s.alignTo;
		if (['label', 'margins'].includes(s.alignOneTo)) out.alignOneTo = s.alignOneTo;
	} catch {
		// Storage unavailable or unreadable: the defaults.
	}
	return out;
}

class ArrangeStore {
	settings = $state<ArrangeSettings>(load());

	set(patch: Partial<ArrangeSettings>) {
		Object.assign(this.settings, patch);
		try {
			localStorage.setItem(STORAGE_KEY, JSON.stringify(this.settings));
		} catch {
			// Storage unavailable; the choice lasts until the page closes.
		}
	}
}

export const arrange = new ArrangeStore();
