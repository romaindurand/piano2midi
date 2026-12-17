import { expect, it, vi } from 'vitest';
import { Drafts } from './drafts';
import { MidiEditor } from './editor';
import { example } from './example';
import { Session } from './session.svelte';

it('restores edited MIDI, keeps download state separate and flushes before navigation', async () => {
	const session = new Session();
	await session.init();
	const editor = new MidiEditor(example());
	const snapshot = () => ({
		midi: editor.exportMidi(),
		notes: editor.score.notes.length,
		pedals: editor.score.pedals.length
	});
	session.start('study', undefined, snapshot());
	expect(session.warn).toBe(false);
	editor.change(editor.score.notes[0], null);
	session.change(editor, snapshot);
	expect(session.warn).toBe(true);
	editor.undo();
	session.change(editor, snapshot);
	expect(session.warn).toBe(false);
	editor.redo();
	session.change(editor, snapshot);
	session.flush();
	await vi.waitFor(() => expect(session.saving).toBe(false));
	expect(session.failed).toBe(false);
	const restored = new Session();
	await restored.init();
	expect(restored.draft?.result).toEqual(snapshot());
	expect(restored.warn).toBe(true);
	expect(restored.edited).toBe(true);
	restored.download();
	expect(restored.warn).toBe(false);
	await vi.waitFor(() => expect(restored.saving).toBe(false));
	const downloaded = new Session();
	await downloaded.init();
	expect(downloaded.warn).toBe(false);
	expect(downloaded.edited).toBe(false);
	downloaded.clear();
});

it('keeps concurrent edits separate and expires the corresponding audio with the draft', async () => {
	const store = new Drafts();
	const file = new File(['audio'], 'original.wav');
	const draft = {
		id: crypto.randomUUID(),
		name: 'study',
		updated: 0,
		audio: true,
		edited: false,
		downloaded: false
	};
	const first = { ...draft, ...(await store.save(draft, file)) };
	const [a, b] = await Promise.all([store.save(first, file), store.save(first, file)]);
	expect(a.id).not.toBe(b.id);
	expect((await store.audio(b.id))?.name).toBe(file.name);
	await store.remove(first);
	expect(await store.audio(first.id)).toBeDefined();
	const now = Date.now();
	const clock = vi.spyOn(Date, 'now').mockReturnValue(now + 8 * 86400000);
	try {
		expect(await store.list()).toEqual([]);
		expect(await store.audio(a.id)).toBeUndefined();
		expect(await store.audio(b.id)).toBeUndefined();
	} finally {
		clock.mockRestore();
	}
});
