import { describe, expect, it } from 'vitest';
import { parseMidi } from 'midi-file';
import { decode, endpointFeatures, performanceBuilder, tracks } from './decode';
import { hop, rate } from './features';
import { encodeMidi } from './midi';

describe('Transkun', () => {
	it('chooses a better pair of consecutive intervals over a single long note', () => {
		const frames = 6;
		const scores = new Float32Array(frames * frames * tracks);
		const set = (track: number, start: number, end: number, score: number) => {
			scores[(end * frames + start) * tracks + track] = score;
		};
		set(41, 0, 5, 7);
		set(41, 0, 2, 4);
		set(41, 2, 5, 4);
		set(85, 1, 1, 2);
		set(0, 0, 4, 10);
		const from = new Int32Array(tracks);
		expect(decode(scores, frames, from)).toEqual([
			{ track: 0, start: 0, end: 4 },
			{ track: 41, start: 0, end: 2 },
			{ track: 41, start: 2, end: 5 },
			{ track: 85, start: 1, end: 1 }
		]);
		from[41] = 2;
		expect(decode(scores, frames, from).filter((e) => e.track === 41)).toEqual([
			{ track: 41, start: 2, end: 5 }
		]);
	});

	it('gathers both endpoints and their product in the order expected by the heads', () => {
		const ctx = new Float32Array(2 * 3 * 256);
		ctx[3 * 256] = 3;
		ctx[5 * 256] = 8;
		const attributes = endpointFeatures([{ track: 1, start: 0, end: 2 }], ctx, 3);
		expect([attributes[0], attributes[256], attributes[512]]).toEqual([3, 8, 24]);
	});

	it('merges a held key over a window boundary and preserves its attack and velocity', () => {
		const take = performanceBuilder(10);
		const velocity = new Float32Array(128);
		velocity[84] = 5;
		take.append([{ track: 41, start: 1, end: 10 }], velocity, new Float32Array(4), 0, 10, 5);
		expect(take.from[41]).toBe(0);
		take.append(
			[{ track: 41, start: 0, end: 8 }],
			new Float32Array(128),
			new Float32Array(4),
			5,
			10,
			5
		);
		expect(take.from[41]).toBe(3);
		expect(take.events()).toEqual([
			{ pitch: 60, velocity: 84, start: hop / rate, end: (13 * hop) / rate }
		]);
	});

	it('preserves timing, repeated notes and both pedal controllers in a readable MIDI file', () => {
		const midi = parseMidi(
			encodeMidi([
				{ pitch: 60, velocity: 90, start: 0, end: 0.2 },
				{ pitch: -64, velocity: 1, start: 0.05, end: 0.51 },
				{ pitch: -67, velocity: 1, start: 0.1, end: 0.35 },
				{ pitch: 60, velocity: 55, start: 0.2, end: 0.5 }
			])
		);
		expect(midi.header.ticksPerBeat).toBe(500);
		let ms = 0;
		const messages = midi.tracks[0]
			.map((e) => {
				ms += e.deltaTime;
				if (e.type === 'controller') return [ms, e.controllerType, e.value];
				if (e.type === 'noteOn' || e.type === 'noteOff') return [ms, e.noteNumber, e.velocity];
			})
			.filter(Boolean);
		expect(messages).toEqual([
			[0, 60, 90],
			[50, 64, 127],
			[100, 67, 127],
			[200, 60, 0],
			[200, 60, 55],
			[350, 67, 0],
			[500, 60, 0],
			[510, 64, 0]
		]);
	});
});
