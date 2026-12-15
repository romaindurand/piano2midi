import { sampleRate } from '../audio';
import { keyCenter } from './hands';

// The frequency axis follows the actual piano geometry, including the larger
// gaps between E/F and B/C. One pixel is a fraction of a white key.
export const firstEdge = keyCenter(21) - 0.5;
export const pianoSpan = keyCenter(108) + 0.5 - firstEdge;
export const columns = pianoSpan * 12;
export const tileSeconds = 4;
export const rows = tileSeconds * 50;
export const padding = 32768;
const hop = (tileSeconds * sampleRate) / rows;

export function frequencyAt(column: number) {
	const x = firstEdge + ((column + 0.5) * pianoSpan) / columns;
	let pitch = 21;
	while (pitch < 107 && keyCenter(pitch + 1) < x) pitch++;
	const fraction = (x - keyCenter(pitch)) / (keyCenter(pitch + 1) - keyCenter(pitch));
	return 440 * 2 ** ((pitch + fraction - 69) / 12);
}

// Symmetric low-pass FIR before each 2:1 decimation. Taking the centered
// samples keeps all octaves on the same time axis.
const taps = [1, 3, 5, 7, 9, 11, 13, 15].map(
	(i) =>
		(Math.sin((Math.PI * i) / 2) / (Math.PI * i)) * (0.54 + 0.46 * Math.cos((Math.PI * i) / 16))
);

function halve(input: Float32Array) {
	const output = new Float32Array(Math.floor(input.length / 2));
	for (let i = 8; i < output.length - 8; i++) {
		const j = 2 * i;
		let value = input[j] * 0.5;
		for (let k = 0; k < taps.length; k++) {
			const d = 2 * k + 1;
			value += taps[k] * (input[j - d] + input[j + d]);
		}
		output[i] = value;
	}
	return output;
}

// Constant-Q analysis. Longer windows resolve neighbouring bass notes, while
// short windows keep the attacks of higher notes clear. Kernels are reused.
function kernel(column: number) {
	const hz = frequencyAt(column);
	const octave = Math.min(7, Math.floor(Math.log2((0.18 * sampleRate) / hz)));
	const rate = sampleRate / 2 ** octave;
	const radius = Math.round((rate * Math.max(0.03, Math.min(1.2, 36 / hz))) / 2);
	const real = new Float32Array(2 * radius);
	const imag = new Float32Array(2 * radius);
	for (let i = 0; i < real.length; i++) {
		const phase = (2 * Math.PI * hz * (i - radius)) / rate;
		const window = (1 - Math.cos((Math.PI * i) / radius)) / radius;
		real[i] = window * Math.cos(phase);
		imag[i] = window * Math.sin(phase);
	}
	return { octave, real, imag };
}

export function createAnalyzer() {
	const kernels = Array.from({ length: columns }, (_, x) => kernel(x));
	return (samples: Float32Array, peak: number) => {
		const levels = [samples];
		for (let i = 1; i <= 7; i++) levels.push(halve(levels[i - 1]));
		const intensity = new Uint8Array(columns * rows);
		for (let x = 0; x < columns; x++) {
			const { octave, real, imag } = kernels[x];
			const signal = levels[octave];
			const stride = 2 ** octave;
			for (let row = 0; row < rows; row++) {
				const start = Math.round((padding + (row + 0.5) * hop) / stride) - real.length / 2;
				let re = 0,
					im = 0;
				for (let i = 0; i < real.length; i++) {
					const v = signal[start + i];
					re += v * real[i];
					im += v * imag[i];
				}
				// One reference level for the whole recording, including quiet passages.
				const db = 10 * Math.log10((re * re + im * im) / (peak * peak));
				intensity[(rows - 1 - row) * columns + x] = Math.round(
					255 * Math.max(0, Math.min(1, (db + 64) / 58))
				);
			}
		}
		return intensity;
	};
}
