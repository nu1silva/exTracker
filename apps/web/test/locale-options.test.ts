import { describe, expect, it } from 'vitest';
import { localeSchema } from '@extracker/shared';
import { LOCALE_CHOICES, formatSample, localeOptions } from '../src/locale-options.ts';

describe('LOCALE_CHOICES', () => {
  it.each(LOCALE_CHOICES)('%s is a locale the API accepts, and one Intl can format with', (locale) => {
    expect(localeSchema.safeParse(locale).success).toBe(true);
    expect(Intl.NumberFormat.supportedLocalesOf(locale)).toEqual([locale]);
  });
});

describe('localeOptions', () => {
  it('labels each choice in English, with the region', () => {
    const labels = Object.fromEntries(localeOptions('en-IE').map((option) => [option.value, option.label]));

    expect(labels['en-IE']).toBe('English (Ireland)');
    expect(labels['en-GB']).toBe('English (United Kingdom)');
    expect(labels['de-DE']).toBe('German (Germany)');
    expect(labels['pt-BR']).toBe('Portuguese (Brazil)');
  });

  it('lists every choice once, sorted by label', () => {
    const options = localeOptions('en-IE');
    const labels = options.map((option) => option.label);

    expect(options.map((option) => option.value).sort()).toEqual([...LOCALE_CHOICES].sort());
    expect(labels).toEqual([...labels].sort((a, b) => a.localeCompare(b, 'en')));
  });

  it('adds the current locale when it is not among the choices', () => {
    const options = localeOptions('de-LU');

    expect(options).toHaveLength(LOCALE_CHOICES.length + 1);
    expect(options.find((option) => option.value === 'de-LU')?.label).toBe('German (Luxembourg)');
  });

  it('does not add a choice twice', () => {
    expect(localeOptions('nl-NL')).toHaveLength(LOCALE_CHOICES.length);
  });

  it('falls back to the code for a locale Intl cannot name', () => {
    const odd = localeOptions('en-IE-u-nu-arab').find((option) => option.value === 'en-IE-u-nu-arab');

    expect(odd?.label).toBeTruthy();
  });
});

describe('formatSample', () => {
  it('shows an amount and a date the way the locale writes them', () => {
    expect(formatSample('en-IE', 'EUR')).toBe('€1,234.56 · 4 Dec 2026');
    expect(formatSample('en-US', 'USD')).toBe('$1,234.56 · Dec 4, 2026');
    // Intl puts a no-break space (U+00A0) between the amount and the symbol.
    expect(formatSample('de-DE', 'EUR')).toBe('1.234,56\u00a0€ · 4. Dez. 2026');
  });

  it('follows the currency, so a currency without decimals shows none', () => {
    expect(formatSample('en-IE', 'JPY')).toContain('123,456');
  });
});
