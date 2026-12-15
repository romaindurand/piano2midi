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
