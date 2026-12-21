import { z } from 'zod';
import { positiveAmountMinorSchema } from './accounts.ts';
import { isoDateInputSchema } from './dates.ts';
import { hasNoNul, noNulMessage } from './text.ts';

/**
 * The kinds of record. A refund is money back into an expense category, so it lowers what that
 * category spent. A transfer moves money between two of the person's accounts and has no category.
 */
export const RECORD_KINDS = ['expense', 'income', 'transfer', 'refund'] as const;
export const recordKindSchema = z.enum(RECORD_KINDS, 'Choose expense, income, transfer or refund');

export const DESCRIPTION_MAX_LENGTH = 200;

/** Empty, and `null`, become `null`: the record has no description. */
export const descriptionSchema = z
  .string()
  .trim()
  .max(DESCRIPTION_MAX_LENGTH, `Use at most ${DESCRIPTION_MAX_LENGTH} characters`)
  .refine(hasNoNul, noNulMessage)
  .nullable()
  .transform((description) => (description === '' ? null : description));

// `error`, not a bare message: a missing key is a type error, and a bare message would only cover
// a string that is not a uuid.
const accountIdSchema = z.uuid({ error: 'Choose an account' });
const categoryIdSchema = z.uuid({ error: 'Choose a category' });

const sharedFields = {
  date: isoDateInputSchema,
  /** Where the money left (expense, transfer) or arrived (income, refund). */
  accountId: accountIdSchema,
  /** Above zero. For a transfer, what left `accountId`, in its currency. */
  amountMinor: positiveAmountMinorSchema,
  description: descriptionSchema.optional(),
};

const categorizedInputSchema = z.strictObject({
  kind: z.enum(['expense', 'income', 'refund']),
  ...sharedFields,
  /** A category of the record's kind: an income category for income, an expense one for the rest. */
  categoryId: categoryIdSchema,
});

const transferInputSchema = z
  .strictObject({
    kind: z.literal('transfer'),
    ...sharedFields,
    toAccountId: accountIdSchema,
    /**
     * What arrived in `toAccountId`, in its currency. May be left out between accounts in one
     * currency, where it is what was sent. The API checks that, because it needs the currencies.
     */
    toAmountMinor: positiveAmountMinorSchema.optional(),
  })
  .refine((input) => input.accountId !== input.toAccountId, {
    path: ['toAccountId'],
    message: 'Choose two different accounts',
  });

/**
 * The body of `POST` and `PUT /api/records`. Strict objects refuse a `userId`, and a `categoryId`
 * on a transfer. The API reads the accounts for the rules that need them (currencies, opening dates).
 */
export const recordInputSchema = z.discriminatedUnion('kind', [categorizedInputSchema, transferInputSchema]);

/** The most days apart the two ends of a list request may be: a year, and a leap day. */
export const MAX_RECORDS_SPAN_DAYS = 366;

const DAY_MS = 24 * 60 * 60 * 1000;

/**
 * Whether two valid dates are at most `days` apart. For the refinements of the queries that take a
 * period: they run once both dates are valid, and Date.parse reads an ISO date as UTC.
 */
export function withinDays(from: string, to: string, days: number): boolean {
  return Math.round((Date.parse(to) - Date.parse(from)) / DAY_MS) <= days;
}

/** Whether two valid dates are at most `MAX_RECORDS_SPAN_DAYS` apart. */
export function withinAYear(from: string, to: string): boolean {
  return withinDays(from, to, MAX_RECORDS_SPAN_DAYS);
}

/**
 * The query string of `GET /api/records`: both ends included. At most a year at a time. Other
 * parameters are ignored: a query string changes nothing, so there is no `userId` to refuse.
 */
export const recordsQuerySchema = z
  .object({ from: isoDateInputSchema, to: isoDateInputSchema })
  .refine(({ from, to }) => to >= from, { path: ['to'], message: 'The end date is before the start date' })
  .refine(({ from, to }) => withinAYear(from, to), {
    path: ['to'],
    message: 'Ask for at most a year at a time',
  });

// The response schemas below are built from plain pieces. The API turns them into JSON Schema with
// z.toJSONSchema, which throws on a transform, so they must not reuse `descriptionSchema`.

/**
 * One shape everywhere: in the list, as the answer to a write, and as the body of an edit. It is
 * flat, not a union, so the JSON Schema is a plain object. A record has no currency of its own:
 * its amounts are in its accounts' currencies. `MoneyRecord`, not `Record`, which is TypeScript's.
 */
export const moneyRecordSchema = z.object({
  id: z.uuid(),
  kind: recordKindSchema,
  date: z.iso.date(),
  description: z.string().nullable(),
  accountId: z.uuid(),
  amountMinor: positiveAmountMinorSchema,
  /** `null` for a transfer, which has none. */
  categoryId: z.uuid().nullable(),
  /** The account a transfer arrived in. `null` for every other kind. */
  toAccountId: z.uuid().nullable(),
  /** What arrived, in `toAccountId`'s currency. `null` for every other kind. */
  toAmountMinor: positiveAmountMinorSchema.nullable(),
});

/** Body of GET /api/records. An object, so fields can be added later. */
export const recordsResponseSchema = z.object({
  records: z.array(moneyRecordSchema),
});

export type RecordKind = z.infer<typeof recordKindSchema>;
export type RecordInput = z.infer<typeof recordInputSchema>;
export type RecordsQuery = z.infer<typeof recordsQuerySchema>;
export type MoneyRecord = z.infer<typeof moneyRecordSchema>;
export type RecordsResponse = z.infer<typeof recordsResponseSchema>;
