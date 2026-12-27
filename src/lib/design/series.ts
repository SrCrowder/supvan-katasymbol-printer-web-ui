/**
 * Serial labels: one design printed many times with different texts. Placeholders like `{n}` or
 * `{Name}` in the design are replaced per label, by a counter or by the columns of a pasted list.
 */
import type { DesignElement } from './model';

export interface Series {
	mode: 'off' | 'numbers' | 'list';
	/** Numbering: the first number, the distance between numbers, how many, and the digits to pad to. */
	start: number;
	step: number;
	count: number;
	digits: number;
	/** List: the pasted cells as text (tab-separated, as spreadsheets copy them). */
	list: string;
	/** The list's first row holds the column names. */
	header: boolean;
}

/** Every label is drawn and encoded before the first one prints, so a job can't be endless. */
export const SERIES_MAX = 500;
const START_MAX = 999_999_999;

export const defaultSeries = (): Series => ({ mode: 'off', start: 1, step: 1, count: 10, digits: 2, list: '', header: false });

export const SERIES_LIMITS = {
	start: [0, START_MAX],
	step: [1, 10_000],
	count: [1, SERIES_MAX],
	digits: [1, 10]
} as const satisfies Partial<Record<keyof Series, readonly [number, number]>>;

/** A whole number within the limits of `key`. */
export function clampSeries(key: keyof typeof SERIES_LIMITS, v: number): number {
	const [min, max] = SERIES_LIMITS[key];
	return Math.max(min, Math.min(max, Math.round(v)));
}

/** A series read from storage or a file; whatever isn't valid gets its default. */
export function parseSeries(raw: unknown): Series {
	const s = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
	const out = defaultSeries();
	if (s.mode === 'numbers' || s.mode === 'list') out.mode = s.mode;
	for (const k of Object.keys(SERIES_LIMITS) as (keyof typeof SERIES_LIMITS)[]) {
		const v = s[k];
		if (typeof v === 'number' && Number.isFinite(v)) out[k] = clampSeries(k, v);
	}
	if (typeof s.list === 'string') out.list = s.list;
	if (typeof s.header === 'boolean') out.header = s.header;
	return out;
}

/**
 * Cells copied from a spreadsheet: tabs between columns, line breaks between rows. A cell that
 * itself holds a tab, a line break or a quote comes quoted, with its quotes doubled. A quote that
 * is never closed is an ordinary character (e.g. an inch mark typed by hand).
 */
export function parseCells(text: string): string[][] {
	const rows: string[][] = [];
	let row: string[] = [];
	const src = text.replace(/\r\n?/g, '\n');
	const quoted = /"((?:[^"]|"")*)"(?=[\t\n]|$)/y;
	let i = 0;
	while (i <= src.length) {
		let cell: string;
		quoted.lastIndex = i;
		const q = src[i] === '"' ? quoted.exec(src) : null;
		if (q) {
			cell = q[1].replace(/""/g, '"');
			i = quoted.lastIndex;
		} else {
			let end = i;
			while (end < src.length && src[end] !== '\t' && src[end] !== '\n') end++;
			cell = src.slice(i, end);
			i = end;
		}
		row.push(cell.trim());
		if (src[i] !== '\t') {
			// Blank rows are spacing in the sheet, not labels.
			if (row.some((c) => c)) rows.push(row);
			row = [];
		}
		i++;
	}
	return rows;
}

/** Spreadsheet column letters: A, B, … Z, AA. */
function columnLetter(i: number): string {
	let s = '';
	for (let n = i + 1; n > 0; n = Math.floor((n - 1) / 26)) s = String.fromCharCode(65 + ((n - 1) % 26)) + s;
	return s;
}

const keyOf = (name: string) => name.trim().toLowerCase();

export interface SeriesData {
	/** Placeholder names, without braces. */
	fields: string[];
	/** Per label, the value of each field. */
	rows: string[][];
	/** Labels left out because of SERIES_MAX. */
	dropped: number;
}

export function seriesData(s: Series): SeriesData {
	if (s.mode === 'numbers') {
		const rows = Array.from({ length: s.count }, (_, i) => [String(s.start + i * s.step).padStart(s.digits, '0')]);
		return { fields: ['n'], rows, dropped: 0 };
	}
	if (s.mode !== 'list') return { fields: [], rows: [], dropped: 0 };
	const cells = parseCells(s.list);
	const width = cells.reduce((n, r) => Math.max(n, r.length), 0);
	const names = s.header ? (cells.shift() ?? []) : [];
	const fields: string[] = [];
	const taken = new Set<string>();
	for (let i = 0; i < width; i++) {
		// Braces and line breaks would break the placeholder.
		const base = (names[i] ?? '').replace(/[{}]/g, '').replace(/\s+/g, ' ').trim() || columnLetter(i);
		let name = base;
		for (let n = 2; taken.has(keyOf(name)); n++) name = `${base} ${n}`;
		taken.add(keyOf(name));
		fields.push(name);
	}
	const rows = cells.slice(0, SERIES_MAX).map((r) => fields.map((_, i) => r[i] ?? ''));
	return { fields, rows, dropped: Math.max(0, cells.length - SERIES_MAX) };
}

const PLACEHOLDER = /\{([^{}\n]+)\}/g;

/**
 * How a value is written at position `at` of a code's content. In wifi and contact codes some
 * characters separate fields, so a value holding one (a password with a semicolon) needs it escaped.
 */
function codeEscape(content: string, at: number): (value: string) => string {
	if (/^WIFI:/i.test(content)) return (v) => v.replace(/[\\;,:"]/g, '\\$&');
	if (!/^BEGIN:VCARD/i.test(content)) return (v) => v;
	const line = content.slice(content.lastIndexOf('\n', at - 1) + 1, at);
	// Phone, email and web address are written as they are, but no value may start a new line.
	if (!/^(N|FN|ORG|TITLE|NOTE|ADR)[:;]/i.test(line)) return (v) => v.replace(/\n/g, ' ');
	return (v) => v.replace(/[\\;,]/g, '\\$&').replace(/\n/g, '\\n');
}

/** Apply `fn` to every text of the element that can hold placeholders: text, codes, table cells. */
function mapTexts(el: DesignElement, fn: (text: string, isCode?: boolean) => string): DesignElement {
	if (el.type === 'text') return { ...el, text: fn(el.text) };
	if (el.type === 'table') return { ...el, cells: el.cells.map((row) => row.map((c) => ({ ...c, text: fn(c.text) }))) };
	if ('value' in el && typeof el.value === 'string') return { ...el, value: fn(el.value, el.type === 'qr') };
	return el;
}

/** The design as printed on one label. Braces that name no field are left as they are. */
export function fillElements(elements: DesignElement[], fields: string[], row: string[]): DesignElement[] {
	const values = new Map(fields.map((f, i) => [keyOf(f), row[i] ?? '']));
	return elements.map((el) =>
		mapTexts(el, (text, isCode) =>
			text.replace(PLACEHOLDER, (all, name: string, at: number) => {
				const value = values.get(keyOf(name));
				if (value === undefined) return all;
				return isCode ? codeEscape(text, at)(value) : value;
			})
		)
	);
}

/** Which fields the design uses, and the placeholders in it that name none (e.g. of an earlier list). */
export function placeholderUse(elements: DesignElement[], fields: string[]): { used: string[]; unknown: string[] } {
	const known = new Map(fields.map((f) => [keyOf(f), f]));
	const used = new Set<string>();
	const unknown = new Set<string>();
	for (const el of elements)
		mapTexts(el, (text) => {
			for (const [all, name] of text.matchAll(PLACEHOLDER)) {
				const f = known.get(keyOf(name));
				if (f) used.add(f);
				else unknown.add(all);
			}
			return text;
		});
	return { used: [...used], unknown: [...unknown] };
}
