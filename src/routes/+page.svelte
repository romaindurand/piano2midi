<script lang="ts">
	import { prefersReducedMotion } from 'svelte/motion';
	import { fly, slide } from 'svelte/transition';
	import { resolve } from '$app/paths';
	import { onDestroy, onMount } from 'svelte';
	import { getSession, type Recording } from '#lib/player/session.js';
	import {
		ArrowRight,
		BrainCircuit,
		Check,
		CircleHelp,
		Cpu,
		Download,
		FolderOpen,
		Gpu,
		Mic,
		Piano,
		ShieldCheck,
		Upload,
		X,
		FileAudio,
		AudioLines
	} from '@lucide/svelte';
	import Player from '#lib/Player.svelte';
	import Recorder from '#lib/Recorder.svelte';
	import logo from '#lib/assets/favicon.svg';
	import piano from '#lib/assets/piano.svg';
	import demo from '#lib/demo.json';
	import { decodeAudio, peaks, sampleRate } from '#lib/audio.js';
	import { transcribe } from '#lib/transcription/client.js';
	import ConversionProgress from '#lib/transcription/ConversionProgress.svelte';
	import type { Update } from '#lib/transcription/worker.js';

	const enter = $derived(
		prefersReducedMotion.current ? { duration: 0 } : { duration: 240, delay: 140, y: 10 }
	);
	const leave = $derived(prefersReducedMotion.current ? { duration: 0 } : { duration: 140, y: -6 });
	let mode = $state<'file' | 'mic'>('file');
	let dragging = $state(false);
	let error = $state('');
	let reading = $state(false);
	const session = getSession();
	let clip = $state.raw<Recording & { url: string; waveform: number[] }>();
	let progress = $state<Extract<Update, { state: 'progress' }>>();
	let result = $state.raw<Extract<Update, { state: 'done' }>>();
	let engine = $derived(progress?.engine ?? result?.engine);
	let noteCount = $derived(result?.events.filter((e) => e.pitch > 0).length ?? 0);
	let pedalCount = $derived((result?.events.length ?? 0) - noteCount);
	let midiUrl = $state('');
	let midiName = $derived(clip?.file.name.replace(/\.[^.]*$/, '') + '.mid');
	let original: HTMLAudioElement | undefined;
	let help: HTMLDialogElement;
	let input: HTMLInputElement;
	let cancel: (() => void) | undefined;
	let generation = 0;

	function showClip(file: File, samples: Float32Array) {
		clip = { file, samples, url: URL.createObjectURL(file), waveform: peaks(samples) };
	}

	function showResult(data: Extract<Update, { state: 'done' }>) {
		mode = 'file';
		result = data;
		midiUrl = URL.createObjectURL(new Blob([data.midi], { type: 'audio/midi' }));
	}

	onMount(() => {
		if (session.take) {
			const { file, samples, result } = session.take;
			showClip(file, samples);
			showResult(result);
		}
	});

	function clear() {
		session.take = undefined;
		dispose();
	}

	function dispose() {
		generation++;
		cancel?.();
		cancel = undefined;
		original = undefined;
		if (clip) URL.revokeObjectURL(clip.url);
		if (midiUrl) URL.revokeObjectURL(midiUrl);
		clip = undefined;
		result = undefined;
		midiUrl = '';
		progress = undefined;
		reading = false;
		error = '';
		dragging = false;
	}
	onDestroy(dispose);

	function switchMode(next: typeof mode) {
		if (mode !== next) {
			clear();
			mode = next;
		}
	}

	function cancelReading() {
		generation++;
		reading = false;
	}

	async function open(file?: File) {
		const id = ++generation;
		error = '';
		original?.pause();
		reading = true;
		try {
			if (!file) {
				const response = await fetch('/prelude.mp3');
				if (!response.ok) throw new Error('Exemple indisponible.');
				file = new File([await response.blob()], 'Prélude en do.mp3', { type: 'audio/mpeg' });
			}
			const samples = await decodeAudio(file);
			if (id !== generation) return;
			// Keep the previous MIDI available until the replacement decodes.
			clear();
			showClip(file, samples);
		} catch (reason) {
			if (id === generation)
				error = reason instanceof Error ? reason.message : 'Impossible de lire ce fichier.';
		} finally {
			if (id === generation) reading = false;
		}
	}

	function convert() {
		if (!clip) return;
		original?.pause();
		error = '';
		progress = {
			state: 'progress',
			phase: 'loading',
			percent: undefined,
			label: 'Chargement de Transkun V2'
		};
		cancel = transcribe(clip.samples, (data) => {
			if (data.state === 'progress') {
				progress = data;
				return;
			}
			cancel = undefined;
			if (data.state === 'error') {
				progress = undefined;
				error = data.message;
				return;
			}
			if (!clip) return;
			session.take = { file: clip.file, samples: clip.samples, result: data };
			progress = {
				state: 'progress',
				phase: 'analysis',
				percent: 100,
				label: 'Création du MIDI',
				engine: data.engine
			};
		});
	}

	function finishConversion() {
		if (!session.take || !progress) return;
		progress = undefined;
		showResult(session.take.result);
	}
</script>

<svelte:head>
	<title>Piano2MIDI — Conversion et édition MIDI</title>
	<meta
		name="description"
		content="Transcrivez vos enregistrements de piano en MIDI et éditez les notes directement dans votre navigateur."
	/>
</svelte:head>

<header>
	<div class="bar">
		<div class="brand"><img src={logo} width="34" height="34" alt="" />Piano<span>2</span>MIDI</div>
		<a class="reader-link" href={resolve('/player')}><Piano size={18} />Lecteur MIDI</a>
		<div class="privacy"><ShieldCheck size={17} />Traitement local</div>
		<button class="help" onclick={() => help.showModal()}><CircleHelp size={17} />Aide</button>
	</div>
</header>
<main>
	<section class="hero">
		<h1>Transcrivez vos morceaux de piano en <em>MIDI</em> et éditez chaque note.</h1>
		<img src={piano} alt="" width="550" height="270" />
	</section>
	<section class="card" aria-label="Convertisseur">
		<div class="tabs">
			<button
				class={{ active: mode === 'file' }}
				aria-pressed={mode === 'file'}
				disabled={!!progress}
				onclick={() => switchMode('file')}
			>
				<Upload size={18} />Importer<span>un fichier</span>
			</button>
			<button
				class={{ active: mode === 'mic' }}
				aria-pressed={mode === 'mic'}
				disabled={!!progress}
				onclick={() => switchMode('mic')}
			>
				<Mic size={18} />Enregistrer
			</button>
			<div class="model"><BrainCircuit size={15} />Transkun V2</div>
		</div>
		{#if reading}
			<div class="zone">
				<AudioLines size={36} />
				<h2 role="status">Décodage audio…</h2>
				<button class="secondary" onclick={cancelReading}>Annuler</button>
			</div>
		{:else if mode === 'file' && (!clip || result)}
			<input
				hidden
				type="file"
				accept="audio/*,.wav,.mp3,.ogg,.flac,.m4a,.aac,.webm"
				{@attach (node: HTMLInputElement) => {
					input = node;
				}}
				onchange={(e) => {
					const file = e.currentTarget.files?.[0];
					e.currentTarget.value = '';
					if (file) void open(file);
				}}
			/>
			<div
				class={['zone drop', { dragging, compact: !!result }]}
				role="group"
				aria-label="Zone de dépôt audio"
				ondragover={(e) => {
					e.preventDefault();
					dragging = true;
				}}
				ondragleave={(e) => {
					if (!e.currentTarget.contains(e.relatedTarget as Node | null)) dragging = false;
				}}
				ondrop={(e) => {
					e.preventDefault();
					dragging = false;
					const file = e.dataTransfer?.files[0];
					if (file) void open(file);
				}}
			>
				{#if !result}
					<div class="illustration" aria-hidden="true">
						<div class="file"><FileAudio size={36} strokeWidth={1.6} /></div>
					</div>
				{/if}
				<div>
					<h2>{dragging ? 'Déposez le fichier ici' : 'Glissez-déposez un fichier audio'}</h2>
					<p>MP3, WAV, FLAC, M4A, OGG <span>·</span> 100 Mo max.</p>
				</div>
				<button class={result ? 'secondary' : 'primary'} onclick={() => input.click()}>
					<FolderOpen size={19} />Parcourir les fichiers
				</button>
			</div>
			{#if !clip}
				<div
					class="example player"
					out:slide|global={{ duration: prefersReducedMotion.current ? 0 : 160 }}
				>
					<Player url="/prelude.mp3" name="Prélude en do" duration={10} waveform={demo} example />
					<button class="sample" onclick={() => void open()}>
						Essayer l’exemple <ArrowRight size={16} />
					</button>
				</div>
			{/if}
		{:else if mode === 'mic' && !clip}
			<div class="zone">
				<Recorder
					onrecord={(file: File) => void open(file)}
					onerror={(message: string) => (error = message)}
				/>
			</div>
		{/if}
		{#if clip}
			<div class="loaded">
				<div class="player" in:fly={enter}>
					{#key clip.url}
						<Player
							onready={(audio: HTMLAudioElement) => {
								original = audio;
							}}
							url={clip.url}
							name={clip.file.name}
							duration={clip.samples.length / sampleRate}
							waveform={clip.waveform}
						/>
					{/key}
					{#if !progress}<button class="icon" aria-label="Retirer le fichier" onclick={clear}>
							<X size={19} />
						</button>{/if}
				</div>
				{#if engine}
					<div class="engine" role="status">
						{#if engine === 'gpu'}
							<Gpu size={17} />GPU · WebGPU
						{:else}
							<Cpu size={16} />CPU · WebAssembly
							{#if engine === 'cpu-fallback'}<span>Repli après échec de WebGPU</span>{/if}
						{/if}
					</div>
				{/if}
				<div class="phases">
					{#if progress}
						{#key progress.phase}
							<div class="processing" in:fly|global={enter} out:fly|global={leave}>
								{#if progress.phase === 'loading'}
									<h2 role="status">
										{progress.label}
										{#if progress.percent !== undefined}<span class="percentage">
												{progress.percent} %
											</span>{/if}
									</h2>
									{#if progress.percent === undefined}
										<progress aria-label={progress.label}></progress>
									{:else}
										<progress max="100" value={progress.percent} aria-label="Chargement du modèle"
										></progress>
									{/if}
								{:else}
									<ConversionProgress
										label={progress.label}
										percent={progress.percent ?? 0}
										oncomplete={finishConversion}
									/>
								{/if}
								<p>Gardez cet onglet ouvert pendant la conversion.</p>
								{#if progress.phase === 'analysis' && progress.percent === 100}
									<button class="secondary" onclick={finishConversion}>Afficher le résultat</button>
								{:else}
									<button
										class="secondary"
										onclick={() => {
											cancel?.();
											cancel = undefined;
											progress = undefined;
										}}
									>
										Annuler
									</button>
								{/if}
							</div>
						{/key}
					{:else if result}
						<div class="phase" in:fly={enter} out:fly={leave}>
							<h2 role="status"><Check size={22} />Conversion terminée</h2>
							<p>
								{noteCount} note{noteCount > 1 ? 's' : ''} · {pedalCount} action{pedalCount === 1
									? ''
									: 's'} de pédale
							</p>
							<div class="actions">
								<a class="primary" href={resolve('/player')}>
									<Piano size={18} />Ouvrir dans le lecteur
								</a>
								<!-- eslint-disable-next-line svelte/no-navigation-without-resolve -- local Blob URL -->
								<a class="secondary" href={midiUrl} download={midiName}>
									<Download size={18} />Télécharger le MIDI
								</a>
							</div>
						</div>
					{:else}
						<div class="phase" in:fly|global={enter} out:fly={leave}>
							<h2>Prêt à convertir</h2>
							<p>La première conversion charge le modèle sur votre appareil.</p>
							<button class="primary" onclick={convert}>
								<AudioLines size={19} />Convertir en MIDI
							</button>
						</div>
					{/if}
				</div>
			</div>
		{/if}
		{#if error}<p class="error" role="alert">{error}</p>{/if}
	</section>
	<footer><ShieldCheck size={16} />Vos fichiers restent sur votre appareil.</footer>
</main>

<dialog
	{@attach (node: HTMLDialogElement) => {
		help = node;
	}}
	aria-labelledby="heading"
>
	<button class="icon" aria-label="Fermer" onclick={() => help.close()}><X size={20} /></button>
	<h2 id="heading">Comment ça marche ?</h2>
	<h3>1. Choisissez un enregistrement</h3>
	<p>
		Importez jusqu’à 10 minutes de piano solo (100 Mo maximum), utilisez votre micro ou essayez
		l’exemple. Les formats acceptés dépendent du navigateur.
	</p>
	<h3>2. Convertissez en MIDI</h3>
	<p>
		Transkun V2 estime les notes, leur durée, leur vélocité et les pédales forte et douce. La
		première utilisation charge environ 75 à 90 Mo. Le badge indique le moteur du modèle principal.
		Si WebGPU échoue, la transcription redémarre sur le CPU avec WebAssembly. Même en mode GPU, le
		processeur prépare l’audio et génère le MIDI.
	</p>
	<h3>3. Écoutez, éditez et téléchargez</h3>
	<p>
		Ouvrez le lecteur pour comparer le MIDI à votre enregistrement. Activez le mode édition pour
		corriger les notes, puis téléchargez le fichier .mid pour le conserver.
	</p>
	<p class="credits">
		Modèle <a href="https://github.com/Yujia-Yan/Transkun">Transkun</a> de Yujia Yan ·
		<a href="https://huggingface.co/TuesdayCrowd/transkun-onnx">Export ONNX</a>
		de Tuesday Crowd. Le lecteur et l’exemple audio utilisent des extraits de
		<a href="https://github.com/sfzinstruments/SalamanderGrandPiano">Salamander Grand Piano</a>
		d’Alexander Holm, <a href="https://creativecommons.org/licenses/by/3.0/">CC BY 3.0</a> (échantillons
		raccourcis, réencodés et mis en boucle pour le lecteur, transposés et mixés pour l’exemple).
	</p>
</dialog>
