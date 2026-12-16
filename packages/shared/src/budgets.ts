import { z } from 'zod';
import { positiveAmountMinorSchema } from './accounts.ts';
import { currencyCodeSchema } from './settings.ts';
import { hasNoNul, noNulMessage } from './text.ts';

/**
 * The two kinds of budget. A day-to-day budget is measured against today; a fixed cost is paid
 * once a month, so it is not.
 */
export const BUDGET_TYPES = ['day_to_day', 'fixed'] as const;
export const budgetTypeSchema = z.enum(BUDGET_TYPES, 'Choose day-to-day or fixed cost');

export const BUDGET_NAME_MAX_LENGTH = 50;

export const budgetNameSchema = z
  .string()
  .trim()
  .min(1, 'Enter a name')
  .max(BUDGET_NAME_MAX_LENGTH, `Use at most ${BUDGET_NAME_MAX_LENGTH} characters`)
  .refine(hasNoNul, noNulMessage);

/**
 * Far above the eight suggested categories. It stops a body from binding thousands of ids into one
 * `IN` list: the API's body limit alone would allow about 25,000.
 */
export const MAX_BUDGET_CATEGORIES = 50;

/**
 * The categories a budget holds. Every check is on the array and none on the object around it: in
 * Zod 4 `.partial()` throws on an object schema with a refinement of its own, and the update
 * schema is made with it. Whether they are top-level expense categories is for the API, which has
 * the rows.
 */
export const budgetCategoryIdsSchema = z
  .array(z.uuid({ error: 'Choose a category' }))
  .min(1, 'Choose at least one category')
  .max(MAX_BUDGET_CATEGORIES, `Choose at most ${MAX_BUDGET_CATEGORIES} categories`)
  .refine((ids) => new Set(ids).size === ids.length, 'Choose each category once');

/**
 * What the budget form sends. A body with any other key, such as `userId` or `currency`, is
 * refused: the API takes the currency from the person's base currency (D3).
 */
export const createBudgetInputSchema = z.strictObject({
  name: budgetNameSchema,
  categoryIds: budgetCategoryIdsSchema,
  /** The monthly limit, in the budget's currency. */
  limitMinor: positiveAmountMinorSchema,
  type: budgetTypeSchema,
});

/** Every field may be left out. `categoryIds`, when given, is the whole new set. */
export const updateBudgetInputSchema = createBudgetInputSchema.partial();

// The response schemas below are built from plain pieces. The API turns them into JSON Schema with
// z.toJSONSchema, which throws on a transform, so they must not reuse `budgetNameSchema`.

/** One shape everywhere: in the list and as the answer to a write. */
export const budgetSchema = z.object({
  id: z.uuid(),
  name: z.string(),
  /** The top-level expense categories it holds, each with its subcategories. In no particular order. */
  categoryIds: z.array(z.uuid()),
  limitMinor: positiveAmountMinorSchema,
  /** The base currency when the budget was made. It never changes. */
  currency: currencyCodeSchema,
  type: budgetTypeSchema,
});

/** Body of GET /api/budgets. */
export const budgetsResponseSchema = z.object({
  budgets: z.array(budgetSchema),
});

export type BudgetType = z.infer<typeof budgetTypeSchema>;
export type CreateBudgetInput = z.infer<typeof createBudgetInputSchema>;
export type UpdateBudgetInput = z.infer<typeof updateBudgetInputSchema>;
export type Budget = z.infer<typeof budgetSchema>;
export type BudgetsResponse = z.infer<typeof budgetsResponseSchema>;
