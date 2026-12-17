import { and, eq, inArray, isNull, sql } from 'drizzle-orm';
import type { Budget, BudgetType, CreateBudgetInput, UpdateBudgetInput } from '@extracker/shared';
import { categoriesById } from './categories.ts';
import type { DrizzleDb } from './db/client.ts';
import { budgetCategories, budgets, categories, users } from './db/schema.ts';
import { constraintOf } from './db-error.ts';
import { httpError } from './http-error.ts';

// Every query that touches `budgets` or `budget_categories` is here: the two tables are one
// feature, as budgets-schema.ts holds both. Each statement puts `user_id = $user` beside the rest,
// so no code path loads a row first and checks its owner afterwards.

// The ids of a budget's categories, as a JSON array. It is its own `sql`, as `sentSum` is in
// accounts.ts: in a select from one table Drizzle drops the table name from the columns it finds
// directly in a selected `sql`, and the subquery's `user_id = user_id` would compare two columns of
// `budget_categories`. json_agg is null for none, so coalesce. Both drivers parse json to an array.
const heldIds = sql`(
  select json_agg(${budgetCategories.categoryId})
  from ${budgetCategories}
  where ${budgetCategories.userId} = ${budgets.userId} and ${budgetCategories.budgetId} = ${budgets.id}
)`;
const categoryIdsColumn = sql<string[]>`coalesce(${heldIds}, '[]'::json)`;

// Exactly the fields of the response, so `user_id` never reaches a client.
const baseColumns = {
  id: budgets.id,
  name: budgets.name,
  limitMinor: budgets.limitMinor,
  currency: budgets.currency,
  type: budgets.type,
};

type BudgetRow = Omit<Budget, 'type' | 'categoryIds'> & { type: string };

// The CHECK on the table keeps `type` to the shared list. Sorted, so the answer does not depend on
// the order Postgres aggregated in.
function toBudget(row: BudgetRow, categoryIds: string[]): Budget {
  return { ...row, type: row.type as BudgetType, categoryIds: [...categoryIds].sort() };
}

function owned(userId: string, id: string) {
  return and(eq(budgets.id, id), eq(budgets.userId, userId));
}

function categoryNotFound() {
  return httpError(404, 'CATEGORY_NOT_FOUND', 'One of these categories no longer exists. Choose again.');
}

/** The 4xx for a constraint a write ran into. Anything else is not ours to explain. */
function writeError(error: unknown) {
  const { code, constraint } = constraintOf(error);
  if (code === '23505' && constraint === 'budgets_user_name_key') {
    return httpError(409, 'BUDGET_NAME_TAKEN', 'You have a budget with this name already.');
  }
  if (code === '23505' && constraint === 'budget_categories_pkey') {
    return httpError(409, 'CATEGORY_IN_BUDGET', 'One of these categories is in another budget. Take it out of that one first.');
  }
  // The category was deleted, in another tab, between the insert's select and its key check.
  if (code === '23503' && constraint === 'budget_categories_category_fk') return categoryNotFound();
  // The budget was deleted between the update and the insert of its categories.
  if (code === '23503' && constraint === 'budget_categories_budget_fk') return httpError(404, 'NOT_FOUND', 'Budget not found');
  return undefined;
}

// Sorted here, not with ORDER BY: Postgres sorts text by the database's collation and PGlite by
// code point, so the order would differ between installations and from the tests. The id settles
// names that the collator treats as equal.
const collator = new Intl.Collator('und');

function byName(a: Budget, b: Budget) {
  return collator.compare(a.name, b.name) || (a.id < b.id ? -1 : 1);
}

/** Every budget of the user, those whose categories are archived too (D7): the web app decides what to show. */
export async function listBudgets(db: DrizzleDb, userId: string): Promise<Budget[]> {
  const rows = await db
    .select({ ...baseColumns, categoryIds: categoryIdsColumn })
    .from(budgets)
    .where(eq(budgets.userId, userId));
  return rows.map(({ categoryIds, ...row }) => toBudget(row, categoryIds)).sort(byName);
}

async function heldCategoryIds(db: DrizzleDb, userId: string, budgetId: string): Promise<string[]> {
  const rows = await db
    .select({ categoryId: budgetCategories.categoryId })
    .from(budgetCategories)
    .where(and(eq(budgetCategories.userId, userId), eq(budgetCategories.budgetId, budgetId)));
  return rows.map((row) => row.categoryId);
}

/**
 * Which of `ids` the budget could not take, as the error to answer. The first one, in the order
 * they came in, so the answer does not depend on the database. Reads the same rows as the insert,
 * inside the same transaction.
 */
async function refusal(tx: DrizzleDb, userId: string, ids: string[]) {
  const found = new Map((await categoriesById(tx, userId, ids)).map((category) => [category.id, category]));
  for (const id of ids) {
    const category = found.get(id);
    // Missing, another user's, an income category and a subcategory look the same.
    if (!category || category.kind !== 'expense' || category.parentId !== null) return categoryNotFound();
    if (category.archived) {
      return httpError(409, 'CATEGORY_ARCHIVED', 'One of these categories is archived. Restore it in Settings to add it to a budget.');
    }
  }
  // Every one is fine now: it changed between the insert and this read.
  return categoryNotFound();
}

/**
 * Adds categories to a budget in one statement that only finds this user's active top-level expense
 * categories, as `createCategory` keeps two levels: the table's key cannot see `parent_id`. Fewer rows
 * than ids means one was refused, and the error rolls the whole transaction back. A category that is
 * in another budget fails the primary key instead, and `writeError` answers it.
 */
async function addCategories(tx: DrizzleDb, userId: string, budgetId: string, ids: string[]): Promise<void> {
  if (ids.length === 0) return;
  const added = await tx
    .insert(budgetCategories)
    .select(
      tx
        .select({
          // Drizzle needs every column of the table, in the table's order.
          userId: categories.userId,
          budgetId: sql<string>`${budgetId}::uuid`.as('budget_id'),
          categoryId: categories.id,
          categoryKind: sql<string>`'expense'::text`.as('category_kind'),
        })
        .from(categories)
        .where(
          and(
            eq(categories.userId, userId),
            inArray(categories.id, ids),
            eq(categories.kind, 'expense'),
            isNull(categories.parentId),
            isNull(categories.archivedAt),
          ),
        ),
    )
    .returning({ categoryId: budgetCategories.categoryId });
  if (added.length < ids.length) throw await refusal(tx, userId, ids);
}

/**
 * Makes a budget with its categories, in one transaction (D10): a budget without its categories would
 * be wrong on every screen. Its currency is the person's base currency, read in the same statement
 * (D3). Inside the transaction only `tx` is used, because PGlite has one connection and a query on
 * `db` would wait for the transaction to end, and nothing is caught there, so every error rolls it
 * back on PGlite as on Postgres.
 */
export async function createBudget(db: DrizzleDb, userId: string, input: CreateBudgetInput): Promise<Budget> {
  try {
    return await db.transaction(async (tx) => {
      const [row] = await tx
        .insert(budgets)
        .values({
          userId,
          name: input.name,
          limitMinor: input.limitMinor,
          type: input.type,
          currency: sql`(select ${users.baseCurrency} from ${users} where ${users.id} = ${userId})`,
        })
        .returning(baseColumns);
      if (!row) throw new Error('The insert returned no row');
      await addCategories(tx, userId, row.id, input.categoryIds);
      return toBudget(row, input.categoryIds);
    });
  } catch (error) {
    throw writeError(error) ?? error;
  }
}

/**
 * Changes the fields it is given and leaves the rest. `categoryIds` is the whole new set: the ones
 * not in it are taken out, the new ones added. A category the budget already holds stays even when
 * it is archived (D7), so only the new ones are checked. Undefined when the budget is not this
 * user's or does not exist; the two look the same on purpose.
 */
export async function updateBudget(
  db: DrizzleDb,
  userId: string,
  id: string,
  input: UpdateBudgetInput,
): Promise<Budget | undefined> {
  const changes = { name: input.name, limitMinor: input.limitMinor, type: input.type };

  try {
    return await db.transaction(async (tx) => {
      // Drizzle skips undefined values, but refuses an update with nothing to set.
      const [row] = Object.values(changes).every((value) => value === undefined)
        ? await tx.select(baseColumns).from(budgets).where(owned(userId, id))
        : await tx.update(budgets).set(changes).where(owned(userId, id)).returning(baseColumns);
      if (!row) return undefined;

      if (input.categoryIds !== undefined) {
        const held = new Set(await heldCategoryIds(tx, userId, id));
        const wanted = new Set(input.categoryIds);
        const removed = [...held].filter((categoryId) => !wanted.has(categoryId));
        if (removed.length > 0) {
          await tx
            .delete(budgetCategories)
            .where(
              and(
                eq(budgetCategories.userId, userId),
                eq(budgetCategories.budgetId, id),
                inArray(budgetCategories.categoryId, removed),
              ),
            );
        }
        await addCategories(
          tx,
          userId,
          id,
          input.categoryIds.filter((categoryId) => !held.has(categoryId)),
        );
      }
      return toBudget(row, await heldCategoryIds(tx, userId, id));
    });
  } catch (error) {
    const mapped = writeError(error);
    if (mapped) throw mapped;
    throw error;
  }
}

/** Whether a budget was deleted. Its categories go with it, by the table's cascade. */
export async function deleteBudget(db: DrizzleDb, userId: string, id: string): Promise<boolean> {
  const deleted = await db.delete(budgets).where(owned(userId, id)).returning({ id: budgets.id });
  return deleted.length > 0;
}
