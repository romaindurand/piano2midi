import { createI18n } from '@svelte-i18n/core';
import en from '#lib/locales/en.json';
import fr from '#lib/locales/fr.json';

function preferredLocale() {
	if (typeof document === 'undefined') return 'en';
	const saved = document.cookie
		.split('; ')
		.find((cookie) => cookie.startsWith('lang='))
		?.slice(5);
	if (saved === 'en' || saved === 'fr') return saved;
	return navigator.language.toLowerCase().startsWith('fr') ? 'fr' : 'en';
}

export const load = async () => ({
	i18n: await createI18n({
		locales: ['en', 'fr'],
		locale: preferredLocale(),
		fallbackLocale: 'en',
		dictionaries: { en, fr: { ...en, ...fr } }
	})
});
