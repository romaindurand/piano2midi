declare module 'signalsmith-stretch' {
	export interface StretchNode extends AudioWorkletNode {
		addBuffers(channels: Float32Array[]): Promise<number>;
		configure(options: { blockMs: number; splitComputation: boolean }): Promise<void>;
		schedule(options: {
			active: boolean;
			output: number;
			input: number;
			rate: number;
			formantSemitones: number;
		}): Promise<void>;
		stop(when?: number): Promise<void>;
	}

	const createStretch: {
		(context: BaseAudioContext): Promise<StretchNode>;
		moduleUrl: string;
	};
	export default createStretch;
}
