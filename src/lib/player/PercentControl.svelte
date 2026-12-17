<script lang="ts">
	import { useI18n } from '#lib/i18n.js';
	const { t } = useI18n();
	import { Metronome, Minus, Plus, Search } from '@lucide/svelte';
	import { onDestroy } from 'svelte';

	let {
		label,
		value,
		disabled = false,
		onchange
	}: {
		label: 'Vitesse' | 'Zoom';
		value: number;
		disabled?: boolean;
		onchange: (percent: number) => void;
	} = $props();

	const speed = $derived(label === 'Vitesse');
	const min = 5,
		max = 300;
	let timer: ReturnType<typeof setTimeout> | undefined;
	let pointer: number | undefined;

	function stop() {
		clearTimeout(timer);
		pointer = undefined;
	}

	function start(event: PointerEvent & { currentTarget: HTMLButtonElement }, delta: number) {
		if (!event.isPrimary || event.button !== 0 || disabled) return;
		stop();
		pointer = event.pointerId;
		event.currentTarget.setPointerCapture(pointer);
		function step(delay: number) {
			if (disabled || pointer === undefined) return;
			const next = Math.min(max, Math.max(min, value + delta));
			onchange(next);
			if (next > min && next < max) timer = setTimeout(() => step(70), delay);
			else stop();
		}
		step(550);
	}

	function release(event: PointerEvent) {
		if (event.pointerId === pointer) stop();
	}
	onDestroy(stop);
</script>

<svelte:window onblur={stop} />

{#snippet adjust(delta: number, name: string)}
	<button
		aria-label={name}
		title={name}
		disabled={disabled || (delta < 0 ? value <= min : value >= max)}
		onpointerdown={(event) => start(event, delta)}
		onpointerup={release}
		onpointercancel={release}
		onlostpointercapture={release}
		oncontextmenu={(event) => event.preventDefault()}
		onclick={(event) => {
			// Pointer presses already stepped on pointerdown. Keep native keyboard and assistive clicks.
			if (event.detail === 0) onchange(value + delta);
		}}
	>
		{#if delta < 0}<Minus size={16} />{:else}<Plus size={16} />{/if}
	</button>
{/snippet}

<div class="control" role="group" aria-label={t(label)}>
	{@render adjust(-5, speed ? t('Ralentir') : t('Dézoomer'))}
	<button
		class="percent"
		title={`${t(label)} · ${t('Revenir à 100 %')}`}
		aria-label={`${t(label)} ${value} %, ${t('revenir à 100 %')}`}
		{disabled}
		onclick={() => onchange(100)}
	>
		{#if speed}<Metronome size={18} />{:else}<Search size={16} />{/if}
		{value} %
	</button>
	{@render adjust(5, speed ? t('Accélérer') : t('Zoomer'))}
</div>

<style>
	.control {
		display: flex;
		align-items: center;
		background: #121417;
		border-radius: 10px;
		border: 1px solid #33363c;
	}
	button {
		height: 36px;
		width: 30px;
		touch-action: none;
		user-select: none;
		-webkit-touch-callout: none;
	}
	button:disabled {
		color: #686b71;
	}
	button:active:not(:disabled) {
		color: var(--lime);
	}
	.percent {
		width: 74px;
		gap: 5px;
		white-space: nowrap;
		font-variant-numeric: tabular-nums;
		font-size: 13px;
	}
	@media (max-width: 510px) {
		.percent {
			width: 67px;
			font-size: 12px;
			gap: 3px;
		}
	}
	@media (max-height: 500px) {
		button {
			height: 30px;
		}
	}
</style>
