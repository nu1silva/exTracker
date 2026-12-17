import { z } from 'zod';

const isoDateMessage = 'Enter a valid date';

/**
 * A `YYYY-MM-DD` string, never passed through a time zone. z.iso.date() refuses 2026-02-30, but
 * accepts 0000-01-01, which Postgres cannot store (there is no year 0), so the database would
 * answer with an error and the API with a 500. Accounts use it for the opening date and records
 * for their date.
 */
export const isoDateInputSchema = z.iso.date(isoDateMessage).refine((date) => date >= '0001-01-01', isoDateMessage);

/**
 * The last date a record may have when `today` is the date now: the same day one year later, and
 * 28 February for 29 February. A typo in the year (2062 for 2026) would otherwise lower the balance
 * with a record nobody could find, as the Records tab shows one month at a time (D21 of phase 1.5).
 * The schema cannot see the clock, so callers give it today's date: the form the browser's, the API
 * tomorrow's in UTC, so no time zone is refused a day early.
 *
 * `today` must be a valid `YYYY-MM-DD`. Past year 9999 the answer stays at the last date a
 * `YYYY-MM-DD` can hold.
 */
export function latestRecordDate(today: string): string {
  const year = Number(today.slice(0, 4)) + 1;
  if (year > 9999) return '9999-12-31';
  const monthAndDay = today.slice(5);
  return `${String(year).padStart(4, '0')}-${monthAndDay === '02-29' ? '02-28' : monthAndDay}`;
}

/**
 * A month as it is written in an address and in a query: `2026-11`. From `0001-01`, because Postgres
 * has no year 0, as for `isoDateInputSchema`. The Records tab and the Budgets tab show one at a time.
 */
export const MONTH_PATTERN = /^(?!0000)\d{4}-(0[1-9]|1[0-2])$/;

export const isoMonthInputSchema = z.string().regex(MONTH_PATTERN, 'Enter a valid month');
