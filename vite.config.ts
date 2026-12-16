import { statSync } from 'node:fs';
import { modelFiles } from './src/lib/transcription/assets.ts';
import { defineConfig } from 'vitest/config';
import { playwright } from '@vitest/browser-playwright';
import adapter from '@sveltejs/adapter-static';
import type { Connect } from 'vite';
import { sveltekit } from '@sveltejs/kit/vite';

// Workers also need COEP to use shared memory for parallel inference.
const isolation: Connect.NextHandleFunction = (_req, response, next) => {
	response.setHeader('Cross-Origin-Opener-Policy', 'same-origin');
	response.setHeader('Cross-Origin-Embedder-Policy', 'require-corp');
	next();
};

// Fetch streams contain decoded bytes even when the server compresses the response.
const modelSize = modelFiles.reduce(
	(sum, file) => sum + (statSync('static/transkun/' + file, { throwIfNoEntry: false })?.size ?? 0),
	0
);
const runtimeSize = (suffix: string) =>
	statSync(
		new URL(import.meta.resolve('onnxruntime-web/ort-wasm-simd-threaded' + suffix + '.wasm'))
	).size;

export default defineConfig({
	define: {
		__TRANSKUN_BYTES__: JSON.stringify({
			cpu: modelSize + runtimeSize(''),
			gpu: modelSize + runtimeSize('.asyncify')
		})
	},
	worker: { format: 'es' },
	optimizeDeps: {
		include: ['fft.js', 'midi-file', 'onnxruntime-web/wasm', 'onnxruntime-web/webgpu']
	},
	plugins: [
		{
			name: 'cross-origin-isolation',
			configureServer(server) {
				server.middlewares.use(isolation);
			},
			configurePreviewServer(server) {
				server.middlewares.use(isolation);
			}
		},
		sveltekit({
			compilerOptions: {
				// Force runes mode for the project, except for libraries. Can be removed in svelte 6.
				runes: ({ filename }) =>
					filename.split(/[/\\]/).includes('node_modules') ? undefined : true,
				experimental: { async: true }
			},

			adapter: adapter(),
			experimental: { remoteFunctions: true }
		})
	],
	test: {
		expect: { requireAssertions: true },
		projects: [
			{
				extends: './vite.config.ts',
				test: {
					name: 'client',
					browser: {
						enabled: true,
						provider: playwright(),
						instances: [{ browser: 'chromium', headless: true }]
					},
					include: ['src/**/*.svelte.{test,spec}.{js,ts}'],
					exclude: ['src/lib/server/**']
				}
			},

			{
				extends: './vite.config.ts',
				test: {
					name: 'server',
					environment: 'node',
					include: ['src/**/*.{test,spec}.{js,ts}'],
					exclude: ['src/**/*.svelte.{test,spec}.{js,ts}']
				}
			}
		]
	}
});
