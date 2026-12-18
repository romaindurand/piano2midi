<script lang="ts">
	import { useI18n } from '#lib/i18n.js';
	const i18n = useI18n();
	const { t } = i18n;
	const locale = $derived(i18n.getLocale());
	import { onDestroy, onMount, untrack } from 'svelte';
	import { resolve } from '$app/paths';
	import {
		ArrowLeft,
		AudioLines,
		Pencil,
		ScissorsLineDashed,
		Undo2,
		Redo2,
		Trash2,
		X,
		Download,
		FolderOpen,
		LoaderCircle,
		Maximize,
		Minimize,
		Pause,
		Piano,
		Play,
		Repeat,
		SkipBack
	} from '@lucide/svelte';
	import LanguageSelect from '#lib/LanguageSelect.svelte';
	import logo from '#lib/assets/favicon.svg';
	import { decodeAudio, time, sampleRate } from '#lib/audio.js';
	import { getSession, type Recording } from '#lib/player/session.svelte.js';
	import { createSpectrogram, type Spectrogram } from '#lib/player/spectrogram.js';
	import Mixer from '#lib/player/Mixer.svelte';
	import PercentControl from '#lib/player/PercentControl.svelte';
	import { MidiEditor } from '#lib/player/editor.js';
	import { attachDividerGestures } from '#lib/player/divider-gestures.js';
	import { attachNoteGestures, type Selection } from '#lib/player/note-gestures.js';
	import { readScore, type Note, type Score } from '#lib/player/score.js';
	import { Playback } from '#lib/player/playback.js';
	import type { PedalMode } from '#lib/player/pedal.js';
	import { loadPiano, type Piano as PianoBank } from '#lib/player/piano.js';
	import { attachScrubber } from '#lib/player/scrub.js';
	import { createRoll, noteName, type Editable } from '#lib/player/roll.js';
	import { encodeMidi } from '#lib/transcription/midi.js';
	import { example } from '#lib/player/example.js';

	type Song = { name: string; score: Score; original?: Recording; demo?: boolean };
	const session = getSession();
	function initialSong(): Song {
		const draft = session.draft;
		if (!draft) return { name: 'Éclats d’aube', score: example(), demo: true };
		const score = session.editor?.score ?? readScore(draft.result?.midi ?? encodeMidi([]), true);
		return { name: draft.name, score, original: session.recording };
	}

	let song = $state.raw(initialSong());
	let editor = untrack(() => session.editor ?? new MidiEditor(song.score));
	let status = $state.raw(editor.status);
	const duration = $derived(
		Math.max(status.duration, (song.original?.samples.length ?? 0) / sampleRate)
	);
	const canDownload = $derived(
		!song.original || status.count > 0 || status.hasPedals || session.edited
	);
	const view = session.view;
	let position = $state(
		Math.min(
			view?.position ?? 0,
			untrack(() => duration)
		)
	);
	let playing = $state(false);
	let loading = $state(false);
	let error = $state('');
	let repeat = $state(false);
	let volume = $state(view?.volume ?? 85);

	let mix = $state(view?.mix ?? 50);
	let speed = $state(view?.speed ?? 100);
	let zoom = $state(view?.zoom ?? 100);
	const pedalDisplay = {
		off: { label: 'Désactivé', next: 'discreet' },
		discreet: { label: 'Discret', next: 'extended' },
		extended: { label: 'Étendu', next: 'off' }
	} as const;
	let pedalMode = $state<PedalMode>('off');
	const pedal = $derived(pedalDisplay[pedalMode]);

	let editing = $state(false);
	let spectrogram: Spectrogram | undefined;
	let showingSpectrum = $state(false);
	let splitting = $state(false);
	let selection = $state.raw<Selection>();
	let velocity = $state(0);
	let canStretch = $state(true);
	let instrument!: HTMLElement;
	let fullscreenElement = $state<Element | null>(null);
	let expanded = $state(false);
	const fullscreen = $derived(
		expanded || (fullscreenElement !== null && fullscreenElement === instrument)
	);
	const rate = $derived(speed / 100);

	let dropping = $state(false);
	let decoding = $state(false);
	let input: HTMLInputElement;
	let playback: Playback | undefined;
	let bank = $state.raw<PianoBank>();
	let bankProgress = $state<number>();
	let bankFailed = $state(false);
	const downloadController = new AbortController();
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
		if (playing && playback && !scrubbing) playback.play(rate);
		else roll?.draw(position, rate);
	}

	function setSpeed(percent: number) {
		if (percent === speed) return;
		speed = percent;
		updateTempo();
	}
	function setZoom(percent: number) {
		zoom = percent;
		roll?.draw(position, undefined, zoom / 100);
	}
	function cyclePedalMode() {
		pedalMode = pedal.next;
		roll?.setPedalMode(pedalMode);
	}
	function draw(canvas: HTMLCanvasElement) {
		const score = song.score;
		const view = createRoll(canvas, score.notes, {
			getDivider: () => score.divider,
			getSpectrogram: () => spectrogram,
			splitting,
			getPedals: () => score.pedals,
			pedalMode: untrack(() => pedalMode)
		});
		roll = view;
		const mode = editing && !splitting;
		untrack(() => {
			view.edit(mode);
			view.draw(position, rate, zoom / 100);
		});
		function begin() {
			closeSelection();
			if (playing) void toggle();
			else cancelScrub();
		}
		const detach = attachNoteGestures(canvas, view, mode ? editor : undefined, {
			play: (target) => void audition(target),
			begin,
			select(target) {
				selection = target;
				if ('pitch' in target.note) velocity = target.note.velocity;
			},
			change,
			refresh
		});
		const divider = splitting
			? attachDividerGestures(canvas, view, editor, begin, refresh)
			: undefined;
		const gestures = attachScrubber(
			canvas,
			scrollByPixels,
			() => {
				if (scrubbing) seek(position);
			},
			divider?.place
		);
		scrubber = gestures;
		return () => {
			detach();
			divider?.destroy();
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
	function rememberView() {
		if (session.draft && (!song.demo || session.editor === editor))
			session.rememberView({ position, zoom, speed, volume, mix });
	}

	onDestroy(() => {
		rememberView();
		loadId++;
		spectrogram?.destroy();
		dispose();
	});

	function animate() {
		if (!playing || !playback || scrubbing) return;
		showPosition(playback.position, playback.rate);
		if (position >= duration) {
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
		const midi = !song.original ? 1 : status.count ? mix / 100 : 0;
		playback?.setMix(midi, volume / 100);
	}

	// Keep the decoded samples when switching MIDI files. Only a user
	// gesture should create an AudioContext.
	async function preparePiano() {
		bankFailed = false;
		bankProgress = undefined;
		try {
			bank = await loadPiano(downloadController.signal, (percent) => (bankProgress = percent));
		} catch {
			if (!downloadController.signal.aborted) bankFailed = true;
		}
	}

	onMount(() => {
		void preparePiano();
		return () => downloadController.abort();
	});

	function player(samples: PianoBank) {
		return (playback ??= new Playback(song.score, samples, volume / 100));
	}

	async function audition(target?: number | Note) {
		if (!bank) return;
		if (target === undefined) {
			playback?.releaseKey();
			return;
		}
		if (scrubbing) seek(position);
		const id = loadId;
		try {
			await player(bank).audition(target);
		} catch {
			if (id !== loadId) return;
			dispose();
			error = 'Impossible de jouer la note. Vérifiez la sortie audio et réessayez.';
		}
	}

	async function toggle() {
		if (!bank || loading) return;
		closeSelection();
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
			const audio = player(bank);
			if (!audio.prepared) {
				loading = true;
				try {
					const available = await audio.prepare(song.original?.file);
					if (audio !== playback) return;
					canStretch = available;
					if (!available) {
						speed = 100;
					}
				} finally {
					if (audio === playback) loading = false;
				}
			}
			levels();
			playing = true;
			seek(position >= duration ? 0 : position);
		} catch {
			if (id !== loadId) return;
			dispose();
			error = 'Lecture impossible. Vérifiez la sortie audio et réessayez.';
		}
	}

	function showPosition(seconds: number, rate: number) {
		position = Math.max(0, Math.min(seconds, duration));
		roll?.draw(position, rate);
	}

	function scrollByPixels(pixels: number) {
		if (!roll?.pixelsPerSecond || loading) return false;
		// Stop both audio tracks once and resume them together after the gesture.
		if (!scrubbing) {
			closeSelection();
			scrubbing = true;
			cancelAnimationFrame(frame);
			if (playing) playback?.stop();
		}
		showPosition(position + pixels / roll.pixelsPerSecond, rate);
		return position > 0 && position < duration;
	}

	function seek(seconds: number) {
		closeSelection();
		cancelScrub();
		showPosition(seconds, rate);
		if (playing && playback) {
			cancelAnimationFrame(frame);
			playback.play(rate, position);
			frame = requestAnimationFrame(animate);
		}
	}
	function setMix(value: number) {
		mix = value;
		levels();
	}
	function setVolume(value: number) {
		volume = value;
		levels();
	}

	function closeSelection() {
		if (!selection) return;
		selection = undefined;
		roll?.edit(editing && !splitting);
	}
	function toggleEditing() {
		if (scrubbing) seek(position);
		closeSelection();
		splitting = false;
		editing = !editing;
	}
	function clearSpectrogram() {
		showingSpectrum = false;
		spectrogram?.destroy();
		spectrogram = undefined;
	}
	function setSpectrum(enabled: boolean) {
		if (!song.original) return;
		if (scrubbing) seek(position);
		closeSelection();
		showingSpectrum = enabled;
		if (spectrogram) return spectrogram.setVisible(enabled);
		if (!enabled) return;
		error = '';
		function failed() {
			clearSpectrogram();
			roll?.draw(position, rate);
			error = 'Impossible d’afficher le spectrogramme de cet enregistrement.';
		}
		try {
			spectrogram = createSpectrogram(
				song.original.samples,
				() => roll?.draw(position, rate),
				failed,
				clearSpectrogram
			);
			roll?.draw(position, rate);
		} catch {
			failed();
		}
	}
	function toggleSplit() {
		if (scrubbing) seek(position);
		closeSelection();
		splitting = !splitting;
	}
	function snapshot() {
		return {
			midi: editor.exportMidi([t('Main gauche'), t('Main droite')]),
			notes: editor.score.notes.length,
			pedals: editor.score.pedals.length,
			engine: session.draft?.result?.engine
		};
	}

	function refresh() {
		const hadNotes = status.count > 0;
		status = editor.status;
		if (status.dirty && !session.draft?.result) {
			if (song.original) session.complete(snapshot());
			else session.start(t(song.name), undefined, snapshot());
		}
		if (session.draft?.result) session.change(editor, snapshot);
		if (hadNotes !== status.count > 0) levels();
		roll?.edit(editing && !splitting, selection?.note);
		if (playing || scrubbing || position > duration) seek(position);
	}
	function change(note: Editable, next: Editable | null) {
		if ('pitch' in note) {
			if (next && !('pitch' in next)) return;
			editor.change(note, next);
		} else editor.changePedal(note, next);
		if (!next) selection = undefined;
		refresh();
	}
	function historyStep(redo: boolean) {
		selection = undefined;
		if (redo) editor.redo();
		else editor.undo();
		refresh();
	}
	function keydown(event: KeyboardEvent) {
		if (event.target instanceof HTMLSelectElement) return;
		if (!bank) return;
		if (event.key === 'Escape') {
			if (selection) closeSelection();
			else expanded = false;
		}
		if ((event.ctrlKey || event.metaKey) && !event.altKey) {
			const key = event.key.toLowerCase();
			if (key === 'z' || key === 'y') {
				event.preventDefault();
				historyStep(key === 'y' || event.shiftKey);
			}
			return;
		}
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

	function replaceSong(next: Song) {
		dispose();
		clearSpectrogram();
		selection = undefined;
		editing = splitting = false;
		position = 0;
		mix = 50;
		song = next;
		editor = new MidiEditor(next.score);
		status = editor.status;
	}

	async function open(file: File) {
		const id = ++loadId;
		const midi = /\.midi?$/i.test(file.name) || /^audio\/(x-)?midi$/i.test(file.type);
		const name = file.name.replace(/\.[^.]*$/, '');
		error = '';
		decoding = !midi;
		try {
			if (!midi) {
				const original = { file, samples: await decodeAudio(file) };
				if (id !== loadId) return;
				if (!session.draft?.result) {
					session.start(name, original);
					replaceSong(initialSong());
					return;
				}

				// Keep the editor and its undo history. Playback owns the old decoded audio.
				dispose();
				clearSpectrogram();
				selection = undefined;
				session.attachRecording(original);
				song = { name: session.draft.name, score: editor.score, original };
				position = Math.min(position, duration);
				return;
			}

			const bytes = new Uint8Array(await file.arrayBuffer());
			if (id !== loadId) return;
			const score = readScore(bytes);
			const original = session.draft?.result ? undefined : song.original;
			if (session.draft?.result && !confirm(t('Supprimer le brouillon actuel de cet appareil ?')))
				return;
			if (session.draft) session.clear();
			session.start(name, original, {
				midi: bytes,
				notes: score.notes.length,
				pedals: score.pedals.length
			});
			replaceSong({ name, score, original });
		} catch (reason) {
			if (id === loadId)
				error = reason instanceof Error ? reason.message : 'Impossible de lire ce fichier.';
		} finally {
			if (id === loadId) decoding = false;
		}
	}

	function download() {
		const url = URL.createObjectURL(
			new Blob([editor.exportMidi([t('Main gauche'), t('Main droite')])], { type: 'audio/midi' })
		);
		const link = document.createElement('a');
		link.href = url;
		link.download = (song.demo ? t(song.name) : song.name) + '.mid';
		link.click();
		if (session.draft?.result) session.download();
		else editor.markSaved();
		status = editor.status;
		setTimeout(() => URL.revokeObjectURL(url), 1000);
	}
</script>

<svelte:head>
	<title>{t('Lecteur MIDI — Piano2MIDI')}</title>
	<meta
		name="description"
		content={t('Écoutez un fichier MIDI au piano et suivez les notes sur un clavier animé.')}
	/>
</svelte:head>
<svelte:document
	bind:fullscreenElement
	onvisibilitychange={() => {
		if (document.hidden) rememberView();
	}}
/>
<svelte:window
	onkeydown={keydown}
	onpointerdown={(event: PointerEvent) => {
		if (event.target instanceof Element && !event.target.closest('.note-panel')) closeSelection();
	}}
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

{#snippet downloadButton()}
	<button
		class={['secondary', 'save', { dirty: session.edited }]}
		onclick={download}
		aria-label={t('Télécharger le MIDI')}
		title={session.edited ? t('Télécharger le MIDI modifié') : t('Télécharger le MIDI')}
	>
		<Download size={18} />
		{#if session.edited}<span
				class="dot"
				role="status"
				aria-label={t('Modifications non enregistrées')}
			></span>{/if}
	</button>
{/snippet}
<header>
	<div class="bar">
		<a class="brand" href={resolve('/')}>
			<img src={logo} width="34" height="34" alt="" />Piano<span>2</span>MIDI
		</a>
		<a class="reader-link" href={resolve('/')}><ArrowLeft size={17} />{t('Convertisseur')}</a>
		<LanguageSelect />
	</div>
</header>

<main>
	<div class="title-row">
		<div class="title">
			<h1><Piano size={19} />{t('Lecteur MIDI')}</h1>
			<div class="song">
				<strong title={song.demo ? t(song.name) : song.name}>
					{song.demo ? t(song.name) : song.name}
				</strong>
				{#if song.demo}<span>{t('Exemple')}</span>{/if}
			</div>
		</div>
		<div class="file-actions">
			{#if !fullscreen && canDownload}{@render downloadButton()}{/if}
			<input
				hidden
				type="file"
				accept=".mid,.midi,audio/midi,audio/x-midi,audio/*,.wav,.mp3,.ogg,.flac,.m4a,.aac,.webm"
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
				{#if decoding}
					<span class="spinner"><LoaderCircle size={18} /></span>{t('Décodage audio…')}
				{:else}
					<FolderOpen size={18} />{t('Ouvrir MIDI ou audio')}
				{/if}
			</button>
		</div>
	</div>
	<section
		class={['instrument', { expanded }]}
		aria-label={t('Lecteur de piano')}
		{@attach (element: HTMLElement) => {
			instrument = element;
		}}
	>
		{#if error}<p class="error" role="alert">{t(error)}</p>{/if}
		{#if !canStretch}<p class="error" role="status">
				{t(
					'Changement de vitesse indisponible pour cet enregistrement. Le navigateur doit autoriser AudioWorklet.'
				)}
			</p>{/if}
		<div class="controls" inert={!bank}>
			<button
				class="start"
				onclick={() => seek(0)}
				aria-label={t('Revenir au début')}
				title={t('Revenir au début')}
			>
				<SkipBack size={19} fill="currentColor" />
			</button>
			<button
				class="play"
				disabled={loading}
				onclick={() => void toggle()}
				aria-label={loading ? 'Chargement du piano' : playing ? 'Pause' : t('Lecture')}
			>
				{#if loading}<span class="spinner"><LoaderCircle size={23} /></span>{:else if playing}<Pause
						size={21}
						fill="currentColor"
					/>{:else}<Play size={21} fill="currentColor" />{/if}
			</button>
			<button
				class="loop"
				aria-label={t('Lecture en boucle')}
				aria-pressed={repeat}
				title={t('Lecture en boucle')}
				onclick={() => (repeat = !repeat)}
			>
				<Repeat size={19} />
			</button>
			<div class="clock">{time(position)} <span>/</span> {time(duration)}</div>
			<div class="adjustments">
				<PercentControl label="Vitesse" value={speed} disabled={!canStretch} onchange={setSpeed} />
				<PercentControl label="Zoom" value={zoom} onchange={setZoom} />
			</div>

			<div class="tools">
				<button
					class="pedal"
					data-mode={pedalMode}
					aria-label={`${t('Affichage de la pédale')} · ${t(pedal.label)}`}
					aria-pressed={pedalMode !== 'off'}
					title={`${t('Affichage de la pédale')} · ${t(pedal.label)} → ${t(pedalDisplay[pedal.next].label)}`}
					onclick={cyclePedalMode}
				>
					<svg width="18" height="18" viewBox="0 0 20 20" fill="none" aria-hidden="true">
						<rect
							x="1.5"
							y="2.5"
							width="17"
							height="15"
							rx="2.5"
							stroke="currentColor"
							stroke-width="1.5"
						/>
						<path d="M13.5 3v14" stroke="currentColor" stroke-width="1.5" />
						<rect x="15" y="5" width="2" height="7" rx="1" fill="currentColor" />
						{#if pedalMode === 'extended'}<path
								d="M3 5h10v7H3z"
								fill="currentColor"
								opacity=".45"
							/>{/if}
					</svg>
					<span>{t('Pédale')}</span>
				</button>
				<button
					class="edit"
					aria-label={t('Mode édition')}
					aria-pressed={editing}
					title={t('Mode édition')}
					onclick={toggleEditing}
				>
					<Pencil size={17} /><span>{t('Édition')}</span>
				</button>
				{#if song.original}
					<button
						class="spectrum"
						aria-label={t('Spectrogramme')}
						aria-pressed={showingSpectrum}
						title={showingSpectrum
							? t('Afficher les repères de temps')
							: t('Afficher le spectrogramme de l’original')}
						onclick={() => setSpectrum(!showingSpectrum)}
					>
						<AudioLines size={20} />
					</button>
				{/if}
				{#if editing}
					<button
						class="split"
						aria-label={t('Séparer les mains')}
						aria-pressed={splitting}
						title={splitting ? t('Revenir à l’édition des notes') : 'Séparer les mains'}
						onclick={toggleSplit}
					>
						<ScissorsLineDashed size={21} />
					</button>
					<div class="history">
						<button
							aria-label={t('Annuler la modification')}
							title={t('Annuler (Ctrl+Z)')}
							disabled={!status.undo}
							onclick={() => historyStep(false)}
						>
							<Undo2 size={17} />
						</button>
						<button
							aria-label={t('Rétablir la modification')}
							title={t('Rétablir (Ctrl+Y)')}
							disabled={!status.redo}
							onclick={() => historyStep(true)}
						>
							<Redo2 size={17} />
						</button>
					</div>
				{/if}
				<Mixer original={!!song.original && status.count > 0} {volume} {mix} {setVolume} {setMix} />
				{#if fullscreen && canDownload}{@render downloadButton()}{/if}
			</div>
			<button
				class="fullscreen"
				onclick={() => void toggleFullscreen()}
				title={fullscreen ? t('Quitter le plein écran') : t('Plein écran')}
				aria-label={fullscreen ? t('Quitter le plein écran') : t('Plein écran')}
			>
				{#if fullscreen}<Minimize size={20} />{:else}<Maximize size={20} />{/if}
			</button>
		</div>
		<input
			class="timeline"
			inert={!bank}
			type="range"
			min="0"
			max={duration}
			value={position}
			step="0.01"
			style:--amount={(position / duration) * 100 + '%'}
			aria-label={t('Position de lecture')}
			aria-valuetext={time(position)}
			oninput={(event) => seek(event.currentTarget.valueAsNumber)}
		/>
		<div class="stage" inert={!bank}>
			<canvas
				{@attach draw}
				class={{ splitting }}
				title={editing
					? undefined
					: t(
							'Appuyez sur une note pour l’entendre. Faites glisser les notes pour avancer ou reculer, ou glissez sur le clavier pour jouer.'
						)}
				aria-label={splitting
					? t('Touchez la partition pour séparer les mains')
					: t(
							'Piano interactif et notes défilantes, main gauche en turquoise et main droite en vert'
						)}
			></canvas>
			{#if selection}
				{@const selected = selection.note}
				<div
					class={['note-panel', { 'pedal-panel': !('pitch' in selected) }]}
					role="group"
					aria-label={'pitch' in selected ? t('Modifier la note') : t('Modifier l’appui de pédale')}
					style:--x={selection.x * 100 + '%'}
					style:--y={selection.y * 100 + '%'}
					style:--offset={selection.x > 0.5 ? '-252px' : '16px'}
				>
					<div class="note-heading">
						{#if 'pitch' in selected}
							<Piano size={16} />
							{noteName(selected.pitch, locale === 'fr')}
						{:else}
							{t('Pédale de sustain')}
						{/if}
						<button aria-label={t('Fermer le panneau')} onclick={closeSelection}>
							<X size={16} />
						</button>
					</div>
					{#if 'pitch' in selected}
						<label>
							{t('Volume de la note')} <b>{velocity}</b>
							<input
								type="range"
								min="1"
								max="127"
								aria-label={t('Volume de la note')}
								bind:value={velocity}
								style:--amount={((velocity - 1) / 126) * 100 + '%'}
								onchange={() => change(selected, { ...selected, velocity })}
							/>
						</label>
					{/if}
					<button class="remove" onclick={() => change(selected, null)}>
						<Trash2 size={15} />
						{'pitch' in selected ? t('Supprimer la note') : t('Supprimer l’appui')}
					</button>
				</div>
			{/if}
		</div>
		{#if !bank}
			<div class="bank-backdrop">
				{#if bankFailed}
					<p role="alert">{t('Impossible de charger Salamander Grand Piano.')}</p>
					<button class="secondary" onclick={preparePiano}>{t('Réessayer')}</button>
				{:else}
					<span class="spinner" aria-hidden="true"><LoaderCircle size={32} /></span>
					<strong role="status">{t('Chargement du piano')}</strong>
					<span class="bank-name">
						Salamander Grand Piano{bankProgress === undefined ? '' : ` · ${bankProgress} %`}
					</span>
					{#if bankProgress !== undefined}
						<progress aria-label={t('Téléchargement du piano')} max="100" value={bankProgress}
						></progress>
					{/if}
				{/if}
			</div>
		{/if}
	</section>
	<div class="details">
		{#if showingSpectrum}
			<span class="instrument-name">{t('Faible')} <i class="intensity"></i> {t('Fort')}</span>
		{:else}
			<span class="instrument-name"><Piano size={16} />Salamander Grand Piano</span>
		{/if}
		<span>{status.count} {t('note')}{status.count === 1 ? '' : 's'}</span>
		{#if pedalMode !== 'off' && !status.hasPedals}
			<span class="no-pedal" role="status">
				{editing && !splitting
					? t('Double-cliquez ou touchez deux fois la colonne ambre pour ajouter un appui')
					: t('Aucun appui de pédale dans ce MIDI')}
			</span>
		{/if}
		<span class="hint">
			{splitting
				? t(
						'Cliquez pour placer un point · Glissez pour le déplacer · Clic droit ou double tap pour le supprimer'
					)
				: showingSpectrum
					? editing
						? t('Les harmoniques sont aussi visibles · Double-cliquez pour ajouter une note')
						: t('Spectrogramme de l’enregistrement original')
					: editing
						? t('Double-cliquez pour ajouter une note · Tirez une extrémité pour ajuster sa durée')
						: t('Glissez un fichier MIDI ou audio sur la page')}
		</span>
	</div>
	{#if dropping}<div class="drop" role="status">
			<Piano size={32} />{t('Déposez un fichier MIDI ou audio')}
		</div>{/if}
</main>

<style>
	.brand {
		color: inherit;
		text-decoration: none;
	}
	h1,
	.title-row,
	.song,
	.file-actions,
	.controls,
	.adjustments,
	.tools,
	.history,
	.details,
	.details span {
		display: flex;
		align-items: center;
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
	.song strong {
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
	.instrument:fullscreen .stage,
	.expanded .stage {
		flex: 1;
		min-height: 0;
	}
	.bank-backdrop {
		position: absolute;
		inset: 0;
		z-index: 3;
		display: grid;
		place-content: center;
		justify-items: center;
		gap: 8px;
		padding: 16px;
		text-align: center;
		background: #101113b8;
		backdrop-filter: blur(5px);
	}
	.bank-backdrop .spinner {
		color: var(--lime);
		margin-bottom: 6px;
	}
	.bank-backdrop strong {
		font-size: 20px;
		letter-spacing: -0.02em;
	}
	.bank-name {
		color: #c3c6cb;
		font-size: 13px;
		font-variant-numeric: tabular-nums;
	}
	.bank-backdrop progress {
		width: 200px;
		margin: 6px 0 0;
	}
	.bank-backdrop button {
		padding: 0 18px;
		margin-top: 8px;
	}
	@media (prefers-reduced-motion: reduce) {
		.bank-backdrop .spinner {
			animation: none;
		}
	}
	.instrument {
		position: relative;
		background: #1b1d21;
		overflow: hidden;
		border: 1px solid #35383d;
		border-radius: 18px;
		box-shadow: 0 20px 70px #0002;
	}
	.stage {
		position: relative;
		height: clamp(320px, 54svh, 630px);
	}
	canvas.splitting {
		cursor: crosshair;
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
		height: 100%;
		background: linear-gradient(180deg, #121418, #1c2026 98%);
	}
	.controls {
		gap: clamp(8px, 1vw, 12px);
		padding: 14px 16px 10px;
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
	.clock {
		font-variant-numeric: tabular-nums;
		font-size: 13px;
		font-weight: 650;
		white-space: nowrap;
		margin-right: auto;
	}
	.clock span {
		margin: 0 3px;
		color: #787d85;
	}
	.adjustments {
		gap: 8px;
	}
	.tools {
		gap: 9px;
		margin-left: auto;
	}
	.controls .pedal {
		width: auto;
		min-width: 36px;
		padding-inline: 8px;
		gap: 5px;
		font-size: 13px;
		border-radius: 8px;
	}
	.controls .pedal[aria-pressed='true'] {
		color: #ffb65c;
	}
	.controls .pedal[data-mode='extended'] {
		background: #ffb65c1a;
	}
	.controls .edit {
		gap: 7px;
		width: auto;
		padding: 0 12px;
		font-size: 13px;
		border: 1px solid #44474d;
		border-radius: 9px;
	}
	.controls .split,
	.controls .spectrum {
		width: 36px;
		border: 1px solid transparent;
		border-radius: 9px;
	}
	.edit[aria-pressed='true'],
	.split[aria-pressed='true'] {
		border-color: #bef87877;
		background: #bef87817;
		color: var(--lime);
	}
	.spectrum[aria-pressed='true'] {
		border-color: #c09aff99;
		background: #ac73ff24;
		color: #d3baff;
	}
	.history button:disabled {
		opacity: 0.35;
	}
	.save {
		position: relative;
	}
	.controls .save {
		width: 34px;
		min-height: 34px;
		padding: 0;
	}
	.save.dirty {
		border-color: #96eb67;
		box-shadow:
			0 0 15px #8cf95060,
			inset 0 0 8px #8cf9501a;
	}
	.dot {
		position: absolute;
		right: -4px;
		top: -4px;
		width: 11px;
		height: 11px;
		border-radius: 50%;
		background: #a2ff67;
		box-shadow: 0 0 0 2px #191b1d;
	}
	.note-panel {
		position: absolute;
		z-index: 2;
		width: 236px;
		top: clamp(6px, calc(var(--y) - 72px), 100% - 164px);
		left: clamp(8px, calc(var(--x) + var(--offset)), 100% - 244px);
		padding: 10px 15px 12px;
		background: #23262b;
		border: 1px solid #50535a;
		border-radius: 14px;
		box-shadow: 0 12px 32px #0009;
	}
	.note-heading,
	.note-panel label {
		display: flex;
		align-items: center;
		gap: 8px;
	}
	.note-heading {
		font-size: 15px;
		color: var(--lime);
		font-weight: 750;
	}
	.pedal-panel {
		top: clamp(6px, calc(var(--y) - 46px), 100% - 102px);
	}
	.pedal-panel .note-heading {
		color: #ffb65c;
		margin-bottom: 6px;
	}
	.note-heading button {
		width: 28px;
		height: 28px;
		margin-left: auto;
		color: #ddd;
	}
	.note-panel label {
		flex-wrap: wrap;
		font-size: 13px;
		gap: 0;
		margin: 6px 0;
	}
	.note-panel b {
		margin-left: auto;
		font-variant-numeric: tabular-nums;
	}
	.note-panel input[type='range'] {
		outline-offset: -1px;
		flex-basis: 100%;
	}
	.remove {
		border-top: 1px solid #3c4047;
		width: 100%;
		padding-top: 10px;
		color: #ffaba2;
		font-size: 13px;
	}
	.remove:hover {
		color: #ffd7d2;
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
	input.timeline {
		width: 100%;
		flex: none;
		height: 18px;
		background-size: 100% 6px;
		position: relative;
		z-index: 1;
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
	.intensity {
		width: 84px;
		height: 7px;
		background: linear-gradient(90deg, #261e4e, #5f36aa, #c14ec2, #ff999e, #fff2d1);
		border-radius: 4px;
	}
	.details .hint {
		margin-left: auto;
	}
	.no-pedal {
		color: #ffbf78;
	}
	.details:has(.no-pedal) .hint {
		display: none;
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
	@media (max-width: 1150px) {
		.controls {
			gap: 8px;
			padding: 12px 12px 8px;
		}
		.tools {
			gap: 7px;
		}
		.controls .edit {
			padding: 0;
			width: 36px;
		}
		.edit span {
			display: none;
		}
		main {
			width: calc(100% - 36px);
		}
	}
	@media (max-width: 980px) {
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
		.adjustments {
			margin-inline: auto;
		}
		.clock {
			grid-column: 1/4;
			grid-row: 2;
			font-size: 12px;
		}
		.tools {
			grid-column: 4/-1;
			grid-row: 2;
			gap: 8px;
		}
		.controls:has(.history) .clock {
			display: none;
		}
		.tools:has(.history) {
			grid-column: 1/-1;
			width: 100%;
			justify-content: space-between;
		}
		.details .hint {
			display: none;
		}
	}
	@media (max-width: 650px) {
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
		.song strong {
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
		.stage {
			height: clamp(280px, 49svh, 480px);
		}
		.details {
			font-size: 12px;
			justify-content: space-between;
		}
	}
	@media (min-width: 981px) and (max-width: 1150px), (max-width: 449px) {
		.pedal span {
			display: none;
		}
	}
	@media (max-width: 560px) {
		.details:has(.no-pedal) .instrument-name {
			display: none;
		}
	}
	@media (max-width: 510px) {
		.controls .clock {
			grid-column: 4;
			grid-row: 1;
			margin-inline: auto;
		}
		.controls:has(.history) .clock {
			display: block;
		}
		.adjustments {
			grid-column: 1/-1;
			grid-row: 2;
			width: 100%;
			justify-content: space-evenly;
		}
		.tools {
			grid-column: 1/-1;
			grid-row: 3;
			width: 100%;
			justify-content: space-between;
		}
	}
	@media (max-width: 380px) {
		.controls {
			gap: 3px;
			padding-inline: 8px;
		}
		.tools {
			gap: 4px;
		}
		.tools:has(.spectrum) {
			gap: 0;
		}
		.tools:has(.spectrum) :is(.edit, .split, .spectrum) {
			width: 30px;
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
		.controls button {
			height: 30px;
		}
	}
</style>
