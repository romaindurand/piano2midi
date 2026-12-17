<script lang="ts">
	import '@fontsource-variable/manrope';
	import './style.css';
	import { setContext, onMount, untrack } from 'svelte';
	import { ShieldCheck } from '@lucide/svelte';
	import { I18N_CONTEXT_KEY } from '@svelte-i18n/core';
	import { setSession } from '#lib/player/session.js';
	import favicon from '#lib/assets/favicon.svg';
	import type { LayoutProps } from './$types';

	setSession({});
	let { children, data }: LayoutProps = $props();
	setContext(
		I18N_CONTEXT_KEY,
		untrack(() => data.i18n)
	);
	onMount(() => {
		document.documentElement.lang = data.i18n.getLocale();
	});
</script>

<svelte:head>
	<link rel="icon" href={favicon} />
</svelte:head>

{@render children()}

<footer><ShieldCheck size={17} />{data.i18n.t('Vos fichiers restent sur votre appareil.')}</footer>
