import { z } from 'zod';
import { isoDateInputSchema } from './dates.ts';
import { currencyCodeSchema } from './settings.ts';
import { hasNoNul, noNulMessage } from './text.ts';

export const ACCOUNT_TYPES = ['checking', 'savings', 'wallet', 'cash', 'other'] as const;
export const accountTypeSchema = z.enum(ACCOUNT_TYPES);

export const ACCOUNT_NAME_MAX_LENGTH = 100;
export const INSTITUTION_MAX_LENGTH = 100;

/**
 * Largest amount one field may hold, in minor units: 99,999,999,999.99 in a currency with two.
 * Sums of many accounts then stay inside JavaScript's safe integers (about 9 * 10^15).
 */
export const MAX_AMOUNT_MINOR = 10 ** 13 - 1;

/** An amount in minor units (cents for EUR). It can be negative, for an overdrawn account. */
export const amountMinorSchema = z
  .int('Use a whole number of minor units')
  .min(-MAX_AMOUNT_MINOR, 'That amount is too large')
  .max(MAX_AMOUNT_MINOR, 'That amount is too large');

/**
 * An amount in minor units that is above zero: what a record moves. The record's kind gives the
 * direction, so the number itself is never negative. A zero amount means nothing happened.
 */
export const positiveAmountMinorSchema = z
  .int('Use a whole number of minor units')
  .min(1, 'Enter an amount above zero')
  .max(MAX_AMOUNT_MINOR, 'That amount is too large');

export const accountNameSchema = z
  .string()
  .trim()
  .min(1, 'Enter a name')
  .max(ACCOUNT_NAME_MAX_LENGTH, `Use at most ${ACCOUNT_NAME_MAX_LENGTH} characters`)
  .refine(hasNoNul, noNulMessage);

/** Empty, and `null`, become `null`: the account has no institution. */
export const institutionSchema = z
  .string()
  .trim()
  .max(INSTITUTION_MAX_LENGTH, `Use at most ${INSTITUTION_MAX_LENGTH} characters`)
  .refine(hasNoNul, noNulMessage)
  .nullable()
  .transform((institution) => (institution === '' ? null : institution));

/** What the add-account form sends. A body with any other key, such as `userId`, is refused. */
export const createAccountInputSchema = z.strictObject({
  name: accountNameSchema,
  institution: institutionSchema.optional(),
  type: accountTypeSchema,
  currency: currencyCodeSchema,
  /** The balance at the end of `openingDate`, as a bank statement shows it. */
  openingBalanceMinor: amountMinorSchema,
  openingDate: isoDateInputSchema,
});

/**
 * What the edit form sends. Only the fields it contains change. There is no `currency`: it cannot
 * change once the account exists, because every later record would change meaning.
 */
export const updateAccountInputSchema = createAccountInputSchema.omit({ currency: true }).partial();

// The response schemas below are built from plain pieces. The API turns them into JSON Schema with
// z.toJSONSchema, which throws on a transform, so they must not reuse `institutionSchema`.

export const accountSchema = z.object({
  id: z.uuid(),
  name: z.string(),
  institution: z.string().nullable(),
  type: accountTypeSchema,
  currency: currencyCodeSchema,
  openingBalanceMinor: amountMinorSchema,
  openingDate: z.iso.date(),
  /** The opening balance until records exist to add to it. */
  balanceMinor: z.int(),
  /**
   * Put away, with a zero balance: left out of the record form and the main lists, and kept with
   * its records. Still counted in the totals.
   */
  archived: z.boolean(),
});

/** The sum of the balances in one currency. There are no exchange rates, so currencies stay apart. */
export const accountTotalSchema = z.object({
  currency: currencyCodeSchema,
  balanceMinor: z.int(),
});

/** Body of GET /api/accounts. `totals` has one entry per currency, the base currency first. */
export const accountsResponseSchema = z.object({
  accounts: z.array(accountSchema),
  totals: z.array(accountTotalSchema),
});

export type AccountType = z.infer<typeof accountTypeSchema>;
export type CreateAccountInput = z.infer<typeof createAccountInputSchema>;
export type UpdateAccountInput = z.infer<typeof updateAccountInputSchema>;
export type Account = z.infer<typeof accountSchema>;
export type AccountTotal = z.infer<typeof accountTotalSchema>;
export type AccountsResponse = z.infer<typeof accountsResponseSchema>;
