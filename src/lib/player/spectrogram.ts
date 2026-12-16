import { sampleRate } from '../audio';
import { columns, firstEdge, padding, pianoSpan, rows, tileSeconds } from './spectrum';

export type Spectrogram = ReturnType<typeof createSpectrogram>;
type SpectrumData = { pixels: Uint8ClampedArray<ArrayBuffer>; levels: Uint8Array };
const slideMs = 400;
const revealMs = 1500;
const smooth = (t: number) => t * t * (3 - 2 * t);

function createTile({ pixels, levels }: SpectrumData) {
	const canvas = document.createElement('canvas');
	canvas.width = columns;
	canvas.height = rows;
	const context = canvas.getContext('2d')!;
	const image = new ImageData(pixels, columns, rows);
	let previous = -1;
	return (progress: number) => {
		if (progress === previous) return canvas;
		// Peaks fade in first and out last. Each fade takes 20% of the reveal.
		const alpha = new Uint8ClampedArray(256);
		for (let level = 0; level < 256; level++) {
			const t = (progress - (0.8 * (255 - level)) / 255) / 0.2;
			alpha[level] = 255 * smooth(Math.min(1, Math.max(0, t)));
		}
		for (let i = 0; i < levels.length; i++) pixels[4 * i + 3] = alpha[levels[i]];
		context.putImageData(image, 0, 0);
		previous = progress;
		return canvas;
	};
}

export function createSpectrogram(
	samples: Float32Array,
	refresh: () => void,
	fail: () => void,
	hidden: () => void
) {
	const worker = new Worker(new URL('./spectrum.worker.ts', import.meta.url), { type: 'module' });
	const tiles = new Map<number, ReturnType<typeof createTile>>();
	const duration = samples.length / sampleRate;
	const length = sampleRate * tileSeconds;
	let peak = 1e-6;
	for (let i = 0; i < samples.length; i++) peak = Math.max(peak, Math.abs(samples[i]));
	let pending: number | undefined;
	let visible = true;
	let elapsed = 0;
	let previousTime: number | undefined;
	let frame = 0;
	const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)');

	// Send only one window at a time. After a seek the newly visible part gets
	// priority, and the original recording remains available to the converter.
	function request(index: number) {
		const start = index * length - padding;
		const block = new Float32Array(length + 2 * padding);
		block.set(samples.subarray(Math.max(0, start), start + block.length), Math.max(0, -start));
		pending = index;
		worker.postMessage({ samples: block, peak }, [block.buffer]);
	}
	worker.onmessage = ({ data }: MessageEvent<SpectrumData>) => {
		if (pending === undefined) return;
		tiles.set(pending, createTile(data));
		pending = undefined;
		refresh();
	};
	worker.onerror = fail;

	// Use a single reversible clock. Stop at the end of the grid slide until
	// every visible tile is ready. Prefetching the next one never delays it.
	function advance(ready: boolean) {
		const now = performance.now();
		const limit = ready || elapsed > slideMs ? slideMs + revealMs : slideMs;
		const target = visible ? limit : 0;
		const delta = now - (previousTime ?? now);
		if (reducedMotion.matches) elapsed = visible && !ready ? 0 : target;
		else elapsed = visible ? Math.min(target, elapsed + delta) : Math.max(0, elapsed - delta);
		previousTime = elapsed === target || reducedMotion.matches ? undefined : now;
		if (previousTime !== undefined && !frame) {
			frame = requestAnimationFrame(() => {
				frame = 0;
				refresh();
			});
		}
		if (!visible && elapsed === 0) hidden();
	}

	return {
		setVisible(enabled: boolean) {
			visible = enabled;
			previousTime = undefined;
			refresh();
		},
		draw(
			ctx: CanvasRenderingContext2D,
			position: number,
			scale: number,
			line: number,
			{ origin, whiteWidth, pianoWidth }: { origin: number; whiteWidth: number; pianoWidth: number }
		) {
			const first = Math.floor(position / tileSeconds);
			const last = Math.ceil(Math.min(duration, position + line / scale) / tileSeconds) - 1;
			// Zooming out can expose more than eight tiles. Never evict a visible
			// one while waiting for the rest, or the reveal could never start.
			for (const index of tiles.keys()) {
				if (tiles.size <= 8) break;
				if (index < first || index > last + 1) tiles.delete(index);
			}
			let ready = true;
			for (let index = first; index <= last; index++) {
				if (tiles.has(index)) continue;
				ready = false;
				if (visible && pending === undefined) request(index);
				break;
			}
			if (
				visible &&
				ready &&
				pending === undefined &&
				(last + 1) * tileSeconds < duration &&
				!tiles.has(last + 1)
			)
				request(last + 1);
			advance(ready);
			const slide = smooth(Math.min(1, elapsed / slideMs));
			const reveal = Math.max(0, (elapsed - slideMs) / revealMs);
			ctx.save();
			ctx.globalAlpha = slide;
			ctx.fillStyle = '#0e0f1b';
			ctx.fillRect(0, 0, pianoWidth, line);
			if (reveal > 0) {
				// Clip the padded last tile to the exact length of the source audio.
				const top = Math.max(0, line - (duration - position) * scale);
				ctx.beginPath();
				ctx.rect(0, top, pianoWidth, Math.max(0, line - top));
				ctx.clip();
				for (let index = first; index <= last; index++) {
					const tile = tiles.get(index);
					if (!tile) continue;
					tiles.delete(index);
					tiles.set(index, tile);
					const bottom = line - (index * tileSeconds - position) * scale;
					const height = tileSeconds * scale;
					ctx.drawImage(
						tile(reveal),
						origin + firstEdge * whiteWidth,
						bottom - height,
						pianoSpan * whiteWidth,
						height
					);
				}
			}
			ctx.restore();
			return slide;
		},
		destroy() {
			cancelAnimationFrame(frame);
			worker.terminate();
			tiles.clear();
			pending = undefined;
		}
	};
}
