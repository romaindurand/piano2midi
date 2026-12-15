<script lang="ts">
	import { onDestroy, untrack } from 'svelte';
	import { resolve } from '$app/paths';
	import {
		ArrowLeft,
		AudioLines,
		Download,
		FolderOpen,
		LoaderCircle,
		Maximize,
		Minimize,
		Minus,
		Plus,
		SlidersHorizontal,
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
	import { attachScrubber } from '#lib/player/scrub.js';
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
	let speed = $state(100);
	let formants = $state(0);
	let envelope = $state(96);
	let tuning = $state(false);
	let canStretch = $state(true);
	let instrument!: HTMLElement;
	let fullscreenElement = $state<Element | null>(null);
	let expanded = $state(false);
	const fullscreen = $derived(
		expanded || (fullscreenElement !== null && fullscreenElement === instrument)
	);
	const tempo = $derived({ rate: speed / 100, formants, envelope });

	let dropping = $state(false);
	let input: HTMLInputElement;
	let playback: Playback | undefined;
	let frame = 0;
	let loadId = 0;
	let scrubbing = false;
	let scrubber: ReturnType<typeof attachScrubber> | undefined;
	let roll: ReturnType<typeof createRoll> | undefined;

	async function toggleFullscreen() {
		if (expanded) expanded = false;
		else if (document.fullscreenElement === instrument) await document.exitFullscreen();
		else {
			try {
				await instrument.requestFullscreen();
			} catch {
				// Some mobile browsers only offer native fullscreen for video.
				expanded = true;
			}
		}
	}

	function updateTempo() {
		if (playing && playback && !scrubbing) playback.play(tempo);
		else roll?.draw(position, tempo.rate);
	}

	function setSpeed(percent: number) {
		if (percent === speed) return;
		speed = percent;
		updateTempo();
	}
	function draw(canvas: HTMLCanvasElement) {
		const view = createRoll(canvas, song.score.notes);
		roll = view;
		untrack(() => view.draw(position, tempo.rate));
		const gestures = attachScrubber(canvas, scrollByPixels, () => {
			if (scrubbing) seek(position);
		});
		scrubber = gestures;
		return () => {
			gestures.destroy();
			view.destroy();
		};
	}

	function cancelScrub() {
		scrubber?.cancel();
		scrubbing = false;
	}

	function dispose() {
		cancelScrub();
		if (frame) cancelAnimationFrame(frame);
		playback?.dispose();
		playback = undefined;
		playing = false;
		loading = false;
		canStretch = true;
	}
	onDestroy(() => {
		loadId++;
		dispose();
	});

	function animate() {
		if (!playing || !playback || scrubbing) return;
		showPosition(playback.position, playback.rate);
		if (position >= song.score.duration) {
			if (!repeat) {
				playback.stop();
				playing = false;
				return;
			}
			seek(0);
			return;
		}
		frame = requestAnimationFrame(animate);
	}

	function levels() {
		playback?.setMix(song.original ? mix / 100 : 1, volume / 100);
	}

	async function toggle() {
		if (loading) return;
		cancelScrub();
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
					const available = await player.prepare(song.original);
					if (player !== playback) return;
					canStretch = available;
					if (!available) {
						speed = 100;
						formants = 0;
						tuning = false;
					}
				} finally {
					if (player === playback) loading = false;
				}
				if (player !== playback) return;
			}
			levels();
			playing = true;
			seek(position >= song.score.duration ? 0 : position);
		} catch {
			if (id !== loadId) return;
			dispose();
			error = 'Lecture impossible. Vérifiez le chargement du piano Roland et réessayez.';
		}
	}

	function showPosition(seconds: number, rate: number) {
		position = Math.max(0, Math.min(seconds, song.score.duration));
		roll?.draw(position, rate);
	}

	function scrollByPixels(pixels: number) {
		if (!roll?.pixelsPerSecond || loading) return false;
		// Stop both audio tracks once and resume them together after the gesture.
		if (!scrubbing) {
			scrubbing = true;
			cancelAnimationFrame(frame);
			if (playing) playback?.stop();
		}
		showPosition(position + pixels / roll.pixelsPerSecond, tempo.rate);
		return position > 0 && position < song.score.duration;
	}

	function seek(seconds: number) {
		cancelScrub();
		showPosition(seconds, tempo.rate);
		if (playing && playback) {
			cancelAnimationFrame(frame);
			playback.play(tempo, position);
			frame = requestAnimationFrame(animate);
		}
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
		if (event.key === 'Escape') expanded = false;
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
			tuning = false;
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
<svelte:document bind:fullscreenElement />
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
	<section
		class={['instrument', { expanded }]}
		aria-label="Lecteur de piano"
		{@attach (element: HTMLElement) => {
			instrument = element;
		}}
	>
		{#if error}<p class="error" role="alert">{error}</p>{/if}
		{#if !canStretch}<p class="error" role="status">
				Ralenti indisponible pour cet enregistrement. Le navigateur doit autoriser AudioWorklet.
			</p>{/if}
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
			<div class="clock">{time(position)} <span>/</span> {time(song.score.duration)}</div>
			<div class="speed">
				<button
					aria-label="Ralentir"
					title="Ralentir"
					disabled={!canStretch || speed <= 25}
					onclick={() => setSpeed(Math.max(25, speed - 5))}
				>
					<Minus size={17} />
				</button>
				<button
					class="percent"
					title="Revenir à 100 %"
					aria-label={`Vitesse ${speed} %, revenir à 100 %`}
					onclick={() => setSpeed(100)}
				>
					{speed} %
				</button>
				<button
					aria-label="Accélérer"
					title="Accélérer"
					disabled={speed >= 100}
					onclick={() => setSpeed(Math.min(100, speed + 5))}
				>
					<Plus size={17} />
				</button>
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
			{#if song.original}
				<button
					class="settings"
					disabled={!canStretch}
					title="Timbre de l’original"
					aria-label="Timbre de l’original"
					aria-expanded={tuning}
					onclick={() => (tuning = !tuning)}
				>
					<SlidersHorizontal size={18} />
				</button>
			{/if}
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
			<button
				class="fullscreen"
				onclick={() => void toggleFullscreen()}
				title={fullscreen ? 'Quitter le plein écran' : 'Plein écran'}
				aria-label={fullscreen ? 'Quitter le plein écran' : 'Plein écran'}
			>
				{#if fullscreen}<Minimize size={20} />{:else}<Maximize size={20} />{/if}
			</button>
		</div>
		{#if song.original && tuning}
			<div class="tuning">
				<label title="Décaler les résonances de l’original sans transposer les notes">
					Formants
					<input
						type="range"
						min="-6"
						max="6"
						step="0.5"
						bind:value={formants}
						style:--amount={((formants + 6) / 12) * 100 + '%'}
						onchange={updateTempo}
					/>
					<span>{formants > 0 ? '+' : ''}{formants.toLocaleString('fr-FR')} demi-tons</span>
				</label>
				<label
					title="Fenêtre d’analyse au ralenti. Courte pour les attaques, longue pour les graves."
				>
					Enveloppe
					<input
						type="range"
						min="48"
						max="160"
						step="8"
						bind:value={envelope}
						style:--amount={((envelope - 48) / 112) * 100 + '%'}
						onchange={updateTempo}
					/>
					<span>{envelope} ms</span>
				</label>
				<button
					onclick={() => {
						formants = 0;
						envelope = 96;
						updateTempo();
					}}
				>
					Réinitialiser
				</button>
			</div>
		{/if}
		<input
			class="timeline"
			type="range"
			min="0"
			max={song.score.duration}
			value={position}
			step="0.01"
			style:--amount={(position / song.score.duration) * 100 + '%'}
			aria-label="Position de lecture"
			aria-valuetext={time(position)}
			oninput={(event) => seek(event.currentTarget.valueAsNumber)}
		/><canvas
			{@attach draw}
			title="Utilisez la molette ou faites glisser les notes pour vous déplacer dans le morceau"
			aria-label="Clavier de piano et notes défilantes, les graves en turquoise et les aigus en vert"
		></canvas>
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
	.speed,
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
	.instrument:fullscreen,
	.instrument.expanded {
		display: flex;
		flex-direction: column;
		border: 0;
		border-radius: 0;
		padding: env(safe-area-inset-top) env(safe-area-inset-right) env(safe-area-inset-bottom)
			env(safe-area-inset-left);
	}
	.instrument.expanded {
		position: fixed;
		inset: 0;
		z-index: 10;
	}
	:global(body:has(.instrument.expanded)) {
		overflow: hidden;
	}
	.instrument:fullscreen canvas,
	.expanded canvas {
		flex: 1;
		min-height: 0;
	}
	.instrument {
		background: #1b1d21;
		overflow: hidden;
		border: 1px solid #35383d;
		border-radius: 18px;
		box-shadow: 0 20px 70px #0002;
	}
	canvas:active {
		cursor: grabbing;
	}
	canvas {
		cursor: grab;
		touch-action: pinch-zoom;
		user-select: none;
		display: block;
		width: 100%;
		height: clamp(320px, 54svh, 630px);
		background: linear-gradient(180deg, #121418, #1c2026 98%);
	}
	.controls {
		gap: clamp(10px, 1.5vw, 20px);
		padding: 14px 21px 10px;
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
	.clock,
	.speed,
	.tuning {
		font-variant-numeric: tabular-nums;
	}
	.clock {
		font-size: 13px;
		font-weight: 650;
		white-space: nowrap;
		margin-right: auto;
	}
	.clock span {
		margin: 0 3px;
		color: #787d85;
	}
	.speed {
		background: #121417;
		border-radius: 10px;
		border: 1px solid #33363c;
		padding: 0 4px;
	}
	.speed button:disabled {
		color: #686b71;
	}
	.speed .percent {
		width: 60px;
		font-size: 14px;
	}
	.volume {
		width: 124px;
		gap: 8px;
		margin-left: auto;
	}
	.tuning,
	.tuning label {
		display: flex;
		align-items: center;
		gap: 14px;
	}
	.tuning {
		padding: 8px 20px;
		justify-content: center;
		gap: 32px;
		font-size: 13px;
		border-top: 1px solid #33363c;
	}
	.tuning label {
		min-width: 0;
		flex: 1;
		max-width: 380px;
	}
	.tuning span {
		color: var(--muted);
		white-space: nowrap;
	}
	.tuning button {
		font-size: 12px;
	}
	.settings[aria-expanded='true'] {
		color: var(--lime);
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
		flex: 1;
		min-width: 0;
		max-width: 390px;
		gap: 10px;
		margin-left: auto;
	}
	.mix button {
		width: auto;
		height: 36px;
		font-size: 14px;
		white-space: nowrap;
		gap: 6px;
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
		min-width: 39px;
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
	input.timeline {
		width: 100%;
		flex: none;
		height: 18px;
		background-size: 100% 6px;
		position: relative;
		margin: 0 0 -6px;
		outline-offset: -2px;
	}
	.timeline::-webkit-slider-thumb {
		width: 4px;
		height: 10px;
		border-radius: 1px;
	}
	.timeline::-moz-range-thumb {
		width: 4px;
		height: 10px;
		border-radius: 1px;
	}
	.timeline:hover::-webkit-slider-thumb,
	.timeline:focus-visible::-webkit-slider-thumb {
		width: 13px;
		height: 13px;
		border-radius: 50%;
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
		padding: 12px 18px;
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
	@media (max-width: 1050px) {
		.controls {
			gap: 10px;
			padding: 12px 16px 8px;
		}
		.mix {
			gap: 6px;
		}
		.mix :global(svg) {
			display: none;
		}
		.volume {
			width: 94px;
		}
	}
	@media (max-width: 940px) {
		.controls {
			flex-wrap: wrap;
			gap: 6px 16px;
		}
		.mix {
			order: 1;
			flex: 1 0 100%;
			max-width: none;
			justify-content: center;
			gap: 12px;
		}
		.mix :global(svg) {
			display: block;
		}
	}
	@media (max-width: 820px) {
		main {
			width: calc(100% - 36px);
		}
		.tuning {
			gap: 12px;
		}
		.tuning label {
			gap: 6px;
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
			display: grid;
			grid-template-columns: auto auto auto 1fr auto;
			gap: 4px 8px;
			padding: 10px 12px 4px;
		}
		.controls .play {
			width: 38px;
			height: 38px;
		}
		.speed {
			margin: auto;
			padding: 0;
		}
		.speed .percent {
			width: 49px;
			font-size: 12px;
		}
		.clock {
			grid-column: 1/4;
			grid-row: 2;
			font-size: 12px;
		}
		.volume {
			grid-column: 4/-1;
			grid-row: 2;
			justify-self: end;
		}
		.settings {
			grid-column: 4;
			grid-row: 2;
		}

		.volume {
			width: min(120px, calc(100% - 35px));
			margin-left: 4px;
		}
		.mix {
			width: 100%;
			grid-column: 1/-1;
			grid-row: 3;
			gap: 8px;
		}
		.mix button {
			font-size: 12px;
		}
		.tuning {
			flex-direction: column;
			gap: 3px;
			padding: 6px 12px;
		}
		.tuning label {
			width: 100%;
			max-width: none;
		}
		.details {
			font-size: 12px;
			justify-content: space-between;
		}
	}
	@media (max-width: 380px) {
		.controls {
			gap: 3px;
			padding-inline: 8px;
		}
		.mix :global(svg) {
			display: none;
		}
	}
	@media (max-height: 500px) {
		.controls {
			padding-block: 3px 0;
			gap: 0 8px;
		}
		.controls .play {
			height: 34px;
			width: 34px;
		}
		.controls button,
		.mix button {
			height: 30px;
		}
	}
</style>
