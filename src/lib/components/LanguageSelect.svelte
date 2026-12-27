<script lang="ts">
	import { Languages } from 'lucide-static';
	import Icon from './Icon.svelte';
	import { LANGUAGES, i18n, tr, type Lang } from '../i18n/index.svelte';

	/** `compact` shows just the language code, for a phone's narrow header. */
	let { compact = false }: { compact?: boolean } = $props();
</script>

<label class="btn sm ghost language" title={tr('Language')}>
	{#if !compact}<Icon svg={Languages} size={15} />{/if}
	<select value={i18n.lang} onchange={(e) => i18n.setLang(e.currentTarget.value as Lang)} aria-label={tr('Language')}>
		{#each Object.entries(LANGUAGES) as [lang, name] (lang)}<option value={lang} {lang}>{compact ? lang.toUpperCase() : name}</option>{/each}
	</select>
</label>

<style>
	.language:focus-within {
		border-color: var(--line-strong);
	}

	select {
		border: 0;
		outline: 0;
		padding: 0;
		background: transparent;
		color: inherit;
		font: inherit;
		cursor: pointer;
	}

	option {
		background: var(--panel);
		color: var(--text);
	}
</style>
