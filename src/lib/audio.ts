import type { PerformanceEvent } from './transcription/decode';

export const maxSeconds = 600;
export const sampleRate = 44100;

export function time(seconds: number) {
	return Math.floor(seconds / 60) + ':' + String(Math.floor(seconds % 60)).padStart(2, '0');
}

export async function decodeAudio(file: Blob) {
	if (file.size > 100_000_000) throw new Error('Choisissez un fichier de 100 Mo maximum.');
	const context = new OfflineAudioContext(1, 1, sampleRate);
	const decoded = await context.decodeAudioData(await file.arrayBuffer()).catch(() => {
		throw new Error('Audio illisible dans ce navigateur. Essayez un fichier WAV ou MP3.');
	});
	if (decoded.duration > maxSeconds)
		throw new Error('Choisissez un extrait de 10 minutes maximum.');
	const samples = new Float32Array(decoded.length);
	for (let c = 0; c < decoded.numberOfChannels; c++) {
		const data = decoded.getChannelData(c);
		for (let i = 0; i < samples.length; i++) samples[i] += data[i] / decoded.numberOfChannels;
	}
	if (!samples.some((x) => Math.abs(x) > 1e-5))
		throw new Error('Cet enregistrement est silencieux.');
	return samples;
}

export function peaks(samples: Float32Array) {
	const heights = Array.from({ length: 140 }, (_, i) => {
		const start = Math.floor((i * samples.length) / 140);
		const end = Math.floor(((i + 1) * samples.length) / 140);
		let max = 0;
		for (let j = start; j < end; j++) max = Math.max(max, Math.abs(samples[j]));
		return max;
	});
	const max = Math.max(...heights, 0.001);
	return heights.map((value) => Math.max(4, (100 * value) / max));
}

// Use local piano samples for auditioning a transcription. The MIDI itself
// retains the original note lengths and both pedal controllers.
export async function playPiano(
	context: AudioContext,
	events: PerformanceEvent[],
	onend: () => void
) {
	const samples = await Promise.all(
		['A1', 'C2', 'Fs2', 'C3', 'Fs3', 'C4', 'Fs4', 'C5', 'Fs5', 'C6', 'Fs6', 'C7'].map(
			async (name) => {
				const response = await fetch('/piano/' + name + '.mp3');
				return context.decodeAudioData(await response.arrayBuffer());
			}
		)
	);
	if (context.state === 'closed') return;
	const zero = context.currentTime + 0.05;
	const sustain = events.filter((e) => e.pitch === -64);
	let last = 0;
	let finalNode: AudioBufferSourceNode | undefined;
	for (const { start, end, pitch, velocity } of events) {
		if (pitch < 0) continue;
		const key = pitch < 34 ? 33 : Math.max(36, Math.min(96, Math.round(pitch / 6) * 6));
		const node = context.createBufferSource();
		node.buffer = samples[key === 33 ? 0 : 1 + (key - 36) / 6];
		node.playbackRate.value = 2 ** ((pitch - key) / 12);
		const gain = context.createGain();
		const release = sustain.find((p) => p.start <= end && p.end > end)?.end ?? end;
		gain.gain.value = 0.45 * (velocity / 127) ** 1.5;
		gain.gain.setTargetAtTime(0, zero + release, 0.07);
		node.connect(gain).connect(context.destination);
		node.start(zero + start);
		node.stop(zero + release + 0.35);
		const finish = Math.min(release + 0.35, start + node.buffer.duration / node.playbackRate.value);
		if (finish > last) {
			last = finish;
			finalNode = node;
		}
	}
	if (finalNode) finalNode.onended = onend;
}
