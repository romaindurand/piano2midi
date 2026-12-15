import type { MidiEvent } from 'midi-file';

// Horizontal distances are in white key widths from the B3/C4 boundary.
// Semitones are not equally spaced on a piano keyboard.
export type SplitPoint = { time: number; x: number };
export type Divider = readonly SplitPoint[];
export const initialDivider: Divider = [{ time: 0, x: 0 }];
const centers = [0.5, 1, 1.5, 2, 2.5, 3.5, 4, 4.5, 5, 5.5, 6, 6.5];

export function keyCenter(pitch: number) {
	return (Math.floor(pitch / 12) - 5) * 7 + centers[pitch % 12];
}

export function boundary(points: Divider, time: number) {
	let low = 0,
		high = points.length;
	while (low + 1 < high) {
		const mid = (low + high) >> 1;
		if (points[mid].time <= time) low = mid;
		else high = mid;
	}
	const a = points[low],
		b = points[high];
	return b ? a.x + (b.x - a.x) * ((time - a.time) / (b.time - a.time)) : a.x;
}

export function isLeft(points: Divider, pitch: number, time: number) {
	return keyCenter(pitch) < boundary(points, time);
}

export function updateDivider(points: Divider, from?: SplitPoint, to?: SplitPoint): Divider {
	if (from && (from === points[0] || !points.includes(from))) return points;
	if (to && (to.time <= 0 || !Number.isFinite(to.time) || !Number.isFinite(to.x))) return points;
	if (to && from && points.some((p) => p !== from && p.time === to.time)) return points;
	const next = points.filter((p) => p !== from && p.time !== to?.time);
	if (to) next.push(to);
	return next.sort((a, b) => a.time - b.time);
}

export function sameDivider(a: Divider, b: Divider) {
	return (
		a === b || (a.length === b.length && a.every((p, i) => p.time === b[i].time && p.x === b[i].x))
	);
}

// Store the editable curve alongside the two standard MIDI hand tracks.
const prefix = new TextEncoder().encode('\x7dPiano2MIDI:1:');
export function dividerEvent(points: Divider): MidiEvent {
	const bytes = new TextEncoder().encode(JSON.stringify(points));
	return { type: 'sequencerSpecific', deltaTime: 0, data: [...prefix, ...bytes] };
}

export function isDividerEvent(event: MidiEvent) {
	return event.type === 'sequencerSpecific' && prefix.every((byte, i) => event.data[i] === byte);
}

function isSplitPoint(value: unknown): value is SplitPoint {
	return (
		typeof value === 'object' &&
		value !== null &&
		'time' in value &&
		'x' in value &&
		typeof value.time === 'number' &&
		Number.isFinite(value.time) &&
		typeof value.x === 'number' &&
		Math.abs(value.x) <= 40
	);
}

export function readDivider(events: MidiEvent[]): Divider {
	const event = events.find(isDividerEvent);
	if (event?.type !== 'sequencerSpecific') return initialDivider;
	try {
		const data = Uint8Array.from(event.data).subarray(prefix.length);
		const points: unknown = JSON.parse(new TextDecoder().decode(data));
		if (
			Array.isArray(points) &&
			points.every(isSplitPoint) &&
			points[0]?.time === 0 &&
			points[0].x === 0 &&
			points.every((p, i) => !i || p.time > points[i - 1].time)
		)
			return points;
	} catch {
		// Invalid optional metadata must not prevent playback.
	}
	return initialDivider;
}
