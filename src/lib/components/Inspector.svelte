<script lang="ts">
	import {
		AlignCenter, AlignLeft, AlignRight, AlignVerticalJustifyCenter, AlignVerticalJustifyEnd, AlignVerticalJustifyStart,
		ArrowDownToLine, ArrowUpToLine, Bold, Contrast, Copy, Ellipsis, Italic, RotateCw, Trash2, Underline, Replace, Circle,
		Image, Minus, QrCode, Square, SquareDashed, CircleDashed, Type, Shapes, Table, TableCellsMerge, TableCellsSplit, ArrowRight, ArrowDown
	} from 'lucide-static';
	import AlignPanel from './AlignPanel.svelte';
	import Icon from './Icon.svelte';
	import { editor } from '../stores/editor.svelte';
	import {
		FONTS, cellAt, contentSize, mergeCells, resizeTableGrid, splitCell, tableCells, tableEdges,
		type DesignElement, type ShapeElement, type TableCell, type TableElement, type TextElement
	} from '../design/model';
	import { iconSvg } from '../design/icons';
	import { DEFAULT_EMOJI_GAMMA } from '../design/render';
	import { tr, trText } from '../i18n/index.svelte';

	const el = $derived(editor.selected);
	let textArea = $state<HTMLTextAreaElement>();
	/** Only a new request focuses; the field remounting on selection (e.g. a paste) must not. */
	let handledFocus = editor.focusRequest;

	$effect(() => {
		if (editor.focusRequest !== handledFocus && textArea) {
			handledFocus = editor.focusRequest;
			textArea.focus();
			textArea.select();
		}
	});

	const round = (v: number) => Math.round(v * 10) / 10;

	// ---- Tables ----
	let cellArea = $state<HTMLTextAreaElement>();
	let handledCellFocus = editor.cellFocusRequest;

	$effect(() => {
		if (editor.cellFocusRequest !== handledCellFocus && cellArea) {
			handledCellFocus = editor.cellFocusRequest;
			cellArea.focus();
			cellArea.select();
		}
	});

	/** The table cell being edited (its anchor, for merged cells). */
	const cell = $derived.by(() => {
		const t = editor.tableCell;
		if (el?.type !== 'table' || t?.id !== el.id) return null;
		return cellAt(el, t.r, t.c) ?? null;
	});

	function setCell(patch: Partial<TableCell>, record = true) {
		if (el?.type !== 'table' || !cell) return;
		const cells = $state.snapshot(el.cells) as TableCell[][];
		cells[cell.r][cell.c] = { ...cells[cell.r][cell.c], ...patch };
		if (record) set({ cells });
		else live({ cells });
	}

	/** The alignment all visible cells share, or null when they differ. */
	const tableAlign = $derived.by(() => {
		if (el?.type !== 'table') return null;
		const drawn = tableCells(el);
		const first = drawn[0]?.cell.align;
		return first && drawn.every((t) => t.cell.align === first) ? first : null;
	});

	/** Align every cell, also the ones hidden under a merge so they match after unmerging. */
	function setTableAlign(align: TableCell['align']) {
		if (el?.type !== 'table') return;
		const cells = ($state.snapshot(el.cells) as TableCell[][]).map((row) => row.map((c) => ({ ...c, align })));
		set({ cells });
	}

	/** Tab / Shift+Tab move to the next / previous cell, like a spreadsheet. */
	function cellKey(e: KeyboardEvent) {
		if (e.key !== 'Tab' || el?.type !== 'table' || !cell) return;
		const list = tableCells(el);
		const i = list.findIndex((t) => t.r === cell.r && t.c === cell.c);
		const next = list[i + (e.shiftKey ? -1 : 1)];
		if (!next) return;
		e.preventDefault();
		editor.checkpoint();
		editor.tableCell = { id: el.id, r: next.r, c: next.c };
		editor.cellFocusRequest++;
	}

	function setGrid(t: TableElement, rows: number, cols: number) {
		rows = Math.max(1, Math.min(30, Math.round(rows) || 1));
		cols = Math.max(1, Math.min(20, Math.round(cols) || 1));
		if (rows === t.rowHeights.length && cols === t.colWidths.length) return;
		set(resizeTableGrid($state.snapshot(t) as TableElement, rows, cols));
		const sel = editor.tableCell;
		if (sel?.id === t.id && (sel.r >= rows || sel.c >= cols)) editor.tableCell = null;
	}

	/** Column widths / row heights in mm, as the table is drawn. */
	function sizesMm(t: TableElement, axis: 'col' | 'row') {
		const box = contentSize(t);
		const e = axis === 'col' ? tableEdges(t.colWidths, box.w) : tableEdges(t.rowHeights, box.h);
		return e.slice(1).map((v, i) => v - e[i]);
	}

	/** Set one column width / row height in mm; the table grows or shrinks by the difference. */
	function setSizeMm(t: TableElement, axis: 'col' | 'row', i: number, mm: number) {
		const sizes = sizesMm(t, axis);
		sizes[i] = Math.max(1, mm);
		const total = sizes.reduce((a, b) => a + b, 0);
		// w/h are the box on the label; a quarter-turned table has its columns along the label's y.
		const quarter = t.rotation === 90 || t.rotation === 270;
		const alongW = (axis === 'col') !== quarter;
		set({ ...(axis === 'col' ? { colWidths: sizes } : { rowHeights: sizes }), ...(alongW ? { w: total } : { h: total }) });
	}

	function merge(dir: 'right' | 'down') {
		if (el?.type !== 'table' || !cell) return;
		const cells = mergeCells($state.snapshot(el) as TableElement, cell.r, cell.c, dir);
		if (cells) set({ cells });
	}

	function split() {
		if (el?.type !== 'table' || !cell) return;
		const cells = splitCell($state.snapshot(el) as TableElement, cell.r, cell.c);
		if (cells) set({ cells });
	}

	function set(patch: Partial<DesignElement>) {
		if (el) editor.update(el.id, patch);
	}

	function live(patch: Partial<DesignElement>) {
		if (el) editor.update(el.id, patch, false);
	}

	function num(e: Event) {
		const v = parseFloat((e.currentTarget as HTMLInputElement).value);
		return Number.isFinite(v) ? v : 0;
	}

	function rotate() {
		if (!el) return;
		const cx = el.x + el.w / 2;
		const cy = el.y + el.h / 2;
		set({ rotation: ((el.rotation + 90) % 360) as DesignElement['rotation'], w: el.h, h: el.w, x: cx - el.h / 2, y: cy - el.w / 2 });
	}

	const typeIcon: Record<DesignElement['type'], string> = { text: Type, icon: Shapes, shape: Square, qr: QrCode, image: Image, table: Table };
	const isDashed = (e: ShapeElement) => !!e.dashed && (e.shape === 'line' || !e.fill);
	const shapeIcon = (e: ShapeElement) =>
		e.shape === 'ellipse' ? (isDashed(e) ? CircleDashed : Circle) : e.shape === 'line' ? (isDashed(e) ? Ellipsis : Minus) : isDashed(e) ? SquareDashed : Square;
	const typeName = (e: DesignElement) =>
		e.type === 'text'
			? e.text.split('\n')[0] || tr('Text')
			: e.type === 'icon'
				? e.name
				: e.type === 'shape'
					? isDashed(e) ? tr(`dashed ${e.shape}`) : tr(e.shape)
					: e.type === 'qr'
						? tr('QR code')
						: e.type === 'table'
							? tr('Table {rows} × {cols}', { rows: e.rowHeights.length, cols: e.colWidths.length })
							: tr('Image');
</script>

<section class="inspector">
	{#if editor.selectedIds.length > 1}
		<div class="head">
			<h3 class="section-title">{tr('{n} elements', { n: editor.selectedIds.length })}</h3>
			<div class="row tight">
				<button class="btn sm icon ghost" title={tr('Duplicate (⌘D)')} onclick={() => editor.duplicate()}><Icon svg={Copy} size={15} /></button>
				<button class="btn sm icon ghost danger" title={tr('Delete (⌫)')} onclick={() => editor.remove()}><Icon svg={Trash2} size={15} /></button>
			</div>
		</div>
		<AlignPanel />
	{:else if !el}
		<h3 class="section-title">{tr('Layers')}</h3>
		{#if editor.elements.length}
			<div class="layers">
				<!-- Front layer first; numbered from the back, so adding an element doesn't renumber the others. -->
				{#each [...editor.elements].reverse() as item, i (item.id)}
					<button class="layer" onclick={() => (editor.selectedId = item.id)}>
						<span class="num">{editor.elements.length - i}</span>
						{#if item.type === 'icon'}{@html iconSvg(item.name, 16, 2)}{:else}<Icon svg={item.type === 'shape' ? shapeIcon(item) : typeIcon[item.type]} size={16} />{/if}
						<span>{typeName(item)}</span>
					</button>
				{/each}
			</div>
			<button class="btn sm ghost danger" onclick={() => editor.clear()}><Icon svg={Trash2} size={14} /> {tr('Clear label')}</button>
		{:else}
			<p class="muted">{tr('Nothing on the label yet. Select an element on the label to edit it here.')}</p>
		{/if}
	{:else}
		<div class="head">
			<h3 class="section-title">{el.type === 'qr' ? tr('QR code') : tr(el.type)}</h3>
			<div class="row tight">
				<button class="btn sm icon ghost" title={tr('Rotate 90°')} onclick={rotate}><Icon svg={RotateCw} size={15} /></button>
				<button class="btn sm icon ghost" class:active={el.invert} title={tr('White on black')} onclick={() => set({ invert: !el.invert })}><Icon svg={Contrast} size={15} /></button>
				<button class="btn sm icon ghost" title={tr('Bring to front')} onclick={() => editor.reorder(el.id, 'top')}><Icon svg={ArrowUpToLine} size={15} /></button>
				<button class="btn sm icon ghost" title={tr('Send to back')} onclick={() => editor.reorder(el.id, 'bottom')}><Icon svg={ArrowDownToLine} size={15} /></button>
				<button class="btn sm icon ghost" title={tr('Duplicate (⌘D)')} onclick={() => editor.duplicate()}><Icon svg={Copy} size={15} /></button>
				<button class="btn sm icon ghost danger" title={tr('Delete (⌫)')} onclick={() => editor.remove()}><Icon svg={Trash2} size={15} /></button>
			</div>
		</div>

		{#if el.type === 'text'}
			{@const t = el as TextElement}
			<textarea
				class="input"
				rows="3"
				bind:this={textArea}
				value={t.text}
				onfocus={() => editor.checkpoint()}
				oninput={(e) => live({ text: e.currentTarget.value })}
				placeholder={tr('Type label text')}
			></textarea>
			<label class="field">
				<span>{tr('Font')}</span>
				<select class="input" value={t.font} onchange={(e) => set({ font: e.currentTarget.value })}>
					{#each FONTS as f (f.family)}<option value={f.family} style:font-family={f.family}>{trText(f.label)}</option>{/each}
				</select>
			</label>
			<div class="row">
				<div class="segmented">
					<button class:on={t.bold} onclick={() => set({ bold: !t.bold })} title={tr('Bold')}><Icon svg={Bold} size={15} /></button>
					<button class:on={t.italic} onclick={() => set({ italic: !t.italic })} title={tr('Italic')}><Icon svg={Italic} size={15} /></button>
					<button class:on={t.underline} onclick={() => set({ underline: !t.underline })} title={tr('Underline')}><Icon svg={Underline} size={15} /></button>
				</div>
				<div class="segmented">
					<button class:on={t.align === 'left'} onclick={() => set({ align: 'left' })} title={tr('Align left')}><Icon svg={AlignLeft} size={15} /></button>
					<button class:on={t.align === 'center'} onclick={() => set({ align: 'center' })} title={tr('Center')}><Icon svg={AlignCenter} size={15} /></button>
					<button class:on={t.align === 'right'} onclick={() => set({ align: 'right' })} title={tr('Align right')}><Icon svg={AlignRight} size={15} /></button>
				</div>
				<div class="segmented">
					<button class:on={t.valign === 'top'} onclick={() => set({ valign: 'top' })} title={tr('Top')}><Icon svg={AlignVerticalJustifyStart} size={15} /></button>
					<button class:on={t.valign === 'middle'} onclick={() => set({ valign: 'middle' })} title={tr('Middle')}><Icon svg={AlignVerticalJustifyCenter} size={15} /></button>
					<button class:on={t.valign === 'bottom'} onclick={() => set({ valign: 'bottom' })} title={tr('Bottom')}><Icon svg={AlignVerticalJustifyEnd} size={15} /></button>
				</div>
			</div>
			<div class="grid2">
				<label class="check">
					<input type="checkbox" checked={t.fit} onchange={(e) => set({ fit: e.currentTarget.checked })} />
					{tr('Fit text to box')}
				</label>
				<label class="field inline" class:disabled={t.fit}>
					<span>{tr('Size (pt)')}</span>
					<input class="input" type="number" min="4" max="200" step="0.5" value={t.size} disabled={t.fit} onchange={(e) => set({ size: Math.max(2, num(e)) })} />
				</label>
			</div>
			{#if /\p{Extended_Pictographic}/u.test(t.text)}
				<label class="check">
					<input type="checkbox" checked={t.ditherEmoji !== false} onchange={(e) => set({ ditherEmoji: e.currentTarget.checked })} />
					{tr('Dither emoji (keeps their shading)')}
				</label>
				{#if t.ditherEmoji !== false}
					{@const gamma = t.emojiGamma ?? DEFAULT_EMOJI_GAMMA}
					<label class="field">
						<span>{tr('Emoji darkness')} · {gamma.toFixed(1)}</span>
						<input type="range" min="0.8" max="3" step="0.1" value={gamma} onpointerdown={() => editor.checkpoint()} oninput={(e) => live({ emojiGamma: num(e) })} />
					</label>
					<label class="check">
						<input type="checkbox" checked={t.emojiOutline !== false} onchange={(e) => set({ emojiOutline: e.currentTarget.checked })} />
						{tr('Outline emoji')}
					</label>
				{/if}
			{/if}
			<label class="field">
				<span>{tr('Line spacing')} · {t.lineHeight.toFixed(2)}</span>
				<input type="range" min="0.8" max="2" step="0.05" value={t.lineHeight} onpointerdown={() => editor.checkpoint()} oninput={(e) => live({ lineHeight: num(e) })} />
			</label>
		{:else if el.type === 'icon'}
			<div class="icon-row">
				<div class="icon-preview">{@html iconSvg(el.name, 32, el.strokeWidth)}</div>
				<div class="icon-name">{el.name}</div>
				<button class="btn sm" onclick={() => (editor.iconReplaceTarget = el.id)}><Icon svg={Replace} size={14} /> {tr('Change')}</button>
			</div>
			<label class="field">
				<span>{tr('Stroke width')} · {el.strokeWidth.toFixed(2)}</span>
				<input type="range" min="0.75" max="4" step="0.25" value={el.strokeWidth} onpointerdown={() => editor.checkpoint()} oninput={(e) => live({ strokeWidth: num(e) })} />
			</label>
		{:else if el.type === 'shape'}
			<div class="grid2">
				<label class="field">
					<span>{tr('Thickness (mm)')}</span>
					<input class="input" type="number" min="0.1" max="10" step="0.1" value={round(el.thickness)} onchange={(e) => set({ thickness: Math.max(0.1, num(e)) })} />
				</label>
				{#if el.shape === 'rect'}
					<label class="field">
						<span>{tr('Corner radius (mm)')}</span>
						<input class="input" type="number" min="0" max="50" step="0.5" value={round(el.radius)} onchange={(e) => set({ radius: Math.max(0, num(e)) })} />
					</label>
				{/if}
			</div>
			{#if el.shape !== 'line'}
				<label class="check"><input type="checkbox" checked={el.fill} onchange={(e) => set({ fill: e.currentTarget.checked })} /> {tr('Filled')}</label>
			{/if}
			{#if el.shape === 'line' || !el.fill}
				<label class="check"><input type="checkbox" checked={!!el.dashed} onchange={(e) => set({ dashed: e.currentTarget.checked })} /> {tr('Dashed')}</label>
			{/if}
		{:else if el.type === 'qr'}
			<label class="field">
				<span>{tr('Content (URL or text)')}</span>
				<textarea class="input" rows="2" bind:this={textArea} value={el.value} onfocus={() => editor.checkpoint()} oninput={(e) => live({ value: e.currentTarget.value })}></textarea>
			</label>
		{:else if el.type === 'table'}
			{@const t = el as TableElement}
			<!-- Two levels: the selected cell first, then settings for the whole table. -->
			<div class="subhead">
				<h4 class="section-title">{tr('Selected cell')}</h4>
				{#if cell}<span>{tr('row {row}, column {col}', { row: cell.r + 1, col: cell.c + 1 })}{cell.rs > 1 || cell.cs > 1 ? ` (${tr('merged')})` : ''}</span>{/if}
			</div>
			{#if cell}
				{@const c = t.cells[cell.r][cell.c]}
				<textarea
					class="input"
					rows="2"
					bind:this={cellArea}
					value={c.text}
					onfocus={() => editor.checkpoint()}
					oninput={(e) => setCell({ text: e.currentTarget.value }, false)}
					onkeydown={cellKey}
					placeholder={tr('Type cell text (Tab: next cell)')}
					aria-label={tr('Cell text')}
				></textarea>
				<div class="row">
					<div class="segmented">
						<button class:on={c.align === 'left'} onclick={() => setCell({ align: 'left' })} title={tr('Align this cell left')}><Icon svg={AlignLeft} size={15} /></button>
						<button class:on={c.align === 'center'} onclick={() => setCell({ align: 'center' })} title={tr('Center this cell')}><Icon svg={AlignCenter} size={15} /></button>
						<button class:on={c.align === 'right'} onclick={() => setCell({ align: 'right' })} title={tr('Align this cell right')}><Icon svg={AlignRight} size={15} /></button>
					</div>
					<div class="segmented">
						<button onclick={() => merge('right')} disabled={cell.c + cell.cs >= t.colWidths.length} title={tr('Merge with the cell to the right')}>
							<Icon svg={TableCellsMerge} size={15} /><Icon svg={ArrowRight} size={12} />
						</button>
						<button onclick={() => merge('down')} disabled={cell.r + cell.rs >= t.rowHeights.length} title={tr('Merge with the cell below')}>
							<Icon svg={TableCellsMerge} size={15} /><Icon svg={ArrowDown} size={12} />
						</button>
						<button onclick={split} disabled={cell.rs === 1 && cell.cs === 1} title={tr('Unmerge')}><Icon svg={TableCellsSplit} size={15} /></button>
					</div>
				</div>
			{:else}
				<p class="muted">{tr('Click a cell on the label to type in it. Drag the lines between cells to resize them.')}</p>
			{/if}
			<div class="subhead">
				<h4 class="section-title">{tr('Whole table')}</h4>
			</div>
			<div class="grid2">
				<label class="field">
					<span>{tr('Rows')}</span>
					<input class="input" type="number" min="1" max="30" step="1" value={t.rowHeights.length} onchange={(e) => setGrid(t, num(e), t.colWidths.length)} />
				</label>
				<label class="field">
					<span>{tr('Columns')}</span>
					<input class="input" type="number" min="1" max="20" step="1" value={t.colWidths.length} onchange={(e) => setGrid(t, t.rowHeights.length, num(e))} />
				</label>
			</div>
			<div class="field">
				<span>{tr('Column widths (mm)')}</span>
				<div class="sizes">
					{#each sizesMm(t, 'col') as v, i (i)}
						<input class="input" type="number" min="1" step="0.5" value={round(v)} onchange={(e) => setSizeMm(t, 'col', i, num(e))} aria-label={tr('Column {n} width', { n: i + 1 })} />
					{/each}
				</div>
			</div>
			<div class="field">
				<span>{tr('Row heights (mm)')}</span>
				<div class="sizes">
					{#each sizesMm(t, 'row') as v, i (i)}
						<input class="input" type="number" min="1" step="0.5" value={round(v)} onchange={(e) => setSizeMm(t, 'row', i, num(e))} aria-label={tr('Row {n} height', { n: i + 1 })} />
					{/each}
				</div>
			</div>
			<div class="grid2">
				<label class="check">
					<input type="checkbox" checked={t.border} onchange={(e) => set({ border: e.currentTarget.checked })} />
					{tr('Borders')}
				</label>
				<label class="field inline" class:disabled={!t.border}>
					<span>{tr('Line (mm)')}</span>
					<input class="input" type="number" min="0.1" max="3" step="0.05" value={Math.round(t.borderWidth * 100) / 100} disabled={!t.border} onchange={(e) => set({ borderWidth: Math.max(0.1, num(e)) })} />
				</label>
			</div>
			<label class="field">
				<span>{tr('Font')}</span>
				<select class="input" value={t.font} onchange={(e) => set({ font: e.currentTarget.value })}>
					{#each FONTS as f (f.family)}<option value={f.family} style:font-family={f.family}>{trText(f.label)}</option>{/each}
				</select>
			</label>
			<div class="row">
				<div class="segmented">
					<button class:on={t.bold} onclick={() => set({ bold: !t.bold })} title={tr('Bold')}><Icon svg={Bold} size={15} /></button>
				</div>
				<!-- None is highlighted while cells are aligned differently. -->
				<div class="segmented">
					<button class:on={tableAlign === 'left'} onclick={() => setTableAlign('left')} title={tr('Align all cells left')}><Icon svg={AlignLeft} size={15} /></button>
					<button class:on={tableAlign === 'center'} onclick={() => setTableAlign('center')} title={tr('Center all cells')}><Icon svg={AlignCenter} size={15} /></button>
					<button class:on={tableAlign === 'right'} onclick={() => setTableAlign('right')} title={tr('Align all cells right')}><Icon svg={AlignRight} size={15} /></button>
				</div>
				<div class="segmented">
					<button class:on={t.valign === 'top'} onclick={() => set({ valign: 'top' })} title={tr('Top')}><Icon svg={AlignVerticalJustifyStart} size={15} /></button>
					<button class:on={t.valign === 'middle'} onclick={() => set({ valign: 'middle' })} title={tr('Middle')}><Icon svg={AlignVerticalJustifyCenter} size={15} /></button>
					<button class:on={t.valign === 'bottom'} onclick={() => set({ valign: 'bottom' })} title={tr('Bottom')}><Icon svg={AlignVerticalJustifyEnd} size={15} /></button>
				</div>
			</div>
			<div class="grid2">
				<label class="field">
					<span>{tr('Size (pt)')}</span>
					<input class="input" type="number" min="3" max="72" step="0.5" value={t.size} onchange={(e) => set({ size: Math.max(2, num(e)) })} />
				</label>
				<label class="field">
					<span>{tr('Cell padding (mm)')}</span>
					<input class="input" type="number" min="0" max="10" step="0.1" value={round(t.padding)} onchange={(e) => set({ padding: Math.max(0, num(e)) })} />
				</label>
			</div>
		{:else if el.type === 'image'}
			<div class="checks">
				<label class="check"><input type="checkbox" checked={el.dither} onchange={(e) => set({ dither: e.currentTarget.checked })} /> {tr('Dither (for photos)')}</label>
				<label class="check"><input type="checkbox" checked={!!el.colorAsBlack} onchange={(e) => set({ colorAsBlack: e.currentTarget.checked })} /> {tr('Colours print as black')}</label>
			</div>
			<label class="field">
				<span>{tr('Threshold')} · {el.threshold}</span>
				<input type="range" min="10" max="245" step="1" value={el.threshold} onpointerdown={() => editor.checkpoint()} oninput={(e) => live({ threshold: num(e) })} />
			</label>
		{/if}

		<div class="geom">
			<label class="field"><span>{tr('X (mm)')}</span><input class="input" type="number" step="0.5" value={round(el.x)} onchange={(e) => set({ x: num(e) })} /></label>
			<label class="field"><span>{tr('Y (mm)')}</span><input class="input" type="number" step="0.5" value={round(el.y)} onchange={(e) => set({ y: num(e) })} /></label>
			<label class="field"><span>{tr('Width')}</span><input class="input" type="number" min="1" step="0.5" value={round(el.w)} onchange={(e) => set({ w: Math.max(1, num(e)) })} /></label>
			<label class="field"><span>{tr('Height')}</span><input class="input" type="number" min="1" step="0.5" value={round(el.h)} onchange={(e) => set({ h: Math.max(1, num(e)) })} /></label>
		</div>
		<AlignPanel />
	{/if}
</section>

<style>
	.inspector {
		display: flex;
		flex-direction: column;
		gap: 12px;
	}

	.head {
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: 8px;
	}

	/* Heading of a group of settings inside one element's inspector. */
	.subhead {
		display: flex;
		align-items: baseline;
		justify-content: space-between;
		gap: 8px;
		padding-top: 10px;
		border-top: 1px solid var(--line);
	}

	.subhead .section-title {
		margin: 0;
	}

	.subhead span {
		font-size: 12px;
		color: var(--muted);
	}

	.head .section-title {
		margin: 0;
	}

	.tight {
		gap: 0;
	}

	.row {
		flex-wrap: wrap;
	}

	.segmented button {
		min-width: 30px;
	}

	.check {
		display: flex;
		align-items: center;
		gap: 8px;
		font-size: 13px;
		align-self: end;
		height: 34px;
	}

	/* `align-self: end` lines a checkbox up with the input beside it in a grid; on its own row in
	   the panel it would push the checkbox to the right edge instead. */
	.inspector > .check,
	.checks .check {
		align-self: start;
	}

	/* Checkboxes that belong together, stacked closely. */
	.checks {
		display: flex;
		flex-direction: column;
	}

	.checks .check {
		height: 26px;
	}

	.field.disabled {
		opacity: 0.5;
	}

	.sizes {
		display: grid;
		grid-template-columns: repeat(auto-fill, minmax(56px, 1fr));
		gap: 6px;
	}

	.sizes .input {
		padding: 0 6px;
	}

	.geom {
		display: grid;
		grid-template-columns: repeat(4, 1fr);
		gap: 6px;
	}

	.geom .input {
		padding: 0 6px;
	}

	input[type='range'] {
		width: 100%;
		accent-color: var(--accent);
	}

	.icon-row {
		display: flex;
		align-items: center;
		gap: 10px;
	}

	.icon-preview {
		width: 48px;
		height: 48px;
		display: grid;
		place-items: center;
		border-radius: 10px;
		background: var(--panel-2);
		border: 1px solid var(--line);
	}

	.icon-name {
		flex: 1;
		font-weight: 500;
		overflow: hidden;
		text-overflow: ellipsis;
	}

	.layers {
		display: flex;
		flex-direction: column;
		gap: 2px;
		max-height: 220px;
		overflow: auto;
	}

	.layer {
		display: flex;
		align-items: center;
		gap: 8px;
		padding: 6px 8px;
		border: 0;
		border-radius: 7px;
		background: transparent;
		text-align: left;
		color: var(--text);
	}

	.layer:hover {
		background: var(--panel-2);
	}

	.layer span {
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
	}

	.layer .num {
		flex: none;
		min-width: 14px;
		text-align: right;
		color: var(--muted);
		font-size: 12px;
		font-variant-numeric: tabular-nums;
	}

	.danger:hover:not(:disabled) {
		color: var(--err);
	}

	.muted {
		color: var(--muted);
		margin: 0;
		font-size: 13px;
	}
</style>
