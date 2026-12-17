import { writeMidi, type MidiEvent } from 'midi-file';
import {
	dividerEvent,
	isDividerEvent,
	isLeft,
	sameDivider,
	updateDivider,
	type Divider,
	type SplitPoint
} from './hands';
import { sustainSpans, type PedalSpan } from './pedal';
import { applySustain, type Note, type Pedal, type Score } from './score';

export type Edge = 'start' | 'end';
type Change =
	| { pedals: true; before: Pedal[]; after: Pedal[] }
	| { note: Note; before: Note | null; after: Note | null }
	| { before: Divider; after: Divider };

function equal(a: Note | null, b: Note | null) {
	return (
		a === b || (!!a && !!b && a.start === b.start && a.end === b.end && a.velocity === b.velocity)
	);
}

function samePedals(a: Pedal[], b: Pedal[]) {
	return (
		a === b ||
		(a.length === b.length &&
			a.every((p, i) => p.channel === b[i].channel && p.start === b[i].start && p.end === b[i].end))
	);
}

// Notes keep their identity throughout editing, including after deletion and undo.
// Only the two values of the affected note are needed per history entry.
export class MidiEditor {
	private undoStack: Change[] = [];
	private redoStack: Change[] = [];
	private saved = new Map<Note, Note | null>();
	private savedDivider: Divider;
	private savedPedals: Pedal[];
	private readonly originalPedals: Pedal[];
	private readonly duration: number;

	constructor(readonly score: Score) {
		this.duration = score.duration;
		this.savedPedals = this.originalPedals = score.pedals;
		this.savedDivider = score.divider;
	}

	get status() {
		return {
			dirty:
				this.saved.size > 0 ||
				!samePedals(this.savedPedals, this.score.pedals) ||
				!sameDivider(this.savedDivider, this.score.divider),
			undo: this.undoStack.length > 0,
			redo: this.redoStack.length > 0,
			count: this.score.notes.length,
			hasPedals: this.score.pedals.length > 0,
			duration: this.score.duration
		};
	}

	markSaved() {
		this.saved.clear();
		this.savedPedals = this.score.pedals;
		this.savedDivider = this.score.divider;
	}

	private apply(change: Change, side: 'before' | 'after') {
		if ('pedals' in change) {
			this.score.pedals = change[side];
			applySustain(this.score, this.duration);
			return;
		}
		if (!('note' in change)) {
			this.score.divider = change[side];
			return;
		}
		const note = change.note,
			value = change[side];
		const { notes, sources } = this.score;
		const index = notes.indexOf(note);
		if (!this.saved.has(note)) this.saved.set(note, index < 0 ? null : { ...note });
		if (equal(this.saved.get(note)!, value)) this.saved.delete(note);
		if (!value) {
			notes.splice(index, 1);
		} else {
			const reorder = index < 0 || note.start !== value.start;
			Object.assign(note, value);
			if (index < 0) notes.push(note);
			if (reorder) {
				// Restoring a chord must also restore its original drawing order.
				notes.sort((a, b) => a.start - b.start || sources.get(a)!.order - sources.get(b)!.order);
			}
		}
		const end = this.score.pedals.reduce((t, p) => Math.max(t, p.end), this.duration);
		this.score.duration = notes.reduce((t, n) => Math.max(t, n.release), end);
	}

	private commit(change: Change) {
		this.undoStack.push(change);
		this.redoStack = [];
		this.apply(change, 'after');
	}

	split(point?: SplitPoint, previous?: SplitPoint) {
		const before = this.score.divider;
		const after = updateDivider(before, previous, point);
		if (!sameDivider(before, after)) this.commit({ before, after });
	}

	change(note: Note, after: Note | null) {
		if (equal(note, after) || !this.score.notes.includes(note)) return;
		this.commit({ note, before: { ...note }, after });
	}

	private setPedals(after: Pedal[]) {
		const before = this.score.pedals;
		after.sort((a, b) => a.start - b.start || a.channel - b.channel);
		if (!samePedals(before, after)) this.commit({ pedals: true, before, after });
	}

	addPedal(time: number) {
		const { clock, pedals, sources } = this.score;
		const tick = Math.max(0, clock.tick(time));
		const start = clock.seconds(tick);
		let duration = 0.5,
			distance = Infinity,
			limit = Infinity;
		for (const span of sustainSpans(pedals)) {
			if (span.start <= start && start < span.end) return;
			if (span.start > start) limit = Math.min(limit, span.start);
			const gap = Math.max(span.start - start, start - span.end);
			if (gap < distance) {
				distance = gap;
				duration = span.end - span.start;
			}
		}
		const end = Math.min(limit, clock.seconds(Math.max(tick + 1, clock.tick(start + duration))));
		const channels = new Set(Array.from(sources.values(), (source) => source.channel));
		this.setPedals([...pedals, ...Array.from(channels, (channel) => ({ channel, start, end }))]);
	}

	resizePedal(span: PedalSpan, edge: Edge, seconds: number): PedalSpan {
		const { clock, pedals } = this.score;
		let min = edge === 'start' ? 0 : clock.tick(span.start) + 1;
		let max = edge === 'start' ? clock.tick(span.end) - 1 : Infinity;
		for (const pedal of pedals) {
			if (edge === 'start' && pedal.end <= span.start) min = Math.max(min, clock.tick(pedal.end));
			if (edge === 'end' && pedal.start >= span.end) max = Math.min(max, clock.tick(pedal.start));
		}
		return { ...span, [edge]: clock.seconds(Math.max(min, Math.min(max, clock.tick(seconds)))) };
	}

	changePedal(span: PedalSpan, next: PedalSpan | null) {
		// A single visible rectangle can contain several overlapping channels.
		// Move its outside edges, clipping internal intervals only when necessary.
		this.setPedals(
			this.score.pedals.flatMap((pedal) => {
				if (pedal.end <= span.start || pedal.start >= span.end) return [pedal];
				if (!next) return [];
				const start = pedal.start === span.start ? next.start : Math.max(pedal.start, next.start);
				const end = pedal.end === span.end ? next.end : Math.min(pedal.end, next.end);
				return end > start ? [{ ...pedal, start, end }] : [];
			})
		);
	}

	private release(channel: number, end: number) {
		const pedal = this.score.pedals.find(
			(p) => p.channel === channel && p.start <= end && end < p.end
		);
		return pedal?.end ?? end;
	}

	add(pitch: number, time: number, nearest?: Note) {
		const { clock, sources, notes } = this.score;
		// If all notes were deleted, use the first original piano track.
		const source = nearest ? sources.get(nearest) : sources.values().next().value;
		const { channel, track } = source ?? { channel: 0, track: 0 };
		const tick = Math.max(0, clock.tick(time));
		const start = clock.seconds(tick);
		const duration = nearest ? nearest.end - nearest.start : 0.5;
		let endTick = Math.max(tick + 1, clock.tick(start + duration));
		for (const other of notes) {
			if (other.pitch !== pitch || sources.get(other)!.channel !== channel || other.end <= start)
				continue;
			if (other.start <= start) return;
			endTick = Math.min(endTick, clock.tick(other.start));
			break;
		}
		const end = clock.seconds(endTick);
		const note = {
			pitch,
			start,
			end,
			velocity: nearest?.velocity ?? 80,
			release: this.release(channel, end)
		};
		sources.set(note, { channel, track, order: sources.size });
		this.commit({ note, before: null, after: { ...note } });
		return note;
	}

	undo() {
		const change = this.undoStack.pop();
		if (!change) return;
		this.apply(change, 'before');
		this.redoStack.push(change);
	}

	redo() {
		const change = this.redoStack.pop();
		if (!change) return;
		this.apply(change, 'after');
		this.undoStack.push(change);
	}

	resize(note: Note, edge: Edge, seconds: number): Note {
		const { clock, sources, notes } = this.score;
		const { channel } = sources.get(note)!;
		let min = edge === 'start' ? 0 : clock.tick(note.start) + 1;
		let max = edge === 'start' ? clock.tick(note.end) - 1 : Infinity;
		// MIDI note-off events identify a channel and pitch, not a particular
		// voice. Don't cross the neighbouring strike of the same key.
		for (const other of notes) {
			if (other === note || other.pitch !== note.pitch || sources.get(other)!.channel !== channel)
				continue;
			if (edge === 'start' && other.end <= note.start) min = Math.max(min, clock.tick(other.end));
			if (edge === 'end' && other.start >= note.end) max = Math.min(max, clock.tick(other.start));
		}
		const tick = Math.max(min, Math.min(max, clock.tick(seconds)));
		if (tick === clock.tick(note[edge])) return note;
		const time = clock.seconds(tick);
		if (edge === 'start') return { ...note, start: time };
		return { ...note, end: time, release: this.release(channel, time) };
	}

	exportMidi(handNames = ['Main gauche', 'Main droite']) {
		const { data, clock, sources, notes, bytes } = this.score;
		if (!this.undoStack.length) return new Uint8Array(bytes);
		const sustain = pedalExport(this.score, this.originalPedals);
		if (this.score.divider.length > 1 || data.tracks[0].some(isDividerEvent))
			return exportHands(this.score, sustain, handNames);
		const present = new Set(notes);
		const events = new Map<MidiEvent, Note | null>();
		const additions = data.tracks.map(() => ({
			attacks: [] as MidiEvent[],
			releases: [] as MidiEvent[]
		}));
		for (const [note, { on, off, channel, track }] of sources) {
			const value = present.has(note) ? note : null;
			if (on) {
				events.set(on, value);
				if (off) events.set(off, value);
			} else if (value) {
				additions[track].attacks.push({
					type: 'noteOn',
					channel,
					noteNumber: note.pitch,
					velocity: note.velocity,
					deltaTime: clock.tick(note.start)
				});
				additions[track].releases.push({
					type: 'noteOff',
					channel,
					noteNumber: note.pitch,
					velocity: 0,
					deltaTime: clock.tick(note.end)
				});
			}
		}
		// Preserve every other event at its absolute tick in its original track.
		const tracks = data.tracks.map((track, index) => {
			// Stable sorting puts added releases before existing attacks on the
			// same tick, and added attacks after any existing releases.
			const updated = [...sustain.tracks[index].up, ...additions[index].releases];
			let tick = 0;
			for (const event of track) {
				tick += event.deltaTime;
				const note = events.get(event);
				if (note === null || event.type === 'endOfTrack' || sustain.replaces(event, tick)) continue;
				if (note && event.type === 'noteOn' && event.velocity > 0) {
					updated.push({ ...event, velocity: note.velocity, deltaTime: clock.tick(note.start) });
					if (!sources.get(note)!.off) {
						updated.push({
							type: 'noteOff',
							channel: event.channel,
							noteNumber: note.pitch,
							velocity: 0,
							deltaTime: clock.tick(note.end)
						});
					}
				} else {
					updated.push({ ...event, deltaTime: note ? clock.tick(note.end) : tick });
				}
			}
			for (const down of sustain.tracks[index].down) updated.push(down);
			for (const attack of additions[index].attacks) updated.push(attack);
			return finishTrack(updated, tick);
		});
		return new Uint8Array(writeMidi({ header: data.header, tracks }));
	}
}

function finishTrack(events: MidiEvent[], end: number) {
	events.sort((a, b) => a.deltaTime - b.deltaTime);
	events.push({ type: 'endOfTrack', deltaTime: Math.max(end, events.at(-1)?.deltaTime ?? 0) });
	for (let i = events.length - 1; i > 0; i--) events[i].deltaTime -= events[i - 1].deltaTime;
	return events;
}

// Keep untouched CC64 curves, even on a channel with edited presses. At an
// adjoining boundary write releases before presses, including original events.
function pedalExport(score: Score, original: Pedal[]) {
	const { data, pedals, clock, sources } = score;
	const tracks = data.tracks.map(() => ({ up: [] as MidiEvent[], down: [] as MidiEvent[] }));
	const key = (p: Pedal) => [p.channel, p.start, p.end].join('/');
	const previous = new Set(original.map(key));
	const current = new Set(pedals.map(key));
	const removed = original.filter((p) => !current.has(key(p)));
	const added = pedals.filter((p) => !previous.has(key(p)));
	const routing = new Map<number, number>();
	for (const { channel, start, end } of added) {
		let index = routing.get(channel);
		if (index === undefined) {
			index = data.tracks.findIndex((track) =>
				track.some(
					(e) => e.type === 'controller' && e.controllerType === 64 && e.channel === channel
				)
			);
			if (index < 0)
				index = Array.from(sources.values()).find((s) => s.channel === channel)?.track ?? 0;
			routing.set(channel, index);
		}
		const controller = { type: 'controller', controllerType: 64, channel } as const;
		tracks[index].down.push({ ...controller, value: 127, deltaTime: clock.tick(start) });
		tracks[index].up.push({ ...controller, value: 0, deltaTime: clock.tick(end) });
	}
	function replaces(event: MidiEvent, tick: number) {
		if (event.type !== 'controller' || event.controllerType !== 64) return false;
		const time = clock.seconds(tick);
		if (
			removed.some(
				(p) =>
					p.channel === event.channel &&
					(event.value >= 64 ? time >= p.start && time < p.end : time === p.end)
			)
		)
			return true;
		// An intermediate half-pedal value must not release a new press.
		return added.some((p) => p.channel === event.channel && time > p.start && time < p.end);
	}
	return { tracks, replaces };
}

function exportHands(
	{ data, clock, notes, sources, divider }: Score,
	sustain: ReturnType<typeof pedalExport>,
	handNames: string[]
) {
	const conductor: MidiEvent[] = [
		dividerEvent(divider),
		...sustain.tracks.flatMap((track) => track.up)
	];
	const left: MidiEvent[] = [{ type: 'trackName', text: handNames[0], deltaTime: 0 }];
	const right: MidiEvent[] = [{ type: 'trackName', text: handNames[1], deltaTime: 0 }];
	let end = 0;
	// Keep the tempo map and channel events (including the pedal) at their
	// original absolute ticks. A shared channel only needs each event once.
	for (const [index, track] of data.tracks.entries()) {
		let tick = 0;
		for (const event of track) {
			tick += event.deltaTime;
			if (
				event.type === 'noteOn' ||
				event.type === 'noteOff' ||
				event.type === 'endOfTrack' ||
				(index && event.type === 'trackName') ||
				isDividerEvent(event) ||
				sustain.replaces(event, tick)
			)
				continue;
			conductor.push({ ...event, deltaTime: tick });
		}
		end = Math.max(end, tick);
	}
	for (const track of sustain.tracks) for (const down of track.down) conductor.push(down);
	for (const note of notes) {
		const track = isLeft(divider, note.pitch, note.start) ? left : right;
		const { channel, off } = sources.get(note)!;
		const noteNumber = note.pitch;
		track.push(
			{
				type: 'noteOn',
				channel,
				noteNumber,
				velocity: note.velocity,
				deltaTime: clock.tick(note.start)
			},
			{
				type: 'noteOff',
				channel,
				noteNumber,
				velocity: off?.velocity ?? 0,
				deltaTime: clock.tick(note.end)
			}
		);
	}
	const tracks = [conductor, left, right].map((track) => finishTrack(track, end));
	return new Uint8Array(
		writeMidi({ header: { ...data.header, format: 1, numTracks: tracks.length }, tracks })
	);
}
