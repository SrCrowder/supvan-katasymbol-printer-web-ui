// Tests for serial labels (src/lib/design/series.ts): numbering, pasted lists and placeholders.
//
//   npx tsx scripts/test-series.ts
import { makeQr, makeTable, makeText } from '../src/lib/design/model.ts';
import { SERIES_MAX, defaultSeries, fillElements, parseCells, parseSeries, placeholderUse, seriesData, type Series } from '../src/lib/design/series.ts';

let failures = 0;
function check(name: string, got: unknown, want: unknown) {
	const ok = JSON.stringify(got) === JSON.stringify(want);
	console.log(`${ok ? 'ok  ' : 'FAIL'} ${name}${ok ? '' : `: got ${JSON.stringify(got)}, want ${JSON.stringify(want)}`}`);
	if (!ok) failures++;
}
const data = (s: Partial<Series>) => seriesData({ ...defaultSeries(), ...s });

check('numbers are padded', data({ mode: 'numbers', start: 8, count: 3, digits: 2 }).rows, [['08'], ['09'], ['10']]);
check('numbers step and outgrow their digits', data({ mode: 'numbers', start: 90, count: 3, step: 10, digits: 2 }).rows, [['90'], ['100'], ['110']]);

check('Excel cells: tabs, CRLF and the final line break', parseCells('Ana\t12\r\nLuis\t7\r\n'), [['Ana', '12'], ['Luis', '7']]);
check('quoted cells keep line breaks, tabs and quotes', parseCells('"a\nb"\t"say ""hi"""\n"c\td"\tx'), [['a\nb', 'say "hi"'], ['c\td', 'x']]);
check('a lone quote is an ordinary character', parseCells('5"\tx\n"loose'), [['5"', 'x'], ['"loose']]);
check('blank rows are skipped, blank cells are kept', parseCells('a\t\tb\n\n\t\t\nc'), [['a', '', 'b'], ['c']]);
check('nothing pasted, no labels', data({ mode: 'list' }).rows, []);

const list = data({ mode: 'list', header: true, list: 'Name\tname\t\t{Ref}\nAna\tx\ty\t1\nLuis' });
check('column names: repeated, empty and with braces', list.fields, ['Name', 'name 2', 'C', 'Ref']);
check('short rows are filled up', list.rows, [['Ana', 'x', 'y', '1'], ['Luis', '', '', '']]);
check('no header: columns are letters', data({ mode: 'list', list: 'Ana\t1' }), { fields: ['A', 'B'], rows: [['Ana', '1']], dropped: 0 });
const long = data({ mode: 'list', list: Array(SERIES_MAX + 7).fill('x').join('\n') });
check('long lists are cut and counted', [long.rows.length, long.dropped], [SERIES_MAX, 7]);

const table = makeTable(40, 30, 1, 1);
table.cells[0][0].text = 'Ref {ref}';
const els = [makeText(40, 30, 'Hi {NAME} {other}'), makeQr(40, 30, 'https://x.com/{Ref}?j={"a":1}'), table];
const [text, qr, tab] = fillElements(els, ['Name', 'Ref'], ['$& Ana', '7']) as any[];
check('text, code and table are filled', [text.text, qr.value, tab.cells[0][0].text], ['Hi $& Ana {other}', 'https://x.com/7?j={"a":1}', 'Ref 7']);
const code = (value: string, v: string) => (fillElements([makeQr(40, 30, value)], ['v'], [v])[0] as any).value;
check('wifi codes: separators in a value are escaped', code('WIFI:T:WPA;S:{v};P:{v};;', 'a;b:"\\'), 'WIFI:T:WPA;S:a\\;b\\:\\"\\\\;P:a\\;b\\:\\"\\\\;;');
check('contact codes: escaped in names, raw in links', code('BEGIN:VCARD\nN:{v};;;;\nURL:{v}\nEND:VCARD', 'a;b,c'), 'BEGIN:VCARD\nN:a\\;b\\,c;;;;\nURL:a;b,c\nEND:VCARD');
check('the design itself is untouched', [(els[0] as any).text, table.cells[0][0].text], ['Hi {NAME} {other}', 'Ref {ref}']);
check('used and unknown placeholders', placeholderUse(els.slice(0, 1), ['Name', 'Ref']), { used: ['Name'], unknown: ['{other}'] });

check('a damaged series reads as the default', parseSeries({ mode: 'x', count: 'a', list: 5 }), defaultSeries());
check('out of range numbers are limited', parseSeries({ mode: 'numbers', count: 1e9, step: 0 }), { ...defaultSeries(), mode: 'numbers', count: SERIES_MAX, step: 1 });

console.log(failures ? `\n${failures} failed` : '\nall passed');
process.exit(failures ? 1 : 0);
