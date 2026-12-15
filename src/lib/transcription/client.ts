import type { Engine, Update } from './worker';

export function transcribe(audio: Float32Array, update: (value: Update) => void) {
	let worker: Worker | undefined;
	let cancelled = false;

	function run(engine: Engine) {
		if (cancelled) return;
		worker = new Worker(new URL('./worker.ts', import.meta.url), { type: 'module' });
		const current = worker;
		function receive(data: Update) {
			if (cancelled || worker !== current) return;
			if (data.state !== 'progress') current.terminate();
			if (engine === 'gpu' && data.state === 'error' && data.retryCPU) run('cpu-fallback');
			else update(data);
		}
		current.onmessage = ({ data }: MessageEvent<Update>) => receive(data);
		current.onerror = () =>
			receive({
				state: 'error',
				retryCPU: true,
				message: 'Erreur du moteur de transcription. Réessayez avec un extrait plus court.'
			});
		current.postMessage({ audio, engine });
	}

	async function start() {
		const { gpu } = navigator as Navigator & { gpu?: { requestAdapter(): Promise<unknown> } };
		const adapter = await gpu?.requestAdapter().catch(() => null);
		run(adapter ? 'gpu' : 'cpu');
	}
	void start().catch(() =>
		update({ state: 'error', message: 'Ce navigateur ne permet pas la transcription locale.' })
	);
	return () => {
		cancelled = true;
		worker?.terminate();
	};
}
