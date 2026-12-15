import { describe, expect, it } from 'vitest';
import { writeMidi, type MidiEvent } from 'midi-file';
import { readScore } from './score';
import { encodeMidi } from '../transcription/midi';

function readTracks(...tracks: MidiEvent[][]) {
	return readScore(
		new Uint8Array(
			writeMidi({
				header: { format: 1, numTracks: tracks.length, ticksPerBeat: 480 },
				tracks
			})
		)
	);
}

describe('MIDI piano roll', () => {
	it('applies tempo changes from the conductor track across all parts', () => {
		const { notes, duration } = readTracks(
			[{ type: 'setTempo', microsecondsPerBeat: 1000000, deltaTime: 480 }],
			[
				{ type: 'noteOn', channel: 0, noteNumber: 60, velocity: 85, deltaTime: 240 },
				{ type: 'noteOff', channel: 0, noteNumber: 60, velocity: 0, deltaTime: 720 }
			],
			[
				{ type: 'noteOn', channel: 1, noteNumber: 60, velocity: 45, deltaTime: 480 },
				{ type: 'noteOn', channel: 1, noteNumber: 60, velocity: 0, deltaTime: 240 }
			]
		);
		expect(notes.map((n) => [n.start, n.end, n.velocity])).toEqual([
			[0.25, 1.5, 85],
			[0.5, 1, 45]
		]);
		expect(duration).toBe(1.5);
	});

	it('lets the pedal sustain sound after the key is released', () => {
		const { notes } = readScore(
			encodeMidi([
				{ pitch: 64, velocity: 80, start: 0.1, end: 0.5 },
				{ pitch: -64, velocity: 127, start: 0.3, end: 1.75 },
				{ pitch: 64, velocity: 65, start: 0.8, end: 1.2 }
			])
		);
		expect(notes.map((n) => [n.start, n.end, n.release])).toEqual([
			[0.1, 0.5, expect.closeTo(1.75, 6)],
			[0.8, expect.closeTo(1.2, 6), expect.closeTo(1.75, 6)]
		]);
	});
	it('rejects invalid files and scores without any notes', () => {
		expect(() => readScore(new Uint8Array([0, 1, 2]))).toThrow(/illisible/);
		expect(() => readScore(encodeMidi([]))).toThrow(/aucune note/);
	});
});
