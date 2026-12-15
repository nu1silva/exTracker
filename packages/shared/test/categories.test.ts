import { describe, expect, it } from 'vitest';
import { z } from 'zod';
import {
  CATEGORY_COLORS,
  CATEGORY_KINDS,
  CATEGORY_NAME_MAX_LENGTH,
  DEFAULT_CATEGORIES,
  categoriesResponseSchema,
  categoryColorSchema,
  categoryKindSchema,
  categoryNameSchema,
  categorySchema,
  mergeCategoryInputSchema,
  createCategoryInputSchema,
  updateCategoryInputSchema,
} from '../src/categories.ts';

const parentId = '0f1f3b2e-6b0a-4c55-9d6e-3f7a1d2b4c5e';

const validCategory = {
  id: '5f1d2c3b-4a59-4e6f-8d7c-0a1b2c3d4e5f',
  parentId: null,
  name: 'Housing',
  kind: 'expense',
  color: 'purple',
  archived: false,
} as const;

/** The first problem the way the API reports it: the field, then the message. */
function firstIssue(result: z.ZodSafeParseResult<unknown>) {
  if (result.success) throw new Error('Expected the parse to fail');
  const [issue] = result.error.issues;
  return `${issue?.path.join('.')}: ${issue?.message}`;
}

describe('categoryKindSchema and categoryColorSchema', () => {
  it('accept the two kinds and the seven colors, in palette order, and nothing else', () => {
    expect(CATEGORY_KINDS).toEqual(['expense', 'income']);
    expect(CATEGORY_COLORS).toEqual(['purple', 'orange', 'green', 'amber', 'pink', 'olive', 'slate']);
    for (const kind of CATEGORY_KINDS) expect(categoryKindSchema.safeParse(kind).success).toBe(true);
    for (const color of CATEGORY_COLORS) expect(categoryColorSchema.safeParse(color).success).toBe(true);
    for (const kind of ['transfer', 'Expense', '', 5, null]) expect(categoryKindSchema.safeParse(kind).success).toBe(false);
    for (const color of ['red', 'Orange', '#d95926', '', 5, null]) {
      expect(categoryColorSchema.safeParse(color).success).toBe(false);
    }
  });
});

describe('categoryNameSchema', () => {
  it('trims, and accepts 1 to 50 characters', () => {
    expect(CATEGORY_NAME_MAX_LENGTH).toBe(50);
    expect(categoryNameSchema.parse('  Food ')).toBe('Food');
    expect(categoryNameSchema.parse('x')).toBe('x');
    expect(categoryNameSchema.parse('x'.repeat(50))).toBe('x'.repeat(50));
    expect(categoryNameSchema.parse(` ${'x'.repeat(50)} `)).toBe('x'.repeat(50));
  });

  it('refuses an empty or blank name, and one over 50 characters', () => {
    for (const name of ['', '   ']) expect(firstIssue(categoryNameSchema.safeParse(name))).toBe(': Enter a name');
    expect(firstIssue(categoryNameSchema.safeParse('x'.repeat(51)))).toBe(': Use at most 50 characters');
  });

  it('refuses a NUL character, which Postgres cannot store, and keeps other control characters', () => {
    expect(firstIssue(categoryNameSchema.safeParse('a\u0000b'))).toBe(': Remove the null character');
    expect(categoryNameSchema.safeParse('a\u0001b').success).toBe(true);
  });
});

describe('createCategoryInputSchema', () => {
  it('accepts an expense category with a color, and an income category without one', () => {
    const expense = { name: 'Food', kind: 'expense', color: 'orange' };
    const income = { name: 'Income', kind: 'income' };
    expect(createCategoryInputSchema.parse(expense)).toEqual(expense);
    expect(createCategoryInputSchema.parse(income)).toEqual(income);
  });

  it('accepts a subcategory with only a name and a parent', () => {
    const input = { name: 'Groceries', parentId };
    expect(createCategoryInputSchema.parse(input)).toEqual(input);
  });

  it('trims the name', () => {
    expect(createCategoryInputSchema.parse({ name: '  Food ', kind: 'expense', color: 'orange' }).name).toBe('Food');
  });

  it('needs a kind when there is no parent', () => {
    expect(firstIssue(createCategoryInputSchema.safeParse({ name: 'Food' }))).toBe('kind: Choose expense or income');
    expect(firstIssue(createCategoryInputSchema.safeParse({ name: 'Food', color: 'orange' }))).toBe(
      'kind: Choose expense or income',
    );
  });

  it('needs a color for an expense category, and refuses one for an income category', () => {
    expect(firstIssue(createCategoryInputSchema.safeParse({ name: 'Food', kind: 'expense' }))).toBe(
      'color: Choose a color',
    );
    expect(firstIssue(createCategoryInputSchema.safeParse({ name: 'Pay', kind: 'income', color: 'orange' }))).toBe(
      'color: Income categories have no color',
    );
  });

  it('refuses a kind or a color on a subcategory, each on its own field', () => {
    expect(firstIssue(createCategoryInputSchema.safeParse({ name: 'Groceries', parentId, kind: 'expense' }))).toBe(
      "kind: A subcategory takes its parent's kind",
    );
    expect(firstIssue(createCategoryInputSchema.safeParse({ name: 'Groceries', parentId, color: 'orange' }))).toBe(
      "color: A subcategory takes its parent's color",
    );
    const both = createCategoryInputSchema.safeParse({ name: 'Groceries', parentId, kind: 'expense', color: 'orange' });
    expect(both.success ? [] : both.error.issues.map((issue) => issue.path.join('.'))).toEqual(['kind', 'color']);
  });

  it('refuses an unknown kind or color with a message for the field', () => {
    expect(firstIssue(createCategoryInputSchema.safeParse({ name: 'Food', kind: 'transfer' }))).toBe(
      'kind: Choose expense or income',
    );
    expect(firstIssue(createCategoryInputSchema.safeParse({ name: 'Food', kind: 'expense', color: 'red' }))).toBe(
      'color: Choose a color',
    );
  });

  it('refuses a name that is empty, blank, too long or holds a NUL character', () => {
    const base = { kind: 'expense', color: 'orange' };
    expect(firstIssue(createCategoryInputSchema.safeParse({ ...base, name: '' }))).toBe('name: Enter a name');
    expect(firstIssue(createCategoryInputSchema.safeParse({ ...base, name: '   ' }))).toBe('name: Enter a name');
    expect(firstIssue(createCategoryInputSchema.safeParse({ ...base, name: 'x'.repeat(51) }))).toBe(
      'name: Use at most 50 characters',
    );
    expect(firstIssue(createCategoryInputSchema.safeParse({ ...base, name: 'a\u0000b' }))).toBe(
      'name: Remove the null character',
    );
  });

  it('refuses a parentId that is not a uuid', () => {
    expect(firstIssue(createCategoryInputSchema.safeParse({ name: 'Groceries', parentId: 'food' }))).toMatch(/^parentId: /);
  });

  it('refuses any other key, such as userId, and bodies that are not objects', () => {
    const body = { name: 'Food', kind: 'expense', color: 'orange' };
    expect(createCategoryInputSchema.safeParse({ ...body, userId: parentId }).success).toBe(false);
    expect(createCategoryInputSchema.safeParse({ ...body, id: parentId }).success).toBe(false);
    for (const input of [[], null, 'Food', 5, undefined]) {
      expect(createCategoryInputSchema.safeParse(input).success).toBe(false);
    }
  });
});

describe('updateCategoryInputSchema', () => {
  it('is partial: a name, a color, both, or neither', () => {
    expect(updateCategoryInputSchema.parse({ name: ' Home ' })).toEqual({ name: 'Home' });
    expect(updateCategoryInputSchema.parse({ color: 'pink' })).toEqual({ color: 'pink' });
    expect(updateCategoryInputSchema.parse({ name: 'Home', color: 'pink' })).toEqual({ name: 'Home', color: 'pink' });
    expect(updateCategoryInputSchema.parse({})).toEqual({});
  });

  it('is strict: kind, parentId, userId and unknown keys are refused', () => {
    for (const key of ['kind', 'parentId', 'userId', 'id', 'archived']) {
      expect(updateCategoryInputSchema.safeParse({ name: 'Home', [key]: parentId }).success, key).toBe(false);
    }
  });

  it('checks the fields it is given', () => {
    expect(firstIssue(updateCategoryInputSchema.safeParse({ name: '  ' }))).toBe('name: Enter a name');
    expect(firstIssue(updateCategoryInputSchema.safeParse({ color: 'red' }))).toBe('color: Choose a color');
    expect(updateCategoryInputSchema.safeParse({ color: null }).success).toBe(false);
  });
});

describe('mergeCategoryInputSchema', () => {
  it('takes the id of the category that receives the records', () => {
    expect(mergeCategoryInputSchema.parse({ intoId: parentId })).toEqual({ intoId: parentId });
  });

  it('needs a uuid', () => {
    expect(firstIssue(mergeCategoryInputSchema.safeParse({}))).toBe('intoId: Choose a category');
    expect(firstIssue(mergeCategoryInputSchema.safeParse({ intoId: 'food' }))).toBe('intoId: Choose a category');
    expect(mergeCategoryInputSchema.safeParse({ intoId: null }).success).toBe(false);
  });

  it('is strict', () => {
    expect(mergeCategoryInputSchema.safeParse({ intoId: parentId, userId: parentId }).success).toBe(false);
    expect(mergeCategoryInputSchema.safeParse({ intoId: parentId, id: parentId }).success).toBe(false);
  });
});

describe('categorySchema and categoriesResponseSchema', () => {
  it('accepts a category, an income category and a subcategory', () => {
    expect(categorySchema.parse(validCategory)).toEqual(validCategory);
    const income = { ...validCategory, name: 'Income', kind: 'income', color: null };
    expect(categorySchema.parse(income)).toEqual(income);
    const sub = { ...validCategory, parentId, name: 'Rent', color: null };
    expect(categorySchema.parse(sub)).toEqual(sub);
  });

  it('refuses a color outside the palette, a missing parentId and an id that is not a uuid', () => {
    expect(categorySchema.safeParse({ ...validCategory, color: 'red' }).success).toBe(false);
    expect(categorySchema.safeParse({ ...validCategory, id: 'x' }).success).toBe(false);
    const { parentId: _omitted, ...withoutParent } = validCategory;
    expect(categorySchema.safeParse(withoutParent).success).toBe(false);
  });

  it('needs archived, as a boolean', () => {
    expect(categorySchema.parse({ ...validCategory, archived: true }).archived).toBe(true);
    const { archived: _omitted, ...withoutArchived } = validCategory;
    expect(categorySchema.safeParse(withoutArchived).success).toBe(false);
    expect(categorySchema.safeParse({ ...validCategory, archived: 'yes' }).success).toBe(false);
  });

  it('keeps the list in an object, so a field can be added later', () => {
    expect(categoriesResponseSchema.parse({ categories: [validCategory] })).toEqual({ categories: [validCategory] });
    expect(categoriesResponseSchema.safeParse([validCategory]).success).toBe(false);
  });

  it('converts to JSON Schema, which the API needs for its response schemas, with color nullable', () => {
    const converted = z.toJSONSchema(categoriesResponseSchema, { target: 'draft-7' });
    expect(converted).toMatchObject({ type: 'object' });
    const { categories } = (converted as unknown as { properties: { categories: { items: { properties: Record<string, unknown> } } } })
      .properties;
    expect(categories.items.properties.color).toEqual({ anyOf: [{ type: 'string', enum: [...CATEGORY_COLORS] }, { type: 'null' }] });
  });
});

describe('DEFAULT_CATEGORIES', () => {
  const subcategories = DEFAULT_CATEGORIES.flatMap((category) => category.subcategories);

  it('has the 8 categories and 16 subcategories of the Settings design', () => {
    expect(DEFAULT_CATEGORIES.map((category) => category.name)).toEqual([
      'Housing',
      'Food',
      'Shopping',
      'Transport',
      'Health',
      'Leisure',
      'Credit card bill',
      'Income',
    ]);
    expect(subcategories).toHaveLength(16);
    expect(DEFAULT_CATEGORIES.find((category) => category.name === 'Food')?.subcategories).toEqual([
      'Groceries',
      'Restaurants',
    ]);
  });

  it('colors the seven expense categories once each, in palette order, and the income category not at all', () => {
    const expenses = DEFAULT_CATEGORIES.filter((category) => category.kind === 'expense');
    expect(expenses.map((category) => category.color)).toEqual([...CATEGORY_COLORS]);
    const income = DEFAULT_CATEGORIES.filter((category) => category.kind === 'income');
    expect(income).toHaveLength(1);
    expect(income[0]?.color).toBeNull();
  });

  it('passes the create schemas, a category and then each subcategory under it', () => {
    for (const category of DEFAULT_CATEGORIES) {
      const input = category.color
        ? { name: category.name, kind: category.kind, color: category.color }
        : { name: category.name, kind: category.kind };
      expect(createCategoryInputSchema.safeParse(input).success, category.name).toBe(true);
      for (const name of category.subcategories) {
        expect(createCategoryInputSchema.safeParse({ name, parentId }).success, name).toBe(true);
      }
    }
  });

  it('has top-level names that are unique ignoring case, and subcategory names unique within each parent', () => {
    const lower = (names: readonly string[]) => names.map((name) => name.toLowerCase());
    const top = lower(DEFAULT_CATEGORIES.map((category) => category.name));
    expect(new Set(top).size).toBe(top.length);
    for (const category of DEFAULT_CATEGORIES) {
      const names = lower(category.subcategories);
      expect(new Set(names).size, category.name).toBe(names.length);
    }
  });

  it('cannot be changed by the code that reads it', () => {
    expect(Object.isFrozen(DEFAULT_CATEGORIES)).toBe(true);
    for (const category of DEFAULT_CATEGORIES) {
      expect(Object.isFrozen(category), category.name).toBe(true);
      expect(Object.isFrozen(category.subcategories), category.name).toBe(true);
    }
  });
});
