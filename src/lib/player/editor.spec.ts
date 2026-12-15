import { describe, expect, it } from 'vitest';
import { parseMidi, writeMidi } from 'midi-file';
import { MidiEditor } from './editor';
import { example } from './example';
import { readScore } from './score';
import { encodeMidi } from '../transcription/midi';

function repeatedNotes() {
	return new MidiEditor(
		readScore(
			encodeMidi([
				{ pitch: 60, start: 0.1, end: 0.5, velocity: 85 },
				{ pitch: 60, start: 1, end: 1.75, velocity: 90 }
			])
		)
	);
}

describe('MIDI editing', () => {
	it('restores a deleted chord member at the same position in the score', () => {
		const editor = new MidiEditor(example());
		const chord = editor.score.notes.slice(0, 2);
		expect(chord[0].start).toBe(chord[1].start);
		editor.change(chord[0], null);
		editor.undo();
		expect(editor.score.notes.slice(0, 2)).toEqual(chord);
	});

	it('keeps the saved state across undo, redo, deletion and a new branch of edits', () => {
		const editor = repeatedNotes();
		const [first, second] = editor.score.notes;
		editor.change(first, { ...first, velocity: 55 });
		expect(editor.status.dirty).toBe(true);
		editor.markSaved();
		editor.undo();
		expect(editor.status.dirty).toBe(true);
		expect(first.velocity).toBe(85);
		editor.redo();
		expect(editor.status.dirty).toBe(false);
		expect(first.velocity).toBe(55);
		editor.change(second, null);
		expect(readScore(editor.exportMidi()).notes).toEqual([first]);
		editor.markSaved();
		editor.undo();
		expect(editor.status).toMatchObject({ dirty: true, count: 2 });
		editor.redo();
		expect(editor.status).toMatchObject({ dirty: false, count: 1 });
		editor.undo();
		editor.change(first, { ...first, velocity: 88 });
		expect(editor.status.redo).toBe(false);
		editor.undo();
		expect(editor.status.dirty).toBe(true);
		editor.change(second, null);
		expect(editor.status.dirty).toBe(false);
	});

	it('prevents reversed notes and overlapping consecutive strikes, and extends the song', () => {
		const editor = repeatedNotes();
		const [first, second] = editor.score.notes;
		expect(editor.resize(first, 'start', -1).start).toBe(0);
		expect(editor.resize(first, 'start', 2).start).toBeCloseTo(0.499, 6);
		expect(editor.resize(first, 'end', 3).end).toBe(1);
		expect(editor.resize(second, 'start', -1).start).toBe(0.5);
		editor.change(second, editor.resize(second, 'end', 4));
		expect(editor.status.duration).toBe(4);
		expect(readScore(editor.exportMidi()).duration).toBe(4);
		editor.undo();
		expect(editor.status.duration).toBe(1.75);
		expect(editor.exportMidi()).toEqual(editor.score.bytes);
	});

	it('round trips a changed note across a tempo change and preserves the conductor, channel, pedal and track', () => {
		const bytes = new Uint8Array(
			writeMidi({
				header: { format: 1, numTracks: 2, ticksPerBeat: 480 },
				tracks: [
					[
						{ type: 'trackName', text: 'Tempo', deltaTime: 0 },
						{ type: 'setTempo', microsecondsPerBeat: 1000000, deltaTime: 480 },
						{ type: 'endOfTrack', deltaTime: 960 }
					],
					[
						{ type: 'noteOn', channel: 2, noteNumber: 60, velocity: 90, deltaTime: 240 },
						{ type: 'noteOff', channel: 2, noteNumber: 60, velocity: 37, deltaTime: 120 },
						{ type: 'controller', controllerType: 64, value: 127, channel: 2, deltaTime: 120 },
						{ type: 'noteOn', channel: 2, noteNumber: 72, velocity: 67, deltaTime: 240 },
						{ type: 'noteOff', channel: 2, noteNumber: 72, velocity: 0, deltaTime: 240 },
						{ type: 'controller', controllerType: 64, value: 0, channel: 2, deltaTime: 480 },
						{ type: 'endOfTrack', deltaTime: 0 }
					]
				]
			})
		);
		const editor = new MidiEditor(readScore(bytes));
		const [note, other] = editor.score.notes;
		editor.change(note, editor.resize(note, 'end', 1.75));
		editor.change(note, editor.resize(note, 'start', 1.25));
		expect(editor.score.notes).toEqual([other, note]);
		expect(note.release).toBe(2.5);
		editor.change(note, { ...note, velocity: 111 });
		editor.change(other, null);
		const result = editor.exportMidi();
		expect(readScore(result).notes).toEqual([note]);
		const { tracks, header } = parseMidi(result);
		expect(header).toEqual(parseMidi(bytes).header);
		expect(tracks[0]).toEqual(parseMidi(bytes).tracks[0]);
		expect(tracks[1]).toMatchObject([
			{ type: 'controller', value: 127, deltaTime: 480 },
			{ type: 'noteOn', channel: 2, velocity: 111, deltaTime: 360 },
			{ type: 'noteOff', channel: 2, velocity: 37, deltaTime: 240 },
			{ type: 'controller', value: 0, deltaTime: 360 },
			{ type: 'endOfTrack', deltaTime: 0 }
		]);
	});
});
