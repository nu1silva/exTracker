import { describe, expect, it } from 'vitest';
import { z } from 'zod';
import { MAX_AMOUNT_MINOR } from '../src/accounts.ts';
import {
  DESCRIPTION_MAX_LENGTH,
  RECORD_KINDS,
  descriptionSchema,
  moneyRecordSchema,
  recordInputSchema,
  recordKindSchema,
  recordsQuerySchema,
  recordsResponseSchema,
} from '../src/records.ts';

const ing = '0f1f3b2e-6b0a-4c55-9d6e-3f7a1d2b4c5e';
const wise = '1a2b3c4d-5e6f-4a7b-8c9d-0e1f2a3b4c5d';
const groceries = '5f1d2c3b-4a59-4e6f-8d7c-0a1b2c3d4e5f';

const expense = { kind: 'expense', date: '2026-11-24', accountId: ing, amountMinor: 2340, categoryId: groceries } as const;
const transfer = { kind: 'transfer', date: '2026-11-24', accountId: ing, toAccountId: wise, amountMinor: 50000 } as const;

/** The first problem the way the API reports it: the field, then the message. */
function firstIssue(result: z.ZodSafeParseResult<unknown>) {
  if (result.success) throw new Error('Expected the parse to fail');
  const [issue] = result.error.issues;
  return `${issue?.path.join('.')}: ${issue?.message}`;
}

describe('recordKindSchema', () => {
  it('accepts the four kinds and nothing else', () => {
    expect(RECORD_KINDS).toEqual(['expense', 'income', 'transfer', 'refund']);
    for (const kind of RECORD_KINDS) expect(recordKindSchema.safeParse(kind).success).toBe(true);
    for (const kind of ['adjustment', 'Expense', '', 5, null]) expect(recordKindSchema.safeParse(kind).success).toBe(false);
  });
});

describe('descriptionSchema', () => {
  it('trims, and turns an empty, blank or null description into null', () => {
    expect(descriptionSchema.parse('  Albert Heijn ')).toBe('Albert Heijn');
    for (const description of ['', '   ', null]) expect(descriptionSchema.parse(description)).toBeNull();
  });

  it('limits it to 200 characters after trimming', () => {
    expect(DESCRIPTION_MAX_LENGTH).toBe(200);
    expect(descriptionSchema.safeParse('x'.repeat(200)).success).toBe(true);
    expect(descriptionSchema.safeParse(` ${'x'.repeat(200)} `).success).toBe(true);
    expect(firstIssue(descriptionSchema.safeParse('x'.repeat(201)))).toBe(': Use at most 200 characters');
  });

  it('refuses a NUL character, which Postgres cannot store, and allows other control characters', () => {
    expect(firstIssue(descriptionSchema.safeParse('a\u0000b'))).toBe(': Remove the null character');
    expect(descriptionSchema.safeParse('a\u0001b').success).toBe(true);
  });
});

describe('recordInputSchema', () => {
  describe('expense, income and refund', () => {
    it('accept a complete body, each kind', () => {
      for (const kind of ['expense', 'income', 'refund'] as const) {
        expect(recordInputSchema.parse({ ...expense, kind })).toEqual({ ...expense, kind });
      }
    });

    it('take an optional description, trimmed, and null when it is empty', () => {
      expect(recordInputSchema.parse({ ...expense, description: ' Albert Heijn ' })).toMatchObject({ description: 'Albert Heijn' });
      expect(recordInputSchema.parse({ ...expense, description: '' })).toMatchObject({ description: null });
      expect('description' in recordInputSchema.parse(expense)).toBe(false);
    });

    it('need a category, and say so on the field', () => {
      const { categoryId: _removed, ...body } = expense;
      expect(firstIssue(recordInputSchema.safeParse(body))).toBe('categoryId: Choose a category');
      expect(firstIssue(recordInputSchema.safeParse({ ...expense, categoryId: '' }))).toBe('categoryId: Choose a category');
      expect(firstIssue(recordInputSchema.safeParse({ ...expense, categoryId: 'food' }))).toBe('categoryId: Choose a category');
    });

    it('need an account, and say so on the field', () => {
      const { accountId: _removed, ...body } = expense;
      expect(firstIssue(recordInputSchema.safeParse(body))).toBe('accountId: Choose an account');
      expect(firstIssue(recordInputSchema.safeParse({ ...expense, accountId: '' }))).toBe('accountId: Choose an account');
    });

    it('refuse a second account and an amount received, which only a transfer has', () => {
      expect(recordInputSchema.safeParse({ ...expense, toAccountId: wise }).success).toBe(false);
      expect(recordInputSchema.safeParse({ ...expense, toAmountMinor: 100 }).success).toBe(false);
    });
  });

  describe('transfer', () => {
    it('accepts two accounts and the amount sent, with the amount received left out', () => {
      expect(recordInputSchema.parse(transfer)).toEqual(transfer);
    });

    it('accepts the amount received, and a description', () => {
      const body = { ...transfer, toAmountMinor: 53820, description: ' To Wise ' };
      expect(recordInputSchema.parse(body)).toEqual({ ...body, description: 'To Wise' });
    });

    it('refuses the same account twice, on the second account', () => {
      expect(firstIssue(recordInputSchema.safeParse({ ...transfer, toAccountId: ing }))).toBe(
        'toAccountId: Choose two different accounts',
      );
    });

    it('needs the second account', () => {
      const { toAccountId: _removed, ...body } = transfer;
      expect(firstIssue(recordInputSchema.safeParse(body))).toBe('toAccountId: Choose an account');
    });

    it('refuses a category, which a transfer does not have', () => {
      expect(recordInputSchema.safeParse({ ...transfer, categoryId: groceries }).success).toBe(false);
    });

    it('checks the amount received like the amount sent', () => {
      for (const toAmountMinor of [0, -1, 1.5, '100', MAX_AMOUNT_MINOR + 1, null]) {
        expect(firstIssue(recordInputSchema.safeParse({ ...transfer, toAmountMinor }))).toMatch(/^toAmountMinor: /);
      }
    });
  });

  describe('every kind', () => {
    it('refuses an amount that is zero, negative, a decimal, a string or above the limit', () => {
      expect(firstIssue(recordInputSchema.safeParse({ ...expense, amountMinor: 0 }))).toBe(
        'amountMinor: Enter an amount above zero',
      );
      expect(firstIssue(recordInputSchema.safeParse({ ...expense, amountMinor: -1 }))).toBe(
        'amountMinor: Enter an amount above zero',
      );
      expect(firstIssue(recordInputSchema.safeParse({ ...expense, amountMinor: 1.5 }))).toBe(
        'amountMinor: Use a whole number of minor units',
      );
      expect(firstIssue(recordInputSchema.safeParse({ ...expense, amountMinor: MAX_AMOUNT_MINOR + 1 }))).toBe(
        'amountMinor: That amount is too large',
      );
      for (const amountMinor of ['2340', null, NaN]) {
        expect(firstIssue(recordInputSchema.safeParse({ ...expense, amountMinor }))).toMatch(/^amountMinor: /);
      }
    });

    it('keeps the smallest and the largest amount exactly', () => {
      for (const amountMinor of [1, MAX_AMOUNT_MINOR]) {
        expect(recordInputSchema.parse({ ...expense, amountMinor }).amountMinor).toBe(amountMinor);
      }
    });

    it('refuses dates that do not exist and the year 0, and a missing date', () => {
      for (const date of ['2026-02-30', '0000-01-01', '2026-11-24T00:00:00Z', '24-11-2026', '']) {
        expect(firstIssue(recordInputSchema.safeParse({ ...expense, date }))).toBe('date: Enter a valid date');
      }
      const { date: _removed, ...body } = expense;
      expect(firstIssue(recordInputSchema.safeParse(body))).toMatch(/^date: /);
    });

    it('refuses a description that is too long or has a NUL', () => {
      expect(firstIssue(recordInputSchema.safeParse({ ...expense, description: 'x'.repeat(201) }))).toBe(
        'description: Use at most 200 characters',
      );
      expect(firstIssue(recordInputSchema.safeParse({ ...transfer, description: 'a\u0000b' }))).toBe(
        'description: Remove the null character',
      );
    });

    it('refuses an unknown kind, no kind, and a body that is not an object', () => {
      for (const kind of ['adjustment', 'Expense', '', 5, null]) {
        expect(firstIssue(recordInputSchema.safeParse({ ...expense, kind }))).toMatch(/^kind: /);
      }
      const { kind: _removed, ...body } = expense;
      expect(firstIssue(recordInputSchema.safeParse(body))).toMatch(/^kind: /);
      for (const body of [[], 'expense', 5, null, undefined]) expect(recordInputSchema.safeParse(body).success).toBe(false);
    });

    it('refuses keys it does not know, so a body cannot set userId, id or currency', () => {
      for (const extra of [{ userId: 'x' }, { id: ing }, { currency: 'EUR' }, { createdAt: '2026-11-24' }]) {
        expect(recordInputSchema.safeParse({ ...expense, ...extra }).success).toBe(false);
        expect(recordInputSchema.safeParse({ ...transfer, ...extra }).success).toBe(false);
      }
    });
  });
});

describe('recordsQuerySchema', () => {
  it('accepts a month, a single day and a range of up to 366 days, both ends included', () => {
    expect(recordsQuerySchema.parse({ from: '2026-11-01', to: '2026-11-30' })).toEqual({ from: '2026-11-01', to: '2026-11-30' });
    expect(recordsQuerySchema.safeParse({ from: '2026-11-24', to: '2026-11-24' }).success).toBe(true);
    // 365 and 366 days apart.
    expect(recordsQuerySchema.safeParse({ from: '2026-01-01', to: '2026-12-31' }).success).toBe(true);
    expect(recordsQuerySchema.safeParse({ from: '2026-01-01', to: '2027-01-02' }).success).toBe(true);
    expect(recordsQuerySchema.safeParse({ from: '2028-01-01', to: '2029-01-01' }).success).toBe(true);
  });

  it('refuses an end before the start, on the end', () => {
    expect(firstIssue(recordsQuerySchema.safeParse({ from: '2026-11-02', to: '2026-11-01' }))).toBe(
      'to: The end date is before the start date',
    );
  });

  it('refuses a range of more than 366 days, on the end', () => {
    expect(firstIssue(recordsQuerySchema.safeParse({ from: '2026-01-01', to: '2027-01-03' }))).toBe(
      'to: Ask for at most a year at a time',
    );
    expect(firstIssue(recordsQuerySchema.safeParse({ from: '2028-01-01', to: '2029-01-02' }))).toBe(
      'to: Ask for at most a year at a time',
    );
    expect(firstIssue(recordsQuerySchema.safeParse({ from: '0001-01-01', to: '9999-12-31' }))).toBe(
      'to: Ask for at most a year at a time',
    );
  });

  it('refuses a missing, malformed or repeated date, on that date', () => {
    expect(firstIssue(recordsQuerySchema.safeParse({ to: '2026-11-30' }))).toMatch(/^from: /);
    expect(firstIssue(recordsQuerySchema.safeParse({ from: '2026-11-01' }))).toMatch(/^to: /);
    expect(firstIssue(recordsQuerySchema.safeParse({ from: '2026-02-30', to: '2026-11-30' }))).toBe('from: Enter a valid date');
    expect(firstIssue(recordsQuerySchema.safeParse({ from: '2026-11-01', to: '0000-01-01' }))).toBe('to: Enter a valid date');
    // Fastify gives a repeated parameter as an array.
    expect(firstIssue(recordsQuerySchema.safeParse({ from: ['2026-11-01', '2026-11-02'], to: '2026-11-30' }))).toMatch(/^from: /);
    expect(recordsQuerySchema.safeParse(undefined).success).toBe(false);
  });

  it('ignores other parameters', () => {
    expect(recordsQuerySchema.parse({ from: '2026-11-01', to: '2026-11-30', v: '2' })).toEqual({
      from: '2026-11-01',
      to: '2026-11-30',
    });
  });
});

const validRecord = {
  id: '9a8b7c6d-5e4f-4a3b-8c2d-1e0f9a8b7c6d',
  kind: 'expense',
  date: '2026-11-24',
  description: 'Albert Heijn',
  accountId: ing,
  amountMinor: 2340,
  categoryId: groceries,
  toAccountId: null,
  toAmountMinor: null,
} as const;

const validTransferRecord = {
  ...validRecord,
  kind: 'transfer',
  description: null,
  amountMinor: 50000,
  categoryId: null,
  toAccountId: wise,
  toAmountMinor: 53820,
} as const;

describe('moneyRecordSchema', () => {
  it('accepts an expense and a transfer, with every field present', () => {
    expect(moneyRecordSchema.parse(validRecord)).toEqual(validRecord);
    expect(moneyRecordSchema.parse(validTransferRecord)).toEqual(validTransferRecord);
  });

  it('needs every field, with null where a kind has none', () => {
    for (const key of Object.keys(validRecord) as (keyof typeof validRecord)[]) {
      const { [key]: _removed, ...body } = validRecord;
      expect(firstIssue(moneyRecordSchema.safeParse(body))).toMatch(new RegExp(`^${key}: `));
    }
  });

  it('leaves out anything it does not know, so a user id cannot reach a client through it', () => {
    expect(moneyRecordSchema.parse({ ...validRecord, userId: 'x' })).toEqual(validRecord);
  });

  it('refuses a kind it does not know, and an amount that is not above zero', () => {
    expect(moneyRecordSchema.safeParse({ ...validRecord, kind: 'adjustment' }).success).toBe(false);
    expect(moneyRecordSchema.safeParse({ ...validRecord, amountMinor: 0 }).success).toBe(false);
    expect(moneyRecordSchema.safeParse({ ...validTransferRecord, toAmountMinor: -1 }).success).toBe(false);
  });

  it('converts to JSON Schema as a plain object, which the API needs for its responses', () => {
    const schema = z.toJSONSchema(moneyRecordSchema, { target: 'draft-7' });
    expect(schema).toMatchObject({ type: 'object' });
    expect(schema).not.toHaveProperty('oneOf');
    expect(schema).not.toHaveProperty('anyOf');
  });
});

describe('recordsResponseSchema', () => {
  it('holds a list of records, which may be empty', () => {
    expect(recordsResponseSchema.parse({ records: [] })).toEqual({ records: [] });
    expect(recordsResponseSchema.parse({ records: [validRecord, validTransferRecord] }).records).toHaveLength(2);
  });

  it('refuses a list with a bad record, and a bare array', () => {
    expect(recordsResponseSchema.safeParse({ records: [{ ...validRecord, amountMinor: 0 }] }).success).toBe(false);
    expect(recordsResponseSchema.safeParse([validRecord]).success).toBe(false);
  });

  it('converts to JSON Schema, which throws on a transform', () => {
    expect(() => z.toJSONSchema(recordsResponseSchema, { target: 'draft-7' })).not.toThrow();
  });
});
