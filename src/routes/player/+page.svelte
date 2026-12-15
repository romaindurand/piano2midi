<script lang="ts">
	import { onDestroy } from 'svelte';
	import { resolve } from '$app/paths';
	import {
		ArrowLeft,
		AudioLines,
		Download,
		FolderOpen,
		LoaderCircle,
		Pause,
		Piano,
		Play,
		Repeat,
		ShieldCheck,
		SkipBack,
		Volume2,
		VolumeX
	} from '@lucide/svelte';
	import logo from '#lib/assets/favicon.svg';
	import { time, sampleRate } from '#lib/audio.js';
	import { getSession } from '#lib/player/session.js';
	import { readScore, type Score } from '#lib/player/score.js';
	import { Playback } from '#lib/player/playback.js';
	import { createRoll } from '#lib/player/roll.js';
	import { example } from '#lib/player/example.js';

	type Song = { name: string; score: Score; original?: File; demo?: boolean };
	const session = getSession();
	function initialSong(): Song {
		const take = session.take;
		if (!take) return { name: 'Éclats d’aube', score: example(), demo: true };
		const score = readScore(take.result.midi);
		score.duration = Math.max(score.duration, take.samples.length / sampleRate);
		return { name: take.file.name.replace(/\.[^.]*$/, ''), score, original: take.file };
	}

	let song = $state.raw(initialSong());
	let position = $state(0);
	let playing = $state(false);
	let loading = $state(false);
	let error = $state('');
	let repeat = $state(false);
	let volume = $state(85);
	let unmuted = 85;
	let mix = $state(50);
	let dropping = $state(false);
	let input: HTMLInputElement;
	let playback: Playback | undefined;
	let frame = 0;
	let loadId = 0;
	let roll: ReturnType<typeof createRoll> | undefined;

	function draw(canvas: HTMLCanvasElement) {
		roll = createRoll(canvas, song.score.notes);
		return roll.destroy;
	}

	function dispose() {
		if (frame) cancelAnimationFrame(frame);
		playback?.dispose();
		playback = undefined;
		playing = false;
		loading = false;
	}
	onDestroy(() => {
		loadId++;
		dispose();
	});

	function animate() {
		if (!playing || !playback) return;
		position = Math.min(song.score.duration, playback.position);
		roll?.draw(position);
		if (position >= song.score.duration) {
			if (!repeat) {
				playback.stop();
				playing = false;
				return;
			}
			seek(0);
		}
		frame = requestAnimationFrame(animate);
	}

	function levels() {
		playback?.setMix(song.original ? mix / 100 : 1, volume / 100);
	}

	async function toggle() {
		if (loading) return;
		if (playing) {
			cancelAnimationFrame(frame);
			playback?.stop();
			playing = false;
			return;
		}
		error = '';
		const id = loadId;
		try {
			if (!playback) {
				loading = true;
				const player = new Playback(song.score);
				playback = player;
				try {
					await player.prepare(song.original);
				} finally {
					if (player === playback) loading = false;
				}
				if (player !== playback) return;
			}
			if (position >= song.score.duration) position = 0;
			levels();
			playback.play(position);
			playing = true;
			frame = requestAnimationFrame(animate);
		} catch {
			if (id !== loadId) return;
			dispose();
			error = 'Lecture impossible. Vérifiez le chargement du piano Roland et réessayez.';
		}
	}

	function seek(seconds: number) {
		position = Math.max(0, Math.min(seconds, song.score.duration));
		roll?.draw(position);
		if (playing) playback?.play(position);
	}
	function setMix(value: number) {
		mix = value;
		levels();
	}
	function mute() {
		if (volume) {
			unmuted = volume;
			volume = 0;
		} else volume = unmuted;
		levels();
	}
	function keydown(event: KeyboardEvent) {
		if (event.altKey || event.ctrlKey || event.metaKey || event.target instanceof HTMLInputElement)
			return;
		if (event.code === 'Space' && !(event.target instanceof HTMLButtonElement)) {
			event.preventDefault();
			if (!event.repeat) void toggle();
		}
		if (event.key === 'ArrowRight' || event.key === 'ArrowLeft') {
			event.preventDefault();
			seek(position + (event.key === 'ArrowRight' ? 5 : -5));
		}
	}

	async function open(file: File) {
		const id = ++loadId;
		try {
			const bytes = new Uint8Array(await file.arrayBuffer());
			if (id !== loadId) return;
			const score = readScore(bytes);
			dispose();
			position = 0;
			error = '';
			song = { name: file.name.replace(/\.midi?$/i, ''), score };
		} catch (reason) {
			error = reason instanceof Error ? reason.message : 'Impossible de lire ce fichier MIDI.';
		}
	}

	function download() {
		if (!session.take) return;
		const url = URL.createObjectURL(new Blob([session.take.result.midi], { type: 'audio/midi' }));
		const link = document.createElement('a');
		link.href = url;
		link.download = song.name + '.mid';
		link.click();
		setTimeout(() => URL.revokeObjectURL(url), 1000);
	}
</script>

<svelte:head>
	<title>Lecteur MIDI — Piano2MIDI</title>
	<meta
		name="description"
		content="Écoutez un fichier MIDI au piano et suivez les notes sur un clavier animé."
	/>
</svelte:head>
<svelte:window
	onkeydown={keydown}
	ondragover={(event: DragEvent) => {
		event.preventDefault();
		dropping = true;
	}}
	ondragleave={(event: DragEvent) => {
		if (!event.relatedTarget) dropping = false;
	}}
	ondrop={(event: DragEvent) => {
		event.preventDefault();
		dropping = false;
		const file = event.dataTransfer?.files[0];
		if (file) void open(file);
	}}
/>

<header>
	<div class="bar">
		<a class="brand" href={resolve('/')}>
			<img src={logo} width="34" height="34" alt="" />Piano<span>2</span>MIDI
		</a>
		<a class="back" href={resolve('/')}><ArrowLeft size={17} />Convertisseur</a>
		<div class="privacy"><ShieldCheck size={17} />Traitement local</div>
	</div>
</header>

<main>
	<div class="title-row">
		<div class="title">
			<h1><Piano size={19} />Lecteur MIDI</h1>
			<div class="song">
				<strong title={song.name}>{song.name}</strong>
				{#if song.demo}<span>Exemple</span>{/if}
			</div>
		</div>
		<div class="file-actions">
			{#if song.original}
				<button
					class="secondary"
					onclick={download}
					aria-label="Télécharger le MIDI"
					title="Télécharger le MIDI"
				>
					<Download size={18} />
				</button>
			{/if}
			<input
				hidden
				type="file"
				accept=".mid,.midi,audio/midi,audio/x-midi"
				{@attach (node: HTMLInputElement) => {
					input = node;
				}}
				onchange={(event) => {
					const file = event.currentTarget.files?.[0];
					event.currentTarget.value = '';
					if (file) void open(file);
				}}
			/>
			<button class="secondary open" onclick={() => input.click()}>
				<FolderOpen size={18} />Ouvrir un MIDI
			</button>
		</div>
	</div>
	{#if error}<p class="error" role="alert">{error}</p>{/if}
	<section class="instrument" aria-label="Lecteur de piano">
		<canvas
			{@attach draw}
			aria-label="Clavier de piano et notes défilantes, les graves en turquoise et les aigus en vert"
		></canvas>
		<div class="controls">
			<button
				class="start"
				onclick={() => seek(0)}
				aria-label="Revenir au début"
				title="Revenir au début"
			>
				<SkipBack size={19} fill="currentColor" />
			</button>
			<button
				class="play"
				disabled={loading}
				onclick={() => void toggle()}
				aria-label={loading ? 'Chargement du piano' : playing ? 'Pause' : 'Lecture'}
			>
				{#if loading}<span class="spinner"><LoaderCircle size={23} /></span>{:else if playing}<Pause
						size={21}
						fill="currentColor"
					/>{:else}<Play size={21} fill="currentColor" />{/if}
			</button>
			<button
				class="loop"
				aria-label="Lecture en boucle"
				aria-pressed={repeat}
				title="Lecture en boucle"
				onclick={() => (repeat = !repeat)}
			>
				<Repeat size={19} />
			</button>
			<div class="timeline">
				<span>{time(position)}</span>
				<input
					type="range"
					min="0"
					max={song.score.duration}
					value={position}
					step="0.01"
					style:--amount={(position / song.score.duration) * 100 + '%'}
					aria-label="Position de lecture"
					aria-valuetext={time(position)}
					oninput={(event) => seek(event.currentTarget.valueAsNumber)}
				/>
				<span>{time(song.score.duration)}</span>
			</div>
			<div class="volume">
				<button onclick={mute} aria-label={volume ? 'Couper le son' : 'Réactiver le son'}>
					{#if volume}<Volume2 size={20} />{:else}<VolumeX size={20} />{/if}
				</button>
				<input
					type="range"
					aria-label="Volume"
					value={volume}
					style:--amount={volume + '%'}
					oninput={(event) => {
						volume = event.currentTarget.valueAsNumber;
						levels();
					}}
				/>
			</div>
		</div>
		{#if song.original}
			<div class="mix">
				<button onclick={() => setMix(0)} title="Écouter uniquement l’original">
					<AudioLines size={18} />Original <b>{100 - mix} %</b>
				</button>
				<input
					type="range"
					min="0"
					max="100"
					step="1"
					value={mix}
					aria-label="Fondu entre original et MIDI"
					aria-valuetext={`${100 - mix} % original, ${mix} % MIDI`}
					oninput={(event) => setMix(event.currentTarget.valueAsNumber)}
				/>
				<button onclick={() => setMix(100)} title="Écouter uniquement le MIDI">
					<b>{mix} %</b>MIDI<Piano size={18} />
				</button>
			</div>
		{/if}
	</section>
	<div class="details">
		<span><Piano size={16} />Roland Nice Piano</span>
		<span>{song.score.notes.length} note{song.score.notes.length === 1 ? '' : 's'}</span>
		<span class="hint">Glissez un fichier .mid ou .midi sur la page</span>
	</div>
	{#if dropping}<div class="drop" role="status">
			<Piano size={32} />Déposez un fichier MIDI
		</div>{/if}
</main>

<style>
	a {
		color: inherit;
		text-decoration: none;
	}
	.privacy {
		border: 0;
		padding: 0;
	}
	.back,
	h1,
	.title-row,
	.song,
	.file-actions,
	.controls,
	.timeline,
	.volume,
	.mix,
	.details,
	.details span {
		display: flex;
		align-items: center;
	}
	.back {
		margin-left: 34px;
		gap: 8px;
		font-size: 14px;
		color: #dcdee2;
		font-weight: 650;
	}
	.back:hover {
		color: var(--lime);
	}
	main {
		width: min(calc(100% - 80px), 1104px);
		margin: 0 auto 30px;
	}
	.title-row {
		justify-content: space-between;
		gap: 16px;
		margin: 32px 0 23px;
	}
	.title {
		min-width: 0;
	}
	h1 {
		gap: 9px;
		color: var(--lime);
		font-weight: 700;
		font-size: 15px;
		letter-spacing: 0;
	}
	.song {
		margin-top: 5px;
		gap: 14px;
	}
	strong {
		font-size: clamp(25px, 3vw, 34px);
		line-height: 1.35;
		letter-spacing: -0.04em;
		white-space: nowrap;
		overflow: hidden;
		text-overflow: ellipsis;
	}
	.song span {
		color: #c4c6cf;
		background: #26282c;
		border: 1px solid #393b3e;
		font-weight: 650;
		font-size: 12px;
		padding: 4px 10px;
		border-radius: 20px;
	}
	.file-actions {
		gap: 10px;
		flex-shrink: 0;
	}
	.secondary {
		padding: 0 13px;
		border-radius: 10px;
		margin: 0;
		font-size: 14px;
		font-weight: 650;
		background: #202226;
		min-height: 44px;
	}
	.open {
		padding: 0 18px;
	}
	.instrument {
		background: #1b1d21;
		overflow: hidden;
		border: 1px solid #35383d;
		border-radius: 18px;
		box-shadow: 0 20px 70px #0002;
	}
	canvas {
		display: block;
		width: 100%;
		height: clamp(320px, 54svh, 630px);
		background: linear-gradient(180deg, #121418, #1c2026 98%);
	}
	.controls {
		gap: 20px;
		padding: 21px 28px;
		color: #dcdee2;
	}
	.controls button {
		height: 36px;
		width: 28px;
		flex-shrink: 0;
	}
	.controls .play {
		color: #131b0c;
		background: var(--lime);
		border-radius: 50%;
		width: 48px;
		height: 48px;
	}
	.controls .play:hover {
		background: #d7ffa5;
		color: #131b0c;
	}
	.loop[aria-pressed='true'] {
		color: var(--lime);
	}
	.timeline {
		flex: 1;
		gap: 15px;
		min-width: 0;
		font-size: 13px;
		font-weight: 600;
		font-variant-numeric: tabular-nums;
	}
	.volume {
		width: 148px;
		padding-left: 18px;
		gap: 10px;
		border-left: 1px solid #393b40;
	}
	input[type='range'] {
		--fill: var(--lime);
		display: block;
		cursor: pointer;
		margin: 0;
		appearance: none;
		height: 28px;
		flex: 1;
		min-width: 0;
		background: linear-gradient(to right, var(--fill) var(--amount), #44474d var(--amount))
			center/100% 4px no-repeat;
	}
	input::-webkit-slider-thumb {
		appearance: none;
		width: 13px;
		height: 13px;
		background: #fff;
		border-radius: 50%;
		box-shadow: 0 1px 5px #0006;
	}
	input::-moz-range-thumb {
		width: 13px;
		height: 13px;
		background: #fff;
		border: 0;
		border-radius: 50%;
	}
	.volume input {
		--fill: #d7dade;
	}
	.mix {
		justify-content: center;
		gap: 24px;
		padding: 16px 24px;
		border-top: 1px solid #33363c;
		background: #191b1e;
	}
	.mix button {
		height: 36px;
		font-size: 14px;
		min-width: 144px;
		color: #60decf;
		justify-content: end;
	}
	.mix button:last-child {
		color: var(--lime);
		justify-content: start;
	}
	.mix b {
		font-size: 13px;
		color: #e3e5e9;
		font-weight: 600;
		min-width: 44px;
		font-variant-numeric: tabular-nums;
	}
	.mix input[type='range'] {
		max-width: 390px;
		background: linear-gradient(90deg, #60decf, #bcf879) center/100% 5px no-repeat;
	}
	.mix input::-webkit-slider-thumb {
		width: 18px;
		height: 18px;
	}
	.details {
		margin: 18px 4px;
		font-size: 13px;
		color: var(--muted);
		gap: 18px;
	}
	.details span {
		gap: 8px;
	}
	.details .hint {
		margin-left: auto;
	}
	.error {
		color: #ffb5a4;
		margin-bottom: 16px;
	}
	.drop {
		position: fixed;
		inset: 12px;
		display: grid;
		place-content: center;
		justify-items: center;
		gap: 10px;
		background: #111719ed;
		border: 2px dashed var(--lime);
		border-radius: 15px;
		color: var(--lime);
		font-size: 22px;
		pointer-events: none;
	}
	.spinner {
		display: flex;
		animation: rotate 1s linear infinite;
	}
	@keyframes rotate {
		to {
			transform: rotate(360deg);
		}
	}
	@media (max-width: 820px) {
		main {
			width: calc(100% - 36px);
		}
		.controls {
			padding: 16px;
			gap: 11px;
		}
		.volume {
			width: 116px;
			padding-left: 10px;
		}
		.mix {
			gap: 12px;
			padding-inline: 12px;
		}
	}
	@media (max-width: 650px) {
		.privacy,
		.details .hint {
			display: none;
		}
		.back {
			margin-left: auto;
			font-size: 13px;
		}
		main {
			width: calc(100% - 24px);
		}
		.title-row {
			margin: 22px 4px 15px;
			gap: 8px;
		}
		.song span {
			display: none;
		}
		strong {
			font-size: 21px;
		}
		h1 {
			font-size: 13px;
		}
		.secondary {
			padding: 0 10px;
			min-height: 40px;
			font-size: 12px;
		}
		.file-actions {
			gap: 6px;
		}
		canvas {
			height: clamp(280px, 49svh, 480px);
		}
		.controls {
			flex-wrap: wrap;
			gap: 8px 16px;
			padding: 12px 16px 16px;
		}
		.timeline {
			order: -1;
			flex-basis: 100%;
			gap: 12px;
		}
		.volume {
			margin-left: auto;
			border: none;
			padding: 0;
			width: 36%;
		}
		.controls .play {
			width: 42px;
			height: 42px;
		}
		.mix {
			display: grid;
			grid-template-columns: 1fr 1fr;
			gap: 0;
			padding: 8px 16px 12px;
		}
		.mix input[type='range'] {
			grid-row: 2;
			grid-column: span 2;
			width: 100%;
			max-width: none;
		}
		.mix button {
			justify-content: start;
			min-width: 0;
			font-size: 13px;
			gap: 5px;
		}
		.mix button:last-child {
			justify-content: end;
		}
		.details {
			font-size: 12px;
			justify-content: space-between;
		}
	}
</style>
