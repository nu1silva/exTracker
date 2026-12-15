import { categoriesForMerge, deleteCategory } from './categories.ts';
import type { DrizzleDb } from './db/client.ts';
import { constraintOf } from './db-error.ts';
import { httpError } from './http-error.ts';
import { moveCategoryRecords } from './records.ts';

// "Move records and delete" (D10). It needs a statement on `records` and two on `categories`, so it
// lives in its own file, and neither of those imports the other for it.

function categoryNotFound() {
  return httpError(404, 'CATEGORY_NOT_FOUND', 'Category not found');
}

/**
 * Moves every record of a category and of its subcategories to `intoId`, then deletes them, in one
 * transaction, so a failure leaves every record where it was. False when the category is not this
 * user's or does not exist.
 *
 * Inside the transaction only `tx` is used: PGlite has one connection, so a query on `db` would wait
 * for the transaction to end. Nothing is caught inside it, so every error rolls it back, on PGlite
 * as on Postgres.
 */
export async function mergeCategory(db: DrizzleDb, userId: string, id: string, intoId: string): Promise<boolean> {
  try {
    return await db.transaction(async (tx) => {
      const found = await categoriesForMerge(tx, userId, [id, intoId]);
      const source = found.find((category) => category.id === id);
      if (!source) return false;
      const target = found.find((category) => category.id === intoId);
      if (!target) throw categoryNotFound();
      if (target.kind !== source.kind) {
        throw httpError(400, 'INVALID_INPUT', 'intoId: Choose a category of the same kind');
      }
      if (target.id === source.id || target.parentId === source.id) {
        throw httpError(400, 'INVALID_INPUT', 'intoId: Choose a category outside the one you are deleting');
      }
      if (target.archived) {
        throw httpError(409, 'CATEGORY_ARCHIVED', 'That category is archived. Restore it in Settings, or choose another one.');
      }

      await moveCategoryRecords(tx, userId, id, intoId);
      // Its subcategories go by the cascade. A record added in between makes this throw 409
      // CATEGORY_HAS_RECORDS, and the move rolls back with it.
      await deleteCategory(tx, userId, id);
      return true;
    });
  } catch (error) {
    // The target was deleted, in another tab, between the check and the move: the record key refuses it.
    const { code, constraint } = constraintOf(error);
    if (code === '23503' && constraint === 'records_category_fk') throw categoryNotFound();
    throw error;
  }
}
