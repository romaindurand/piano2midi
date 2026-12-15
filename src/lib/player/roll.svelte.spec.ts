import { expect, it, vi } from 'vitest';
import { createRoll } from './roll';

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
		function measure(position: number, rate: number) {
			boxes.mockClear();
			lines.mockClear();
			roll.draw(position, rate);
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
	} finally {
		roll.destroy();
		canvas.remove();
	}
});
