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
