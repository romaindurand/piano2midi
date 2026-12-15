import FFT from 'fft.js';

export const rate = 44100;
export const hop = 1024;
const size = 4096;
const bands = 229;
const channels = 6;

// Only the non-zero coefficients of the triangular mel filters contribute.
export function makeExtractor(windows: Float32Array, filters: Float32Array) {
	const fft = new FFT(size);
	const input = new Float64Array(size);
	const spectrum = new Float64Array(size * 2);
	const weights: { bin: number; band: number; weight: number }[] = [];
	filters.forEach((value, i) => {
		if (value)
			weights.push({ bin: 2 * Math.floor(i / bands), band: i % bands, weight: value / size });
	});

	return (audio: Float32Array) => {
		const frames = Math.ceil(audio.length / hop) + 1;
		const padded = new Float32Array((frames - 1) * hop + size);
		padded.set(audio, size / 2);

		// Transkun normalizes over the overlapping frames, including padding.
		let sum = 0;
		let squares = 0;
		for (let frame = 0; frame < frames; frame++) {
			for (let j = 0; j < size; j++) {
				const sample = padded[frame * hop + j];
				sum += sample;
				squares += sample * sample;
			}
		}
		const count = frames * size;
		const mean = sum / count;
		const scale = Math.sqrt(Math.max(0, squares - sum * mean) / (count - 1)) + 1e-8;
		for (let i = 0; i < padded.length; i++) padded[i] = (padded[i] - mean) / scale;

		const data = new Float32Array(frames * bands * channels);
		for (let frame = 0; frame < frames; frame++) {
			for (let c = 0; c < channels; c++) {
				for (let j = 0; j < size; j++) input[j] = padded[frame * hop + j] * windows[c * size + j];
				fft.realTransform(spectrum, input);
				for (const { bin, band, weight } of weights) {
					const power = spectrum[bin] ** 2 + spectrum[bin + 1] ** 2;
					data[(frame * bands + band) * channels + c] += power * weight;
				}
			}
		}
		for (let i = 0; i < data.length; i++) data[i] = Math.log1p(data[i] * 1e5) / Math.log(1e5);
		return { data, frames };
	};
}
