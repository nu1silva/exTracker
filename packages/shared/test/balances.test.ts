import { describe, expect, it } from 'vitest';
import { z } from 'zod';
import { MAX_BALANCE_DATES, balanceAtSchema, balancesQuerySchema, balancesResponseSchema } from '../src/balances.ts';

const id = '0f1f3b2e-6b0a-4c55-9d6e-3f7a1d2b4c5e';

/** The first problem the way the API reports it: the field, then the message. */
function firstIssue(result: z.ZodSafeParseResult<unknown>) {
  if (result.success) throw new Error('Expected the parse to fail');
  const [issue] = result.error.issues;
  return `${issue?.path.join('.')}: ${issue?.message}`;
}

describe('balancesQuerySchema', () => {
  it('splits a list of dates, keeping their order', () => {
    expect(balancesQuerySchema.parse({ at: '2026-10-31' })).toEqual({ at: ['2026-10-31'] });
    expect(balancesQuerySchema.parse({ at: '2026-12-31,2026-01-31,2026-06-30' })).toEqual({
      at: ['2026-12-31', '2026-01-31', '2026-06-30'],
    });
  });

  it('answers a date given twice once', () => {
    expect(balancesQuerySchema.parse({ at: '2026-10-31,2026-11-30,2026-10-31' })).toEqual({ at: ['2026-10-31', '2026-11-30'] });
  });

  // Distinct dates, 28 to a month, so none is a repeat or a date that does not exist.
  const datesOf = (count: number) =>
    Array.from({ length: count }, (_, index) => `2026-0${Math.floor(index / 28) + 1}-${String((index % 28) + 1).padStart(2, '0')}`);

  it('takes up to 32 dates, and counts the dates left after repeats are removed', () => {
    const dates = datesOf(MAX_BALANCE_DATES);
    expect(MAX_BALANCE_DATES).toBe(32);
    expect(balancesQuerySchema.parse({ at: dates.join(',') }).at).toHaveLength(32);
    expect(balancesQuerySchema.parse({ at: [...dates, dates[0]].join(',') }).at).toHaveLength(32);
  });

  it('refuses 33 dates', () => {
    expect(firstIssue(balancesQuerySchema.safeParse({ at: datesOf(MAX_BALANCE_DATES + 1).join(',') }))).toBe(
      'at: Ask for at most 32 dates at a time',
    );
  });

  it('refuses an empty list, a date that is not one, a month, and year 0', () => {
    expect(firstIssue(balancesQuerySchema.safeParse({ at: '' }))).toBe('at.0: Enter a valid date');
    expect(firstIssue(balancesQuerySchema.safeParse({ at: '2026-10-31,' }))).toBe('at.1: Enter a valid date');
    expect(firstIssue(balancesQuerySchema.safeParse({ at: '2026-02-30' }))).toBe('at.0: Enter a valid date');
    expect(firstIssue(balancesQuerySchema.safeParse({ at: '2026-10' }))).toBe('at.0: Enter a valid date');
    expect(firstIssue(balancesQuerySchema.safeParse({ at: '0000-12-31' }))).toBe('at.0: Enter a valid date');
    expect(firstIssue(balancesQuerySchema.safeParse({ at: ' 2026-10-31' }))).toBe('at.0: Enter a valid date');
  });

  it('refuses no list, and a list given twice, which the server reads as an array', () => {
    expect(balancesQuerySchema.safeParse({}).success).toBe(false);
    expect(balancesQuerySchema.safeParse({ at: ['2026-10-31', '2026-11-30'] }).success).toBe(false);
  });

  it('ignores other keys, since a query string changes nothing', () => {
    expect(balancesQuerySchema.parse({ at: '2026-10-31', userId: id })).toEqual({ at: ['2026-10-31'] });
  });
});

describe('the response schemas', () => {
  const row = { date: '2026-10-31', accountId: id, balanceMinor: 123456 };

  it('describe a row, and allow a balance below zero and one above the largest single amount', () => {
    expect(balanceAtSchema.parse(row)).toEqual(row);
    expect(balanceAtSchema.safeParse({ ...row, balanceMinor: -5000 }).success).toBe(true);
    expect(balanceAtSchema.safeParse({ ...row, balanceMinor: 10 ** 14 }).success).toBe(true);
    expect(balancesResponseSchema.parse({ balances: [row] })).toEqual({ balances: [row] });
  });

  it('refuse a fraction, a date that is not one, and an id that is not one', () => {
    expect(balanceAtSchema.safeParse({ ...row, balanceMinor: 1.5 }).success).toBe(false);
    expect(balanceAtSchema.safeParse({ ...row, date: '2026-10' }).success).toBe(false);
    expect(balanceAtSchema.safeParse({ ...row, accountId: 'ing' }).success).toBe(false);
  });

  it('convert to JSON Schema', () => {
    expect(() => z.toJSONSchema(balanceAtSchema, { target: 'draft-7' })).not.toThrow();
    expect(() => z.toJSONSchema(balancesResponseSchema, { target: 'draft-7' })).not.toThrow();
  });
});
