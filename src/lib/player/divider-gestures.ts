import type { MidiEditor } from './editor';
import { updateDivider, type SplitPoint } from './hands';
import type { Roll } from './roll';

// Claim existing handles before the scrubber. Empty space remains draggable,
// and the scrubber reports a tap only if the pointer did not scroll the roll.
export function attachDividerGestures(
	canvas: HTMLCanvasElement,
	roll: Roll,
	editor: MidiEditor,
	begin: () => void,
	refresh: () => void
) {
	const controller = new AbortController();
	const { signal } = controller;
	let drag:
		| {
				id: number;
				x: number;
				y: number;
				dx: number;
				dy: number;
				point: SplitPoint;
				draft?: SplitPoint;
		  }
		| undefined;
	let tap: { point: SplitPoint; time: number } | undefined;

	function target(event: PointerEvent) {
		const rect = canvas.getBoundingClientRect();
		return roll.pointAt(
			event.clientX - rect.left,
			event.clientY - rect.top,
			event.pointerType === 'touch'
		);
	}

	function down(event: PointerEvent) {
		if (!event.isPrimary || event.defaultPrevented || drag) return;
		const handle = target(event);
		if (!handle) return;
		if (event.button !== 0 && !(event.button === 2 && event.pointerType === 'mouse')) return;
		event.preventDefault();
		begin();
		if (event.button === 2) {
			editor.split(undefined, handle.point);
			refresh();
			return;
		}
		canvas.setPointerCapture(event.pointerId);
		drag = { id: event.pointerId, x: event.clientX, y: event.clientY, ...handle };
		canvas.style.cursor = 'grabbing';
	}

	function move(event: PointerEvent) {
		if (!drag) {
			if (!event.buttons && target(event)) canvas.style.cursor = 'grab';
			return;
		}
		if (event.pointerId !== drag.id) return;
		if (
			!drag.draft &&
			Math.hypot(event.clientX - drag.x, event.clientY - drag.y) <
				(event.pointerType === 'touch' ? 6 : 2)
		)
			return;
		const rect = canvas.getBoundingClientRect();
		const next = roll.splitPoint(
			event.clientX - rect.left + drag.dx,
			event.clientY - rect.top + drag.dy
		);
		if (!next) return;
		const points = updateDivider(editor.score.divider, drag.point, next);
		if (points === editor.score.divider) return;
		drag.draft = next;
		roll.previewDivider(points);
	}

	function release(event: PointerEvent) {
		if (!drag || drag.id !== event.pointerId) return;
		const { point, draft } = drag;
		drag = undefined;
		canvas.style.cursor = '';
		if (draft) roll.previewDivider();
		if (event.type !== 'pointerup') return;
		if (draft) editor.split(draft, point);
		else if (event.pointerType === 'touch') {
			if (tap?.point !== point || event.timeStamp - tap.time > 350) {
				tap = { point, time: event.timeStamp };
				return;
			}
			editor.split(undefined, point);
		} else return;
		tap = undefined;
		refresh();
	}

	canvas.addEventListener('pointerdown', down, { signal });
	canvas.addEventListener('pointermove', move, { signal });
	canvas.addEventListener('pointerup', release, { signal });
	canvas.addEventListener('lostpointercapture', release, { signal });
	canvas.addEventListener('pointercancel', release, { signal });
	canvas.addEventListener('contextmenu', (event) => event.preventDefault(), { signal });
	canvas.addEventListener(
		'wheel',
		(event) => {
			if (drag) event.preventDefault();
		},
		{ signal, passive: false }
	);
	return {
		place: (x: number, y: number) => {
			tap = undefined;
			const point = roll.splitPoint(x, y);
			if (!point) return;
			begin();
			editor.split(point);
			refresh();
		},
		destroy() {
			controller.abort();
			if (drag && canvas.hasPointerCapture(drag.id)) canvas.releasePointerCapture(drag.id);
		}
	};
}
