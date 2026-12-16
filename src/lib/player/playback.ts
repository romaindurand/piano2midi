import { sampleRate } from '../audio';
import { pressKey, soundNote, type Piano } from './piano';
import { createStretch, stretchLookahead } from './stretch';
import type { Note, Score } from './score';

// Both sources use the same AudioContext clock. Seeking changes their common
// time origin, and the canvas reads this clock instead of counting frames.
export class Playback {
	private readonly context = new AudioContext({ sampleRate });
	private readonly piano = this.context.createGain();
	private readonly original = this.context.createGain();
	private readonly master = this.context.createGain();
	private readonly sources = new Set<AudioBufferSourceNode>();
	private readonly score: Score;
	private readonly bank: Promise<Piano>;
	private held?: { release?: () => void };
	private nextAttack = 0;
	prepared = false;
	private samples: Piano = [];
	private recording?: AudioBuffer;
	private stretch?: Awaited<ReturnType<typeof createStretch>>;
	private offset = 0;
	private when = 0;
	private speed = 1;
	private previousSpeed = 0;
	private timer?: ReturnType<typeof setInterval>;

	constructor(score: Score, bank: Promise<Piano>, volume: number) {
		this.score = score;
		this.bank = bank;
		this.master.gain.value = volume;
		this.piano.connect(this.master);
		this.original.connect(this.master);
		this.master.connect(this.context.destination);
	}

	async prepare(file?: File) {
		const [samples, audio] = await Promise.all([
			this.bank,
			file?.arrayBuffer().then((data) => this.context.decodeAudioData(data)),
			this.context.resume()
		]);
		this.samples = samples;
		this.recording = audio;
		if (audio) {
			// Native playback remains usable if the host disallows AudioWorklet.
			this.stretch = await createStretch(this.context, audio).catch(() => undefined);
		}
		this.prepared = true;
		return !audio || !!this.stretch;
	}

	releaseKey() {
		this.held?.release?.();
		this.held = undefined;
	}

	// Auditions share the master volume but remain independent of the song's
	// transport and crossfade. A quick tap can end while the bank is loading.
	async audition(target: number | Note) {
		this.releaseKey();
		const key = typeof target === 'number' ? {} : undefined;
		this.held = key;
		if (this.context.state === 'suspended') await this.context.resume();
		const piano = await this.bank;
		if (this.context.state === 'closed') return;
		if (typeof target !== 'number') {
			// Start at the attack and release at the drawn end, without the sustain pedal.
			soundNote(this.master, piano, target, target.end);
			return;
		}
		const now = this.context.currentTime;
		const when = Math.max(now, this.nextAttack);
		// Separate attacks delivered by one pointer event, keeping latency bounded.
		this.nextAttack = when + 0.006 / (1 + (when - now) * 100);
		const release = pressKey(this.master, piano, target, 85, when);
		if (this.held && this.held === key) this.held.release = release;
		else release?.();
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

	play(rate: number, seekTo?: number) {
		const stretch = rate !== 1 ? this.stretch : undefined;
		const now = this.context.currentTime;
		// During a tempo change keep the old voices playing until the worklet
		// can take over. Rapid adjustments replace the same pending change.
		const pending = seekTo === undefined && this.when > now;
		const lookahead = stretch ? stretchLookahead : 0.04;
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
		this.speed = rate;
		const zero = when - offset / rate;
		if (stretch) {
			void stretch.play(this.original, when, offset, rate);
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
			// While the old tempo is still audible, schedule from the upcoming
			// switch point even when the new rate is much slower.
			const horizon = Math.max(offset, this.position) + 1.5 * rate;
			while (next < notes.length && notes[next].start < horizon) {
				const note = notes[next++];
				if (note.release + 1 <= offset) continue;
				const voice = soundNote(this.piano, this.samples, note, note.release, zero, rate, when);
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
