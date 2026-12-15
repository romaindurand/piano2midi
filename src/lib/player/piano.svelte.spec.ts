import { expect, it } from 'vitest';
import { loadPiano, soundNote } from './piano';

it('renders stereo piano with the six velocity layers in the supplied Roland soundfont', async () => {
	const context = new OfflineAudioContext(2, 44100, 44100);
	const piano = await loadPiano(context);
	expect(piano.map((layer) => layer.high)).toEqual([50, 63, 77, 89, 99, 127]);
	for (const layer of piano) {
		expect(layer.regions).toHaveLength(12);
		expect(layer.regions.every((r) => r.buffer.numberOfChannels === 2)).toBe(true);
	}
	soundNote(context.destination, piano, { pitch: 60, velocity: 85, start: 0, end: 0.6 }, 0.6, 0);
	const rendered = await context.startRendering();
	const left = rendered.getChannelData(0);
	const right = rendered.getChannelData(1);
	expect(left.some((v) => Math.abs(v) > 0.02)).toBe(true);
	expect(right.some((v) => Math.abs(v) > 0.02)).toBe(true);
	expect(left.some((v, i) => Math.abs(v - right[i]) > 0.001)).toBe(true);
});

it('delays the attack and pedal release at half speed without detuning the piano', async () => {
	const context = new OfflineAudioContext(2, 44100, 44100);
	// Use a short release so the sample cannot end before its envelope does.
	const piano = (await loadPiano(context)).map((layer) => ({ ...layer, releaseSeconds: 0.1 }));
	const note = { pitch: 60, velocity: 85, start: 0.2, end: 0.25 };
	const normal = soundNote(context.destination, piano, note, 0.35, 0)!;
	const slow = soundNote(context.destination, piano, note, 0.35, 0, 0.5)!;
	expect(slow.node.playbackRate.value).toBe(normal.node.playbackRate.value);
	expect(slow.finish - normal.finish).toBeCloseTo(0.35);
	normal.node.stop();
	const samples = (await context.startRendering()).getChannelData(0);
	expect(samples.findIndex((v) => Math.abs(v) > 0.001) / context.sampleRate).toBeCloseTo(0.4, 1);
});
