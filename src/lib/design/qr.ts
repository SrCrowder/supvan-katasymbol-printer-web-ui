/** QR codes: what they hold (plain text, a Wi-Fi network, a contact) and whether they print large enough to scan. */
import qrcode from 'qrcode-generator';
import { contentSize, type QrElement, type QrLevel } from './model';

export const DEFAULT_QR_LEVEL: QrLevel = 'M';

/** How much of the code may be damaged or covered with it still reading. */
export const QR_LEVELS: { value: QrLevel; label: string }[] = [
	{ value: 'L', label: 'Low · 7%' },
	{ value: 'M', label: 'Medium · 15%' },
	{ value: 'Q', label: 'High · 25%' },
	{ value: 'H', label: 'Very high · 30%' }
];

// The library keeps only the low byte of each character by default, which turns anything beyond
// Latin-1 into garbage and leaves readers guessing at accents.
const utf8 = new TextEncoder();
qrcode.stringToBytes = (s) => Array.from(utf8.encode(s));

/** The code for `value`, or null when it is more than a QR code can hold. */
export function makeQrCode(value: string, level: QrLevel = DEFAULT_QR_LEVEL) {
	try {
		const qr = qrcode(0, level);
		qr.addData(value || ' ');
		qr.make();
		return qr;
	} catch {
		return null;
	}
}

// ---- Print size ----

/**
 * The smallest module (one square of the code) that reads well: two dots, because a module gets one
 * dot more or less than its neighbours, and a quarter millimetre, for phone cameras.
 */
const MIN_MODULE_DOTS = 2;
const MIN_MODULE_MM = 0.25;

export type QrIssue = { kind: 'too-long' } | { kind: 'too-small'; sizeMm: number; minMm: number };

/** Why a code may not scan once printed at `dpmm`, or null when it should. */
export function qrIssue(el: QrElement, dpmm: number): QrIssue | null {
	const n = makeQrCode(el.value, el.level)?.getModuleCount();
	if (!n) return { kind: 'too-long' };
	const box = contentSize(el);
	const sizeMm = Math.min(box.w, box.h);
	// Rounded up to the 0.1 mm the size fields show, so typing the suggested size is enough.
	const minMm = Math.ceil(n * Math.max(MIN_MODULE_DOTS / dpmm, MIN_MODULE_MM) * 10 - 1e-6) / 10;
	return sizeMm < minMm - 1e-6 ? { kind: 'too-small', sizeMm, minMm } : null;
}

// ---- Wi-Fi ----

export type WifiSecurity = 'WPA' | 'WEP' | 'nopass';

export interface Wifi {
	ssid: string;
	security: WifiSecurity;
	password: string;
	hidden: boolean;
}

export const EMPTY_WIFI: Wifi = { ssid: '', security: 'WPA', password: '', hidden: false };

const escapeWifi = (s: string) => s.replace(/[\\;,:"]/g, '\\$&');

export function wifiValue(w: Wifi): string {
	const password = w.security === 'nopass' ? '' : `P:${escapeWifi(w.password)};`;
	return `WIFI:T:${w.security};S:${escapeWifi(w.ssid)};${password}${w.hidden ? 'H:true;' : ''};`;
}

/** The network in a Wi-Fi code, or null when the text isn't one or holds something the form would lose. */
export function parseWifi(value: string): Wifi | null {
	const body = /^WIFI:((?:[A-Z]:(?:\\.|[^\\;])*;)+);?$/s.exec(value.trim())?.[1];
	if (!body) return null;
	const f = new Map<string, string>();
	for (const [, key, raw] of body.matchAll(/([A-Z]):((?:\\.|[^\\;])*);/gs)) {
		if (f.has(key) || !'TSPH'.includes(key)) return null;
		f.set(key, raw.replace(/\\(.)/gs, '$1'));
	}
	const security = f.get('T') || 'nopass';
	if (!f.has('S') || (security !== 'WPA' && security !== 'WEP' && security !== 'nopass')) return null;
	if (security === 'nopass' && f.get('P')) return null;
	return { ssid: f.get('S')!, security, password: f.get('P') ?? '', hidden: f.get('H') === 'true' };
}

// ---- Contact ----

export interface Contact {
	firstName: string;
	lastName: string;
	company: string;
	phone: string;
	email: string;
	website: string;
}

export const EMPTY_CONTACT: Contact = { firstName: '', lastName: '', company: '', phone: '', email: '', website: '' };

const escapeCard = (s: string) => s.replace(/[\\;,]/g, '\\$&');
const unescapeCard = (s: string) => s.replace(/\\(.)/g, '$1');

/** A vCard 3.0 with only the fields that are filled in, to keep the code small. */
export function contactValue(c: Contact): string {
	const lines = [
		'BEGIN:VCARD',
		'VERSION:3.0',
		`N:${escapeCard(c.lastName)};${escapeCard(c.firstName)}`,
		// The name phones show; it is required, so a card without a person gets the company's.
		`FN:${escapeCard(`${c.firstName.trim()} ${c.lastName.trim()}`.trim() || c.company)}`
	];
	if (c.company) lines.push(`ORG:${escapeCard(c.company)}`);
	if (c.phone) lines.push(`TEL:${c.phone}`);
	if (c.email) lines.push(`EMAIL:${c.email}`);
	if (c.website) lines.push(`URL:${c.website}`);
	lines.push('END:VCARD');
	return lines.join('\n');
}

/** The contact in a card made by `contactValue`; null for any other text, also cards with more in them. */
export function parseContact(value: string): Contact | null {
	const text = value.replace(/\r\n/g, '\n').trimEnd();
	if (!text.startsWith('BEGIN:VCARD\n')) return null;
	const line = (key: string) => new RegExp(`^${key}:(.*)$`, 'm').exec(text)?.[1] ?? '';
	const name = /^((?:\\.|[^\\;])*);((?:\\.|[^\\;])*)$/.exec(line('N'));
	if (!name) return null;
	const c: Contact = {
		firstName: unescapeCard(name[2]),
		lastName: unescapeCard(name[1]),
		company: unescapeCard(line('ORG')),
		phone: line('TEL'),
		email: line('EMAIL'),
		website: line('URL')
	};
	return contactValue(c) === text ? c : null;
}
