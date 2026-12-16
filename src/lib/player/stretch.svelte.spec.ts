import { expect, it } from 'vitest';
import { createStretch } from './stretch';

it('keeps A4 at 440 Hz while doubling the duration and respecting the requested offset', async () => {
	const rate = 44100;
	const context = new OfflineAudioContext(2, 2 * rate, rate);
	const original = context.createBuffer(1, rate, rate);
	const data = original.getChannelData(0);
	for (let i = rate * 0.4; i < rate * 0.9; i++) data[i] = Math.sin((2 * Math.PI * 440 * i) / rate);
	const stretch = await createStretch(context, original);
	// The sound should be audible from 0.6 to 1.6 seconds.
	await stretch.play(context.destination, 0.2, 0.2, 0.5);
	const rendered = (await context.startRendering()).getChannelData(0);
	let crossings = 0;
	for (let i = rate * 0.8; i < rate * 1.3; i++)
		if (rendered[i] > 0 && rendered[i - 1] <= 0) crossings++;
	expect(crossings).toBeGreaterThanOrEqual(218);
	expect(crossings).toBeLessThanOrEqual(222);
	expect(rendered.findIndex((v) => Math.abs(v) > 0.1) / rate).toBeCloseTo(0.6, 1);
	expect(rendered.findLastIndex((v) => Math.abs(v) > 0.1) / rate).toBeCloseTo(1.6, 1);
});

it.each([0.05, 3])('plays the original at rate %s with a stable pitch', async (speed) => {
	const rate = 44100;
	const context = new OfflineAudioContext(2, rate, rate);
	const original = context.createBuffer(1, 4 * rate, rate);
	const data = original.getChannelData(0);
	for (let i = 0; i < data.length; i++) data[i] = Math.sin((2 * Math.PI * 440 * i) / rate);
	const stretch = await createStretch(context, original);
	await stretch.play(context.destination, 0.2, 0.4, speed);
	const rendered = (await context.startRendering()).getChannelData(0);
	let crossings = 0;
	for (let i = rate * 0.4; i < rate * 0.9; i++)
		if (rendered[i] > 0 && rendered[i - 1] <= 0) crossings++;
	expect(crossings).toBeGreaterThanOrEqual(215);
	expect(crossings).toBeLessThanOrEqual(225);
});
