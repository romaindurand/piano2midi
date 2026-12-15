import { expect, it, vi } from 'vitest';
import { userEvent } from 'vitest/browser';
import { example } from './example';
import { loadPiano, pressKey, soundNote } from './piano';
import { Playback } from './playback';

it('releases a preview after the MIDI duration regardless of mouseup or sustain', async () => {
	// Chromium requires a real user gesture before resuming the audio context.
	const button = document.createElement('button');
	document.body.append(button);
	const player = new Playback(example(), loadPiano(), 1);
	const attacks = vi.spyOn(AudioBufferSourceNode.prototype, 'start');
	const fades = vi.spyOn(AudioParam.prototype, 'setTargetAtTime');
	try {
		await userEvent.click(button);
		const note = { pitch: 60, velocity: 72, start: 8, end: 8.75, release: 10 };
		const preview = player.audition(note);
		player.releaseKey();
		await preview;
		expect(fades).toHaveBeenCalledOnce();
		expect(fades.mock.calls[0][1] - attacks.mock.calls[0][0]!).toBeCloseTo(0.75);
	} finally {
		button.remove();
		attacks.mockRestore();
		fades.mockRestore();
		player.dispose();
	}
});

it('lets a fast glissando key sound and then fade out after immediate release', async () => {
	const context = new OfflineAudioContext(2, 44100, 44100);
	const release = pressKey(context.destination, await loadPiano(), 60, 85, 0);
	release!();
	const samples = (await context.startRendering()).getChannelData(0);
	expect(samples.slice(0, 2646).some((v) => Math.abs(v) > 0.02)).toBe(true);
	expect(samples.slice(22050).every((v) => v === 0)).toBe(true);
});

it('renders stereo piano with the six velocity layers in the supplied Roland soundfont', async () => {
	const context = new OfflineAudioContext(2, 44100, 44100);
	const piano = await loadPiano();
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
	const piano = (await loadPiano()).map((layer) => ({ ...layer, releaseSeconds: 0.1 }));
	const note = { pitch: 60, velocity: 85, start: 0.2, end: 0.25 };
	const normal = soundNote(context.destination, piano, note, 0.35, 0)!;
	const slow = soundNote(context.destination, piano, note, 0.35, 0, 0.5)!;
	expect(slow.node.playbackRate.value).toBe(normal.node.playbackRate.value);
	expect(slow.finish - normal.finish).toBeCloseTo(0.35);
	normal.node.stop();
	const samples = (await context.startRendering()).getChannelData(0);
	expect(samples.findIndex((v) => Math.abs(v) > 0.001) / context.sampleRate).toBeCloseTo(0.4, 1);
});
