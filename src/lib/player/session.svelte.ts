import { createContext } from 'svelte';
import { decodeAudio } from '../audio';
import { Drafts, newId, type Draft, type Result } from './drafts';
import type { MidiEditor } from './editor';

export type Recording = { file: File; samples: Float32Array };
type View = { position: number; zoom: number; speed: number; volume: number; mix: number };
const tabKey = 'piano2midi.draft';

function readView() {
	try {
		const view = JSON.parse(sessionStorage.getItem(tabKey + '.view') ?? 'null') as View | null;
		if (
			view &&
			[view.position, view.zoom, view.speed, view.volume, view.mix].every(Number.isFinite) &&
			view.zoom > 0 &&
			view.speed > 0
		)
			return view;
	} catch {
		// Invalid player preferences should never prevent recovery of a recording.
	}
}

export class Session {
	private store = new Drafts();
	private queue = Promise.resolve();
	private timer?: ReturnType<typeof setTimeout>;
	private pending?: () => Result;
	private current = $state.raw<Draft>();
	view?: View;

	recording?: Recording;
	editor?: MidiEditor;
	available = $state.raw<Draft[]>([]);
	busy = $state(true);
	restored = $state(0);
	notice = $state(false);
	failed = $state(false);
	saving = $state(false);
	warn = $state(false);
	edited = $state(false);

	get draft() {
		return this.current;
	}

	rememberView(view: View) {
		this.view = view;
		try {
			sessionStorage.setItem(tabKey + '.view', JSON.stringify(view));
		} catch {
			this.failed = true;
		}
	}

	async init() {
		try {
			this.available = await this.store.list();
			const id = sessionStorage.getItem(tabKey);
			const draft = this.available.find((d) => d.id === id);
			if (draft) {
				this.view = readView();
				await this.resume(draft);
			}
		} catch {
			this.failed = true;
		} finally {
			this.busy = false;
		}
	}

	async resume(draft: Draft) {
		this.busy = true;
		try {
			const file = draft.audio && (await this.store.audio(draft.id));
			if (file) this.recording = { file, samples: await decodeAudio(file) };
			else if (draft.audio) throw new Error('Missing audio');
			this.current = draft;
			this.available = this.available.filter((d) => d.id !== draft.id);
			this.edited = draft.edited;
			this.warn = !draft.downloaded;
			this.remember();
			this.restored++;
			this.notice = true;
			setTimeout(() => {
				this.notice = false;
			}, 3500);
			return true;
		} catch {
			this.failed = true;
			return false;
		} finally {
			this.busy = false;
		}
	}

	private remember() {
		try {
			if (this.current) sessionStorage.setItem(tabKey, this.current.id);
			else {
				sessionStorage.removeItem(tabKey);
				sessionStorage.removeItem(tabKey + '.view');
			}
		} catch {
			this.failed = true;
		}
	}

	remove(draft: Draft) {
		this.queue = this.queue
			.then(async () => {
				await this.store.remove(draft);
				this.available = await this.store.list();
			})
			.catch(() => {
				this.failed = true;
			});
	}

	clear() {
		if (this.current) this.remove(this.current);
		this.reset();
	}

	private reset() {
		this.notice = false;
		clearTimeout(this.timer);
		this.pending = undefined;
		this.current = undefined;
		this.view = undefined;
		this.editor = undefined;
		this.recording = undefined;
		this.warn = this.edited = this.saving = false;
		this.remember();
	}

	start(name: string, recording?: Recording, result?: Result) {
		this.flush();
		this.reset();
		this.recording = recording;
		this.current = {
			name,
			audio: !!recording,
			result,
			downloaded: !!result,
			edited: false,
			id: newId(),
			updated: 0
		};
		this.warn = !result;
		this.remember();
		this.save();
	}

	attachRecording(recording: Recording) {
		if (!this.current) return;
		this.recording = recording;
		this.current.audio = true;
		this.save(true);
	}

	complete(result: Result) {
		if (!this.current) return;
		this.current.result = result;
		this.warn = true;
		this.save();
	}

	change(editor: MidiEditor, snapshot: () => Result) {
		if (!this.current) return;
		this.editor = editor;
		// The editor tracks changes relative to the version loaded or downloaded.
		// Restoring a locally edited version must not mark that version as downloaded.
		this.edited = this.current.edited || editor.status.dirty;
		this.warn = !this.current.downloaded || this.edited;
		this.pending = snapshot;
		this.saving = true;
		clearTimeout(this.timer);
		this.timer = setTimeout(() => this.flush(), 500);
	}

	flush() {
		if (this.pending) this.save();
	}

	download() {
		if (!this.current) return;
		this.editor?.markSaved();
		this.current.downloaded = true;
		this.current.edited = this.edited = this.warn = false;
		this.save();
	}

	private save(replaceAudio = false) {
		clearTimeout(this.timer);
		const draft = this.current;
		if (!draft) return;
		if (this.pending) {
			draft.result = this.pending();
			this.pending = undefined;
		}
		const file = this.recording?.file;
		const snapshot = {
			audio: draft.audio,
			result: draft.result,
			edited: this.edited,
			downloaded: !this.warn
		};
		this.saving = true;
		const write = this.queue
			.then(async () => {
				const revision = await this.store.save({ ...draft, ...snapshot }, file, replaceAudio);
				Object.assign(draft, revision);
				if (this.current === draft) this.remember();
			})
			.catch(() => {
				this.failed = true;
			});
		this.queue = write;
		void write.then(() => {
			if (this.queue === write && !this.pending) this.saving = false;
		});
	}
}

export const [getSession, setSession] = createContext<Session>();
