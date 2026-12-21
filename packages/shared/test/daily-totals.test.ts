import { describe, expect, it } from 'vitest';
import { z } from 'zod';
import { MAX_DAILY_TOTALS_SPAN_DAYS, dailyTotalSchema, dailyTotalsQuerySchema, dailyTotalsResponseSchema } from '../src/daily-totals.ts';
import { withinAYear, withinDays } from '../src/records.ts';

const id = '0f1f3b2e-6b0a-4c55-9d6e-3f7a1d2b4c5e';

/** The first problem the way the API reports it: the field, then the message. */
function firstIssue(result: z.ZodSafeParseResult<unknown>) {
  if (result.success) throw new Error('Expected the parse to fail');
  const [issue] = result.error.issues;
  return `${issue?.path.join('.')}: ${issue?.message}`;
}

describe('withinDays', () => {
  it('counts the days apart, so the same day is 0 and a leap day is a day', () => {
    expect(withinDays('2026-11-17', '2026-11-17', 0)).toBe(true);
    expect(withinDays('2026-11-17', '2026-11-18', 0)).toBe(false);
    expect(withinDays('2024-02-28', '2024-03-01', 2)).toBe(true);
    expect(withinDays('2024-02-28', '2024-03-01', 1)).toBe(false);
  });

  it('is what withinAYear asks with 366', () => {
    expect(withinAYear('2024-01-01', '2025-01-01')).toBe(withinDays('2024-01-01', '2025-01-01', 366));
    expect(withinAYear('2024-01-01', '2025-01-02')).toBe(withinDays('2024-01-01', '2025-01-02', 366));
  });
});

describe('dailyTotalsQuerySchema', () => {
  it('accepts one day and up to 62 days apart, also across a year', () => {
    expect(MAX_DAILY_TOTALS_SPAN_DAYS).toBe(62);
    for (const [from, to] of [
      ['2026-11-17', '2026-11-17'],
      ['2026-10-01', '2026-11-25'],
      ['2026-07-01', '2026-09-01'],
      ['2026-12-01', '2027-01-31'],
    ] as const) {
      expect(dailyTotalsQuerySchema.parse({ from, to })).toEqual({ from, to });
    }
  });

  it('refuses an end before the start, and more than 62 days apart', () => {
    expect(firstIssue(dailyTotalsQuerySchema.safeParse({ from: '2026-11-17', to: '2026-11-16' }))).toBe(
      'to: The end date is before the start date',
    );
    expect(firstIssue(dailyTotalsQuerySchema.safeParse({ from: '2026-07-01', to: '2026-09-02' }))).toBe(
      'to: Ask for at most 62 days at a time',
    );
  });

  it('refuses dates that are not dates, and missing ones', () => {
    expect(firstIssue(dailyTotalsQuerySchema.safeParse({ from: '2026-02-30', to: '2026-03-01' }))).toBe('from: Enter a valid date');
    expect(firstIssue(dailyTotalsQuerySchema.safeParse({ from: '2026-11', to: '2026-11-30' }))).toBe('from: Enter a valid date');
    expect(dailyTotalsQuerySchema.safeParse({ from: '2026-11-01' }).success).toBe(false);
  });
});

describe('the response schemas', () => {
  const row = { date: '2026-11-03', accountId: id, currency: 'EUR', incomeMinor: 0, expenseMinor: -300 };

  it('accept a row with a negative expense, and refuse a decimal amount or a bad currency', () => {
    expect(dailyTotalSchema.parse(row)).toEqual(row);
    expect(dailyTotalSchema.safeParse({ ...row, expenseMinor: 1.5 }).success).toBe(false);
    expect(dailyTotalSchema.safeParse({ ...row, currency: 'euro' }).success).toBe(false);
    expect(dailyTotalsResponseSchema.parse({ dailyTotals: [row] })).toEqual({ dailyTotals: [row] });
  });

  it('convert to JSON Schema, which throws on a transform', () => {
    expect(() => z.toJSONSchema(dailyTotalsResponseSchema, { target: 'draft-7' })).not.toThrow();
  });
});
