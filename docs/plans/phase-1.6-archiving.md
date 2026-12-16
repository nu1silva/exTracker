# Phase 1.6: Archiving

- **Status:** Built on `feature/archiving` (steps 1 to 8), and checked end to end on 2026-12-15 (below).
  Reviewed with `/review-plan` once and revised before building. The six questions were settled by
  the project owner on 2026-12-15
- **Date:** 2026-12-15
- **Branch:** `feature/archiving`

## Goal

A signed-in person can put away an account they have closed, or a category they no longer use,
without losing its records. An archived account or category leaves the record form, the dashboard
and the main lists, and stays on its tab under "Archived" with every record it had. It can be
restored at any time. A category that has records can also be deleted, once its records are moved
to another category.

Until now an account or a category with records could not be deleted (phase 1.5's D12), so a
closed bank account stayed in every picker. Phase 1.2 promised archiving for the Records phase
(its D11), and phase 1.5 moved it here (its D1). `archived_at` is the column both tables were laid
out to take without a rewrite.

## Questions for the project owner

Asked on 2026-12-15, one at a time; the last came out of the plan's review. All six were answered
as the draft recommended. No open questions are left.

1. **Which of the features phase 1.5 deferred comes first?** Phase 1.5 gave "phase 1.6" splits,
   archiving, refund links, Reconcile, the charts and CSV export: together far larger than any phase
   so far. **Settled:** archiving accounts and categories, with "move records and delete" for a
   category in use. The rest wait for later phases (D1).
2. **Can an account be archived while it still holds money?** **Settled:** only when its balance is
   zero. Totals keep every account, archived ones included (D2).
3. **Does an archived account or category keep its name, so a new one cannot take it?**
   **Settled:** yes. Names stay unique among archived and active rows alike (D3).
4. **When a category with subcategories is deleted, where do the subcategories' records go?**
   **Settled:** all to one category the person chooses (D4).
5. **Can the existing records of an archived account still be changed?** **Settled:** no. They
   cannot be changed or deleted until the account is restored (D5).
6. **Where is an account archived?** The other answer was an Archive button on the details card
   beside Edit account, easier to find, but hidden or explained whenever the balance is not zero.
   **Settled:** in the edit drawer, beside Delete, with Restore on the archived account's details
   card (D12).

## Scope

**In:**

- An `archived_at` column on `accounts` and on `categories`, and `archived` in both responses.
- Archive and restore routes for accounts and categories.
- An account is archived only at a zero balance. Records cannot be added to an archived account,
  and its existing records cannot be changed or deleted.
- An archived account can still be renamed, and its institution and type changed. Its opening
  balance and date cannot change.
- Archived categories, and the subcategories of an archived category, are left out of the record
  form. Records that already use them keep them, and can be edited.
- "Move records and delete": a route that moves every record of a category and its subcategories to
  another category of the same kind, then deletes them, in one transaction.
- On the Accounts tab: an "Archived accounts" card, the archived account's details with Restore,
  and Archive in the account drawer.
- In Settings, Categories: an "Archived categories" group, Archive and Restore in the category
  drawer, and the move panel when a category with records is deleted.
- The record form, the Records tab's account filter and the dashboard's Accounts card follow the
  rules above.

**Out, left for later phases:**

- Splits, refund links, Reconcile, the balance charts, Analytics, CSV export, Budgets and exchange
  rates: phase 1.5's list, minus archiving.
- Moving an account's records to another account. It would change two balances and every
  transfer between the two. Archiving covers a closed account.
- Showing when something was archived ("Archived on 3 Dec 2026") (D6).
- A count of a category's records before deleting it (D10).
- Archiving several rows at once, or from the list.

## Decisions

D1 to D5 and D12 are the project owner's decisions (questions 1 to 6). The others are proposals;
change them here before building. One claim was checked, on PGlite 0.5.16 with a
scratch script that was not committed: a PL/pgSQL trigger that raises inside `db.transaction` rolls
back the transaction's earlier update. Nothing was run on Postgres 17 yet. Steps 1, 3 and 4 check
the claims that need it.

| # | Decision | Why |
| --- | --- | --- |
| D1 | Phase 1.6 is archiving accounts and categories, and "move records and delete" for a category (question 1) | Chosen by the project owner. The smallest of the deferred features, promised twice already, and the first one phase 1.5's Risks expected people to ask for. Every picker that later phases build (Analytics' account menu, budgets) then knows about archived rows from the start. |
| D2 | An account is archived only when its balance is zero. Otherwise `POST /api/accounts/:id/archive` answers `409 ACCOUNT_NOT_EMPTY`. Totals keep every account, archived ones included (question 2) | Chosen by the project owner. A closed bank account is empty, and leftover cash is first spent or moved with a record. With the totals keeping archived accounts, money never leaves a total by a click. The balance check is in the same statement as the update. |
| D3 | Archived accounts and categories keep their names: the unique indexes do not change. The name-taken messages say that an archived one may hold the name (question 3) | Chosen by the project owner. Records, filters and the details card show a name alone, so two "ING Checking" accounts could not be told apart. The person renames the archived one ("ING Checking, closed 2026"), which D8 allows, or restores it. |
| D4 | "Move records and delete" moves every record of the category and of its subcategories to one category that the person chooses, then deletes the category and its subcategories (question 4) | Chosen by the project owner. One choice, one panel, one request body. To keep a split between subcategories, the person moves each subcategory on its own first. |
| D5 | A record that touches an archived account, on either side of a transfer, cannot be created, replaced or deleted: `409 ACCOUNT_ARCHIVED`. The record drawer shows it read-only, with a link to restore the account (question 5) | Chosen by the project owner. A changed amount, date or account would move the archived account's balance off zero (D2). To correct an old record, the person restores the account, corrects it and archives it again. "Move records and delete" (D10) still changes the category of such records, because a category never moves a balance. |
| D6 | Both tables get `archived_at timestamptz`, null while active. The responses carry `archived: boolean`, not the time | No response carries a timestamp yet. A boolean needs no time zone or format decision, and the web app needs nothing more. The column keeps the time, so "Archived on …" or sorting by it can come later without a migration. |
| D7 | Archiving and restoring are their own routes, with no body: `POST /api/accounts/:id/archive` and `…/restore`, the same for categories. Each answers `200` with the row. Archiving an archived row or restoring an active one changes nothing and answers `200` | Archiving an account has its own rule (D2) and its own button, and a PATCH field would mix it with the edit form's body. `updateAccountInputSchema` and `updateCategoryInputSchema` stay as they are, and still refuse an `archived` key. Answering `200` to a second click is simpler than a conflict nobody can act on. |
| D8 | An archived account can still change its name, institution and type, not its opening balance or date: `409 ACCOUNT_ARCHIVED`. The edit form sends every field, so the API compares: the update's `where` gains `archived_at is null or (opening_balance_minor = $balance and opening_date = $date)`, for the fields sent. The form shows the two fields read-only for an archived account | A new opening balance or date moves the balance (D2). Renaming must work, because D3's message asks for it. Comparing the values, not the presence of the fields, keeps the edit form as it is. |
| D9 | Each category row has its own `archived_at`. A subcategory of an archived category is archived in effect, without its own row changing. Archived in effect means: left out of the record form, refused for new records (`409 CATEGORY_ARCHIVED`), and kept by the records that already use it, which can still be edited. A subcategory cannot be added to an archived category | Restoring the category then brings back exactly the subcategories that were there, and a subcategory archived on its own stays archived. A category holds no money, so its records need no freeze (unlike D5). The record form shows a record's own archived category, labelled "(archived)", so editing the record keeps it. |
| D10 | `POST /api/categories/:id/merge` with `{ intoId }` moves the records and deletes, in one transaction, and answers `204`. The target is of the same kind, not archived in effect, and not the category itself or one of its subcategories. A plain `DELETE` still answers `409 CATEGORY_HAS_RECORDS`; the drawer then offers the move | The first `db.transaction` in the code. The move and the delete need not happen together: run as two statements, a failed delete leaves the records in a valid category and the source in place, and a retry finishes. The transaction is kept so that the request does all of what it says or none of it, and a person who gives up after an error finds their records where they were. Its rollback was checked on PGlite (above). One statement with a data-modifying `WITH` was rejected: whether the delete's key check sees the update in the same statement is a detail of Postgres's trigger timing that would need checking on both databases. The `409` is the signal that records exist, so no route counts them first. |
| D11 | The API keeps returning every account and category, archived ones too, and the web app filters them | Every screen that shows a record needs its account's and category's names, archived or not. One query per list still serves every page from one cache entry. |
| D12 | Archive and the move panel are in the drawers, beside Delete, where a refused delete points to them. Archive is `btn`, not `btn-danger`: red is only for deleting. Restore is on the archived account's details card, and in the category drawer | Chosen by the project owner (question 6). An account that cannot be deleted is the moment to offer archiving, and the drawer has room to explain the zero balance. Restoring is safe and one click, so it is where the archived account is shown. Settings has no details card, so the category drawer has both. |

## Design

### Data model

**`apps/api/src/db/accounts-schema.ts`** gains:

| Column | Type | Notes |
| --- | --- | --- |
| `archived_at` | `timestamptz`, null | When the account was archived; null while active. Archived accounts leave the record form and the main lists, keep their records and still count in the totals (D2) |

**`apps/api/src/db/categories-schema.ts`** gains the same column, declared last. A subcategory of an
archived category is archived in effect, whatever its own column says (D9).

The new column breaks `createCategory` until its insert-select names it. That select lists every
column of `categories` in the table's order (`categories.ts:87`), because Drizzle builds an
insert-select's column list from every column of the table (`pg-core/dialect.js:359-368` in
drizzle-orm 0.45.4). Step 1 therefore adds ``archivedAt: sql`null::timestamptz`.as('archived_at')``
after `updatedAt` in that select. Without it, every test that adds a subcategory fails.

No constraint and no index changes. The lists filter by `user_id` alone, as now, and the web app
splits active from archived (D11).

`pnpm db:generate` makes migration `0006`: two `ALTER TABLE … ADD COLUMN "archived_at" timestamp
with time zone`. A nullable column without a default changes only the catalog, so neither table is
rewritten. Step 1 reads the SQL and applies it on Postgres 17.

### Shared package

**`packages/shared/src/accounts.ts`**: `accountSchema` gains `archived: z.boolean()`.

**`packages/shared/src/categories.ts`**:

- `categorySchema` gains `archived: z.boolean()`: the row's own state. Whether a subcategory is
  archived in effect depends on its parent, which the web app has in the same list (D9).
- `mergeCategoryInputSchema`: `z.strictObject({ intoId: z.uuid('Choose a category') })`, and the
  type `MergeCategoryInput`.

The create and update schemas do not change: they still refuse an `archived` key (D7).

### API

As before, a statement's query lives in the file of its table, a subquery goes with its statement,
and every statement has `user_id = $user`.

**`apps/api/src/accounts.ts`**:

- `columns` selects `archived_at`, and `toAccount` turns it into `archived`.
- `archiveAccount(db, userId, id)`: `update accounts set archived_at = coalesce(archived_at, now())
  where id = $id and user_id = $user and <balance> = 0 returning …`, with the balance expression
  `balanceMinor` already uses. No row: a select of the account tells a missing one (`undefined`, so
  `404`) from one whose balance is not zero (`409 ACCOUNT_NOT_EMPTY`, "This account's balance is not
  zero. Transfer what is left to another account, or record how it was spent, then archive it.").
  Two tests guard the balance in the `where` (below), because a column the subquery reads from the
  wrong table would make every balance the opening balance.
- `restoreAccount(db, userId, id)`: `set archived_at = null`, `undefined` for no row.
- `updateAccount`: when the body has `openingBalanceMinor` or `openingDate`, the `where` gains D8's
  condition beside the opening-date guard. No row now has three causes, which the existing select
  tells apart in this order: no account (`404`), an archived account (`409 ACCOUNT_ARCHIVED`,
  "This account is archived. Restore it to change its opening balance or date."), an earlier record
  (`409 RECORDS_BEFORE_OPENING_DATE`).
- `accountsForRecord` also returns `archived`, for D5.

**`apps/api/src/categories.ts`**:

- `columns` selects `archived_at`, and `toCategory` turns it into `archived`.
- `archiveCategory` and `restoreCategory`, as for accounts, with no condition on the balance.
- `createCategory`: the insert-select's parent condition gains `archived_at is null`, so a
  subcategory cannot be added to an archived category; no row answers `404`, as for a missing parent.
- `categoryForRecord(db, userId, id)`: one select of the category with its parent (a left join on an
  `alias` of `categories`), answering `{ archived }`, true when it or its parent is archived, or
  `undefined`.
- `categoriesForMerge(db, userId, ids)`: the given categories with `kind`, `parentId` and archived in
  effect, for D10's checks.
- `deleteCategory` keeps its `409 CATEGORY_HAS_RECORDS` mapping, which now also covers a record added
  to the category during a merge (Risks).

**`apps/api/src/records.ts`**:

- `checkInput` refuses an archived account, on either side, with `409 ACCOUNT_ARCHIVED`, "This
  account is archived. Restore it to add records to it or change them.", after the missing-account
  check. For an expense, income or refund it then calls `categoryForRecord`: a missing category is
  `404 CATEGORY_NOT_FOUND` (the key still maps the same code, for races), and it returns whether the
  category is archived.
- `createRecord` refuses an archived category: `409 CATEGORY_ARCHIVED`, "This category is archived.
  Restore it in Settings to use it for new records."
- `touchesArchivedAccount`: `exists (select 1 from accounts a where a.user_id = records.user_id and
  a.id in (records.account_id, records.to_account_id) and a.archived_at is not null)`. It reads
  `accounts` inside a statement on `records`, so it is in this file.
- `replaceRecord`: the `update`'s `where` gains `not <touchesArchivedAccount>`, and, when the new
  category is archived, `category_id = $categoryId`: an archived category may stay, but not be
  chosen (D9). No row: a select of the record tells `404` (no record), `409 ACCOUNT_ARCHIVED` (it
  touches an archived account) and `409 CATEGORY_ARCHIVED` apart.
- `deleteRecord`: the same `where` condition and the same select. It throws `409
  ACCOUNT_ARCHIVED` and still returns whether a record was deleted.
- `moveCategoryRecords(tx, userId, fromId, intoId)`: `update records set category_id = $intoId where
  user_id = $user and category_id in (select id from categories where user_id = $user and (id =
  $fromId or parent_id = $fromId))`, answering the number moved. `category_kind` stays: the target
  has the same kind, and `records_category_fk` checks it again. It does not test
  `touchesArchivedAccount` (D5).

**`apps/api/src/category-merge.ts`**, new: `mergeCategory(db, userId, id, intoId)`. It calls both
files, so neither has to import the other (`records.ts` already imports `categoryForRecord`). Inside
`db.transaction`, using only `tx`:

1. `categoriesForMerge(tx, userId, [id, intoId])`.
2. No category `id`: `undefined` (`404 NOT_FOUND`). No `intoId`: `404 CATEGORY_NOT_FOUND`.
   Another kind, the category itself or one of its subcategories: `400 INVALID_INPUT`, "intoId:
   Choose a category of the same kind" or "intoId: Choose a category outside the one you are
   deleting". An archived target: `409 CATEGORY_ARCHIVED`.
3. `moveCategoryRecords(tx, …)`, then `deleteCategory(tx, …)`; its subcategories go by the cascade.

Every error is thrown out of the callback, never caught inside it, so the transaction rolls back on
both databases (CLAUDE.md). Outside the callback, `mergeCategory` maps `23503` on
`records_category_fk` to `404 CATEGORY_NOT_FOUND`, as `writeError` in `records.ts` does: the target
was deleted in another tab between step 1 and the update. `tx` is a `PgTransaction`, which extends `PgDatabase`; step 4 confirms
that it passes as a `DrizzleDb` without a cast.

**Routes.** Every one has `{ preHandler: app.requireSession }`, and `:id` is parsed with `z.uuid()`,
a malformed one answering `404`.

| Route | Success | Errors |
| --- | --- | --- |
| `POST /api/accounts/:id/archive` | `200` `accountSchema` | `401`, `403`, `404 NOT_FOUND`, `409 ACCOUNT_NOT_EMPTY` |
| `POST /api/accounts/:id/restore` | `200` `accountSchema` | `401`, `403`, `404 NOT_FOUND` |
| `POST /api/categories/:id/archive` | `200` `categorySchema` | `401`, `403`, `404 NOT_FOUND` |
| `POST /api/categories/:id/restore` | `200` `categorySchema` | `401`, `403`, `404 NOT_FOUND` |
| `POST /api/categories/:id/merge` | `204`, no body | `400`, `401`, `403`, `404 NOT_FOUND`, `404 CATEGORY_NOT_FOUND`, `409 CATEGORY_ARCHIVED`, `409 CATEGORY_HAS_RECORDS` |

Changed: `PATCH /api/accounts/:id` can answer `409 ACCOUNT_ARCHIVED`; `POST` and `PUT
/api/records…` can answer `409 ACCOUNT_ARCHIVED` and `409 CATEGORY_ARCHIVED`; `DELETE
/api/records/:id` can answer `409 ACCOUNT_ARCHIVED`, and its response schema gains `409`.

### Web app

**What is archived.** `account-groups.ts` gains `activeAccounts` and `archivedAccounts`.
`category-tree.ts` gains `isArchivedInEffect(category, categories)`, and `categoryTree` leaves out
categories archived in effect and adds an `archived` list: archived categories with their
subcategories, then archived subcategories of active categories, each with its parent.

**Files:**

| File | Change |
| --- | --- |
| `src/accounts.ts` | `archiveAccount(id)` and `restoreAccount(id)`, each taking `fetchImpl`, with `sendJson` and no body. Both invalidate `['accounts']` |
| `src/categories.ts` | `archiveCategory`, `restoreCategory`, and `mergeCategory(id, intoId)`. The first two invalidate `['categories']`; the merge invalidates `['categories']` and `['records']` |
| `src/account-errors.ts` | `ACCOUNT_NOT_EMPTY`, `ACCOUNT_ARCHIVED`. `ACCOUNT_HAS_RECORDS` now reads "This account has records, so it cannot be deleted. Archive it instead: it keeps its records and leaves the record form." `ACCOUNT_NAME_TAKEN` adds "An archived account may have it: rename that one, or restore it." (D3) |
| `src/category-errors.ts` | `CATEGORY_ARCHIVED`. `CATEGORY_HAS_RECORDS` leads into the move panel. `CATEGORY_NAME_TAKEN` gains D3's sentence |
| `src/record-errors.ts` | `ACCOUNT_ARCHIVED` and `CATEGORY_ARCHIVED`, on the account and category fields. Both join `isStaleChoice`, so the drawer refetches the accounts and categories after either (`RecordForm.tsx:593-596`): the archived one then leaves the select, and a record that became frozen turns read-only by itself |
| `src/AccountsPage.tsx` | The groups show active accounts. Below them, an "Archived accounts" card, a `<details>` closed by default with the count in its summary, rows sorted by name with their balances. The page selects the first active account, else the first archived one. With no active account, a card says "No active accounts" with Add account. The summary counts active accounts. The page holds the restore mutation |
| `src/AccountsPage.tsx`, details | For an archived account: "Archived. Its records are kept, and it is left out of the record form.", a Restore button in place of Transfer, and Edit account. Transfer needs the account active and a second active account |
| `src/AccountForm.tsx` | An archive zone above the delete zone, for an active account: "Archive account" (`btn`) with "Leaves the record form and the lists. Its records are kept." When the balance is not zero, the note "To archive this account, bring its balance to zero first: transfer what is left, or record how it was spent." in its place. After archiving, the drawer closes onto the account. For an archived account, Balance and "Balance on" are read-only with "Restore the account to change these." After `ACCOUNT_HAS_RECORDS`, the delete zone shows the new message and the same Archive button |
| `src/AccountsCard.tsx` | Active accounts only. With accounts that are all archived: "No active accounts." and All accounts |
| `src/record-form.ts` | `emptyRecordForm` chooses among active accounts, so a `record-account` that names an archived account falls back to the first active one. `categoryOptions(categories, kind, locale, keep?)` leaves out what is archived in effect, except `keep`, the record's own category, labelled "Transport › Car share (archived)". `isFrozen(record, accounts)` (D5) |
| `src/RecordForm.tsx` | The account selects list active accounts. A frozen record shows its facts read-only (`recordFacts` from `record-list.ts`), "This record is on ING Checking, which is archived. Restore the account to change or delete this record.", a link to the account, and Close; no Save or Delete. With accounts that are all archived: "Your accounts are all archived. Restore one, or add an account.", with links to both |
| `src/RecordsPage.tsx` | The Account filter lists active accounts, then an `<optgroup label="Archived">`. Rows and details show archived names as any other |
| `src/CategorySettings.tsx` | The active tree as now. Below it, an "Archived categories" `<details>`, closed by default: each archived category with its subcategories, then each archived subcategory as "Transport › Car share", each with Edit. A category's row lists only its active subcategories. "Empty", which offers the suggested set, now means no categories at all, not an empty active tree: with every category archived, the suggested names are taken (D3), the `409` would be swallowed as a double click (`CategorySettings.tsx:129`), and the button would do nothing. That case says "Your categories are all archived. Restore one, or add a category." above the Archived group |
| `src/CategoryForm.tsx` | An archive zone above the delete zone: "Archive category" (`btn`), or for an archived one "Restore category". A subcategory of an archived category shows "Transport is archived. Restore it to use this subcategory again." instead. No "Add subcategory" on an archived category. The drawer's list of subcategories (`CategoryForm.tsx:180-196`) shows the active ones first, then the archived ones labelled "(archived)", because it is the one place where both stand side by side. The move panel (below) after `CATEGORY_HAS_RECORDS` |
| `src/styles/app.css` | `.archived-card` and the row's muted style, from theme tokens only |

**The move panel** replaces the delete zone's message after `CATEGORY_HAS_RECORDS` (D10):

- "Food or its subcategories have records. Move every record of Food and its 2 subcategories to
  another category, then delete them, or archive Food to keep it out of the record form."
- A `<select>` labelled "Move the records to", with "Choose a category" first, then the same
  kind's active categories in tree order with parents ("Shopping › Home"), leaving out the category
  and its subcategories. With none to choose: "There is no other expense category to move them to."
- "Move records and delete" (`btn-danger`), enabled once a target is chosen, with "This cannot be
  undone." beside it. It is the confirmation: the person already answered the delete question once.
  "Archive instead" (`btn`) and Cancel.
- After the merge, the drawer closes onto Categories once both lists are refreshed. An error stays
  in the panel's alert region. After `404 CATEGORY_NOT_FOUND` or `409 CATEGORY_ARCHIVED` the
  categories are refetched, so the target that was refused leaves the list.

## Steps

Each step is one commit and leaves `pnpm test`, `pnpm typecheck` and `pnpm build` passing.

1. **Table and migration** (`feat(api): add archived_at to accounts and categories`). The two
   columns, `archivedAt` in `createCategory`'s insert-select (Data model), `pnpm db:generate`, and
   read `0006`: two `ADD COLUMN`s, nothing else. Apply it on
   Postgres 17 in a Compose project of its own, over a database with phase 1.5 data, and check
   that `\d accounts` and `\d categories` show the column and the rows are unchanged. Table tests
   in `accounts-table.test.ts` and `categories-table.test.ts`.
2. **`archived` in the lists** (`feat: report whether accounts and categories are archived`). The
   shared schemas, `columns` and `toAccount`, `toCategory` in the API, `archived: false` in the
   web app's test fixtures, which the required field makes the type check ask for, and in the API
   tests that compare whole rows (`accounts.test.ts:389`, `categories.test.ts:332`). Nothing can be
   archived yet.
3. **Archiving accounts** (`feat(api): archive and restore accounts`). The two routes, D8 in
   `updateAccount`, D5 in `records.ts`, and the tests below. Rerun the archive and the frozen
   record on Postgres 17 over node-postgres, where the balance comes back as text.
4. **Archiving categories and moving records** (`feat(api): archive categories and move their
   records`). The two routes, `categoryForRecord`, the parent condition, `CATEGORY_ARCHIVED`,
   `category-merge.ts` and the merge route, with the tests below. Run a merge on Postgres 17, then
   one with the rollback test's trigger, to see the transaction roll back there too.
5. **Archived accounts in the web app** (`feat(web): archive and restore accounts`). Everything in
   the table above about accounts and records.
6. **Archived categories and the move panel** (`feat(web): archive categories and move their
   records`).
7. **Docs** (`docs: describe archiving in the README and CLAUDE.md`).
   - **README.md:** the opening paragraph; what archiving does, the zero balance, frozen records,
     names that stay taken; that a category with records is deleted by moving them; the line saying
     accounts and categories with records cannot be deleted goes.
   - **CLAUDE.md:** the first paragraph; under Records, D5 (`touchesArchivedAccount` in
     `records.ts`) and D9; under Categories, archived in effect and the merge; that
     `category-merge.ts` holds the first transaction and why it is in its own file; the new codes.
8. **End-to-end check** (below), then `docs: record the phase 1.6 end-to-end check`.

## Tests

No Postgres server and no jsdom, as before.

**Table:** `archived_at` is null by default on both tables, takes a time, and takes null again.

**API, accounts** (`accounts.test.ts`, `app.inject()`):

- Archive and restore answer `401` signed out, and `403 INVALID_ORIGIN` without `Origin` and with
  another one.
- Archive at zero: `200`, `archived: true`; again, `200` and unchanged. Restore: `200`, `archived:
  false`; again, `200`.
- The balance in the `where`: an account opened at `0` with an income answers `409
  ACCOUNT_NOT_EMPTY` and stays active; an account opened at `5000` with an expense of `5000`
  archives. Either test fails if the balance read the wrong columns.
- Another user's account, a missing one and a malformed id answer `404`, and change nothing.
- `GET /api/accounts` still lists an archived account, and the totals include it.
- `PATCH` on an archived account: a new name, institution or type answers `200`; a new opening
  balance or date answers `409 ACCOUNT_ARCHIVED` and changes nothing; the form's whole body with
  the opening values unchanged answers `200`. A name held by an archived account answers `409
  ACCOUNT_NAME_TAKEN` (D3).
- An archived account with no records can be deleted; one with records answers `409
  ACCOUNT_HAS_RECORDS`.

**API, records** (`records.test.ts`):

- A new record on an archived account answers `409 ACCOUNT_ARCHIVED`, on either side of a transfer,
  and nothing is written.
- A record on an archived account, on either side: `PUT` and `DELETE` answer `409
  ACCOUNT_ARCHIVED` and change nothing. After a restore, both work.
- A `PUT` that moves a record from an active account onto an archived one answers `409`.
- A new record with an archived category, or a subcategory of one, answers `409
  CATEGORY_ARCHIVED`. A `PUT` that keeps the record's own archived category answers `200`; one that
  chooses another archived category answers `409 CATEGORY_ARCHIVED`.
- Another user's record still answers `404`, also when it is frozen.

**API, categories** (`categories.test.ts`):

- Archive and restore, as for accounts: `401`, `403`, `200`, `200` again, `404` for another user's.
- Archiving a category does not change its subcategories' rows; restoring it brings them back as
  they were, and a subcategory archived on its own stays archived.
- Adding a subcategory to an archived category answers `404`.
- Merge: records of the category and of its subcategories all move to the target, and the category
  and its subcategories are gone. The target may be a subcategory of another category. Records on
  an archived account move too (D5). A category without records merges as a plain delete. An
  archived source merges.
- Merge refused, each with nothing changed: a missing or another user's source (`404 NOT_FOUND`);
  a missing or another user's target (`404 CATEGORY_NOT_FOUND`); a target of the other kind, the
  category itself, one of its subcategories (`400 INVALID_INPUT`, on `intoId`); an archived target or
  a subcategory of one (`409 CATEGORY_ARCHIVED`); a body with another key, or none (`400`).
- Adding a subcategory still works after the new column, with `archived: false`.
- Rollback: with a trigger, created in the test's own database, that raises an exception on any
  delete from `categories`, the merge answers `500` and every record stays in its old category. This
  is the only test that the update and the delete are one transaction.

**Shared:** `accountSchema` and `categorySchema` need `archived`; `mergeCategoryInputSchema` is
strict and needs a uuid; the update schemas still refuse `archived`; both response schemas still
convert with `z.toJSONSchema`.

**Web** (Node, `renderToStaticMarkup` inside `MemoryRouter`):

- `activeAccounts`, `archivedAccounts`, `isArchivedInEffect` (own, by parent, neither), and
  `categoryTree`'s `archived` list with a parent and a lone subcategory.
- `emptyRecordForm` skips an archived `record-account`; `categoryOptions` leaves out what is
  archived in effect and keeps `keep`, labelled; `isFrozen` for either side of a transfer.
- Fetchers: each new method and path, `POST` with no `content-type`, the merge body.
- Error messages: each new code. `isStaleChoice` is true for `ACCOUNT_ARCHIVED` and
  `CATEGORY_ARCHIVED`.
- `AccountsView`: the archived card with its count and rows, closed; an archived account's details
  with Restore and without Transfer; the "No active accounts" card; the summary's count.
- The account drawer: Archive at zero, the note otherwise, read-only opening fields when archived,
  and Archive after `ACCOUNT_HAS_RECORDS`.
- `AccountsCardView`: archived accounts left out; all archived.
- `RecordFormView`: a frozen record read-only, with no Save or Delete; the all-archived state; no
  archived account in the selects.
- `RecordsView`: the Archived optgroup.
- `CategorySettingsView`: the archived group, closed, with both kinds of entry; active rows without
  archived subcategories; with every category archived, the all-archived message and no "Add
  suggested categories"; the suggested set still offered when there are no categories at all.
- The category drawer: Archive, Restore, the archived-parent note, no Add subcategory when archived,
  archived subcategories after the active ones and labelled, and the move panel's text, choices
  (same kind, active, not itself or its own) and disabled button.
- No `style=` in any of them.

## End-to-end check

Run in Docker (`docker compose up --build`) in a Compose project of its own, signed in as a user
with accounts, categories and records from phase 1.5.

1. `migrate` exits 0 with seven migrations recorded. `\d accounts` and `\d categories` show
   `archived_at`.
2. Edit an account with money in it: Archive is replaced by the note. Transfer the rest to another
   account; Archive is offered. Archive it: it leaves the groups, the dashboard card, the record
   form and the Transfer choices, and shows in the closed "Archived accounts" card at €0.00. The
   totals do not change.
3. The Records tab still shows its records with its name, and the account filter lists it under
   Archived. Its records open read-only, with the restore link and no Delete.
4. With curl, a `PUT` and a `DELETE` on one of its records answer `409 ACCOUNT_ARCHIVED`.
5. Add an account with the archived account's name: refused, and the message mentions archived
   accounts. Rename the archived account: saved, while its opening fields stay read-only. Now the
   name can be used.
6. Restore it from its details card: it is back everywhere, its records can be edited. Archive it
   again.
7. Delete an account with records: the message offers Archive, and Archive works from there.
8. Archive Transport in Settings: Transport and its subcategories leave the record form, and
   Transport shows under "Archived categories" with them. Edit a record that uses Transport › Car
   share: the category is kept, marked archived, and saves. A new record cannot choose it. The
   archived Transport offers no Add subcategory. Restore it.
9. Archive Transport › Car share alone: it shows as "Transport › Car share" under Archived, and
   Transport and its other subcategories stay usable.
10. Delete Food, which has records: the move panel lists only active expense categories other than
    Food and its subcategories. Move to Shopping › Home: the Records tab shows them there, and Food
    and its subcategories are gone. Do it once with a record on an archived account.
11. With a second user's cookie and `Origin`: archive, restore and merge on the first user's ids
    answer `404`, and a merge into the first user's category answers `404 CATEGORY_NOT_FOUND`.
    Without `Origin`, each answers `403`.
12. No Content-Security-Policy violations, in light and dark. Nothing new is red except the move
    panel's delete button.
13. At 375 px: no horizontal scroll on Accounts and Settings, with both archived groups open.
14. In `psql`: `archived_at` set and cleared as above; no record points at a deleted category.
15. `docker compose logs api` has no names, descriptions or amounts.

In development, repeat 2, 6, 8 and 10 on port 5173, where `StrictMode` runs effects twice.

### Result of the check

Run on 2026-12-15, after steps 1 to 7, in a Compose project of its own (`-p extracker-e2e16`, its
own env file, port 18086, sign-up open), so the `extracker` volume and `.env` were not used. The
project was first built from the phase 1.5 merge (`666618c`), and two users were given four
accounts, the suggested categories and nine records each through its API. It was then rebuilt from
this branch over the same volume, so `migrate` met real phase 1.5 data. The browser was headless
Chrome, driven over the DevTools protocol by scripts that are not in the repository.

| Item | Result |
| --- | --- |
| 1 | `migrate` exited 0 and seven migrations are recorded. `\d accounts` and `\d categories` show `archived_at`. Every row of `accounts`, `categories` and `records`, `updated_at` included, read the same before and after, and `archived_at` was null on all of them. Step 1 had also applied `0006` over phase 1.5 data on a scratch Postgres 17 |
| 2 | Passed. At €51.50 the drawer had the note; after a transfer of the rest, Archive. Archiving closed the drawer onto the account, which left the groups, the dashboard card, the record form and both transfer selects, and showed in the closed card at €0.00 with "1 account". The totals did not change, and the summary went from 4 accounts to 3 |
| 3 | Passed. Its records show its name, the filter lists it under Archived, and an expense on it and a transfer into it open read-only with "Go to Old wallet" and no form or Delete |
| 4 | Passed with curl: `PUT` and `DELETE` answered `409 ACCOUNT_ARCHIVED` |
| 5 | Passed. Adding "Old wallet" was refused with the archived-account sentence on the name field. The archived account's balance and date were read-only with the note; renaming it to "Old wallet 2025" saved, and "Old wallet" could then be added (and was deleted again) |
| 6 | Passed. Restore brought it back to the groups, Transfer and the record form, and one of its records was edited. It was archived again from item 7 |
| 7 | Passed. Delete answered with "Archive it instead" and the Archive button in the delete zone, which archived it |
| 8 | Passed. Transport and its subcategories left the list and the record form and showed, closed, under Archived categories. The Greenwheels record showed "Transport › Car share (archived)" selected and saved with it. The archived Transport had Restore and no Add subcategory, and Restore brought it back |
| 9 | Passed. Archiving Car share went back to Transport's drawer, which listed it last as "Car share (archived)"; Settings showed "Transport › Car share" under Archived, Transport's row and the record form kept its other subcategory |
| 10 | Passed. The panel named Food and its subcategories and listed active expense categories only: no Food, no subcategory of it, no archived Car share, no income. The button stayed disabled until Shopping › Home was chosen. The four records moved, one of them on the archived account, and Food and its subcategories were gone |
| 11 | Passed with curl: the second user's archive and restore on the first user's account and category answered `404`, a merge of the first user's category `404 NOT_FOUND`, and a merge into the first user's category `404 CATEGORY_NOT_FOUND`. Without `Origin`, archive, restore and merge answered `403`. Nothing of the first user's changed |
| 12 | No Content-Security-Policy messages in light or dark. Reading the computed colors of every element on the Accounts tab, a read-only record, Categories, a category drawer and the move panel, the only red ones were the delete buttons: "Delete category" as before and the new "Move records and delete". The console's only errors were the five `409`s the script asked for |
| 13 | No horizontal scroll at 375 px on Accounts, an archived account's page and Categories, with the archived groups open |
| 14 | `archived_at` was set on the archived account and on Car share, and null again on Transport after its restore. No record points at a missing category or at another user's |
| 15 | 884 lines in `docker compose logs api`, 5 of them merges and 12 archives, and none of the names, descriptions, email addresses or amounts that were typed (the only "5150" was in two timestamps) |

On the dev server (Vite on port 5173 with `StrictMode`, the API from source on Postgres 17), the same
browser script passed items 2, 3 and 5 to 10 for a newly seeded user, without the visual items.
The only other console error there was a `404` for `/favicon.ico`, which the dev server does not
serve.

Nothing in the app needed a change. Three things in the scripts are worth knowing: `innerText` of a
closed `<details>` leaves out what is inside, so a script must read `textContent`; the account
details card also lists its records, whose "Transfer" kind is not the Transfer button; and a value
returned from the page by value cannot be a DOM node.

**Not verified:** any browser other than Chrome, a real phone (375 px was an emulated viewport), a
screen reader, and the person's own `.env` and data.

## Risks

- **A record can still reach an archived account in a race.** `checkInput` reads the accounts, then
  the insert runs. An archive between the two leaves a record on an archived account, whose balance
  is then not zero. The archived card shows the balance; restoring, fixing and archiving again
  clears it. The same kind of race as phase 1.5's opening date, for one person's two tabs.
- **Correcting an old record of a closed account takes three steps** (D5): restore, edit, archive.
  If it turns out to be common, D5 can allow the category and description to change, which the
  project owner considered (question 5).
- **A name stays taken while archived** (D3). Someone who opens a second account at the same bank
  renames the old one first; the message says so.
- **The first transaction** (D10). Inside it only `tx` is used, and nothing is caught there;
  PGlite hangs on a query on `db` and throws on a caught error. A record added to the category
  between the move and the delete makes the delete fail: the transaction rolls back and the panel
  shows `409 CATEGORY_HAS_RECORDS`; trying again moves it too. A target deleted between the check
  and the move fails the record key, which answers `404 CATEGORY_NOT_FOUND`, and the panel's list
  refreshes.
- **Archived rows come with every list** (D11). Someone with years of closed accounts and old
  categories loads them all. These lists are short; if they grow, an `?archived=` parameter can come.
- **For later phases.**
  - **Splits:** a merge also moves `record_splits` lines, and frozen records (D5) freeze their
    splits.
  - **Reconcile:** not offered on an archived account; restoring it first.
  - **Budgets and Analytics:** an archived category keeps its past figures in reports, and gets no
    new budget.
  - **CSV export:** archived accounts and categories are exported like the others.
