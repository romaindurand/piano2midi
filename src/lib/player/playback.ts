import { sampleRate } from '../audio';
import { loadPiano, soundNote, type Piano } from './piano';
import { createStretch, type Tempo } from './stretch';
import type { Score } from './score';

// Both sources use the same AudioContext clock. Seeking changes their common
// time origin, and the canvas reads this clock instead of counting frames.
export class Playback {
	private readonly context = new AudioContext({ sampleRate });
	private readonly piano = this.context.createGain();
	private readonly original = this.context.createGain();
	private readonly master = this.context.createGain();
	private readonly sources = new Set<AudioBufferSourceNode>();
	private readonly score: Score;
	private samples: Piano = [];
	private recording?: AudioBuffer;
	private stretch?: Awaited<ReturnType<typeof createStretch>>;
	private offset = 0;
	private when = 0;
	private speed = 1;
	private previousSpeed = 0;
	private timer?: ReturnType<typeof setInterval>;

	constructor(score: Score) {
		this.score = score;
		this.piano.connect(this.master);
		this.original.connect(this.master);
		this.master.connect(this.context.destination);
	}

	async prepare(file?: File) {
		const [samples, audio] = await Promise.all([
			loadPiano(this.context),
			file?.arrayBuffer().then((data) => this.context.decodeAudioData(data)),
			this.context.resume()
		]);
		this.samples = samples;
		this.recording = audio;
		if (audio) {
			// Native playback remains usable if the host disallows AudioWorklet.
			this.stretch = await createStretch(this.context, audio).catch(() => undefined);
		}
		return !audio || !!this.stretch;
	}

	// The scheduled tempo becomes audible only after the worklet lookahead.
	get rate() {
		return this.context.currentTime < this.when && this.previousSpeed
			? this.previousSpeed
			: this.speed;
	}

	get position() {
		const elapsed = this.context.currentTime - this.when;
		return this.offset + elapsed * (elapsed < 0 ? this.previousSpeed : this.speed);
	}

	setMix(midi: number, volume: number) {
		const now = this.context.currentTime;
		this.original.gain.setTargetAtTime(1 - midi, now, 0.01);
		this.piano.gain.setTargetAtTime(midi, now, 0.01);
		this.master.gain.setTargetAtTime(volume, now, 0.01);
	}

	private track(source: AudioBufferSourceNode) {
		this.sources.add(source);
		source.onended = () => this.sources.delete(source);
	}

	play(tempo: Tempo, seekTo?: number) {
		const stretch = tempo.rate !== 1 || tempo.formants !== 0 ? this.stretch : undefined;
		const now = this.context.currentTime;
		// During a tempo change keep the old voices playing until the worklet
		// can take over. Rapid adjustments replace the same pending change.
		const pending = seekTo === undefined && this.when > now;
		const lookahead = stretch ? tempo.envelope * 0.00125 + 0.01 : 0.04;
		const when = pending ? this.when : now + lookahead;
		const offset = seekTo ?? this.offset + (when - this.when) * this.speed;
		if (seekTo !== undefined) {
			this.stop();
			this.previousSpeed = 0;
		} else {
			clearInterval(this.timer);
			if (!pending) this.previousSpeed = this.speed;
			for (const source of this.sources) source.stop(when);
			if (!stretch) this.stretch?.stop(when);
		}
		this.offset = offset;
		this.when = when;
		this.speed = tempo.rate;
		const zero = when - offset / tempo.rate;
		if (stretch) {
			void stretch.play(this.original, when, offset, tempo);
		} else if (this.recording && offset < this.recording.duration) {
			const source = this.context.createBufferSource();
			source.buffer = this.recording;
			source.connect(this.original);
			source.start(when, offset);
			this.track(source);
		}

		// Schedule a short window ahead so long files don't allocate every voice
		// at once. Resume held notes at the right point in their samples.
		const { notes } = this.score;
		let next = 0;
		const schedule = () => {
			const horizon = this.position + 1.5 * tempo.rate;
			while (next < notes.length && notes[next].start < horizon) {
				const note = notes[next++];
				if (note.release + 1 <= offset) continue;
				const voice = soundNote(
					this.piano,
					this.samples,
					note,
					note.release,
					zero,
					tempo.rate,
					when
				);
				if (voice) this.track(voice.node);
			}
		};
		schedule();
		this.timer = setInterval(schedule, 200);
	}

	stop() {
		clearInterval(this.timer);
		this.stretch?.stop();
		for (const source of this.sources) source.stop();
		this.sources.clear();
	}

	dispose() {
		this.stop();
		void this.context.close();
	}
}
