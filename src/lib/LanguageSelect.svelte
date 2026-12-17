<script lang="ts">
	import { ChevronDown, Languages } from '@lucide/svelte';
	import { useI18n } from '#lib/i18n.js';

	const i18n = useI18n();
</script>

<label>
	<Languages size={17} aria-hidden="true" />
	<span aria-hidden="true">{i18n.locale.toUpperCase()}</span>
	<ChevronDown size={14} aria-hidden="true" />
	<select
		aria-label={i18n.t('Langue')}
		value={i18n.locale}
		onchange={(event) => void i18n.setLocale(event.currentTarget.value)}
	>
		<option value="en" lang="en">English</option>
		<option value="fr" lang="fr">Français</option>
	</select>
</label>

<style>
	label {
		position: relative;
		display: flex;
		align-items: center;
		gap: 6px;
		margin-left: auto;
		min-height: 44px;
		font-size: 13px;
		font-weight: 650;
		color: #c3c6cb;
	}
	label:hover,
	label:focus-within {
		color: var(--lime);
	}
	label:has(:focus-visible) {
		outline: 2px solid var(--lime);
		outline-offset: 2px;
		border-radius: 6px;
	}
	select {
		position: absolute;
		inset: 0;
		width: 100%;
		height: 100%;
		opacity: 0;
		cursor: pointer;
		font-size: 16px;
	}
	@media (max-width: 440px) {
		label :global(svg:first-child) {
			display: none;
		}
		label {
			justify-content: center;
			min-width: 44px;
			gap: 3px;
		}
	}
</style>
