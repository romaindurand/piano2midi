import type { Instrument, ZoneItems } from 'soundfont2';
import type { PerformanceEvent } from '../transcription/decode';

export async function loadPiano(signal?: AbortSignal, progress?: (percent: number) => void) {
	const [{ SoundFont2, GeneratorType }, response] = await Promise.all([
		import('soundfont2'),
		fetch('/piano/SalamanderGrandPiano.sf2', { signal })
	]);
	if (!response.ok) throw new Error('Banque de piano indisponible.');

	// The RIFF header gives the decoded size even when HTTP compression
	// changes Content-Length or the server omits it.
	let download = response;
	if (progress && response.body) {
		const header = new Uint8Array(8);
		let received = 0;
		let size = 0;
		const stream = response.body.pipeThrough(
			new TransformStream<Uint8Array, Uint8Array>({
				transform(chunk, controller) {
					if (received < header.length) {
						header.set(chunk.subarray(0, header.length - received), received);
						if (received + chunk.length >= header.length) {
							size = new DataView(header.buffer).getUint32(4, true) + 8;
						}
					}
					received += chunk.byteLength;
					if (size) progress(Math.min(100, Math.floor((100 * received) / size)));
					controller.enqueue(chunk);
				}
			})
		);
		download = new Response(stream);
	}
	const bytes = await download.arrayBuffer();
	signal?.throwIfAborted();
	const bank = new SoundFont2(new Uint8Array(bytes));
	const preset = bank.presets.find((p) => p.header.name === 'Salamander Grand');
	if (!preset) throw new Error('Le piano Salamander est absent de la banque.');
	return preset.zones.map(({ instrument, generators }) => {
		const velocity = generators[GeneratorType.VelRange]?.range;
		// soundfont2 exposes globalZone at runtime but omits it from Instrument.
		const zone = (instrument as Instrument & { globalZone?: ZoneItems }).globalZone;
		const release = zone?.generators[GeneratorType.ReleaseVolEnv]?.value ?? 0;
		const regions = instrument.zones
			.filter((z) => (z.generators[GeneratorType.Pan]?.value ?? 0) < 0)
			.map(({ sample, keyRange }) => {
				const { link, sampleRate, originalPitch, startLoop, endLoop } = sample.header;
				const right = bank.samples[link].data;
				const buffer = new AudioBuffer({
					numberOfChannels: 2,
					length: sample.data.length,
					sampleRate
				});
				for (const [i, data] of [sample.data, right].entries()) {
					const out = buffer.getChannelData(i);
					for (let j = 0; j < out.length; j++) out[j] = data[j] / 32768;
				}
				return {
					buffer,
					originalPitch,
					low: keyRange?.lo ?? 0,
					high: keyRange?.hi ?? 127,
					loopStart: startLoop / sampleRate,
					loopEnd: endLoop / sampleRate
				};
			})
			.sort((a, b) => a.low - b.low);
		return {
			low: velocity?.lo ?? 0,
			high: velocity?.hi ?? 127,
			regions,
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
	const { buffer, originalPitch, loopStart, loopEnd } = region;
	const rate = 2 ** ((pitch - originalPitch) / 12);
	// Stretch the score, keeping the sample rate (and thus pitch) intact.
	start /= speed;
	release /= speed;
	// For an immediate preview, time the attack and release from the same clock reading.
	const now = context.currentTime;
	zero ??= now - start;
	const when = Math.max(now, notBefore, zero + start);
	// Each compact sample has a crossfaded loop. Let held notes decay
	// naturally through it, independently of the key/pedal release.
	const sustain = zero + start + loopStart / rate;
	const resonance = 2 ** ((60 - key) / 36);
	const finish = Math.min(zero + release + layer.releaseSeconds, sustain + 11.5 * resonance);
	if (finish <= when) return;
	const node = context.createBufferSource();
	node.buffer = buffer;
	node.loop = true;
	node.loopStart = loopStart;
	node.loopEnd = loopEnd;
	node.playbackRate.value = rate;
	const gain = context.createGain();
	const released = Math.max(0, when - (zero + release));
	const decay = layer.releaseSeconds / 11.5;
	gain.gain.value = 0.5 * (velocity / 127) ** 1.5 * Math.exp(-released / decay);
	if (Number.isFinite(release)) gain.gain.setTargetAtTime(0, Math.max(when, zero + release), decay);
	const tail = context.createGain();
	tail.gain.value = Math.exp(-Math.max(0, when - sustain) / resonance);
	tail.gain.setTargetAtTime(0, Math.max(when, sustain), resonance);
	node.connect(tail).connect(gain).connect(output);
	const offset = Math.max(0, when - (zero + start)) * rate;
	node.start(
		when,
		offset < loopEnd ? offset : loopStart + ((offset - loopStart) % (loopEnd - loopStart))
	);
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
