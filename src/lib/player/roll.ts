import { time } from '../audio';
import type { Edge } from './editor';
import { boundary, initialDivider, isLeft, keyCenter, type Divider } from './hands';
import {
	drawPedals,
	drawPedalKey,
	pedalModes,
	sustainSpans,
	type PedalMode,
	type PedalSpan
} from './pedal';
import type { Note, Score } from './score';
import type { Spectrogram } from './spectrogram';

const black = (pitch: number) => [1, 3, 6, 8, 10].includes(pitch % 12);
const names = ['Do', 'Do♯', 'Ré', 'Ré♯', 'Mi', 'Fa', 'Fa♯', 'Sol', 'Sol♯', 'La', 'La♯', 'Si'];
const color = (points: Divider, pitch: number, time: number) =>
	isLeft(points, pitch, time) ? '#60decf' : '#bcf879';
const visibleSeconds = 5;
export const noteName = (pitch: number, french = true) =>
	(french ? names : ['C', 'C♯', 'D', 'D♯', 'E', 'F', 'F♯', 'G', 'G♯', 'A', 'A♯', 'B'])[pitch % 12] +
	(Math.floor(pitch / 12) - 1);
export type Roll = ReturnType<typeof createRoll>;
export type Point = { x: number; y: number };

function keyboardRange(notes: Note[], width: number) {
	let low = 60,
		high = 64;
	for (const note of notes) {
		low = Math.min(low, note.pitch);
		high = Math.max(high, note.pitch);
	}
	// Keep a full piano on desktop. On narrow screens retain the whole
	// playable range of the song and a few neighbouring keys.
	let first = width >= 820 ? Math.min(low, 21) : Math.max(0, Math.min(low - 3, 45));
	let last = width >= 820 ? Math.max(high, 108) : Math.min(127, Math.max(high + 3, 79));
	if (black(first)) first--;
	if (black(last)) last++;
	const pitches = Array.from({ length: last - first + 1 }, (_, i) => i + first);
	const whites = pitches.filter((p) => !black(p)).length;
	return { first, pitches, whites };
}

function keyboard(
	{ first, pitches, whites }: ReturnType<typeof keyboardRange>,
	width: number,
	column: number
) {
	const whiteWidth = width / (whites + column);
	const origin = (0.5 - keyCenter(first)) * whiteWidth;
	const keys = pitches.map((pitch) => {
		const dark = black(pitch);
		const w = whiteWidth * (dark ? 0.63 : 1);
		const center = origin + keyCenter(pitch) * whiteWidth;
		return { pitch, dark, x: center - w / 2, w, center };
	});
	return { first, keys, whiteWidth, origin, pianoWidth: width - whiteWidth * column, whites };
}

export type Editable = Note | PedalSpan;

type RollOptions = {
	getDivider?: () => Divider;
	getSpectrogram?: () => Spectrogram | undefined;
	splitting?: boolean;
	getPedals?: () => Score['pedals'];
	pedalMode?: PedalMode;
};

export function createRoll(
	canvas: HTMLCanvasElement,
	notes: Note[],
	{
		getDivider = () => initialDivider,
		getSpectrogram,
		splitting = false,
		getPedals = () => [],
		pedalMode = 'off'
	}: RollOptions = {}
) {
	const ctx = canvas.getContext('2d')!;
	let width = 0,
		height = 0,
		line = 0,
		keyHeight = 0;
	let layout: ReturnType<typeof keyboard>;
	let range: ReturnType<typeof keyboardRange>;
	let pedals = getPedals();
	let spans = sustainSpans(pedals);
	let pedalProgress: number = pedalModes[pedalMode];
	let pedalFrame = 0;
	let current = 0;
	let rate = 1;
	let zoom = 1;
	let pixelsPerSecond = 0;
	let cursor = 0;
	let editing = false;
	let pressed: number | undefined;
	let selected: Editable | undefined;
	let preview: Editable | undefined;
	let draftDivider: Divider | undefined;
	const visible: { note: Editable; left: number; right: number; top: number; bottom: number }[] =
		[];

	function keyAt(x: number) {
		return layout.keys.reduce((a, b) => (Math.abs(a.center - x) <= Math.abs(b.center - x) ? a : b));
	}

	function blackHeight() {
		return keyHeight * 0.62;
	}

	function pianoKey({ x, y }: Point) {
		if (!layout || x < 0 || x >= layout.pianoWidth || y < line || y >= height) return;
		const covers = (key: (typeof layout.keys)[number]) => x >= key.x && x < key.x + key.w;
		if (y < line + blackHeight()) {
			const dark = layout.keys.find((key) => key.dark && covers(key));
			if (dark) return dark.pitch;
		}
		return layout.keys.find((key) => !key.dark && covers(key))?.pitch;
	}

	// Pointer events may skip entire keys. Sample each interval between
	// key boundaries, including the tips of the black keys on diagonal runs.
	function glide(from: Point, to: Point) {
		const dx = to.x - from.x,
			dy = to.y - from.y;
		const cuts = new Set([0, 1]);
		function cut(t: number) {
			if (t > 0 && t < 1) cuts.add(t);
		}
		if (dx)
			for (const { x, w } of layout.keys) {
				cut((x - from.x) / dx);
				cut((x + w - from.x) / dx);
			}
		if (dy) for (const y of [line, line + blackHeight(), height]) cut((y - from.y) / dy);
		const sorted = [...cuts].sort((a, b) => a - b);
		const path = sorted.slice(1).map((end, i) => {
			const t = (sorted[i] + end) / 2;
			return pianoKey({ x: from.x + t * dx, y: from.y + t * dy });
		});
		path.push(pianoKey(to));
		return path.filter((pitch, i) => i === 0 || pitch !== path[i - 1]);
	}

	// Use the very rectangles drawn on this frame, in CSS pixels. The start
	// of each note is the lower edge, nearest the keyboard.
	function hit(x: number, y: number, touch: boolean) {
		if (splitting || y < 0 || y >= line || x < 0 || x >= width) return;
		const pedal = x >= layout.pianoWidth;
		if (pedal && !editing) return;
		const contains = (pad: number, pitch?: number) =>
			visible.findLast(
				(b) =>
					('pitch' in b.note ? !pedal && (pitch === undefined || b.note.pitch === pitch) : pedal) &&
					x >= b.left - pad &&
					x <= b.right + pad &&
					y >= b.top - pad &&
					y <= b.bottom + pad
			);
		// The extra touch target must not cover an adjacent empty black key.
		const box = contains(0) ?? contains(touch ? 5 : 1, pedal ? undefined : keyAt(x).pitch);
		if (!box) return;
		const start = Math.abs(y - box.bottom),
			end = Math.abs(y - box.top);
		let edge: Edge | undefined;
		if (editing && Math.min(start, end) <= (touch ? 12 : 7)) edge = start < end ? 'start' : 'end';
		return { note: box.note, edge };
	}
	function splitPoint(x: number, y: number) {
		if (!splitting || !pixelsPerSecond || x < 0 || x >= layout.pianoWidth || y < 0 || y >= line)
			return;
		return {
			time: current + (line - y) / pixelsPerSecond,
			x: (x - layout.origin) / layout.whiteWidth
		};
	}
	function pointAt(x: number, y: number, touch: boolean) {
		if (!splitPoint(x, y)) return;
		let distance = touch ? 18 : 10;
		let target;
		for (const point of getDivider()) {
			if (point.time === 0 || point.time < current) continue;
			const dx = layout.origin + point.x * layout.whiteWidth - x;
			const dy = line - (point.time - current) * pixelsPerSecond - y;
			if (y + dy < 0) break;
			const d = Math.hypot(dx, dy);
			if (d < distance) {
				distance = d;
				target = { point, dx, dy };
			}
		}
		return target;
	}

	function drawDivider(points: Divider, until: number) {
		const px = (x: number) => layout.origin + x * layout.whiteWidth;
		const py = (time: number) => line - (time - current) * pixelsPerSecond;
		const visible = points.filter((p) => p.time >= current && p.time <= until);
		ctx.beginPath();
		ctx.moveTo(px(boundary(points, current)), line);
		for (const point of visible) ctx.lineTo(px(point.x), py(point.time));
		ctx.lineTo(px(boundary(points, until)), 0);
		ctx.strokeStyle = '#10141bba';
		ctx.lineWidth = 4;
		ctx.stroke();
		ctx.setLineDash([6, 4]);
		ctx.strokeStyle = '#fff';
		ctx.lineWidth = 2;
		ctx.stroke();
		ctx.setLineDash([]);
		ctx.fillStyle = '#fff';
		ctx.strokeStyle = '#171a20';
		for (const point of visible) {
			ctx.beginPath();
			ctx.arc(px(point.x), py(point.time), 5, 0, Math.PI * 2);
			ctx.fill();
			ctx.stroke();
		}
	}
	function insertion(x: number, y: number) {
		if (
			!editing ||
			!pixelsPerSecond ||
			x < 0 ||
			x >= width ||
			y < 0 ||
			y >= line ||
			hit(x, y, false)
		)
			return;
		const { keys, first } = layout;
		const start = current + (line - y) / pixelsPerSecond;
		if (x >= layout.pianoWidth) return { start };
		const key = keyAt(x);

		// Squared distance from the pointer to each note's vertical segment.
		// Work from the score, including notes outside the current viewport.
		let nearest: Note | undefined;
		let best = Infinity;
		for (const note of notes) {
			const dx = keys[note.pitch - first].center - x;
			const dy = Math.max(note.start - start, 0, start - note.end) * pixelsPerSecond;
			const distance = dx * dx + dy * dy;
			if (distance < best) {
				nearest = note;
				best = distance;
			}
		}
		return { pitch: key.pitch, start, nearest };
	}

	function box(
		x: number,
		y: number,
		w: number,
		h: number,
		r: number,
		fill: string | CanvasGradient
	) {
		ctx.fillStyle = fill;
		ctx.beginPath();
		ctx.roundRect(x, y, w, h, r);
		ctx.fill();
	}
	function register(
		note: Editable,
		x: number,
		y: number,
		w: number,
		h: number,
		gripColor?: string
	) {
		const bottom = y + h;
		visible.push({ note, left: x, right: x + w, top: y, bottom });
		if (editing) {
			if (note === selected) {
				ctx.strokeStyle = '#fff';
				ctx.lineWidth = 2;
				ctx.beginPath();
				ctx.roundRect(x - 1, y - 1, w + 2, h + 2, 4);
				ctx.stroke();
			}
			if (h >= 12) {
				const grip = Math.min(10, w * 0.65);
				for (const edge of [y + 3, bottom - 4]) {
					box(x + (w - grip) / 2, edge, grip, 1.5, 0.75, gripColor ?? '#15212999');
				}
			}
		}
	}

	function draw(position: number, speed = rate, magnification = zoom) {
		if (position < current) cursor = 0;
		current = position;
		rate = speed;
		zoom = magnification;
		if (!width || !height) return;
		while (cursor < notes.length && notes[cursor].end < position) cursor++;
		const { keys, first, whiteWidth, pianoWidth } = layout;
		// Speed changes the score time in view. Zoom alone changes the distance
		// travelled on screen during one second of playback.
		const ahead = (visibleSeconds * rate) / zoom;
		const scale = line / ahead;
		pixelsPerSecond = scale;
		ctx.clearRect(0, 0, width, height);
		ctx.save();
		ctx.beginPath();
		ctx.rect(0, 0, width, line);
		ctx.clip();
		const spectrum = getSpectrogram?.()?.draw(ctx, position, scale, line, layout) ?? 0;
		visible.length = 0;
		const pedalDown =
			pedalProgress > 0 &&
			drawPedals(
				ctx,
				spans,
				position,
				scale,
				line,
				pianoWidth,
				whiteWidth,
				Math.max(0, pedalProgress - 1),
				(span, y, h) => register(span, pianoWidth, y, width - pianoWidth, h),
				selected,
				preview
			);
		ctx.beginPath();
		ctx.rect(0, 0, pianoWidth, line);
		ctx.clip();

		if (spectrum < 1) {
			ctx.save();
			ctx.translate(-pianoWidth * spectrum, 0);
			for (const { dark, pitch, x, w } of keys) {
				if (dark) {
					ctx.fillStyle = '#00000021';
					ctx.fillRect(x, 0, w, line);
				} else if (pitch % 12 === 0 || pitch % 12 === 5) {
					ctx.fillStyle = pitch % 12 === 0 ? '#ffffff19' : '#ffffff09';
					ctx.fillRect(Math.round(x), 0, 1, line);
				}
			}
			ctx.font = '11px monospace';
			ctx.textAlign = 'left';
			// Keep the labels legible even when several minutes fit on screen.
			const step = Math.max(1, Math.ceil(20 / scale));
			for (
				let second = (Math.floor(position / step) + 1) * step;
				second <= position + ahead;
				second += step
			) {
				const y = Math.round(line - (second - position) * scale);
				ctx.fillStyle = '#ffffff10';
				ctx.fillRect(0, y, pianoWidth, 1);
				ctx.fillStyle = '#858994';
				ctx.fillText(time(second), 10, y - 7);
			}
			ctx.restore();
		}

		const points = draftDivider ?? getDivider();
		const active = new Map<number, string>();
		if (pressed !== undefined) active.set(pressed, color(points, pressed, current));
		for (let i = cursor; i < notes.length; i++) {
			const note = notes[i];
			if (note.start > position + ahead) break;
			const { pitch, start, end, velocity } =
				note === selected && preview && 'pitch' in preview ? preview : note;
			if (end <= position) continue;
			const key = keys[pitch - first];
			const w = Math.max(3, key.w - 2);
			const x = key.x + (key.w - w) / 2;
			const bottom = line - (start - position) * scale;
			const h = Math.max(5, (end - start) * scale - 2);
			const y = bottom - h;
			const tint = color(points, pitch, start);
			const down = start <= position;
			if (down) active.set(pitch, tint);
			const opacity = down ? 1 : 0.62 + (0.38 * velocity) / 127;
			ctx.globalAlpha = (1 - 0.6 * spectrum) * opacity;
			box(x, y, w, h, Math.min(4, w / 3), tint);
			if (spectrum > 0) {
				ctx.globalAlpha = 0.9 * spectrum;
				ctx.strokeStyle = '#09091c99';
				ctx.lineWidth = 3;
				ctx.stroke();
				ctx.strokeStyle = tint;
				ctx.lineWidth = 1.3;
				ctx.stroke();
				ctx.globalAlpha = opacity + (0.9 - opacity) * spectrum;
			}
			box(x + 1, y + 1, w - 2, Math.min(3, h - 2), 1, '#ffffff65');
			register(note, x, y, w, h, spectrum > 0.5 ? tint : undefined);
			if (w > 14 && h >= (editing ? 29 : 22)) {
				ctx.font = 'bold 10px sans-serif';
				ctx.fillStyle = spectrum > 0.5 ? '#ffffff' : '#0c191c';
				ctx.textAlign = 'center';
				const name = names[pitch % 12];
				if (ctx.measureText(name).width < w - 1) {
					const baseline = bottom - (editing ? 10 : 7);
					if (spectrum > 0.5) {
						ctx.strokeStyle = '#09091ccc';
						ctx.lineWidth = 2;
						ctx.strokeText(name, x + w / 2, baseline);
					}
					ctx.fillText(name, x + w / 2, baseline);
				}
			}
		}
		ctx.globalAlpha = 1;
		const fadeHeight = line * 0.18;
		const fade = ctx.createLinearGradient(0, 0, 0, fadeHeight);
		fade.addColorStop(0, '#111317db');
		fade.addColorStop(1, '#11131700');
		ctx.fillStyle = fade;
		ctx.fillRect(0, 0, pianoWidth, fadeHeight);
		if (splitting) drawDivider(points, position + ahead);
		ctx.restore();

		ctx.fillStyle = '#08090c';
		ctx.fillRect(0, line, width, keyHeight);
		for (const dark of [false, true]) {
			const h = dark ? blackHeight() : keyHeight - 3;
			const surface = ctx.createLinearGradient(0, line, 0, line + h);
			surface.addColorStop(0, dark ? '#07090e' : '#888c95');
			surface.addColorStop(0.21, dark ? '#14171e' : '#d7dae0');
			surface.addColorStop(0.93, dark ? '#24272f' : '#fbfbf9');
			surface.addColorStop(1, dark ? '#090a0d' : '#d4d7de');
			for (const key of keys) {
				if (key.dark !== dark) continue;
				const { pitch, x, w } = key;
				const down = active.get(pitch);
				const top = line + (down ? 2 : 0);
				if (dark) box(x - 1, line, w + 2, h + 3, 2, '#07090bb0');
				box(x + 0.55, top, w - 1.1, h, 2, down ?? surface);
				if (dark) box(x + 1.6, top + h - 5, w - 3.2, 2, 1, '#ffffff30');
				if (pitch % 12 === 0 && whiteWidth > 11) {
					ctx.fillStyle = down ? '#173322' : '#757a82';
					ctx.font = 'bold ' + Math.min(11, whiteWidth * 0.52) + 'px sans-serif';
					ctx.textAlign = 'center';
					ctx.fillText('C' + (pitch / 12 - 1), x + w / 2, top + h - 9);
				}
			}
		}
		ctx.fillStyle = '#bcf879a0';
		ctx.fillRect(0, line - 2, pianoWidth, 2);
		for (const [pitch, tint] of active) {
			const { x, w } = keys[pitch - first];
			const glow = ctx.createRadialGradient(x + w / 2, line, 0, x + w / 2, line, w * 2);
			glow.addColorStop(0, tint);
			glow.addColorStop(1, tint + '00');
			ctx.fillStyle = glow;
			ctx.fillRect(x - w * 2, line - w * 2, w * 5, w * 4);
			box(x, line - 2, w, 3, 1.5, 'white');
		}
		if (pedalProgress > 0) drawPedalKey(ctx, pianoWidth, whiteWidth, line, keyHeight, pedalDown);
	}
	function layoutKeyboard() {
		range = keyboardRange(notes, width);
		layout = keyboard(range, width, Math.min(1, pedalProgress));
		// Revealing the column should not move the time grid vertically.
		keyHeight = Math.round(Math.min(height * 0.32, Math.max(68, (width / layout.whites) * 5)));
		line = height - keyHeight;
	}
	function setPedalMode(mode: PedalMode) {
		cancelAnimationFrame(pedalFrame);
		const from = pedalProgress;
		const to = pedalModes[mode];
		const start = performance.now();
		const duration = matchMedia('(prefers-reduced-motion: reduce)').matches
			? 0
			: 280 * Math.abs(to - from);
		const animate = (now: number) => {
			const t = duration ? Math.min(1, Math.max(0, (now - start) / duration)) : 1;
			const previous = pedalProgress;
			// 0..1 slides the column in, 1..2 expands its background to the left.
			pedalProgress = t === 1 ? to : from + (to - from) * t * t * (3 - 2 * t);
			if (range && (previous < 1 || pedalProgress < 1))
				layout = keyboard(range, width, Math.min(1, pedalProgress));
			draw(current);
			if (t < 1) pedalFrame = requestAnimationFrame(animate);
		};
		animate(start);
	}
	function resize(rect: DOMRectReadOnly) {
		if (width === rect.width && height === rect.height) return;
		width = rect.width;
		height = rect.height;
		const ratio = Math.min(3, window.devicePixelRatio || 1);
		canvas.width = Math.round(width * ratio);
		canvas.height = Math.round(height * ratio);
		ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
		layoutKeyboard();
		draw(current);
	}
	// The same canvas is reattached when editing changes. Keep hit testing
	// available immediately, before the next ResizeObserver notification.
	resize(canvas.getBoundingClientRect());
	const observer = new ResizeObserver(([entry]) => resize(entry.contentRect));
	observer.observe(canvas);
	return {
		draw,
		setPedalMode,
		splitPoint,
		pointAt,
		previewDivider(points?: Divider) {
			draftDivider = points;
			draw(current);
		},
		hit,
		pianoKey,
		onPedalKey({ x, y }: Point) {
			return layout && x >= layout.pianoWidth && x < width && y >= line && y < height;
		},
		glide,
		press(pitch?: number) {
			pressed = pitch;
			draw(current);
		},
		insertion,
		edit(enabled: boolean, note?: Editable, draft?: Editable) {
			const updated = getPedals();
			if (updated !== pedals) {
				pedals = updated;
				spans = sustainSpans(updated);
			}
			editing = enabled;
			selected = note;
			preview = draft;
			// Redo may restore a pitch outside a newly narrowed mobile keyboard.
			if (layout && !draft && notes.some((n) => !layout.keys[n.pitch - layout.first]))
				layoutKeyboard();
			cursor = 0;
			draw(current);
		},
		get pixelsPerSecond() {
			return pixelsPerSecond;
		},
		destroy() {
			cancelAnimationFrame(pedalFrame);
			observer.disconnect();
		}
	};
}
