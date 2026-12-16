import { z } from 'zod';
import { hasNoNul, noNulMessage } from './text.ts';

/** Only expense and income have categories. Transfers have none. */
export const CATEGORY_KINDS = ['expense', 'income'] as const;
export const categoryKindSchema = z.enum(CATEGORY_KINDS, 'Choose expense or income');

/**
 * The colors a category can have, in the order of the `--cat-*` tokens in `theme.css`, which was
 * checked for colour-blind separation between neighbours. The keys are neutral: the tokens are named
 * after the suggested categories, and a person can rename Housing. The database stores the key, never
 * a hex value, so the dark theme keeps working.
 */
export const CATEGORY_COLORS = ['purple', 'orange', 'green', 'amber', 'pink', 'olive', 'slate'] as const;
export const categoryColorSchema = z.enum(CATEGORY_COLORS, 'Choose a color');

export const CATEGORY_NAME_MAX_LENGTH = 50;

export const categoryNameSchema = z
  .string()
  .trim()
  .min(1, 'Enter a name')
  .max(CATEGORY_NAME_MAX_LENGTH, `Use at most ${CATEGORY_NAME_MAX_LENGTH} characters`)
  .refine(hasNoNul, noNulMessage);

/**
 * What the add-category form sends. A body with any other key, such as `userId`, is refused.
 *
 * A category has a `kind`, and a `color` if it is an expense. A subcategory has only a name and its
 * `parentId`: it takes the parent's kind and color, so neither can be sent.
 */
export const createCategoryInputSchema = z
  .strictObject({
    name: categoryNameSchema,
    kind: categoryKindSchema.optional(),
    color: categoryColorSchema.optional(),
    parentId: z.uuid().optional(),
  })
  .superRefine((input, context) => {
    const refuse = (path: 'kind' | 'color', message: string) => context.addIssue({ code: 'custom', path: [path], message });

    if (input.parentId !== undefined) {
      if (input.kind !== undefined) refuse('kind', "A subcategory takes its parent's kind");
      if (input.color !== undefined) refuse('color', "A subcategory takes its parent's color");
    } else if (input.kind === undefined) {
      refuse('kind', 'Choose expense or income');
    } else if (input.kind === 'expense' && input.color === undefined) {
      refuse('color', 'Choose a color');
    } else if (input.kind === 'income' && input.color !== undefined) {
      refuse('color', 'Income categories have no color');
    }
  });

/**
 * What the edit form sends. Only the fields it contains change. There is no `kind` or `parentId`:
 * they cannot change once the category exists, because every later record would change meaning.
 * Whether the row may have a color depends on the row, so the database's CHECK decides that.
 */
export const updateCategoryInputSchema = z
  .strictObject({
    name: categoryNameSchema,
    color: categoryColorSchema,
  })
  .partial();

/**
 * The body of `POST /api/categories/:id/merge`: the category that receives every record of the one
 * being deleted and of its subcategories. The API checks that it is of the same kind, active, and
 * outside the category being deleted, because those need the rows.
 */
export const mergeCategoryInputSchema = z.strictObject({
  intoId: z.uuid({ error: 'Choose a category' }),
});

// The response schemas below are built from plain pieces. The API turns them into JSON Schema with
// z.toJSONSchema, which throws on a transform, so they must not reuse `categoryNameSchema`.

/** One shape everywhere: in the list, as the answer to a write, and later inside records. */
export const categorySchema = z.object({
  id: z.uuid(),
  /** `null` for a category, the category's id for a subcategory. */
  parentId: z.uuid().nullable(),
  name: z.string(),
  kind: categoryKindSchema,
  /** `null` for income categories and for subcategories, which are drawn in the parent's color. */
  color: categoryColorSchema.nullable(),
  /**
   * The row's own state. A subcategory of an archived category is archived in effect whatever this
   * says; the parent is in the same list.
   */
  archived: z.boolean(),
});

/** Body of GET /api/categories: a flat list. The web app builds the tree. */
export const categoriesResponseSchema = z.object({
  categories: z.array(categorySchema),
});

export type CategoryKind = z.infer<typeof categoryKindSchema>;
export type CategoryColor = z.infer<typeof categoryColorSchema>;
export type CreateCategoryInput = z.infer<typeof createCategoryInputSchema>;
export type UpdateCategoryInput = z.infer<typeof updateCategoryInputSchema>;
export type MergeCategoryInput = z.infer<typeof mergeCategoryInputSchema>;
export type Category = z.infer<typeof categorySchema>;
export type CategoriesResponse = z.infer<typeof categoriesResponseSchema>;

export type DefaultCategory = {
  readonly name: string;
  readonly kind: CategoryKind;
  readonly color: CategoryColor | null;
  readonly subcategories: readonly string[];
};

const suggest = (
  name: string,
  kind: CategoryKind,
  color: CategoryColor | null,
  subcategories: readonly string[] = [],
): DefaultCategory => Object.freeze({ name, kind, color, subcategories: Object.freeze([...subcategories]) });

/**
 * The set that new users start with, and that an empty list can add. It is the one in the Settings
 * design: eight categories and sixteen subcategories, colored in palette order. The web app shows it
 * on the empty list and the API inserts it. "Credit card bill" is an ordinary category.
 */
export const DEFAULT_CATEGORIES: readonly DefaultCategory[] = Object.freeze([
  suggest('Housing', 'expense', 'purple', ['Rent', 'Energy', 'Internet']),
  suggest('Food', 'expense', 'orange', ['Groceries', 'Restaurants']),
  suggest('Shopping', 'expense', 'green', ['Clothing', 'Online orders', 'Home']),
  suggest('Transport', 'expense', 'amber', ['Public transport', 'Car share']),
  suggest('Health', 'expense', 'pink', ['Insurance']),
  suggest('Leisure', 'expense', 'olive', ['Going out', 'Books', 'Subscriptions']),
  suggest('Credit card bill', 'expense', 'slate'),
  suggest('Income', 'income', null, ['Salary', 'Other income']),
]);
