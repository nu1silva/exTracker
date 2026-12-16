import { describe, expect, it } from 'vitest';
import { z } from 'zod';
import { MAX_AMOUNT_MINOR } from '../src/accounts.ts';
import {
  BUDGET_NAME_MAX_LENGTH,
  BUDGET_TYPES,
  MAX_BUDGET_CATEGORIES,
  budgetCategoryIdsSchema,
  budgetNameSchema,
  budgetSchema,
  budgetTypeSchema,
  budgetsResponseSchema,
  createBudgetInputSchema,
  updateBudgetInputSchema,
} from '../src/budgets.ts';

const a = '0f1f3b2e-6b0a-4c55-9d6e-3f7a1d2b4c5e';
const b = '5f1d2c3b-4a59-4e6f-8d7c-0a1b2c3d4e5f';

const validInput = { name: 'Fun money', categoryIds: [a, b], limitMinor: 30000, type: 'day_to_day' } as const;

/** The first problem the way the API reports it: the field, then the message. */
function firstIssue(result: z.ZodSafeParseResult<unknown>) {
  if (result.success) throw new Error('Expected the parse to fail');
  const [issue] = result.error.issues;
  return `${issue?.path.join('.')}: ${issue?.message}`;
}

describe('budgetTypeSchema', () => {
  it('accepts the two types, in this order, and nothing else', () => {
    expect(BUDGET_TYPES).toEqual(['day_to_day', 'fixed']);
    for (const type of BUDGET_TYPES) expect(budgetTypeSchema.safeParse(type).success).toBe(true);
    for (const type of ['paced', 'Fixed', '', 1, null]) expect(budgetTypeSchema.safeParse(type).success).toBe(false);
  });
});

describe('budgetNameSchema', () => {
  it('trims, and accepts 1 to 50 characters', () => {
    expect(budgetNameSchema.parse('  Fun money ')).toBe('Fun money');
    expect(budgetNameSchema.safeParse('x'.repeat(BUDGET_NAME_MAX_LENGTH)).success).toBe(true);
    expect(firstIssue(budgetNameSchema.safeParse('x'.repeat(BUDGET_NAME_MAX_LENGTH + 1)))).toBe(': Use at most 50 characters');
    expect(firstIssue(budgetNameSchema.safeParse('   '))).toBe(': Enter a name');
  });

  it('refuses a null character, which Postgres text cannot hold', () => {
    expect(budgetNameSchema.safeParse('Fun\u0000money').success).toBe(false);
  });
});

describe('budgetCategoryIdsSchema', () => {
  it('takes one to MAX_BUDGET_CATEGORIES ids, each once', () => {
    expect(budgetCategoryIdsSchema.safeParse([a]).success).toBe(true);
    const many = Array.from({ length: MAX_BUDGET_CATEGORIES }, (_, i) => `00000000-0000-4000-8000-${String(i).padStart(12, '0')}`);
    expect(budgetCategoryIdsSchema.safeParse(many).success).toBe(true);
    expect(firstIssue(budgetCategoryIdsSchema.safeParse([...many, b]))).toBe(': Choose at most 50 categories');
    expect(firstIssue(budgetCategoryIdsSchema.safeParse([]))).toBe(': Choose at least one category');
    expect(firstIssue(budgetCategoryIdsSchema.safeParse([a, b, a]))).toBe(': Choose each category once');
  });

  it('refuses what is not an id', () => {
    expect(firstIssue(budgetCategoryIdsSchema.safeParse([a, 'food']))).toBe('1: Choose a category');
    expect(budgetCategoryIdsSchema.safeParse('abc').success).toBe(false);
    expect(budgetCategoryIdsSchema.safeParse(null).success).toBe(false);
  });
});

describe('createBudgetInputSchema', () => {
  it('accepts a budget with a limit from 1 to the largest amount', () => {
    expect(createBudgetInputSchema.parse({ ...validInput, name: ' Fun money ' })).toEqual(validInput);
    expect(createBudgetInputSchema.safeParse({ ...validInput, limitMinor: 1 }).success).toBe(true);
    expect(createBudgetInputSchema.safeParse({ ...validInput, limitMinor: MAX_AMOUNT_MINOR }).success).toBe(true);
    expect(createBudgetInputSchema.safeParse({ ...validInput, limitMinor: 0 }).success).toBe(false);
    expect(createBudgetInputSchema.safeParse({ ...validInput, limitMinor: MAX_AMOUNT_MINOR + 1 }).success).toBe(false);
    expect(createBudgetInputSchema.safeParse({ ...validInput, limitMinor: 10.5 }).success).toBe(false);
  });

  it('is strict: a currency, an owner or any other key is refused, and every field is needed', () => {
    for (const extra of [{ currency: 'USD' }, { userId: a }, { color: 'red' }]) {
      expect(createBudgetInputSchema.safeParse({ ...validInput, ...extra }).success).toBe(false);
    }
    for (const field of Object.keys(validInput)) {
      const { [field as keyof typeof validInput]: _left, ...rest } = validInput;
      expect(createBudgetInputSchema.safeParse(rest).success).toBe(false);
    }
  });

  it('puts the category checks under the field, where the API reports them', () => {
    expect(firstIssue(createBudgetInputSchema.safeParse({ ...validInput, categoryIds: [] }))).toBe('categoryIds: Choose at least one category');
    expect(firstIssue(createBudgetInputSchema.safeParse({ ...validInput, categoryIds: [a, a] }))).toBe('categoryIds: Choose each category once');
  });
});

describe('updateBudgetInputSchema', () => {
  it('takes any one field, or none, and checks what is given as the create schema does', () => {
    expect(updateBudgetInputSchema.parse({})).toEqual({});
    expect(updateBudgetInputSchema.parse({ name: ' New ' })).toEqual({ name: 'New' });
    expect(updateBudgetInputSchema.parse({ limitMinor: 5 })).toEqual({ limitMinor: 5 });
    expect(updateBudgetInputSchema.parse({ type: 'fixed' })).toEqual({ type: 'fixed' });
    expect(updateBudgetInputSchema.parse({ categoryIds: [b] })).toEqual({ categoryIds: [b] });
  });

  // The checks sit on the array, not on the object: in Zod 4, `.partial()` of an object that has
  // its own refinement throws, so a check on the object would stop this schema from being built.
  it('keeps the rules for the categories when they are given', () => {
    expect(firstIssue(updateBudgetInputSchema.safeParse({ categoryIds: [] }))).toBe('categoryIds: Choose at least one category');
    expect(firstIssue(updateBudgetInputSchema.safeParse({ categoryIds: [a, a] }))).toBe('categoryIds: Choose each category once');
    expect(updateBudgetInputSchema.safeParse({ categoryIds: undefined }).success).toBe(true);
  });

  it('refuses a currency, an owner, a single categoryId and a bad type', () => {
    for (const body of [{ currency: 'USD' }, { userId: a }, { categoryId: a }, { type: 'paced' }, { limitMinor: 0 }, { name: ' ' }]) {
      expect(updateBudgetInputSchema.safeParse(body).success).toBe(false);
    }
  });
});

describe('the response schemas', () => {
  const budget = { id: a, name: 'Fun money', categoryIds: [b], limitMinor: 30000, currency: 'EUR', type: 'fixed' } as const;

  it('describe a budget, and refuse one without its currency', () => {
    expect(budgetSchema.parse(budget)).toEqual(budget);
    expect(budgetsResponseSchema.parse({ budgets: [budget] })).toEqual({ budgets: [budget] });
    expect(budgetSchema.safeParse({ ...budget, currency: undefined }).success).toBe(false);
    expect(budgetSchema.safeParse({ ...budget, currency: 'eur' }).success).toBe(false);
  });

  // The API turns them into JSON Schema, which throws on a transform. A budget with no categories
  // is valid in a response: every category of it was deleted.
  it('convert to JSON Schema, and take a budget with no categories', () => {
    expect(() => z.toJSONSchema(budgetSchema, { target: 'draft-7' })).not.toThrow();
    expect(() => z.toJSONSchema(budgetsResponseSchema, { target: 'draft-7' })).not.toThrow();
    expect(budgetSchema.safeParse({ ...budget, categoryIds: [] }).success).toBe(true);
  });
});
