import { expect, it } from 'vitest';
import en from './locales/en.json';
import fr from './locales/fr.json';
import { noteName } from './player/roll';

it('provides both languages for every translation key', () => {
	expect(Object.keys(fr).sort()).toEqual(Object.keys(en).sort());
});

it('uses the customary note names in each language', () => {
	expect(noteName(60, true)).toBe('Do4');
	expect(noteName(60, false)).toBe('C4');
});
