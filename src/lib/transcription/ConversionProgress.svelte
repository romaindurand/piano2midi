<script lang="ts">
	import { untrack } from 'svelte';

	let {
		label,
		percent,
		oncomplete
	}: {
		label: string;
		percent: number;
		oncomplete: () => void;
	} = $props();

	let value = $state(0);
	let turn = $state(0);
	const digits = $derived(String(value).padStart(3));
	const next = $derived(String(value + 1).padStart(3));

	function animate() {
		const target = percent;
		const remaining = target - untrack(() => value);
		const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)');
		let frame = 0;
		let last: number | undefined;
		let pause: number | undefined;
		// Cap the speed at one integer per frame, even when the main thread stalls.
		const stepMs = Math.max(32, Math.min(150, 600 / Math.max(1, remaining)));

		function advance(now: number) {
			if (last !== undefined) turn += (now - last) / stepMs;
			last = now;
			if (turn >= 1) {
				value++;
				turn = 0;
			}
			if (value < target) frame = requestAnimationFrame(advance);
			else if (target === 100) pause = window.setTimeout(oncomplete, 160);
		}

		function jump() {
			cancelAnimationFrame(frame);
			clearTimeout(pause);
			value = target;
			turn = 0;
			if (target === 100) untrack(oncomplete);
		}

		// A CPU retry restarts the conversion at the model loading step.
		if (remaining <= 0 || reducedMotion.matches || document.hidden) jump();
		else frame = requestAnimationFrame(advance);
		document.addEventListener('visibilitychange', jump);
		reducedMotion.addEventListener('change', jump);
		return () => {
			cancelAnimationFrame(frame);
			clearTimeout(pause);
			document.removeEventListener('visibilitychange', jump);
			reducedMotion.removeEventListener('change', jump);
		};
	}
</script>

<h2>
	<span role="status">{label}</span>
	<span class="counter" aria-hidden="true" style:--turn={turn}>
		{#each [0, 1, 2] as i (i)}
			<span data-next={next[i]} class={['wheel', { rolling: turn > 0 && digits[i] !== next[i] }]}>
				<span>{digits[i]}</span>
			</span>
		{/each}
		<span class="unit">%</span>
	</span>
</h2>
<progress {@attach animate} max="100" {value} aria-label="Progression de la conversion"></progress>

<style>
	h2 {
		width: min(95%, 380px);
		margin-inline: auto;
		justify-content: space-between;
		text-align: left;
	}
	.counter {
		display: flex;
		flex-shrink: 0;
		align-items: center;
		font-variant-numeric: tabular-nums;
		letter-spacing: 0;
		color: var(--lime);
	}
	.unit {
		margin-left: 0.18em;
		font-size: 0.8em;
		line-height: 1;
	}
	.wheel {
		position: relative;
		overflow: hidden;
		width: 1ch;
		height: 1.25em;
		line-height: 1.25;
		text-align: center;
	}
	.wheel span {
		display: block;
	}
	.rolling span {
		transform: translateY(calc(-100% * var(--turn)));
		opacity: calc(1 - var(--turn));
	}
	.rolling::after {
		content: attr(data-next);
		position: absolute;
		inset: 0;
		transform: translateY(calc(100% * (1 - var(--turn))));
		opacity: var(--turn);
	}
</style>
