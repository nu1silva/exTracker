# Phase 1.5: Records

- **Status:** Built and merged (PR #20, 2026-12-15). Reviewed with `/review-plan` twice and revised each time. The five questions were settled by the project owner on 2026-12-15. D21 came from the second review, and the project owner has not confirmed it
- **Date:** 2026-12-15
- **Branch:** `feature/records`

## Goal

A signed-in person can write down what happens to their money: an expense, an income, a refund,
or a transfer between two of their accounts, also between currencies. Each record has a date, an
account, an amount and, except for transfers, a category. An "Add record" button in the header
opens the form on every page. A new Records tab lists one month at a time, grouped by day, with
filters. Account balances now include the records. The Accounts tab shows the selected account's
records, and the dashboard shows the latest ones. Nobody can see or change another person's
records.

This is the phase the earlier ones were built for. Phase 1.2 kept the opening balance on the
account so that records could start the next day (its D4). Phase 1.4 built categories so that
records could refer to them without a migration that rewrites `categories`. `records` is the third
table a user owns, and it follows the same rules: the owner in the same statement, `404` for
another person's row, keys that tie a row to its owner in the table as well as in the API.

## Questions for the project owner

Asked on 2026-12-15, one at a time; the last two came out of the plan's review. All but the second
were answered as the draft recommended. No open questions are left.

1. **What does this phase leave out?** Phase 1.2's D11 said archiving accounts "comes with the
   Records phase", and the designs show splits, reconciling, charts and CSV export. All of them
   in one phase would make it far larger than any phase so far. **Recommended:** build records
   with one category each, and leave splits, archiving (accounts and categories), refund links,
   Reconcile, the charts and CSV export to a phase 1.6. The table is laid out so that splits and
   archiving add to it without rewriting it (D3). Until then, an account or category that has
   records cannot be deleted (D12).
   **Settled on 2026-12-15:** as recommended. Splits and archiving both wait for phase 1.6.
2. **What happens to a record dated on or before an account's opening date?** Phase 1.2's D4 made
   the opening balance the balance at the end of `opening_date`. The draft recommended keeping
   such a record without counting it, because the opening balance already includes it. The other
   answers were to refuse it, or to count it, which changes what every opening balance means.
   **Settled on 2026-12-15: refuse it.** A record's date is after its account's opening date, and
   to enter older records the person first moves the opening date, and the opening balance with
   it, back to an earlier day (D2).
3. **A record on the opening date itself is refused too, and the account form offers today as the
   opening date. How does someone who adds an account today record today's spending?** The draft
   recommended defaulting the opening date to yesterday. The other answers were to make the opening
   balance the balance at the start of its day, or to leave today as the default and let the error
   explain. **Settled on 2026-12-15:** as recommended (D19).
4. **Are the two departures from the record designs acceptable for this phase?** A `<select>` of
   categories that writes each subcategory with its parent, instead of chips of the most used ones;
   and Previous and Next month on the Records tab, instead of the Period menu. **Settled on
   2026-12-15:** keep both (D16, D18). Chips sorted by use, and the Period menu, come later.
5. **Which account does the record form choose?** The draft remembered the last account used on
   the device, in `localStorage`. **Settled on 2026-12-15:** the page's account, else the first by
   name, with nothing stored (D20). Remembering can come later if choosing gets tedious.

## Scope

**In:**

- A `records` table, owned by one user: kind, date, optional description, account, amount, and a
  category (expense, income, refund) or a second account and the amount received (transfer).
- Routes under `/api/records`: a period's list, one record, create, replace and delete.
- Shared Zod schemas for records, and a shared date schema that accounts and records both use.
- Account balances that include records.
- A record's date is after its accounts' opening dates, and an opening date cannot move past a
  record. The account form offers yesterday as the opening date.
- A record's date is at most a year after today (D21).
- `409` instead of a delete when an account or a category has records.
- An "Add record" button in the header and the record form, a `<dialog>` drawer over any page.
- A Records tab: one month at a time, filters for account and kind, a search box, records grouped
  by day with each day's totals, and the selected record's details.
- On the Accounts tab: a Transfer button, the selected account's records this month, and a link to
  them in Records.
- On the dashboard: a Latest records card for the last 30 days.
- Deleting a user deletes their records.

**Out, left for phase 1.6 or later** (question 1):

- Splitting one record across categories ("Split across categories", "Left to assign").
- Refund links: "Refund of …" on a refund, and the "Add refund" button that fills one in.
- Archiving accounts and categories, and "move records and delete" for a category in use.
- Reconcile, "Bank check", a running balance in the account's list, and the balance charts.
- Export CSV, and periods other than a calendar month (the design's "16 to 25 Nov", "This year",
  "Custom range").
- The dashboard's In and Out figures, "Where it went", Analytics and Budgets.
- Exchange rates, and the form's "ECB rate" line (phase 1.2's D2). The form shows the person's own
  rate from the two amounts they typed.
- Recurring records, attachments, payees, tags and notes.
- Choosing categories with chips of the most used ones (D16), and remembering the last account used
  in the form (D20).

## Decisions

D1, D2, D16, D18, D19 and D20 are the project owner's decisions (questions 1 to 5). The others are
proposals; change them here before building. Claims marked "checked" were run on PGlite 0.5.16
(Postgres 18.6) and on a throwaway `postgres:17` container (17.12), with a scratch script that built
the planned tables by hand and was not committed. drizzle-kit's output for them was not checked;
step 2 does that.

| # | Decision | Why |
| --- | --- | --- |
| D1 | Records with one category each. Splits, archiving, refund links, Reconcile, charts and CSV export wait for phase 1.6 (question 1) | Chosen by the project owner, who in phase 1.2 had planned archiving for this phase. Each of those is a feature of its own with its own screens and rules. Records alone touch every tab that exists. The table leaves room for each of them (D3, and "Data model"), so phase 1.6 adds to it. |
| D2 | A record's date is after its account's opening date, and for a transfer after both accounts' (question 2). Otherwise the write answers `409 BEFORE_OPENING_DATE`. An account's opening date cannot move to or past the date of one of its records: `PATCH /api/accounts/:id` answers `409 RECORDS_BEFORE_OPENING_DATE`. Moving it earlier is always allowed. To enter older records, the person first moves the opening date back to an earlier day and sets the opening balance to that day's balance | Chosen by the project owner. Phase 1.2's D4 made the opening balance the balance at the end of `opening_date`, so money that moved on or before that day is already in it; a record there would count twice or need a rule to leave it out. With the rule, every record counts and the opening balance keeps its meaning. It is the API's rule, not the table's, because a `CHECK` cannot see another table: the record write reads its accounts first (with D7's read), and the account update checks for earlier records in the same statement. The web form checks it before sending, from the accounts it has. Moving the date earlier without the balance would count the records then added between the two dates twice, so every message that suggests moving the date names the balance too, and the account drawer reminds people when the date moves earlier. |
| D3 | One row per record, transfers included, in one table. Not the earlier draft's `transactions`, `legs` and `category_lines` | With one row, every rule except splits is a `CHECK` or a key on that row, so the database holds them, not only the API. A transfer cannot be half written. Each write is one insert, update or delete, after at most one read of the accounts (D2, D7), so no route needs a transaction and PGlite's one-connection trap (use only `tx`) cannot happen. The read leaves one race, accepted in Risks. A balance is one sum over one table. Splits later become a `record_splits` table, and a split record has no `category_id`: a `CHECK` change, not a rewrite. Reports then read `coalesce(split.category_id, record.category_id)` through one left join. |
| D4 | Kinds are `expense`, `income`, `transfer` and `refund`. Text with a `CHECK`, as phase 1.2's D9 | These are the four the record form offers. A refund is money back into an expense category; it lowers that category's spending. A later kind is a `CHECK` change in one statement. A reconciling adjustment, which can go either way, also needs a direction column, because amounts are positive (D5). |
| D5 | Amounts are stored and sent as positive minor units, from 1 to `MAX_AMOUNT_MINOR`; the kind gives the direction. For a transfer, `amount_minor` is what left the first account, in its currency, and `to_amount_minor` what reached the second, in its currency | One positive number reads the same in the form, the request, the row and the response, so a response can be sent back as a body. The sign is added for display: `−€34.25` for an expense, `+€19.95` for a refund. A zero amount means nothing happened, so it is refused. |
| D6 | A record does not store a currency. Its amounts are in its accounts' currencies, which never change (phase 1.2's D7) | A copy of the currency could disagree with the account. The account is always loaded with the record anyway. |
| D7 | A transfer between two accounts in one currency arrives as sent: `toAmountMinor` may be left out, and if it is sent it must equal `amountMinor`. Between currencies it is required. Before every record write, the API reads the record's account or accounts, filtered by owner: their currencies for this rule and their opening dates for D2 | The `CHECK`s cannot see the accounts (D6). Reading first is safe for the currency, which never changes, and the write's own keys check the owner again: if an account is deleted in between, the key fails and the answer is `404`. An opening date can change in between; see Risks. Fees on the way are an expense of their own. |
| D8 | Keys tie a record to its owner's rows: `(user_id, account_id)` and `(user_id, to_account_id)` reference a new unique `(user_id, id)` on `accounts`, and `(user_id, category_kind, category_id)` references the existing unique `(user_id, kind, id)` on `categories`. `category_kind` is `expense` for expenses and refunds, `income` for income, and null for transfers, which `records_shape_check` holds | Checked on both databases: another user's account or category fails with `23503` and the key's name, and so does an income category on an expense, so the kind rule is the table's too. Phase 1.4's D11 used the same shape for subcategories. `categories` needs no change. Adding a unique constraint to `accounts` builds an index and does not rewrite the table. |
| D9 | The keys from records are `ON DELETE NO ACTION`. Deleting an account or a category that has records answers `409 ACCOUNT_HAS_RECORDS` or `409 CATEGORY_HAS_RECORDS`. Deleting a parent whose subcategory has records answers the same. `records.user_id` cascades from `users` | Phase 1.4's D12: `RESTRICT` reports `23001` on PGlite and `23503` on Postgres 17. Checked with `NO ACTION` on both: each of the four deletes fails with `23503` and the key's name (`records_account_fk`, `records_to_account_fk`, `records_category_fk`, the last also through the parent's cascade), and deleting a user removes their records, accounts and categories in one statement. |
| D10 | A record may use any of the person's categories of the right kind: a subcategory (Food › Groceries) or a top-level category, whether or not it has subcategories (Credit card bill, or Food) | A category without subcategories, such as the card bill, must be usable. If only categories without subcategories could be used, adding a subcategory to one that has records would make those records wrong. Reports roll subcategories up into their parent, and show "Food" spending that is in no subcategory as its own row. The earlier draft allowed both levels. |
| D11 | The date is a calendar date (`date`, sent as `YYYY-MM-DD`), with no time. The form offers today, from the browser's clock. Any date after the opening dates (D2) is accepted, also in the future, up to a year after today (D21) | As `opening_date` in phase 1.2. A record dated tomorrow, such as rent paid in advance, counts in the balance like any other (see Risks). |
| D12 | An account or category that has records cannot be deleted in this phase. The drawers say why, and what to do: delete or change the records first | Archiving and moving records come in phase 1.6 (D1). A delete that took records with it would change past balances and reports without a word. |
| D13 | `balanceMinor` is the opening balance, plus each record of the account (minus for an expense or a transfer out, plus for an income, a refund or a transfer in). The sums keep `date > opening_date` | D2 means every record is after the opening date, so the condition changes nothing in normal use. It stays so that a record that slips past D2 in a race (Risks) cannot count twice. Checked on both databases with a sample month: the expression gives the expected figure, and leaves out a record dated before the opening date. `sum()` over `bigint` returns `numeric`, which both drivers return as text (checked), so it needs `.mapWith(Number)`, and the direct `listAccounts` test fails without it on PGlite too. |
| D14 | Routes: `GET /api/records?from=…&to=…`, `GET /api/records/:id`, `POST /api/records`, `PUT /api/records/:id` and `DELETE /api/records/:id`. Another person's record, a missing one and a malformed id all answer `404` | `PUT`, not `PATCH`: an edit can change the kind, and then the category or the second account must change too, so the form always sends the whole record. One shape for create and replace. A period's list serves the Records tab, the account's list and the dashboard. `GET /:id` lets the drawer open a record by its address alone, and the Records tab find a record outside the month it shows. |
| D15 | The record form is the `<dialog>` drawer of phase 1.2's D16, opened by a search parameter on the current page: `?record=new` (with `record-kind` and `record-account` to fill it in) and `?record=<id>` to edit. Its parameters all start with `record`, so they never meet a page's own (`month`, `account`, `kind`) | The design opens the form over whatever page the person is on, from the header. A path such as `/records/new` would replace the page behind it. With the parameter, Back closes the drawer and the page stays. One component in the signed-in layout serves every page. |
| D16 | The form picks a category from a `<select>` that lists the kind's categories in tree order, each subcategory with its parent: "Food", "Food › Groceries", "Food › Restaurants" | The design's chips show five subcategories by name alone, chosen by how often they are used, which needs data this phase does not have. Phase 1.4 requires a subcategory to be shown with its parent, and a closed `<select>` shows only the chosen option's text, so the text carries the parent. A native select works with a keyboard, a screen reader and a phone's picker. Chips of the most used categories can come once there are records to count. Kept by the project owner (question 4). |
| D17 | The `MoneyRecord` type, not `Record`. Shared names are `RECORD_KINDS`, `moneyRecordSchema`, `recordInputSchema` and so on | `Record` is TypeScript's built-in `Record<K, V>`, which the web app already uses (`COLOR_LABELS` in `category-tree.ts`). Importing a shared `Record` would hide it in that file. "Money record" matches "money account". |
| D18 | The Records tab shows one calendar month, chosen with Previous and Next. Account and kind filters and the month are in the address; the search text is not | Records are many, and a month is the unit the designs use everywhere. The address keeps the filters across Back and in links from the Accounts tab. The search box filters the loaded month in the browser, so what people type about their spending never reaches a server or a log. Kept by the project owner (question 4). |
| D19 | The account form's "Balance on" defaults to yesterday, with the hint "The balance at the end of this day, as your bank shows it. Records start the day after." (question 3) | Chosen by the project owner. With D2, a record on the opening date is refused, so an account opened today could take no records until tomorrow. The opening balance still means the end of the day. For accounts that already open today, the record form's error names the account and its date and links to Edit account. |
| D20 | The record form's account is the one in `record-account` (the Accounts tab's selected account, or the account a transfer starts from), else the first of the person's accounts by name. Nothing is stored on the device (question 5) | Chosen by the project owner. Less to build and test, and no `localStorage` key beside the theme's. If choosing the account gets tedious, remembering the last one used can come later. |
| D21 | A record's date is at most one year after today. A later date answers `400 INVALID_INPUT`, "date: Choose a date within a year from today". The form's date field has the same limit as its `max` | Records are read one month at a time (D18), and a record in the future counts in the balance (D11). A typo in the year (2062 for 2026) would lower the balance with a record nobody could find. A year ahead still allows rent and yearly bills paid in advance. `latestRecordDate(today)` in `packages/shared/src/dates.ts` is the one place that has the rule: the form gives it the browser's date, and the API gives it tomorrow's UTC date, so a person whose day has begun in a time zone ahead of UTC is not refused. The shared schema cannot see the clock, so the route checks it, as it checks D2. A proposal: the project owner has not decided it. |

## Design

### What the designs ask of a record

| Where | What it shows | What it needs |
| --- | --- | --- |
| `parts/record-form.js` | Kinds Expense, Income, Transfer and Refund; Amount, "Amount sent" for a transfer; category chips by kind; From, To and "Amount received in USD" for a transfer; Account; Date (today); Description (optional); "Save expense" | Kind, amount, category, account, second account and amount received, date, description |
| `records.html` | Period, Account, Search and kind filters; a summary ("16 records. In €3,280.00, out €428.31. Transfers are not counted."); days with "In …, Out …"; rows with swatch, description, category, account and signed amount; details with kind, amount, Date, Account or From, To, Received, Your rate, Category, Edit, Delete | A period's records; account and category names and colors; the two amounts of a transfer |
| `accounts.html` | Transfer button; the account's records this month with date, description, category and amount; "Open in Records" | Records filtered by account, on either side of a transfer |
| `dashboard.html` | Latest records with swatch, description, category, account and amount; "All records" | The most recent records |

What the designs show and this phase leaves out is listed under Scope.

### Data model

`apps/api/src/db/records-schema.ts`, exported from `schema.ts`:

| Column | Type | Notes |
| --- | --- | --- |
| `id` | `uuid`, primary key, `default gen_random_uuid()` | As `accounts`. Not `uuidv7()`, which Postgres 17 lacks |
| `user_id` | `uuid`, not null, references `users(id)` `on delete cascade` | Deleting a user deletes their records |
| `kind` | `text`, not null | D4 |
| `date` | `date`, not null | Drizzle `date(…, { mode: 'string' })`, as `opening_date` (D11) |
| `description` | `text`, null | Trimmed, at most 200 characters, no NUL; empty becomes null |
| `account_id` | `uuid`, not null | The account the money left (expense, transfer) or reached (income, refund) |
| `amount_minor` | `bigint`, not null | `{ mode: 'number' }`. D5 |
| `category_id` | `uuid`, null | Null exactly for transfers |
| `category_kind` | `text`, null | `expense` for expense and refund, `income` for income, null for transfer (D8) |
| `to_account_id` | `uuid`, null | Set exactly for transfers |
| `to_amount_minor` | `bigint`, null | `{ mode: 'number' }`. Set exactly for transfers (D7) |
| `created_at`, `updated_at` | `timestamptz`, not null, default `now()` | `updated_at` with `$onUpdate`, as `accounts`. `created_at` orders records within a day |

Constraints, all named, so the API can map errors by name:

- `records_kind_check`: `kind in ('expense', 'income', 'transfer', 'refund')`. Written out, with a
  test that keeps it equal to `RECORD_KINDS`, as for accounts and categories.
- `records_amount_check`: `amount_minor` between 1 and 9999999999999, and `to_amount_minor` null or
  in the same range. The number is `MAX_AMOUNT_MINOR`, written out for the same reason, with a test.
- `records_shape_check`: for a transfer, no category and no category kind, a second account that is
  not the first, and an amount received; for the other kinds, a category, no second account, no
  amount received, and `category_kind` not null and equal to
  `case when kind = 'income' then 'income' else 'expense' end`. The null test is written out: a
  null `category_kind` makes the comparison null, which a `CHECK` lets through, and a key is not
  checked while one of its columns is null, so a record could then name another user's category.
  Checked on both databases: a transfer to the same account, a transfer with a category, an
  expense that claims an income category kind, and an expense with a category and no category kind
  each fail it.
- `records_account_fk`: `(user_id, account_id)` references `accounts (user_id, id)`, no action.
- `records_to_account_fk`: `(user_id, to_account_id)` references `accounts (user_id, id)`, no
  action. When `to_account_id` is null the key is not checked.
- `records_category_fk`: `(user_id, category_kind, category_id)` references
  `categories (user_id, kind, id)`, no action. Not checked for a transfer, whose columns are null.

That a record's date is after its accounts' opening dates is the API's rule (D2): a `CHECK` cannot
see another table.

Indexes:

- `records_user_date_idx` on `(user_id, date)`: the period's list.
- `records_account_date_idx` on `(account_id, date)`: balances, and the key check when an account is
  deleted.
- `records_to_account_date_idx` on `(to_account_id, date) where to_account_id is not null`: the same
  for the receiving side.
- `records_category_idx` on `(category_id) where category_id is not null`: the key check when a
  category is deleted.

**`accounts-schema.ts`** gains `unique('accounts_user_id_key').on(table.userId, table.id)`, the
target of the two account keys, with a comment that records point at it.

`pnpm db:generate` makes migration `0005`. It adds a table and a constraint and drops nothing, so
drizzle-kit should ask no rename question. Step 2 reads the SQL: the `ALTER TABLE "accounts" ADD
CONSTRAINT "accounts_user_id_key" UNIQUE("user_id","id")`, the table with its three `CHECK`s, the
four foreign keys (three of them composite), and the indexes, two with their `WHERE`. It found that
drizzle-kit writes the `accounts` statement last, after the keys that need it, and the migration
then fails with `42830` (no unique constraint matches the referenced columns). Step 2 moved that
statement to the top by hand, which is allowed because no database had applied the file yet.

What later phases add without rewriting this table: `record_splits` and a changed
`records_shape_check` (splits), `refund_of` (a nullable column), `status` or a reconciliation key
(a nullable column), an adjustment kind and a nullable `direction` (a `CHECK` change and a column), and `archived_at` on `accounts` and
`categories`.

### Shared package

**`packages/shared/src/dates.ts`**, exported: `isoDateInputSchema`, the `YYYY-MM-DD` date from year
1 on, moved out of `accounts.ts` (where it is `openingDateInputSchema`, not exported) so records
use the same rule. It also exports `latestRecordDate(today)` (D21): the same day one year later,
with 29 February becoming 28 February.

**`packages/shared/src/accounts.ts`**: `positiveAmountMinorSchema`, `z.int()` from 1 to
`MAX_AMOUNT_MINOR` ("Enter an amount above zero"), next to `amountMinorSchema`.

**`packages/shared/src/records.ts`**, exported from `index.ts`:

- `RECORD_KINDS` and `recordKindSchema`.
- `DESCRIPTION_MAX_LENGTH` (200) and `descriptionSchema`: trimmed, at most 200, no NUL, nullable,
  empty becomes `null` (as `institutionSchema`).
- `recordInputSchema`: `z.discriminatedUnion('kind', …)` of strict objects, the body of `POST` and
  `PUT`:
  - `expense`, `income` and `refund`:
    `{ kind, date, accountId, amountMinor, categoryId, description? }`;
  - `transfer`: `{ kind, date, accountId, toAccountId, amountMinor, toAmountMinor?, description? }`,
    refined so the two accounts differ ("Choose two different accounts", on `toAccountId`).
  - Strict objects refuse `userId`, and a `categoryId` on a transfer.
- `recordsQuerySchema`: `{ from, to }`, both `isoDateInputSchema`, `to` not before `from`, and at
  most 366 days apart, so one request reads at most a year.
- `moneyRecordSchema` (D17), from plain pieces: `{ id, kind, date, description (nullable),
  accountId, amountMinor, categoryId (nullable), toAccountId (nullable), toAmountMinor (nullable) }`.
  Flat, not a union, so `z.toJSONSchema` gives a plain object.
- `recordsResponseSchema`: `{ records: MoneyRecord[] }`. An object, so fields can be added later.
- The inferred types: `RecordKind`, `RecordInput`, `RecordsQuery`, `MoneyRecord`, `RecordsResponse`.

### API

A query lives in the file of the table its statement selects from, inserts into, updates or deletes
from, as CLAUDE.md asks for `accounts`. A subquery belongs to its statement: the balance sums and
the `updateAccount` check read `records` inside a statement on `accounts`, so they stay in
`accounts.ts`.

**`apps/api/src/records.ts`**: every statement on `records`, each with `user_id = $user` in it.

- `listRecords(db, userId, { from, to })`: the response's columns, `date between from and to`,
  ordered by `date desc, created_at desc, id desc`. No text is sorted, so `ORDER BY` gives the same
  order on PGlite and Postgres.
- `getRecord(db, userId, id)`.
- `createRecord(db, userId, input)` and `replaceRecord(db, userId, id, input)`. Both build the row
  with `rowFromInput`, which sets `category_kind` from the kind and nulls the columns the kind does
  not use, so a replace that changes the kind clears the old ones. Both first refuse a date after
  `latestRecordDate` of tomorrow's UTC date (D21): `400 INVALID_INPUT`, "date: Choose a date within
  a year from today", which needs no read. They then call `accountsForRecord(db, userId, ids)` from
  `accounts.ts` and check:
  - a missing account is `404 ACCOUNT_NOT_FOUND`;
  - a date on or before an account's opening date is `409 BEFORE_OPENING_DATE`, "date: The
    account's opening balance is from after this date. Choose a later date, or move the account's
    opening date and opening balance back to an earlier day." (D2);
  - for a transfer, the D7 rule: `400 INVALID_INPUT`, "toAmountMinor: Enter the amount received" or
    "toAmountMinor: A transfer in one currency arrives as sent".

  Then one `insert … returning` or one `update … where id and user_id returning`.
- `deleteRecord(db, userId, id)`: `delete … returning id`.
- Errors, read from `cause.code` and `cause.constraint`, never `instanceof`:
  - `23503` on `records_account_fk` or `records_to_account_fk` during a write: `404
    ACCOUNT_NOT_FOUND`, "Account not found";
  - `23503` on `records_category_fk` during a write: `404 CATEGORY_NOT_FOUND`, "Category not found,
    or not for this kind of record";
  - anything else stays a `500`. `records_shape_check` and `records_amount_check` can only fail if
    the schema and the table disagree, which is a bug.

**`apps/api/src/record-routes.ts`**: a Fastify plugin like `account-routes.ts`, registered in
`buildApp` with `db`. Every route has `{ preHandler: app.requireSession }`.

| Route | Success | Errors |
| --- | --- | --- |
| `GET /api/records?from&to` | `200` `recordsResponseSchema` | `400 INVALID_INPUT`, `401` |
| `GET /api/records/:id` | `200` `moneyRecordSchema` | `401`, `404 NOT_FOUND` |
| `POST /api/records` | `201` `moneyRecordSchema` | `400`, `401`, `403 INVALID_ORIGIN`, `404 ACCOUNT_NOT_FOUND`, `404 CATEGORY_NOT_FOUND`, `409 BEFORE_OPENING_DATE` |
| `PUT /api/records/:id` | `200` `moneyRecordSchema` | `400`, `401`, `403`, `404 NOT_FOUND`, `404 ACCOUNT_NOT_FOUND`, `404 CATEGORY_NOT_FOUND`, `409 BEFORE_OPENING_DATE` |
| `DELETE /api/records/:id` | `204`, no body | `401`, `403`, `404 NOT_FOUND` |

- `:id` is parsed with `z.uuid()`; a malformed one answers `404` before any query, as for accounts.
- The query string is parsed with `parseBody(recordsQuerySchema, request.query)`, so a bad one is
  `400 INVALID_INPUT` with the field's name, as a bad body is.
- Errors are logged as `{ err }`. `cleanError` drops `params` and `detail`, which hold the
  description and the amounts. The Postgres messages for these keys and `CHECK`s name the
  constraint and no value (checked).

**`apps/api/src/accounts.ts`**:

- `accountsForRecord(db, userId, ids)`: one select of the given accounts' `id`, `currency` and
  `opening_date`, filtered by owner. A missing id is simply absent from the answer.
- `balanceMinor` becomes D13's expression, two correlated sums over `records` with
  `r.date > accounts.opening_date`, still with `.mapWith(Number)`. The comment that says the Records
  phase changes it goes.
- `deleteAccount` maps `23503` on `records_account_fk` or `records_to_account_fk` to `409
  ACCOUNT_HAS_RECORDS`, "This account has records. Delete them first."
- `updateAccount`, when the body has `openingDate`, adds `and not exists (select 1 from records r
  where (r.account_id = accounts.id or r.to_account_id = accounts.id) and r.date <= $openingDate)`
  to its `where` (D2). No row then means a missing account or an earlier record, so it selects the
  account to tell them apart: `404 NOT_FOUND`, or `409 RECORDS_BEFORE_OPENING_DATE`, "This account
  has records on or before that date. Choose an earlier date."

**`apps/api/src/categories.ts`**: `deleteCategory` maps `23503` on `records_category_fk` to `409
CATEGORY_HAS_RECORDS`, "This category or one of its subcategories has records."

The `DELETE` routes for accounts and categories, and `PATCH /api/accounts/:id`, list the new `409`s
in their response schemas.

### Web app

**Routes** (`App.tsx`), inside `RequireUser`:

- `records`: the Records tab, `RecordsPage`.
- `records/:id`: the same, with the record selected.

**The record drawer** (D15) is rendered by `RecordDrawerHost` in `SignedIn` (`RequireUser.tsx`),
next to the `Outlet`, so it opens over every signed-in page. It reads `record`, `record-kind` and
`record-account` from the search parameters. Closing removes only those three and keeps the page's
own parameters (`month`, `account`, `kind`), with `replace`. `AppShell` stays props-only: `SignedIn`
passes it the Add record address for the current page.

The drawer opens its form only once the accounts and the categories have loaded, from the queries
the other pages use (`accountsQuery`, `categoriesQuery`). Until then it shows a loading line, and
after a failure `LoadError` with Retry, which asks again for whichever query failed. The form takes
its first values once, when it mounts (D20's first account), so it must never start without the
accounts. A `404 ACCOUNT_NOT_FOUND` or `CATEGORY_NOT_FOUND` on save invalidates those two lists, as
the account form does when its account is gone.

**Files:**

| File | Contents |
| --- | --- |
| `src/records.ts` | `recordsQuery({ from, to })` (key `['records', from, to]`), `recordQuery(id)` (key `['records', 'one', id]`), both with the `retry` that skips a 401; `createRecord`, `replaceRecord`, `deleteRecord`, each taking `fetchImpl`. A change invalidates `['records']` and `['accounts']`, because balances change |
| `src/dates.ts` | Adds `yesterdayIsoDate()` (D19), `addDays(isoDate, n)` (the dashboard's 30 days), `monthOf(isoDate)`, `monthRange(month)` (first and last day), `shiftMonth(month, n)`, `formatMonth(month, locale)` ("November 2026"), `formatDay(isoDate, locale)` ("Tuesday, 24 November" in English (Ireland), with the punctuation Intl gives the person's language), `formatFullDay` (the same with the year, for the details card), `formatMonthName` ("November", for the Accounts tab's heading) and `formatShortDay` ("24 Nov", for its rows) and `MONTH_PATTERN`, all in UTC as `formatDate` is |
| `src/record-list.ts` | Pure. `recordLookups(accounts, categories)`; `recordTitle` (the description, else "Transfer to Wise USD" or "Transfer from ING Checking" from that account's side, else the category's label, from `categoryLabel` in `category-tree.ts`, which the form's category list uses too: "Food › Groceries", "Credit card bill"); `signedAmount(record, accountId?)` (D5's direction, from the side of a filtered account); `filterRecords(records, { accountId, kind, search }, lookups, locale)`; `groupByDay`; `inAndOut(records, lookups)` per currency, with refunds lowering Out and transfers left out; Out is negative when refunds are larger, and shows its minus sign; `summaryText` and `dayTotalText`; `recordFacts` (the details card's rows); `latestRecordsRange(today)` (the dashboard's 30 days: 29 days before today to today); `readRecordsAddress`, `changeRecordsAddress` and `recordsListTarget` (the address: the month and the two filters, and where a month change or a missing record goes: the list, with no record selected, the filters kept and the drawer's parameters dropped) |
| `src/record-form.ts` | Pure. The form's values, `emptyRecordForm` (today, the given kind, and the given account or the first by name, D20), `formFromRecord`, `validateRecordForm` (amounts with `parseAmount` in the chosen account's currency; the shared schema; a date after each account's opening date, D2, with a message that names the account and its date; a date no later than `latestRecordDate(today)`, D21; it returns the API's body or the errors by field), `changeKind` and `changeField` (the kind keeps the amount, date and description; the category survives only between expense and refund), `categoryOptions` (D16), `previewRecordForm`, `readDrawer`, `drawerSearch(params, target)` and `withoutDrawer(params)`, which read, add and remove the three drawer parameters and leave the rest, and `personalRate(sent, fromCurrency, received, toCurrency)`, computed with `BigInt` to four decimals for display only |
| `src/record-errors.ts` | `messageForRecordError`: `NOT_FOUND` ("This record no longer exists."), `ACCOUNT_NOT_FOUND`, `CATEGORY_NOT_FOUND`, `INVALID_INPUT`, then the phase 1.1 messages. `BEFORE_OPENING_DATE`. `fieldForRecordError` puts the two `…_NOT_FOUND` codes and `BEFORE_OPENING_DATE` on their field |
| `src/RecordForm.tsx` | `RecordDrawerHost` (the search parameters, the queries, the mutations, the `<dialog>`) and `RecordFormView`, props-only, which also draws the loading and failure states of the accounts and categories (below) |
| `src/RecordsPage.tsx` | `RecordsPage` (queries, address) and `RecordsView`, props-only |
| `src/LatestRecordsCard.tsx` | The dashboard card: `LatestRecordsCard` (the three queries; the date is read once, so a page left open past midnight keeps its query) and the props-only `LatestRecordsCardView` |
| `src/AccountRecords.tsx` | `AccountRecordsView`, props-only: the "Records in November" section of the account's details, with its own loading line and Retry |
| `src/AppShell.tsx` | The Records tab after Accounts; the Add record button (`btn btn-primary`) before the avatar |
| `src/AccountsPage.tsx` | The Transfer button (hidden with fewer than two accounts, as a transfer needs a second one), the account's records this month through `AccountRecordsView` (the page loads the month's records and the categories, from the same queries the other pages use), and the opening balance line (below) |
| `src/AccountForm.tsx` | "Balance on" defaults to yesterday: `emptyAccountForm(…, yesterdayIsoDate())`, where `AccountFormDrawer` passes `todayIsoDate()` now (line 292). The `dateHint` constant (line 53) gains "Records start the day after." (D19). When editing, a date earlier than the saved one shows under "Balance on": "Also change the opening balance to your balance at the end of this day. Otherwise records you add before 1 Nov 2026 count twice." `RECORDS_BEFORE_OPENING_DATE` under "Balance on", and `ACCOUNT_HAS_RECORDS` in the delete question's place, through `account-errors.ts` |
| `src/CategoryForm.tsx` | `CATEGORY_HAS_RECORDS` in the delete question's place, through `category-errors.ts` |
| `src/api.ts` | `sendJson` accepts `PUT`, in its three signatures and its comment |
| `src/DeleteUserSettings.tsx` | "…all your accounts and categories" becomes "…all your accounts, categories and records" |

**The record form**, from `parts/record-form.js`:

- Title "Add record" or "Edit record". A `seg` group labelled "Kind of record": Expense (the
  default), Income, Transfer, Refund. Changing the kind keeps the amount, date and description. It
  clears the category, except between Expense and Refund, which use the same categories.
- Amount (`inputmode="decimal"`), labelled "Amount sent" for a transfer, with the chosen account's
  currency beside it and the amount as it will be saved below it, as in the account form.
- Expense, income and refund: Category (D16), with "Choose a category" first; Account, a `<select>`
  of the person's accounts written "ING Checking, €3,486.15". With no category of that kind, a link
  to Settings, Categories instead of the field.
- Transfer: From and To, the same account `<select>`; when their currencies differ, "Amount received
  in USD", and below it the person's rate ("Your rate: 1 EUR = 1.0764 USD"), with no ECB rate.
- Date (`type="date"`, today, `max` a year ahead by D21) and Description ("Optional", `maxlength` 200). A date on or before
  the account's opening date shows, under Date, "ING Checking's opening balance is from 1 Nov 2026.
  Choose a later date, or set an earlier opening date and that day's balance.", with a link to Edit
  account (D2).
- Save, labelled "Save expense", "Save income", "Save transfer" or "Save refund"; Cancel. When
  editing, "Delete record" (`btn-danger`), which asks in the drawer first.
- The account is the one in `record-account`, else the first by name (D20). With no accounts at all,
  the drawer says to add one first and links to `/accounts/new`.
- As the other drawers: `showModal()` only when not open, never `close()` in a cleanup (`StrictMode`);
  focus on Amount when it opens, and on the first field with an error after a refused save; field
  errors linked with `aria-describedby`; other errors in the alert region. After a save or a
  delete, await the invalidation of `['records']` and `['accounts']`, then close. A `401` is left to
  `onSessionEnded`.
- `?record=<id>` for a record that does not exist answers `404`: the drawer closes and the page
  stays.

**The Records tab** (`/records`, `/records/:id`), from `records.html`:

- Heading "Records", and the summary line for the filtered month: "16 records. In €3,280.00, out
  €428.31. Transfers are not counted." With several currencies, each total is joined with
  `formatTotals` ("In €3,280.00 and $50.00").
- Previous and Next month buttons around "November 2026" (D18). `?month=2026-10`; without it, or
  with a malformed one, the current month.
- Account (`?account=`, "All accounts" first), the kind `seg` (`?kind=`, All first) and Search
  (`type="search"`, held in the page's state). A filtered account matches both sides of a transfer.
- The list card: one block per day, newest first, headed "Tuesday 24 November" with "In €…, Out €…"
  for the day. Each row is a link to `/records/:id` with the month and filters kept, with its swatch,
  title, category label (or "Transfer"), account ("ING Checking → Wise USD" for a transfer) and
  signed amount. The selected row has `aria-current="true"`.
- The details card: kind, title, amount as the large figure; Date; Account, or From, To, Received and
  Your rate for a transfer between currencies; Category; and Edit, a link to `?record=<id>`.
  Selecting a record moves focus to its heading, so on a phone, where the card is below the list,
  it scrolls into view.
- No records in the month: "No records in November 2026." and an Add record link. Records, but none
  that match: "No records match these filters" and Clear filters.
- While loading, "Loading your records…". On failure, `LoadError` with Retry, inside the page. The
  page waits for the accounts and the categories too, which label the rows. A failure of either
  shows the same `LoadError`, and Retry asks again for whichever query failed.
- An `:id` that is not among the month's records is read with `recordQuery(id)`, once the month
  has loaded. If it exists, the page moves to that record's month (`replace`, the filters kept) and
  selects it, so a link without `month` still finds an older record. If the API answers `404`, the
  page goes to `/records` with the same parameters. One that the filters or the search hide stays
  selected, with its details card, so typing in Search never changes the address.
- Swatches: a category's class from phase 1.4 (`category-orange`, `category-income`; a subcategory
  takes its parent's), and `record-transfer` (`--out`) for transfers, always beside the word
  "Transfer".

**The Accounts tab**: the details card of the selected account gains, below the figure:

- "Opening balance €2,140.00 on 1 Nov 2026. Records start the day after." instead of "No records
  yet. Until records can be added, the balance is the opening balance."
- A Transfer button, linking to `?record=new&record-kind=transfer&record-account=<id>`.
- "Records in November", the account's records this month from the shared month query, each a link
  to `/records/:id?month=…&account=<id>`, with date, title, category label and the amount signed
  from this account's side. No Balance column (Scope). Empty: "No records in November." "Open in
  Records" links to `/records?account=<id>`.

**The dashboard**: a Latest records card next to Accounts: the five newest records of the last 30
days, each linking to the record, with swatch, title, "category · account" and signed amount, and
"All records". Its query is `recordsQuery` from 29 days before today (`addDays`) to today, not the
month's, so the card is not empty on the first of a month, and a future-dated record (D11) waits for
its day without a filter in the browser. Empty: "No records in the last 30 days." and Add record.
Its own loading line and Retry, as the Accounts card. It waits for the accounts and the categories
too.

**Styles.** The designs draw rows, the day headings, the details card and the form's amount block
with inline styles, which the Content-Security-Policy refuses, so they become classes in `app.css`:
`.record-row` (the design's `.row.rec` grid), `.record-day`, `.record-details`, `.record-amount`
(the 48 px amount input), `.record-transfer`, and the dashboard and Accounts lists. Copy any rule
still missing from `docs/designs/v1/components.css` unchanged. Only theme tokens, so dark works.

## Steps

Each step is one commit and leaves `pnpm test`, `pnpm typecheck` and `pnpm build` passing.

1. **Shared schemas** (`feat(shared): add the record schemas`). `dates.ts` (the date schema,
   moved), `positiveAmountMinorSchema`, `records.ts`, the exports, with the shared tests below.
2. **Table and migration** (`feat(api): add the records table`). `records-schema.ts`, the export,
   `accounts_user_id_key`, `pnpm db:generate`, and read the `0005` SQL against "Data model". Apply
   it on Postgres 17 (a Compose project of its own, so the `extracker` volume is not touched).
   Done when `\d records` shows the columns, the three `CHECK`s, the four foreign keys and the
   four indexes, and `\d accounts` the new unique constraint. Add `records-table.test.ts`.
3. **Routes and balances** (`feat(api): add the records routes and count records in balances`).
   `records.ts`, `record-routes.ts`, the registration, the balance expression, both `…_HAS_RECORDS`
   mappings, the opening-date guard in `updateAccount`, and the API tests below. Rerun the script
   check on Postgres 17 over node-postgres: create each kind, balances with a transfer between
   currencies, a record on the opening date and an opening date moved past a record (both `409`),
   both `…_HAS_RECORDS` answers, another user's `404`s, and a failed insert's log.
4. **The account and category forms follow the new rules** (`feat(web): explain the opening-date
   and in-use rules in the account and category forms`). The account form's default and hint (D19),
   the note when the date moves earlier, `RECORDS_BEFORE_OPENING_DATE` and `ACCOUNT_HAS_RECORDS`
   through `account-errors.ts`, and `CATEGORY_HAS_RECORDS` through `category-errors.ts`. Step 3's
   `409`s then never reach people as a generic error. No record exists yet, so people see nothing of
   the guard until step 5.
5. **The record form** (`feat(web): add records from the header`). `records.ts`, `record-form.ts`,
   `record-errors.ts`, `RecordForm.tsx`, the host in `SignedIn`, the header button, `PUT` in
   `sendJson`, and the styles. Balances on the Accounts tab change as records are added.
6. **The Records tab** (`feat(web): add the Records tab`). The month helpers, `record-list.ts`,
   `RecordsPage.tsx`, the routes and the tab, with Edit opening step 5's drawer.
7. **Accounts and dashboard** (`feat(web): show records on the Accounts tab and the dashboard`). The
   Transfer button, the account's records, the opening balance line, the Latest records card, and
   the `DeleteUserSettings` wording.
8. **Docs** (`docs: describe records in the README and CLAUDE.md`).
   - **README.md:** the opening lines mention records and the Records tab; a record's date is after
     its account's opening date, which defaults to yesterday, and to enter older records the opening
     date and the opening balance move back to an earlier day first (D2, D19); accounts and
     categories with records cannot be deleted yet; deleting a user removes their records.
   - **CLAUDE.md:** what exists (first paragraph, which still says there are no records); the `records`
     rules: one row per record (D3), the composite keys and `category_kind`, `NO ACTION` and the
     `…_HAS_RECORDS` answers, the shape `CHECK`, amounts positive with the kind giving the
     direction, the `CHECK` lists written out with tests; `MoneyRecord`, not `Record`; the balance
     expression and `sum()` returning `numeric`; the opening-date rule as the API's (the read in
     `accountsForRecord`, the check in `updateAccount`); that in a select from one table Drizzle
     drops the table name from columns written directly in a selected `sql`, so a correlated
     subquery is its own nested `sql` (`sentSum` and `receivedSum` in `accounts.ts`); a query lives in the file of its
     statement's table, and a subquery goes with its statement (the wording of the `accounts` rule
     changes to say so); under Migrations, that drizzle-kit writes a new unique constraint after the
     keys that need it, so the SQL is read and the constraint moved first; the record drawer as search parameters on any page, all starting with
     `record`.
9. **End-to-end check** (below), then `docs: record the phase 1.5 end-to-end check`.

## Tests

No Postgres server and no jsdom, as before.

**Table** (`records-table.test.ts`, inserting through `db` on PGlite):

- Defaults: the id, the dates. Amounts of 1 and `MAX_AMOUNT_MINOR` come back exactly.
- Every value of `RECORD_KINDS` is accepted in its shape; `adjustment` and `Expense` are refused by
  `records_kind_check`.
- `records_amount_check`: 0, a negative amount and `MAX_AMOUNT_MINOR + 1`, for each amount column.
- `records_shape_check`: a transfer with a category, without a second account, to its own account,
  or without an amount received; an expense, income or refund without a category, with a second
  account or with an amount received; an expense or a refund with `category_kind` `income`, an
  income with `expense`, and any of the three with a category and no `category_kind`.
- The keys: another user's account, second account or category; an income category on an expense
  (with a true `category_kind`). Each fails with its key's name.
- Deleting an account used on either side, a category, and a parent whose subcategory is used each
  fail with `23503` and the key's name; deleting a user deletes their records, accounts and
  categories and leaves another user's.
- `accounts_user_id_key` exists, and the `accounts` tests still pass.

**API** (`records.test.ts`, `app.inject()`, `buildTestApp()` in each test):

- **Signed out and cross-site:** each route answers `401`; each write answers `403 INVALID_ORIGIN`
  without `Origin` and with another one.
- **Create:** each kind answers `201` and matches `moneyRecordSchema`; the description is trimmed,
  and empty becomes `null`; a transfer in one currency stores `toAmountMinor` equal to
  `amountMinor`, with it left out or sent equal; between currencies it stores both. No `userId` in
  the answer.
- **Refused, each `400 INVALID_INPUT`:** an unknown kind; no kind; amounts of 0, −1, 1.5, a string,
  and above the limit; `2026-02-30` and `0000-01-01`; a 201-character description and a NUL; a
  transfer to the same account; a transfer with `categoryId`; an expense with `toAccountId`; a
  malformed `accountId` or `categoryId`; `userId` in the body; an array; no body; a transfer
  between currencies without `toAmountMinor`; a transfer in one currency with a different one.
- **References:** another user's account, second account or category, and a missing one, answer
  `404 ACCOUNT_NOT_FOUND` or `404 CATEGORY_NOT_FOUND`, and nothing is written. So does an income
  category on an expense, and an expense category on an income.
- **Levels:** a subcategory, a top-level category with subcategories, and one without are all
  accepted (D10).
- **Opening dates** (D2): a record on the account's opening date, and one before it, answer `409
  BEFORE_OPENING_DATE`, and the day after is accepted; for a transfer, each account's date applies;
  a replace that moves a record onto the opening date is refused too. `PATCH /api/accounts/:id`
  moving the opening date onto a record's date (either side of a transfer) answers `409
  RECORDS_BEFORE_OPENING_DATE` and changes nothing; moving it to the day before is accepted, and so
  is moving it earlier; another user's account still answers `404`.
- **Horizon** (D21): a record dated `latestRecordDate` of today's UTC date is accepted, and one
  dated three days past it answers `400 INVALID_INPUT`, for a create and for a replace. The dates
  come from the real clock, so no fake timers.
- **List:** only the user's records in the period, both ends included; newest date first, and within
  a day the newest created first; `to` before `from`, a missing date and a 367-day span answer
  `400`.
- **One record:** `GET /:id` answers it; another user's, a missing one and a malformed id answer
  `404`.
- **Replace:** every field changes; expense to transfer and back clears and sets the right columns;
  another user's record answers `404` and changes nothing.
- **Delete:** `204`; again, `404`; another user's, `404`.
- **Balances** (`GET /api/accounts`): an expense lowers, an income and a refund raise; a transfer
  lowers one account and raises the other by the amount received, in its currency; editing and
  deleting a record moves the balance back; the totals per currency follow. These tests go through
  Fastify's serializer, which turns a numeric string into an integer (fast-json-stringify 7.3.10,
  checked), so they can pass without `mapWith`. The guard is the direct test in `accounts.test.ts`
  ("are numbers in the list and in the totals"), which checks `typeof` on what `listAccounts`
  returns: keep it, add a record of each kind to it, and change its comment from type 20 to
  `numeric`, which PGlite returns as text too (checked).
- **Balances and the opening date** (D13): a record dated on the opening date, and one before it,
  inserted through `db` (the table allows them, because D2 is the API's rule), are left out of
  `balanceMinor`. It is the only test of the `date > opening_date` condition, which the routes'
  tests cannot reach.
- **Deleting in use:** an account with records (either side) answers `409 ACCOUNT_HAS_RECORDS`; a
  category, and a parent whose subcategory has records, answer `409 CATEGORY_HAS_RECORDS`; nothing
  is deleted. Without records, both still delete.
- **Logs:** a failing insert answers `500`, and pino's lines have the code and neither the
  description nor the amount.
- **Deleting a user** removes their records and leaves another user's (`user-security.test.ts`).

**Shared** (`records.test.ts`, `dates.test.ts`): each branch of `recordInputSchema`, strict, with the
message on its field; the transfer refinement; `descriptionSchema`; `recordsQuerySchema`'s three
rules; `positiveAmountMinorSchema`; `recordsResponseSchema` converts with `z.toJSONSchema`; the
account schemas still refuse `0000-01-01` after the move; `latestRecordDate` for an ordinary day,
for 29 February (which becomes 28 February) and for 31 December.

**Web** (Node, `renderToStaticMarkup` inside `MemoryRouter`):

- Month helpers: `monthRange` for February in a leap year and not, and December; `shiftMonth` across
  a year; `addDays` across a month and a year; `formatDay` in any time zone (`TZ=Pacific/Kiritimati`, as `dates.test.ts` does).
- `record-list.ts`: titles for each kind and both sides of a transfer; `categoryLabel` with and
  without a parent; signs from each side; filters by account (both sides), kind and search (title,
  category label, account names, ignoring case); day groups; `inAndOut` per currency with a refund
  and a transfer, and for a day with only a refund, where Out is negative.
- `record-form.ts`: each kind's validation with the error on its field; switching Expense and Refund
  keeps the category, and switching to Income or Transfer clears it; a date on and before the
  opening date refused under Date, naming the account and its date, for either account of a
  transfer; a date on `latestRecordDate(today)` accepted and the day after refused under Date
  (D21); amounts in JPY and BHD; the amount received shown only between currencies;
  `formFromRecord` then `validateRecordForm` gives the record back, in four locales; `personalRate` for
  EUR to USD, EUR to JPY and BHD to EUR; `withoutDrawer` on
  `?month=2026-10&account=…&kind=refund&record=new&record-kind=expense` keeps the first three.
- Fetchers, with a fake `fetch`: each method and path, `replaceRecord` with `PUT`; the query string;
  `DELETE` with no `content-type`; an error body becomes `ApiRequestError`; a `401` throws
  `UnauthorizedError`.
- `messageForRecordError` and `fieldForRecordError`: each code, an unknown one, a network error.
- `RecordFormView`: the four kinds; every field labelled; "Amount sent" and From and To for a
  transfer; the received field only between currencies; subcategories written with their parent;
  the no-accounts and no-categories states; the loading and load-failure states, with Retry and no
  form; the Date field's `max`; Delete only when editing, with `btn-danger`; a field
  error linked with `aria-describedby`; no `style=`.
- `RecordsView`: loading; `LoadError`; the empty month; no matches with Clear filters; day blocks
  with their totals; the summary with two currencies; a transfer row; the selected record's details,
  also when the search hides its row; every swatch beside a word; no `style=`.
- `AppShell`: the Records tab and the Add record link. The Accounts details card: the Transfer link,
  the account's records, the empty month. The Latest records card: five rows at most,
  empty, loading and Retry; its query is the 30 days up to today.
- The account form: "Balance on" is yesterday for a new account and the account's own date when
  editing; the hint says records start the day after; when editing, the note about the balance shows
  for an earlier date and not for the same or a later one, and never for a new account;
  `RECORDS_BEFORE_OPENING_DATE` shows under it. `yesterdayIsoDate` across a month and a year, from
  local date parts.

## End-to-end check

Run in Docker (`docker compose up --build`), signed in as the first user, who has accounts and
categories from earlier phases.

1. The `migrate` service exits 0 with six migrations recorded.
2. The header has a Records tab and an Add record button. Records shows "No records in" this month.
3. From the dashboard, Add record: Expense is chosen, Amount has focus, today is the date. Save
   €23.40 in Food › Groceries on ING Checking. The drawer closes onto the dashboard, the Latest
   records card shows it, and ING Checking's balance is €23.40 lower.
4. Add an income (Salary), a refund (Food › Groceries, +€5.00), an expense in Credit card bill and
   one in Food itself. Each balance moves by its amount, in the right direction.
5. From the Accounts tab, Transfer from ING Checking: €500.00 to Wise USD, $538.20 received. The
   form shows "Your rate: 1 EUR = 1.0764 USD". ING Checking falls by €500.00 and Wise USD rises by
   $538.20. A transfer from one euro account to another has no received field.
6. The Records tab: days newest first, each with its In and Out; the summary leaves the transfer
   out and lists both currencies; the transfer row reads "ING Checking → Wise USD". Filter by Wise
   USD: the transfer shows as `+$538.20`. Filter by Refund, then search "groc": only matching rows;
   Clear filters. Previous month and back; Back in the browser returns through the filters.
7. Add an expense dated on ING Checking's opening date: the form refuses it under Date, naming the
   account and its date, with a link to Edit account. Move the opening date back a day there: the
   note asks for that day's balance; set it to the old balance plus the expense, and the expense
   saves with ING Checking's balance as it was before. Moving the opening date onto that expense's
   date is refused under "Balance on". Add account offers yesterday as "Balance on"; an expense
   dated today on the new account saves. An expense dated two years ahead is refused under Date.
8. Edit the expense from step 3: change it to a transfer and save; then back to an expense. Delete
   a record from its drawer after the question. Balances follow each change.
9. Delete ING Checking: "This account has records" and nothing is deleted. Delete Food in Settings:
   the same for the category. Delete an unused account and an unused category: both go.
10. Open `/records/<id>?month=…` directly: the record is selected. `?record=<id>` on the dashboard
    opens its drawer. A record from an earlier month, opened as `/records/<id>` without `month`: the
    page moves to its month and selects it. An unknown id in either leads back without an error
    page.
11. Sign out in a second tab, then save in the drawer: the app sends you to sign in, and you return to
    the page with the drawer open.
12. Hold the records request and stop `api`: the Records tab and the Latest records card show
    "Cannot load your records" with Retry, and the header and the Accounts card still work. Start
    `api` and press Retry. Then block `/api/categories` in the browser's network panel and reload
    on `?record=new`: the drawer shows its loading line, then Retry and no form. Unblock it and press
    Retry: the form opens with the first account chosen.
13. With a second user's cookie and `Origin` set: `GET`, `PUT` and `DELETE` on a first user's record
    answer `404`, and a `POST` with the first user's account or category answers `404`. Without
    `Origin`, writes answer `403`.
14. No Content-Security-Policy violations, in light and dark. In dark, swatches, amounts and text stay
    readable, and nothing is red except the delete buttons.
15. At 375 px: no horizontal scroll on Records, Accounts and the dashboard; the drawer fills the width;
    the details card sits below the list.
16. In `psql`: `\d records` as in step 2; amounts in minor units and positive; `category_kind` set
    except on transfers. Delete the second user in Settings: no `records` rows are left for them.
17. `docker compose logs api` has no descriptions, amounts or email addresses, and does show the
    `/api/records` requests.

In development, run Postgres, `pnpm db:migrate`, `pnpm dev:api` and `pnpm dev:web`, then repeat
steps 2 to 10 on port 5173, where `StrictMode` runs effects twice.

### Result of the check

Run on 2026-12-15, after steps 1 to 8, in a Compose project of its own (`-p extracker-e2e`, its own
env file, port 18080, sign-up open), so the `extracker` volume and `.env` were not used. The
database was empty when `migrate` ran, so the first user and their accounts were made after it.
The browser was headless Chrome, driven over the DevTools protocol by scripts that are not in the
repository.

| Item | Result |
| --- | --- |
| 1 | `migrate` exited 0 and six migrations are recorded. `\d records` shows the columns, the three `CHECK`s, the four keys and the four indexes. Migration `0005` was also applied over a populated phase 1.4 schema (a user, two accounts, a category) on Postgres 17: the rows and opening balances were unchanged, and a record with an income category on an expense was refused by `records_category_fk` |
| 2 to 10 | Passed on the nginx build, and again on the dev server, where `StrictMode` runs effects twice |
| 11 | Passed. The second tab was a sign-out request from the same tab, which ends the same session |
| 12 | Passed, read as follows. A refresh that fails keeps the data already on screen, by design, so the error shows on a first load: the records request blocked in the browser gave "Cannot load your records" with Retry on the Latest records card and the Records tab, with the header and the Accounts card working, and Retry while still blocked kept the error. With `api` stopped, a month that was not loaded gave the same, and Retry worked once it was started. With `/api/categories` blocked, `?record=new` showed its loading line, then Retry and no form, and after unblocking the form opened with the first account by name chosen. The request was not held, as the item says |
| 13 | Passed with curl: another user's `GET`, `PUT` and `DELETE` answered `404`, and a `POST` with the first user's account, category or both answered `404`. Writes without `Origin` answered `403`, and nothing of the first user's changed |
| 14 | No Content-Security-Policy messages in light or dark, behind nginx's header. In dark, the swatches, amounts and text on Records, the dashboard and the drawer were readable and nothing was red except the delete buttons, judged from screenshots |
| 15 | No horizontal scroll on Records, Accounts and the dashboard at 375 px, the drawer filled the width and the details card sat below the list |
| 16 | Amounts are positive, `category_kind` is null exactly for transfers. Deleting the second user in Settings left no row of theirs in `users`, `records`, `accounts` or `categories`, and the first user's 10 records were untouched |
| 17 | 219 `/api/records` requests in `docker compose logs api`, and none of the descriptions, email addresses or amounts that were typed |

Nothing in the app needed a change. Two things in the scripts are worth knowing: the sign-in limit
(`429`, "Too many attempts. Wait a minute, then try again.") stops a script that signs in more than
a few times a minute, and on the dev server two filter changes made faster than one render, which a
person cannot do, read the earlier parameters, because `setSearchParams` with a function uses the
last render's.

**Not verified:** any browser other than Chrome, a real phone (375 px was an emulated viewport),
a screen reader, the person's own `.env` and data, and D21 (the date a year ahead), which is still
a proposal the project owner has not confirmed.

## Risks

- **Older records need the opening date moved first** (D2). Someone who sets up an account with
  today's balance and then enters last month's receipts is refused until they move the opening date
  back and change the opening balance to match that day. The form's error says what to do and links
  to Edit account, which reminds them to change the balance with the date. Accounts made before this
  phase open on the day they were added (phase 1.2's default), so records from that day or earlier
  need their opening date moved.
- **The opening-date rule is the API's, not the table's** (D2). A record written while the same
  account's opening date moves, in another tab at the same moment, could end up on or before it.
  The balance's `date > opening_date` (D13) keeps such a record from counting twice, and editing
  either one shows the error. A constraint trigger on both tables would close the gap, at the cost
  of SQL that drizzle-kit does not manage; not worth it for one person's two tabs.
- **Future-dated records count** (D11). A balance with next week's rent in it is lower than the
  bank's today. Reconcile, in phase 1.6, compares on a date; until then the Records tab shows the
  record under its date. A date more than a year ahead is refused (D21), so a typo in the year
  cannot hide a record.
- **Accounts and categories in use cannot be deleted** (D12). Closed accounts stay in the list and in
  the form until archiving arrives. If phase 1.6 slips, this is the first thing people will ask for.
- **Transfers between currencies trust what the person typed** (D7). Without exchange rates there is
  nothing to check the rate against; the form shows the rate so that a typo stands out.
- **Every record write reads its accounts first** (D7). It is safe for the owner, because the
  write's keys check it again, and for the currency, which never changes; the opening date is the
  race above. A `404` can then come from the read or from the key; both say "Account not found".
- **The design is not followed in six places:** a `<select>` for categories instead of chips (D16);
  Previous and Next instead of the Period menu (D18); Delete in the drawer, not on the details card,
  so there is one way to delete from every page; no "Bank check" line, Export CSV, Add refund, split
  bar or Balance column (Scope).
- **A month is loaded whole.** A person with thousands of records in a month loads them all; the API
  caps a request at 366 days. Paging can come with the period menu.
- **Search covers the loaded month only.** Searching across months needs a server query, which would
  put search text in request lines and logs; it waits for a decision on that.
- **`sum()` returns `numeric`** (D13), as text on both drivers. Without `.mapWith(Number)` the
  per-currency totals join strings instead of adding numbers, on both. The direct `listAccounts`
  test catches it; tests through HTTP may not, because Fastify's serializer turns `"375570"` into
  375570. A `bigint` column differs: only node-postgres returns it as text.
- **For later phases.**
  - **Splits:** a `record_splits` table (`record_id`, `user_id`, `category_id`, `category_kind`,
    `amount_minor`) with the same composite category key; a split record has a null `category_id`,
    which `records_shape_check` then allows; the API checks that the lines add up, in one
    transaction, using only `tx`. Reports read `coalesce(split.category_id, record.category_id)`.
  - **Refund links:** a nullable `refund_of`, with `(user_id, refund_of)` to a unique `(user_id, id)`
    on `records`, `ON DELETE SET NULL` for that column only.
  - **Archiving:** `archived_at` on `accounts` and `categories`; archived ones leave the form's
    pickers but keep their records. Decide whether names stay unique among archived accounts
    (phase 1.2's Risks).
  - **Reconcile:** a balance on a date, an adjustment kind with a nullable `direction` column (a `CHECK` change and one column), and
    the running balance in the account's list.
  - **Every screen that names a subcategory** keeps writing its parent with it (phase 1.4's D9),
    including CSV export.
