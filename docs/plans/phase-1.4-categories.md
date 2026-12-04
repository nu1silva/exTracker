# Phase 1.4: Categories

- **Status:** Built on `feature/categories`, not merged yet. Steps 1 to 8 are done; see "Notes from building it". The three open questions were settled by the project owner on 2026-12-04
- **Date:** 2026-12-04
- **Branch:** `feature/categories`

## Goal

A signed-in person has a list of categories, shown in a new Categories section of Settings: each
with its color, its name and its subcategories. They can add, rename, recolor and delete
categories and subcategories. New users start with the suggested set that the designs show, and
anyone with an empty list can add it with one click. Nobody can see or change another person's
categories.

Nothing uses categories yet. They are built now so that Records, the next phase, can refer to
them, and so that Records and Budgets need no migration that rewrites this table. `categories` is
the second table that a user owns, after `accounts`, so it follows phase 1.2's rules.

## Questions settled by the project owner

Asked on 2026-12-04, one at a time. The first two were answered as the first draft recommended,
and the third the other way. No open questions are left.

1. **Do new users get the suggested categories when they sign up?** Yes, and an empty list offers
   "Add suggested categories" to everyone else (D6, D7).
2. **Is "Credit card bill" built in (it can be renamed but never deleted), as `settings.html`
   draws it?** Not yet. It is an ordinary category, and a `system_key` column comes with the phase
   that treats it differently (D8).
3. **Can two subcategories under different parents have the same name (Food › Other, Shopping ›
   Other)?** Yes. Names are unique among a person's top-level categories, and among the
   subcategories of one parent (D9). The draft had recommended one name per person.

## Scope

**In:**

- A `categories` table, owned by one user, with two levels: categories and subcategories.
- `GET`, `POST`, `PATCH` and `DELETE` routes under `/api/categories`, and
  `POST /api/categories/defaults` to add the suggested set.
- Shared Zod schemas, the kinds, the seven color keys, and the suggested set.
- The suggested set added for every new user at sign-up.
- A Categories section in Settings, between Appearance and Security, with add and edit drawers.
- Deleting a user deletes their categories.

**Out, left for later phases:**

- Anything that uses a category: records, splits, budgets, the dashboard's "Where it went",
  Analytics, and the record form's category chips and "All categories".
- Archiving, and moving records to another category when deleting one ("merge"). Both need records.
- Choosing the order of categories (they are sorted by name), icons, and moving a subcategory to
  another parent.
- Built-in categories (D8), and the earlier draft's `transfer`, `adjustment` and
  `opening_balance` categories. In the designs, transfers have no category, and phase 1.2's D4
  keeps the opening balance on the account.
- A color for income categories or for subcategories, and colors outside the theme's palette.
- Budget settings (the monthly limit, "Day-to-day" or "Fixed costs"). They belong to a budget,
  not to a category.
- Translated names for the suggested categories. The app's text is English.
- A limit on how many categories one person has (D10).

## Decisions

D6 and D7 (question 1), D8 (question 2) and D9 (question 3) are the project owner's decisions.
The others are proposals; change them here before building. Claims marked "checked" were run: Better Auth 1.7.28, drizzle-kit 0.31.11
and drizzle-orm 0.45.4, Zod 4.6.7, on PGlite 0.5.16 (Postgres 18.6) and on a throwaway
`postgres:17` container (17.12), with scratch scripts that were not committed.

| # | Decision | Why |
| --- | --- | --- |
| D1 | Categories are a section of Settings, between Appearance and Security, as `settings.html` draws them. No new tab | They change rarely. People will meet them every day in the record form, which is a later phase. |
| D2 | Two levels, in one table: a category, and subcategories with `parent_id`. A subcategory has no subcategories. `parent_id` never changes, so a subcategory cannot move and a category cannot become a subcategory | Every design shows exactly two levels: the Settings list, the record form's chips (Groceries, Restaurants), and the drill-down in "Where it went" and Analytics. The earlier draft said "two levels at most". Moving a subcategory changes what its past records count towards, so it waits for a "move" that says so. Until then, delete and add again. |
| D3 | `kind` is `expense` or `income`, on every row, and fixed when the category is created. A subcategory has its parent's kind. Text with a `CHECK`, as phase 1.2's D9 | The record form offers expense categories for Expense and Refund, income categories for Income, and none for Transfer. With the kind on every row, a record can be checked against its category without a join. Changing it later would flip the meaning of every record in it, as a currency change would on an account (phase 1.2's D7). A later kind is a `CHECK` change in one statement. |
| D4 | Only top-level expense categories have a color: one of seven keys, `purple`, `orange`, `green`, `amber`, `pink`, `olive` and `slate`, in the order of the `--cat-*` tokens in `theme.css`. Income categories are drawn in `--in`, and a subcategory in its parent's color. The database stores the key, never a hex value | This is what the designs draw: subcategory chips take the parent's color, and Income uses `--in`. A key keeps the dark theme working. The tokens are named after the suggested categories (`--cat-housing`), and a person who renames Housing to Home would find `color: "housing"` odd. So the keys are neutral, and `app.css` maps each key to its token. The Content-Security-Policy refuses `style="…"`, so swatches need classes anyway. |
| D5 | The person chooses the color in the form. The form preselects the key that the fewest of their expense categories use, the earliest in palette order on a tie. Colors repeat after seven | The palette order is "checked for colour-blind separation between neighbours" (`theme.css`), so handing colors out in order keeps neighbours apart. Repeats are allowed because people have more than seven categories. The colors are told apart by the name always printed beside the swatch, as the designs' README requires. |
| D6 | New users get the suggested set at sign-up, from Better Auth's `databaseHooks.user.create.after`. It writes with our own Drizzle `db` and catches its own errors (question 1) | Checked on Better Auth 1.7.28: sign-up writes the user, the password and the session in one transaction (`runWithTransaction`, `api/routes/sign-up.mjs`). The after-hook is queued and runs after the commit, before the response (`queueAfterTransactionHook` in `db/with-hooks.mjs`; `context/transaction.mjs` in `@better-auth/core`). So our own `db` sees the user on Postgres 17, and PGlite's single connection is free. Both were run. If the hook throws, the user, the password and the session stay committed, but sign-up answers with an error and no cookie (run). So the hook must never throw. The hook covers every way a user is created, including sign-in methods added later. |
| D7 | No migration adds the suggested set for existing users. When a person's list is empty, Settings offers "Add suggested categories" (`POST /api/categories/defaults`) | The button serves existing users, people who deleted every category, and anyone whose sign-up hook failed. A backfill would need a second copy of the suggested set written out in SQL, which could drift from the shared list, and the tests could never run it on a table with users in it. |
| D8 | The suggested set is the one in `settings.html`: Housing (Rent, Energy, Internet), Food (Groceries, Restaurants), Shopping (Clothing, Online orders, Home), Transport (Public transport, Car share), Health (Insurance), Leisure (Going out, Books, Subscriptions), Credit card bill, and Income (Salary, Other income). That is 8 categories and 16 subcategories, colored in palette order. It lives in `DEFAULT_CATEGORIES` in `packages/shared`. "Credit card bill" is an ordinary category (question 2) | The design says the card bill is "Built in, can be renamed". The earlier draft gave it a `system_key` so that reports could show it as a row of its own. Nothing in this phase or in Records treats it differently, and someone with no credit card should be able to delete it. When a phase needs it, adding a nullable `system_key` column does not rewrite the table, and top-level names are unique (D9), so that phase can find the existing top-level "Credit card bill" row. |
| D9 | Names are unique within a parent, ignoring case: among a user's top-level categories, whatever their kind, and among the subcategories of one category. Food › Other and Shopping › Other may both exist, and a subcategory may share a name with any top-level category, its own parent included. Two partial unique indexes enforce it. Trimmed, 1 to 50 characters, no NUL character (question 3) | Chosen by the project owner: "Other" under several parents is a common pattern. A subcategory's name alone no longer says which one it is, so records, budgets and analytics must always show a subcategory with its parent ("Food › Other"), never alone and never told apart by color alone (see Risks). The indexes hold when two requests race (checked). 50 characters is three times the longest suggested name ("Public transport"), and chips, legends and budget rows have little room. |
| D10 | No limit on the number of categories | As for accounts. Sign-up is closed by default, so every user is someone the owner let in. A count in the same statement is not exact when requests race. If a limit is ever needed, add it to every table a user owns at once. |
| D11 | The database keeps a subcategory with its parent's owner and kind. A composite foreign key `(user_id, kind, parent_id)` references `(user_id, kind, id)`, which has a unique constraint. The API also adds a subcategory with one `insert … select` from the parent, filtered by owner and by `parent_id is null` | Checked on PGlite and Postgres 17: a subcategory under another user's category, or of the other kind, fails with `23503 categories_parent_fk`. Owner checks are not only in the API, as `accounts-table.test.ts` asks of every table. The one-level rule is the API's alone: the table would accept a third level (checked), but nothing can reach it because the insert requires a top-level parent and `parent_id` never changes. |
| D12 | Deleting a category deletes its subcategories (`ON DELETE CASCADE` on the parent key), after a question that names how many there are. No archiving | No records exist, so deleting is always safe now. Records will refer to categories with `ON DELETE NO ACTION`, not `RESTRICT`. Checked: with `NO ACTION`, deleting a parent whose subcategory has a record fails with `23503` on PGlite and on Postgres 17. With `RESTRICT`, PGlite (Postgres 18) answers `23001` and Postgres 17 `23503`, so the tests and production would disagree. Deleting a user still works with either, when records cascade from `users` too (checked on both). |
| D13 | Routes are `GET /api/categories`, `POST /api/categories`, `PATCH /api/categories/:id`, `DELETE /api/categories/:id` and `POST /api/categories/defaults`. Another user's category, a missing one and a malformed id all answer `404`, as phase 1.2's D13. The list is flat, each row with `parentId`, and the web app builds the tree | One shape for a category everywhere: in the list, as the answer to a write, and later inside records. The web app sorts with the user's locale anyway (as `groupAccounts` does), so it builds the tree in the same pass. |
| D14 | The create body is one strict object: `name`, plus either `parentId`, or `kind` with a `color` for expense and none for income. The edit body is `{ name?, color? }`. Neither can change `kind` or `parentId`. Bodies are parsed in the handler, as phase 1.2's D14 | Refinements are fine because bodies never become Fastify JSON Schema. Checked with Zod 4.6.7: each rule's message lands on its field (`color: Choose a color`), and `userId` is refused. Color on a subcategory or an income category is refused by the schema on create, and by the database's `CHECK` on edit, because only the row knows its level. |
| D15 | Adding and editing use the `<dialog>` drawer of phase 1.2's D16, with addresses under `/settings/categories/` | Editing a category also lists its subcategories with links to their own drawers, which is more than an inline form in a card holds (phase 1.3's inline forms each have one job). With an address per drawer, Back goes from a subcategory to its parent and then to Settings. The drawer, its `StrictMode` rule and its tests already exist. |

## Design

### What the designs ask of a category

| Where | What it shows | What it needs from the table |
| --- | --- | --- |
| `settings.html` | Swatch, name, subcategories as text ("Rent, Energy, Internet"), Edit, Add category | Name, color, parent |
| `parts/record-form.js` | Kinds Expense, Income, Transfer and Refund; chips of subcategories in their parent's color; no chips for Transfer; "Split across categories" | Kind; each subcategory with its parent (D9); parent's color |
| `records.html` | A record's category is a subcategory (Groceries) or a top-level category with none (Credit card bill); "Split across 2 categories" | Records refer to either level |
| `dashboard.html`, `analytics.html` | Spending per top-level category, opening into its subcategories | Parent, color |
| `budgets.html` | One budget per top-level expense category, as "Day-to-day" or "Fixed costs" | Nothing more: the limit and the group belong to the budget |

### Data model

`apps/api/src/db/categories-schema.ts`, exported from `schema.ts`:

| Column | Type | Notes |
| --- | --- | --- |
| `id` | `uuid`, primary key, `default gen_random_uuid()` | As `accounts`. Not `uuidv7()`, which Postgres 17 lacks |
| `user_id` | `uuid`, not null, references `users(id)` `on delete cascade` | Deleting a user deletes their categories |
| `parent_id` | `uuid`, null | Null for a category, set for a subcategory (D2, D11) |
| `kind` | `text`, not null | `expense` or `income` (D3) |
| `name` | `text`, not null | 1 to 50 characters, trimmed (D9) |
| `color` | `text`, null | One of the seven keys (D4) |
| `created_at`, `updated_at` | `timestamptz`, not null, default `now()` | `updated_at` with `$onUpdate`, as `accounts` |

Constraints, all named, so the API can map errors by name:

- `categories_kind_check`: `kind in ('expense', 'income')`.
- `categories_color_check`: `color in ('purple', 'orange', 'green', 'amber', 'pink', 'olive', 'slate')`. A null color passes.
- `categories_color_rule_check`: `(color is not null) = (parent_id is null and kind = 'expense')`.
- `categories_user_kind_id_key`: unique `(user_id, kind, id)`, the target of the parent key. It
  also serves the list query, which filters by `user_id` alone; the partial indexes below cannot.
- `categories_parent_fk`: `(user_id, kind, parent_id)` references `categories (user_id, kind, id)` `on delete cascade`. When `parent_id` is null the key is not checked, so categories pass.
- `categories_top_name_key`: unique index on `(user_id, lower(name)) where parent_id is null`.
  Top-level names, per user, whatever the kind (D9).
- `categories_sub_name_key`: unique index on `(parent_id, lower(name)) where parent_id is not null`.
  The names under one parent. `user_id` is left out because the parent key already ties a parent
  to one user. Deleting a parent finds its subcategories through this index.

Two partial indexes, and not one index with `NULLS NOT DISTINCT` or `coalesce(parent_id, …)`:
drizzle-orm 0.45.4 offers `nullsNotDistinct()` only on unique constraints, which cannot hold
`lower(name)`, and a made-up zero UUID would be a magic value. Partial indexes are plain
`.where()` in Drizzle, and their names say which rule a clash broke.

Both lists in the `CHECK`s are written out in the schema file, not imported, because drizzle-kit
does not load `@extracker/shared` from source. Tests insert every value of `CATEGORY_KINDS` and
`CATEGORY_COLORS`, so the lists cannot drift (as for `ACCOUNT_TYPES`).

`pnpm db:generate` makes migration `0004`. It only adds a table, so drizzle-kit asks no rename
question. Checked in a scratch copy: drizzle-kit 0.31.11 writes `CREATE TABLE` with the unique
constraint and the three `CHECK`s inline, then both foreign keys with `ON DELETE cascade`, then the
two indexes, for example `CREATE UNIQUE INDEX "categories_sub_name_key" ON "categories" USING
btree ("parent_id",lower("name")) WHERE "categories"."parent_id" is not null`. That SQL ran on
PGlite 0.5.16 and on Postgres 17.12, where `\d categories` lists both indexes with their `WHERE`.

What later phases add without rewriting this table: `archived_at` (a nullable column),
`system_key` (a nullable column, D8), a new kind (a `CHECK` change), `position` for a
chosen order (a nullable column), and a unique `(user_id, id)` if records use a composite key to
their category. None needs a default that touches existing rows.

### Shared package

**`packages/shared/src/text.ts`** (not exported from `index.ts`): the NUL check and its message,
moved out of `accounts.ts` so that both files use one copy.

**`packages/shared/src/categories.ts`**, exported from `index.ts`:

- `CATEGORY_KINDS` and `categoryKindSchema`; `CATEGORY_COLORS` (the seven keys, in palette order)
  and `categoryColorSchema`.
- `CATEGORY_NAME_MAX_LENGTH` (50) and `categoryNameSchema`: trimmed, 1 to 50, no NUL.
- `createCategoryInputSchema`: `z.strictObject({ name, kind?, color?, parentId? })` with a
  `superRefine`. With `parentId`: no `kind` and no `color` ("A subcategory takes its parent's
  color"). Without it: `kind` is required ("Choose expense or income"), and a `color` is required
  for `expense` ("Choose a color") and refused for `income` ("Income categories have no color").
- `updateCategoryInputSchema`: `z.strictObject({ name: categoryNameSchema, color: categoryColorSchema }).partial()`.
- `categorySchema`: `{ id, parentId (uuid, nullable), name, kind, color (nullable key) }`, from
  plain pieces. Checked: `z.toJSONSchema` gives `anyOf` of the enum and `null` for `color`.
- `categoriesResponseSchema`: `{ categories: Category[] }`. An object, so fields can be added later.
- `DEFAULT_CATEGORIES`: frozen, `{ name, kind, color, subcategories: string[] }[]`, as D8. The web
  app shows it on the empty list, and the API inserts it.
- The inferred types.

### API

**`apps/api/src/categories.ts`**: every query on `categories`. Each one has `user_id = $user` in
the same statement.

- `listCategories(db, userId)`: the response's columns only, sorted in JavaScript with
  `Intl.Collator('und')` and the id for ties, as `listAccounts`. PGlite sorts text by code point and
  production by `en_US.utf8`.
- `createCategory(db, userId, input)`. A category is a plain insert. A subcategory is
  `insert into categories (user_id, parent_id, kind, name) select p.user_id, p.id, p.kind, $name
  from categories p where p.id = $parent and p.user_id = $user and p.parent_id is null returning …`
  (checked on both databases). No row means the parent is missing, is another user's, or is
  itself a subcategory: `404`. If the parent is deleted between the select and the key check,
  the insert fails with `23503 categories_parent_fk`, which is also `404`.
- `updateCategory(db, userId, id, input)`: one `update … where id and user_id returning`. With
  nothing to set it selects instead, as `updateAccount`. A color on a subcategory or an income
  category fails `23514 categories_color_rule_check`, which becomes `400 INVALID_INPUT`
  ("color: Only expense categories have a color; a subcategory takes its parent's").
- `deleteCategory(db, userId, id)`: `delete … returning id`. Its subcategories go by cascade.
- `addDefaultCategories(db, userId)`: one multi-row insert of the 24 rows, with the parents' ids
  made by `crypto.randomUUID()` so the subcategories can point at them. One statement is atomic
  without a transaction, so there is no `tx` to forget. Checked on both databases: Postgres checks
  the parent key at the end of the statement, so the order of the rows does not matter. Used by the
  route and by the sign-up hook.
- `23505` on either name index becomes `409 CATEGORY_NAME_TAKEN`, on create and on rename. The
  message follows the index: `categories_top_name_key` gives "You already have a category with
  that name.", and `categories_sub_name_key` "That category already has a subcategory with that
  name." Read `cause.code` and `cause.constraint`, never `instanceof`. Any other `23505` is not
  ours to explain, so it stays a `500`.

**`apps/api/src/category-routes.ts`**: a Fastify plugin like `account-routes.ts`, registered in
`buildApp` with `db`. Every route has `{ preHandler: app.requireSession }`, so writes get the origin
check. The user comes from `signedInUser(request)`.

| Route | Success | Errors |
| --- | --- | --- |
| `GET /api/categories` | `200` `categoriesResponseSchema` | `401` |
| `POST /api/categories` | `201` `categorySchema` | `400 INVALID_INPUT`, `401`, `403 INVALID_ORIGIN`, `404 NOT_FOUND` (parent), `409 CATEGORY_NAME_TAKEN` |
| `PATCH /api/categories/:id` | `200` `categorySchema` | `400`, `401`, `403`, `404`, `409` |
| `DELETE /api/categories/:id` | `204`, no body | `401`, `403`, `404` |
| `POST /api/categories/defaults` | `201` `categoriesResponseSchema`, the whole list after | `401`, `403`, `409 CATEGORY_NAME_TAKEN` if a suggested top-level name is taken |

- `:id` is parsed with `z.uuid()`; a malformed one answers `404` before any query. A malformed
  `parentId` in a body is `400`, because the body schema checks it.
- `/defaults` has no body, so it does not refuse a person who already has other categories. It
  fails as a whole if one of the eight top-level names is taken. The suggested subcategories go
  under new parents, so they cannot clash (checked: the second run fails on
  `categories_top_name_key`). The screen only offers it on an empty list, so a `409` there means a
  second click raced the first.
- Errors are logged as `{ err }`. `cleanError` drops `params` and `detail`, which hold the names.
  The Postgres messages for these constraints name the constraint and no value (checked).

### Suggested categories at sign-up

`CreateAuthOptions` gains a required `onUserCreated(userId)`. `createAuth` wires it into the hook:

```ts
databaseHooks: {
  user: {
    create: {
      // Runs after sign-up's transaction commits (Better Auth 1.7.28), so our own db sees the user
      // and PGlite's one connection is free. It must not throw: the user, the password and the
      // session are committed already, and a throw would answer sign-up with an error.
      after: async (user, context) => {
        try {
          await onUserCreated(user.id);
        } catch (error) {
          // Through Better Auth's logger, so writeAuthLog cleans it. The person sees an empty
          // list and can add the suggested categories from there.
          context?.context.logger.error('Could not add the suggested categories', error);
        }
      },
    },
  },
},
```

- `createDatabaseAuth` passes `(userId) => addDefaultCategories(database.db, userId)`, and so does
  `buildTestApp`, with the test's `db`. `auth.cli.ts` passes a no-op, with a comment that the CLI
  never creates users. The reset-password command needs no change.
- When `context` is null (a user created outside an endpoint, which our code never does), the
  error goes to `writeAuthLog` directly.
- `pnpm auth:check` must report no schema change: a hook adds no column.
- **Tests.** Every test that signs up now starts with the 24 suggested rows. Tests that need an
  empty list delete them through `db`. Tests that count a user's rows include `categories`.
- **Deleting a user.** Better Auth deletes the user row in its delete transaction, and
  `categories.user_id` cascades, so the categories go with the money accounts.
- **People who delete them all** see the empty list and its button. Nothing adds them back on its own.

### Web app

**Routes** (`App.tsx`), inside `RequireUser`, each rendering `SettingsPage`, as `AccountsPage`
does for its drawers:

- `settings/categories/new`: add a category (`drawer="add"`).
- `settings/categories/:id/new`: add a subcategory to `:id` (`drawer="add-subcategory"`).
- `settings/categories/:id/edit`: edit `:id`, either level (`drawer="edit"`).

`SettingsPage` now runs `useQuery(categoriesQuery)` and passes the data to the section and to the
drawer. A drawer renders only once the list has loaded. An `:id` that is not in the list, or a
subcategory given as a parent, redirects to `/settings`.

**Files:**

| File | Contents |
| --- | --- |
| `src/categories.ts` | `categoriesQuery` (key `['categories']`, `retry` that skips a 401, as `accountsQuery`), `createCategory`, `updateCategory`, `deleteCategory` and `addDefaultCategories` (a `POST` with no body, so no `content-type`), each taking `fetchImpl` |
| `src/category-tree.ts` | Pure. `categoryTree(categories, locale)`: expense categories, then income, each sorted with `Intl.Collator(locale)`, each with its sorted subcategories. `suggestedColor(categories)` (D5). `COLOR_LABELS`: Purple, Orange, Green, Amber, Pink, Olive, Slate |
| `src/category-form.ts` | Pure. The form's values, `validateCategoryForm` with the shared schemas, giving field errors as `account-form.ts` does |
| `src/category-errors.ts` | `messageForCategoryError(error, parentName?)`: `CATEGORY_NAME_TAKEN` says "You already have a category with that name." for a top-level category and "Food already has a subcategory with that name." for a subcategory, naming the parent the drawer shows; `NOT_FOUND` ("This category no longer exists."), `INVALID_INPUT`, then the phase 1.1 messages. `isCategoryNameTaken` |
| `src/CategorySettings.tsx` | The section, and `CategorySettingsView`, props-only |
| `src/CategoryForm.tsx` | `CategoryFormDrawer` (state, mutations, the `<dialog>`) and `CategoryFormView`, props-only |
| `src/SettingsPage.tsx` | `{ id: 'categories', label: 'Categories' }` in `SETTINGS_SECTIONS` after Appearance; the query; the drawer |
| `src/DeleteUserSettings.tsx` | "Removes your sign-in and all your accounts" becomes "…all your accounts and categories" |

**The Categories section** (`#categories`), from `settings.html`:

- A header with "Categories", the line "Each category keeps its color wherever it appears.", and
  an "Add category" link to `/settings/categories/new`, styled `btn`.
- Two lists, under the small headings "Expenses" and "Income". The design has no headings. With
  them, the kind is never shown by color alone, since every income category shares `--in`.
- Each row as the design draws it: a 14 px swatch, the name, the subcategory names joined with
  ", " (or "No subcategories"), and an "Edit" link with `aria-label="Edit Housing"`.
- While loading, "Loading your categories…" as a status line. On failure, `LoadError` with
  "Cannot load your categories" and Retry, inside the card, so the other sections keep working.
- An empty list: "No categories yet.", the suggested names as text, an "Add suggested categories"
  button and the Add category link. A `409` from a double click reloads the list without an error.

**The drawer** (D15), one `CategoryFormView` for every case:

- **Add category:** a `seg` group labelled "Kind" with Expense (the default) and Income; Name
  (`maxlength` 50); for Expense, a fieldset "Color" of seven radio inputs, each in a `chip` with
  its swatch and its name, the D5 suggestion checked. Saving goes back to `/settings`.
- **Add subcategory:** "In Food", with Food's swatch; Name. Saving goes back to the parent's drawer.
- **Edit category:** Name; Color for expense; the subcategories as links to their own drawers;
  "Add subcategory", which links to `…/:id/new`; Save changes; Cancel; and "Delete category"
  (`btn-danger`), which asks in the drawer: "Delete Food and its 2 subcategories? This cannot be
  undone."
- **Edit subcategory:** Name; "In Food"; Save changes; "Delete subcategory".
- As `AccountFormDrawer`: `showModal()` only when the dialog is not open and never `close()` in a
  cleanup (`StrictMode`); focus on Name when it opens, and on the first field with an error after
  a refused save; `CATEGORY_NAME_TAKEN` under Name, in the wording of `category-errors.ts`; other
  server errors in the form's alert region; after a save or a delete, await
  `invalidateQueries(['categories'])` before navigating, so the page finds the new row and does
  not redirect. Closing navigates with `replace`.
- A `401` is left to `onSessionEnded`, through the `MutationCache`.

**Styles.** Copy `.swatch` and the three `.chip` rules from `docs/designs/v1/components.css` into
the app's `components.css`, unchanged. The design's inline styles become classes in `app.css`:
`.category-group`, `.category-row` (`14px minmax(0, 1fr) auto`, `min-height: 64px`, a top border),
`.category-row-text`, `.category-row .swatch` (14 px), `.color-choices`, and
`.chip:has(input:checked)` and `.chip:has(input:focus-visible)` so the radio chips look like the
design's pressed chips and show focus. One class per key sets a custom property from the theme
token, for example `.ex .category-orange { --category: var(--cat-food); }`, and
`.ex .category-income { --category: var(--in); }`. A swatch reads `background: var(--category)`.
Later charts can use the same classes for `fill`. Only tokens, so dark works.

## Steps

Each step is one commit and leaves `pnpm test`, `pnpm typecheck` and `pnpm build` passing.

1. **Shared schemas** (`feat(shared): add the category schemas and the suggested categories`).
   `text.ts` (the NUL check, moved), `categories.ts`, the export, with the shared tests below.
2. **Table and migration** (`feat(api): add the categories table`). `categories-schema.ts`, the
   export in `schema.ts`, `pnpm db:generate`, and read the `0004` SQL against "Data model". Then
   apply it on Postgres 17 with `docker compose up --build`, or `pnpm db:migrate` against a
   throwaway Postgres 17 (a Compose project of its own, so the `extracker` volume is not touched).
   Done when `\d categories` shows the columns, the three `CHECK`s, the unique constraint, both
   foreign keys, and the two name indexes with `WHERE parent_id IS NULL` and `WHERE parent_id IS
   NOT NULL`. Add `categories-table.test.ts`.
3. **Routes** (`feat(api): add the categories routes`). `categories.ts` (with
   `addDefaultCategories`), `category-routes.ts`, the registration in `app.ts`, and the API tests
   below. Rerun the script check of phase 1.2's step 6 on Postgres 17 over node-postgres: create,
   the `409`s, six parallel `POST`s of one top-level name and six of one name under one parent
   (each one `201` and five `409`: the race PGlite cannot run), another user's `404`s, and a failed
   insert's log.
4. **Suggested categories at sign-up** (`feat(api): give each new user the suggested categories`).
   `onUserCreated` in `createAuth`, wired in `createDatabaseAuth`, `buildTestApp` and `auth.cli.ts`;
   `categories` added to the delete-user test in `user-security.test.ts`; the tests below.
   `pnpm auth:check` reports no change. Note in the pull request how much the API suite's run time
   grew, since every sign-up now inserts 24 rows.
5. **Categories in Settings** (`feat(web): show the categories in Settings`). `categories.ts`,
   `category-tree.ts`, `category-errors.ts`, `CategorySettings`, the section link, the
   empty state and its button, the styles, and the `DeleteUserSettings` wording. No drawer yet:
   the Add and Edit links arrive in step 6, so nothing leads nowhere in between.
6. **Add, edit and delete** (`feat(web): add, edit and delete categories in Settings`). The three
   routes, `category-form.ts`, `CategoryForm.tsx`, the links, and the color chips, with tests.
7. **Docs** (`docs: describe categories in the README and CLAUDE.md`).
   - **README.md:** the opening lines mention categories; new users get the suggested set, and an
     empty list can add it; deleting a user removes their categories too.
   - **CLAUDE.md:** what exists (first paragraph); the `categories` rules: the composite parent
     key, one level enforced by the insert, names unique within a parent through two partial
     indexes that both map to `409 CATEGORY_NAME_TAKEN`, a subcategory always shown with its
     parent, color keys and their classes, the `CHECK` lists written out with tests; the sign-up hook, which must catch its errors and runs after the commit; and
     for later tables, `NO ACTION` rather than `RESTRICT` (D12).
8. **End-to-end check** (below), then `docs: record the phase 1.4 end-to-end check`.

## Tests

No Postgres server and no jsdom, as before.

**Table** (`categories-table.test.ts`, inserting through `db` on PGlite):

- Defaults: the id, the dates.
- Every value of `CATEGORY_KINDS` and `CATEGORY_COLORS` is accepted; `transfer`, `red` and `Orange`
  are refused by their `CHECK`s.
- The color rule: an expense category without a color, an income category with one, and a
  subcategory with one are each refused by `categories_color_rule_check`.
- The parent key: a subcategory under another user's category, or with the other kind, fails
  `categories_parent_fk`; the same name for another user is fine.
- Names: a second top-level "food" clashes with "Food", also when it is an income category
  (`categories_top_name_key`); a sibling "OTHER" clashes with "Other", on insert and on update
  (`categories_sub_name_key`). Food › Other beside Shopping › Other, a top-level Other beside
  both, and Food › Food are fine; a row may change its own case.
- One multi-row insert with subcategories listed before their parents succeeds.
- Deleting a parent deletes its subcategories; deleting a user deletes all their categories.
- The table accepts a third level, so a test of the route (below) holds the rule. This test
  documents that.

**API** (`categories.test.ts`, `app.inject()`, `buildTestApp()` in each test):

- **Signed out and cross-site:** each route answers `401`, with a valid body; each write answers
  `403 INVALID_ORIGIN` without `Origin` and with `Origin: https://evil.example`.
- **Create:** a category of each kind and a subcategory answer `201` and match `categorySchema`; a
  subcategory has its parent's kind and a null color; the name is trimmed; no `userId` in the answer.
- **Refused, each `400 INVALID_INPUT`:** empty, blank and 51-character names, a NUL; an unknown
  kind or color; an expense category without a color; an income category with one; a subcategory
  with `kind` or `color`; a malformed `parentId`; a body with `userId`; an array; no body.
- **Parents:** a subcategory under another user's category, a missing one or a subcategory
  answers `404`, and nothing is written.
- **Names refused**, each `409 CATEGORY_NAME_TAKEN` with nothing written: a top-level name in
  another case, and of the other kind; a sibling's name in another case, when adding a
  subcategory and when renaming one. One test for each index checks the message it gives.
- **Names accepted:** Other under Food and under Shopping; a top-level Other beside them; a
  subcategory named like its parent; the same names for another user; a category changing its
  own case.
- **Two at once:** six `POST`s of one top-level name, and six of one name under one parent, sent
  together: one `201` and five `409` each. PGlite runs them one at a time, so step 3 repeats this
  on Postgres 17.
- **Edit:** name and color change alone and together; `{}` answers `200` unchanged; `color` on a
  subcategory or an income category answers `400` and changes nothing; `kind` or `parentId` in the
  body answers `400`.
- **Delete:** `204`; the subcategories are gone from the list; again, `404`.
- **Other users:** with B's cookie, `PATCH` and `DELETE` on A's category answer `404` and change
  nothing; B's list does not hold A's rows. A malformed id answers `404`, not `500`.
- **List:** only the user's rows; sorted by `Intl.Collator('und')` (a test puts `Émile` between
  `bravo` and `Zed`).
- **Suggested set:** a new user's list equals `DEFAULT_CATEGORIES` (names, kinds, colors and
  parents). `POST /api/categories/defaults` on an empty list answers `201` with the 24 rows; again,
  `409`, and nothing changes; with a top-level "food" already there, `409` and nothing is added;
  with "Rent" already a subcategory of another category, `201`.
- **The hook fails:** with a refusing constraint added `NOT VALID` to `categories`, sign-up still
  answers `200` with a session cookie, the user has no categories, and at `LOG_LEVEL=error` the
  console has the Postgres code and neither the email nor a category name.
- **Logs:** a failing insert during `POST /api/categories` answers `500`, and pino's lines have the
  code and not the name.
- **Deleting a user** removes their categories and leaves another user's (`user-security.test.ts`).

**Shared** (`categories.test.ts`): the name schema (trim, lengths, NUL); each rule of the create
schema, with the message on its field; the edit schema is strict and partial; `categoriesResponseSchema`
converts with `z.toJSONSchema`; `DEFAULT_CATEGORIES` passes the create schemas, has 8 categories and
16 subcategories, top-level names unique ignoring case, subcategory names unique ignoring case
within each parent, and the seven expense colors once each, in palette
order; `CATEGORY_COLORS` has seven keys. The account schemas' NUL tests still pass after the move.

**Web** (Node, `renderToStaticMarkup` inside `MemoryRouter`):

- `categoryTree`: expense before income; sorting in `en-IE` and `sv-SE` (where `ö` sorts after
  `z`); subcategories under their parents; an orphan (no parent in the list) is left out.
- `suggestedColor`: `purple` for none; the first unused; the earliest of the least used once all
  seven are used; income and subcategories do not count.
- `validateCategoryForm`: each case of the create rules, the error on the right field.
- Fetchers, with a fake `fetch`: each method and path; `addDefaultCategories` and `DELETE` send no
  `content-type`; an error body becomes `ApiRequestError`; a `401` throws `UnauthorizedError`.
- `messageForCategoryError`: each code, both wordings of `CATEGORY_NAME_TAKEN` (with and without a
  parent's name), an unknown code, and a network `TypeError`.
- `CategorySettingsView`: loading; `LoadError` with Retry; the empty state with the suggested names
  and its button; two headed lists; every swatch beside a name; Edit labelled with the name; no
  `style=`.
- `CategoryFormView`: every field labelled; the color fieldset only for expense; seven radio chips,
  each with its color's name, the suggested one checked; "In Food" for a subcategory; the
  subcategory links; the delete question names the count and uses `btn-danger`; a field error
  linked with `aria-describedby`; no `style=`.
- `SettingsView`: five links, Categories third; the test that "Categories" is absent changes to
  Currencies, Two-step and Export only.

## End-to-end check

Run in Docker (`docker compose up --build`), signed in as the first user, who signed up before
this phase.

1. The `migrate` service exits 0 with five migrations recorded.
2. Settings has a Categories link between Appearance and Security. The section shows "No
   categories yet" and Add suggested categories. Press it: eight categories, Expenses above
   Income, each swatch beside its name and the subcategories listed.
3. Open sign-up, create a second user, close sign-up again. Their Settings shows the suggested
   categories at once, so the hook ran on Postgres 17.
4. Add "Pets" as an expense: Purple is preselected; choose Amber and save. Add "Side job" as
   income: no color choice; it appears under Income.
5. Edit Food: change its color, and add the subcategories "Coffee" and "Other". Adding "coffee"
   to Food again shows "Food already has a subcategory with that name." under Name. "Other" under
   Shopping and "Rent" under Food are both kept. A new top-level "food" shows "You already have a
   category with that name." Rename Food and Coffee. Back goes from a subcategory's drawer to its
   parent's, then to Settings. Escape closes the drawer.
6. Delete Housing: the question names its 3 subcategories; afterwards all four are gone.
7. Delete every category: the empty state returns. Add the suggested set again.
8. Open `/settings/categories/<id>/edit` directly: the drawer opens. An unknown id leads to
   `/settings`.
9. Sign out in a second tab, then save in the drawer: the app sends you to sign in, and you return
   to the drawer's address.
10. Hold the categories request and stop `api`: the Categories card shows "Cannot load your
    categories" with Retry, and the other sections still work. Start `api` and press Retry.
11. With the second user's cookie and `Origin` set: `PATCH` and `DELETE` on a first user's category
    answer `404`; a `POST` with `parentId` set to it answers `404`. Without `Origin`, `403`.
12. No Content-Security-Policy violations, in light and dark. In dark, swatches and text stay
    readable, and nothing is red except the delete buttons.
13. At 375 px: no horizontal scroll; the color chips wrap; the drawer fills the width.
14. In `psql`: `\d categories` as in step 2 of "Steps"; the rows have keys such as `orange`, null
    colors for subcategories and income, and parents set. Delete the second user in Settings: no
    `categories` rows are left for them.
15. `docker compose logs api` has no category names and no email addresses, and does show the
    `/api/categories` requests.

In development, run Postgres, `pnpm db:migrate`, `pnpm dev:api` and `pnpm dev:web`, then repeat
steps 2 to 8 on port 5173.

## Risks

- **The sign-up hook relies on when Better Auth runs it.** Checked on 1.7.28: after the commit,
  before the response. If an upgrade ran it inside the transaction, our `db` would wait forever on
  PGlite and fail the parent key on Postgres (the user is not yet visible to another connection).
  The test "a new user's list equals `DEFAULT_CATEGORIES`" fails either way, as a timeout on
  PGlite. Run it on each Better Auth upgrade, with `pnpm auth:check`.
- **A failed seed is quiet.** Sign-up succeeds and only the log says so. The empty list and its
  button recover from it.
- **Sign-up is a little slower**, by one insert of 24 rows, and so is every API test that signs up.
- **Existing users must press the button once** (D7).
- **One level is the API's rule, not the table's** (D11). The insert requires a top-level parent and
  `parent_id` never changes. A test documents that the table would accept more.
- **Colors repeat after seven** (D5), and `slate` is also `--out` and the designs' transfer color.
  The name beside every swatch keeps them apart.
- **The design is not followed in three places:** the Expenses and Income headings, "Edit" instead
  of "Rename" for the card bill (D8), and the section's line, which does not promise
  charts that do not exist yet.
- **Sorting** happens in JavaScript, as for accounts, because PGlite and production collate text
  differently.
- **`RESTRICT` answers differently in the tests.** Postgres 18 (PGlite) reports `23001` and Postgres
  17 `23503` (checked). Phase 1.2's D12 plans `ON DELETE RESTRICT` for records on accounts. The
  Records phase should use `NO ACTION` for both, or match both codes.
- **For later phases.**
  - **Every screen and file that names a subcategory** names its parent with it ("Food › Other"),
    because subcategory names repeat across parents (D9): the record form, the records list,
    splits, budgets, the dashboard, Analytics, search and the CSV export. `parts/record-form.js`
    draws subcategory chips by name alone, so the Records phase groups them under their parent or
    labels them with it. Two "Other" chips must never differ only by color.
  - **Records:** refer to categories with `NO ACTION` (D12); decide whether a category that has
    subcategories can be used directly (the earlier draft allowed it; `records.html` shows the card
    bill used that way); add archiving, and a "move records and delete" for categories in use;
    consider a unique `(user_id, id)` and a composite key from records, as D11 does for parents.
  - **Budgets:** one per top-level expense category; "Day-to-day" or "Fixed costs" is a column on
    the budget.
  - **Built-in card bill**, if wanted later: a nullable `system_key` and a partial unique index
    (D8).
  - **Export:** categories become one of the CSV files.

## Notes from building it

**Steps 1 and 2 (shared schemas, table).** Where the code differs from the plan:

- **`text.ts` is used by three schemas, not two.** `userNameSchema` in `auth.ts` takes the NUL check
  from it as well, next to the account and category names.
- **Tests:** `categories.test.ts` in `shared` has 26, and `categories-table.test.ts` in the API has 25.
- **The migration is `0004_past_obadiah_stane.sql`.** I read it against "Data model", then applied it
  to a throwaway Postgres 17: `\d categories` shows the columns, the three `CHECK`s, the unique
  constraint, both foreign keys, and the two name indexes with their `WHERE` clauses.

**Step 3 (routes).** Where the code differs from the plan:

- **The subcategory insert-select names all eight columns, in table order.** Drizzle's
  `insert().select()` refuses any shorter list ("selected fields are not the same or are in a
  different order"), and its select builder does not apply column defaults, so `id`, `created_at` and
  `updated_at` are written as SQL expressions. The first version had five columns and every
  subcategory insert answered `500`. The tests caught it.
- **A path id that is not a UUID answers `404`**, like an id that does not exist.
- **On Postgres 17 over node-postgres**, with a script: each of six parallel `POST`s of one top-level
  name, and of one name under one parent, gave one `201` and five `409`s. Another user's category
  answered `404` for `PATCH`, `DELETE` and a `POST` with its `parentId`, and a write without `Origin`
  answered `403`. A `POST` with a marker name left no trace of it in the API log.

**Step 4 (suggested categories at sign-up).** Where the code differs from the plan:

- **`signUpEmpty` in `categories.test.ts`** signs up and clears the 24 rows, for the tests that need
  an empty list. Every other test that signs up starts with 24.
- **The hook's `catch` is tested for real.** With the `catch` replaced by a rethrow, the test with a
  failing `onUserCreated` fails (sign-up answers `500`); with it restored, the test passes.
- **On Postgres 17,** a sign-up gave 24 rows, and deleting the user removed them.
- **`pnpm auth:check` passes**: the hook adds no column.
- **Run time.** The API suite took 17.4 s for 186 tests on the commit this branch started from
  (`91d3025`) and 23.2 s for 280 tests at the end, one run each on the same machine. The 94 new
  tests are the table tests, the routes and the sign-up suite.

**Steps 5 and 6 (Settings).** Where the code differs from the plan:

- **`mutationFn` is wrapped.** TanStack passes a context object as the second argument, so
  `mutationFn: createCategory` would have handed it to the function as `fetchImpl`. Typecheck caught
  it.
- **`SettingsPage` takes `drawer?: 'add' | 'add-subcategory' | 'edit'`.** An id in the address that
  is not one of the user's categories, or that is a subcategory where a category is needed (`…/:id/new`),
  redirects to `/settings`.
- **The color chips are radio inputs inside labels**, and the checked one is drawn with
  `.chip:has(input:checked)`.
- **Web tests:** 64 new ones (334 before). `renderToStaticMarkup` puts `data-discover` on router
  links and orders attributes its own way, so the tests match patterns, not whole tags.

**Step 7 (docs).** The README opens with categories and has a "Categories" section, and its
delete-user and migration text now mention them. CLAUDE.md gained the Categories rules, `createAuth`
with `onUserCreated`, the cascade, the `CHECK` lists, the new views for web tests and the drawer
pattern.

**Step 8 (end-to-end check)**, run on 2026-12-04 in Chromium (Playwright 1.65.2, driving the Chromium
build that was already cached). Docker ran as a Compose project of its own (`extracker-e214`, port
18080, its own env file and volume), so the stopped `extracker` project and its volume were not
touched. The dev run used a throwaway Postgres 17 on port 15433, `pnpm db:migrate`, the API from
`apps/api` and Vite. Everything the run created was removed afterwards, including the images, the
volume and the Postgres container.

- **Docker: the 15 steps pass**, 85 of 85 checks, on a fresh database. The first runs had failures
  that were all in my script: it filled the form while the add-subcategory drawer was still replacing
  the edit one, expected "Expenses" where the page draws capitals, and in step 12 looked for a
  subcategory that step 7 had deleted.
- **One thing I did not chase.** In the script, Escape pressed right after Cancel on the
  add-subcategory drawer, before focus had moved into the parent's drawer, did not close that
  drawer. With the script waiting for focus in the name field first, Escape closed the drawer every
  time, in all six places the script uses it. By hand, Escape on an edit drawer closed it, and on
  an add-subcategory drawer it went back to the parent's. I judged that a key press within
  milliseconds of a click was not worth chasing, but I did not find the cause, and the tests do not
  cover it.
- **Sign-up gives the suggested set on Postgres 17.** The first user's 24 rows were deleted to make
  them a user from before this phase, and "Add suggested categories" brought back eight categories
  with seven different swatch colors. The second user had eight categories on first opening Settings.
- **Names.** "coffee" under Food again showed "Food already has a subcategory with that name." and put
  focus on Name; "food" at the top level showed "You already have a category with that name."
  "Other" under Food and Shopping and "Rent" under Food and Housing were all kept.
- **Delete.** The question for Housing read "Delete Housing and its 3 subcategories? This cannot be
  undone." and all four rows were gone afterwards.
- **Back and Escape.** Back went from a subcategory's drawer to its parent's, then to Settings.
  Opening `/settings/categories/<id>/edit` directly opened the drawer, and an unknown id, or a
  subcategory as the place to add one, led to `/settings`.
- **A session ended in another tab** sent the app to `/login?next=/settings/categories/<id>/edit`,
  and signing in returned to the drawer. With the API stopped, the Categories card showed "Cannot
  load your categories" with Retry while Profile, Appearance and Security still worked, and Retry
  brought the list back.
- **`psql`:** `\d categories` as in step 2; colors are keys such as `orange`; subcategories and
  income have none; every top-level expense category has one. Deleting the second user left no
  `categories` rows for them.
- **Dark theme.** On the list, the empty state, the add drawer, the edit drawer with the delete
  question open, and a subcategory's drawer, an automated check found no text under 4.5:1 (3:1 for
  large text), and red appeared only on `btn-danger`. I also looked at screenshots of the list and the
  add drawer in light, the delete question in dark, and the drawer at 375 px.
- **375 px:** no horizontal scroll with Settings or the drawer, the drawer fills the width and the
  color chips wrap onto three rows.
- **No Content-Security-Policy violations** in the whole run, in both themes. Every console error
  was a failed-request line for an answer the checks provoke (10 in the Docker run, 9 in the dev
  run), and none was anything else.
- **The API logs** (Docker and dev) held none of the category names, names, email addresses or
  passwords typed, and did show the `/api/categories` requests. The dev API logged nothing at error
  level.
- **Development: 72 of 72 checks pass** on port 5173, which runs React's `StrictMode`, so the drawers
  were checked with effects running twice. The script ran steps 2 to 9 and 11 to 13; the 13 checks
  left out are the ones that need Docker (the migrate service, stopping `api`, `\d` and the
  logs).
- **Totals at the end:** `pnpm test` runs 99 tests in `shared`, 398 in `web` and 280 in `api` (73, 334
  and 186 before the phase).
- **The scripts were not committed.** They are in the session's scratchpad.
