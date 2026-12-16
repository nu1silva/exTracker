import { describe, expect, it } from 'vitest';
import { z } from 'zod';
import { MAX_SPENDING_MONTHS, spendingQuerySchema, spendingResponseSchema, spendingRowSchema } from '../src/spending.ts';

const id = '0f1f3b2e-6b0a-4c55-9d6e-3f7a1d2b4c5e';

/** The first problem the way the API reports it: the field, then the message. */
function firstIssue(result: z.ZodSafeParseResult<unknown>) {
  if (result.success) throw new Error('Expected the parse to fail');
  const [issue] = result.error.issues;
  return `${issue?.path.join('.')}: ${issue?.message}`;
}

describe('spendingQuerySchema', () => {
  it('accepts one month and up to twelve, both ends included, also across a year', () => {
    expect(MAX_SPENDING_MONTHS).toBe(12);
    for (const [from, to] of [
      ['2026-11', '2026-11'],
      ['2026-01', '2026-12'],
      ['2026-06', '2027-05'],
      ['0001-01', '0001-12'],
      ['9999-12', '9999-12'],
    ] as const) {
      expect(spendingQuerySchema.parse({ from, to })).toEqual({ from, to });
    }
  });

  it('refuses an end before the start, and more than twelve months, across a year too', () => {
    expect(firstIssue(spendingQuerySchema.safeParse({ from: '2026-11', to: '2026-10' }))).toBe('to: The end month is before the start month');
    expect(firstIssue(spendingQuerySchema.safeParse({ from: '2026-12', to: '2025-12' }))).toBe('to: The end month is before the start month');
    expect(firstIssue(spendingQuerySchema.safeParse({ from: '2026-01', to: '2027-01' }))).toBe('to: Ask for at most a year at a time');
    expect(firstIssue(spendingQuerySchema.safeParse({ from: '2026-06', to: '2027-06' }))).toBe('to: Ask for at most a year at a time');
  });

  it('refuses a month that is not one, or a missing end', () => {
    expect(firstIssue(spendingQuerySchema.safeParse({ from: '2026-13', to: '2026-12' }))).toBe('from: Enter a valid month');
    expect(spendingQuerySchema.safeParse({ from: '2026-11' }).success).toBe(false);
    expect(spendingQuerySchema.safeParse({}).success).toBe(false);
  });

  it('ignores other keys, since a query string changes nothing', () => {
    expect(spendingQuerySchema.parse({ from: '2026-11', to: '2026-11', userId: id })).toEqual({ from: '2026-11', to: '2026-11' });
  });
});

describe('the response schemas', () => {
  const row = { month: '2026-11', categoryId: id, currency: 'EUR', amountMinor: 2250 };

  it('describe a row, and allow a negative amount and one above the largest single amount', () => {
    expect(spendingRowSchema.parse(row)).toEqual(row);
    expect(spendingRowSchema.safeParse({ ...row, amountMinor: -500 }).success).toBe(true);
    expect(spendingRowSchema.safeParse({ ...row, amountMinor: 10 ** 14 }).success).toBe(true);
    expect(spendingResponseSchema.parse({ spending: [row] })).toEqual({ spending: [row] });
  });

  it('refuse a fraction, a lowercase currency and an id that is not one', () => {
    expect(spendingRowSchema.safeParse({ ...row, amountMinor: 1.5 }).success).toBe(false);
    expect(spendingRowSchema.safeParse({ ...row, currency: 'eur' }).success).toBe(false);
    expect(spendingRowSchema.safeParse({ ...row, categoryId: 'food' }).success).toBe(false);
  });

  it('convert to JSON Schema', () => {
    expect(() => z.toJSONSchema(spendingRowSchema, { target: 'draft-7' })).not.toThrow();
    expect(() => z.toJSONSchema(spendingResponseSchema, { target: 'draft-7' })).not.toThrow();
  });
});
