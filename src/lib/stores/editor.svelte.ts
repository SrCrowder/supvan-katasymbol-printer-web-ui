import { newId, parseGuides, type DesignElement, type ElementGeometry, type Guides } from '../design/model';
import { alignedTo, boundsOf, distributed, unitsOf, type AlignEdge, type Axis, type Box } from '../design/arrange';
import { defaultSeries, parseSeries, type Series } from '../design/series';
import type { Family, LabelSpec } from '../printer/types';
import { arrange, type AlignTo } from './arrange.svelte';
import { printer } from './printer.svelte';

const STORAGE_KEY = 'katasymbol-web:v1';

export type Orientation = 'portrait' | 'landscape';

/** A complete label design: what templates save and load. */
export interface LabelDesign {
	label: LabelSpec;
	/**
	 * The printer family the label belongs to: a label only exists in its own family's catalog.
	 * Absent in templates saved before it was recorded.
	 */
	family?: Family;
	orientation: Orientation;
	elements: DesignElement[];
	/** Guide lines, when there are any. Never printed. */
	guides?: Guides;
	/** Serial numbers or a list to print the design with, when it is on. */
	series?: Series;
}

/** How a label comes in its own frame (lengthMm x widthMm); square counts as landscape. */
export const nativeOrientation = (label: LabelSpec): Orientation => (label.lengthMm >= label.widthMm ? 'landscape' : 'portrait');

/** The orientation in which `label` is edited turned, or not turned. */
const orientationWhen = (label: LabelSpec, turned: boolean): Orientation => {
	const native = nativeOrientation(label);
	return turned ? (native === 'landscape' ? 'portrait' : 'landscape') : native;
};

/**
 * The label turned a quarter turn, as the editor shows it in the other orientation. The editor's
 * top-left is the label's top-right: the printed bitmap is the view turned 90 degrees clockwise.
 * Paper direction flips too, so the design axis across the print head stays right.
 */
export function turnedLabel(label: LabelSpec): LabelSpec {
	const p = label.padding;
	return {
		...label,
		lengthMm: label.widthMm,
		widthMm: label.lengthMm,
		paperDirection: label.paperDirection === 0 ? 1 : 0,
		padding: { left: p.top, top: p.right, right: p.bottom, bottom: p.left }
	};
}

interface Saved {
	label: LabelSpec;
	labelAuto: boolean;
	elements: DesignElement[];
	density: number;
	copies: number;
	offsetX?: number;
	offsetY?: number;
	/** Orientation chosen per label id; labels without an entry are edited as they come. */
	orientations?: Record<string, Orientation>;
	guides?: Guides;
	guidesVisible?: boolean;
	guidesLocked?: boolean;
	series?: Series;
}

/** T53116, a common 40 x 30 mm T50 label, until the printer reports what is loaded. */
function defaultLabel(): LabelSpec {
	return {
		id: '5497',
		name: 'T53116',
		text: '40mm*30mm T53116E',
		lengthMm: 40,
		widthMm: 30,
		paperDirection: 1,
		paperType: 1,
		gap: 3,
		padding: { top: 1, bottom: 1, left: 1, right: 1 },
		extra: { ShapeType: 1 }
	};
}

function load(): Partial<Saved> {
	try {
		const raw = localStorage.getItem(STORAGE_KEY);
		return raw ? JSON.parse(raw) : {};
	} catch {
		return {};
	}
}

const clone = <T>(v: T): T => JSON.parse(JSON.stringify(v));

class EditorStore {
	label = $state<LabelSpec>(defaultLabel());
	/** Follow the label detected in the printer. */
	labelAuto = $state(true);
	elements = $state<DesignElement[]>([]);
	/** The selected elements; `selectedId` is for the places that work on a single one. */
	selectedIds = $state<string[]>([]);
	/** Guide lines in the editor's frame (see `Guides`). Never printed. */
	guides = $state<Guides>({ v: [], h: [] });
	/** Show the rulers and guides. Hidden guides don't attract elements either. */
	guidesVisible = $state(true);
	/** Locked guides can't be dragged. */
	guidesLocked = $state(false);
	/** What changes from label to label when printing a series (see `design/series.ts`). */
	series = $state<Series>(defaultSeries());
	density = $state(4);
	copies = $state(1);
	cutType = $state(0);
	/** Print position offsets in the official dialog's units (4 dots per step, -48..48). */
	offsetX = $state(0);
	offsetY = $state(0);
	/** Bumped when the text field for a new element should grab focus. */
	focusRequest = $state(0);
	/** When set, the next icon picked replaces this icon element instead of adding one. */
	iconReplaceTarget = $state<string | null>(null);
	/** Orientation chosen per label id (see `orientation`). */
	orientations = $state<Record<string, Orientation>>({});
	/** Cell being edited in the selected table, as grid row/column. */
	tableCell = $state<{ id: string; r: number; c: number } | null>(null);
	/** Bumped when the selected table cell's text field should grab focus. */
	cellFocusRequest = $state(0);

	/** Layers copied with Ctrl/Cmd+C, kept in memory for pasting. */
	private clipboard: DesignElement[] = [];

	private past: string[] = [];
	private future: string[] = [];
	canUndo = $state(false);
	canRedo = $state(false);
	private saveTimer: ReturnType<typeof setTimeout> | null = null;

	constructor() {
		const s = load();
		if (s.label) this.label = s.label;
		if (typeof s.labelAuto === 'boolean') this.labelAuto = s.labelAuto;
		if (Array.isArray(s.elements)) this.elements = s.elements;
		if (s.density) this.density = s.density;
		if (s.copies) this.copies = s.copies;
		if (typeof s.offsetX === 'number') this.offsetX = s.offsetX;
		if (typeof s.offsetY === 'number') this.offsetY = s.offsetY;
		if (s.orientations && typeof s.orientations === 'object') this.orientations = s.orientations;
		this.guides = parseGuides(s.guides);
		if (typeof s.guidesVisible === 'boolean') this.guidesVisible = s.guidesVisible;
		if (typeof s.guidesLocked === 'boolean') this.guidesLocked = s.guidesLocked;
		this.series = parseSeries(s.series);
	}

	/** The selected element's id, or null when none or several are selected. */
	get selectedId(): string | null {
		return this.selectedIds.length === 1 ? this.selectedIds[0] : null;
	}

	set selectedId(id: string | null) {
		this.selectedIds = id ? [id] : [];
	}

	/** The selected element, when it is the only one. */
	get selected(): DesignElement | undefined {
		return this.elements.find((e) => e.id === this.selectedId);
	}

	/** All selected elements, back to front. */
	get selection(): DesignElement[] {
		return this.elements.filter((e) => this.selectedIds.includes(e.id));
	}

	/** The selected elements that aren't locked: the ones that can be moved or deleted. */
	get movable(): DesignElement[] {
		return this.selection.filter((e) => !e.locked);
	}

	/** `ids` and everything grouped with them. */
	withGroups(ids: string[]): string[] {
		const groups = new Set(this.elements.flatMap((e) => (e.group && ids.includes(e.id) ? [e.group] : [])));
		return this.elements.filter((e) => ids.includes(e.id) || (e.group && groups.has(e.group))).map((e) => e.id);
	}

	/** Add an element (with its group) to the selection, or take it out. */
	toggleSelected(id: string) {
		const ids = this.withGroups([id]);
		const rest = this.selectedIds.filter((x) => !ids.includes(x));
		this.selectedIds = this.selectedIds.includes(id) ? rest : [...rest, ...ids];
	}

	/** Select everything that isn't locked. */
	selectAll() {
		this.selectedIds = this.elements.filter((e) => !e.locked).map((e) => e.id);
	}

	/** Lock or unlock elements. A group is locked as a whole, so that it can't come apart. */
	setLocked(ids: string[], on: boolean) {
		const all = this.withGroups(ids);
		const els = this.elements.filter((e) => all.includes(e.id) && !!e.locked !== on);
		if (!els.length) return;
		this.checkpoint();
		for (const el of els) {
			if (on) el.locked = true;
			else delete el.locked;
		}
		this.persist();
	}

	/** Everything selected is locked. */
	get selectionLocked(): boolean {
		return this.selection.length > 0 && !this.movable.length;
	}

	/** Lock the selection, or unlock it when all of it is locked. */
	toggleLock() {
		this.setLocked(this.selectedIds, !this.selectionLocked);
	}

	/** Several elements that aren't one group already. A locked one would hold back the rest of a group. */
	get canGroup(): boolean {
		return this.selection.every((e) => !e.locked) && unitsOf(this.selection).length > 1;
	}

	get canUngroup(): boolean {
		return this.selection.some((e) => e.group);
	}

	/** Make the selection one group. Groups in it become part of the new one. */
	group() {
		if (!this.canGroup) return;
		this.checkpoint();
		const id = newId();
		for (const el of this.selection) el.group = id;
		this.dropLoneGroups();
		this.persist();
	}

	/** Break up the groups in the selection. */
	ungroup() {
		if (!this.canUngroup) return;
		this.checkpoint();
		const ids = this.withGroups(this.selectedIds);
		for (const el of this.elements) if (ids.includes(el.id)) delete el.group;
		this.persist();
	}

	/** A group that is down to one element is no longer a group. */
	private dropLoneGroups() {
		for (const unit of unitsOf(this.elements)) if (unit.length === 1) delete unit[0].group;
	}

	/** Orientation the label is edited in. */
	get orientation(): Orientation {
		return this.orientations[this.label.id] ?? nativeOrientation(this.label);
	}

	/** The editor shows the label turned a quarter turn; the bitmap is turned back for printing. */
	get turned(): boolean {
		return this.isTurned(this.label);
	}

	/** The label in editor coordinates: what all element geometry is relative to. */
	get view(): LabelSpec {
		return this.viewOf(this.label);
	}

	private isTurned(label: LabelSpec, orientations = this.orientations) {
		const o = orientations[label.id];
		return !!o && o !== nativeOrientation(label);
	}

	private viewOf(label: LabelSpec, orientations = this.orientations): LabelSpec {
		return this.isTurned(label, orientations) ? turnedLabel(label) : label;
	}

	/** The current design, detached from the store. */
	get design(): LabelDesign {
		const guides = $state.snapshot(this.guides) as Guides;
		return {
			label: $state.snapshot(this.label) as LabelSpec,
			family: printer.family,
			orientation: this.orientation,
			elements: $state.snapshot(this.elements) as DesignElement[],
			...(guides.v.length || guides.h.length ? { guides } : {}),
			...(this.series.mode !== 'off' ? { series: $state.snapshot(this.series) as Series } : {})
		};
	}

	/**
	 * Replace the design with a saved one (undoable). A template for another label pins that label,
	 * so it opens as saved instead of being refitted to the label in the printer.
	 */
	loadDesign(d: LabelDesign) {
		this.checkpoint();
		// Design for the family the label is from. Under another family the label isn't in the
		// catalog, and the label picker would swap it for one that is (rescaling the design) the
		// next time the page loads.
		if (d.family) printer.setPreferredFamily(d.family);
		if (d.label.id !== this.label.id) this.labelAuto = false;
		this.label = clone(d.label);
		this.orientations = { ...this.orientations, [d.label.id]: d.orientation };
		this.elements = clone(d.elements);
		this.guides = parseGuides(d.guides);
		this.series = parseSeries(d.series);
		this.selectedId = null;
		this.tableCell = null;
		this.persist();
	}

	/**
	 * Edit the label in portrait or landscape. The first time, the design is scaled to fit the
	 * turned label and centered, like switching labels; switching back restores it (see
	 * `turnElements`). The choice is remembered for this label.
	 */
	setOrientation(o: Orientation) {
		if (o === this.orientation) return;
		this.checkpoint();
		const old = this.view;
		this.orientations = { ...this.orientations, [this.label.id]: o };
		this.turnElements(old, this.view);
		this.persist();
	}

	persist() {
		if (this.saveTimer) clearTimeout(this.saveTimer);
		this.saveTimer = setTimeout(() => {
			const data: Saved = {
				label: $state.snapshot(this.label) as LabelSpec,
				labelAuto: this.labelAuto,
				elements: $state.snapshot(this.elements) as DesignElement[],
				density: this.density,
				copies: this.copies,
				offsetX: this.offsetX,
				offsetY: this.offsetY,
				orientations: $state.snapshot(this.orientations),
				guides: $state.snapshot(this.guides) as Guides,
				guidesVisible: this.guidesVisible,
				guidesLocked: this.guidesLocked,
				series: $state.snapshot(this.series) as Series
			};
			try {
				localStorage.setItem(STORAGE_KEY, JSON.stringify(data));
			} catch {
				// Storage unavailable (private mode, quota); the design just won't persist.
			}
		}, 300);
	}

	private snapshot() {
		return JSON.stringify({
			elements: $state.snapshot(this.elements),
			guides: $state.snapshot(this.guides),
			series: $state.snapshot(this.series),
			label: $state.snapshot(this.label),
			orientations: $state.snapshot(this.orientations),
			labelAuto: this.labelAuto,
			family: printer.preferredFamily
		});
	}

	/** Record the current state before a change, for undo. */
	checkpoint() {
		this.past.push(this.snapshot());
		if (this.past.length > 100) this.past.shift();
		this.future = [];
		this.canUndo = true;
		this.canRedo = false;
	}

	private restore(raw: string) {
		const s = JSON.parse(raw);
		// Following the printer's label, and the printer family, go with the label: a step that
		// changes the label (opening a template, picking another one) also brings those back.
		if (s.label.id !== this.label.id) {
			if (typeof s.labelAuto === 'boolean') this.labelAuto = s.labelAuto;
			if (s.family) printer.setPreferredFamily(s.family);
		}
		this.elements = s.elements;
		this.guides = parseGuides(s.guides);
		this.series = parseSeries(s.series);
		this.label = s.label;
		if (s.orientations) this.orientations = s.orientations;
		this.selectedIds = this.selectedIds.filter((id) => this.elements.some((e) => e.id === id));
		this.persist();
	}

	undo() {
		const prev = this.past.pop();
		if (!prev) return;
		this.future.push(this.snapshot());
		this.restore(prev);
		this.canUndo = this.past.length > 0;
		this.canRedo = true;
	}

	redo() {
		const next = this.future.pop();
		if (!next) return;
		this.past.push(this.snapshot());
		this.restore(next);
		this.canRedo = this.future.length > 0;
		this.canUndo = true;
	}

	add(el: DesignElement, focus = false) {
		this.addAll([el]);
		if (focus) this.focusRequest++;
	}

	private addAll(els: DesignElement[]) {
		this.checkpoint();
		this.elements.push(...els);
		this.selectedIds = els.map((e) => e.id);
		this.persist();
	}

	update(id: string, patch: Partial<DesignElement>, record = true) {
		const el = this.elements.find((e) => e.id === id);
		if (!el) return;
		if (record) this.checkpoint();
		Object.assign(el, patch);
		this.persist();
	}

	/** Delete the selected elements, except the locked ones. */
	remove() {
		const ids = this.movable.map((e) => e.id);
		if (!ids.length) return;
		this.checkpoint();
		this.elements = this.elements.filter((e) => !ids.includes(e.id));
		this.dropLoneGroups();
		this.selectedIds = this.selectedIds.filter((id) => !ids.includes(id));
		this.persist();
	}

	/**
	 * Copies of `els` with fresh ids, nudged down-right together but kept on the label. Copies of a
	 * group are a group of their own, and copies of locked elements can be moved.
	 */
	private offsetCopies(els: DesignElement[]): DesignElement[] {
		const box = boundsOf(els);
		const dx = Math.min(2, this.view.lengthMm - box.w - box.x);
		const dy = Math.min(2, this.view.widthMm - box.h - box.y);
		return unitsOf(els)
			.flatMap((unit) => {
				const group = unit.length > 1 ? newId() : undefined;
				return unit.map((el) => {
					const copy = { ...clone(el), id: newId(), x: el.x + dx, y: el.y + dy };
					delete copy.locked;
					if (group) copy.group = group;
					else delete copy.group;
					return { copy, z: els.indexOf(el) };
				});
			})
			.sort((a, b) => a.z - b.z)
			.map(({ copy }) => copy);
	}

	duplicate() {
		if (this.selection.length) this.addAll(this.offsetCopies($state.snapshot(this.selection) as DesignElement[]));
	}

	copy() {
		if (this.selection.length) this.clipboard = $state.snapshot(this.selection) as DesignElement[];
	}

	/** Paste the copied layers. Each paste steps further from the last, so repeats don't stack. */
	paste() {
		if (!this.clipboard.length) return;
		const copies = this.offsetCopies(this.clipboard);
		this.clipboard = clone(copies);
		this.addAll(copies);
	}

	/** Move the selected elements together. */
	nudge(dx: number, dy: number) {
		const els = this.movable;
		if (!els.length) return;
		this.checkpoint();
		for (const el of els) {
			el.x += dx;
			el.y += dy;
		}
		this.persist();
	}

	/** What the current selection is aligned to. */
	get alignTo(): AlignTo {
		return this.alignsMany ? arrange.settings.alignTo : arrange.settings.alignOneTo;
	}

	/** More than one thing is selected to align; a group counts as one. */
	get alignsMany(): boolean {
		return unitsOf(this.selection).length > 1;
	}

	/** What `align` lines up with; `els` are the elements that make up the selection's bounds. */
	private alignFrame(els: DesignElement[]): Box {
		const { lengthMm: w, widthMm: h, padding: p } = this.view;
		if (this.alignTo === 'selection') return boundsOf(els);
		if (this.alignTo === 'label') return { x: 0, y: 0, w, h };
		return { x: p.left, y: p.top, w: w - p.left - p.right, h: h - p.top - p.bottom };
	}

	/** Move the elements of a unit (see `unitsOf`) together, so that its bounds start at `to`. */
	private moveUnit(unit: DesignElement[], to: { x?: number; y?: number }) {
		const box = boundsOf(unit);
		for (const el of unit) {
			el.x += (to.x ?? box.x) - box.x;
			el.y += (to.y ?? box.y) - box.y;
		}
	}

	/**
	 * Line up each selected element or group with an edge or the centre of the frame they are
	 * aligned to. Locked elements stay put, but the others can be aligned to them.
	 */
	align(edge: AlignEdge) {
		const units = unitsOf(this.movable);
		if (!units.length) return;
		const frame = this.alignFrame(this.selection);
		this.checkpoint();
		for (const unit of units) this.moveUnit(unit, alignedTo(boundsOf(unit), frame, edge));
		this.persist();
	}

	/** Between themselves the outer two stay put, so it takes a third to have something to space. */
	get canDistribute(): boolean {
		return unitsOf(this.movable).length >= (this.alignTo === 'selection' ? 3 : 2);
	}

	/** Leave equal gaps between the selected elements and groups along an axis. */
	distribute(axis: Axis) {
		if (!this.canDistribute) return;
		const units = unitsOf(this.movable);
		const at = distributed(units.map(boundsOf), this.alignFrame(this.movable), axis);
		this.checkpoint();
		units.forEach((unit, i) => this.moveUnit(unit, { [axis]: at[i] }));
		this.persist();
	}

	reorder(id: string, dir: 'up' | 'down' | 'top' | 'bottom') {
		const i = this.elements.findIndex((e) => e.id === id);
		if (i < 0) return;
		this.checkpoint();
		const [el] = this.elements.splice(i, 1);
		const j = dir === 'top' ? this.elements.length : dir === 'bottom' ? 0 : dir === 'up' ? Math.min(this.elements.length, i + 1) : Math.max(0, i - 1);
		this.elements.splice(j, 0, el);
		this.persist();
	}

	clear() {
		if (!this.elements.length) return;
		this.checkpoint();
		this.elements = [];
		this.selectedId = null;
		this.persist();
	}

	/** The guides elements snap to: those showing on the label. */
	get activeGuides(): Guides {
		if (!this.guidesVisible) return { v: [], h: [] };
		const on = (list: number[], size: number) => list.filter((p) => p >= 0 && p <= size);
		return { v: on(this.guides.v, this.view.lengthMm), h: on(this.guides.h, this.view.widthMm) };
	}

	addGuide(axis: keyof Guides, pos: number) {
		this.checkpoint();
		this.guides[axis].push(pos);
		this.persist();
	}

	moveGuide(axis: keyof Guides, i: number, pos: number) {
		if (this.guides[axis][i] === pos) return;
		this.checkpoint();
		this.guides[axis][i] = pos;
		this.persist();
	}

	removeGuide(axis: keyof Guides, i: number) {
		this.checkpoint();
		this.guides[axis].splice(i, 1);
		this.persist();
	}

	clearGuides() {
		this.checkpoint();
		this.guides = { v: [], h: [] };
		this.persist();
	}

	setGuidesVisible(on: boolean) {
		this.guidesVisible = on;
		this.persist();
	}

	setGuidesLocked(on: boolean) {
		this.guidesLocked = on;
		this.persist();
	}

	setSeries(patch: Partial<Series>, record = true) {
		if (record) this.checkpoint();
		Object.assign(this.series, patch);
		this.persist();
	}

	/**
	 * Move the guides along when the design is scaled by `s` about the label's centre, so they stay
	 * where the elements are. Without elements they keep their relative place, which loses nothing
	 * when the label is switched back.
	 */
	private fitGuides(old: LabelSpec, next: LabelSpec, s: number) {
		const fit = (from: number, to: number) => (p: number) => (this.elements.length ? p * s + (to - from * s) / 2 : (p * to) / from);
		this.guides = {
			v: this.guides.v.map(fit(old.lengthMm, next.lengthMm)),
			h: this.guides.h.map(fit(old.widthMm, next.widthMm))
		};
	}

	/**
	 * Resize the label without scaling the design (a roll label cut to another length): the
	 * elements keep their size and stay centered.
	 */
	resizeLabel(label: LabelSpec) {
		if (this.label.lengthMm === label.lengthMm && this.label.widthMm === label.widthMm) return;
		const old = this.view;
		const turned = this.turned;
		const next = turned ? turnedLabel(label) : label;
		this.checkpoint();
		this.keepTurned(label, turned);
		const dx = (next.lengthMm - old.lengthMm) / 2;
		const dy = (next.widthMm - old.widthMm) / 2;
		for (const el of this.elements) {
			el.x += dx;
			el.y += dy;
		}
		this.guides = { v: this.guides.v.map((p) => p + dx), h: this.guides.h.map((p) => p + dy) };
		this.label = label;
		this.persist();
	}

	/** Switch label, scaling the layout uniformly so it keeps its composition. */
	setLabel(label: LabelSpec, auto = this.labelAuto) {
		const old = this.label;
		if (old.id === label.id && old.lengthMm === label.lengthMm && old.widthMm === label.widthMm) {
			this.labelAuto = auto;
			this.label = label;
			this.persist();
			return;
		}
		// Before labelAuto changes, so undo brings it back along with the label.
		this.checkpoint();
		this.labelAuto = auto;
		const from = this.viewOf(old);
		if (label.id === old.id) {
			// The same label at another size, e.g. a roll back at its catalog length.
			this.keepTurned(label, this.turned);
		} else if (this.elements.length || this.orientations[old.id]) {
			// Another label: keep editing the design the way it is laid out, instead of showing the
			// new label however it was last shown, which would rescale the design to a differently
			// shaped frame. An empty label that was never turned has nothing to keep and opens as
			// it comes.
			this.orientations = { ...this.orientations, [label.id]: this.carriedOrientation(old, label) };
		}
		this.fitElements(from, this.viewOf(label));
		this.label = label;
		this.persist();
	}

	/**
	 * Keep `label`, the current label at a new size, turned or not as it is now. The stored
	 * orientation says portrait or landscape, and which of the two is the label's own flips when
	 * its length crosses its width; without this a shortened roll would suddenly count as turned
	 * and print sideways.
	 */
	private keepTurned(label: LabelSpec, turned: boolean) {
		if (turned || this.orientations[label.id]) this.orientations = { ...this.orientations, [label.id]: orientationWhen(label, turned) };
	}

	/** The orientation for `next` that continues the one `old` (the current label) is edited in. */
	private carriedOrientation(old: LabelSpec, next: LabelSpec): Orientation {
		const square = (l: LabelSpec) => l.lengthMm === l.widthMm;
		// Same shape on screen: portrait stays portrait.
		if (!square(old) && !square(next)) return this.orientation;
		// A square label looks the same both ways, so keep whether the design is printed turned.
		return orientationWhen(next, this.turned);
	}

	/** Scale the layout uniformly from one editor frame to another, keeping its composition. */
	private fitElements(old: LabelSpec, next: LabelSpec) {
		const s = Math.min(next.lengthMm / old.lengthMm, next.widthMm / old.widthMm);
		const dx = (next.lengthMm - old.lengthMm * s) / 2;
		const dy = (next.widthMm - old.widthMm * s) / 2;
		if (!Number.isFinite(s) || s <= 0 || (Math.abs(s - 1) <= 1e-6 && !dx && !dy)) return;
		for (const el of this.elements) scaleElement(el, s, dx, dy);
		this.fitGuides(old, next, s);
	}

	/**
	 * Lay the design out in the label's other orientation. Scaling it to fit on every switch would
	 * shrink it each time (both directions scale down), so each element records where it was:
	 * one that hasn't been moved or resized since the last switch goes back there exactly, and
	 * switching back and forth loses nothing. The rest (a first switch, new and changed elements)
	 * are scaled by the same factor as the restored ones, so the design stays in proportion, or
	 * to fit the turned label when nothing is restored.
	 */
	private turnElements(old: LabelSpec, next: LabelSpec) {
		const from: [number, number] = [old.lengthMm, old.widthMm];
		const to: [number, number] = [next.lengthMm, next.widthMm];
		const before = this.elements.map(geometryOf);
		const restore = this.elements.map((el, i) => {
			const t = el.turn;
			const usable =
				t && Array.isArray(t.view) && t.view[0] === from[0] && t.view[1] === from[1] && isGeometryLike(t.at, before[i]) && isGeometryLike(t.back, before[i]);
			return usable && sameGeometry(t.at, before[i]) ? t.back : null;
		});
		// The restored elements' own scale; the middle one, in case some were shrunk to stay on the label.
		const ratios = restore.flatMap((g, i) => (g && before[i].w > 0 && g.w > 0 ? [g.w / before[i].w] : [])).sort((a, b) => a - b);
		let s = ratios.length ? ratios[ratios.length >> 1] : Math.min(to[0] / from[0], to[1] / from[1]);
		if (!Number.isFinite(s) || s <= 0) s = 1;
		this.elements.forEach((el, i) => {
			const back = restore[i];
			if (back) {
				setGeometry(el, back);
			} else {
				// About the label's centre, like fitElements.
				scaleElement(el, s, (to[0] - from[0] * s) / 2, (to[1] - from[1] * s) / 2);
				if (isOnLabel(before[i], from)) keepOnLabel(el, to);
			}
			el.turn = { view: to, at: geometryOf(el), back: before[i] };
		});
		this.fitGuides(old, next, s);
	}
}

/** Scale an element by `s` about the origin and move it by (dx, dy). */
function scaleElement(el: DesignElement, s: number, dx: number, dy: number) {
	el.x = el.x * s + dx;
	el.y = el.y * s + dy;
	el.w *= s;
	el.h *= s;
	if (el.type === 'text' && !el.fit) el.size = Math.max(4, Math.round(el.size * s * 2) / 2);
	if (el.type === 'shape') el.thickness = Math.max(0.2, el.thickness * s);
	if (el.type === 'table') {
		el.size = Math.max(3, Math.round(el.size * s * 2) / 2);
		el.borderWidth = Math.max(0.15, el.borderWidth * s);
		el.padding *= s;
	}
}

const GEOMETRY_KEYS = ['x', 'y', 'w', 'h', 'size', 'thickness', 'borderWidth', 'padding'] as const;

/** Everything `scaleElement` changes. */
function geometryOf(el: DesignElement): ElementGeometry {
	const g: ElementGeometry = { x: el.x, y: el.y, w: el.w, h: el.h };
	if (el.type === 'text' || el.type === 'table') g.size = el.size;
	if (el.type === 'shape') g.thickness = el.thickness;
	if (el.type === 'table') {
		g.borderWidth = el.borderWidth;
		g.padding = el.padding;
	}
	return g;
}

function setGeometry(el: DesignElement, g: ElementGeometry) {
	const target = el as unknown as Record<string, number>;
	for (const k of GEOMETRY_KEYS) if (g[k] !== undefined) target[k] = g[k];
}

/** `g` (possibly read from a file) has finite numbers for exactly the fields `like` has. */
function isGeometryLike(g: unknown, like: ElementGeometry): g is ElementGeometry {
	if (!g || typeof g !== 'object') return false;
	const v = g as Record<string, unknown>;
	return GEOMETRY_KEYS.every((k) => (like[k] === undefined ? v[k] === undefined : typeof v[k] === 'number' && Number.isFinite(v[k]))) && (v.w as number) >= 0 && (v.h as number) >= 0;
}

const sameGeometry = (a: ElementGeometry, b: ElementGeometry) => GEOMETRY_KEYS.every((k) => Math.abs((a[k] ?? 0) - (b[k] ?? 0)) <= 1e-6);

const isOnLabel = (g: ElementGeometry, [w, h]: [number, number]) => g.x >= -1e-6 && g.y >= -1e-6 && g.x + g.w <= w + 1e-6 && g.y + g.h <= h + 1e-6;

/** Shrink (only when it is larger than the label) and move an element so it lies on the label. */
function keepOnLabel(el: DesignElement, [w, h]: [number, number]) {
	const k = Math.min(1, el.w > 0 ? w / el.w : 1, el.h > 0 ? h / el.h : 1);
	if (k < 1) scaleElement(el, k, (el.x + el.w / 2) * (1 - k), (el.y + el.h / 2) * (1 - k));
	el.x = Math.max(0, Math.min(el.x, w - el.w));
	el.y = Math.max(0, Math.min(el.y, h - el.h));
}

export const editor = new EditorStore();
