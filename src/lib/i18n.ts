import { getContext } from 'svelte';
import { I18N_CONTEXT_KEY, type I18nInstance } from '@svelte-i18n/core';

export function useI18n() {
	return getContext<I18nInstance>(I18N_CONTEXT_KEY);
}
