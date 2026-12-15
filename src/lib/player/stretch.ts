import moduleUrl from 'signalsmith-stretch?url';
import type { StretchNode } from 'signalsmith-stretch';

export type Tempo = { rate: number; formants: number; envelope: number };

// Load the original worklet module from the site. Serialising bundled functions
// into a blob would lose references to helpers introduced by the minifier.
export async function createStretch(context: BaseAudioContext, audio: AudioBuffer) {
	const { default: createNode } = await import('signalsmith-stretch');
	createNode.moduleUrl = moduleUrl;
	const node = await createNode(context);
	const channels = Array.from({ length: audio.numberOfChannels }, (_, i) =>
		audio.getChannelData(i)
	);
	await node.addBuffers(channels);
	return new Stretch(node);
}

class Stretch {
	private envelope = 0;
	constructor(private readonly node: StretchNode) {}

	play(output: AudioNode, when: number, offset: number, tempo: Tempo) {
		if (tempo.envelope !== this.envelope) {
			this.envelope = tempo.envelope;
			void this.node.configure({ blockMs: tempo.envelope, splitComputation: true });
		}
		this.node.connect(output);
		return this.node.schedule({
			active: true,
			output: when,
			input: offset,
			rate: tempo.rate,
			formantSemitones: tempo.formants
		});
	}

	stop(when?: number) {
		void this.node.stop(when);
		if (when === undefined) this.node.disconnect();
	}
}
