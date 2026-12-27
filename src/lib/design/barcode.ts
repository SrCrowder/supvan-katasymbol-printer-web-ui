/** EAN-13 and Code 128 barcodes: encoding, and how large they come out in the printer's dots. */
import { contentSize, newId, type BarcodeElement } from './model';

export type BarcodeFormat = BarcodeElement['format'];

export interface Barcode {
	/** One entry per module (the width of the thinnest bar), true where it is black. */
	modules: boolean[];
	/** Blank modules a reader needs before and after the bars. */
	quiet: [left: number, right: number];
	/** What is written under the bars: the content, with the check digit for EAN-13. */
	text: string;
}

/** What a new barcode holds. EAN-13s starting with 2 are for use within a shop, so it is no real product's. */
export const SAMPLES: Record<BarcodeFormat, string> = { ean13: '2000000000015', code128: 'REF-0001' };

const bitsToModules = (bits: string) => Array.from(bits, (b) => b === '1');

// ---- EAN-13 ----

/** Digits 0-9 in set A (odd parity). Set C is its complement, set B is C reversed. */
const EAN_A = ['0001101', '0011001', '0010011', '0111101', '0100011', '0110001', '0101111', '0111011', '0110111', '0001011'];
/** Which of digits 2-7 use set B; this is how the first digit is encoded. */
const EAN_FIRST = ['AAAAAA', 'AABABB', 'AABBAB', 'AABBBA', 'ABAABB', 'ABBAAB', 'ABBBAA', 'ABABAB', 'ABABBA', 'ABBABA'];

/** Check digit for the first 12 digits. */
export function eanCheckDigit(digits: string): number {
	let sum = 0;
	for (let i = 0; i < 12; i++) sum += Number(digits[i]) * (i % 2 ? 3 : 1);
	return (10 - (sum % 10)) % 10;
}

function encodeEan13(value: string): Barcode | string {
	// Often copied with the gaps they are printed with.
	const digits = value.replace(/[\s-]/g, '');
	if (/[^0-9]/.test(digits)) return 'EAN-13 only holds digits. Use Code 128 for letters.';
	if (digits.length !== 12 && digits.length !== 13) return `EAN-13 needs 12 or 13 digits, this has ${digits.length}.`;
	const check = eanCheckDigit(digits);
	if (digits.length === 13 && Number(digits[12]) !== check) return `The last digit doesn't match the rest: it should be ${check}.`;
	const text = digits.slice(0, 12) + check;
	const setC = (d: string) => Array.from(EAN_A[Number(d)], (b) => (b === '1' ? '0' : '1'));
	const sets = EAN_FIRST[Number(text[0])];
	let bits = '101';
	for (let i = 1; i <= 6; i++) bits += sets[i - 1] === 'A' ? EAN_A[Number(text[i])] : setC(text[i]).reverse().join('');
	bits += '01010';
	for (let i = 7; i <= 12; i++) bits += setC(text[i]).join('');
	return { modules: bitsToModules(bits + '101'), quiet: [11, 7], text };
}

/** The long bars of an EAN-13 (start, middle, end), which reach down between the digits. */
export const isEanGuard = (i: number) => i < 3 || (i >= 45 && i < 50) || i >= 92;

// ---- Code 128 ----

/** Bar and space widths of symbols 0-105, then the stop symbol. */
const CODE128 = (
	'212222 222122 222221 121223 121322 131222 122213 122312 132212 221213 221312 231212 112232 122132 122231 113222 123122 123221 ' +
	'223211 221132 221231 213212 223112 312131 311222 321122 321221 312212 322112 322211 212123 212321 232121 111323 131123 131321 ' +
	'112313 132113 132311 211313 231113 231311 112133 112331 132131 113123 113321 133121 313121 211331 231131 213113 213311 213131 ' +
	'311123 311321 331121 312113 312311 332111 314111 221411 431111 111224 111422 121124 121421 141122 141221 112214 112412 122114 ' +
	'122411 142112 142211 241211 221114 413111 241112 134111 111242 121142 121241 114212 124112 124211 411212 421112 421211 212141 ' +
	'214121 412121 111143 111341 131141 114113 114311 411113 411311 113141 114131 311141 411131 211412 211214 211232 2331112'
).split(' ');
const TO_C = 99;
const TO_B = 100;
const START_B = 104;
const START_C = 105;
const STOP = 106;

function encodeCode128(value: string): Barcode | string {
	if (!value) return 'Type what the barcode should hold.';
	const bad = Array.from(value).find((c) => c < ' ' || c > '~');
	if (bad) return bad < ' ' ? "Code 128 can't hold line breaks or tabs." : `Code 128 can't hold “${bad}”: only plain letters, digits and symbols.`;
	const digitsFrom = (i: number) => /^\d*/.exec(value.slice(i))![0].length;
	// Set C packs two digits in one symbol, which pays off for longer runs of digits.
	const lead = digitsFrom(0);
	let inC = lead >= 4 || (lead === 2 && value.length === 2);
	const symbols = [inC ? START_C : START_B];
	for (let i = 0; i < value.length; ) {
		const run = digitsFrom(i);
		if (inC && run >= 2) {
			symbols.push(Number(value.slice(i, i + 2)));
			i += 2;
		} else if (inC) {
			symbols.push(TO_B);
			inC = false;
		} else if (run % 2 === 0 && (run >= 6 || (run >= 4 && i + run === value.length))) {
			symbols.push(TO_C);
			inC = true;
		} else {
			symbols.push(value.charCodeAt(i) - 32);
			i++;
		}
	}
	symbols.push(symbols.reduce((sum, s, i) => sum + s * Math.max(1, i), 0) % 103, STOP);
	const modules = symbols.flatMap((s) => Array.from(CODE128[s]).flatMap((n, i) => Array<boolean>(Number(n)).fill(i % 2 === 0)));
	return { modules, quiet: [10, 10], text: value };
}

/** The barcode for `value`, or a sentence saying why there is none. */
export const encodeBarcode = (format: BarcodeFormat, value: string): Barcode | string => (format === 'ean13' ? encodeEan13(value) : encodeCode128(value));

/**
 * Of a barcode's variants in a series, the one that decides whether they all print: the first that
 * can't be encoded, as a sentence saying why, else the one with the most bars.
 */
export function hardestBarcode(els: BarcodeElement[]): Barcode | string {
	let hardest: Barcode | null = null;
	for (const el of els) {
		const code = encodeBarcode(el.format, el.value);
		if (typeof code === 'string') return code;
		if (!hardest || code.modules.length > hardest.modules.length) hardest = code;
	}
	return hardest ?? encodeBarcode('code128', '');
}

// ---- Size ----

/** Thinnest bar, in mm, that phones and ordinary readers pick up reliably. */
const READABLE_MM = 0.25;

const totalModules = (code: Barcode) => code.quiet[0] + code.modules.length + code.quiet[1];
/** The epsilon keeps a box sized for exactly n dots at n dots after rounding. */
const dotsIn = (widthMm: number, code: Barcode, dpmm: number) => Math.floor((widthMm * dpmm) / totalModules(code) + 1e-3);
const readableDots = (dpmm: number) => Math.ceil(READABLE_MM * dpmm - 1e-6);
const widthFor = (code: Barcode, dots: number, dpmm: number) => (totalModules(code) * dots) / dpmm;

/**
 * Printed dots per module in a box `widthMm` wide, 0 when it doesn't fit. Always whole: a reader
 * compares bar widths, and a fraction would make equal bars come out one dot apart.
 */
export const moduleDots = dotsIn;

export const isReadable = (code: Barcode, widthMm: number, dpmm: number) => dotsIn(widthMm, code, dpmm) >= readableDots(dpmm);

/**
 * The element made just wide enough to be readable, around its centre but kept on the label (sizes
 * in mm), or null when the label has no room for that.
 */
export function widened(el: BarcodeElement, code: Barcode, labelW: number, labelH: number, dpmm: number): { x: number; w: number } | { y: number; h: number } | null {
	const need = widthFor(code, readableDots(dpmm), dpmm);
	const vertical = el.rotation === 90 || el.rotation === 270;
	const room = vertical ? labelH : labelW;
	if (need > room + 1e-6) return null;
	const { w } = contentSize(el);
	const start = Math.max(0, Math.min(room - need, (vertical ? el.y : el.x) + (w - need) / 2));
	return vertical ? { y: start, h: need } : { x: start, w: need };
}

/** A new barcode, as wide as reads well; turned when only the label's height has room for it. */
export function makeBarcode(labelW: number, labelH: number, dpmm: number, format: BarcodeFormat = 'ean13'): BarcodeElement {
	const value = SAMPLES[format];
	const code = encodeBarcode(format, value) as Barcode;
	const min = widthFor(code, readableDots(dpmm), dpmm);
	const turned = min > labelW && labelH > labelW;
	const [along, across] = turned ? [labelH, labelW] : [labelW, labelH];
	// One dot more per module than needed, where that leaves some margin.
	const large = widthFor(code, readableDots(dpmm) + 1, dpmm);
	const w = large <= along * 0.9 ? large : Math.min(min, along);
	const h = Math.max(5, Math.min(across * 0.6, 18));
	const box = turned ? { w: h, h: w } : { w, h };
	return { id: newId(), type: 'barcode', x: (labelW - box.w) / 2, y: (labelH - box.h) / 2, ...box, rotation: turned ? 90 : 0, format, value, showText: true };
}
