import { sampleRate } from '../audio';
import { loadPiano, soundNote, type Piano } from './piano';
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
	private zero = 0;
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
	}

	get position() {
		return Math.max(0, this.context.currentTime - this.zero);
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

	play(offset: number) {
		this.stop();
		const when = this.context.currentTime + 0.04;
		this.zero = when - offset;
		if (this.recording && offset < this.recording.duration) {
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
			const horizon = this.position + 1.5;
			while (next < notes.length && notes[next].start < horizon) {
				const note = notes[next++];
				if (note.release + 1 <= offset) continue;
				const voice = soundNote(this.piano, this.samples, note, note.release, this.zero);
				if (voice) this.track(voice.node);
			}
		};
		schedule();
		this.timer = setInterval(schedule, 200);
	}

	stop() {
		clearInterval(this.timer);
		for (const source of this.sources) source.stop();
		this.sources.clear();
	}

	dispose() {
		this.stop();
		void this.context.close();
	}
}
