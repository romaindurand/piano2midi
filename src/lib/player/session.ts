import { createContext } from 'svelte';
import type { Update } from '../transcription/worker';

export type Recording = { file: File; samples: Float32Array };
export type Take = Recording & { result: Extract<Update, { state: 'done' }> };

// The common layout owns the take. No recording is serialized or persisted.
export const [getSession, setSession] = createContext<{ take?: Take }>();
