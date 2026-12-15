import { hop, rate } from './features';

export const tracks = 90;
type Interval = { track: number; start: number; end: number };
export type PerformanceEvent = { pitch: number; start: number; end: number; velocity: number };

// Backward semi-Markov Viterbi. S[end, start, track] competes with skipping
// the current frame. The diagonal independently scores single-frame events.
export function decode(scores: Float32Array, frames: number, from: Int32Array) {
	const best = new Float32Array(frames * tracks);
	const next = new Int32Array(frames * tracks);
	for (let start = frames - 1; start >= 0; start--) {
		const row = start * tracks;
		if (start < frames - 1) best.copyWithin(row, row + tracks, row + 2 * tracks);
		for (let end = start + 1; end < frames; end++) {
			const offset = (end * frames + start) * tracks;
			for (let t = 0; t < tracks; t++) {
				const score = scores[offset + t] + best[end * tracks + t];
				if (score > best[row + t]) {
					best[row + t] = score;
					next[row + t] = end;
				}
			}
		}
		for (let t = 0; t < tracks; t++) best[row + t] += Math.max(0, scores[row * (frames + 1) + t]);
	}
	const intervals: Interval[] = [];
	for (let track = 0; track < tracks; track++) {
		let start = from[track];
		while (start < frames) {
			if (scores[start * (frames + 1) * tracks + track] > 0)
				intervals.push({ track, start, end: start });
			const end = next[start * tracks + track];
			if (end) intervals.push({ track, start, end });
			start = end || start + 1;
		}
	}
	return intervals;
}

export function endpointFeatures(intervals: Interval[], context: Float32Array, frames: number) {
	const data = new Float32Array(intervals.length * 768);
	intervals.forEach(({ track, start, end }, i) => {
		for (let j = 0; j < 256; j++) {
			const a = context[(track * frames + start) * 256 + j];
			const b = context[(track * frames + end) * 256 + j];
			data[i * 768 + j] = a;
			data[i * 768 + 256 + j] = b;
			data[i * 768 + 512 + j] = a * b;
		}
	});
	return data;
}

// Centered mean of a continuous Bernoulli, with its limit around zero.
function correction(x: number) {
	const mean = Math.abs(x) < 0.001 ? x / 12 : 0.5 / Math.tanh(x / 2) - 1 / x;
	return Math.max(-0.5, Math.min(0.5, mean / 0.99));
}

export function performanceBuilder(duration: number) {
	const lanes = Array.from({ length: tracks }, (): PerformanceEvent[] => []);
	const from = new Int32Array(tracks);
	return {
		from,
		append(
			intervals: Interval[],
			velocity: Float32Array,
			timing: Float32Array,
			base: number,
			last: number,
			step: number
		) {
			from.fill(0);
			const lastEnds = new Float64Array(tracks);
			intervals.forEach(({ track, start, end }, i) => {
				let value = 0;
				for (let v = 1; v < 128; v++)
					if (velocity[i * 128 + v] > velocity[i * 128 + value]) value = v;

				const onset = start > 0 || timing[4 * i + 2] > 0;
				const offset = end < last || timing[4 * i + 3] > 0;
				if (offset) from[track] = Math.max(0, end - step);
				const begin = Math.max(
					lastEnds[track],
					((base + start + correction(timing[i * 4])) * hop) / rate
				);
				const finish = Math.min(
					duration,
					Math.max(begin + 0.001, ((base + end + correction(timing[i * 4 + 1])) * hop) / rate)
				);
				if (finish <= begin) return;
				lastEnds[track] = finish;
				const lane = lanes[track];
				const previous = lane.at(-1);
				const event = {
					pitch: track === 0 ? -64 : track === 1 ? -67 : track + 19,
					start: begin,
					end: finish,
					velocity: Math.max(1, value)
				};
				if (previous && begin < previous.end) {
					if (onset) lane[lane.length - 1] = event;
					else previous.end = Math.max(previous.end, finish);
				} else if (onset) lane.push(event);
			});
		},
		events: () => lanes.flat().sort((a, b) => a.start - b.start)
	};
}
