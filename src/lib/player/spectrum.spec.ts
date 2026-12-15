import { expect, it } from 'vitest';
import { sampleRate } from '../audio';
import { keyCenter } from './hands';
import {
	columns,
	createAnalyzer,
	firstEdge,
	frequencyAt,
	padding,
	pianoSpan,
	rows,
	tileSeconds
} from './spectrum';

const column = (pitch: number) => ((keyCenter(pitch) - firstEdge) * columns) / pianoSpan - 0.5;

it('maps the piano range to the actual white and black key centers', () => {
	for (let pitch = 21; pitch <= 108; pitch++) {
		expect(frequencyAt(column(pitch))).toBeCloseTo(440 * 2 ** ((pitch - 69) / 12), 5);
	}
	expect(column(65) - column(64)).toBeCloseTo(2 * (column(61) - column(60)));
});

it('locates real tones in time and pitch, with a consistent scale for quieter attacks and silence', () => {
	const samples = new Float32Array(tileSeconds * sampleRate + 2 * padding);
	function tone(start: number, end: number, hz: number, volume: number) {
		for (let i = Math.round(start * sampleRate); i < Math.round(end * sampleRate); i++) {
			samples[i + padding] += volume * Math.sin((2 * Math.PI * hz * i) / sampleRate);
		}
	}
	tone(0, 1.3, 55, 0.25);
	tone(1.5, 2, 440, 0.25);
	tone(2.2, 2.7, 440, 0.025);
	tone(3, 3.5, 1108.73, 0.25);
	const intensity = createAnalyzer()(samples, 1);
	function peak(time: number) {
		const offset = (rows - 1 - Math.floor((time * rows) / tileSeconds)) * columns;
		const frame = intensity.subarray(offset, offset + columns);
		const max = Math.max(...frame);
		return { x: frame.indexOf(max), max };
	}
	for (const [time, pitch] of [
		[0.7, 33],
		[1.75, 69],
		[2.5, 69],
		[3.25, 85]
	]) {
		expect(Math.abs(peak(time).x - column(pitch))).toBeLessThan(1.1);
	}
	expect(peak(1.75).max).toBeGreaterThan(peak(2.5).max);
	expect(peak(3.95).max).toBe(0);
});
