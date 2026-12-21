/**
 * Today's date as the browser's user sees it, as YYYY-MM-DD. Not `toISOString()`: that gives the
 * UTC date, which is a day off for a few hours around midnight.
 */
export function todayIsoDate(now: Date = new Date()): string {
  const two = (n: number) => String(n).padStart(2, '0');
  return `${String(now.getFullYear()).padStart(4, '0')}-${two(now.getMonth() + 1)}-${two(now.getDate())}`;
}

/**
 * Yesterday's date as the browser's user sees it, as YYYY-MM-DD. The account form offers it as the
 * opening date: an opening balance is the balance at the end of its day, and a record must be after
 * that day (D2), so an account opened with today's date could take no record until tomorrow. Built
 * from the local date parts, so a day with 23 or 25 hours does not shift it.
 */
export function yesterdayIsoDate(now: Date = new Date()): string {
  return todayIsoDate(new Date(now.getFullYear(), now.getMonth(), now.getDate() - 1));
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

const two = (n: number) => String(n).padStart(2, '0');

function isoDateOf(date: Date): string {
  return `${String(date.getUTCFullYear()).padStart(4, '0')}-${two(date.getUTCMonth() + 1)}-${two(date.getUTCDate())}`;
}

/**
 * The date `days` after `isoDate` (before it, when negative), as YYYY-MM-DD. Counted in UTC on the
 * calendar date alone, so a day with 23 or 25 hours changes nothing. The dashboard's 30 days use it.
 */
export function addDays(isoDate: string, days: number): string {
  const [year = 0, month = 1, day = 1] = isoDate.split('-').map(Number);
  // setUTCFullYear, not Date.UTC: that reads the years 0 to 99 as 1900 to 1999.
  const date = new Date(0);
  date.setUTCFullYear(year, month - 1, day + days);
  return isoDateOf(date);
}

/** A month as it is written in an address: "2026-11". The one pattern is in shared, which the API reads queries with. */
export { MONTH_PATTERN } from '@extracker/shared';

/** "2026-11" for "2026-11-24". */
export function monthOf(isoDate: string): string {
  return isoDate.slice(0, 7);
}

/** The first and the last day of a month, both included: "2026-02" gives 2026-02-01 and 2026-02-28. */
export function monthRange(month: string): { from: string; to: string } {
  const [year = 0, number = 1] = month.split('-').map(Number);
  const last = new Date(0);
  last.setUTCFullYear(year, number, 0);
  return { from: `${month}-01`, to: isoDateOf(last) };
}

/** The month `n` months after `month` (before it, when negative), kept between the first and the last a date can hold. */
export function shiftMonth(month: string, n: number): string {
  const [year = 0, number = 1] = month.split('-').map(Number);
  const total = Math.min(Math.max(year * 12 + (number - 1) + n, 12), 9999 * 12 + 11);
  return `${String(Math.floor(total / 12)).padStart(4, '0')}-${two((total % 12) + 1)}`;
}

/** "November 2026" for "2026-11", in the person's language. */
export function formatMonth(month: string, locale: string): string {
  const date = new Date(`${month}-01T00:00:00Z`);
  if (Number.isNaN(date.getTime())) return month;
  return new Intl.DateTimeFormat(locale, { month: 'long', year: 'numeric', timeZone: 'UTC' }).format(date);
}

/** "Tuesday 24 November" for "2026-11-24": a day's heading on the Records tab. UTC, as formatDate is. */
export function formatDay(isoDate: string, locale: string): string {
  const date = new Date(`${isoDate}T00:00:00Z`);
  if (Number.isNaN(date.getTime())) return isoDate;
  return new Intl.DateTimeFormat(locale, { weekday: 'long', day: 'numeric', month: 'long', timeZone: 'UTC' }).format(date);
}

/** "Tuesday 24 November 2026": the day with its year, for a record's details. */
export function formatFullDay(isoDate: string, locale: string): string {
  const date = new Date(`${isoDate}T00:00:00Z`);
  if (Number.isNaN(date.getTime())) return isoDate;
  return new Intl.DateTimeFormat(locale, {
    weekday: 'long',
    day: 'numeric',
    month: 'long',
    year: 'numeric',
    timeZone: 'UTC',
  }).format(date);
}

/** "November" for "2026-11": a heading that already means this year. */
export function formatMonthName(month: string, locale: string): string {
  const date = new Date(`${month}-01T00:00:00Z`);
  if (Number.isNaN(date.getTime())) return month;
  return new Intl.DateTimeFormat(locale, { month: 'long', timeZone: 'UTC' }).format(date);
}

/** "Nov" for "2026-11": a label under a bar of a chart. */
export function formatShortMonth(month: string, locale: string): string {
  const date = new Date(`${month}-01T00:00:00Z`);
  if (Number.isNaN(date.getTime())) return month;
  return new Intl.DateTimeFormat(locale, { month: 'short', timeZone: 'UTC' }).format(date);
}

/** "Nov 2026" for "2026-11": the end of a chart's axis, where the year says which November. */
export function formatShortMonthYear(month: string, locale: string): string {
  const date = new Date(`${month}-01T00:00:00Z`);
  if (Number.isNaN(date.getTime())) return month;
  return new Intl.DateTimeFormat(locale, { month: 'short', year: 'numeric', timeZone: 'UTC' }).format(date);
}

/** "Wed 25 Nov" for "2026-11-25": the day the dashboard's line is on. UTC, as formatDate is. */
export function formatWeekdayDay(isoDate: string, locale: string): string {
  const date = new Date(`${isoDate}T00:00:00Z`);
  if (Number.isNaN(date.getTime())) return isoDate;
  return new Intl.DateTimeFormat(locale, { weekday: 'short', day: 'numeric', month: 'short', timeZone: 'UTC' }).format(date);
}

/** "30 November" for "2026-11-30": the day a sentence counts to. */
export function formatDayMonth(isoDate: string, locale: string): string {
  const date = new Date(`${isoDate}T00:00:00Z`);
  if (Number.isNaN(date.getTime())) return isoDate;
  return new Intl.DateTimeFormat(locale, { day: 'numeric', month: 'long', timeZone: 'UTC' }).format(date);
}

/** How many days "2026-02" has: 28, or 29 in a leap year. */
export function daysInMonth(month: string): number {
  return Number(monthRange(month).to.slice(8, 10));
}

/** "24 Nov" for "2026-11-24": a row in a short list, where the month is on screen already. */
export function formatShortDay(isoDate: string, locale: string): string {
  const date = new Date(`${isoDate}T00:00:00Z`);
  if (Number.isNaN(date.getTime())) return isoDate;
  return new Intl.DateTimeFormat(locale, { day: 'numeric', month: 'short', timeZone: 'UTC' }).format(date);
}
