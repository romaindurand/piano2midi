import cpuWasm from 'onnxruntime-web/ort-wasm-simd-threaded.wasm?url';
import gpuWasm from 'onnxruntime-web/ort-wasm-simd-threaded.asyncify.wasm?url';
import { makeExtractor, hop, rate } from './features';
import { type PerformanceEvent, decode, endpointFeatures, performanceBuilder } from './decode';
import { encodeMidi } from './midi';

export type Engine = 'gpu' | 'cpu' | 'cpu-fallback';

export type Update =
	| { state: 'progress'; label: string; percent: number; engine?: Engine }
	| { state: 'error'; retryCPU?: boolean; message: string }
	| { state: 'done'; midi: Uint8Array<ArrayBuffer>; events: PerformanceEvent[]; engine: Engine };

function report(update: Update) {
	self.postMessage(update);
}

async function load(file: string) {
	const res = await fetch('/transkun/' + file);
	if (!res.ok) throw new Error('Modèle indisponible : ' + file);
	return new Uint8Array(await res.arrayBuffer());
}

async function convert(audio: Float32Array, engine: Engine) {
	const gpu = engine === 'gpu';
	report({
		state: 'progress',
		label: 'Chargement de Transkun V2',
		percent: 5,
		engine: gpu ? undefined : engine
	});
	const { env, InferenceSession, Tensor } = gpu
		? await import('onnxruntime-web/webgpu')
		: await import('onnxruntime-web/wasm');
	env.wasm.wasmPaths = { wasm: new URL(gpu ? gpuWasm : cpuWasm, self.location.href).href };
	env.wasm.numThreads = self.crossOriginIsolated
		? Math.min(navigator.hardwareConcurrency || 1, 4)
		: 1;
	const [model, heads, windows, filters] = await Promise.all(
		['transkun.onnx', 'transkun-heads.onnx', 'windows.f32', 'freq2mels.f32'].map(load)
	);
	const extract = makeExtractor(new Float32Array(windows.buffer), new Float32Array(filters.buffer));
	const session = await InferenceSession.create(model, {
		// If WebGPU initialization fails, let the client explicitly restart on CPU.
		// With both providers listed, ONNX Runtime can silently remove WebGPU.
		executionProviders: [gpu ? 'webgpu' : 'wasm']
	});
	const attributes = await InferenceSession.create(heads, { executionProviders: ['wasm'] });
	const result = performanceBuilder(audio.length / rate);
	const step = Math.ceil((8 * rate) / hop);
	const segment = 16 * rate;

	// Keep the training window size even for short clips. A little silence
	// protects the first attack and lets the model see the final release.
	const padding = Math.round((3 * rate) / hop);
	const total = Math.max(
		1,
		Math.ceil((audio.length + padding * hop + rate - segment) / (step * hop)) + 1
	);
	for (let index = 0; index < total; index++) {
		const base = index * step - padding;
		const chunk = new Float32Array(segment);
		chunk.set(
			audio.subarray(Math.max(0, base * hop), base * hop + segment),
			Math.max(0, -base * hop)
		);
		// Also report work within a window so single-window clips progress too.
		function analysis(fraction: number) {
			report({
				state: 'progress',
				label: 'Analyse du piano',
				percent: 15 + Math.floor((80 * (index + fraction)) / total),
				engine
			});
		}
		analysis(0);
		const { data, frames } = extract(chunk);
		analysis(0.2);
		const { S, ctx } = await session.run({
			featuresBatch: new Tensor('float32', data, [1, frames, 229, 6])
		});
		analysis(0.85);
		const intervals = decode(S.data as Float32Array, frames, result.from);
		if (intervals.length) {
			const endpoints = endpointFeatures(intervals, ctx.data as Float32Array, frames);
			const { velLogits, ofRaw } = await attributes.run({
				attr: new Tensor('float32', endpoints, [intervals.length, 768])
			});
			result.append(
				intervals,
				velLogits.data as Float32Array,
				ofRaw.data as Float32Array,
				base,
				Math.round(segment / hop),
				step
			);
		} else result.from.fill(0);
	}
	const events = result.events();
	const notes = events.filter((e) => e.pitch > 0).length;
	if (!notes) {
		report({
			state: 'error',
			message: 'Aucune note de piano détectée. Essayez un extrait plus audible.'
		});
		return;
	}
	report({ state: 'done', midi: encodeMidi(events), events, engine });
}

self.onmessage = ({ data }: MessageEvent<{ audio: Float32Array; engine: Engine }>) => {
	void convert(data.audio, data.engine).catch((error: unknown) => {
		console.error(error);
		report({
			state: 'error',
			retryCPU: true,
			message:
				'Impossible de lancer la transcription. Vérifiez le chargement du modèle ou essayez un extrait plus court.'
		});
	});
};
