import { z } from 'zod';
import { isoMonthInputSchema } from './dates.ts';
import { currencyCodeSchema } from './settings.ts';

/** The most months one request may span, both ends included: a year, for the Analytics tab later. */
export const MAX_SPENDING_MONTHS = 12;

// Both months are valid by the time a refinement runs: year * 12 + month counts them from year 0.
function monthNumber(month: string) {
  return Number(month.slice(0, 4)) * 12 + Number(month.slice(5, 7));
}

/**
 * The query string of `GET /api/spending`: both months included, at most a year at a time. Other
 * parameters are ignored: a query string changes nothing, so there is no `userId` to refuse.
 */
export const spendingQuerySchema = z
  .object({ from: isoMonthInputSchema, to: isoMonthInputSchema })
  .refine(({ from, to }) => to >= from, { path: ['to'], message: 'The end month is before the start month' })
  .refine(({ from, to }) => monthNumber(to) - monthNumber(from) < MAX_SPENDING_MONTHS, {
    path: ['to'],
    message: 'Ask for at most a year at a time',
  });

// The response schemas below are built from plain pieces. The API turns them into JSON Schema with
// z.toJSONSchema, which throws on a transform.

/**
 * What one category spent in one month in one currency: expenses less refunds. It is the record's
 * own category, so a subcategory is its own row, and the caller adds it to its parent. The currency
 * is the one of the accounts the records are on, so currencies are never added together. Income and
 * transfers are not in it.
 */
export const spendingRowSchema = z.object({
  /** `2026-11`. */
  month: z.string(),
  categoryId: z.uuid(),
  currency: currencyCodeSchema,
  /** Negative when refunds in the month are larger than the expenses. A sum, so not bounded by `MAX_AMOUNT_MINOR`. */
  amountMinor: z.int(),
});

/** Body of GET /api/spending. A month, category and currency with no records has no row. */
export const spendingResponseSchema = z.object({
  spending: z.array(spendingRowSchema),
});

export type SpendingQuery = z.infer<typeof spendingQuerySchema>;
export type SpendingRow = z.infer<typeof spendingRowSchema>;
export type SpendingResponse = z.infer<typeof spendingResponseSchema>;
