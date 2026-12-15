import { createHash } from 'node:crypto';
import { readFile, writeFile } from 'node:fs/promises';

const revision = 'b44598166715a50d863973a8ecbbdbbb392f08d6';
const files = {
	'transkun.onnx': '6d6960ecbce5c3d51051ebc1ebdeec4d3018ea6cfd360fb1ae96359aa7a075a3',
	'transkun-heads.onnx': 'f609f53fbb4df0a2165f941aff1d5a1c1063ba40aaa699365448dca5d9f3544d',
	'windows.f32': 'b059ebf1e5550a8186b120ddf3f068dd9075e72338051bcd0349c1f436ddb14f',
	'freq2mels.f32': '449f2a5269cde41f6705cfde7157240ce7c8930f20b50909d57e633395bbf0f4'
};

/** @param {Uint8Array} bytes */
const sha256 = (bytes) => createHash('sha256').update(bytes).digest('hex');
for (const [file, hash] of Object.entries(files)) {
	const path = new URL('../static/transkun/' + file, import.meta.url);
	const cached = await readFile(path).catch(() => null);
	if (cached && sha256(cached) === hash) continue;
	console.log('Téléchargement de ' + file);
	const response = await fetch(
		'https://huggingface.co/TuesdayCrowd/transkun-onnx/resolve/' + revision + '/' + file
	);
	if (!response.ok) throw new Error(file + ' : HTTP ' + response.status);
	const bytes = new Uint8Array(await response.arrayBuffer());
	if (sha256(bytes) !== hash) throw new Error('Empreinte SHA-256 incorrecte pour ' + file);
	await writeFile(path, bytes);
}
