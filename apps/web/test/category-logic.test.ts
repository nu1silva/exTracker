import { describe, expect, it } from 'vitest';
import { CATEGORY_COLORS, type Category, type CategoryColor } from '@extracker/shared';
import { ApiRequestError, UnauthorizedError } from '../src/api.ts';
import { messageForCategoryError, isCategoryInUse, isCategoryNameTaken, isStaleMergeTarget } from '../src/category-errors.ts';
import { COLOR_LABELS, categoryTree, colorClass, isArchivedInEffect, suggestedColor } from '../src/category-tree.ts';

let counter = 0;
function category(name: string, overrides: Partial<Category> = {}): Category {
  counter += 1;
  return {
    id: `00000000-0000-4000-8000-${String(counter).padStart(12, '0')}`,
    parentId: null,
    name,
    kind: 'expense',
    color: 'purple',
    archived: false,
    ...overrides,
  };
}
const sub = (name: string, parent: Category): Category => category(name, { parentId: parent.id, kind: parent.kind, color: null });
const income = (name: string): Category => category(name, { kind: 'income', color: null });

describe('categoryTree', () => {
  it('puts expense before income, and subcategories under their parents', () => {
    const food = category('Food', { color: 'orange' });
    const pay = income('Pay');
    const tree = categoryTree([pay, sub('Groceries', food), food, sub('Salary', pay)], 'en-IE');

    expect(tree.expense.map((node) => node.category.name)).toEqual(['Food']);
    expect(tree.expense[0]?.subcategories.map((row) => row.name)).toEqual(['Groceries']);
    expect(tree.income.map((node) => node.category.name)).toEqual(['Pay']);
    expect(tree.income[0]?.subcategories.map((row) => row.name)).toEqual(['Salary']);
  });

  it('sorts by name in the locale: ö sorts after z in Swedish, with o in English', () => {
    const names = ['Zed', 'Östen', 'Oscar'].map((name) => category(name));

    expect(categoryTree(names, 'en-IE').expense.map((node) => node.category.name)).toEqual(['Oscar', 'Östen', 'Zed']);
    expect(categoryTree(names, 'sv-SE').expense.map((node) => node.category.name)).toEqual(['Oscar', 'Zed', 'Östen']);
  });

  it('sorts the subcategories too, ignoring case', () => {
    const food = category('Food');
    const tree = categoryTree([sub('restaurants', food), sub('Bakery', food), sub('Groceries', food), food], 'en-IE');

    expect(tree.expense[0]?.subcategories.map((row) => row.name)).toEqual(['Bakery', 'Groceries', 'restaurants']);
  });

  it('leaves out a subcategory whose parent is not in the list', () => {
    const gone = category('Gone');
    const tree = categoryTree([sub('Orphan', gone), category('Food')], 'en-IE');

    expect(tree.expense.map((node) => node.category.name)).toEqual(['Food']);
    expect(tree.expense[0]?.subcategories).toEqual([]);
  });

  it('is empty for an empty list', () => {
    expect(categoryTree([], 'en-IE')).toEqual({ expense: [], income: [], archived: [] });
  });

  it('keeps archived categories out of the tree, and lists them after, with what is under them (D9)', () => {
    const transport = category('Transport', { archived: true });
    const bus = sub('Bus', transport);
    const fuel = sub('Fuel', transport);
    const food = category('Food');
    const groceries = sub('Groceries', food);
    const bakery = { ...sub('Bakery', food), archived: true };
    const pay = income('Pay');
    const bonus = { ...sub('Bonus', pay), archived: true };
    const tree = categoryTree([bonus, pay, fuel, bus, transport, bakery, groceries, food], 'en-IE');

    expect(tree.expense.map((node) => node.category.name)).toEqual(['Food']);
    expect(tree.expense[0]?.subcategories).toEqual([groceries]);
    expect(tree.income[0]?.subcategories).toEqual([]);
    // Archived categories with all their subcategories, then archived subcategories with their parents.
    expect(tree.archived).toEqual([
      { category: transport, parent: undefined, subcategories: [bus, fuel] },
      { category: bakery, parent: food, subcategories: [] },
      { category: bonus, parent: pay, subcategories: [] },
    ]);
  });
});

describe('isArchivedInEffect', () => {
  const transport = category('Transport', { archived: true });
  const bus = sub('Bus', transport);
  const food = category('Food');
  const bakery = { ...sub('Bakery', food), archived: true };
  const groceries = sub('Groceries', food);
  const list = [transport, bus, food, bakery, groceries];

  it('is true for an archived category, and for a subcategory of one', () => {
    expect(isArchivedInEffect(transport, list)).toBe(true);
    expect(isArchivedInEffect(bus, list)).toBe(true);
    expect(isArchivedInEffect(bakery, list)).toBe(true);
  });

  it('is false for an active category, and an active subcategory of one', () => {
    expect(isArchivedInEffect(food, list)).toBe(false);
    expect(isArchivedInEffect(groceries, list)).toBe(false);
  });
});

describe('suggestedColor', () => {
  const withColors = (colors: CategoryColor[]) => colors.map((color, index) => category(`C${index}`, { color }));

  it('starts at the first color of the palette', () => {
    expect(suggestedColor([])).toBe('purple');
  });

  it('takes the first color that is not used', () => {
    expect(suggestedColor(withColors(['purple']))).toBe('orange');
    expect(suggestedColor(withColors(['purple', 'green']))).toBe('orange');
    expect(suggestedColor(withColors(['purple', 'orange', 'green']))).toBe('amber');
  });

  it('takes the earliest of the least used once every color is used', () => {
    expect(suggestedColor(withColors([...CATEGORY_COLORS]))).toBe('purple');
    expect(suggestedColor(withColors([...CATEGORY_COLORS, 'purple']))).toBe('orange');
    expect(suggestedColor(withColors([...CATEGORY_COLORS, 'purple', 'orange', 'green', 'amber', 'pink', 'olive']))).toBe('slate');
  });

  it('does not count income categories or subcategories', () => {
    const food = category('Food', { color: 'purple' });
    expect(suggestedColor([income('Pay'), sub('Groceries', food)])).toBe('purple');
    expect(suggestedColor([food, sub('Groceries', food)])).toBe('orange');
  });
});

describe('colors', () => {
  it('has a label for every color, so a color is never the only signal', () => {
    for (const color of CATEGORY_COLORS) expect(COLOR_LABELS[color]).toMatch(/^[A-Z][a-z]+$/);
    expect(Object.keys(COLOR_LABELS)).toEqual([...CATEGORY_COLORS]);
  });

  it('gives a category its own class, income one class, and a subcategory its parent’s', () => {
    const food = category('Food', { color: 'orange' });
    expect(colorClass(food)).toBe('category-orange');
    expect(colorClass(income('Pay'))).toBe('category-income');
    expect(colorClass(sub('Groceries', food), food)).toBe('category-orange');
  });
});

describe('messageForCategoryError', () => {
  const apiError = (code: string, status = 409) => new ApiRequestError(status, { code, message: 'x' });

  it('says a taken name for a category, and names the parent for a subcategory, and that an archived one may have it (D3)', () => {
    expect(messageForCategoryError(apiError('CATEGORY_NAME_TAKEN'))).toBe(
      'You already have a category with that name. An archived category may have it: rename that one, or restore it.',
    );
    expect(messageForCategoryError(apiError('CATEGORY_NAME_TAKEN'), 'Food')).toBe(
      'Food already has a subcategory with that name. An archived one may have it: rename that one, or restore it.',
    );
  });

  it('has a sentence for a category that is gone and for input the form and the API disagree on', () => {
    expect(messageForCategoryError(apiError('NOT_FOUND', 404))).toBe('This category no longer exists.');
    expect(messageForCategoryError(apiError('INVALID_INPUT', 400))).toBe(
      'Some of the details are not valid. Check them and try again.',
    );
  });

  it('says why a category with records cannot be deleted, and what to do', () => {
    expect(messageForCategoryError(apiError('CATEGORY_HAS_RECORDS'))).toBe(
      'This category, or one of its subcategories, has records. Move them to another category to delete it, or archive it instead.',
    );
    expect(isCategoryInUse(apiError('CATEGORY_HAS_RECORDS'))).toBe(true);
    expect(isCategoryInUse(apiError('CATEGORY_NAME_TAKEN'))).toBe(false);
    expect(isCategoryInUse(new Error('x'))).toBe(false);
  });

  it('says when the category chosen for the records is gone or archived, and knows the list is stale then', () => {
    expect(messageForCategoryError(apiError('CATEGORY_NOT_FOUND', 404))).toBe('That category no longer exists. Choose another one.');
    expect(messageForCategoryError(apiError('CATEGORY_ARCHIVED'))).toBe(
      'That category is archived now. Choose another one, or restore it first.',
    );
    expect(isStaleMergeTarget(apiError('CATEGORY_NOT_FOUND', 404))).toBe(true);
    expect(isStaleMergeTarget(apiError('CATEGORY_ARCHIVED'))).toBe(true);
    expect(isStaleMergeTarget(apiError('NOT_FOUND', 404))).toBe(false);
    expect(isStaleMergeTarget(new Error('x'))).toBe(false);
  });

  it('has a sentence for an ended session, a network failure and anything else', () => {
    expect(messageForCategoryError(new UnauthorizedError())).toBe('Your session has ended. Sign in again.');
    expect(messageForCategoryError(new TypeError('Failed to fetch'))).toMatch(/reach/i);
    expect(messageForCategoryError(new Error('boom'))).toBeTruthy();
    expect(messageForCategoryError(apiError('INVALID_ORIGIN', 403))).toBeTruthy();
  });

  it('knows a name clash when it sees one', () => {
    expect(isCategoryNameTaken(apiError('CATEGORY_NAME_TAKEN'))).toBe(true);
    expect(isCategoryNameTaken(apiError('NOT_FOUND', 404))).toBe(false);
    expect(isCategoryNameTaken(new Error('x'))).toBe(false);
  });
});
