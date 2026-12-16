import { CATEGORY_COLORS, type Category, type CategoryColor } from '@extracker/shared';

export interface CategoryNode {
  category: Category;
  subcategories: Category[];
}

export interface CategoryTree {
  expense: CategoryNode[];
  income: CategoryNode[];
  /**
   * What is archived: each archived category with all its subcategories, then each archived
   * subcategory of an active category, with its parent.
   */
  archived: ArchivedEntry[];
}

export type ArchivedEntry =
  | { category: Category; parent: undefined; subcategories: Category[] }
  | { category: Category; parent: Category; subcategories: [] };

/**
 * Whether a category is out of the record form: archived itself, or a subcategory of an archived
 * category (D9). Restoring the parent brings back its subcategories as they were.
 */
export function isArchivedInEffect(category: Category, categories: Category[]): boolean {
  if (category.archived) return true;
  if (category.parentId === null) return false;
  return categories.some((candidate) => candidate.id === category.parentId && candidate.archived);
}

/** Every category in tree order, archived ones included: expense, then income, each by name. */
export function fullCategoryTree(categories: Category[], locale: string): CategoryNode[] {
  const collator = new Intl.Collator(locale);
  const byName = (a: Category, b: Category) => collator.compare(a.name, b.name) || (a.id < b.id ? -1 : 1);
  const nodes = categories
    .filter((category) => category.parentId === null)
    .sort(byName)
    .map((category) => ({
      category,
      subcategories: categories.filter((candidate) => candidate.parentId === category.id).sort(byName),
    }));
  return [...nodes.filter((node) => node.category.kind === 'expense'), ...nodes.filter((node) => node.category.kind === 'income')];
}

/**
 * Builds the two-level tree from the API's flat list: expense categories, then income, each sorted
 * by name in the user's locale (the API's own order is locale-free), with their sorted
 * subcategories. A subcategory whose parent is not in the list has no place and is left out.
 * The tree holds what is active; what is archived in effect is in `archived` (D11: the API
 * returns every category, and the screens choose).
 */
export function categoryTree(categories: Category[], locale: string): CategoryTree {
  const all = fullCategoryTree(categories, locale);
  const active = all
    .filter((node) => !node.category.archived)
    .map((node) => ({ category: node.category, subcategories: node.subcategories.filter((sub) => !sub.archived) }));
  const archived: ArchivedEntry[] = [
    ...all
      .filter((node) => node.category.archived)
      .map((node) => ({ category: node.category, parent: undefined, subcategories: node.subcategories })),
    ...all
      .filter((node) => !node.category.archived)
      .flatMap((node) =>
        node.subcategories
          .filter((sub) => sub.archived)
          .map((sub) => ({ category: sub, parent: node.category, subcategories: [] as [] })),
      ),
  ];
  return {
    expense: active.filter((node) => node.category.kind === 'expense'),
    income: active.filter((node) => node.category.kind === 'income'),
    archived,
  };
}

/**
 * The color the add form preselects: the one that the fewest top-level expense categories use, the
 * earliest in palette order on a tie. The palette is ordered so that neighbours are easy to tell
 * apart, so handing colors out in order keeps them apart. Colors repeat after seven.
 */
export function suggestedColor(categories: Category[]): CategoryColor {
  const uses = new Map<CategoryColor, number>(CATEGORY_COLORS.map((color) => [color, 0]));
  for (const category of categories) {
    if (category.parentId === null && category.kind === 'expense' && category.color) {
      uses.set(category.color, (uses.get(category.color) ?? 0) + 1);
    }
  }
  let best: CategoryColor = CATEGORY_COLORS[0];
  for (const color of CATEGORY_COLORS) {
    if ((uses.get(color) ?? 0) < (uses.get(best) ?? 0)) best = color;
  }
  return best;
}

/** What a color is called beside its swatch, so a color is never the only signal. */
export const COLOR_LABELS: Record<CategoryColor, string> = {
  purple: 'Purple',
  orange: 'Orange',
  green: 'Green',
  amber: 'Amber',
  pink: 'Pink',
  olive: 'Olive',
  slate: 'Slate',
};

/**
 * The class that sets `--category` for a category, in app.css. Income is drawn in its own color and
 * a subcategory in its parent's, so a top-level expense category is the only one with a color of its own.
 */
export function colorClass(category: Category, parent?: Category): string {
  const top = parent ?? category;
  return top.kind === 'income' || !top.color ? 'category-income' : `category-${top.color}`;
}

/**
 * How a category is named wherever it stands alone: "Food", and for a subcategory "Food › Groceries".
 * A subcategory is never shown by its name alone, because "Other" can be under Food and under
 * Shopping.
 */
export function categoryLabel(category: Category, parent?: Category): string {
  return parent ? `${parent.name} › ${category.name}` : category.name;
}
