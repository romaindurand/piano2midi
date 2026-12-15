// The roll moves down as time advances. Dragging follows the pointer, while
// scrolling up reveals later notes above the keyboard.
export function attachScrubber(
	canvas: HTMLCanvasElement,
	move: (pixels: number) => boolean,
	finish: () => void,
	tap?: (x: number, y: number) => void
) {
	const controller = new AbortController();
	const { signal } = controller;
	let drag:
		| { id: number; x: number; y: number; time: number; velocity: number; tapping: boolean }
		| undefined;
	let wheelTimeout: ReturnType<typeof setTimeout> | undefined;
	let frame = 0;

	function cancel() {
		clearTimeout(wheelTimeout);
		cancelAnimationFrame(frame);
		const id = drag?.id;
		drag = undefined;
		if (id !== undefined && canvas.hasPointerCapture(id)) canvas.releasePointerCapture(id);
	}

	function wheel(event: WheelEvent) {
		if (event.defaultPrevented || drag || event.ctrlKey || event.metaKey || !event.deltaY) return;
		event.preventDefault();
		cancel();
		const unit =
			event.deltaMode === WheelEvent.DOM_DELTA_LINE
				? 16
				: event.deltaMode === WheelEvent.DOM_DELTA_PAGE
					? canvas.clientHeight
					: 1;
		move(-event.deltaY * unit);
		wheelTimeout = setTimeout(finish, 100);
	}

	function down(event: PointerEvent) {
		if (event.defaultPrevented || !event.isPrimary || event.button !== 0 || drag) return;
		cancel();
		canvas.setPointerCapture(event.pointerId);
		drag = {
			id: event.pointerId,
			x: event.clientX,
			y: event.clientY,
			time: event.timeStamp,
			velocity: 0,
			tapping: !!tap
		};
	}

	function slide(event: PointerEvent) {
		if (!drag || drag.id !== event.pointerId) return;
		const delta = event.clientY - drag.y;
		if (drag.tapping) {
			if (Math.hypot(event.clientX - drag.x, delta) < (event.pointerType === 'touch' ? 8 : 4))
				return;
			drag.tapping = false;
		}
		if (!delta) return;
		const dt = Math.max(1, event.timeStamp - drag.time);
		const speed = Math.max(-2, Math.min(2, delta / dt));
		drag.velocity = move(delta) ? speed : 0;
		drag.time = event.timeStamp;
		drag.y = event.clientY;
	}

	function release(event: PointerEvent) {
		if (!drag || drag.id !== event.pointerId) return;
		if (drag.tapping && event.type === 'pointerup') {
			const rect = canvas.getBoundingClientRect();
			drag = undefined;
			tap?.(event.clientX - rect.left, event.clientY - rect.top);
			finish();
			return;
		}
		// Keep the throw short even after a fast flick (at most 65 CSS pixels).
		const velocity = drag.velocity * 0.5;
		const decayMs = 65;
		const idle = event.timeStamp - drag.time;
		drag = undefined;
		if (
			event.type !== 'pointerup' ||
			idle > 80 ||
			Math.abs(velocity) < 0.04 ||
			matchMedia('(prefers-reduced-motion: reduce)').matches
		) {
			finish();
			return;
		}

		// Integrate exponential decay in pixels, independently of the refresh rate.
		const start = performance.now();
		let previous = 1;
		const coast = (now: number) => {
			const decay = Math.exp(-Math.max(0, now - start) / decayMs);
			const distance = velocity * decayMs * (previous - decay);
			previous = decay;
			if ((distance && !move(distance)) || Math.abs(velocity * decay) < 0.025) finish();
			else frame = requestAnimationFrame(coast);
		};
		frame = requestAnimationFrame(coast);
	}

	canvas.addEventListener('wheel', wheel, { signal, passive: false });
	canvas.addEventListener('pointerdown', down, { signal });
	canvas.addEventListener('pointermove', slide, { signal });
	canvas.addEventListener('pointerup', release, { signal });
	canvas.addEventListener('pointercancel', release, { signal });
	canvas.addEventListener('lostpointercapture', release, { signal });
	return {
		cancel,
		destroy() {
			controller.abort();
			cancel();
		}
	};
}
