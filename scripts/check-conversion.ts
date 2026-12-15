import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { chromium } from 'playwright';
import { parseMidi } from 'midi-file';
import { preview } from 'vite';

// Exercise the real packaged worker, WASM and ONNX files, including COEP.
const server = await preview({ preview: { host: '127.0.0.1', port: 0 } });
try {
	const browser = await chromium.launch();
	try {
		const page = await browser.newPage();
		await page.addInitScript(() => Object.defineProperty(navigator, 'gpu', { value: undefined }));
		const address = server.httpServer.address();
		assert(address && typeof address === 'object');
		const origin = 'http://127.0.0.1:' + address.port;
		const unexpected: string[] = [];
		page.on('request', (request) => {
			const url = new URL(request.url());
			if (url.protocol === 'data:' || url.protocol === 'blob:') return;
			if (request.method() !== 'GET' || url.origin !== origin) unexpected.push(request.url());
		});
		await page.goto(origin, { waitUntil: 'networkidle' });
		assert(await page.evaluate(() => crossOriginIsolated));
		await page.setInputFiles('input[type=file]', 'static/prelude.mp3');
		await page.getByRole('button', { name: 'Convertir en MIDI' }).click();
		const engine = page.getByText('CPU · WebAssembly', { exact: true });
		await engine.waitFor();
		assert(await page.getByRole('progressbar').isVisible());
		const link = page.getByRole('link', { name: 'Télécharger le MIDI' });
		await link.or(page.getByRole('alert')).waitFor({ timeout: 120_000 });
		assert(await link.isVisible(), await page.locator('body').innerText());
		assert(await engine.isVisible());
		const download = page.waitForEvent('download');
		await link.click();
		const file = await download;
		assert.equal(file.suggestedFilename(), 'prelude.mid');
		const track = parseMidi(await readFile(await file.path())).tracks[0];
		const notes = track.filter((event) => event.type === 'noteOn');
		assert(notes.length >= 30 && notes.length <= 37);
		assert.equal(notes.length, track.filter((event) => event.type === 'noteOff').length);
		assert.deepEqual(
			notes.slice(0, 5).map((event) => event.noteNumber),
			[48, 64, 67, 72, 76]
		);

		await page.getByRole('link', { name: 'Ouvrir dans le lecteur' }).click();
		const mix = page.getByRole('slider', { name: /Fondu/ });
		await mix.waitFor();
		assert.equal(await mix.inputValue(), '50');
		const soundfont = page.waitForResponse((response) =>
			response.url().endsWith('/RolandNicePiano.sf2')
		);
		const canvas = page.locator('canvas');
		const before = await canvas.evaluate((el: HTMLCanvasElement) => el.toDataURL());
		await page.getByRole('button', { name: 'Lecture', exact: true }).click();
		assert((await soundfont).ok());
		const pause = page.getByRole('button', { name: 'Pause', exact: true });
		await pause.waitFor();
		await page.waitForFunction(
			() =>
				Number(
					document.querySelector<HTMLInputElement>('[aria-label="Position de lecture"]')?.value
				) > 0.4
		);
		assert.notEqual(await canvas.evaluate((el: HTMLCanvasElement) => el.toDataURL()), before);
		await mix.press('Home');
		assert.equal(await mix.inputValue(), '0');
		await mix.press('End');
		assert.equal(await mix.inputValue(), '100');
		await pause.click();

		// A standalone MIDI must not keep the previous recording in the mix.
		await page.setInputFiles('input[type=file]', {
			name: 'relecture.mid',
			mimeType: 'audio/midi',
			buffer: await readFile(await file.path())
		});
		await page.getByText('relecture', { exact: true }).waitFor();
		assert.equal(await mix.count(), 0);
		await page.getByRole('link', { name: 'Convertisseur' }).click();
		await link.waitFor();
		assert.deepEqual(unexpected, []);
		console.log('Conversion locale vérifiée sur le prélude,', notes.length, 'notes.');
	} finally {
		await browser.close();
	}
} finally {
	await server.close();
}
