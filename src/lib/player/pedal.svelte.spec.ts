import { expect, it, vi } from 'vitest';
import { MidiEditor } from './editor';
import { attachNoteGestures } from './note-gestures';
import { readScore } from './score';
import { encodeMidi } from '../transcription/midi';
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
		getPedals: () => [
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

it('edits the pedal silently by touch and mouse, only in its own column', async () => {
	const canvas = document.createElement('canvas');
	canvas.style.cssText = 'width:1060px;height:500px';
	document.body.append(canvas);
	canvas.setPointerCapture = vi.fn();
	const score = readScore(encodeMidi([{ pitch: 60, velocity: 72, start: 1, end: 1.5 }]));
	const editor = new MidiEditor(score);
	const roll = createRoll(canvas, score.notes, {
		getPedals: () => score.pedals,
		pedalMode: 'extended'
	});
	const play = vi.fn(),
		select = vi.fn();
	const detach = attachNoteGestures(canvas, roll, editor, {
		play,
		select,
		begin: vi.fn(),
		refresh: () => roll.edit(true),
		change(note, next) {
			editor.changePedal(note, next);
			roll.edit(true);
		}
	});
	function send(type: string, y: number, pointerType = 'touch', button = 0) {
		const { left, top } = canvas.getBoundingClientRect();
		canvas.dispatchEvent(
			new PointerEvent(type, {
				isPrimary: true,
				clientX: left + 1050,
				clientY: top + y,
				pointerType,
				button,
				cancelable: true
			})
		);
	}
	try {
		await vi.waitFor(() => expect(roll.pixelsPerSecond).toBeGreaterThan(0));
		roll.edit(true);
		roll.draw(0.5, 0.5);
		send('click', 320);
		send('click', 320);
		expect(score.pedals).toHaveLength(1);
		expect(roll.hit(470, 280, false)?.note).toBe(score.notes[0]);
		expect(roll.hit(100, 280, false)).toBeUndefined();
		const first = score.pedals[0];
		expect(first.start).toBeCloseTo(1, 1);
		expect(first.end).toBeCloseTo(1.5, 1);
		for (const y of [243, 280, 318]) {
			select.mockClear();
			send('pointerdown', y);
			send('pointerup', y);
			expect(select).toHaveBeenCalledWith(
				expect.objectContaining({
					note: { start: first.start, end: first.end }
				})
			);
		}
		send('pointerdown', 243);
		send('pointermove', 203);
		expect(score.pedals[0]).toBe(first);
		send('pointerup', 203);
		expect(score.pedals[0].end).toBeCloseTo(first.end + 40 / roll.pixelsPerSecond, 2);
		send('pointerdown', 318, 'mouse');
		send('pointermove', 302, 'mouse');
		send('pointerup', 302, 'mouse');
		expect(score.pedals[0].start).toBeCloseTo(first.start + 16 / roll.pixelsPerSecond, 2);
		send('pointerdown', 280, 'mouse', 2);
		expect(score.pedals).toEqual([]);
		expect(play).not.toHaveBeenCalled();
	} finally {
		detach();
		roll.destroy();
		canvas.remove();
	}
});
