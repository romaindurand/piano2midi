<script lang="ts">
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
		Music2,
		Piano,
		ShieldCheck,
		Square,
		Upload,
		X,
		FileAudio,
		AudioLines,
		RotateCcw
	} from '@lucide/svelte';
	import Player from '#lib/Player.svelte';
	import Recorder from '#lib/Recorder.svelte';
	import logo from '#lib/assets/favicon.svg';
	import piano from '#lib/assets/piano.svg';
	import demo from '#lib/demo.json';
	import { decodeAudio, peaks, playPiano, sampleRate } from '#lib/audio.js';
	import { transcribe } from '#lib/transcription/client.js';
	import type { Update } from '#lib/transcription/worker.js';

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
	let preview = $state.raw<AudioContext>();
	let original: HTMLAudioElement | undefined;
	let help: HTMLDialogElement;
	let input: HTMLInputElement;
	let cancel: (() => void) | undefined;
	let generation = 0;

	function stopPreview() {
		if (preview) void preview.close();
		preview = undefined;
	}

	async function listen() {
		if (preview) {
			stopPreview();
			return;
		}
		if (!result) return;
		original?.pause();
		const audio = new AudioContext();
		preview = audio;
		try {
			await audio.resume();
			await playPiano(audio, result.events, () => {
				if (preview === audio) stopPreview();
			});
		} catch {
			if (preview === audio) {
				error = 'Aperçu indisponible. Le fichier MIDI reste téléchargeable.';
				stopPreview();
			}
		}
	}

	function showClip(file: File, samples: Float32Array) {
		clip = { file, samples, url: URL.createObjectURL(file), waveform: peaks(samples) };
	}

	function showResult(data: Extract<Update, { state: 'done' }>) {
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
		stopPreview();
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

	async function open(file?: File) {
		clear();
		const id = generation;
		reading = true;
		try {
			if (!file) {
				const response = await fetch('/prelude.mp3');
				if (!response.ok) throw new Error('Exemple indisponible.');
				file = new File([await response.blob()], 'Prélude en do.mp3', { type: 'audio/mpeg' });
			}
			const samples = await decodeAudio(file);
			if (id === generation) showClip(file, samples);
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
		progress = { state: 'progress', percent: 0, label: 'Préparation' };
		cancel = transcribe(clip.samples, (data) => {
			if (data.state === 'progress') {
				progress = data;
				return;
			}
			progress = undefined;
			cancel = undefined;
			if (data.state === 'error') {
				error = data.message;
				return;
			}
			if (!clip) return;
			session.take = { file: clip.file, samples: clip.samples, result: data };
			showResult(data);
		});
	}
</script>

<svelte:head>
	<title>Piano2MIDI — Convertisseur audio en MIDI</title>
	<meta
		name="description"
		content="Convertissez un enregistrement de piano en fichier MIDI dans votre navigateur. Importez un fichier ou enregistrez votre piano au micro."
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
		<div>
			<h1>Du piano au <em>MIDI</em></h1>
			<p>
				Transformez vos enregistrements de piano en fichiers MIDI directement dans votre navigateur.
			</p>
		</div>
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
				<button class="secondary" onclick={clear}>Annuler</button>
			</div>
		{:else if clip}
			<div class="loaded">
				<div class="player">
					<Player
						onready={(audio: HTMLAudioElement) => {
							original = audio;
						}}
						url={clip.url}
						name={clip.file.name}
						duration={clip.samples.length / sampleRate}
						waveform={clip.waveform}
						onplay={stopPreview}
					/>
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
				{#if progress}
					<div class="processing" role="status">
						<h2>{progress.label}</h2>
						<progress max="100" value={progress.percent} aria-label="Progression de la conversion"
						></progress>
						<p>Gardez cet onglet ouvert pendant la conversion.</p>
						<button
							class="secondary"
							onclick={() => {
								cancel?.();
								progress = undefined;
							}}
						>
							Annuler
						</button>
					</div>
				{:else if result}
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
						<button class="secondary" onclick={() => void listen()}>
							{#if preview}<Square size={15} />Arrêter{:else}<Music2 size={17} />Écouter le MIDI{/if}
						</button>
						<!-- eslint-disable-next-line svelte/no-navigation-without-resolve -- local Blob URL -->
						<a class="secondary" href={midiUrl} download={midiName}>
							<Download size={18} />Télécharger le MIDI
						</a>
					</div>
					<button class="again" onclick={clear}><RotateCcw size={14} />Nouvelle conversion</button>
				{:else}
					<h2>Prêt à convertir</h2>
					<p>La première conversion charge le modèle sur votre appareil.</p>
					<button class="primary" onclick={convert}>
						<AudioLines size={19} />Convertir en MIDI
					</button>
				{/if}
			</div>
		{:else if mode === 'file'}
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
				class={['zone drop', { dragging }]}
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
				<div class="illustration" aria-hidden="true">
					<div class="file"><FileAudio size={36} strokeWidth={1.6} /></div>
				</div>
				<h2>{dragging ? 'Déposez le fichier ici' : 'Glissez-déposez un fichier audio'}</h2>
				<p>MP3, WAV, FLAC, M4A, OGG <span>·</span> 100 Mo max.</p>
				<button class="primary" onclick={() => input.click()}>
					<FolderOpen size={19} />Parcourir les fichiers
				</button>
			</div>
			<div class="example player">
				<Player url="/prelude.mp3" name="Prélude en do" duration={10} waveform={demo} example />
				<button class="sample" onclick={() => void open()}>
					Essayer l’exemple <ArrowRight size={16} />
				</button>
			</div>
		{:else}
			<div class="zone">
				<Recorder
					onrecord={(file: File) => void open(file)}
					onerror={(message: string) => (error = message)}
				/>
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
	<h3>3. Écoutez et téléchargez</h3>
	<p>
		Ouvrez le lecteur pour suivre les notes et mélanger le piano MIDI avec votre enregistrement.
		Téléchargez le fichier .mid pour le conserver. Un accord dense ou du bruit peuvent entraîner des
		erreurs de transcription.
	</p>
	<p class="credits">
		Modèle <a href="https://github.com/Yujia-Yan/Transkun">Transkun</a> de Yujia Yan ·
		<a href="https://huggingface.co/TuesdayCrowd/transkun-onnx">Export ONNX</a>
		de Tuesday Crowd. Le lecteur et l’aperçu MIDI utilisent Roland Nice Piano. Exemple audio réalisé à
		partir du
		<a href="https://github.com/sfzinstruments/SalamanderGrandPiano">Salamander Grand Piano</a>
		d’Alexander Holm, <a href="https://creativecommons.org/licenses/by/3.0/">CC BY 3.0</a> (extraits réencodés,
		transposés et mixés).
	</p>
</dialog>
