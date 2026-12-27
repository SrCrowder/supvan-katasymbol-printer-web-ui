import { es } from './es';
import { esMessages } from './es-messages';

/**
 * The interface language. English is the default for everyone, whatever the browser's language;
 * another one is only used once it is picked in the language menu.
 *
 * The English text is the key: `tr('Print label')`. Every key must be in es.ts, which `npm run
 * check` enforces. Texts that aren't written out where they are shown (what a printer driver
 * reports, catalog names) go through `trText`, which leaves what it doesn't know in English.
 */
export const LANGUAGES = { en: 'English', es: 'Español' } as const;
export type Lang = keyof typeof LANGUAGES;
export type TextKey = keyof typeof es;

const KEY = 'katasymbol-web:language';

function readLang(): Lang {
	try {
		const v = localStorage.getItem(KEY);
		return v && Object.hasOwn(LANGUAGES, v) ? (v as Lang) : 'en';
	} catch {
		return 'en';
	}
}

class I18nStore {
	lang = $state<Lang>(readLang());

	constructor() {
		this.applyToPage();
	}

	/** For dates and numbers: the browser's own format unless another language was picked. */
	get locale(): string | undefined {
		return this.lang === 'en' ? undefined : this.lang;
	}

	setLang(lang: Lang) {
		this.lang = lang;
		this.applyToPage();
		try {
			localStorage.setItem(KEY, lang);
		} catch {
			// Storage unavailable; the language just won't survive a reload.
		}
	}

	/** Tells screen readers, hyphenation and the browser's translator which language this is. */
	private applyToPage() {
		if (typeof document !== 'undefined') document.documentElement.lang = this.lang;
	}
}

export const i18n = new I18nStore();

type Params = Record<string, string | number>;

const fill = (text: string, params?: Params) => (params ? text.replace(/\{(\w+)\}/g, (whole, name) => (name in params ? String(params[name]) : whole)) : text);

/** `text` in the chosen language, with each `{name}` in it replaced by `params.name`. */
export function tr(text: TextKey, params?: Params): string {
	return fill(i18n.lang === 'es' ? es[text] : text, params);
}

const known: Record<string, string> = { ...es, ...esMessages };

/** The messages with `{name}` parts, as patterns that recognize the finished English text. */
const patterns = Object.entries(esMessages)
	.filter(([en]) => en.includes('{'))
	.map(([en, text]) => ({
		match: new RegExp(`^${en.replace(/[.*+?^$()|[\]\\]/g, '\\$&').replace(/\{(\w+)\}/g, '(?<$1>.+?)')}$`, 's'),
		text
	}));

function translate(text: string): string {
	if (Object.hasOwn(known, text)) return known[text];
	for (const p of patterns) {
		const m = p.match.exec(text);
		// Only {message} and {reason} hold more text of the app's own; the others are names and numbers.
		if (m) return fill(p.text, Object.fromEntries(Object.entries(m.groups!).map(([k, v]) => [k, k === 'message' || k === 'reason' ? translate(v) : v])));
	}
	// Drivers join several errors with commas, and some errors have a comma themselves.
	for (let i = text.indexOf(', '); i > 0; i = text.indexOf(', ', i + 1)) {
		const first = text.slice(0, i);
		if (Object.hasOwn(known, first)) return `${known[first]}, ${translate(text.slice(i + 2))}`;
	}
	return text;
}

/** Like `tr` for a finished English text that is only known at run time. */
export function trText(text: string): string {
	return i18n.lang === 'es' ? translate(text) : text;
}
