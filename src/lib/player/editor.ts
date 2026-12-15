import { writeMidi, type MidiEvent } from 'midi-file';
import type { Note, Score } from './score';

export type Edge = 'start' | 'end';
type Change = { note: Note; before: Note; after: Note | null };

function equal(a: Note | null, b: Note | null) {
	return (
		a === b || (!!a && !!b && a.start === b.start && a.end === b.end && a.velocity === b.velocity)
	);
}

// Notes keep their identity throughout editing, including after deletion and undo.
// Only the two values of the affected note are needed per history entry.
export class MidiEditor {
	private undoStack: Change[] = [];
	private redoStack: Change[] = [];
	private saved = new Map<Note, Note | null>();
	private readonly duration: number;

	constructor(readonly score: Score) {
		this.duration = score.duration;
	}

	get status() {
		return {
			dirty: this.saved.size > 0,
			undo: this.undoStack.length > 0,
			redo: this.redoStack.length > 0,
			count: this.score.notes.length,
			duration: this.score.duration
		};
	}

	markSaved() {
		this.saved.clear();
	}

	private apply(note: Note, value: Note | null) {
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
		this.score.duration = notes.reduce((end, n) => Math.max(end, n.release), this.duration);
	}

	change(note: Note, after: Note | null) {
		if (equal(note, after) || !this.score.notes.includes(note)) return;
		this.undoStack.push({ note, before: { ...note }, after });
		this.redoStack = [];
		this.apply(note, after);
	}

	undo() {
		const change = this.undoStack.pop();
		if (!change) return;
		this.apply(change.note, change.before);
		this.redoStack.push(change);
	}

	redo() {
		const change = this.redoStack.pop();
		if (!change) return;
		this.apply(change.note, change.after);
		this.undoStack.push(change);
	}

	resize(note: Note, edge: Edge, seconds: number): Note {
		const { clock, sources, notes, pedals } = this.score;
		const { channel } = sources.get(note)!.on;
		let min = edge === 'start' ? 0 : clock.tick(note.start) + 1;
		let max = edge === 'start' ? clock.tick(note.end) - 1 : Infinity;
		// MIDI note-off events identify a channel and pitch, not a particular
		// voice. Don't cross the neighbouring strike of the same key.
		for (const other of notes) {
			if (
				other === note ||
				other.pitch !== note.pitch ||
				sources.get(other)!.on.channel !== channel
			)
				continue;
			if (edge === 'start' && other.end <= note.start) min = Math.max(min, clock.tick(other.end));
			if (edge === 'end' && other.start >= note.end) max = Math.min(max, clock.tick(other.start));
		}
		const tick = Math.max(min, Math.min(max, clock.tick(seconds)));
		if (tick === clock.tick(note[edge])) return note;
		const time = clock.seconds(tick);
		if (edge === 'start') return { ...note, start: time };
		const pedal = pedals.find((p) => p.channel === channel && p.start <= time && time < p.end);
		return { ...note, end: time, release: pedal?.end ?? time };
	}

	exportMidi() {
		const { data, clock, sources, notes, bytes } = this.score;
		if (!this.undoStack.length) return new Uint8Array(bytes);
		const present = new Set(notes);
		const events = new Map<MidiEvent, Note | null>();
		for (const [note, { on, off }] of sources) {
			const value = present.has(note) ? note : null;
			events.set(on, value);
			if (off) events.set(off, value);
		}
		// Preserve every other event at its absolute tick in its original track.
		const tracks = data.tracks.map((track) => {
			const updated: MidiEvent[] = [];
			let tick = 0;
			for (const event of track) {
				tick += event.deltaTime;
				const note = events.get(event);
				if (note === null || event.type === 'endOfTrack') continue;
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
			updated.sort((a, b) => a.deltaTime - b.deltaTime);
			updated.push({
				type: 'endOfTrack',
				deltaTime: Math.max(tick, updated.at(-1)?.deltaTime ?? 0)
			});
			for (let i = updated.length - 1; i > 0; i--) updated[i].deltaTime -= updated[i - 1].deltaTime;
			return updated;
		});
		return new Uint8Array(writeMidi({ header: data.header, tracks }));
	}
}
