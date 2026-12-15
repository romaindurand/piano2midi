import moduleUrl from 'signalsmith-stretch?url';
import type { StretchNode } from 'signalsmith-stretch';

const blockMs = 96;
export const stretchLookahead = blockMs * 0.00125 + 0.01;

// Load the original worklet module from the site. Serialising bundled functions
// into a blob would lose references to helpers introduced by the minifier.
export async function createStretch(context: BaseAudioContext, audio: AudioBuffer) {
	const { default: createNode } = await import('signalsmith-stretch');
	createNode.moduleUrl = moduleUrl;
	const node = await createNode(context);
	const channels = Array.from({ length: audio.numberOfChannels }, (_, i) =>
		audio.getChannelData(i)
	);
	await node.configure({ blockMs, splitComputation: true });
	await node.addBuffers(channels);
	return new Stretch(node);
}

class Stretch {
	constructor(private readonly node: StretchNode) {}

	play(output: AudioNode, when: number, offset: number, rate: number) {
		this.node.connect(output);
		return this.node.schedule({
			active: true,
			output: when,
			input: offset,
			rate
		});
	}

	stop(when?: number) {
		void this.node.stop(when);
		if (when === undefined) this.node.disconnect();
	}
}
