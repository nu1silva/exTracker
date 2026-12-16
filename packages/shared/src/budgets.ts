import { z } from 'zod';

/**
 * The two kinds of budget. A day-to-day budget is measured against today; a fixed cost is paid
 * once a month, so it is not.
 */
export const BUDGET_TYPES = ['day_to_day', 'fixed'] as const;
export const budgetTypeSchema = z.enum(BUDGET_TYPES, 'Choose day-to-day or fixed cost');

export type BudgetType = z.infer<typeof budgetTypeSchema>;
