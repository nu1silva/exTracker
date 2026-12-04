import {
  CATEGORY_COLORS,
  createCategoryInputSchema,
  updateCategoryInputSchema,
  type Category,
  type CategoryColor,
  type CategoryKind,
  type CreateCategoryInput,
  type UpdateCategoryInput,
} from '@extracker/shared';

/**
 * What the add and edit form holds. The kind and the color only matter for a top-level category:
 * a subcategory takes both from its parent, and an income category has no color.
 */
export interface CategoryFormValues {
  kind: CategoryKind;
  name: string;
  color: CategoryColor;
}

export type CategoryFormField = keyof CategoryFormValues;
export type CategoryFormErrors = Partial<Record<CategoryFormField, string>>;

/** The order of the fields on the form, for finding the first one with an error. */
export const CATEGORY_FORM_FIELDS: CategoryFormField[] = ['kind', 'name', 'color'];

export function emptyCategoryForm(color: CategoryColor, kind: CategoryKind = 'expense'): CategoryFormValues {
  return { kind, name: '', color };
}

export function formFromCategory(category: Category): CategoryFormValues {
  return { kind: category.kind, name: category.name, color: category.color ?? CATEGORY_COLORS[0] };
}

/** Whether a category has a color of its own: only top-level expense categories do. */
export function hasOwnColor(category: Pick<Category, 'parentId' | 'kind'>): boolean {
  return category.parentId === null && category.kind === 'expense';
}

function errorsFrom(issues: { path: PropertyKey[]; message: string }[]): CategoryFormErrors {
  const errors: CategoryFormErrors = {};
  for (const issue of issues) {
    const field = CATEGORY_FORM_FIELDS.find((candidate) => candidate === issue.path[0]);
    if (field && errors[field] === undefined) errors[field] = issue.message;
  }
  // An issue the form has no field for, which means the form and the schema disagree.
  return Object.keys(errors).length > 0 ? errors : { name: 'Check the details and try again.' };
}

/**
 * Checks a new category or subcategory with the shared schema, the one the API uses, so the form
 * refuses what the API would, with the same messages. A subcategory is sent with only its name and
 * its parent.
 */
export function validateNewCategory(
  values: CategoryFormValues,
  parentId?: string,
): { input: CreateCategoryInput } | { errors: CategoryFormErrors } {
  const body =
    parentId !== undefined
      ? { name: values.name, parentId }
      : values.kind === 'expense'
        ? { name: values.name, kind: values.kind, color: values.color }
        : { name: values.name, kind: values.kind };
  const result = createCategoryInputSchema.safeParse(body);
  return result.success ? { input: result.data } : { errors: errorsFrom(result.error.issues) };
}

/** Checks the changes to a category. The color is sent only for a category that has one. */
export function validateCategoryEdit(
  values: CategoryFormValues,
  category: Pick<Category, 'parentId' | 'kind'>,
): { input: UpdateCategoryInput } | { errors: CategoryFormErrors } {
  const body = hasOwnColor(category) ? { name: values.name, color: values.color } : { name: values.name };
  const result = updateCategoryInputSchema.safeParse(body);
  return result.success ? { input: result.data } : { errors: errorsFrom(result.error.issues) };
}
