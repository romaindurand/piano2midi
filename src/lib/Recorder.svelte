<script lang="ts">
	import { useI18n } from '#lib/i18n.js';
	const { t } = useI18n();
	import { onDestroy } from 'svelte';
	import { Mic, Square } from '@lucide/svelte';
	import { time, maxSeconds } from './audio';

	let {
		onrecord,
		onerror
	}: { onrecord: (file: File) => void; onerror: (message: string) => void } = $props();
	let status = $state<'idle' | 'pending' | 'recording'>('idle');
	let seconds = $state(0);
	let recorder: MediaRecorder | undefined;
	let timer: ReturnType<typeof setInterval>;
	let destroyed = false;

	function release() {
		clearInterval(timer);
		recorder?.stream.getTracks().forEach((track) => track.stop());
	}
	onDestroy(() => {
		destroyed = true;
		release();
	});

	async function start() {
		status = 'pending';
		onerror('');
		let stream: MediaStream | undefined;
		try {
			stream = await navigator.mediaDevices.getUserMedia({
				audio: { autoGainControl: false, noiseSuppression: false, echoCancellation: false }
			});
			if (destroyed) {
				stream.getTracks().forEach((track) => track.stop());
				return;
			}
			const capture = new MediaRecorder(stream);
			recorder = capture;
			const chunks: Blob[] = [];
			capture.ondataavailable = ({ data }) => chunks.push(data);
			capture.onstop = () => {
				release();
				if (destroyed) return;
				status = 'idle';
				onrecord(
					new File(
						chunks,
						t('Enregistrement.') + (capture.mimeType.includes('mp4') ? 'm4a' : 'webm'),
						{ type: capture.mimeType }
					)
				);
			};
			capture.start();
			status = 'recording';
			seconds = 0;
			timer = setInterval(() => {
				if (++seconds >= maxSeconds - 1) capture.stop();
			}, 1000);
		} catch {
			status = 'idle';
			stream?.getTracks().forEach((track) => track.stop());
			onerror('Microphone indisponible. Vérifiez les permissions et utilisez HTTPS ou localhost.');
		}
	}
</script>

<Mic color="var(--lime)" size={36} />
{#if status === 'recording'}
	<h2>{t('Enregistrement en cours ·')} {time(seconds)}</h2>
	<p>{t('Durée maximale de 10 minutes')}</p>
	<button class="primary" onclick={() => recorder?.stop()}>
		<Square size={15} fill="currentColor" />{t('Terminer')}
	</button>
{:else}
	<h2>{t('Enregistrez votre piano')}</h2>
	<p>{t('Placez le micro près du piano, dans un endroit calme.')}</p>
	<button class="primary" disabled={status === 'pending'} onclick={() => void start()}>
		<Mic size={17} />{status === 'pending'
			? t('Autorisez le micro…')
			: t('Démarrer l’enregistrement')}
	</button>
{/if}
