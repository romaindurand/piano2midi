import { expect, it } from 'vitest';
import { parseMidi } from 'midi-file';
import { encodeMidi } from '../transcription/midi';
import { MidiEditor } from './editor';
import { boundary, initialDivider, isLeft } from './hands';
import { readScore } from './score';

function piece() {
	return new MidiEditor(
		readScore(
			encodeMidi([
				{ pitch: 60, start: 0, end: 0.9, velocity: 62 },
				{ pitch: 60, start: 1, end: 1.4, velocity: 82 },
				{ pitch: 61, start: 1, end: 1.4, velocity: 65 },
				{ pitch: -64, start: 1.1, end: 1.8, velocity: 0 },
				{ pitch: 59, start: 3, end: 3.5, velocity: 72 }
			])
		)
	);
}

it('interpolates in keyboard space, with one boundary per time and a vertical continuation', () => {
	const editor = piece();
	expect(isLeft(initialDivider, 59, 0)).toBe(true);
	expect(isLeft(initialDivider, 60, 0)).toBe(false);
	editor.split({ time: 2, x: -2 });
	editor.split({ time: 1, x: 2 });
	editor.split({ time: 1, x: 1.5 });
	const { divider } = editor.score;
	expect(divider).toHaveLength(3);
	expect(boundary(divider, 0.5)).toBe(0.75);
	expect(boundary(divider, 1.5)).toBe(-0.25);
	expect(boundary(divider, 20)).toBe(-2);
});

it('exports both edges by the hand at onset, retains the pedal and reloads the editable line', () => {
	const editor = piece();
	editor.split({ time: 1, x: 0.75 });
	editor.split({ time: 2, x: -2 });
	const bytes = editor.exportMidi();
	const { header, tracks } = parseMidi(bytes);
	expect(header).toMatchObject({ format: 1, numTracks: 3 });
	expect(tracks[0].filter((e) => e.type === 'controller')).toHaveLength(2);
	expect(tracks[1][0]).toMatchObject({ type: 'trackName', text: 'Main gauche' });
	expect(tracks[2][0]).toMatchObject({ type: 'trackName', text: 'Main droite' });
	expect(tracks[1].slice(1, -1)).toMatchObject([
		{ type: 'noteOn', noteNumber: 60, velocity: 82, deltaTime: 1000 },
		{ type: 'noteOff', noteNumber: 60, deltaTime: 400 }
	]);
	const reopened = readScore(bytes);
	expect(reopened.notes).toEqual(editor.score.notes);
	expect(reopened.divider).toEqual(editor.score.divider);
	const another = new MidiEditor(reopened);
	another.split({ time: 3, x: 0 });
	const saved = readScore(another.exportMidi());
	expect(saved.data.tracks[0].filter((e) => e.type === 'sequencerSpecific')).toHaveLength(1);
	expect(saved.divider).toEqual(another.score.divider);
	expect(saved.sources.get(saved.notes.at(-1)!)?.track).toBe(1);
});

it('shares undo, redo and saved status with note edits, reverting to the original MIDI if undone', () => {
	const editor = piece();
	editor.split({ time: 1, x: 1 });
	expect(editor.status.dirty).toBe(true);
	editor.markSaved();
	const note = editor.score.notes[0];
	editor.change(note, { ...note, velocity: 100 });
	editor.undo();
	expect(editor.status.dirty).toBe(false);
	editor.undo();
	expect(editor.status.dirty).toBe(true);
	expect(editor.exportMidi()).toEqual(editor.score.bytes);
	editor.redo();
	expect(editor.status.dirty).toBe(false);
	editor.redo();
	expect(readScore(editor.exportMidi()).notes[0].velocity).toBe(100);
});

it('allows moving and deleting points after reopening without restoring stale metadata', () => {
	const editor = piece();
	editor.split({ time: 1, x: 2 });
	const reopened = new MidiEditor(readScore(editor.exportMidi()));
	const [origin, point] = reopened.score.divider;
	reopened.split(undefined, origin);
	expect(reopened.status.dirty).toBe(false);
	const moved = { time: 2, x: -1 };
	reopened.split(moved, point);
	expect(reopened.score.divider).toEqual([origin, moved]);
	reopened.split(undefined, moved);
	const saved = readScore(reopened.exportMidi());
	expect(saved.divider).toEqual(initialDivider);
	expect(saved.sources.get(saved.notes.at(-1)!)?.track).toBe(1);
	reopened.undo();
	expect(reopened.score.divider).toEqual([origin, moved]);
	reopened.undo();
	expect(reopened.status.dirty).toBe(false);
});
