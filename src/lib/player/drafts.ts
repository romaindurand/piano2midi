import { openDB, type DBSchema } from 'idb';
import type { Engine } from '../transcription/worker';

export type Result = {
	midi: Uint8Array<ArrayBuffer>;
	notes: number;
	pedals: number;
	engine?: Engine;
};

export type Draft = {
	id: string;
	updated: number;
	name: string;
	audio: boolean;
	result?: Result;
	downloaded: boolean;
	edited: boolean;
};

interface Database extends DBSchema {
	drafts: { key: string; value: Draft };
	audio: { key: string; value: File };
}

function open() {
	return openDB<Database>('piano2midi', 1, {
		upgrade(db) {
			db.createObjectStore('drafts', { keyPath: 'id' });
			db.createObjectStore('audio');
		}
	});
}

// getRandomValues is also available on local HTTP origins.
export function newId() {
	return crypto.getRandomValues(new Uint32Array(4)).join('-');
}

const lifetime = 7 * 24 * 60 * 60 * 1000;

export class Drafts {
	private connection?: ReturnType<typeof open>;

	private db() {
		return (this.connection ??= open());
	}

	async list() {
		const db = await this.db();
		const tx = db.transaction(['drafts', 'audio'], 'readwrite');
		const drafts = await tx.objectStore('drafts').getAll();
		const cutoff = Date.now() - lifetime;
		for (const { id, updated } of drafts) {
			if (updated >= cutoff) continue;
			await Promise.all([tx.objectStore('drafts').delete(id), tx.objectStore('audio').delete(id)]);
		}
		await tx.done;
		return drafts.filter((d) => d.updated >= cutoff).sort((a, b) => b.updated - a.updated);
	}

	async audio(id: string) {
		return (await this.db()).get('audio', id);
	}

	async remove(draft: Draft) {
		const db = await this.db();
		const tx = db.transaction(['drafts', 'audio'], 'readwrite');
		const store = tx.objectStore('drafts');
		const current = await store.get(draft.id);
		if (current?.updated === draft.updated) {
			await Promise.all([store.delete(draft.id), tx.objectStore('audio').delete(draft.id)]);
		}
		await tx.done;
	}

	// Duplicated tabs can inherit the same sessionStorage. Fork a stale
	// revision inside the transaction instead of overwriting newer edits.
	async save(draft: Draft, file?: File, replaceAudio = false) {
		const db = await this.db();
		const tx = db.transaction(['drafts', 'audio'], 'readwrite');
		const store = tx.objectStore('drafts');
		const current = await store.get(draft.id);
		const id = current && current.updated !== draft.updated ? newId() : draft.id;
		const updated = Math.max(Date.now(), draft.updated + 1);
		await Promise.all([
			file &&
				(replaceAudio || !current?.audio || current.id !== id) &&
				tx.objectStore('audio').put(file, id),
			store.put({ ...draft, id, updated }),
			tx.done
		]);
		return { id, updated };
	}
}
