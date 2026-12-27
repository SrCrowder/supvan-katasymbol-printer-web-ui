<script lang="ts">
	import { CircleAlert, CircleCheck, Download, Minus, Move, Octagon, Plug, Plus, Printer, SlidersHorizontal, TriangleAlert, X } from 'lucide-static';
	import Icon from './Icon.svelte';
	import LabelPicker from './LabelPicker.svelte';
	import SeriesPanel from './SeriesPanel.svelte';
	import ConnectHelp from './ConnectHelp.svelte';
	import { editor } from '../stores/editor.svelte';
	import { series } from '../stores/series.svelte';
	import { printer } from '../stores/printer.svelte';
	import { renderBitmap, bitmapToCanvas } from '../design/render';
	import { qrIssue } from '../design/qr';
	import { hardestBarcode, isReadable } from '../design/barcode';
	import { familyOptions } from '../printer/options';
	import { fromBitmap, rotate, toBitmap } from '../printer/bitmap';
	import { contentSize, type DesignElement } from '../design/model';
	import type { Bitmap, LabelSpec } from '../printer/types';
	import { tr, trText } from '../i18n/index.svelte';

	let rendering = $state(false);
	let done = $state(false);
	let doneTimer: ReturnType<typeof setTimeout>;

	const opts = $derived(familyOptions(printer.family, editor.label));
	const phaseText = {
		preparing: 'Preparing',
		checking: 'Checking printer',
		sending: 'Sending',
		printing: 'Printing',
		finishing: 'Finishing',
		done: 'Done'
	} as const;

	/** Stored settings this printer and label don't offer fall back to the family default. */
	const density = $derived.by(() => {
		const d = opts.density;
		return d && (editor.density < d.min || editor.density > d.max) ? d.default : editor.density;
	});
	const cutType = $derived.by(() => {
		const cuts = opts.cutTypes;
		return cuts && !cuts.some((c) => c.value === editor.cutType) ? cuts[0].value : editor.cutType;
	});

	/** Labels one press of Print makes. */
	const total = $derived(series.printCount * editor.copies);

	/** The label and orientation to draw for. */
	const frame = () => ({ label: $state.snapshot(editor.label) as LabelSpec, view: $state.snapshot(editor.view) as LabelSpec, turned: editor.turned });

	/** One label. `bmp` is the design as edited, `printBmp` the same dots in the label's own frame. */
	async function render(elements: DesignElement[], { label, view, turned } = frame()) {
		const size = printer.canvasSize(label);
		const bmp = await renderBitmap({ elements }, view.lengthMm, view.widthMm, turned ? size.height : size.width, turned ? size.width : size.height, printer.dpmm);
		// Edited in the other orientation: turn the dots back onto the label just before printing.
		return { view, bmp, printBmp: turned ? toBitmap(rotate(fromBitmap(bmp), 90)) : bmp };
	}

	async function print() {
		done = false;
		rendering = true;
		try {
			// Taken before drawing starts, so edits made meanwhile don't end up on half of the labels.
			const at = frame();
			const pages: Bitmap[] = [];
			for (const elements of series.printElements()) {
				pages.push((await render(elements, at)).printBmp);
				// Let the page breathe between the labels of a long series.
				if (pages.length % 10 === 0) await new Promise((r) => setTimeout(r));
			}
			rendering = false;
			await printer.print(pages, at.label, {
				density: opts.density ? density : 4,
				copies: editor.copies,
				cutType: opts.cutTypes ? cutType : undefined,
				offsetX,
				offsetY
			});
			done = true;
			clearTimeout(doneTimer);
			doneTimer = setTimeout(() => (done = false), 4000);
		} catch (e) {
			console.error(e);
		} finally {
			rendering = false;
		}
	}

	async function downloadPng() {
		const { view, bmp } = await render(series.elements());
		const c = document.createElement('canvas');
		bitmapToCanvas(bmp, c, [0, 0, 0]);
		const a = document.createElement('a');
		a.href = c.toDataURL('image/png');
		a.download = `label-${view.lengthMm}x${view.widthMm}mm${series.on && series.count ? `-${series.index + 1}` : ''}.png`;
		a.click();
	}

	const pct = $derived(printer.progress ? Math.round((Math.max(0, printer.progress.page - 0.5) / Math.max(1, printer.progress.pages)) * 100) : 0);
	const errors = $derived(printer.status?.errors ?? []);
	/** The printer reports a job running although we are not printing (e.g. an interrupted print). */
	const strayJob = $derived(printer.state === 'ready' && !!printer.status?.printing);
	let showOffsets = $state(false);
	let showAdvanced = $state(false);
	/** Offsets in the family's units, limited to its range (a stored value may come from another family). */
	const clampOffset = (v: number) => Math.max(-opts.offset.max, Math.min(opts.offset.max, v));
	const offsetX = $derived(clampOffset(editor.offsetX));
	const offsetY = $derived(clampOffset(editor.offsetY));
	const offsetMm = (v: number) => ((v * opts.offset.dots) / printer.dpmm).toFixed(1);
	const warnings = $derived(printer.status?.warnings ?? []);
	/** Codes that may not scan on some label. The selected one is left out: its settings say so already. */
	const badQr = $derived(editor.elements.find((e) => e.type === 'qr' && e.id !== editor.selectedId && qrIssue(series.longest(e), printer.dpmm)));
	const badBarcode = $derived(
		editor.elements.find((e) => {
			if (e.type !== 'barcode' || e.id === editor.selectedId) return false;
			const code = hardestBarcode(series.variants(e));
			return typeof code === 'string' || !isReadable(code, contentSize(e).w, printer.dpmm);
		})
	);
</script>

<section class="block">
	<h3 class="section-title">{tr('Label')}</h3>
	<LabelPicker />
</section>

<SeriesPanel />

<section class="block">
	<h3 class="section-title">{tr('Print')}</h3>
	{#if opts.density}
		{@const range = opts.density}
		<div class="field">
			<span>{tr('Darkness')} · {density}</span>
			<div class="density">
				{#each Array.from({ length: range.max - range.min + 1 }, (_, i) => i + range.min) as d (d)}
					<button class:on={density === d} onclick={() => (editor.density = d)} title={`${tr('Darkness')} ${d}`}>{d}</button>
				{/each}
			</div>
		</div>
	{/if}
	{#if opts.cutTypes}
		<label class="field">
			<span>{tr('Cut')}</span>
			<select class="input" value={cutType} onchange={(e) => (editor.cutType = Number(e.currentTarget.value))}>
				{#each opts.cutTypes as c (c.value)}<option value={c.value}>{trText(c.label)}</option>{/each}
			</select>
		</label>
	{/if}
	<div class="field">
		<span>{series.on ? tr('Copies of the series') : tr('Copies')}</span>
		<div class="copies">
			<button class="btn sm icon" onclick={() => (editor.copies = Math.max(1, editor.copies - 1))} disabled={editor.copies <= 1} aria-label={tr('Fewer copies')}><Icon svg={Minus} size={14} /></button>
			<input class="input" type="number" min="1" max="999" bind:value={editor.copies} onchange={() => (editor.copies = Math.max(1, Math.min(999, Math.round(editor.copies || 1))))} aria-label={tr('Copies')} />
			<button class="btn sm icon" onclick={() => (editor.copies = Math.min(999, editor.copies + 1))} aria-label={tr('More copies')}><Icon svg={Plus} size={14} /></button>
		</div>
	</div>

	{#each errors as msg (msg)}
		<div class="note err"><Icon svg={CircleAlert} size={15} /> {trText(msg)}</div>
	{/each}
	{#each warnings as msg (msg)}
		<div class="note warn"><Icon svg={TriangleAlert} size={15} /> {trText(msg)}</div>
	{/each}
	{#if badQr}
		<div class="note warn">
			<Icon svg={TriangleAlert} size={15} /> {tr('A QR code may not scan.')}
			<button class="btn sm" onclick={() => (editor.selectedId = badQr.id)}>{tr('Show')}</button>
		</div>
	{/if}
	{#if badBarcode}
		<div class="note warn">
			<Icon svg={TriangleAlert} size={15} /> {tr('A barcode may not scan.')}
			<button class="btn sm" onclick={() => (editor.selectedId = badBarcode.id)}>{tr('Show')}</button>
		</div>
	{/if}
	{#if printer.error && printer.connected}
		<div class="note err"><Icon svg={CircleAlert} size={15} /> {trText(printer.error)}</div>
	{/if}

	<div class="offsets">
		<button class="btn ghost sm" class:active={showOffsets || offsetX || offsetY} onclick={() => (showOffsets = !showOffsets)}>
			<Icon svg={Move} size={14} /> {tr('Position offset')}{offsetX || offsetY ? ` (${offsetMm(offsetX)}, ${offsetMm(offsetY)} mm)` : ''}
		</button>
		{#if showOffsets}
			<label class="field">
				<span>{tr('Horizontal')} · {offsetMm(offsetX)} mm</span>
				<input type="range" min={-opts.offset.max} max={opts.offset.max} step="1" bind:value={editor.offsetX} onchange={() => editor.persist()} />
			</label>
			<label class="field">
				<span>{tr('Vertical')} · {offsetMm(offsetY)} mm</span>
				<input type="range" min={-opts.offset.max} max={opts.offset.max} step="1" bind:value={editor.offsetY} onchange={() => editor.persist()} />
			</label>
			<button class="btn sm" onclick={() => { editor.offsetX = 0; editor.offsetY = 0; editor.persist(); }}>{tr('Reset')}</button>
		{/if}
	</div>

	{#if opts.flipOrientation}
		<div class="advanced">
			<button class="btn ghost sm" class:active={showAdvanced || printer.flipOrientation} onclick={() => (showAdvanced = !showAdvanced)} aria-expanded={showAdvanced}>
				<Icon svg={SlidersHorizontal} size={14} /> {tr('Advanced')}{printer.flipOrientation ? ` (${tr('orientation flipped')})` : ''}
			</button>
			{#if showAdvanced}
				<label class="check">
					<input type="checkbox" checked={printer.flipOrientation} onchange={(e) => printer.setFlipOrientation(e.currentTarget.checked)} />
					{tr('Flip orientation (Experimental)')}
				</label>
				<p class="hint">{tr('A workaround for T50M Pro printers that print labels in the wrong orientation: turns the label 90° on the print head when printing. The preview stays as it is.')}</p>
			{/if}
		</div>
	{/if}

	{#if strayJob}
		<div class="note warn">
			<Icon svg={TriangleAlert} size={15} /> {tr('The printer is still running a job.')}
			<button class="btn sm" onclick={() => printer.stopPrinter()}><Icon svg={Octagon} size={14} /> {tr('Stop printer')}</button>
		</div>
	{/if}

	{#if printer.state === 'printing'}
		<div class="progress">
			<div class="progress-top">
				<span>{tr(phaseText[printer.progress?.phase ?? 'preparing'])}{printer.progress && printer.progress.pages > 1 ? ` · ${printer.progress.page}/${printer.progress.pages}` : ''}…</span>
				<button class="btn sm ghost" onclick={() => printer.cancel()}><Icon svg={X} size={14} /> {tr('Cancel')}</button>
			</div>
			<div class="bar"><div style:width="{pct}%"></div></div>
		</div>
	{:else if done}
		<div class="note ok"><Icon svg={CircleCheck} size={15} /> {tr('Sent to printer')}</div>
	{/if}

	{#if printer.connected}
		<button class="btn primary big" onclick={print} disabled={printer.state === 'printing' || rendering || errors.length > 0 || !total}>
			<Icon svg={Printer} size={18} />
			{total === 1 ? tr('Print label') : tr('Print {n} labels', { n: total })}
		</button>
	{:else}
		<button
			class="btn primary big"
			onclick={() => (printer.supported ? printer.connect() : printer.connectBluetooth())}
			disabled={!printer.supported && !printer.bluetoothSupported}
		>
			<Icon svg={Plug} size={18} /> {tr('Connect printer to print')}
		</button>
		<ConnectHelp />
	{/if}
	<button class="btn ghost sm" onclick={downloadPng}><Icon svg={Download} size={14} /> {tr('Download as PNG')}</button>
</section>

{#if printer.debug}
	<section class="block">
		<div class="log-head">
			<h3 class="section-title">{tr('Connection log')}</h3>
			<button class="btn ghost sm" onclick={() => navigator.clipboard.writeText(printer.log.join('\n'))}>{tr('Copy')}</button>
		</div>
		<pre class="log">{printer.log.slice(-80).join('\n') || tr('No traffic yet')}</pre>
	</section>
{/if}

<style>
	.block {
		display: flex;
		flex-direction: column;
		gap: 12px;
	}

	.block .section-title {
		margin: 0;
	}

	.density {
		display: grid;
		grid-template-columns: repeat(auto-fit, minmax(24px, 1fr));
		gap: 3px;
	}

	.density button {
		height: 30px;
		border: 1px solid var(--line);
		border-radius: 6px;
		background: var(--panel);
		font-size: 13px;
		font-variant-numeric: tabular-nums;
		color: var(--muted);
	}

	.density button:hover {
		border-color: var(--line-strong);
	}

	.density button.on {
		background: var(--text);
		border-color: var(--text);
		color: var(--panel);
	}

	.copies {
		display: flex;
		gap: 6px;
		align-items: center;
	}

	.copies .input {
		width: 72px;
		text-align: center;
		height: 28px;
	}

	.big {
		height: 44px;
		font-size: 15px;
		font-weight: 600;
		border-radius: 10px;
	}

	.note {
		display: flex;
		align-items: center;
		gap: 8px;
		padding: 8px 10px;
		border-radius: 8px;
		font-size: 13px;
	}

	.note.err {
		background: var(--err-soft);
		color: var(--err);
	}

	.note.warn {
		background: var(--warn-soft);
		color: var(--warn);
	}

	.note.ok {
		background: var(--ok-soft);
		color: var(--ok);
	}

	.offsets,
	.advanced {
		display: flex;
		flex-direction: column;
		gap: 8px;
		align-items: stretch;
	}

	.offsets > .btn,
	.advanced > .btn {
		align-self: flex-start;
	}

	.check {
		display: flex;
		align-items: center;
		gap: 8px;
		font-size: 13px;
	}

	.hint {
		margin: 0;
		font-size: 12px;
		color: var(--muted);
	}

	input[type='range'] {
		width: 100%;
		accent-color: var(--accent);
	}

	.note .btn {
		margin-left: auto;
	}

	.log-head {
		display: flex;
		align-items: center;
		justify-content: space-between;
	}

	.log {
		margin: 0;
		max-height: 240px;
		overflow: auto;
		font-size: 10.5px;
		line-height: 1.35;
		background: var(--panel-2);
		border: 1px solid var(--line);
		border-radius: 8px;
		padding: 8px;
		white-space: pre-wrap;
		word-break: break-all;
	}

	.progress {
		display: flex;
		flex-direction: column;
		gap: 6px;
		font-size: 13px;
	}

	.progress-top {
		display: flex;
		align-items: center;
		justify-content: space-between;
	}

	.bar {
		height: 6px;
		border-radius: 3px;
		background: var(--panel-2);
		overflow: hidden;
	}

	.bar div {
		height: 100%;
		background: var(--accent);
		transition: width 0.3s;
	}
</style>
