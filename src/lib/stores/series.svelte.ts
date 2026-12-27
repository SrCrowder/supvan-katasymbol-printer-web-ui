import type { DesignElement } from '../design/model';
import { fillElements, placeholderUse, seriesData } from '../design/series';
import { editor } from './editor.svelte';

/** The labels the editor's series makes, and which one of them is showing. */
class SeriesStore {
	readonly data = $derived(seriesData(editor.series));
	/**
	 * The label showing (from 0) and the ones to print (from 1; null is all of them), for
	 * the series they were chosen in. Any other series, also one that comes with a template or an
	 * undo, shows its first label and prints them all.
	 */
	private chosen = $state<{ of: string; index: number; from: number | null; to: number | null }>({ of: '', index: 0, from: null, to: null });
	private readonly key = $derived(JSON.stringify(editor.series));
	private readonly choice = $derived(this.chosen.of === this.key ? this.chosen : { of: this.key, index: 0, from: null, to: null });

	readonly on = $derived(editor.series.mode !== 'off');
	readonly count = $derived(this.data.rows.length);
	readonly use = $derived(placeholderUse(editor.elements, this.data.fields));

	/** The label showing in the editor, from 0. */
	get index(): number {
		return Math.max(0, Math.min(this.choice.index, this.count - 1));
	}

	set index(i: number) {
		this.chosen = { ...this.choice, index: Math.max(0, Math.min(i, this.count - 1)) };
	}

	get from(): number {
		return this.choice.from ?? 1;
	}

	set from(n: number) {
		this.setRange(n, Math.max(n, this.to));
	}

	get to(): number {
		return this.choice.to ?? this.count;
	}

	set to(n: number) {
		this.setRange(Math.min(n, this.from), n);
	}

	private setRange(from: number, to: number) {
		const clamp = (n: number) => Math.max(1, Math.min(n, this.count));
		this.chosen = { ...this.choice, from: clamp(from), to: clamp(to) };
	}

	/** Labels a print makes, before copies. */
	get printCount(): number {
		if (!this.on) return 1;
		return this.count ? this.to - this.from + 1 : 0;
	}

	/** The design as label `i` prints it; the plain design without a series. */
	elements(i = this.index): DesignElement[] {
		const els = $state.snapshot(editor.elements) as DesignElement[];
		const row = this.data.rows[i];
		return this.on && row ? fillElements(els, this.data.fields, row) : els;
	}

	/** One element as each label to print has it: just as it is when the series doesn't change it. */
	variants<T extends DesignElement>(el: T): T[] {
		const plain = $state.snapshot(el) as T;
		if (!this.on || !placeholderUse([plain], this.data.fields).used.length) return [plain];
		return this.data.rows.slice(this.from - 1, this.to).map((row) => fillElements([plain], this.data.fields, row)[0] as T);
	}

	/** The variant of a code with the most content, which is the one that needs the most room. */
	longest<T extends DesignElement & { value: string }>(el: T): T {
		return this.variants(el).reduce((a, b) => (b.value.length > a.value.length ? b : a));
	}

	/** The design of every label to print. */
	printElements(): DesignElement[][] {
		if (!this.on) return [this.elements()];
		return Array.from({ length: this.printCount }, (_, k) => this.elements(this.from - 1 + k));
	}
}

export const series = new SeriesStore();
