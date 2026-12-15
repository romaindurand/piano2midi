import { createAnalyzer } from './spectrum';

const analyze = createAnalyzer();
const stops = [
	[14, 15, 27],
	[38, 30, 78],
	[95, 54, 170],
	[193, 78, 194],
	[255, 153, 158],
	[255, 242, 209]
];
const palette = Array.from({ length: 256 }, (_, i) => {
	const position = (i * (stops.length - 1)) / 255;
	const left = Math.min(stops.length - 2, Math.floor(position));
	return stops[left].map((c, k) => c + (stops[left + 1][k] - c) * (position - left));
});

self.onmessage = ({ data }: MessageEvent<{ samples: Float32Array; peak: number }>) => {
	const levels = analyze(data.samples, data.peak);
	const pixels = new Uint8ClampedArray(levels.length * 4);
	for (let i = 0; i < levels.length; i++) {
		const color = palette[levels[i]];
		pixels[4 * i] = color[0];
		pixels[4 * i + 1] = color[1];
		pixels[4 * i + 2] = color[2];
		pixels[4 * i + 3] = 255;
	}
	self.postMessage({ pixels, levels }, { transfer: [pixels.buffer, levels.buffer] });
};
