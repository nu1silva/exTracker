import { describe, expect, it } from 'vitest';
import { z } from 'zod';
import {
  ACCOUNT_TYPES,
  MAX_AMOUNT_MINOR,
  accountSchema,
  accountTypeSchema,
  accountsResponseSchema,
  amountMinorSchema,
  createAccountInputSchema,
  positiveAmountMinorSchema,
  updateAccountInputSchema,
} from '../src/accounts.ts';

const validCreate = {
  name: 'ING Checking',
  institution: 'ING',
  type: 'checking',
  currency: 'EUR',
  openingBalanceMinor: 214000,
  openingDate: '2026-11-01',
} as const;

const validAccount = {
  id: '0f1f3b2e-6b0a-4c55-9d6e-3f7a1d2b4c5e',
  name: 'ING Checking',
  institution: 'ING',
  type: 'checking',
  currency: 'EUR',
  openingBalanceMinor: 214000,
  openingDate: '2026-11-01',
  balanceMinor: 214000,
  archived: false,
} as const;

/** The first problem the way the API reports it: the field, then the message. */
function firstIssue(result: z.ZodSafeParseResult<unknown>) {
  if (result.success) throw new Error('Expected the parse to fail');
  const [issue] = result.error.issues;
  return `${issue?.path.join('.')}: ${issue?.message}`;
}

describe('accountTypeSchema', () => {
  it('accepts the five types and nothing else', () => {
    expect(ACCOUNT_TYPES).toEqual(['checking', 'savings', 'wallet', 'cash', 'other']);
    for (const type of ACCOUNT_TYPES) expect(accountTypeSchema.safeParse(type).success).toBe(true);
    for (const type of ['credit', 'Checking', '', 5, null]) expect(accountTypeSchema.safeParse(type).success).toBe(false);
  });
});

describe('amountMinorSchema', () => {
  it('accepts whole numbers up to the limit in both directions', () => {
    expect(MAX_AMOUNT_MINOR).toBe(9_999_999_999_999);
    for (const amount of [0, 1, -1, 214000, MAX_AMOUNT_MINOR, -MAX_AMOUNT_MINOR]) {
      expect(amountMinorSchema.parse(amount)).toBe(amount);
    }
  });

  it('refuses decimals, amounts above the limit, strings and non-numbers', () => {
    for (const amount of [1.5, MAX_AMOUNT_MINOR + 1, -MAX_AMOUNT_MINOR - 1, 2 ** 53, '100', null, NaN, Infinity]) {
      expect(amountMinorSchema.safeParse(amount).success).toBe(false);
    }
  });
});

describe('positiveAmountMinorSchema', () => {
  it('accepts whole numbers from 1 to the limit', () => {
    for (const amount of [1, 2340, MAX_AMOUNT_MINOR]) expect(positiveAmountMinorSchema.parse(amount)).toBe(amount);
  });

  it('refuses zero and negative amounts, saying the amount must be above zero', () => {
    for (const amount of [0, -1, -MAX_AMOUNT_MINOR]) {
      expect(positiveAmountMinorSchema.safeParse(amount).error?.issues[0]?.message).toBe('Enter an amount above zero');
    }
  });

  it('refuses decimals, amounts above the limit, strings and non-numbers', () => {
    expect(positiveAmountMinorSchema.safeParse(1.5).error?.issues[0]?.message).toBe('Use a whole number of minor units');
    expect(positiveAmountMinorSchema.safeParse(MAX_AMOUNT_MINOR + 1).error?.issues[0]?.message).toBe('That amount is too large');
    for (const amount of [2 ** 53, '100', null, undefined, NaN, Infinity]) {
      expect(positiveAmountMinorSchema.safeParse(amount).success).toBe(false);
    }
  });
});

describe('createAccountInputSchema', () => {
  it('accepts a complete body', () => {
    expect(createAccountInputSchema.parse(validCreate)).toEqual(validCreate);
  });

  it('trims the name and the institution', () => {
    const parsed = createAccountInputSchema.parse({ ...validCreate, name: '  ING Checking ', institution: ' ING  ' });
    expect(parsed.name).toBe('ING Checking');
    expect(parsed.institution).toBe('ING');
  });

  it('turns an empty, blank or null institution into null, and leaves a missing one missing', () => {
    for (const institution of ['', '   ', null]) {
      expect(createAccountInputSchema.parse({ ...validCreate, institution }).institution).toBeNull();
    }
    const { institution: _omitted, ...withoutInstitution } = validCreate;
    expect(createAccountInputSchema.parse(withoutInstitution).institution).toBeUndefined();
  });

  it('limits the name and the institution to 100 characters after trimming', () => {
    expect(createAccountInputSchema.safeParse({ ...validCreate, name: 'x'.repeat(100) }).success).toBe(true);
    expect(firstIssue(createAccountInputSchema.safeParse({ ...validCreate, name: 'x'.repeat(101) }))).toBe(
      'name: Use at most 100 characters',
    );
    expect(createAccountInputSchema.safeParse({ ...validCreate, name: ` ${'x'.repeat(100)} ` }).success).toBe(true);
    expect(createAccountInputSchema.safeParse({ ...validCreate, institution: 'x'.repeat(100) }).success).toBe(true);
    expect(firstIssue(createAccountInputSchema.safeParse({ ...validCreate, institution: 'x'.repeat(101) }))).toBe(
      'institution: Use at most 100 characters',
    );
  });

  it('refuses a NUL character in the name and the institution, which Postgres cannot store', () => {
    expect(firstIssue(createAccountInputSchema.safeParse({ ...validCreate, name: 'a\u0000b' }))).toBe(
      'name: Remove the null character',
    );
    expect(firstIssue(createAccountInputSchema.safeParse({ ...validCreate, institution: 'a\u0000b' }))).toBe(
      'institution: Remove the null character',
    );
    expect(firstIssue(updateAccountInputSchema.safeParse({ name: '\u0000' }))).toBe('name: Remove the null character');
    // Other control characters are fine for Postgres.
    expect(createAccountInputSchema.safeParse({ ...validCreate, name: 'a\u0001b' }).success).toBe(true);
  });

  it('refuses an empty or blank name', () => {
    for (const name of ['', '   ']) {
      expect(firstIssue(createAccountInputSchema.safeParse({ ...validCreate, name }))).toBe('name: Enter a name');
    }
  });

  it('refuses a currency that is not in the table', () => {
    for (const currency of ['XAU', 'BGN', 'eur', 'EURO', '', null]) {
      const result = createAccountInputSchema.safeParse({ ...validCreate, currency });
      expect(result.success).toBe(false);
      expect(firstIssue(result)).toMatch(/^currency: /);
    }
  });

  it('refuses a type that is not in the list', () => {
    expect(firstIssue(createAccountInputSchema.safeParse({ ...validCreate, type: 'credit' }))).toMatch(/^type: /);
  });

  it('refuses an opening balance that is a decimal, too large, or a string', () => {
    for (const openingBalanceMinor of [1.5, MAX_AMOUNT_MINOR + 1, '214000']) {
      expect(firstIssue(createAccountInputSchema.safeParse({ ...validCreate, openingBalanceMinor }))).toMatch(
        /^openingBalanceMinor: /,
      );
    }
  });

  it('keeps the largest amounts and a negative balance as they are', () => {
    for (const openingBalanceMinor of [MAX_AMOUNT_MINOR, -MAX_AMOUNT_MINOR, -1230]) {
      expect(createAccountInputSchema.parse({ ...validCreate, openingBalanceMinor }).openingBalanceMinor).toBe(
        openingBalanceMinor,
      );
    }
  });

  it('refuses dates that do not exist, and the year 0, which Postgres cannot store', () => {
    for (const openingDate of ['2026-02-30', '2025-02-29', '0000-01-01', '2026-13-01', '2026-1-1', '2026-11-01T00:00:00Z', '']) {
      expect(firstIssue(createAccountInputSchema.safeParse({ ...validCreate, openingDate }))).toBe(
        'openingDate: Enter a valid date',
      );
    }
    for (const openingDate of ['2024-02-29', '0001-01-01', '9999-12-31']) {
      expect(createAccountInputSchema.safeParse({ ...validCreate, openingDate }).success).toBe(true);
    }
  });

  it('refuses a missing required field', () => {
    for (const key of ['name', 'type', 'currency', 'openingBalanceMinor', 'openingDate'] as const) {
      const { [key]: _removed, ...body } = validCreate;
      expect(firstIssue(createAccountInputSchema.safeParse(body))).toMatch(new RegExp(`^${key}: `));
    }
  });

  it('refuses keys it does not know, so a body cannot set userId or id', () => {
    for (const extra of [{ userId: 'x' }, { id: '0f1f3b2e-6b0a-4c55-9d6e-3f7a1d2b4c5e' }, { balanceMinor: 1 }]) {
      expect(createAccountInputSchema.safeParse({ ...validCreate, ...extra }).success).toBe(false);
    }
  });
});

describe('updateAccountInputSchema', () => {
  it('accepts an empty body, which changes nothing', () => {
    expect(updateAccountInputSchema.parse({})).toEqual({});
  });

  it('accepts any one field, and returns only what it was given', () => {
    expect(updateAccountInputSchema.parse({ name: ' Renamed ' })).toEqual({ name: 'Renamed' });
    expect(updateAccountInputSchema.parse({ openingBalanceMinor: -5 })).toEqual({ openingBalanceMinor: -5 });
    expect(updateAccountInputSchema.parse({ type: 'savings', openingDate: '2026-01-31' })).toEqual({
      type: 'savings',
      openingDate: '2026-01-31',
    });
  });

  it('clears the institution with an empty string or null, and leaves it alone when missing', () => {
    expect(updateAccountInputSchema.parse({ institution: '' })).toEqual({ institution: null });
    expect(updateAccountInputSchema.parse({ institution: null })).toEqual({ institution: null });
    expect('institution' in updateAccountInputSchema.parse({ name: 'x' })).toBe(false);
  });

  it('checks each field the way the add form does', () => {
    expect(firstIssue(updateAccountInputSchema.safeParse({ name: '' }))).toBe('name: Enter a name');
    expect(firstIssue(updateAccountInputSchema.safeParse({ name: 'x'.repeat(101) }))).toBe(
      'name: Use at most 100 characters',
    );
    expect(firstIssue(updateAccountInputSchema.safeParse({ type: 'credit' }))).toMatch(/^type: /);
    expect(firstIssue(updateAccountInputSchema.safeParse({ openingBalanceMinor: 0.5 }))).toMatch(
      /^openingBalanceMinor: /,
    );
    expect(firstIssue(updateAccountInputSchema.safeParse({ openingDate: '0000-01-01' }))).toBe(
      'openingDate: Enter a valid date',
    );
  });

  it('refuses a currency, because it cannot change once the account exists', () => {
    expect(updateAccountInputSchema.safeParse({ currency: 'EUR' }).success).toBe(false);
    expect(updateAccountInputSchema.safeParse({ name: 'x', currency: 'USD' }).success).toBe(false);
  });

  it('refuses keys it does not know', () => {
    expect(updateAccountInputSchema.safeParse({ userId: 'x' }).success).toBe(false);
    expect(updateAccountInputSchema.safeParse({ id: 'x' }).success).toBe(false);
  });

  it('refuses archived: archiving has its own route', () => {
    expect(updateAccountInputSchema.safeParse({ archived: true }).success).toBe(false);
    expect(updateAccountInputSchema.safeParse({ name: 'x', archived: false }).success).toBe(false);
  });
});

describe('accountSchema', () => {
  it('accepts an account, with or without an institution', () => {
    expect(accountSchema.parse(validAccount)).toEqual(validAccount);
    expect(accountSchema.parse({ ...validAccount, institution: null }).institution).toBeNull();
  });

  it('refuses an id that is not a UUID, and a balance that is not a whole number', () => {
    expect(accountSchema.safeParse({ ...validAccount, id: 'not-a-uuid' }).success).toBe(false);
    expect(accountSchema.safeParse({ ...validAccount, balanceMinor: 1.5 }).success).toBe(false);
  });

  it('needs archived, as a boolean', () => {
    expect(accountSchema.parse({ ...validAccount, archived: true }).archived).toBe(true);
    const { archived: _omitted, ...withoutArchived } = validAccount;
    expect(accountSchema.safeParse(withoutArchived).success).toBe(false);
    expect(accountSchema.safeParse({ ...validAccount, archived: null }).success).toBe(false);
  });

  it('keeps a balance above the single-amount limit, because totals can be larger', () => {
    expect(accountSchema.parse({ ...validAccount, balanceMinor: MAX_AMOUNT_MINOR * 3 }).balanceMinor).toBe(
      MAX_AMOUNT_MINOR * 3,
    );
  });

  it('drops keys it does not know, so a column such as userId cannot reach the page', () => {
    expect(accountSchema.parse({ ...validAccount, userId: 'x' })).not.toHaveProperty('userId');
  });
});

describe('accountsResponseSchema', () => {
  const response = {
    accounts: [validAccount],
    totals: [{ currency: 'EUR', balanceMinor: 214000 }],
  };

  it('accepts accounts and totals, and an empty list', () => {
    expect(accountsResponseSchema.parse(response)).toEqual(response);
    expect(accountsResponseSchema.parse({ accounts: [], totals: [] })).toEqual({ accounts: [], totals: [] });
  });

  it('refuses a total in a currency that is not in the table', () => {
    expect(accountsResponseSchema.safeParse({ ...response, totals: [{ currency: 'XAU', balanceMinor: 1 }] }).success).toBe(
      false,
    );
  });

  // buildApp turns every response schema into a Fastify schema the same way (apps/api/src/app.ts).
  // A transform in the schema makes this throw, and the API would not start.
  it('converts to JSON Schema without throwing', () => {
    expect(() => z.toJSONSchema(accountsResponseSchema, { target: 'draft-7' })).not.toThrow();
    expect(() => z.toJSONSchema(accountSchema, { target: 'draft-7' })).not.toThrow();
  });
});
