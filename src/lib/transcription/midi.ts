import { writeMidi, type MidiEvent } from 'midi-file';
import type { PerformanceEvent } from './decode';

export function encodeMidi(events: PerformanceEvent[]) {
	// At 120 bpm, 500 ticks per beat gives exactly one millisecond per tick.
	const track: MidiEvent[] = [{ type: 'setTempo', microsecondsPerBeat: 500000, deltaTime: 0 }];
	for (const { pitch, start, end, velocity } of events) {
		const on = Math.round(start * 1000);
		const off = Math.max(on + 1, Math.round(end * 1000));
		if (pitch < 0) {
			track.push(
				{ type: 'controller', controllerType: -pitch, channel: 0, value: 127, deltaTime: on },
				{ type: 'controller', controllerType: -pitch, channel: 0, value: 0, deltaTime: off }
			);
		} else {
			track.push(
				{ type: 'noteOn', channel: 0, noteNumber: pitch, velocity, deltaTime: on },
				{ type: 'noteOff', channel: 0, noteNumber: pitch, velocity: 0, deltaTime: off }
			);
		}
	}
	track.sort((a, b) => a.deltaTime - b.deltaTime);
	for (let i = track.length - 1; i > 0; i--) track[i].deltaTime -= track[i - 1].deltaTime;
	track.push({ type: 'endOfTrack', deltaTime: 0 });
	return new Uint8Array(
		writeMidi({ header: { format: 0, numTracks: 1, ticksPerBeat: 500 }, tracks: [track] })
	);
}
