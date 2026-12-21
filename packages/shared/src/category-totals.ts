import { z } from 'zod';
import { categoryKindSchema } from './categories.ts';
import { isoDateInputSchema } from './dates.ts';
import { withinAYear } from './records.ts';
import { currencyCodeSchema } from './settings.ts';

/**
 * The query string of `GET /api/category-totals`: both dates included, at most a year apart, as for
 * `GET /api/records`. Dates, not months, so a period can end today and the current month can be
 * compared with the month before up to the same day (D3, D8 of phase 1.8). Other parameters are
 * ignored: a query string changes nothing, so there is no `userId` to refuse.
 */
export const categoryTotalsQuerySchema = z
  .object({ from: isoDateInputSchema, to: isoDateInputSchema })
  .refine(({ from, to }) => to >= from, { path: ['to'], message: 'The end date is before the start date' })
  .refine(({ from, to }) => withinAYear(from, to), { path: ['to'], message: 'Ask for at most a year at a time' });

// The response schemas below are built from plain pieces. The API turns them into JSON Schema with
// z.toJSONSchema, which throws on a transform.

/**
 * What one category took or brought in, in one month, on one account. For an expense category it is
 * the expenses less the refunds; for an income category, the income. It is the record's own
 * category, so a subcategory is its own row, and the caller adds it to its parent. Transfers have no
 * category and are not in it. Currencies are never added together: `currency` is the account's.
 */
export const categoryTotalSchema = z.object({
  /** `2026-11`. */
  month: z.string(),
  accountId: z.uuid(),
  currency: currencyCodeSchema,
  /**
   * The category's kind, which a refund shares with the expense it lowers. Not `kind`, which is a
   * record's kind everywhere else.
   */
  categoryKind: categoryKindSchema,
  categoryId: z.uuid(),
  /** Negative when refunds in the month are larger than the expenses. A sum, so not bounded by `MAX_AMOUNT_MINOR`. */
  amountMinor: z.int(),
});

/** Body of GET /api/category-totals. A month, account and category with no records has no row. */
export const categoryTotalsResponseSchema = z.object({
  categoryTotals: z.array(categoryTotalSchema),
});

export type CategoryTotalsQuery = z.infer<typeof categoryTotalsQuerySchema>;
export type CategoryTotal = z.infer<typeof categoryTotalSchema>;
export type CategoryTotalsResponse = z.infer<typeof categoryTotalsResponseSchema>;
