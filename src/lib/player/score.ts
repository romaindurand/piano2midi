import { parseMidi, type MidiData, type MidiNoteOnEvent, type MidiNoteOffEvent } from 'midi-file';
import type { PerformanceEvent } from '../transcription/decode';
import { readDivider, type Divider } from './hands';

export type Note = PerformanceEvent & { release: number };
type Source = {
	track: number;
	channel: number;
	order: number;
	on?: MidiNoteOnEvent;
	off?: MidiNoteOffEvent | MidiNoteOnEvent;
};
export type Pedal = { channel: number; start: number; end: number };
export type Score = {
	divider: Divider;
	notes: Note[];
	duration: number;
	bytes: Uint8Array;
	data: MidiData;
	sources: Map<Note, Source>;
	pedals: Pedal[];
	clock: { tick(seconds: number): number; seconds(tick: number): number };
};

export function readScore(bytes: Uint8Array, allowEmpty = false): Score {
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
		.flatMap((track, trackIndex) => {
			let tick = 0;
			return track.map((event) => {
				tick += event.deltaTime;
				return { tick, event, trackIndex };
			});
		})
		.sort((a, b) => a.tick - b.tick);
	const notes: Note[] = [];
	const pressed = new Map<number, Note[]>();
	const sources = new Map<Note, Source>();
	const sustained = new Map<number, number>();
	const pedals: Pedal[] = [];
	let seconds = 0;

	const perTick = (tempo: number) =>
		header.ticksPerBeat ? tempo / (1e6 * header.ticksPerBeat) : 1 / fixedRate;
	const segments = [{ tick: 0, seconds: 0, step: perTick(500000) }];
	const clock = {
		tick(time: number) {
			const segment = segments.findLast((s) => s.seconds <= time) ?? segments[0];
			return segment.tick + Math.round((time - segment.seconds) / segment.step);
		},
		seconds(tick: number) {
			const segment = segments.findLast((s) => s.tick <= tick) ?? segments[0];
			return segment.seconds + (tick - segment.tick) * segment.step;
		}
	};

	function releasePedal(channel: number) {
		const start = sustained.get(channel);
		if (start === undefined) return;
		if (seconds > start) pedals.push({ channel, start, end: seconds });
		sustained.delete(channel);
	}

	for (const { tick, event, trackIndex } of timeline) {
		seconds = clock.seconds(tick);
		if (event.type === 'setTempo' && event.microsecondsPerBeat > 0)
			segments.push({ tick, seconds, step: perTick(event.microsecondsPerBeat) });
		if (event.type === 'controller' && event.controllerType === 64) {
			if (event.value < 64) releasePedal(event.channel);
			else if (!sustained.has(event.channel)) sustained.set(event.channel, seconds);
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
			sources.set(note, {
				track: trackIndex,
				channel: event.channel,
				on: event,
				order: sources.size
			});
			const queue = pressed.get(key) ?? [];
			queue.push(note);
			pressed.set(key, queue);
		} else {
			const note = pressed.get(key)?.shift();
			if (!note) continue;
			sources.get(note)!.off = event;
			note.end = note.release = Math.max(clock.seconds(clock.tick(note.start) + 1), seconds);
		}
	}
	if (!notes.length && !allowEmpty) throw new Error('Ce fichier MIDI ne contient aucune note.');
	for (const channel of sustained.keys()) releasePedal(channel);
	for (const queue of pressed.values()) {
		for (const note of queue) note.end = note.release = Math.max(note.start + 0.15, seconds);
	}
	pedals.sort((a, b) => a.start - b.start || a.channel - b.channel);
	const score = {
		notes,
		duration: seconds,
		data,
		bytes,
		sources,
		clock,
		pedals,
		divider: readDivider(tracks[0])
	};
	applySustain(score, seconds);
	return score;
}

// A pedal catches releases in [start, end), including at tempo changes.
// Each channel's intervals are sorted and non-overlapping.
export function applySustain(score: Score, minimumDuration: number) {
	const channels = new Map<number, Pedal[]>();
	let duration = minimumDuration;
	for (const pedal of score.pedals) {
		const list = channels.get(pedal.channel) ?? [];
		list.push(pedal);
		channels.set(pedal.channel, list);
		duration = Math.max(duration, pedal.end);
	}
	for (const note of score.notes) {
		const list = channels.get(score.sources.get(note)!.channel) ?? [];
		let lo = 0,
			hi = list.length;
		while (lo < hi) {
			const mid = (lo + hi) >> 1;
			if (list[mid].start <= note.end) lo = mid + 1;
			else hi = mid;
		}
		note.release = Math.max(note.end, list[lo - 1]?.end ?? 0);
		duration = Math.max(duration, note.release);
	}
	score.duration = duration;
}
