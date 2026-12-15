import type { Instrument, ZoneItems } from 'soundfont2';
import type { PerformanceEvent } from '../transcription/decode';

// Nice Piano uses linked stereo samples shared across six velocity layers.
// Each layer has its own filter and release envelope in the global zone.
export async function loadPiano() {
	const [{ SoundFont2, GeneratorType }, response] = await Promise.all([
		import('soundfont2'),
		fetch('/piano/RolandNicePiano.sf2')
	]);
	if (!response.ok) throw new Error('Banque de piano indisponible.');
	const bank = new SoundFont2(new Uint8Array(await response.arrayBuffer()));
	const preset = bank.presets.find((p) => p.header.name === 'Nice Piano');
	if (!preset) throw new Error('Le son Nice Piano est absent de la banque.');
	const buffers = new Map<number, AudioBuffer>();
	return preset.zones.map(({ instrument, generators }) => {
		const velocity = generators[GeneratorType.VelRange]?.range;
		// soundfont2 exposes globalZone at runtime but omits it from Instrument.
		const zone = (instrument as Instrument & { globalZone?: ZoneItems }).globalZone;
		const filter = zone?.generators[GeneratorType.InitialFilterFc]?.value;
		const release = zone?.generators[GeneratorType.ReleaseVolEnv]?.value ?? 0;
		const regions = instrument.zones
			.filter((z) => (z.generators[GeneratorType.Pan]?.value ?? 0) < 0)
			.map(({ sample, keyRange }) => {
				const { link, sampleRate, originalPitch } = sample.header;
				let buffer = buffers.get(link);
				if (!buffer) {
					const right = bank.samples[link].data;
					buffer = new AudioBuffer({
						numberOfChannels: 2,
						length: Math.min(sample.data.length, right.length),
						sampleRate
					});
					for (const [i, data] of [sample.data, right].entries()) {
						const out = buffer.getChannelData(i);
						for (let j = 0; j < out.length; j++) out[j] = data[j] / 32768;
					}
					buffers.set(link, buffer);
				}
				return { buffer, originalPitch, low: keyRange?.lo ?? 0, high: keyRange?.hi ?? 127 };
			})
			.sort((a, b) => a.low - b.low);
		return {
			low: velocity?.lo ?? 0,
			high: velocity?.hi ?? 127,
			regions,
			cutoff: filter === undefined ? undefined : 8.176 * 2 ** (filter / 1200),
			releaseSeconds: 2 ** (release / 1200)
		};
	});
}

export type Piano = Awaited<ReturnType<typeof loadPiano>>;

export function soundNote(
	output: AudioNode,
	piano: Piano,
	{ pitch, velocity, start }: PerformanceEvent,
	release: number,
	zero?: number,
	speed = 1,
	notBefore = 0
) {
	const context = output.context;
	const layer = piano.find((l) => velocity >= l.low && velocity <= l.high);
	if (!layer?.regions.length) return;
	// Extend the two outer samples to notes beyond the recorded range.
	const key = Math.max(
		layer.regions[0].low,
		Math.min(pitch, layer.regions[layer.regions.length - 1].high)
	);
	const region = layer.regions.find((r) => key >= r.low && key <= r.high);
	if (!region) return;
	const { buffer, originalPitch } = region;
	const rate = 2 ** ((pitch - originalPitch) / 12);
	// Stretch the score, keeping the sample rate (and thus pitch) intact.
	start /= speed;
	release /= speed;
	// For an immediate preview, time the attack and release from the same clock reading.
	const now = context.currentTime;
	zero ??= now - start;
	const when = Math.max(now, notBefore, zero + start);
	const finish = Math.min(
		zero + release + layer.releaseSeconds,
		zero + start + buffer.duration / rate
	);
	if (finish <= when) return;
	const node = context.createBufferSource();
	node.buffer = buffer;
	node.playbackRate.value = rate;
	const gain = context.createGain();
	const released = Math.max(0, when - (zero + release));
	const decay = layer.releaseSeconds / 11.5;
	gain.gain.value = 0.5 * (velocity / 127) ** 1.5 * Math.exp(-released / decay);
	if (Number.isFinite(release)) gain.gain.setTargetAtTime(0, Math.max(when, zero + release), decay);
	if (layer.cutoff) {
		const filter = context.createBiquadFilter();
		filter.type = 'lowpass';
		filter.frequency.value = layer.cutoff;
		filter.Q.value = -3;
		node.connect(filter).connect(gain);
	} else node.connect(gain);
	gain.connect(output);
	node.start(when, Math.max(0, when - (zero + start)) * rate);
	node.stop(finish);
	return { node, finish, level: gain.gain };
}

// Keep a short attack even if the pointer has already crossed the next key.
export function pressKey(
	output: AudioNode,
	piano: Piano,
	pitch: number,
	velocity: number,
	when: number
) {
	const note = { pitch, velocity, start: 0, end: Infinity };
	const voice = soundNote(output, piano, note, Infinity, when);
	if (!voice) return;
	return () => {
		const release = Math.max(output.context.currentTime, when + 0.06);
		voice.level.setTargetAtTime(0, release, 0.035);
		voice.node.stop(Math.min(voice.finish, release + 0.35));
	};
}
