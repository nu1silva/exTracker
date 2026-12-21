import { z } from 'zod';
import { isoDateInputSchema } from './dates.ts';
import { withinDays } from './records.ts';
import { currencyCodeSchema } from './settings.ts';

/**
 * The most days apart the two ends of `GET /api/daily-totals` may be. A month and the month before
 * it are 61 days apart at most, which is all the dashboard asks for (D5 of phase 1.9).
 */
export const MAX_DAILY_TOTALS_SPAN_DAYS = 62;

/**
 * The query string of `GET /api/daily-totals`: both dates included, at most
 * `MAX_DAILY_TOTALS_SPAN_DAYS` apart. Other parameters are ignored: a query string changes nothing,
 * so there is no `userId` to refuse.
 */
export const dailyTotalsQuerySchema = z
  .object({ from: isoDateInputSchema, to: isoDateInputSchema })
  .refine(({ from, to }) => to >= from, { path: ['to'], message: 'The end date is before the start date' })
  .refine(({ from, to }) => withinDays(from, to, MAX_DAILY_TOTALS_SPAN_DAYS), {
    path: ['to'],
    message: `Ask for at most ${MAX_DAILY_TOTALS_SPAN_DAYS} days at a time`,
  });

// The response schemas below are built from plain pieces. The API turns them into JSON Schema with
// z.toJSONSchema, which throws on a transform.

/**
 * What came in and what was spent on one day on one account. Transfers are in neither: they move
 * money between the person's own accounts. Currencies are never added together: `currency` is the
 * account's.
 */
export const dailyTotalSchema = z.object({
  date: z.iso.date(),
  accountId: z.uuid(),
  currency: currencyCodeSchema,
  /** The day's income. */
  incomeMinor: z.int(),
  /** The day's expenses less its refunds, so it is negative when the refunds are larger. */
  expenseMinor: z.int(),
});

/** Body of GET /api/daily-totals. A day and account with no income, expense or refund records has no row. */
export const dailyTotalsResponseSchema = z.object({
  dailyTotals: z.array(dailyTotalSchema),
});

export type DailyTotalsQuery = z.infer<typeof dailyTotalsQuerySchema>;
export type DailyTotal = z.infer<typeof dailyTotalSchema>;
export type DailyTotalsResponse = z.infer<typeof dailyTotalsResponseSchema>;
