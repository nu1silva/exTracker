import { randomUUID } from 'node:crypto';
import { and, eq, isNull, sql } from 'drizzle-orm';
import {
  DEFAULT_CATEGORIES,
  type Category,
  type CategoryColor,
  type CategoryKind,
  type CreateCategoryInput,
  type UpdateCategoryInput,
} from '@extracker/shared';
import type { DrizzleDb } from './db/client.ts';
import { categories } from './db/schema.ts';
import { constraintOf } from './db-error.ts';
import { httpError } from './http-error.ts';

// Every query that touches `categories` is here. Each one puts `user_id = $user` in the same
// statement as the rest, so no code path loads a row first and checks its owner afterwards.

// Exactly the fields of the response, so `user_id` never reaches a client.
const columns = {
  id: categories.id,
  parentId: categories.parentId,
  name: categories.name,
  kind: categories.kind,
  color: categories.color,
  archivedAt: categories.archivedAt,
};

type CategoryRow = Omit<Category, 'kind' | 'color' | 'archived'> & {
  kind: string;
  color: string | null;
  archivedAt: Date | null;
};

// The CHECKs on the table keep `kind` and `color` to the shared lists. The response says whether the
// row itself is archived, not when (D6).
function toCategory({ archivedAt, ...row }: CategoryRow): Category {
  return { ...row, kind: row.kind as CategoryKind, color: row.color as CategoryColor | null, archived: archivedAt !== null };
}

/** The 409 for a name that is taken, worded by which index refused it. Anything else is not ours to explain. */
function nameTaken(error: unknown) {
  const { code, constraint } = constraintOf(error);
  if (code !== '23505') return undefined;
  if (constraint === 'categories_top_name_key') {
    return httpError(409, 'CATEGORY_NAME_TAKEN', 'You already have a category with that name.');
  }
  if (constraint === 'categories_sub_name_key') {
    return httpError(409, 'CATEGORY_NAME_TAKEN', 'That category already has a subcategory with that name.');
  }
  return undefined;
}

// Sorted here, not with ORDER BY: Postgres sorts text by the database's collation and PGlite by
// code point, so the order would differ between installations and from the tests. The id settles
// names that the collator treats as equal.
const collator = new Intl.Collator('und');

function byName(a: Category, b: Category) {
  return collator.compare(a.name, b.name) || (a.id < b.id ? -1 : 1);
}

export async function listCategories(db: DrizzleDb, userId: string): Promise<Category[]> {
  const rows = await db.select(columns).from(categories).where(eq(categories.userId, userId));
  return rows.map(toCategory).sort(byName);
}

/**
 * Adds a category, or a subcategory when the input has a `parentId`. Undefined when that parent is
 * not this user's, does not exist, or is a subcategory itself: the three look the same on purpose.
 */
export async function createCategory(
  db: DrizzleDb,
  userId: string,
  input: CreateCategoryInput,
): Promise<Category | undefined> {
  try {
    if (input.parentId === undefined) {
      if (input.kind === undefined) throw new Error('A category needs a kind; the schema should have refused this');
      const [row] = await db
        .insert(categories)
        .values({ userId, kind: input.kind, name: input.name, color: input.color ?? null })
        .returning(columns);
      return row && toCategory(row);
    }

    // One statement takes the owner and the kind from the parent, and only finds a top-level
    // parent of this user. The table has no rule against a third level, so this is where it is kept.
    const parentId = input.parentId;
    const [row] = await db
      .insert(categories)
      .select(
        db
          .select({
            // Drizzle needs every column of the table, in the table's order, and makes no
            // defaults for a select, so the ones the table has are written out here.
            id: sql<string>`pg_catalog.gen_random_uuid()`.as('id'),
            userId: categories.userId,
            parentId: categories.id,
            kind: categories.kind,
            name: sql<string>`${input.name}::text`.as('name'),
            color: sql<string | null>`null::text`.as('color'),
            createdAt: sql<Date>`now()`.as('created_at'),
            updatedAt: sql<Date>`now()`.as('updated_at'),
            archivedAt: sql<Date | null>`null::timestamptz`.as('archived_at'),
          })
          .from(categories)
          .where(and(eq(categories.id, parentId), eq(categories.userId, userId), isNull(categories.parentId))),
      )
      .returning(columns);
    return row && toCategory(row);
  } catch (error) {
    // The parent was deleted between the select and the key check.
    if (constraintOf(error).code === '23503' && constraintOf(error).constraint === 'categories_parent_fk') return undefined;
    throw nameTaken(error) ?? error;
  }
}

/**
 * Changes the fields it is given and leaves the rest. Undefined when the category is not this
 * user's or does not exist; the two look the same on purpose.
 */
export async function updateCategory(
  db: DrizzleDb,
  userId: string,
  id: string,
  input: UpdateCategoryInput,
): Promise<Category | undefined> {
  const changes = { name: input.name, color: input.color };
  const owned = and(eq(categories.id, id), eq(categories.userId, userId));

  try {
    // Drizzle skips undefined values, but refuses an update with nothing to set.
    const [row] = Object.values(changes).every((value) => value === undefined)
      ? await db.select(columns).from(categories).where(owned)
      : await db.update(categories).set(changes).where(owned).returning(columns);
    return row && toCategory(row);
  } catch (error) {
    // Only the row knows its level, so the schema cannot refuse a color on a subcategory or on an
    // income category. The table does.
    if (constraintOf(error).code === '23514' && constraintOf(error).constraint === 'categories_color_rule_check') {
      throw httpError(400, 'INVALID_INPUT', "color: Only expense categories have a color; a subcategory takes its parent's");
    }
    throw nameTaken(error) ?? error;
  }
}

/**
 * Whether a category was deleted. Its subcategories go with it, by the table's cascade, and a
 * record that uses the category or one of them stops the whole delete: 409 CATEGORY_HAS_RECORDS.
 */
export async function deleteCategory(db: DrizzleDb, userId: string, id: string): Promise<boolean> {
  try {
    const deleted = await db
      .delete(categories)
      .where(and(eq(categories.id, id), eq(categories.userId, userId)))
      .returning({ id: categories.id });
    return deleted.length > 0;
  } catch (error) {
    const { code, constraint } = constraintOf(error);
    if (code === '23503' && constraint === 'records_category_fk') {
      throw httpError(409, 'CATEGORY_HAS_RECORDS', 'This category or one of its subcategories has records.');
    }
    throw error;
  }
}

/**
 * Adds the suggested set for a user, in one statement: one statement is atomic without a
 * transaction, so there is no `tx` to forget. The parents' ids are made here so the subcategories
 * can point at them, and Postgres checks the parent key at the end of the statement, so the order
 * of the rows does not matter. Fails with 409 if a suggested top-level name is taken.
 */
export async function addDefaultCategories(db: DrizzleDb, userId: string): Promise<void> {
  const rows: (typeof categories.$inferInsert)[] = [];
  for (const category of DEFAULT_CATEGORIES) {
    const id = randomUUID();
    rows.push({ id, userId, parentId: null, kind: category.kind, name: category.name, color: category.color });
    for (const name of category.subcategories) {
      rows.push({ userId, parentId: id, kind: category.kind, name, color: null });
    }
  }

  try {
    await db.insert(categories).values(rows);
  } catch (error) {
    throw nameTaken(error) ?? error;
  }
}
