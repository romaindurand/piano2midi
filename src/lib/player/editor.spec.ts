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
	it('can add notes after restoring a draft whose last note was deleted', () => {
		const editor = repeatedNotes();
		for (const note of [...editor.score.notes]) editor.change(note, null);
		const restored = new MidiEditor(readScore(editor.exportMidi(), true));
		restored.add(60, 0);
		expect(readScore(restored.exportMidi()).notes).toHaveLength(1);
	});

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

describe('note insertion', () => {
	it('inherits duration, velocity and MIDI routing, with independent undo and redo', () => {
		const bytes = new Uint8Array(
			writeMidi({
				header: { format: 1, numTracks: 2, ticksPerBeat: 480 },
				tracks: [
					[
						{ type: 'setTempo', microsecondsPerBeat: 1000000, deltaTime: 480 },
						{ type: 'endOfTrack', deltaTime: 960 }
					],
					[
						{ type: 'noteOn', channel: 3, noteNumber: 60, velocity: 72, deltaTime: 0 },
						{ type: 'noteOff', channel: 3, noteNumber: 60, velocity: 0, deltaTime: 240 },
						{ type: 'controller', controllerType: 64, value: 127, channel: 3, deltaTime: 240 },
						{ type: 'controller', controllerType: 64, value: 0, channel: 3, deltaTime: 960 },
						{ type: 'endOfTrack', deltaTime: 0 }
					]
				]
			})
		);
		const editor = new MidiEditor(readScore(bytes));
		const added = editor.add(61, 1, editor.score.notes[0])!;
		expect(added).toEqual({ pitch: 61, start: 1, end: 1.25, release: 2.5, velocity: 72 });
		expect(editor.status).toMatchObject({ dirty: true, count: 2 });
		const output = editor.exportMidi();
		expect(readScore(output).notes[1]).toEqual(added);
		expect(parseMidi(output).tracks[1]).toContainEqual(
			expect.objectContaining({ type: 'noteOn', noteNumber: 61, channel: 3, velocity: 72 })
		);
		editor.change(added, { ...added, velocity: 100 });
		editor.undo();
		editor.undo();
		expect(editor.status).toMatchObject({ dirty: false, count: 1 });
		expect(editor.exportMidi()).toEqual(bytes);
		editor.redo();
		expect(editor.exportMidi()).toEqual(output);
		editor.redo();
		expect(readScore(editor.exportMidi()).notes[1].velocity).toBe(100);
		editor.change(added, null);
		expect(editor.status.dirty).toBe(false);
		expect(readScore(editor.exportMidi()).notes).toHaveLength(1);
	});

	it('preserves the next strike on the same key and writes its release first', () => {
		const editor = repeatedNotes();
		expect(editor.add(60, 0.3, editor.score.notes[0])).toBeUndefined();
		const note = editor.add(60, 0.8, editor.score.notes[1])!;
		expect(note.end).toBe(1);
		const output = editor.exportMidi();
		expect(
			parseMidi(output)
				.tracks[0].filter((e) => e.type === 'noteOn' || e.type === 'noteOff')
				.map((e) => e.type)
		).toEqual(['noteOn', 'noteOff', 'noteOn', 'noteOff', 'noteOn', 'noteOff']);
		expect(readScore(output).notes).toEqual(editor.score.notes);
	});

	it('can rebuild an empty score after deleting every note', () => {
		const editor = repeatedNotes();
		for (const note of [...editor.score.notes]) editor.change(note, null);
		const added = editor.add(63, 3);
		expect(added).toMatchObject({ start: 3, end: 3.5, velocity: 80 });
		expect(readScore(editor.exportMidi()).notes).toEqual([added]);
	});
});

describe('sustain pedal editing', () => {
	it('updates playback, undo, saved status and exports with and without hand separation', () => {
		const editor = repeatedNotes();
		const { score } = editor;
		editor.addPedal(0.25);
		const first = score.pedals[0];
		expect(first).toEqual({ channel: 0, start: 0.25, end: 0.75 });
		expect(score.notes[0].release).toBe(0.75);
		expect(editor.status).toMatchObject({ dirty: true, count: 2, hasPedals: true });
		editor.markSaved();
		editor.changePedal(first, editor.resizePedal(first, 'end', 2));
		expect(score.notes.map((n) => n.release)).toEqual([2, 2]);
		expect(score.duration).toBe(2);
		expect(readScore(editor.exportMidi()).notes).toEqual(score.notes);
		editor.undo();
		expect(editor.status.dirty).toBe(false);
		expect(score.notes.map((n) => n.release)).toEqual([0.75, 1.75]);
		editor.redo();
		const held = score.pedals[0];
		editor.changePedal(held, editor.resizePedal(held, 'start', 0.6));
		expect(score.notes.map((n) => n.release)).toEqual([0.5, 2]);
		editor.split({ time: 1, x: 1 });
		const reopened = readScore(editor.exportMidi());
		expect(reopened.pedals).toEqual(score.pedals);
		expect(reopened.notes).toEqual(score.notes);
		editor.changePedal(score.pedals[0], null);
		expect(score.duration).toBe(1.75);
		expect(readScore(editor.exportMidi()).pedals).toEqual([]);
		editor.undo();
		expect(score.notes[1].release).toBe(2);
		editor.redo();
		expect(score.notes[1].release).toBe(1.75);
	});

	it('inherits the nearest duration, clamps both edges and retains distinct adjoining presses', () => {
		const editor = repeatedNotes();
		editor.addPedal(0.1);
		const first = editor.score.pedals[0];
		editor.changePedal(first, editor.resizePedal(first, 'end', 0.8));
		editor.addPedal(1.2);
		editor.addPedal(0.9);
		editor.addPedal(1);
		const [a, b, c] = editor.score.pedals;
		expect(editor.score.pedals).toHaveLength(3);
		expect(c.end).toBeCloseTo(1.9);
		expect(b.end).toBe(1.2);
		expect(editor.resizePedal(b, 'start', -1).start).toBe(a.end);
		expect(editor.resizePedal(b, 'end', 5).end).toBe(c.start);
		expect(editor.resizePedal(b, 'start', 3).start).toBeCloseTo(1.199);
		expect(editor.resizePedal(b, 'end', 0).end).toBeCloseTo(0.901);
		expect(readScore(editor.exportMidi()).pedals).toEqual(editor.score.pedals);
	});

	it('edits a merged span across channels and preserves other controllers and tempo changes', () => {
		const score = readScore(
			new Uint8Array(
				writeMidi({
					header: { format: 1, numTracks: 3, ticksPerBeat: 500 },
					tracks: [
						[{ type: 'setTempo', microsecondsPerBeat: 1000000, deltaTime: 500 }],
						...[1, 2].map((channel) => [
							{
								type: 'noteOn' as const,
								channel,
								noteNumber: 60 + channel,
								velocity: 80,
								deltaTime: 0
							},
							{
								type: 'controller' as const,
								channel,
								controllerType: 64,
								value: 100,
								deltaTime: channel * 100
							},
							{ type: 'controller' as const, channel, controllerType: 67, value: 70, deltaTime: 0 },
							{
								type: 'noteOff' as const,
								channel,
								noteNumber: 60 + channel,
								velocity: 0,
								deltaTime: 500 - channel * 100
							},
							{
								type: 'controller' as const,
								channel,
								controllerType: 64,
								value: 0,
								deltaTime: channel * 250
							}
						])
					]
				})
			)
		);
		const editor = new MidiEditor(score);
		const span = { start: 0.1, end: 1.5 };
		editor.changePedal(span, editor.resizePedal(span, 'end', 1.25));
		expect(score.notes.map((n) => n.release)).toEqual([1, 1.25]);
		editor.changePedal({ start: 0.1, end: 1.25 }, null);
		expect(score.notes.map((n) => n.release)).toEqual([0.5, 0.5]);
		expect(readScore(editor.exportMidi()).pedals).toEqual([]);
		editor.addPedal(0.5);
		const reopened = readScore(editor.exportMidi());
		expect(reopened.pedals).toEqual([
			{ start: 0.5, end: 1, channel: 1 },
			{ start: 0.5, end: 1, channel: 2 }
		]);
		expect(reopened.notes.map((n) => n.release)).toEqual([1, 1]);
		expect(
			reopened.data.tracks.flat().filter((e) => e.type === 'controller' && e.controllerType === 67)
		).toHaveLength(2);
	});
});

it('preserves the unedited pedal curve next to a resized press and releases before re-pressing', () => {
	const cc = (value: number, deltaTime: number) => ({
		type: 'controller' as const,
		channel: 0,
		controllerType: 64,
		value,
		deltaTime
	});
	const score = readScore(
		new Uint8Array(
			writeMidi({
				header: { format: 0, numTracks: 1, ticksPerBeat: 500 },
				tracks: [
					[
						{ type: 'noteOn', channel: 0, noteNumber: 60, velocity: 85, deltaTime: 0 },
						cc(110, 100),
						cc(99, 100),
						cc(20, 100),
						{ type: 'noteOff', channel: 0, noteNumber: 60, velocity: 0, deltaTime: 100 },
						cc(90, 100),
						cc(78, 100),
						cc(15, 100)
					]
				]
			})
		)
	);
	const editor = new MidiEditor(score);
	const second = score.pedals[1];
	editor.changePedal(second, editor.resizePedal(second, 'start', 0.15));
	const reopened = readScore(editor.exportMidi());
	expect(reopened.pedals).toEqual(score.pedals);
	expect(
		reopened.data.tracks[0].filter((e) => e.type === 'controller').map((e) => e.value)
	).toEqual([110, 99, 20, 127, 0]);
});
