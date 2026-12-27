<script lang="ts">
	import { TriangleAlert } from 'lucide-static';
	import Icon from './Icon.svelte';
	import { editor } from '../stores/editor.svelte';
	import { printer } from '../stores/printer.svelte';
	import { series } from '../stores/series.svelte';
	import type { QrElement, QrLevel } from '../design/model';
	import {
		DEFAULT_QR_LEVEL, EMPTY_CONTACT, EMPTY_WIFI, QR_LEVELS, contactValue, parseContact, parseWifi, qrIssue, wifiValue,
		type Contact, type Wifi, type WifiSecurity
	} from '../design/qr';
	import { tr, trText } from '../i18n/index.svelte';

	/** Mount one per element (`{#key el.id}`): which form is open belongs to the element. */
	let { el, textArea = $bindable() }: { el: QrElement; textArea?: HTMLTextAreaElement | HTMLInputElement } = $props();

	type View = 'text' | 'wifi' | 'contact';
	const viewOf = (value: string): View => (parseWifi(value) ? 'wifi' : parseContact(value) ? 'contact' : 'text');

	// Chosen once and by the buttons, not on every change, so typing "WIFI:…" as text doesn't
	// swap the text field for a form halfway.
	// svelte-ignore state_referenced_locally
	let view = $state<View>(viewOf(el.value));

	// The code's text is the only copy of the data: the forms read it and write it back.
	const wifi = $derived(parseWifi(el.value));
	const contact = $derived(parseContact(el.value));
	const w = $derived(wifi ?? EMPTY_WIFI);
	const c = $derived(contact ?? EMPTY_CONTACT);
	/** The open form is still empty because the code holds something else. */
	const unused = $derived((view === 'wifi' && !wifi) || (view === 'contact' && !contact));

	const setValue = (value: string) => editor.update(el.id, { value }, false);
	const setWifi = (patch: Partial<Wifi>) => setValue(wifiValue({ ...w, ...patch }));
	const setContact = (patch: Partial<Contact>) => setValue(contactValue({ ...c, ...patch }));

	/** Kept while the network is set to open, in case that was a slip. */
	let lastPassword = '';
	function setSecurity(security: WifiSecurity) {
		editor.checkpoint();
		if (w.password) lastPassword = w.password;
		setWifi({ security, password: security === 'nopass' ? '' : w.password || lastPassword });
	}

	const CONTACT_FIELDS: { key: keyof Contact; label: string; type?: string }[] = [
		{ key: 'firstName', label: 'First name' },
		{ key: 'lastName', label: 'Last name' },
		{ key: 'company', label: 'Company' },
		{ key: 'phone', label: 'Phone', type: 'tel' },
		{ key: 'email', label: 'Email' },
		{ key: 'website', label: 'Website' }
	];

	const missing = $derived(
		unused
			? tr('The code keeps its current content until you fill this in.')
			: view === 'wifi' && !w.ssid
				? tr('Enter the network name to get a working code.')
				: view === 'wifi' && w.security !== 'nopass' && !w.password
					? tr('Enter the password, or set security to None.')
					: view === 'contact' && !c.firstName && !c.lastName && !c.company
						? tr('Enter a name or company to get a working code.')
						: null
	);

	const issue = $derived(qrIssue(series.longest(el), printer.dpmm));
	const mm = (v: number) => v.toFixed(1);
	/** The size that reads well still fits on the label. */
	const canEnlarge = $derived(issue?.kind === 'too-small' && issue.minMm <= Math.min(editor.view.lengthMm, editor.view.widthMm));

	/** Grow around the center, moved back onto the label where it would stick out. */
	function enlarge(size: number) {
		const place = (pos: number, old: number, label: number) => Math.max(0, Math.min(label - size, pos + (old - size) / 2));
		editor.update(el.id, { x: place(el.x, el.w, editor.view.lengthMm), y: place(el.y, el.h, editor.view.widthMm), w: size, h: size });
	}
</script>

<div class="segmented">
	<button class:on={view === 'text'} aria-pressed={view === 'text'} onclick={() => (view = 'text')}>{tr('Text')}</button>
	<button class:on={view === 'wifi'} aria-pressed={view === 'wifi'} onclick={() => (view = 'wifi')}>Wi-Fi</button>
	<button class:on={view === 'contact'} aria-pressed={view === 'contact'} onclick={() => (view = 'contact')}>{tr('Contact')}</button>
</div>

{#if view === 'text'}
	<label class="field">
		<span>{tr('Content (URL or text)')}</span>
		<textarea class="input" rows="2" bind:this={textArea} value={el.value} onfocus={() => editor.checkpoint()} oninput={(e) => setValue(e.currentTarget.value)}></textarea>
	</label>
{:else if view === 'wifi'}
	<label class="field">
		<span>{tr('Network name (SSID)')}</span>
		<input class="input" autocomplete="off" autocapitalize="off" spellcheck="false" value={w.ssid} onfocus={() => editor.checkpoint()} oninput={(e) => setWifi({ ssid: e.currentTarget.value })} />
	</label>
	<label class="field">
		<span>{tr('Security')}</span>
		<select class="input" value={w.security} onchange={(e) => setSecurity(e.currentTarget.value as WifiSecurity)}>
			<option value="WPA">WPA / WPA2 / WPA3</option>
			<option value="WEP">WEP</option>
			<option value="nopass">{tr('None (open network)')}</option>
		</select>
	</label>
	{#if w.security !== 'nopass'}
		<label class="field">
			<span>{tr('Password')}</span>
			<input class="input" autocomplete="off" autocapitalize="off" spellcheck="false" value={w.password} onfocus={() => editor.checkpoint()} oninput={(e) => setWifi({ password: e.currentTarget.value })} />
		</label>
	{/if}
	<label class="check">
		<input type="checkbox" checked={w.hidden} onchange={(e) => { editor.checkpoint(); setWifi({ hidden: e.currentTarget.checked }); }} />
		{tr('Hidden network')}
	</label>
{:else}
	<div class="grid2">
		{#each CONTACT_FIELDS as f (f.key)}
			<label class="field">
				<span>{trText(f.label)}</span>
				<input class="input" type={f.type ?? 'text'} autocomplete="off" value={c[f.key]} onfocus={() => editor.checkpoint()} oninput={(e) => setContact({ [f.key]: e.currentTarget.value })} />
			</label>
		{/each}
	</div>
{/if}
{#if missing}<p class="hint">{missing}</p>{/if}

<label class="field">
	<span>{tr('Damage tolerance')}</span>
	<select class="input" value={el.level ?? DEFAULT_QR_LEVEL} onchange={(e) => editor.update(el.id, { level: e.currentTarget.value as QrLevel })}>
		{#each QR_LEVELS as l (l.value)}<option value={l.value}>{trText(l.label)}</option>{/each}
	</select>
</label>
<p class="hint">{tr('More tolerance survives scratches and dirt better, but makes a denser code that needs more room.')}</p>

{#if issue}
	<div class="note" role="status">
		<Icon svg={TriangleAlert} size={15} />
		<div>
			{#if issue.kind === 'too-long'}
				{tr('This is more than a QR code can hold. Shorten the content or lower the damage tolerance.')}
			{:else}
				{tr('Too small to scan reliably: {size} mm, and this content needs {min} mm.', { size: mm(issue.sizeMm), min: mm(issue.minMm) })}
				{#if canEnlarge}
					{@const size = issue.minMm}
					<button class="btn sm" onclick={() => enlarge(size)}>{tr('Enlarge to {size} mm', { size: mm(size) })}</button>
				{:else}
					{tr("That doesn't fit on this label, so shorten the content or lower the damage tolerance.")}
				{/if}
			{/if}
		</div>
	</div>
{/if}

<style>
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

	.note {
		display: flex;
		gap: 8px;
		padding: 8px 10px;
		border-radius: 8px;
		font-size: 13px;
		background: var(--warn-soft);
		color: var(--warn);
	}

	.note .btn {
		display: flex;
		margin-top: 8px;
		color: var(--text);
	}
</style>
