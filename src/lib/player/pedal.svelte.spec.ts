import { expect, it, vi } from 'vitest';
import { sustainSpans } from './pedal';
import { createRoll } from './roll';

it('merges overlapping pedal signals across channels and keeps separate strikes', () => {
	const pedals = [
		{ channel: 0, start: 1, end: 2 },
		{ channel: 1, start: 0.5, end: 1.25 },
		{ channel: 0, start: 2, end: 3 }
	];
	expect(sustainSpans(pedals)).toEqual([
		{ start: 0.5, end: 2 },
		{ start: 2, end: 3 }
	]);
	expect(pedals[0].start).toBe(1);
});

it('slides in one key, draws the sustain behind the notes and restores the original roll', async () => {
	const canvas = document.createElement('canvas');
	canvas.style.cssText = 'width:1060px;height:500px';
	document.body.append(canvas);
	const note = { pitch: 60, velocity: 90, start: 0.5, end: 2.4, release: 2.4 };
	const roll = createRoll(canvas, [note], {
		pedals: [
			{ channel: 0, start: 0.4, end: 1.8 },
			{ channel: 0, start: 3, end: 4 }
		]
	});
	const ctx = canvas.getContext('2d')!;
	function pixel(x: number, y: number) {
		const ratio = ctx.getTransform().a;
		return [...ctx.getImageData(x * ratio, y * ratio, 1, 1).data];
	}
	const lastKey = { x: 1050, y: 440 };
	try {
		await vi.waitFor(() => expect(roll.pixelsPerSecond).toBeGreaterThan(0));
		roll.edit(true);
		roll.draw(0.6);
		const scale = roll.pixelsPerSecond;
		expect(roll.pianoKey(lastKey)).toBe(108);
		roll.setPedalMode('discreet');
		await vi.waitFor(() => expect(roll.pianoKey({ x: 1040.1, y: 440 })).toBeUndefined());
		expect(roll.pianoKey({ x: 1039, y: 440 })).toBe(108);
		expect(roll.pixelsPerSecond).toBe(scale);
		expect(roll.hit(470, 320, false)?.note).toBe(note);
		expect(roll.insertion(1050, 320)).toBeUndefined();
		const ink = pixel(470, 320);
		const background = pixel(50, 340);
		expect(pixel(1050, 440)).toEqual([255, 182, 92, 255]);
		roll.setPedalMode('extended');
		await vi.waitFor(() => expect(pixel(50, 340)).not.toEqual(background));
		expect(pixel(470, 320)).toEqual(ink);
		roll.draw(1.8, 0.5);
		expect(pixel(1050, 440)).not.toEqual([255, 182, 92, 255]);
		expect(pixel(50, 340)).toEqual(background);
		roll.draw(0.6, 0.5);
		expect(pixel(1050, 440)).toEqual([255, 182, 92, 255]);
		roll.setPedalMode('off');
		await vi.waitFor(() => expect(roll.pianoKey({ x: 1059.9, y: 440 })).toBe(108));
	} finally {
		roll.destroy();
		canvas.remove();
	}
});
