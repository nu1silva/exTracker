import { describe, expect, it } from 'vitest';
import type { Category } from '@extracker/shared';
import {
  emptyCategoryForm,
  formFromCategory,
  hasOwnColor,
  validateCategoryEdit,
  validateNewCategory,
} from '../src/category-form.ts';
import { editCategoryPath, newCategoryPath, newSubcategoryPath, categoriesPath } from '../src/category-paths.ts';

const id = '00000000-0000-4000-8000-000000000001';
const food: Category = { id, parentId: null, name: 'Food', kind: 'expense', color: 'orange', archived: false };
const pay: Category = { id, parentId: null, name: 'Pay', kind: 'income', color: null, archived: false };
const groceries: Category = { id, parentId: '00000000-0000-4000-8000-000000000002', name: 'Groceries', kind: 'expense', color: null, archived: false };

describe('the form’s starting values', () => {
  it('start an empty expense category in the suggested color', () => {
    expect(emptyCategoryForm('amber')).toEqual({ kind: 'expense', name: '', color: 'amber' });
    expect(emptyCategoryForm('amber', 'income')).toEqual({ kind: 'income', name: '', color: 'amber' });
  });

  it('start from a category, with the first color for one that has none', () => {
    expect(formFromCategory(food)).toEqual({ kind: 'expense', name: 'Food', color: 'orange' });
    expect(formFromCategory(pay)).toEqual({ kind: 'income', name: 'Pay', color: 'purple' });
    expect(formFromCategory(groceries).name).toBe('Groceries');
  });

  it('say that only a top-level expense category has a color of its own', () => {
    expect(hasOwnColor(food)).toBe(true);
    expect(hasOwnColor(pay)).toBe(false);
    expect(hasOwnColor(groceries)).toBe(false);
  });
});

describe('validateNewCategory', () => {
  const values = { kind: 'expense', name: ' Pets ', color: 'pink' } as const;

  it('sends an expense category with its kind and color, trimmed', () => {
    expect(validateNewCategory(values)).toEqual({ input: { name: 'Pets', kind: 'expense', color: 'pink' } });
  });

  it('sends an income category with no color, even though the form still holds one', () => {
    expect(validateNewCategory({ ...values, kind: 'income' })).toEqual({ input: { name: 'Pets', kind: 'income' } });
  });

  it('sends a subcategory with only its name and its parent', () => {
    expect(validateNewCategory(values, id)).toEqual({ input: { name: 'Pets', parentId: id } });
  });

  it('refuses an empty, blank, long or NUL name, on the name field, with the API’s messages', () => {
    expect(validateNewCategory({ ...values, name: '' })).toEqual({ errors: { name: 'Enter a name' } });
    expect(validateNewCategory({ ...values, name: '   ' })).toEqual({ errors: { name: 'Enter a name' } });
    expect(validateNewCategory({ ...values, name: 'x'.repeat(51) })).toEqual({ errors: { name: 'Use at most 50 characters' } });
    expect(validateNewCategory({ ...values, name: 'a\u0000b' })).toEqual({ errors: { name: 'Remove the null character' } });
    expect(validateNewCategory({ ...values, name: '' }, id)).toEqual({ errors: { name: 'Enter a name' } });
  });
});

describe('validateCategoryEdit', () => {
  const values = { kind: 'expense', name: ' Meals ', color: 'olive' } as const;

  it('sends the name and the color of a top-level expense category', () => {
    expect(validateCategoryEdit(values, food)).toEqual({ input: { name: 'Meals', color: 'olive' } });
  });

  it('sends only the name for an income category and for a subcategory, which have no color of their own', () => {
    expect(validateCategoryEdit(values, pay)).toEqual({ input: { name: 'Meals' } });
    expect(validateCategoryEdit(values, groceries)).toEqual({ input: { name: 'Meals' } });
  });

  it('refuses a bad name on the name field', () => {
    expect(validateCategoryEdit({ ...values, name: ' ' }, food)).toEqual({ errors: { name: 'Enter a name' } });
  });
});

describe('the drawer addresses', () => {
  it('are under /settings/categories, so the Back button closes a drawer', () => {
    expect(categoriesPath).toBe('/settings/categories');
    expect(newCategoryPath).toBe('/settings/categories/new');
    expect(editCategoryPath(id)).toBe(`/settings/categories/${id}/edit`);
    expect(newSubcategoryPath(id)).toBe(`/settings/categories/${id}/new`);
  });
});
