import { parseMidi, type MidiData } from 'midi-file';
import type { PerformanceEvent } from '../transcription/decode';

export type Note = PerformanceEvent & { release: number };
export type Score = { notes: Note[]; duration: number };

export function readScore(bytes: Uint8Array): Score {
	let data: MidiData;
	try {
		data = parseMidi(bytes);
	} catch {
		throw new Error('Fichier MIDI illisible. Choisissez un fichier .mid ou .midi valide.');
	}
	const { header, tracks } = data;
	if (header.format !== 0 && header.format !== 1)
		throw new Error('Le lecteur accepte les fichiers MIDI de type 0 ou 1.');
	const fps = header.framesPerSecond === 29 ? 30000 / 1001 : header.framesPerSecond;
	const fixedRate = (fps ?? 0) * (header.ticksPerFrame ?? 0);
	if (!header.ticksPerBeat && !fixedRate) throw new Error('Base de temps MIDI invalide.');

	// A tempo event in one track changes the clock for every track.
	const timeline = tracks
		.flatMap((track) => {
			let tick = 0;
			return track.map((event) => {
				tick += event.deltaTime;
				return { tick, event };
			});
		})
		.sort((a, b) => a.tick - b.tick);
	const notes: Note[] = [];
	const pressed = new Map<number, Note[]>();
	const sustained = new Map<number, Note[]>();
	let seconds = 0;
	let previous = 0;
	let tempo = 500000;

	function releasePedal(channel: number) {
		for (const note of sustained.get(channel) ?? []) note.release = seconds;
		sustained.delete(channel);
	}

	for (const { tick, event } of timeline) {
		const perTick = header.ticksPerBeat ? tempo / (1e6 * header.ticksPerBeat) : 1 / fixedRate;
		seconds += (tick - previous) * perTick;
		previous = tick;
		if (event.type === 'setTempo' && event.microsecondsPerBeat > 0)
			tempo = event.microsecondsPerBeat;
		if (event.type === 'controller' && event.controllerType === 64) {
			if (event.value < 64) releasePedal(event.channel);
			else if (!sustained.has(event.channel)) sustained.set(event.channel, []);
		}
		if (event.type !== 'noteOn' && event.type !== 'noteOff') continue;
		const key = event.channel * 128 + event.noteNumber;
		if (event.type === 'noteOn' && event.velocity > 0) {
			const note = {
				pitch: event.noteNumber,
				velocity: event.velocity,
				start: seconds,
				end: seconds,
				release: seconds
			};
			notes.push(note);
			const queue = pressed.get(key) ?? [];
			queue.push(note);
			pressed.set(key, queue);
		} else {
			const note = pressed.get(key)?.shift();
			if (!note) continue;
			note.end = note.release = Math.max(note.start + 0.001, seconds);
			sustained.get(event.channel)?.push(note);
		}
	}
	if (!notes.length) throw new Error('Ce fichier MIDI ne contient aucune note.');
	for (const channel of sustained.keys()) releasePedal(channel);
	for (const queue of pressed.values()) {
		for (const note of queue) note.end = note.release = Math.max(note.start + 0.15, seconds);
	}
	const duration = notes.reduce((end, note) => Math.max(end, note.release), seconds);
	return { notes, duration };
}
