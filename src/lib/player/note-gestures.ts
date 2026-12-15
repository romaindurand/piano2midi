import type { Edge, MidiEditor } from './editor';
import type { Editable, Point, Roll } from './roll';
import type { Note } from './score';

export type Selection = { note: Editable; x: number; y: number };

type Handlers = {
	play: (target?: number | Note) => void;
	begin: () => void;
	select: (selection: Selection) => void;
	refresh: () => void;
	change: (note: Editable, next: Editable | null) => void;
};

export function attachNoteGestures(
	canvas: HTMLCanvasElement,
	roll: Roll,
	editor: MidiEditor | undefined,
	handlers: Handlers
) {
	const controller = new AbortController();
	const { signal } = controller;
	let press: { id: number; pitch?: number; point?: Point } | undefined;
	let drag:
		{ id: number; x: number; y: number; note: Editable; edge?: Edge; draft?: Editable } | undefined;

	function insert(event: MouseEvent) {
		if (!editor || event.button !== 0 || drag) return;
		const rect = canvas.getBoundingClientRect();
		const target = roll.insertion(event.clientX - rect.left, event.clientY - rect.top);
		if (!target) return;
		handlers.begin();
		if (target.pitch === undefined) editor.addPedal(target.start);
		else if (!editor.add(target.pitch, target.start, target.nearest)) return;
		handlers.refresh();
	}

	// Touch browsers don't all synthesize dblclick. Only count completed
	// taps on the background so a swipe or a note selection cannot add notes.
	let tap: { x: number; y: number; time: number } | undefined;
	function touchClick(event: MouseEvent) {
		if (!(event instanceof PointerEvent) || event.pointerType !== 'touch' || hit(event)) {
			tap = undefined;
			return;
		}
		const { clientX: x, clientY: y, timeStamp: time } = event;
		if (tap && time - tap.time < 350 && Math.hypot(x - tap.x, y - tap.y) < 14) {
			tap = undefined;
			insert(event);
		} else tap = { x, y, time };
	}

	function point(event: PointerEvent) {
		const rect = canvas.getBoundingClientRect();
		return { x: event.clientX - rect.left, y: event.clientY - rect.top };
	}

	function hit(event: PointerEvent, { x, y } = point(event)) {
		return roll.hit(x, y, event.pointerType === 'touch');
	}

	function down(event: PointerEvent) {
		if (!event.isPrimary || press) return;
		const start = point(event);
		if (roll.onPedalKey(start)) {
			event.preventDefault();
			return;
		}
		const pitch = roll.pianoKey(start);
		if (pitch !== undefined && event.button === 0) {
			// Claim the entire gesture before the scrubber sees the press.
			event.preventDefault();
			press = { id: event.pointerId, point: start, pitch };
			handlers.play(pitch);
			roll.press(pitch);
			canvas.setPointerCapture(event.pointerId);
			return;
		}
		const target = hit(event, start);
		if (!target) return;
		if (editor && event.button === 2 && event.pointerType === 'mouse') {
			event.preventDefault();
			handlers.change(target.note, null);
			return;
		}
		if (event.button !== 0) return;
		press = { id: event.pointerId };
		if ('pitch' in target.note) {
			handlers.play(target.note);
			roll.press(target.note.pitch);
		}
		// In playback mode the scrubber still owns drags on the roll.
		if (!editor) return;
		event.preventDefault();
		handlers.begin();
		canvas.setPointerCapture(event.pointerId);
		drag = { id: event.pointerId, x: event.clientX, y: event.clientY, ...target };
		roll.edit(true, target.note);
	}

	function move(event: PointerEvent) {
		if (!press) {
			if (event.buttons) return;
			const at = point(event);
			if (roll.onPedalKey(at)) {
				canvas.style.cursor = 'default';
				return;
			}
			const target = hit(event, at);
			canvas.style.cursor = target?.edge
				? 'ns-resize'
				: target || roll.pianoKey(at) !== undefined
					? 'pointer'
					: '';
			return;
		}
		if (event.pointerId !== press.id) return;
		if (press.point) {
			const next = point(event);
			const previous = press.pitch;
			for (const pitch of roll.glide(press.point, next)) {
				if (pitch === press.pitch) continue;
				press.pitch = pitch;
				handlers.play(pitch);
			}
			press.point = next;
			if (previous !== press.pitch) roll.press(press.pitch);
			return;
		}
		if (!editor || !drag?.edge) return;
		const dy = event.clientY - drag.y;
		// A tap on a handle selects the note just like a tap on its body.
		if (!drag.draft && Math.abs(dy) < (event.pointerType === 'touch' ? 6 : 3)) return;
		const time = drag.note[drag.edge] - dy / roll.pixelsPerSecond;
		drag.draft =
			'pitch' in drag.note
				? editor.resize(drag.note, drag.edge, time)
				: editor.resizePedal(drag.note, drag.edge, time);
		roll.edit(true, drag.note, drag.draft);
	}

	function release(event: PointerEvent) {
		if (press?.id !== event.pointerId) return;
		if (press.point) handlers.play();
		press = undefined;
		roll.press();
		if (!drag) return;
		const { note, draft, x, y } = drag;
		drag = undefined;
		if (event.type !== 'pointerup') roll.edit(true);
		else if (draft) handlers.change(note, draft);
		else {
			const rect = canvas.getBoundingClientRect();
			handlers.select({ note, x: (x - rect.left) / rect.width, y: (y - rect.top) / rect.height });
		}
	}

	if (editor) {
		canvas.addEventListener('dblclick', insert, { signal });
		canvas.addEventListener('click', touchClick, { signal });
		canvas.addEventListener('contextmenu', (event) => event.preventDefault(), { signal });
	}
	canvas.addEventListener('pointerdown', down, { signal });
	canvas.addEventListener('pointermove', move, { signal });
	canvas.addEventListener('pointerup', release, { signal });
	canvas.addEventListener('pointercancel', release, { signal });
	canvas.addEventListener('lostpointercapture', release, { signal });
	canvas.addEventListener(
		'wheel',
		(event) => {
			if (drag) event.preventDefault();
		},
		{ passive: false, signal }
	);
	return () => {
		controller.abort();
		if (press) {
			if (press.point) handlers.play();
			if (canvas.hasPointerCapture(press.id)) canvas.releasePointerCapture(press.id);
		}
		canvas.style.cursor = '';
	};
}
