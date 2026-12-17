<script lang="ts">
	import '@fontsource-variable/manrope';
	import './style.css';
	import { setContext, onMount, untrack } from 'svelte';
	import { ShieldCheck } from '@lucide/svelte';
	import { I18N_CONTEXT_KEY } from '@svelte-i18n/core';
	import { Session, setSession } from '#lib/player/session.svelte.js';
	import { beforeNavigate } from '$app/navigation';
	import favicon from '#lib/assets/favicon.svg';
	import type { LayoutProps } from './$types';

	const session = new Session();
	setSession(session);
	beforeNavigate(({ type, cancel }) => {
		session.flush();
		if (type === 'leave' && session.warn) cancel();
	});
	let { children, data }: LayoutProps = $props();
	setContext(
		I18N_CONTEXT_KEY,
		untrack(() => data.i18n)
	);
	onMount(() => {
		document.documentElement.lang = data.i18n.getLocale();
		void session.init();
	});
</script>

<svelte:head>
	<link rel="icon" href={favicon} />
</svelte:head>

<svelte:document
	onvisibilitychange={() => {
		if (document.hidden) session.flush();
	}}
/>
<svelte:window onpagehide={() => session.flush()} />

<div style="display: contents" inert={session.busy}>
	{#key session.restored}
		{@render children()}
	{/key}
</div>

{#if session.notice}
	<div class="restored" role="status">{data.i18n.t('Session restaurée.')}</div>
{/if}

<footer>
	<div><ShieldCheck size={17} />{data.i18n.t('Vos fichiers restent sur votre appareil.')}</div>
	{#if session.failed}
		<p role="alert">
			{data.i18n.t('Brouillon local indisponible. Téléchargez votre MIDI pour le conserver.')}
		</p>
	{:else}
		<p role="status">
			{session.busy
				? data.i18n.t('Chargement…')
				: session.saving
					? data.i18n.t('Enregistrement local…')
					: session.draft
						? data.i18n.t('Brouillon enregistré sur cet appareil.')
						: ''}
		</p>
		<p>
			{data.i18n.t('Audio et MIDI supprimés à la prochaine visite après 7 jours d’inactivité.')}
		</p>
	{/if}
</footer>

<style>
	.restored {
		position: fixed;
		inset: auto 0 24px;
		z-index: 20;
		pointer-events: none;
		margin: auto;
		width: fit-content;
		background: #202224;
		color: var(--lime);
		border: 1px solid var(--border);
		padding: 10px 18px;
		border-radius: 12px;
		font-size: 14px;
	}
	footer {
		flex-direction: column;
		text-align: center;
		padding: 0 12px;
	}
	footer div {
		display: flex;
		align-items: center;
		gap: 7px;
	}
	footer p:empty {
		display: none;
	}
	[role='alert'] {
		color: #ffb5a4;
	}
</style>
