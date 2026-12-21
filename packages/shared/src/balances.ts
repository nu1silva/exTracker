import { z } from 'zod';
import { isoDateInputSchema } from './dates.ts';

/**
 * The most dates one request may ask for: the end of the month before and each day of a month of 31
 * days, which is 32, for the dashboard's line by day (D6 of phase 1.9). A year's period needs
 * thirteen: the end of the month before and the end of each month (D6 of phase 1.8).
 */
export const MAX_BALANCE_DATES = 32;

/**
 * The query string of `GET /api/balances`: `at=2025-11-30,2025-12-31`, the dates whose end the
 * balances are for. A date given twice is asked once. Other parameters are ignored: a query string
 * changes nothing, so there is no `userId` to refuse. It splits with a transform, which is fine for
 * a request: only the response schemas go through `z.toJSONSchema`.
 */
export const balancesQuerySchema = z.object({
  at: z
    .string()
    .transform((list) => [...new Set(list.split(','))])
    .pipe(
      z
        .array(isoDateInputSchema)
        .min(1, 'Ask for at least one date')
        .max(MAX_BALANCE_DATES, `Ask for at most ${MAX_BALANCE_DATES} dates at a time`),
    ),
});

// The response schemas below are built from plain pieces. The API turns them into JSON Schema with
// z.toJSONSchema, which throws on a transform.

/** What one account held at the end of one date, in its own currency. */
export const balanceAtSchema = z.object({
  date: z.iso.date(),
  accountId: z.uuid(),
  /** Can be below zero. A sum, so not bounded by `MAX_AMOUNT_MINOR`. */
  balanceMinor: z.int(),
});

/**
 * Body of GET /api/balances. An account has no row for a date before its opening date, because
 * nothing is known of it then; an archived account has rows, as it has records.
 */
export const balancesResponseSchema = z.object({
  balances: z.array(balanceAtSchema),
});

export type BalancesQuery = z.infer<typeof balancesQuerySchema>;
export type BalanceAt = z.infer<typeof balanceAtSchema>;
export type BalancesResponse = z.infer<typeof balancesResponseSchema>;
