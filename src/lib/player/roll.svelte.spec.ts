import { expect, it, vi } from 'vitest';
import { encodeMidi } from '../transcription/midi';
import { attachDividerGestures } from './divider-gestures';
import { MidiEditor } from './editor';
import { attachNoteGestures } from './note-gestures';
import { createRoll } from './roll';
import { readScore } from './score';
import { attachScrubber } from './scrub';

it('stretches notes and second markers together while keeping the same pixel speed', async () => {
	const canvas = document.createElement('canvas');
	canvas.style.cssText = 'width: 1040px; height: 500px';
	document.body.append(canvas);
	const roll = createRoll(canvas, [{ pitch: 60, velocity: 80, start: 1, end: 1.5, release: 1.5 }]);
	try {
		await vi.waitFor(() => expect(roll.pixelsPerSecond).toBeGreaterThan(0));
		const ctx = canvas.getContext('2d')!;
		const boxes = vi.spyOn(ctx, 'roundRect');
		const lines = vi.spyOn(ctx, 'fillRect');
		function measure(position: number, rate: number, zoom = 1) {
			boxes.mockClear();
			lines.mockClear();
			roll.draw(position, rate, zoom);
			const [, top, , height] = boxes.mock.calls[0];
			const grid = lines.mock.calls.filter(([, , width, h]) => width === 1040 && h === 1);
			return { top, height, grid, scale: roll.pixelsPerSecond };
		}
		const normal = measure(0, 1);
		const distance = measure(0.5, 1).top - normal.top;
		for (const rate of [0.5, 0.25]) {
			const slow = measure(0, rate);
			expect(slow.scale).toBeCloseTo(normal.scale / rate);
			// Each note leaves a fixed two-pixel gap before the next attack.
			expect(slow.height + 2).toBeCloseTo((normal.height + 2) / rate);
			expect(slow.grid[0][1]).toBeCloseTo(normal.grid[0][1] + normal.scale - slow.scale);
			expect(measure(0.5 * rate, rate).top - slow.top).toBeCloseTo(distance);
		}
		const enlarged = measure(0, 1, 2);
		expect(enlarged.height + 2).toBeCloseTo(2 * (normal.height + 2));
		expect(enlarged.grid[0][1]).toBeCloseTo(normal.grid[0][1] - normal.scale);
		expect(measure(0.5, 1, 2).top - enlarged.top).toBeCloseTo(2 * distance);
		// Zoom and speed cancel out geometrically, while the clock keeps its rate.
		expect(measure(0, 3, 3).height).toBeCloseTo(normal.height);
		expect(measure(0, 0.05, 0.05).scale).toBeCloseTo(normal.scale);
		roll.draw(0, 0.05, 3);
		expect(roll.pixelsPerSecond).toBeCloseTo(normal.scale * 60);
		roll.edit(true);
		expect(roll.insertion(470, 160)?.start).toBeCloseTo(0.05);
		roll.draw(0, 3, 0.05);
		expect(roll.insertion(470, 160)?.start).toBeCloseTo(180);
	} finally {
		roll.destroy();
		canvas.remove();
	}
});

it('targets the visible ends of a note in edit mode, including after scrolling at half speed', async () => {
	const canvas = document.createElement('canvas');
	canvas.style.cssText = 'width: 1040px; height: 500px';
	document.body.append(canvas);
	const note = { pitch: 60, velocity: 80, start: 1, end: 1.5, release: 1.5 };
	const roll = createRoll(canvas, [note]);
	try {
		await vi.waitFor(() => expect(roll.pixelsPerSecond).toBeGreaterThan(0));
		// 52 white keys, C4 is the 24th. The keyboard starts at y = 400.
		const x = 470;
		expect(roll.hit(x, 320, false)).toEqual({ note, edge: undefined });
		roll.edit(true);
		expect(roll.hit(x, 320, false)).toEqual({ note, edge: 'start' });
		expect(roll.hit(x, 282, false)).toEqual({ note, edge: 'end' });
		expect(roll.hit(x, 300, false)).toEqual({ note, edge: undefined });
		roll.draw(0.75, 0.5);
		expect(roll.hit(x, 360, true)).toEqual({ note, edge: 'start' });
		expect(roll.hit(x, 282, true)).toEqual({ note, edge: 'end' });
		expect(roll.hit(x, 420, true)).toBeUndefined();
		roll.edit(false);
		expect(roll.hit(x, 360, true)).toEqual({ note, edge: undefined });
	} finally {
		roll.destroy();
		canvas.remove();
	}
});

it('sounds the note on pointerdown on either handle or the body, before selection', async () => {
	const canvas = document.createElement('canvas');
	canvas.style.cssText = 'width:1040px;height:500px';
	document.body.append(canvas);
	// Synthetic events have no native pointer to capture.
	canvas.setPointerCapture = vi.fn();
	const score = readScore(encodeMidi([{ pitch: 60, velocity: 72, start: 1, end: 1.5 }]));
	const roll = createRoll(canvas, score.notes);
	const play = vi.fn(),
		select = vi.fn();
	const detach = attachNoteGestures(canvas, roll, new MidiEditor(score), {
		play,
		select,
		begin: vi.fn(),
		change: vi.fn(),
		refresh: vi.fn()
	});
	try {
		await vi.waitFor(() => expect(roll.pixelsPerSecond).toBeGreaterThan(0));
		roll.edit(true);
		const { left, top } = canvas.getBoundingClientRect();
		for (const y of [282, 300, 320]) {
			const pointer = { isPrimary: true, clientX: left + 470, clientY: top + y };
			canvas.dispatchEvent(new PointerEvent('pointerdown', pointer));
			expect(play).toHaveBeenCalledExactlyOnceWith(score.notes[0]);
			expect(select).not.toHaveBeenCalled();
			canvas.dispatchEvent(new PointerEvent('pointerup', pointer));
			expect(play).toHaveBeenCalledOnce();
			expect(select).toHaveBeenCalledOnce();
			play.mockClear();
			select.mockClear();
		}
	} finally {
		detach();
		roll.destroy();
		canvas.remove();
	}
});

it('follows white and black key surfaces even when a single move skips several keys', async () => {
	const canvas = document.createElement('canvas');
	canvas.style.cssText = 'width:1040px;height:500px';
	document.body.append(canvas);
	const roll = createRoll(canvas, []);
	try {
		await vi.waitFor(() => expect(roll.pixelsPerSecond).toBeGreaterThan(0));
		const c = { x: 470, y: 430 };
		const f = { x: 530, y: 430 };
		expect(roll.pianoKey({ x: 479, y: 460 })).toBe(61);
		expect(roll.pianoKey({ x: 479, y: 465 })).toBe(60);
		expect(roll.glide(c, f)).toEqual([60, 61, 62, 63, 64, 65]);
		expect(roll.glide({ ...f, y: 480 }, { ...c, y: 480 })).toEqual([65, 64, 62, 60]);
		expect(roll.glide(c, { x: 490, y: 490 })).toEqual([60, 61, 62]);
		expect(roll.glide(c, { ...c, y: 360 })).toEqual([60, undefined]);
	} finally {
		roll.destroy();
		canvas.remove();
	}
});

it('projects an empty spot onto the keyboard and compares the full lengths of all notes', async () => {
	const canvas = document.createElement('canvas');
	canvas.style.cssText = 'width:1040px;height:500px';
	document.body.append(canvas);
	const held = { pitch: 60, velocity: 52, start: 0, end: 3, release: 5 };
	const short = { pitch: 67, velocity: 92, start: 2, end: 2.1, release: 2.1 };
	const later = { pitch: 61, velocity: 73, start: 4.55, end: 5.1, release: 5.1 };
	const roll = createRoll(canvas, [held, short, later]);
	try {
		await vi.waitFor(() => expect(roll.pixelsPerSecond).toBeGreaterThan(0));
		expect(roll.insertion(480, 240)).toBeUndefined();
		roll.edit(true);
		// At t=2 the held C is ten pixels away from the C# lane, while
		// the G attack coincides in time but lies much farther to the right.
		expect(roll.insertion(480, 240)).toEqual({ pitch: 61, start: 2, nearest: held });
		expect(roll.insertion(470, 240)).toBeUndefined();
		expect(roll.insertion(480, 421)).toBeUndefined();
		roll.draw(2, 0.5);
		expect(roll.insertion(490, 320)).toEqual({ pitch: 62, start: 2.5, nearest: held });
		// The nearest note starts just above the viewport.
		expect(roll.insertion(480, 8)).toEqual({ pitch: 61, start: 4.45, nearest: later });
	} finally {
		roll.destroy();
		canvas.remove();
	}
});

it('includes a restored note outside the current mobile keyboard when calculating the next insertion', async () => {
	const canvas = document.createElement('canvas');
	canvas.style.cssText = 'width:360px;height:420px';
	document.body.append(canvas);
	const notes = [{ pitch: 60, velocity: 80, start: 2, end: 2.2, release: 2.2 }];
	const roll = createRoll(canvas, notes);
	try {
		await vi.waitFor(() => expect(roll.pixelsPerSecond).toBeGreaterThan(0));
		roll.edit(true);
		const restored = { pitch: 23, velocity: 60, start: 1, end: 1.75, release: 1.75 };
		notes.unshift(restored);
		roll.edit(true);
		expect(roll.insertion(1, 270)?.nearest).toBe(restored);
	} finally {
		roll.destroy();
		canvas.remove();
	}
});

it('projects clicks onto the same divider after scrolling or slowing down and disables note hits', async () => {
	const canvas = document.createElement('canvas');
	canvas.style.cssText = 'width:1040px;height:500px';
	document.body.append(canvas);
	const roll = createRoll(canvas, [{ pitch: 60, velocity: 80, start: 1, end: 1.5, release: 1.5 }], {
		splitting: true
	});
	try {
		await vi.waitFor(() => expect(roll.pixelsPerSecond).toBeGreaterThan(0));
		expect(roll.hit(470, 300, false)).toBeUndefined();
		expect(roll.splitPoint(460, 320)).toEqual({ time: 1, x: 0 });
		expect(roll.splitPoint(470, 320)).toEqual({ time: 1, x: 0.5 });
		expect(roll.splitPoint(470, 420)).toBeUndefined();
		roll.draw(0.75, 0.5);
		expect(roll.splitPoint(470, 360)).toEqual({ time: 1, x: 0.5 });
	} finally {
		roll.destroy();
		canvas.remove();
	}
});

it('drags a handle in one undo step and deletes it with right click or double tap without scrubbing', async () => {
	const canvas = document.createElement('canvas');
	canvas.style.cssText = 'width:1040px;height:500px';
	document.body.append(canvas);
	canvas.setPointerCapture = vi.fn();
	const score = readScore(encodeMidi([{ pitch: 60, velocity: 80, start: 1, end: 1.5 }]));
	const editor = new MidiEditor(score);
	const roll = createRoll(canvas, score.notes, {
		getDivider: () => score.divider,
		splitting: true
	});
	const handles = attachDividerGestures(canvas, roll, editor, vi.fn(), () => roll.draw(0));
	const scroll = vi.fn(() => true);
	const scrubber = attachScrubber(canvas, scroll, vi.fn(), handles.place);
	function send(type: string, x: number, y: number, pointerType = 'mouse', button = 0) {
		const { left, top } = canvas.getBoundingClientRect();
		canvas.dispatchEvent(
			new PointerEvent(type, {
				isPrimary: true,
				cancelable: true,
				clientX: left + x,
				clientY: top + y,
				pointerType,
				button
			})
		);
	}
	try {
		await vi.waitFor(() => expect(roll.pixelsPerSecond).toBeGreaterThan(0));
		send('pointerdown', 470, 320);
		send('pointerup', 470, 320);
		const original = score.divider;
		expect(original).toHaveLength(2);
		send('pointerdown', 470, 320);
		send('pointermove', 480, 300);
		send('pointermove', 510, 240);
		expect(score.divider).toBe(original);
		send('pointerup', 510, 240);
		expect(score.divider[1]).toEqual({ x: 2.5, time: 2 });
		editor.undo();
		expect(score.divider).toBe(original);
		editor.redo();
		send('pointerdown', 510, 240, 'mouse', 2);
		expect(score.divider).toHaveLength(1);
		editor.undo();
		for (let i = 0; i < 2; i++) {
			send('pointerdown', 510, 240, 'touch');
			send('pointerup', 510, 240, 'touch');
			expect(score.divider).toHaveLength(2 - i);
		}
		expect(scroll).not.toHaveBeenCalled();
	} finally {
		handles.destroy();
		scrubber.destroy();
		roll.destroy();
		canvas.remove();
	}
});
