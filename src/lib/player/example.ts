import { encodeMidi } from '../transcription/midi';
import type { PerformanceEvent } from '../transcription/decode';
import { readScore, type Score } from './score';

// A short study in broken chords, playable without downloading a MIDI file.
export function example(): Score {
	const notes: PerformanceEvent[] = [];
	const chords = [
		[41, 48, 57, 65, 69, 72, 76],
		[36, 43, 52, 64, 67, 72, 79],
		[45, 52, 57, 64, 69, 72, 76],
		[43, 50, 59, 62, 67, 71, 74],
		[38, 45, 53, 65, 69, 74, 77],
		[33, 40, 52, 64, 69, 72, 76],
		[41, 48, 57, 60, 65, 69, 72],
		[43, 50, 55, 62, 67, 71, 74]
	];
	const beat = 0.625;
	function add(pitch: number, at: number, length: number, velocity: number) {
		const start = 0.25 + at * beat;
		const end = start + length * beat;
		notes.push({ pitch, start, end, velocity });
	}
	chords.forEach((chord, i) => {
		const bar = i * 4;
		// Lift the sustain pedal just before the harmony changes.
		add(-64, bar + 0.1, 3.65, 127);
		add(chord[0], bar, 2.85, 87);
		add(chord[1], bar + 1, 1.35, 76);
		add(chord[2], bar + 2, 1.8, 73);
		const pattern = i % 2 ? [6, 5, 4, 3, 4, 5, 4, 3] : [3, 4, 5, 6, 5, 4, 3, 5];
		pattern.forEach((index, j) =>
			add(chord[index], bar + j / 2, j % 4 === 0 ? 0.9 : 0.47, j % 2 ? 78 : 94)
		);
	});
	[36, 48, 55, 64, 67, 72].forEach((pitch, i) => add(pitch, 32 + i * 0.05, 3, 76));
	const score = readScore(encodeMidi(notes));
	score.duration = 23;
	return score;
}
