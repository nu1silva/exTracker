/**
 * Today's date as the browser's user sees it, as YYYY-MM-DD. Not `toISOString()`: that gives the
 * UTC date, which is a day off for a few hours around midnight.
 */
export function todayIsoDate(now: Date = new Date()): string {
  const two = (n: number) => String(n).padStart(2, '0');
  return `${String(now.getFullYear()).padStart(4, '0')}-${two(now.getMonth() + 1)}-${two(now.getDate())}`;
}

/**
 * "1 Nov 2026" for "2026-11-01". A date without a time is UTC midnight when it is parsed, so it is
 * formatted in UTC: in local time it would show as 31 October west of Greenwich. A year before
 * 1000, which a date field passes through while someone types, keeps its four digits ("0026"),
 * so a half-typed year is not mistaken for a real one.
 */
export function formatDate(isoDate: string, locale: string): string {
  const date = new Date(`${isoDate}T00:00:00Z`);
  if (Number.isNaN(date.getTime())) return isoDate;
  const format = new Intl.DateTimeFormat(locale, { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' });
  return format
    .formatToParts(date)
    .map((part) => (part.type === 'year' ? part.value.padStart(4, '0') : part.value))
    .join('');
}
