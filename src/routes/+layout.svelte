<script lang="ts">
	import '@fontsource-variable/manrope';
	import './style.css';
	import { setSession } from '#lib/player/session.js';
	import favicon from '#lib/assets/favicon.svg';
	import type { LayoutProps } from './$types';

	setSession({});
	let { children }: LayoutProps = $props();
</script>

<svelte:head>
	<link rel="icon" href={favicon} />
</svelte:head>

{@render children()}
