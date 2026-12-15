import type { Score } from './score';

export const pedalModes = { off: 0, discreet: 1, extended: 2 } as const;
export type PedalSpan = { start: number; end: number };
export type PedalMode = keyof typeof pedalModes;
const amber = '#ffb65c';

// One sustain lane for all channels, without stacking translucent rectangles
// when several channels hold the pedal at the same time.
export function sustainSpans(pedals: Score['pedals']) {
	const spans: PedalSpan[] = [];
	for (const { start, end } of [...pedals].sort((a, b) => a.start - b.start)) {
		if (end <= start) continue;
		const last = spans.at(-1);
		if (last && last.end > start) last.end = Math.max(last.end, end);
		else spans.push({ start, end });
	}
	return spans;
}

export function drawPedals(
	ctx: CanvasRenderingContext2D,
	spans: ReturnType<typeof sustainSpans>,
	position: number,
	scale: number,
	line: number,
	x: number,
	width: number,
	extension: number,
	register: (span: PedalSpan, y: number, h: number) => void,
	selected?: PedalSpan,
	preview?: PedalSpan
) {
	ctx.fillStyle = '#ffb65c0d';
	ctx.fillRect(x, 0, width, line);
	ctx.fillStyle = '#ffb65c55';
	ctx.fillRect(x, 0, 1, line);
	let down = false;
	for (const span of spans) {
		const { start, end } = span === selected && preview ? preview : span;
		if (end <= position) continue;
		const bottom = line - (start - position) * scale;
		if (bottom <= 0) break;
		if (start <= position) down = true;
		const h = Math.max(4, (end - start) * scale - 2);
		const y = bottom - h;
		if (extension > 0) {
			ctx.fillStyle = '#ffb65c26';
			ctx.fillRect(x * (1 - extension), y, x * extension, h);
		}
		ctx.fillStyle = start <= position ? amber : '#ffb65cdb';
		ctx.beginPath();
		ctx.roundRect(x + 1, y, width - 2, h, 3);
		ctx.fill();
		ctx.fillStyle = '#ffffff52';
		if (width > 4) ctx.fillRect(x + 2, y + 1, width - 4, 2);
		register(span, y, h);
	}
	return down;
}

export function drawPedalKey(
	ctx: CanvasRenderingContext2D,
	x: number,
	width: number,
	line: number,
	height: number,
	down: boolean
) {
	ctx.save();
	ctx.translate(x, line);
	ctx.fillStyle = '#0b0b0c';
	ctx.fillRect(0, 0, width, height);
	ctx.fillStyle = down ? amber : '#3a3028';
	ctx.beginPath();
	ctx.roundRect(1, down ? 2 : 0, width - 2, height - 3, 2);
	ctx.fill();
	ctx.fillStyle = amber;
	ctx.fillRect(0, -2, width, 2);
	ctx.translate(width / 2, height - 10);
	ctx.rotate(-Math.PI / 2);
	ctx.font = 'bold ' + Math.min(width - 2, 11) + 'px sans-serif';
	ctx.textBaseline = 'middle';
	ctx.textAlign = 'left';
	ctx.fillStyle = down ? '#372514' : amber;
	ctx.fillText('Ped.', 0, 0);
	ctx.restore();
}
