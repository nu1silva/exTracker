import { sql } from 'drizzle-orm';
import { bigint, check, date, foreignKey, index, pgTable, text, timestamp, uuid } from 'drizzle-orm/pg-core';
import { accounts } from './accounts-schema.ts';
import { users } from './auth-schema.ts';
import { categories } from './categories-schema.ts';

// What happens to a person's money: an expense, an income, a refund, or a transfer between two of
// their accounts. One row per record, a transfer included, so every rule except a future split is
// a CHECK or a key on that row, and no write needs a transaction.
export const records = pgTable(
  'records',
  {
    // The same default as the auth tables. Not uuidv7(): that only exists from Postgres 18.
    id: uuid('id')
      .default(sql`pg_catalog.gen_random_uuid()`)
      .primaryKey(),
    // One owner per record. Every query filters by it. Deleting a user deletes their records.
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    // Text with a CHECK, not an enum: a CHECK can change in one statement, an enum cannot lose a value.
    kind: text('kind').notNull(),
    // A string, so it stays YYYY-MM-DD and never passes through a time zone. The API keeps it after
    // the account's opening date; a CHECK cannot see another table.
    date: date('date', { mode: 'string' }).notNull(),
    description: text('description'),
    // Where the money left (expense, transfer) or arrived (income, refund).
    accountId: uuid('account_id').notNull(),
    // Above zero, in the account's currency. The kind gives the direction. For a transfer it is
    // what left the account.
    amountMinor: bigint('amount_minor', { mode: 'number' }).notNull(),
    // Null exactly for a transfer.
    categoryId: uuid('category_id'),
    // Copies the category's kind so that a key can check it: 'expense' for an expense and a refund,
    // 'income' for income, null for a transfer. records_shape_check keeps it true.
    categoryKind: text('category_kind'),
    // Set exactly for a transfer: the account the money arrived in, and what arrived there, in
    // that account's currency.
    toAccountId: uuid('to_account_id'),
    toAmountMinor: bigint('to_amount_minor', { mode: 'number' }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    // $onUpdate sets it on every update through Drizzle, so no route can forget.
    updatedAt: timestamp('updated_at', { withTimezone: true })
      .notNull()
      .defaultNow()
      .$onUpdate(() => new Date()),
  },
  (table) => [
    // Keep in step with RECORD_KINDS in @extracker/shared. A test checks it.
    check('records_kind_check', sql`${table.kind} in ('expense', 'income', 'transfer', 'refund')`),
    // 1 to MAX_AMOUNT_MINOR (10^13 - 1) in @extracker/shared, written out. A test checks it.
    check(
      'records_amount_check',
      sql`${table.amountMinor} between 1 and 9999999999999 and (${table.toAmountMinor} is null or ${table.toAmountMinor} between 1 and 9999999999999)`,
    ),
    // A transfer has a second account that is not the first, an amount received and no category.
    // The other kinds have a category of the right kind and neither of the first two. Every part is
    // true or false, never null: a null would let the row through, so category_kind is checked for
    // null before it is compared, and a key does not check a null.
    check(
      'records_shape_check',
      sql`case when ${table.kind} = 'transfer'
        then ${table.categoryId} is null and ${table.categoryKind} is null
          and ${table.toAccountId} is not null and ${table.toAccountId} <> ${table.accountId}
          and ${table.toAmountMinor} is not null
        else ${table.categoryId} is not null
          and ${table.categoryKind} is not null
          and ${table.categoryKind} = case when ${table.kind} = 'income' then 'income' else 'expense' end
          and ${table.toAccountId} is null and ${table.toAmountMinor} is null
      end`,
    ),
    // The keys tie a record to its owner's rows in the table as well as in the API, as the parent
    // key does in categories. NO ACTION, not RESTRICT: PGlite (Postgres 18) reports 23001 for
    // RESTRICT where Postgres 17 reports 23503. So an account or category with records cannot be
    // deleted. Deleting a user still works, because their records go in the same statement.
    foreignKey({
      name: 'records_account_fk',
      columns: [table.userId, table.accountId],
      foreignColumns: [accounts.userId, accounts.id],
    }).onDelete('no action'),
    // Not checked while to_account_id is null.
    foreignKey({
      name: 'records_to_account_fk',
      columns: [table.userId, table.toAccountId],
      foreignColumns: [accounts.userId, accounts.id],
    }).onDelete('no action'),
    // Not checked for a transfer, whose category columns are null.
    foreignKey({
      name: 'records_category_fk',
      columns: [table.userId, table.categoryKind, table.categoryId],
      foreignColumns: [categories.userId, categories.kind, categories.id],
    }).onDelete('no action'),
    // A period's list.
    index('records_user_date_idx').on(table.userId, table.date),
    // Balances, and the key check when an account is deleted.
    index('records_account_date_idx').on(table.accountId, table.date),
    // The same for the receiving side of a transfer.
    index('records_to_account_date_idx')
      .on(table.toAccountId, table.date)
      .where(sql`${table.toAccountId} is not null`),
    // The key check when a category is deleted.
    index('records_category_idx')
      .on(table.categoryId)
      .where(sql`${table.categoryId} is not null`),
  ],
);
