<script lang="ts">
	import { useI18n } from '#lib/i18n.js';
	const { t } = useI18n();
	import { onDestroy } from 'svelte';
	import { AudioLines, Piano, SlidersVertical, Volume2, VolumeX } from '@lucide/svelte';

	let {
		original,
		volume,
		mix,
		setVolume,
		setMix
	}: {
		original: boolean;
		volume: number;
		mix: number;
		setVolume: (value: number) => void;
		setMix: (value: number) => void;
	} = $props();

	type Panel = 'volume' | 'mix';
	let open = $state<Panel | null>(null);
	let unmuted = 85;
	let root: HTMLDivElement;
	let hideTimer: ReturnType<typeof setTimeout>;
	onDestroy(() => clearTimeout(hideTimer));

	function hover(event: PointerEvent, panel: Panel) {
		clearTimeout(hideTimer);
		if (event.pointerType === 'mouse') open = panel;
	}
	function leave(event: PointerEvent) {
		// Allow diagonal movement from the trigger to the left-hand mix buttons.
		if (event.pointerType === 'mouse' && !event.buttons) {
			hideTimer = setTimeout(() => {
				open = null;
			}, 160);
		}
	}
	function toggle(panel: Panel) {
		open = open === panel ? null : panel;
	}
	function mute() {
		if (volume) {
			unmuted = volume;
			setVolume(0);
		} else setVolume(unmuted);
	}
	function outside(event: Event) {
		if (event.target instanceof Node && !root.contains(event.target)) open = null;
	}
</script>

<svelte:window
	onpointerdown={outside}
	onfocusin={outside}
	onkeydown={(e: KeyboardEvent) => {
		if (e.key === 'Escape') open = null;
	}}
/>
<div
	class="mixer"
	{@attach (element: HTMLDivElement) => {
		root = element;
	}}
>
	{#if original}
		<div
			class="control"
			role="group"
			aria-label={t('Mixage')}
			onpointerenter={(e) => hover(e, 'mix')}
			onpointerleave={leave}
		>
			<button
				class="trigger"
				aria-expanded={open === 'mix'}
				onclick={(e) => {
					if (e instanceof PointerEvent && e.pointerType === 'mouse') setMix(mix <= 50 ? 100 : 0);
					else toggle('mix');
				}}
			>
				<SlidersVertical size={17} /> Mix
			</button>
			{#if open === 'mix'}
				<div class="popup">
					<div class="panel">
						<div class="tracks">
							<button onclick={() => setMix(0)} title={t('Écouter uniquement l’original')}>
								<AudioLines size={17} /> Original <b>{100 - mix} %</b>
							</button>
							<button onclick={() => setMix(100)} title={t('Écouter uniquement le MIDI')}>
								<Piano size={17} /> MIDI <b>{mix} %</b>
							</button>
						</div>
						<input
							class="crossfade"
							type="range"
							min="0"
							max="100"
							value={mix}
							aria-label={t('Fondu entre original et MIDI')}
							aria-orientation="vertical"
							aria-valuetext={`${100 - mix} % original, ${mix} % MIDI`}
							oninput={(e) => setMix(e.currentTarget.valueAsNumber)}
						/>
					</div>
				</div>
			{/if}
		</div>
	{/if}
	<div
		class="control"
		role="group"
		aria-label={t('Son')}
		onpointerenter={(e) => hover(e, 'volume')}
		onpointerleave={leave}
	>
		<button
			class="trigger"
			aria-label="Volume"
			aria-expanded={open === 'volume'}
			onclick={(e) => {
				if (e instanceof PointerEvent && e.pointerType === 'mouse') mute();
				else toggle('volume');
			}}
		>
			{#if volume}<Volume2 size={20} />{:else}<VolumeX size={20} />{/if}
		</button>
		{#if open === 'volume'}
			<div class="popup">
				<div class="panel volume">
					<b>{volume} %</b>
					<input
						type="range"
						aria-label="Volume"
						aria-orientation="vertical"
						value={volume}
						style:--amount={volume + '%'}
						oninput={(e) => setVolume(e.currentTarget.valueAsNumber)}
					/>
					<button onclick={mute} aria-label={volume ? t('Couper le son') : t('Réactiver le son')}>
						{#if volume}<Volume2 size={17} />{:else}<VolumeX size={17} />{/if}
					</button>
				</div>
			</div>
		{/if}
	</div>
</div>

<style>
	.mixer,
	.panel {
		display: flex;
		align-items: center;
		gap: 12px;
	}
	.control {
		position: relative;
	}
	.trigger {
		height: 38px;
		min-width: 34px;
		gap: 6px;
		border-radius: 8px;
	}
	.trigger[aria-expanded='true'] {
		color: var(--lime);
	}
	.popup {
		position: absolute;
		top: 100%;
		right: -12px;
		padding-top: 10px;
		z-index: 4;
	}
	.panel {
		padding: 14px;
		border: 1px solid #44484e;
		border-radius: 14px;
		background: #23262b;
		box-shadow: 0 12px 32px #0008;
	}
	.tracks {
		display: flex;
		flex-direction: column;
		justify-content: space-between;
		align-self: stretch;
	}
	.tracks button {
		height: 36px;
		font-size: 13px;
		gap: 7px;
		justify-content: start;
		color: #60decf;
	}
	.tracks button:last-child {
		color: var(--lime);
	}
	.tracks button:hover {
		text-decoration: underline;
	}
	b {
		font-size: 12px;
		white-space: nowrap;
		min-width: 38px;
		color: #e3e5e9;
		font-variant-numeric: tabular-nums;
		text-align: center;
	}
	.tracks b {
		margin-left: auto;
		text-align: right;
	}
	.volume {
		flex-direction: column;
		gap: 7px;
		padding: 12px 10px;
	}
	.volume button {
		width: 32px;
		height: 26px;
	}
	input {
		writing-mode: vertical-lr;
		appearance: none;
		direction: rtl;
		cursor: pointer;
		margin: 0;
		width: 28px;
		height: 128px;
		background: linear-gradient(to top, var(--lime) var(--amount), #4b4f56 var(--amount)) center/5px
			100% no-repeat;
	}
	input::-webkit-slider-thumb {
		appearance: none;
		width: 15px;
		height: 15px;
		border-radius: 50%;
		background: #fff;
		box-shadow: 0 2px 6px #0008;
	}
	input::-moz-range-thumb {
		border: none;
		width: 15px;
		height: 15px;
		border-radius: 50%;
		background: white;
	}
	.crossfade {
		direction: ltr;
		background: linear-gradient(#60decf, var(--lime)) center/6px 100% no-repeat;
	}
	.crossfade::-webkit-slider-thumb {
		width: 26px;
		height: 12px;
		border-radius: 4px;
	}
	.crossfade::-moz-range-thumb {
		width: 26px;
		height: 12px;
		border-radius: 4px;
	}
	@media (max-width: 750px) {
		.mixer {
			gap: 6px;
		}
		.trigger {
			font-size: 13px;
			gap: 4px;
		}
	}
	@media (max-height: 400px) {
		input {
			height: 92px;
		}
		.popup {
			padding-top: 3px;
		}
	}
</style>
