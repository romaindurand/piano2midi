import assert from 'node:assert/strict';
import { readFile, stat } from 'node:fs/promises';
import { chromium } from 'playwright';
import { parseMidi } from 'midi-file';
import { preview } from 'vite';

// Exercise the real packaged worker, WASM and ONNX files, including COEP.
const server = await preview({ preview: { host: '127.0.0.1', port: 0 } });
try {
	const browser = await chromium.launch();
	try {
		const page = await browser.newPage({ locale: 'fr-FR' });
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
		const language = page.getByRole('combobox', { name: 'Langue' });
		await language.selectOption('en');
		await page.getByRole('heading', { name: /Transcribe your piano music/ }).waitFor();
		assert.equal(await page.locator('html').getAttribute('lang'), 'en');
		await page.reload();
		await page.getByRole('combobox', { name: 'Language' }).waitFor();
		await page.getByRole('combobox', { name: 'Language' }).selectOption('fr');
		await page.getByRole('combobox', { name: 'Langue' }).waitFor();
		const drop = page.getByRole('group', { name: 'Zone de dépôt audio' });
		assert(await drop.isVisible());
		await page.setInputFiles('input[type=file]', 'static/prelude.mp3');
		await page.getByRole('button', { name: 'Convertir en MIDI' }).click();
		const engine = page.getByText('CPU · WebAssembly', { exact: true });
		await engine.waitFor();
		assert(await page.getByRole('progressbar').isVisible());
		assert(!(await drop.isVisible()));
		const link = page.getByRole('link', { name: 'Télécharger le MIDI' });
		await link.or(page.getByRole('alert')).waitFor({ timeout: 120_000 });
		assert(await link.isVisible(), await page.locator('body').innerText());
		assert(await engine.isVisible());
		const dropBox = await drop.boundingBox();
		const audioBox = await page.getByText('Audio original', { exact: true }).boundingBox();
		assert(dropBox && audioBox && dropBox.y + dropBox.height <= audioBox.y);
		assert.equal(
			await page.getByRole('button', { name: /Écouter le MIDI|Nouvelle conversion/ }).count(),
			0
		);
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

		// Hold the initial request open, fail it, and retry against the real build.
		const soundfont = '**/piano/SalamanderGrandPiano.sf2';
		const failure = Promise.withResolvers<void>();
		await page.route(
			soundfont,
			async (route) => {
				await failure.promise;
				await route.fulfill({ status: 503 });
			},
			{ times: 1 }
		);
		await page.getByRole('link', { name: 'Ouvrir dans le lecteur' }).click();
		const loader = page.getByText('Chargement du piano', { exact: true });
		await loader.waitFor();
		await page.keyboard.press('Space');
		assert(await page.locator('canvas').evaluate((el) => !!el.closest('[inert]')));
		failure.resolve();
		const retry = page.getByRole('button', { name: 'Réessayer' });
		await retry.waitFor();
		const loaded = page.waitForResponse(soundfont);
		await retry.click();
		const response = await loaded;
		assert(response.ok());
		const { size: bytes } = await stat('build/piano/SalamanderGrandPiano.sf2');
		assert(bytes >= 10_000_000 && bytes <= 20_000_000);
		await loader.waitFor({ state: 'hidden' });
		await page.getByRole('combobox', { name: 'Langue' }).selectOption('en');
		await page.getByRole('heading', { name: 'MIDI player' }).waitFor();
		await page.getByRole('combobox', { name: 'Language' }).selectOption('fr');
		await page.getByRole('heading', { name: 'Lecteur MIDI' }).waitFor();
		const mixButton = page.getByRole('button', { name: 'Mix', exact: true });
		const mix = page.getByRole('slider', { name: /Fondu/ });
		await mixButton.hover();
		await mix.waitFor();
		assert.equal(await mix.inputValue(), '50');
		const canvas = page.locator('canvas');
		const before = await canvas.evaluate((el: HTMLCanvasElement) => el.toDataURL());
		const keyboard = await canvas.boundingBox();
		assert(keyboard);
		const bottom = keyboard.y + keyboard.height;
		await page.mouse.move(keyboard.x + keyboard.width / 2, bottom - 35);
		await page.mouse.down();
		await page.mouse.move(keyboard.x + keyboard.width / 2 + 150, bottom - 5);
		assert.notEqual(await canvas.evaluate((el: HTMLCanvasElement) => el.toDataURL()), before);
		await page.mouse.up();
		assert.equal(await canvas.evaluate((el: HTMLCanvasElement) => el.toDataURL()), before);
		await page.getByRole('button', { name: 'Lecture', exact: true }).click();
		const pause = page.getByRole('button', { name: 'Pause', exact: true });
		await pause.waitFor();
		await page.waitForFunction(
			() =>
				Number(
					document.querySelector<HTMLInputElement>('[aria-label="Position de lecture"]')?.value
				) > 0.4
		);
		assert.notEqual(await canvas.evaluate((el: HTMLCanvasElement) => el.toDataURL()), before);
		const timeline = page.getByRole('slider', { name: 'Position de lecture' });
		const slow = page.getByRole('button', { name: 'Ralentir' });
		const fast = page.getByRole('button', { name: 'Accélérer' });
		const zoomIn = page.getByRole('button', { name: 'Zoomer', exact: true });
		const zoomOut = page.getByRole('button', { name: 'Dézoomer', exact: true });
		for (let i = 0; i < 10; i++) await slow.click();
		await page.getByRole('button', { name: 'Vitesse 50 %, revenir à 100 %' }).waitFor();
		await page.getByRole('button', { name: 'Plein écran', exact: true }).click();
		await page.waitForFunction(() => document.fullscreenElement?.tagName === 'SECTION');
		const exit = page.getByRole('button', { name: 'Quitter le plein écran' });
		await exit.waitFor();
		const top = await exit.boundingBox();
		const bar = await timeline.boundingBox();
		const roll = await canvas.boundingBox();
		assert(top && bar && roll && top.y + top.height <= bar.y && bar.y < roll.y);
		const measureRate = () =>
			timeline.evaluate(async (input: HTMLInputElement) => {
				// Compare two rendered frames so a timer cannot sample a stale playhead.
				const frame = () => new Promise<number>((resolve) => requestAnimationFrame(resolve));
				const start = await frame();
				const position = input.valueAsNumber;
				let now = start;
				while (now - start < 1000) now = await frame();
				return ((input.valueAsNumber - position) * 1000) / (now - start);
			});
		for (let i = 0; i < 20; i++) await zoomIn.click();
		const zoomReset = page.getByRole('button', { name: 'Zoom 200 %, revenir à 100 %' });
		assert(await zoomReset.isVisible());
		const ratio = await measureRate();
		assert(Math.abs(ratio - 0.5) < 0.1, 'Unexpected playback speed ' + ratio);
		await zoomReset.click();
		await page.getByRole('button', { name: 'Volume', exact: true }).hover();
		const volume = page.getByRole('slider', { name: 'Volume', exact: true });
		await volume.waitFor();
		const volumeBox = await volume.boundingBox();
		assert(volumeBox && volumeBox.height > volumeBox.width);
		await volume.press('End');
		assert.equal(await volume.inputValue(), '100');
		await exit.click();
		await page.waitForFunction(() => !document.fullscreenElement);
		await timeline.press('Home');
		assert(Number(await timeline.inputValue()) < 0.25);
		await mixButton.hover();
		const mixBox = await mix.boundingBox();
		assert(mixBox && mixBox.height > mixBox.width);
		await mixButton.click();
		assert.equal(await mix.inputValue(), '100');
		await mixButton.click();
		assert.equal(await mix.inputValue(), '0');
		await mixButton.click();
		assert.equal(await mix.inputValue(), '100');
		await mix.fill('25');
		assert.equal(await mix.inputValue(), '25');
		await mixButton.click();
		assert.equal(await mix.inputValue(), '100');
		await mix.press('Home');
		assert.equal(await mix.inputValue(), '0');
		await mix.press('End');
		assert.equal(await mix.inputValue(), '100');
		// Dragging freezes playback until release, then resumes from the new position.
		const bounds = await canvas.boundingBox();
		assert(bounds);
		const x = bounds.x + bounds.width / 2;
		const y = bounds.y + bounds.height / 4;
		const seconds = async () => Number(await timeline.inputValue());
		await page.mouse.move(x, y);
		await page.mouse.down();
		await page.mouse.move(x, y + 80, { steps: 4 });
		const held = await seconds();
		await page.waitForTimeout(150);
		assert.equal(await seconds(), held);
		await page.mouse.up();
		await page.waitForFunction(
			(t) => document.querySelector<HTMLInputElement>('.timeline')!.valueAsNumber > t + 0.1,
			held
		);
		await pause.click();

		// The same wheel distance covers half as much score time at half speed.
		await timeline.press('Home');
		const scroll = async () => {
			await page.mouse.move(x, y + 80);
			await page.mouse.wheel(0, -80);
			await page.waitForFunction(
				() => document.querySelector<HTMLInputElement>('.timeline')!.valueAsNumber > 0
			);
			return seconds();
		};
		const half = await scroll();
		await timeline.press('Home');
		await page.getByRole('button', { name: 'Vitesse 50 %, revenir à 100 %' }).click();
		const full = await scroll();
		assert(Math.abs(full - 2 * half) < 0.03);
		await page.mouse.down();
		await page.mouse.move(x, y);
		await page.waitForTimeout(120);
		await page.mouse.up();
		assert((await seconds()) < 0.02);
		assert(await page.getByRole('button', { name: 'Lecture', exact: true }).isVisible());
		// A slow single click steps once. A hold repeats up to the limit.
		await fast.click({ delay: 350 });
		assert(await page.getByRole('button', { name: 'Vitesse 105 %, revenir à 100 %' }).isVisible());
		for (const [button, label, rate] of [
			[fast, 'Vitesse 300', 3],
			[slow, 'Vitesse 5', 0.05],
			[zoomOut, 'Zoom 5', 1]
		] as const) {
			const reset = page.getByRole('button', { name: label + ' %, revenir à 100 %' });
			await button.hover();
			await page.mouse.down();
			await reset.waitFor({ timeout: 6500 });
			await page.mouse.up();
			assert(await button.isDisabled());
			await timeline.press('Home');
			await page.getByRole('button', { name: 'Lecture', exact: true }).click();
			await page.waitForTimeout(300);
			const actual = await measureRate();
			assert(
				Math.abs(actual - rate) < Math.max(0.025, rate * 0.1),
				`Unexpected playback speed during ${label}%: ${actual}`
			);
			await pause.click();
			await reset.click();
		}

		const spectrum = page.getByRole('button', { name: 'Spectrogramme' });
		const pedal = page.getByRole('button', { name: 'Affichage de la pédale' });
		assert.equal(await pedal.getAttribute('data-mode'), 'off');
		await pedal.click();
		assert.equal(await pedal.getAttribute('data-mode'), 'discreet');
		await pedal.press('Space');
		assert.equal(await pedal.getAttribute('data-mode'), 'extended');
		await pedal.press('Enter');
		assert.equal(await pedal.getAttribute('data-mode'), 'off');
		assert(await page.getByRole('button', { name: 'Lecture', exact: true }).isVisible());
		const edit = page.getByRole('button', { name: 'Mode édition' });
		assert.equal(await edit.getAttribute('aria-pressed'), 'false');
		await spectrum.click();
		for (const editing of ['true', 'false']) {
			await edit.click();
			assert.equal(await edit.getAttribute('aria-pressed'), editing);
			assert.equal(await spectrum.getAttribute('aria-pressed'), 'true');
		}

		// A standalone MIDI must not keep the previous recording in the mix.
		await page.setInputFiles('input[type=file]', {
			name: 'relecture.mid',
			mimeType: 'audio/midi',
			buffer: await readFile(await file.path())
		});
		await page.getByText('relecture', { exact: true }).waitFor();
		assert.equal(await mixButton.count(), 0);
		assert.equal(await spectrum.count(), 0);
		await page.getByRole('link', { name: 'Convertisseur' }).click();
		await link.waitFor();

		// Back from the player, keep the previous download if decoding fails.
		await drop.waitFor();
		const previous = await link.getAttribute('href');
		await page.setInputFiles('input[type=file]', {
			name: 'illisible.mp3',
			mimeType: 'audio/mpeg',
			buffer: Buffer.from('invalid')
		});
		await page.getByRole('alert').waitFor();
		assert.equal(await link.getAttribute('href'), previous);
		await drop.evaluate(async (element) => {
			const audio = await (await fetch('/prelude.mp3')).blob();
			const dataTransfer = new DataTransfer();
			dataTransfer.items.add(new File([audio], 'autre.mp3', { type: 'audio/mpeg' }));
			element.dispatchEvent(
				new DragEvent('drop', { dataTransfer, bubbles: true, cancelable: true })
			);
		});
		await page.getByText('autre.mp3', { exact: true }).waitFor();
		assert(await page.getByRole('button', { name: 'Convertir en MIDI' }).isVisible());
		await link.waitFor({ state: 'hidden' });
		assert(!(await engine.isVisible()));
		assert.deepEqual(unexpected, []);
		console.log('Conversion locale vérifiée sur le prélude,', notes.length, 'notes.');
	} finally {
		await browser.close();
	}
} finally {
	await server.close();
}
