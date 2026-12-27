<script lang="ts">
	import { ChevronLeft, ChevronRight, Plus, TriangleAlert } from 'lucide-static';
	import Icon from './Icon.svelte';
	import { editor } from '../stores/editor.svelte';
	import { series } from '../stores/series.svelte';
	import { makeText, placeFree, type DesignElement } from '../design/model';
	import { SERIES_LIMITS, SERIES_MAX, clampSeries, type Series } from '../design/series';
	import { tr } from '../i18n/index.svelte';

	const s = $derived(editor.series);
	const use = $derived(series.use);

	const MODES = [
		{ value: 'off', label: 'Off' },
		{ value: 'numbers', label: 'Numbers' },
		{ value: 'list', label: 'List' }
	] as const;
	const NUMBERS = [
		{ key: 'start', label: 'First number' },
		{ key: 'count', label: 'How many' },
		{ key: 'step', label: 'Step' },
		{ key: 'digits', label: 'Digits' }
	] as const;

	function set(patch: Partial<Series>) {
		editor.setSeries(patch);
	}

	function setNumber(e: Event, key: keyof typeof SERIES_LIMITS) {
		const input = e.currentTarget as HTMLInputElement;
		const v = input.valueAsNumber;
		if (Number.isFinite(v) && clampSeries(key, v) !== s[key]) set({ [key]: clampSeries(key, v) });
		// Show what was stored, also when it is the same value as before.
		input.value = String(s[key]);
	}

	function setList(list: string) {
		// A pasted table usually brings its headings; a single column usually is only values.
		const patch = s.list.trim() ? { list } : { list, header: list.includes('\t') };
		editor.setSeries(patch, false);
	}

	function setRange(e: Event, end: 'from' | 'to') {
		const input = e.currentTarget as HTMLInputElement;
		if (Number.isFinite(input.valueAsNumber)) series[end] = Math.round(input.valueAsNumber);
		input.value = String(series[end]);
	}

	/**
	 * Put a placeholder where the person is typing in the inspector; otherwise at the end of the
	 * selected text or code, or in a new text.
	 */
	function insert(field: string) {
		const mark = `{${field}}`;
		const active = document.activeElement;
		const typing = active instanceof HTMLTextAreaElement || (active instanceof HTMLInputElement && /^(text|tel)$/.test(active.type));
		if (typing && active.closest('.inspector')) {
			active.setRangeText(mark, active.selectionStart ?? active.value.length, active.selectionEnd ?? active.value.length, 'end');
			active.dispatchEvent(new InputEvent('input', { bubbles: true }));
			return;
		}
		const el = editor.selected;
		if (el?.type === 'text') {
			editor.update(el.id, { text: el.text + (el.text && !/\s$/.test(el.text) ? ' ' : '') + mark });
		} else if (el && 'value' in el && typeof el.value === 'string' && !/^(WIFI:|BEGIN:VCARD)/i.test(el.value)) {
			// Not at the end of a Wi-Fi network or contact: there it would be outside every field.
			editor.update(el.id, { value: el.value + mark } as Partial<DesignElement>);
		} else {
			const { lengthMm: w, widthMm: h, padding: p } = editor.view;
			const area = { x: p.left, y: p.top, w: w - p.left - p.right, h: h - p.top - p.bottom };
			const others = editor.elements.filter((e) => !(e.type === 'shape' && e.shape !== 'line' && !e.fill));
			editor.add(placeFree(makeText(w, h, mark), others, area));
		}
	}
</script>

<section class="series">
	<h3 class="section-title">{tr('Series')}</h3>
	<div class="segmented">
		{#each MODES as m (m.value)}
			<button class:on={s.mode === m.value} aria-pressed={s.mode === m.value} onclick={() => s.mode !== m.value && set({ mode: m.value })}>{tr(m.label)}</button>
		{/each}
	</div>

	{#if s.mode === 'off'}
		<p class="hint">{tr('Print many labels from one design, each with its own number or text.')}</p>
	{:else}
		{#if s.mode === 'numbers'}
			<div class="grid2">
				{#each NUMBERS as f (f.key)}
					<label class="field">
						<span>{tr(f.label)}</span>
						<input class="input" type="number" min={SERIES_LIMITS[f.key][0]} max={SERIES_LIMITS[f.key][1]} step="1" value={s[f.key]} onchange={(e) => setNumber(e, f.key)} />
					</label>
				{/each}
			</div>
		{:else}
			<label class="field">
				<span>{tr('One label per row')}</span>
				<textarea class="input list" rows="5" wrap="off" spellcheck="false" value={s.list} onfocus={() => editor.checkpoint()} oninput={(e) => setList(e.currentTarget.value)} placeholder={tr('Paste cells copied from Excel or Google Sheets')}></textarea>
			</label>
			<label class="check">
				<input type="checkbox" checked={s.header} onchange={(e) => set({ header: e.currentTarget.checked })} />
				{tr('First row has the column names')}
			</label>
		{/if}

		{#if series.data.fields.length}
			<div class="field">
				<span>{tr('Insert in the design')}</span>
				<div class="chips">
					{#each series.data.fields as f (f)}
						<!-- Keeps the focus, so the placeholder goes where the cursor is. -->
						<button class="btn sm" class:active={use.used.includes(f)} onmousedown={(e) => e.preventDefault()} onclick={() => insert(f)} title={tr('Insert {field}', { field: `{${f}}` })}>
							<Icon svg={Plus} size={13} /><span>{`{${f}}`}</span>
						</button>
					{/each}
				</div>
			</div>
		{/if}

		{#if series.count}
			<div class="nav">
				<button class="btn sm icon" onclick={() => series.index--} disabled={series.index <= 0} aria-label={tr('Previous label')}><Icon svg={ChevronLeft} size={15} /></button>
				<span aria-live="polite">{tr('Showing label {i} of {count}', { i: series.index + 1, count: series.count })}</span>
				<button class="btn sm icon" onclick={() => series.index++} disabled={series.index >= series.count - 1} aria-label={tr('Next label')}><Icon svg={ChevronRight} size={15} /></button>
			</div>
			<div class="range">
				<span>{tr('Print labels')}</span>
				<input class="input" type="number" min="1" max={series.count} step="1" value={series.from} onchange={(e) => setRange(e, 'from')} aria-label={tr('First label to print')} />
				<span>{tr('to')}</span>
				<input class="input" type="number" min="1" max={series.count} step="1" value={series.to} onchange={(e) => setRange(e, 'to')} aria-label={tr('Last label to print')} />
			</div>
			{#if !use.used.length}
				<div class="warn"><Icon svg={TriangleAlert} size={15} /> {tr('Every label will be the same. Insert {fields} in a text, code or table cell.', { fields: series.data.fields.map((f) => `{${f}}`).slice(0, 3).join(tr(' or ')) })}</div>
			{/if}
		{/if}
		{#if use.unknown.length && series.data.fields.length}
			<div class="warn"><Icon svg={TriangleAlert} size={15} /> {tr('{fields} will print as written: the series has nothing with that name.', { fields: use.unknown.join(', ') })}</div>
		{/if}
		{#if series.data.dropped}
			<div class="warn"><Icon svg={TriangleAlert} size={15} /> {tr('Only the first {max} rows are used. {dropped} left out.', { max: SERIES_MAX, dropped: series.data.dropped })}</div>
		{/if}
	{/if}
</section>

<style>
	.series {
		display: flex;
		flex-direction: column;
		gap: 12px;
	}

	.section-title,
	.hint {
		margin: 0;
	}

	.hint {
		font-size: 12px;
		color: var(--muted);
	}

	.list {
		font-size: 13px;
		tab-size: 12;
	}

	.check {
		display: flex;
		align-items: center;
		gap: 8px;
		font-size: 13px;
	}

	.chips {
		display: flex;
		flex-wrap: wrap;
		gap: 6px;
	}

	.chips .btn {
		max-width: 100%;
	}

	.chips span {
		overflow: hidden;
		text-overflow: ellipsis;
	}

	.nav,
	.range {
		display: flex;
		align-items: center;
		gap: 8px;
		font-size: 13px;
	}

	.nav {
		justify-content: space-between;
		font-variant-numeric: tabular-nums;
	}

	.range .input {
		flex: 1;
		min-width: 0;
		height: 28px;
		text-align: center;
	}

	.warn {
		display: flex;
		align-items: center;
		gap: 8px;
		padding: 8px 10px;
		border-radius: 8px;
		font-size: 13px;
		overflow-wrap: anywhere;
		background: var(--warn-soft);
		color: var(--warn);
	}
</style>
