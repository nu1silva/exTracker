import { sql } from 'drizzle-orm';
import {
  bigint,
  check,
  foreignKey,
  index,
  pgTable,
  primaryKey,
  text,
  timestamp,
  unique,
  uniqueIndex,
  uuid,
} from 'drizzle-orm/pg-core';
import { users } from './auth-schema.ts';
import { categories } from './categories-schema.ts';

// A monthly limit for one or more of a person's expense categories. The categories it holds are in
// `budget_categories`. What it has spent is never stored: the API sums the records of the month.
export const budgets = pgTable(
  'budgets',
  {
    // The same default as the auth tables. Not uuidv7(): that only exists from Postgres 18.
    id: uuid('id')
      .default(sql`pg_catalog.gen_random_uuid()`)
      .primaryKey(),
    // One owner per budget. Every query filters by it. Deleting a user deletes their budgets.
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    name: text('name').notNull(),
    // The monthly limit in `currency`'s minor units. Above zero, at most MAX_AMOUNT_MINOR.
    limitMinor: bigint('limit_minor', { mode: 'number' }).notNull(),
    // The person's base currency when the budget was made, kept. Only records on accounts in this
    // currency count against the limit, because there are no exchange rates.
    currency: text('currency').notNull(),
    // Text with a CHECK, not an enum: a CHECK can change in one statement, an enum cannot lose a value.
    // A day-to-day budget is measured against today; a fixed cost is paid once a month.
    type: text('type').notNull().default('day_to_day'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    // $onUpdate sets it on every update through Drizzle, so no route can forget.
    updatedAt: timestamp('updated_at', { withTimezone: true })
      .notNull()
      .defaultNow()
      .$onUpdate(() => new Date()),
  },
  (table) => [
    // 1 to MAX_AMOUNT_MINOR (10^13 - 1) in @extracker/shared, written out. A test checks it.
    check('budgets_limit_check', sql`${table.limitMinor} between 1 and 9999999999999`),
    check('budgets_currency_check', sql`${table.currency} ~ '^[A-Z]{3}$'`),
    // Keep in step with BUDGET_TYPES in @extracker/shared. A test checks it.
    check('budgets_type_check', sql`${table.type} in ('day_to_day', 'fixed')`),
    // The target of the link table's key, which ties a category to its owner's budget in the table
    // as well as in the API. `id` alone is already unique; Postgres wants the pair to point at.
    unique('budgets_user_id_key').on(table.userId, table.id),
    // Names are unique per user, ignoring case. The index also serves the list query, which
    // starts with user_id.
    uniqueIndex('budgets_user_name_key').on(table.userId, sql`lower(${table.name})`),
  ],
);

// Which categories a budget holds. A category is in one budget at most, so no spending counts twice.
export const budgetCategories = pgTable(
  'budget_categories',
  {
    // The owner, as every table has. It is part of both keys, so another user's budget or category
    // fails in the table too.
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    budgetId: uuid('budget_id').notNull(),
    // A top-level expense category. That it is top-level is kept by the API's insert-select, as
    // createCategory keeps two levels: the table cannot see parent_id through the key.
    categoryId: uuid('category_id').notNull(),
    // Always 'expense', so the key can check the category's kind.
    categoryKind: text('category_kind').notNull().default('expense'),
  },
  (table) => [
    // Named, because the API maps its 23505 to 409 CATEGORY_IN_BUDGET by name.
    primaryKey({ name: 'budget_categories_pkey', columns: [table.userId, table.categoryId] }),
    check('budget_categories_category_kind_check', sql`${table.categoryKind} = 'expense'`),
    // Deleting a budget takes its rows with it.
    foreignKey({
      name: 'budget_categories_budget_fk',
      columns: [table.userId, table.budgetId],
      foreignColumns: [budgets.userId, budgets.id],
    }).onDelete('cascade'),
    // Deleting a category, also by moving its records, takes it out of its budget. CASCADE, not
    // NO ACTION as records use: both databases report it the same way, so no code differs.
    foreignKey({
      name: 'budget_categories_category_fk',
      columns: [table.userId, table.categoryKind, table.categoryId],
      foreignColumns: [categories.userId, categories.kind, categories.id],
    }).onDelete('cascade'),
    // A budget's categories, and the cascade from budgets.
    index('budget_categories_budget_idx').on(table.budgetId),
  ],
);
