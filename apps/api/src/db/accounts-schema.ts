import { sql } from 'drizzle-orm';
import { bigint, check, date, pgTable, text, timestamp, unique, uniqueIndex, uuid } from 'drizzle-orm/pg-core';
import { users } from './auth-schema.ts';

// Where a person's money is kept. Better Auth's sign-in methods are `auth_accounts`.
export const accounts = pgTable(
  'accounts',
  {
    // The same default as the auth tables. Not uuidv7(): that only exists from Postgres 18.
    id: uuid('id')
      .default(sql`pg_catalog.gen_random_uuid()`)
      .primaryKey(),
    // One owner per account. Every query filters by it. Deleting a user deletes their accounts.
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    name: text('name').notNull(),
    institution: text('institution'),
    // Text with a CHECK, not an enum: a CHECK can change in one statement, an enum cannot lose a value.
    type: text('type').notNull(),
    // The API checks the code against the shared ISO 4217 table. The CHECK only stops nonsense.
    currency: text('currency').notNull(),
    // The balance at the end of opening_date, in minor units (cents). Negative when overdrawn.
    openingBalanceMinor: bigint('opening_balance_minor', { mode: 'number' }).notNull().default(0),
    // A string, so it stays YYYY-MM-DD and never passes through a time zone.
    openingDate: date('opening_date', { mode: 'string' }).notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    // $onUpdate sets it on every update through Drizzle, so no route can forget.
    updatedAt: timestamp('updated_at', { withTimezone: true })
      .notNull()
      .defaultNow()
      .$onUpdate(() => new Date()),
    // When the account was put away; null while it is active. Only an account with a zero balance
    // is archived, and it keeps its records and its name.
    archivedAt: timestamp('archived_at', { withTimezone: true }),
  },
  (table) => [
    // Keep in step with ACCOUNT_TYPES in @extracker/shared. A test checks it.
    check('accounts_type_check', sql`${table.type} in ('checking', 'savings', 'wallet', 'cash', 'other')`),
    check('accounts_currency_check', sql`${table.currency} ~ '^[A-Z]{3}$'`),
    // Names are unique per user, ignoring case. The index also serves the list query, which
    // starts with user_id.
    uniqueIndex('accounts_user_name_key').on(table.userId, sql`lower(${table.name})`),
    // The target of the keys from records, which tie a record to its owner's accounts in the table
    // as well as in the API. `id` alone is already unique; Postgres wants the pair to point at.
    unique('accounts_user_id_key').on(table.userId, table.id),
  ],
);
