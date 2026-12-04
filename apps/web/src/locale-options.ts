import { formatDate } from './dates.ts';
import { formatMoney } from './money.ts';

/**
 * The locales the Settings page offers, as language and region. The app's text is English: the
 * locale only decides how numbers and dates are written, how lists are joined and how names sort.
 * The API accepts any BCP 47 locale, so a server whose DEFAULT_LOCALE is not here still works.
 */
export const LOCALE_CHOICES = [
  'en-IE',
  'en-GB',
  'en-US',
  'de-DE',
  'de-AT',
  'nl-NL',
  'fr-FR',
  'es-ES',
  'it-IT',
  'pt-PT',
  'pt-BR',
  'sv-SE',
  'pl-PL',
] as const;

export interface LocaleOption {
  value: string;
  label: string;
}

/**
 * The choices labelled in English ("English (Ireland)"), sorted by label, plus `current` when it
 * is not among them, so a locale set some other way stays selectable. The default `dialect`
 * display would say "British English" beside "English (Ireland)", so ask for the standard one.
 */
export function localeOptions(current: string): LocaleOption[] {
  const names = new Intl.DisplayNames(['en'], { type: 'language', languageDisplay: 'standard' });
  const labelOf = (locale: string) => {
    try {
      return names.of(locale) ?? locale;
    } catch {
      return locale;
    }
  };
  const values: string[] = [...LOCALE_CHOICES];
  if (!values.includes(current)) values.push(current);
  const collator = new Intl.Collator('en');
  return values
    .map((value) => ({ value, label: labelOf(value) }))
    .sort((a, b) => collator.compare(a.label, b.label) || (a.value < b.value ? -1 : 1));
}

/** "€1,234.56 · 4 Dec 2026": an amount and a date the way this locale and currency write them. */
export function formatSample(locale: string, currency: string): string {
  return `${formatMoney(123456, currency, locale)} · ${formatDate('2026-12-04', locale)}`;
}
