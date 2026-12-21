import { describe, expect, it } from 'vitest';
import { z } from 'zod';
import { categoryTotalSchema, categoryTotalsQuerySchema, categoryTotalsResponseSchema } from '../src/category-totals.ts';
import { recordsQuerySchema, withinAYear } from '../src/records.ts';

const id = '0f1f3b2e-6b0a-4c55-9d6e-3f7a1d2b4c5e';

/** The first problem the way the API reports it: the field, then the message. */
function firstIssue(result: z.ZodSafeParseResult<unknown>) {
  if (result.success) throw new Error('Expected the parse to fail');
  const [issue] = result.error.issues;
  return `${issue?.path.join('.')}: ${issue?.message}`;
}

describe('withinAYear', () => {
  it('allows up to 366 days, so a leap year fits whole', () => {
    expect(withinAYear('2026-11-17', '2026-11-17')).toBe(true);
    expect(withinAYear('2024-01-01', '2024-12-31')).toBe(true);
    expect(withinAYear('2024-01-01', '2025-01-01')).toBe(true);
    expect(withinAYear('2024-01-01', '2025-01-02')).toBe(false);
  });
});

describe('categoryTotalsQuerySchema', () => {
  it('accepts one day and up to a year, both ends included, also across a year', () => {
    for (const [from, to] of [
      ['2026-11-17', '2026-11-17'],
      ['2025-12-01', '2026-11-17'],
      ['2026-01-01', '2026-12-31'],
      ['2024-01-01', '2025-01-01'],
      ['0001-01-01', '0001-12-31'],
      ['9999-12-01', '9999-12-31'],
    ] as const) {
      expect(categoryTotalsQuerySchema.parse({ from, to })).toEqual({ from, to });
    }
  });

  it('refuses an end before the start, and more than a year, with the messages of the records list', () => {
    expect(firstIssue(categoryTotalsQuerySchema.safeParse({ from: '2026-11-17', to: '2026-11-16' }))).toBe(
      'to: The end date is before the start date',
    );
    expect(firstIssue(categoryTotalsQuerySchema.safeParse({ from: '2024-01-01', to: '2025-01-02' }))).toBe(
      'to: Ask for at most a year at a time',
    );
    for (const range of [
      { from: '2026-11-17', to: '2026-11-16' },
      { from: '2024-01-01', to: '2025-01-02' },
    ]) {
      expect(firstIssue(categoryTotalsQuerySchema.safeParse(range))).toBe(firstIssue(recordsQuerySchema.safeParse(range)));
    }
  });

  it('refuses a month, a date that does not exist, year 0, or a missing end', () => {
    expect(firstIssue(categoryTotalsQuerySchema.safeParse({ from: '2026-11', to: '2026-11-30' }))).toBe('from: Enter a valid date');
    expect(firstIssue(categoryTotalsQuerySchema.safeParse({ from: '2026-02-30', to: '2026-03-01' }))).toBe('from: Enter a valid date');
    expect(firstIssue(categoryTotalsQuerySchema.safeParse({ from: '0000-12-31', to: '0001-01-01' }))).toBe('from: Enter a valid date');
    expect(categoryTotalsQuerySchema.safeParse({ from: '2026-11-01' }).success).toBe(false);
    expect(categoryTotalsQuerySchema.safeParse({}).success).toBe(false);
  });

  it('ignores other keys, since a query string changes nothing', () => {
    expect(categoryTotalsQuerySchema.parse({ from: '2026-11-01', to: '2026-11-30', userId: id })).toEqual({
      from: '2026-11-01',
      to: '2026-11-30',
    });
  });
});

describe('the response schemas', () => {
  const row = { month: '2026-11', accountId: id, currency: 'EUR', categoryKind: 'expense', categoryId: id, amountMinor: 2250 };

  it('describe a row of either kind, and allow a negative amount and one above the largest single amount', () => {
    expect(categoryTotalSchema.parse(row)).toEqual(row);
    expect(categoryTotalSchema.parse({ ...row, categoryKind: 'income' })).toEqual({ ...row, categoryKind: 'income' });
    expect(categoryTotalSchema.safeParse({ ...row, amountMinor: -500 }).success).toBe(true);
    expect(categoryTotalSchema.safeParse({ ...row, amountMinor: 10 ** 14 }).success).toBe(true);
    expect(categoryTotalsResponseSchema.parse({ categoryTotals: [row] })).toEqual({ categoryTotals: [row] });
  });

  it('refuse a fraction, a lowercase currency, another kind, and an id that is not one', () => {
    expect(categoryTotalSchema.safeParse({ ...row, amountMinor: 1.5 }).success).toBe(false);
    expect(categoryTotalSchema.safeParse({ ...row, currency: 'eur' }).success).toBe(false);
    expect(categoryTotalSchema.safeParse({ ...row, categoryKind: 'refund' }).success).toBe(false);
    expect(categoryTotalSchema.safeParse({ ...row, categoryId: 'food' }).success).toBe(false);
    expect(categoryTotalSchema.safeParse({ ...row, accountId: 'ing' }).success).toBe(false);
  });

  it('convert to JSON Schema', () => {
    expect(() => z.toJSONSchema(categoryTotalSchema, { target: 'draft-7' })).not.toThrow();
    expect(() => z.toJSONSchema(categoryTotalsResponseSchema, { target: 'draft-7' })).not.toThrow();
  });
});
