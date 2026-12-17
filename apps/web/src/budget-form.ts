import {
  createBudgetInputSchema,
  type Budget,
  type BudgetType,
  type Category,
  type CreateBudgetInput,
} from '@extracker/shared';
import { formatPlainAmount, parseAmount } from './money.ts';

/** What the New and Edit budget form holds. The limit is text, as typed. */
export interface BudgetFormValues {
  name: string;
  limit: string;
  type: BudgetType;
  categoryIds: string[];
}

export type BudgetFormField = 'name' | 'limit' | 'type' | 'categories';
export type BudgetFormErrors = Partial<Record<BudgetFormField, string>>;

/** The order of the fields on the form, for finding the first one with an error. */
export const BUDGET_FORM_FIELDS: BudgetFormField[] = ['name', 'limit', 'type', 'categories'];

export function emptyBudgetForm(): BudgetFormValues {
  return { name: '', limit: '', type: 'day_to_day', categoryIds: [] };
}

/** What the drawer starts with: the budget's own values when editing, an empty day-to-day budget when new. */
export function initialBudgetForm(budget: Budget | undefined, locale: string): BudgetFormValues {
  return budget ? formFromBudget(budget, locale) : emptyBudgetForm();
}

export function formFromBudget(budget: Budget, locale: string): BudgetFormValues {
  return {
    name: budget.name,
    limit: formatPlainAmount(budget.limitMinor, budget.currency, locale),
    type: budget.type,
    categoryIds: [...budget.categoryIds],
  };
}

// The API's field names, in the form's.
const formField: Record<string, BudgetFormField> = {
  name: 'name',
  limitMinor: 'limit',
  type: 'type',
  categoryIds: 'categories',
};

/**
 * Checks the form with the shared schema, the one the API uses, so the form refuses what the API
 * would, with the same messages. The limit is read first: its text is not a number yet. `currency`
 * is the budget's own, which is the base currency for a new budget (D3).
 */
export function validateBudgetForm(
  values: BudgetFormValues,
  currency: string,
  locale: string,
): { input: CreateBudgetInput } | { errors: BudgetFormErrors } {
  const errors: BudgetFormErrors = {};
  const limit = parseAmount(values.limit, currency, locale);
  if (!limit.ok) errors.limit = limit.error;

  const result = createBudgetInputSchema.safeParse({
    name: values.name,
    categoryIds: values.categoryIds,
    limitMinor: limit.ok ? limit.minor : 0,
    type: values.type,
  });
  if (!result.success) {
    for (const issue of result.error.issues) {
      const field = formField[String(issue.path[0])];
      if (field && errors[field] === undefined) errors[field] = issue.message;
    }
  }

  if (Object.keys(errors).length > 0 || !result.success) {
    // An issue the form has no field for, which means the form and the schema disagree.
    return { errors: Object.keys(errors).length > 0 ? errors : { name: 'Check the details and try again.' } };
  }
  return { input: result.data };
}

/** One line of the form's category list. */
export interface CategoryChoice {
  id: string;
  name: string;
  /** The `category-…` class that sets the swatch's color. */
  className: string;
  /** Archived, and still in this budget, so it may stay and may be taken out, but a new one is not offered (D7). */
  archived: boolean;
  /** The other budget that holds it, which a category may be in only one of (D2). */
  takenBy: string | undefined;
}

/**
 * The categories a budget can hold: the top-level expense categories (a category's subcategories
 * come with it), by name. An archived one is listed only when this budget has it. One that another
 * budget has is listed with that budget's name and cannot be chosen. `editingId` is the budget being
 * edited, whose own categories are free to it.
 */
export function categoryChoices(
  categories: Category[],
  budgets: Budget[],
  editingId: string | undefined,
  locale: string,
): CategoryChoice[] {
  const holder = new Map<string, Budget>();
  for (const budget of budgets) for (const id of budget.categoryIds) holder.set(id, budget);
  const collator = new Intl.Collator(locale);
  return categories
    .filter((category) => category.kind === 'expense' && category.parentId === null)
    .flatMap((category) => {
      const budget = holder.get(category.id);
      const mine = budget !== undefined && budget.id === editingId;
      if (category.archived && !mine) return [];
      return [
        {
          id: category.id,
          name: category.name,
          className: `category-${category.color ?? 'slate'}`,
          archived: category.archived,
          takenBy: budget !== undefined && !mine ? budget.name : undefined,
        },
      ];
    })
    .sort((a, b) => collator.compare(a.name, b.name) || (a.id < b.id ? -1 : 1));
}

/** The choice made or undone: the ids in the order they were chosen, each once. */
export function toggleCategory(ids: string[], id: string, on: boolean): string[] {
  const without = ids.filter((candidate) => candidate !== id);
  return on ? [...without, id] : without;
}

/**
 * The name of a new budget until one is typed: the first category chosen, so "Food" is one click.
 * Empty with none chosen.
 */
export function nameFromFirstCategory(ids: string[], choices: CategoryChoice[]): string {
  const first = ids[0];
  return choices.find((choice) => choice.id === first)?.name ?? '';
}
