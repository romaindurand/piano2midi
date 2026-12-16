import { expect, it, vi } from 'vitest';
import { render } from 'vitest-browser-svelte';
import ConversionProgress from './ConversionProgress.svelte';

it('rolls every integer upward in sync with the bar and keeps unchanged digits fixed', async () => {
	const oncomplete = vi.fn();
	const { container, rerender, unmount } = await render(ConversionProgress, {
		label: 'Analyse du piano',
		percent: 0,
		oncomplete
	});
	const bar = container.querySelector('progress')!;
	const counter = container.querySelector('.counter')!;
	const values: number[] = [];
	const observer = new MutationObserver(() => {
		if (bar.value !== values.at(-1)) values.push(bar.value);
	});
	observer.observe(bar, { attributes: true, attributeFilter: ['value'] });
	try {
		await rerender({ percent: 50 });
		await vi.waitFor(() => expect(bar.value).toBe(50), { timeout: 5000 });
		await rerender({ percent: 55 });
		await vi.waitFor(
			() => {
				const moving = counter.querySelectorAll('.rolling');
				expect(moving.length).toBe(1);
				const wheel = moving[0];
				const outgoing = getComputedStyle(wheel.firstElementChild!);
				const incoming = getComputedStyle(wheel, '::after');
				expect(Number(outgoing.opacity)).toBeLessThan(1);
				expect(Number(incoming.opacity)).toBeGreaterThan(0);
				expect(new DOMMatrix(outgoing.transform).m42).toBeLessThan(0);
				expect(new DOMMatrix(incoming.transform).m42).toBeGreaterThan(0);
			},
			{ interval: 16 }
		);
		await vi.waitFor(() => expect(bar.value).toBe(55), { timeout: 2000 });
		expect(counter.textContent?.trim()).toBe('55 %');
		expect(values.slice(-6)).toEqual([50, 51, 52, 53, 54, 55]);
		expect(oncomplete).not.toHaveBeenCalled();
		await rerender({ percent: 65 });
		await vi.waitFor(() => expect(bar.value).toBeGreaterThan(55));
		await rerender({ percent: 100 });
		await vi.waitFor(() => expect(oncomplete).toHaveBeenCalledOnce(), { timeout: 5000 });
		expect(values).toEqual(Array.from({ length: 100 }, (_, i) => i + 1));
		expect(counter.textContent?.trim()).toBe('100 %');
	} finally {
		observer.disconnect();
		await unmount();
	}
}, 12000);

it('resets on CPU retry and stops immediately when cancelled', async () => {
	const oncomplete = vi.fn();
	const { container, rerender, unmount } = await render(ConversionProgress, {
		label: 'Analyse du piano',
		percent: 15,
		oncomplete
	});
	const bar = container.querySelector('progress')!;
	await vi.waitFor(() => expect(bar.value).toBeGreaterThan(5), { timeout: 2000 });
	await rerender({ label: 'Chargement de Transkun V2', percent: 5 });
	expect(bar.value).toBe(5);
	expect(container.querySelector('.rolling')).toBeNull();
	await rerender({ percent: 100 });
	await vi.waitFor(() => expect(bar.value).toBeGreaterThan(5));
	await unmount();
	const stopped = bar.value;
	await new Promise(requestAnimationFrame);
	expect(bar.value).toBe(stopped);
	expect(oncomplete).not.toHaveBeenCalled();
});
