import { expect, it, vi } from 'vitest';
import { sampleRate } from '../audio';
import { createRoll, type Roll } from './roll';
import { createSpectrogram } from './spectrogram';

it('keeps the original spectrum under editable notes across tiles, seeks, speed and pedal changes', async () => {
	const samples = new Float32Array(sampleRate * 6);
	for (let i = 0; i < samples.length; i++) {
		const t = i / sampleRate;
		if (t > 0.5 && t < 1) samples[i] = Math.sin(2 * Math.PI * 440 * t);
		if (t > 4.5 && t < 5) samples[i] = Math.sin(2 * Math.PI * 349.23 * t);
	}
	const canvas = document.createElement('canvas');
	canvas.style.cssText = 'width:1040px;height:500px';
	document.body.append(canvas);
	const ctx = canvas.getContext('2d')!;
	let position = 0,
		rate = 1;
	const failed = vi.fn();
	const spectrogram = createSpectrogram(samples, () => roll.draw(position, rate), failed, vi.fn());
	const note = { pitch: 69, start: 0.25, end: 1.75, release: 1.75, velocity: 85 };
	const roll: Roll = createRoll(canvas, [note], { getSpectrogram: () => spectrogram });
	const text = vi.spyOn(ctx, 'fillText');
	function red(x: number, y: number) {
		const ratio = ctx.getTransform().a;
		return ctx.getImageData(x * ratio, y * ratio, 1, 1).data[0];
	}
	try {
		roll.edit(true);
		// A4 at 0.75s and F4 at 4.75s. The second tone is in a different tile.
		// The same F4 peak is dimmed at the top and fully lit after scrolling.
		await vi.waitFor(() => expect(red(530, 20)).toBeGreaterThan(90), { timeout: 5000 });
		expect(red(530, 20)).toBeLessThan(130);
		position = 1;
		roll.draw(position, rate);
		expect(red(530, 100)).toBeGreaterThan(200);
		position = 0;
		roll.draw(position, rate);
		expect(failed).not.toHaveBeenCalled();
		expect(red(570, 340)).toBeGreaterThan(red(570, 300) + 80);
		expect(roll.hit(570, 340, false)?.note).toBe(note);
		text.mockClear();
		position = 0.5;
		rate = 0.5;
		roll.draw(position, rate);
		expect(text.mock.calls.some(([label]) => label.includes(':'))).toBe(false);
		expect(red(570, 360)).toBeGreaterThan(120);
		roll.setPedalMode('discreet');
		const center = (28.5 * 1040) / 53;
		await vi.waitFor(() => expect(roll.pianoKey({ x: 1020.4, y: 440 })).toBeUndefined());
		expect(roll.hit(center, 360, false)?.note).toBe(note);
		expect(red(center, 360)).toBeGreaterThan(120);
		position = 4.5;
		roll.draw(position, rate);
		expect(red((26.5 * 1040) / 53, 360)).toBeGreaterThan(200);
		expect(red(center, 360)).toBeLessThan(30);
	} finally {
		roll.destroy();
		spectrogram.destroy();
		canvas.remove();
	}
});

it('waits for the visible audio, revealing peaks first and hiding them last', async () => {
	const samples = Float32Array.from({ length: sampleRate }, (_, i) => {
		const phase = (2 * Math.PI * i) / sampleRate;
		return Math.sin(349.23 * phase) + 0.03 * Math.sin(440 * phase);
	});
	const canvas = document.createElement('canvas');
	canvas.width = 1040;
	canvas.height = 400;
	const ctx = canvas.getContext('2d')!;
	const refresh = vi.fn(),
		hidden = vi.fn(),
		failed = vi.fn();
	const spectrum = createSpectrogram(samples, refresh, failed, hidden);
	const raf = vi.spyOn(window, 'requestAnimationFrame').mockReturnValue(1);
	function draw(now: number) {
		const time = vi.spyOn(performance, 'now').mockReturnValue(now);
		try {
			return spectrum.draw(ctx, 0, 80, 400, { origin: 460, whiteWidth: 20, pianoWidth: 1040 });
		} finally {
			time.mockRestore();
		}
	}
	const red = (x: number) => ctx.getImageData(x, 360, 1, 1).data[0];
	try {
		expect(draw(0)).toBe(0);
		expect(draw(200)).toBeCloseTo(0.5);
		expect(draw(400)).toBe(1);
		// Hold at the end of the grid slide until the worker responds.
		draw(1500);
		await vi.waitFor(() => expect(refresh).toHaveBeenCalled(), { timeout: 5000 });
		expect(failed).not.toHaveBeenCalled();
		draw(2000);
		expect(red(530)).toBe(14);
		expect(red(570)).toBe(14);
		draw(2500);
		expect(red(530)).toBeGreaterThan(240);
		expect(red(570)).toBe(14);
		draw(3500);
		expect(red(530)).toBeGreaterThan(240);
		expect(red(570)).toBeGreaterThan(100);
		spectrum.setVisible(false);
		draw(3500);
		draw(4500);
		expect(red(530)).toBeGreaterThan(240);
		expect(red(570)).toBe(14);
		// Reversing mid-animation should not jump to the beginning.
		spectrum.setVisible(true);
		draw(4500);
		expect(red(530)).toBeGreaterThan(240);
		expect(red(570)).toBe(14);
		draw(5500);
		expect(red(570)).toBeGreaterThan(100);
		spectrum.setVisible(false);
		draw(5500);
		expect(draw(7000)).toBe(1);
		expect(red(530)).toBe(14);
		expect(red(570)).toBe(14);
		expect(draw(7200)).toBeCloseTo(0.5);
		expect(draw(7400)).toBe(0);
		expect(hidden).toHaveBeenCalledOnce();
	} finally {
		raf.mockRestore();
		spectrum.destroy();
	}
});

it('reveals more than eight visible tiles when zoomed out', async () => {
	const canvas = document.createElement('canvas');
	canvas.width = 1040;
	canvas.height = 400;
	const ctx = canvas.getContext('2d')!;
	const draw = vi.spyOn(ctx, 'drawImage');
	const failed = vi.fn();
	const layout = { origin: 460, whiteWidth: 20, pianoWidth: 1040 };
	// Nine four-second tiles fit in the viewport at 10% zoom.
	const spectrum = createSpectrogram(new Float32Array(36 * sampleRate), refresh, failed, vi.fn());
	function refresh() {
		draw.mockClear();
		spectrum.draw(ctx, 0, 8, 400, layout);
	}
	try {
		refresh();
		await vi.waitFor(() => expect(draw).toHaveBeenCalledTimes(9), { timeout: 5000 });
		expect(failed).not.toHaveBeenCalled();
	} finally {
		spectrum.destroy();
		draw.mockRestore();
	}
});
