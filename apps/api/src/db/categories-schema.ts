import { sql } from 'drizzle-orm';
import { check, foreignKey, pgTable, text, timestamp, unique, uniqueIndex, uuid } from 'drizzle-orm/pg-core';
import { users } from './auth-schema.ts';

// What a person calls the places their money goes. Two levels in one table: a category, and
// subcategories that point at it with parent_id. Records refer to them.
export const categories = pgTable(
  'categories',
  {
    // The same default as the auth tables. Not uuidv7(): that only exists from Postgres 18.
    id: uuid('id')
      .default(sql`pg_catalog.gen_random_uuid()`)
      .primaryKey(),
    // One owner per category. Every query filters by it. Deleting a user deletes their categories.
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    // Null for a category, the category's id for a subcategory. It never changes: the API has no way
    // to move a subcategory, because that would change what its past records count towards.
    parentId: uuid('parent_id'),
    // Text with a CHECK, not an enum: a CHECK can change in one statement, an enum cannot lose a value.
    // A subcategory has its parent's kind, which categories_parent_fk keeps true.
    kind: text('kind').notNull(),
    name: text('name').notNull(),
    // A key such as 'orange', never a hex value, so the dark theme still works. Only top-level
    // expense categories have one: income is drawn in its own color and a subcategory in its parent's.
    color: text('color'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    // $onUpdate sets it on every update through Drizzle, so no route can forget.
    updatedAt: timestamp('updated_at', { withTimezone: true })
      .notNull()
      .defaultNow()
      .$onUpdate(() => new Date()),
    // When the category was put away; null while it is active. A subcategory of an archived
    // category counts as archived too, whatever its own column says. Declared last: the
    // insert-select in createCategory lists the columns in this order.
    archivedAt: timestamp('archived_at', { withTimezone: true }),
  },
  (table) => [
    // Keep in step with CATEGORY_KINDS and CATEGORY_COLORS in @extracker/shared. A test checks both.
    check('categories_kind_check', sql`${table.kind} in ('expense', 'income')`),
    check(
      'categories_color_check',
      sql`${table.color} in ('purple', 'orange', 'green', 'amber', 'pink', 'olive', 'slate')`,
    ),
    // A color exactly when the row is a top-level expense category. Only the row knows its level,
    // so the schema cannot say this, and an edit that breaks it fails here.
    check(
      'categories_color_rule_check',
      sql`(${table.color} is not null) = (${table.parentId} is null and ${table.kind} = 'expense')`,
    ),
    // The target of the parent key below. It also serves the list query, which filters by user_id
    // alone; the partial indexes at the end cannot.
    unique('categories_user_kind_id_key').on(table.userId, table.kind, table.id),
    // A subcategory has its parent's owner and kind, so the owner check is in the table as well as
    // in the API. When parent_id is null the key is not checked, so categories pass. Deleting a
    // category deletes its subcategories.
    foreignKey({
      name: 'categories_parent_fk',
      columns: [table.userId, table.kind, table.parentId],
      foreignColumns: [table.userId, table.kind, table.id],
    }).onDelete('cascade'),
    // Names are unique within a parent, ignoring case: among a user's top-level categories, whatever
    // their kind, and among the subcategories of one category. Food > Other and Shopping > Other may
    // both exist. Two partial indexes, because Drizzle has no NULLS NOT DISTINCT for an index with
    // lower(name). The second needs no user_id: the parent key ties a parent to one user, and
    // deleting a parent finds its subcategories through it.
    uniqueIndex('categories_top_name_key')
      .on(table.userId, sql`lower(${table.name})`)
      .where(sql`${table.parentId} is null`),
    uniqueIndex('categories_sub_name_key')
      .on(table.parentId, sql`lower(${table.name})`)
      .where(sql`${table.parentId} is not null`),
  ],
);
