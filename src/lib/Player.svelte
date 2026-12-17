<script lang="ts">
	import { useI18n } from '#lib/i18n.js';
	const { t } = useI18n();
	import { Pause, Play } from '@lucide/svelte';
	import { time } from './audio';

	let {
		url,
		name,
		duration,
		waveform,
		example = false,
		onready
	}: {
		url: string;
		name: string;
		duration: number;
		waveform: number[];
		example?: boolean;
		onready?: (audio: HTMLAudioElement) => void;
	} = $props();

	let audio: HTMLAudioElement;
	let paused = $state(true);
	let position = $state(0);
	let error = $state(false);

	function toggle() {
		if (!audio.paused) {
			audio.pause();
			return;
		}
		void audio.play().catch((reason: unknown) => {
			if (!(reason instanceof DOMException && reason.name === 'AbortError')) error = true;
		});
	}
</script>

<audio
	src={url}
	preload="none"
	onerror={() => (error = true)}
	{@attach (node: HTMLAudioElement) => {
		audio = node;
		onready?.(node);
		return () => node.pause();
	}}
	onplay={() => (paused = false)}
	onpause={() => (paused = true)}
	bind:currentTime={position}
	onended={() => (position = 0)}
></audio>
<button class="play" aria-label={paused ? t('Écouter ') + name : 'Pause'} onclick={toggle}>
	{#if paused}<Play size={16} fill="currentColor" />{:else}<Pause
			size={15}
			fill="currentColor"
		/>{/if}
</button>
<div class="name">
	<strong title={name}>{name}</strong>
	<span>
		{error ? t('Lecture impossible') : example ? t('Exemple audio') : t('Audio original')}
	</span>
</div>
<div class="wave">
	{#each waveform as height, i (i)}
		<i style:height={height + '%'} class={{ played: i / waveform.length < position / duration }}
		></i>
	{/each}
	<input
		type="range"
		min="0"
		max={duration}
		step="0.01"
		value={position}
		aria-label={t('Position de lecture')}
		oninput={(e) => (position = e.currentTarget.valueAsNumber)}
	/>
</div>
<span class="time">{time(position || duration)}</span>

<style>
	.play {
		color: #eeeeef;
		border: 1px solid #494b4e;
		background: #282a2d;
		width: 42px;
		height: 42px;
		flex-shrink: 0;
		border-radius: 50%;
	}
	.play:hover {
		color: var(--lime);
		border-color: var(--lime);
	}
	.name {
		min-width: 0;
		max-width: 38%;
		line-height: 1.55;
	}
	strong {
		font-size: 14px;
		display: block;
		white-space: nowrap;
		overflow: hidden;
		text-overflow: ellipsis;
	}
	span {
		font-size: 12px;
		color: var(--muted);
	}
	.time {
		font-size: 13px;
		font-variant-numeric: tabular-nums;
	}
	.wave {
		position: relative;
		display: flex;
		align-items: center;
		justify-content: space-between;
		flex: 1;
		min-width: 0;
		height: 37px;
		margin-left: 10px;
	}
	i {
		background: #626669;
		width: 2px;
		border-radius: 2px;
		min-height: 2px;
	}
	.played {
		background: var(--lime);
	}
	input {
		position: absolute;
		inset: 0;
		opacity: 0;
		cursor: pointer;
		width: 100%;
		margin: 0;
	}
	.wave:focus-within {
		outline: 2px solid var(--lime);
	}
	@media (max-width: 720px) {
		.wave {
			margin-left: 0;
		}
		.wave i:nth-child(even) {
			display: none;
		}
		.play {
			width: 37px;
			height: 37px;
		}
		.name {
			max-width: 52%;
		}
	}
	@media (max-width: 430px) {
		.wave i:nth-child(4n + 1) {
			display: none;
		}
		.time {
			font-size: 12px;
		}
	}
</style>
