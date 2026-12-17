# Phase 1.7: Budgets

- **Status:** Built on `feature/budgets` (steps 1 to 6), and checked end to end on 2026-12-16
  (below). Questions 1 to 3 were settled by the project owner on 2026-12-16; question 4 was dropped,
  because question 1's answer decides it (D5). Reviewed with `/review-plan` once on 2026-12-16 and
  revised: no blockers; the eight findings were applied
- **Date:** 2026-12-16
- **Branch:** `feature/budgets`

## Goal

A signed-in person sets a monthly limit for one or more expense categories and sees, through the
month, how much of it is spent and whether they are spending faster than the month is passing. The
Budgets tab shows one month at a time, with the day-to-day budgets measured against today, the
fixed costs apart, and each budget's last six months. The dashboard gets the design's "Day-to-day
budgets" card.

Records exist since phase 1.5, and every picker knows about archived categories since phase 1.6.
Budgets is the largest part of the designs still missing (`budgets.html` is a whole tab), and the
first feature that sums records by category and month: Analytics and the dashboard's "Where it
went" card later read the same sums.

## Questions for the project owner

Asked one at a time.

1. **What does a budget cover?** The design draws one top-level expense category per budget.
   **Settled:** a budget can group several categories ("Fun money": Leisure and Food). D2 says what
   follows: a name, top-level categories only, and a category in one budget at most.
2. **Which currency is a budget in?** There are no exchange rates, so spending in one currency
   cannot count against a limit in another. **Settled:** the person's base currency when the budget
   is made, kept on the budget. It counts records on accounts in that currency, and shows spending in
   other currencies beside it as not counted. The other answers were a currency chosen in the form,
   and always the current base currency, which a change in Settings would silently re-read (D3).
3. **Does changing a limit change past months?** The design draws one limit line across the last
   six months. **Settled:** yes: a budget has one limit and one set of categories, and every month,
   past ones included, is compared with them. The other answer was a limit that takes effect from a
   month, which needs a table of limits by month and a stepped line in the chart (D4).
4. ~~**Where is a limit set and changed?**~~ Dropped after question 1: choosing a name and several
   categories needs a form, so the design's number field on the selected budget cannot do it alone
   (D5).

## Scope

**In:**

- A `budgets` table (a name, a monthly limit, a currency, and whether it is measured against the
  day) and a `budget_categories` table (which categories each budget holds).
- `GET`, `POST /api/budgets`, and `PATCH`, `DELETE /api/budgets/:id`.
- `GET /api/spending?from=&to=`: what was spent per month, category and currency.
- A Budgets tab between Records and Settings: the month, a summary, the day-to-day budgets with the
  line for today, the fixed costs, and the selected budget with its categories and last six months.
- The budget drawer: New budget and Edit budget, with Delete.
- The dashboard's "Day-to-day budgets" card.

**Out, left for later phases:**

- A subcategory in a budget without the rest of its category. A category in two budgets. Income
  targets. A limit on all spending.
- Limits that change from a given month (D4), weekly or yearly budgets, carrying what is left or
  overspent into the next month.
- Alerts when a budget is nearly spent.
- Exchange rates, so spending in another currency could count (D3).
- The dashboard's "Where it went", "Spending against October", In and Out and balance chart, and the
  Analytics tab. "Where it went" and Analytics' views by category can read `GET /api/spending`. The
  others cannot: it has no income, and it sums by month, where "Spending against October" needs a
  running total by day and the balance chart needs balances.
- Splits, refund links, Reconcile, CSV export: as in phase 1.6.

## Decisions

| # | Decision | Why |
| --- | --- | --- |
| D1 | Phase 1.7 is budgets: the tables, the Budgets tab and the dashboard's Day-to-day budgets card | Chosen by the project owner on 2026-12-16. The largest missing part of the designs, and the first sum of records by category and month, which Analytics reuses. The dashboard card is the same figures as the tab, so it comes now; the dashboard's other missing cards are Analytics' figures and wait for it. |
| D2 | A budget has a name and a monthly limit, and holds one or more top-level expense categories of its owner, each with its subcategories. A category is in one budget at most (`409 CATEGORY_IN_BUDGET`). Names are unique per person, ignoring case (`409 BUDGET_NAME_TAKEN`). What a budget has spent in a month is its categories' expenses dated in that month, less their refunds. Income and transfers never count (question 1) | Chosen by the project owner: a budget may group categories. A category in two budgets would count twice in "All budgets" and "Spent". Top-level only, because a subcategory is how a person sorts a category's records; a budget that wanted half of Food could not say which half. The name is what the tab, the dashboard and the drawer show, so two budgets need two names. Refunds lower spending, as they lower "Out" on the Records tab (`inAndOut` in `record-list.ts`). |
| D3 | A budget's currency is the person's base currency when it is made, stored in the budget and never changed. Only records on accounts in that currency count. Its categories' spending in another currency is shown in the selected budget as "Also $50.00 in USD, not counted." (question 2) | Chosen by the project owner. Currencies are never added together (CLAUDE.md, `inAndOut`). The base currency can change in Settings, and a stored currency stops that from re-reading every limit in a new currency. The form needs no currency field, as the design's "Monthly limit in euros" has none. |
| D4 | A budget has one limit. Every month, past and future, is compared with the current limit and the current categories, and a budget shows in months before it was made (question 3) | Chosen by the project owner. The design's six-month chart draws one limit line. A budget is a yardstick, not a record of what was planned. Limits that change by month need a third table, and nothing yet needs them. |
| D5 | New budget and Edit budget are a `<dialog>` drawer with its own address, `/budgets/new` and `/budgets/:id/edit`, keeping `?month=`. The selected budget shows "€500.00 a month" and Edit budget, not the design's number field | A name and a choice of categories need a form, and the same pattern as accounts and categories lets Back close it and the tests render it. A second, inline way to change the limit would send a request for each change and has nowhere for an error. |
| D6 | Each budget is either day-to-day or a fixed cost: `type`, `'day_to_day'` (the default) or `'fixed'`. Day-to-day budgets are measured against today and make up "Left for day-to-day spending"; fixed costs are listed apart, without the line | As the design draws it: "Paid once a month, so they are not measured against the day." Text with a `CHECK`, as the other tables hold their kinds and types, so the value says what it means in the API and in `psql`, and a third type is one statement. |
| D7 | Archived categories stay in their budgets and still count: their records can still be edited (phase 1.6's D9). A budget whose categories are all archived, or that has none left, is set aside: left out of the month's lists, the summary and the dashboard, and listed under "Set aside" on the tab with what to do. Restoring a category brings its budget back. A category added to a budget must be active (`409 CATEGORY_ARCHIVED`), but one already in it may stay, as a record keeps its archived category. Deleting a category, also by moving its records (phase 1.6's D10), takes it out of its budget | A budget's limit is still meaningful while one of its categories is in use. One whose categories are all archived takes no new spending, and would only make what is left look larger. A link to a deleted category has nothing to measure, so its key cascades; the budget stays, because its other categories, name and limit are still the person's. |
| D8 | The API sums the spending: `GET /api/spending?from=2026-06&to=2026-11` answers one row per month, record category and currency. The web app adds subcategories to their parent and categories to their budget, and compares the sums with the limits | Six months of records would otherwise be fetched to draw six bars. The rows keep the record's own category so Analytics can show subcategories with the same route, and so a budget's breakdown by category needs nothing more. Its query key starts with `['records']`, so every record write and merge already refreshes it. |
| D9 | The link table ties each row to its owner's budget and to an expense category of its owner with keys, as records do: `(user_id, budget_id)` references a unique `(user_id, id)` on `budgets`, and `(user_id, category_kind, category_id)` references `categories_user_kind_id_key`, with `category_kind` always `'expense'`. That the category is top-level is kept by the insert-select, as `createCategory` keeps two levels | Another user's budget or category, or an income category, then fails in the table too. A category never changes its kind or its level (`updateCategoryInputSchema` has only name and color), so neither can go wrong later. |
| D10 | A budget is written in one transaction: the budget row and its category rows together. `createBudget` and `updateBudget` are the API's second and third `db.transaction` | A budget without its categories, or a changed set that half applied, would be wrong on every screen. The category rows' checks (active, top-level, not in another budget) need the rows, so the request is refused part-way and must roll back. |
| D11 | Bars and the six-month chart are SVG, sized with percentage attributes (`width="76.92%"`) and colored with classes. A budget's bar is stacked by category, each part in the category's color, in the order of the breakdown. Over the limit is a hatched `<pattern>` | The Content-Security-Policy refuses `style="…"`, which the design uses for every width, and the web tests check that no view writes `style=`. SVG attributes are not styles. Percentages keep the hatch at its angle, where a stretched `viewBox` would skew it. A budget of several categories in one color would break the design's rule that each category keeps its color in every chart; the breakdown names each color. |
| D12 | The line for today: today counts as passed. A day-to-day budget should have spent at most `round(limit × day ÷ days in the month)` by the end of today; "€12.40 ahead of today" or "€8.10 under today". "Left for day-to-day spending" is divided by the days after today, rounded down: "€35.00 a day for the 5 days until 30 November". On the last day of the month there is no day after it, so the line says "Last day of the month" instead. Both only in the current month, with today from the browser (`todayIsoDate`) | The design's numbers: on 25 November a limit of €500 expects €416.67, and what is left is shared over the 5 days after the 25th. Both figures then describe the end of today. Rounding down keeps the days' amounts within what is left. Integer arithmetic stays safe: a limit is below 10^13 and a month has at most 31 days. |
| D13 | The tab shows any month, in the address as `?month=2026-11`, as the Records tab does; the current month by default. A budget is selected with `/budgets/:id`. One `GET /api/spending` for the six months ending at the shown month serves the month, the summary and the selected budget's history | One request per month shown. The dashboard asks for the same six months ending this month, so the tab opens from the cache. |
| D14 | The bar's scale follows the design: the limit at 76.92% (1 ÷ 1.3) of the track, overspending hatched beyond it up to the end. Over the limit has the hatch, red text and the word "over". Nothing else is red | The design's color rules: red only for over the limit and for deleting, and color is never the only sign. |

## Design

### Data model

**`apps/api/src/db/budgets-schema.ts`**, new, exported from `schema.ts`. It holds both tables.

`budgets`:

| Column | Type | Notes |
| --- | --- | --- |
| `id` | `uuid`, primary key, `gen_random_uuid()` | As the other tables |
| `user_id` | `uuid`, not null, references `users`, `on delete cascade` | The owner. Deleting a user deletes their budgets |
| `name` | `text`, not null | "Fun money". Unique per user, ignoring case |
| `limit_minor` | `bigint`, not null | The monthly limit, in `currency`'s minor units |
| `currency` | `text`, not null | The base currency when the budget was made (D3) |
| `type` | `text`, not null, default `'day_to_day'` | `'day_to_day'` or `'fixed'` (D6) |
| `created_at`, `updated_at` | `timestamptz`, not null, `now()` | `updated_at` with `$onUpdate`, as the other tables |

- `budgets_limit_check`: `limit_minor between 1 and 9999999999999`, written out, with a test that
  keeps it equal to `MAX_AMOUNT_MINOR`.
- `budgets_currency_check`: `currency ~ '^[A-Z]{3}$'`, as on `accounts`.
- `budgets_type_check`: `type in ('day_to_day', 'fixed')`, written out, with a test that keeps it
  equal to `BUDGET_TYPES`.
- `budgets_user_id_key`: unique `(user_id, id)`, the target of the link table's key. It also serves
  the list, which filters by `user_id`.
- `budgets_user_name_key`: a unique index on `(user_id, lower(name))`.

`budget_categories`:

| Column | Type | Notes |
| --- | --- | --- |
| `user_id` | `uuid`, not null, references `users`, `on delete cascade` | The owner, as every table has |
| `budget_id` | `uuid`, not null | |
| `category_id` | `uuid`, not null | A top-level expense category of the same user (D9) |
| `category_kind` | `text`, not null, default `'expense'` | Always `'expense'`, so the key can check the category's kind (D9) |

- Primary key `budget_categories_pkey` on `(user_id, category_id)`: a category is in one budget at
  most (D2). Named with `primaryKey({ name, columns })`, because the API maps its `23505` by name
  and drizzle-kit would otherwise make the name from the columns.
- `budget_categories_category_kind_check`: `category_kind = 'expense'`.
- `budget_categories_budget_fk`: `(user_id, budget_id)` references `budgets (user_id, id)` `on delete
  cascade`.
- `budget_categories_category_fk`: `(user_id, category_kind, category_id)` references `categories
  (user_id, kind, id)` `on delete cascade` (D7). Cascade is safe from the `RESTRICT` difference that
  made records use `NO ACTION`: both databases report it the same way.
- `budget_categories_budget_idx` on `budget_id`, for the list and the cascade from `budgets`.

`pnpm db:generate` makes migration `0007`: two `CREATE TABLE`s, the indexes and the keys. Both
tables are new, so drizzle-kit should write `budgets_user_id_key` inside `CREATE TABLE "budgets"`,
before the keys it adds with `ALTER TABLE`. Step 1 reads the SQL to be sure (the `42830` of `0005`),
and applies it on Postgres 17 over phase 1.6 data.

### Shared package

**`packages/shared/src/dates.ts`**: `isoMonthInputSchema`, a `YYYY-MM` string from `0001-01`, with
`MONTH_PATTERN` moved here from the web app's `dates.ts`, which imports it.

**`packages/shared/src/budgets.ts`**, new, exported from `index.ts`:

- `BUDGET_NAME_MAX_LENGTH = 50` and `budgetNameSchema`, trimmed, not empty, without NUL, as
  `categoryNameSchema`.
- `BUDGET_TYPES = ['day_to_day', 'fixed'] as const` and `budgetTypeSchema`.
- `MAX_BUDGET_CATEGORIES = 50`, far above the eight suggested categories, so a body cannot bind
  thousands of ids into one `IN` list.
- `budgetCategoryIdsSchema`: `z.array(z.uuid()).min(1, 'Choose at least one category')
  .max(MAX_BUDGET_CATEGORIES).refine(unique, 'Choose each category once')`. Every check is on the
  array, never on the object: in Zod 4, `.partial()` throws on an object schema that carries its own
  refinement (`zod/v4/core/util.js`), and the update schema is made with it.
- `createBudgetInputSchema`: `z.strictObject({ name: budgetNameSchema, categoryIds:
  budgetCategoryIdsSchema, limitMinor: positiveAmountMinorSchema, type: budgetTypeSchema })`. No
  `currency`: the API sets it (D3).
- `updateBudgetInputSchema`: `createBudgetInputSchema.partial()`. `categoryIds`, when given, is the
  whole new set.
- `budgetSchema`: `{ id, name, categoryIds, limitMinor, currency, type }`, from plain pieces, and
  `budgetsResponseSchema`: `{ budgets }`.
- Types `BudgetType`, `CreateBudgetInput`, `UpdateBudgetInput`, `Budget`, `BudgetsResponse`.

**`packages/shared/src/spending.ts`**, new:

- `MAX_SPENDING_MONTHS = 12`, a year for Analytics later.
- `spendingQuerySchema`: `{ from, to }`, both `isoMonthInputSchema`, `to` not before `from`, at most
  12 months from `from` to `to`, both included.
- `spendingRowSchema`: `{ month: z.string(), categoryId: z.uuid(), currency: z.string(),
  amountMinor: z.int() }`. The amount is negative when refunds are larger, and is not bounded by
  `MAX_AMOUNT_MINOR`, since it is a sum.
- `spendingResponseSchema`: `{ spending }`, and the types.

### API

As before, a statement's query lives in the file of its table, a subquery goes with its statement,
and every statement has `user_id = $user`. Both budget tables are one feature, so
`apps/api/src/budgets.ts` holds the statements on either, as `budgets-schema.ts` holds both.

**`apps/api/src/budgets.ts`**, new:

- `listBudgets(db, userId)`: every budget of the user with `categoryIds`, archived categories'
  budgets too (D7), in one statement: `coalesce((select json_agg(bc.category_id) from
  budget_categories bc where bc.user_id = budgets.user_id and bc.budget_id = budgets.id),
  '[]'::json)`. JSON, which both drivers parse to an array; step 2 checks it on node-postgres. No
  order: the web app sorts by name.
- `createBudget(db, userId, input)`, inside `db.transaction`, using only `tx` (D10):
  1. An insert with `.values({ userId, name, limitMinor, type, currency })`, where `currency` is
     `` sql`(select base_currency from users where id = ${userId})` ``: the base currency is read in
     the same statement, by a subquery in the values. Not an insert-select: Drizzle's lists every
     column of the table in the table's order (`buildInsertQuery` in `pg-core/dialect.js`), which
     ties the code to the column order, as `createCategory` is. Step 2 checks that Drizzle takes the
     `sql` value.
  2. `insert into budget_categories select $user, $budget, c.id, 'expense' from categories c where
     c.user_id = $user and c.id in ($ids) and c.kind = 'expense' and c.parent_id is null and
     c.archived_at is null` (every column in the table's order, as Drizzle needs).
  3. Fewer rows than ids: a select of the categories (`categoriesForMerge`, renamed
     `categoriesById`, since the merge is no longer its only user) finds the first refused one and
     throws, so the transaction rolls back: a missing, another user's, an income or a subcategory
     one is `404 CATEGORY_NOT_FOUND`, "One of these categories no longer exists. Choose again.";
     an archived one is `409 CATEGORY_ARCHIVED`, "One of these categories is archived. Restore it in
     Settings to add it to a budget." Both on `categoryIds`.
- `updateBudget(db, userId, id, input)`, inside `db.transaction`:
  1. `update budgets set … where id = $id and user_id = $user returning …`, with the fields given. No
     row: `undefined` (`404`).
  2. When `categoryIds` is given: delete this budget's rows whose category is not in the set; then
     insert the ones it does not hold yet, with step 2 of create's conditions. A category the budget
     already holds stays even when archived (D7). Fewer rows than new ids: as step 3 of create.
- Errors are thrown out of the callback, never caught inside it (CLAUDE.md). Outside it, both map
  `23505` on `budgets_user_name_key` to `409 BUDGET_NAME_TAKEN`, "You have a budget with this name
  already."; `23505` on `budget_categories_pkey` to `409 CATEGORY_IN_BUDGET`, "One of these
  categories is in another budget. Take it out of that one first."; and `23503` on
  `budget_categories_category_fk` to `404 CATEGORY_NOT_FOUND` (deleted in between). The messages do
  not repeat what was typed.
- `deleteBudget(db, userId, id)`: whether a budget was deleted; its rows go by the cascade.

**`apps/api/src/records.ts`** gains `monthlySpending(db, userId, { from, to })`, a statement on
`records` that reads `accounts` for the currency:

```sql
select to_char(r.date, 'YYYY-MM') as month, r.category_id, a.currency,
       sum(case when r.kind = 'expense' then r.amount_minor else -r.amount_minor end) as amount_minor
from records r
join accounts a on a.user_id = r.user_id and a.id = r.account_id
where r.user_id = $user and r.category_kind = 'expense'
  and r.date >= to_date($from, 'YYYY-MM')
  and r.date < (to_date($to, 'YYYY-MM') + interval '1 month')::date
group by 1, 2, 3
```

- `category_kind = 'expense'` keeps expenses and refunds, and leaves out income and transfers.
- Records on archived accounts and in archived categories count: they are past spending.
- The sum is over `bigint`, so it is `numeric`, which node-postgres returns as text: the column
  needs `.mapWith(Number)`, and a test runs it with the text parser (CLAUDE.md).
- No `order by`: text sorts differently on PGlite and in production, and the web app reads the rows
  into a map.
- `records_user_date_idx (user_id, date)` serves the range.

**`apps/api/src/categories.ts`**: deleting a category, and the merge, now also take it out of its
budget, by the cascade. No code changes beyond the rename above.

**Routes.** Every one has `{ preHandler: app.requireSession }`; `:id` is parsed with `z.uuid()`, a
malformed one answering `404`. Bodies are parsed with `parseBody`, and the query with `parseBody`
on `request.query`, as `GET /api/records` does.

| Route | File | Success | Errors |
| --- | --- | --- | --- |
| `GET /api/budgets` | `budget-routes.ts` | `200` `budgetsResponseSchema` | `401` |
| `POST /api/budgets` | `budget-routes.ts` | `201` `budgetSchema` | `400`, `401`, `403`, `404 CATEGORY_NOT_FOUND`, `409 CATEGORY_ARCHIVED`, `409 CATEGORY_IN_BUDGET`, `409 BUDGET_NAME_TAKEN` |
| `PATCH /api/budgets/:id` | `budget-routes.ts` | `200` `budgetSchema` | the same, and `404 NOT_FOUND` |
| `DELETE /api/budgets/:id` | `budget-routes.ts` | `204` | `401`, `403`, `404 NOT_FOUND` |
| `GET /api/spending?from=&to=` | `record-routes.ts` | `200` `spendingResponseSchema` | `400`, `401` |

`app.ts` registers `budgetRoutes` with `{ db }`.

### Web app

**Figures.** `budget-figures.ts`, new, pure functions that the views and the tests call:

- `spentByCategory(rows, categories)`: the spending rows with each subcategory added to its parent,
  keyed by month, top-level category and currency.
- `budgetMonth(budgets, categories, spending, month, today)`: the month's day-to-day and fixed
  budgets, sorted by name (`Intl.Collator`), each with spent, left or over, the bar's parts by
  category, and for day-to-day the pace text; the budgets set aside, with why (D7); and the summary
  per currency: all limits, spent, left with fixed costs, left for day-to-day, and per day (D12).
  Spent counts only the budget's currency; the other currencies' amounts are kept for "not counted"
  (D3).
- `budgetBreakdown(budget, categories, spentByCategory, month)`: the budget's categories sorted by
  name, each with its color class, "(archived)" when it is, and its spending this month.
- `budgetHistory(budget, spentByCategory, month)`: the six months ending at `month`, each with spent
  and "€28.60 over" or "€71.40 under", for the chart and its table.
- `paceOf(month, today)`: the day and the days in the month when `month` is today's month, else
  none.
- `selectedBudget(month, id)`: the budget the page shows for the address, or none for an id that is
  not among the budgets, so the page's choice and its redirect are tested without hooks.

**Files:**

| File | Change |
| --- | --- |
| `src/budgets.ts` | `budgetsQuery` (`['budgets']`, the same retry as `accountsQuery`), `createBudget`, `updateBudget`, `deleteBudget`, each with `fetchImpl`. `spendingQuery({ from, to })`, key `['records', 'spending', from, to]` (D8) |
| `src/budget-errors.ts` | `BUDGET_NAME_TAKEN` on the name; `CATEGORY_IN_BUDGET`, `CATEGORY_NOT_FOUND` and `CATEGORY_ARCHIVED` on the categories, the last three stale choices that refetch the categories and the budgets |
| `src/dates.ts` | `MONTH_PATTERN` from shared |
| `src/AppShell.tsx` | The Budgets tab, after Records |
| `src/App.tsx` | `budgets`, `budgets/new`, `budgets/:id`, `budgets/:id/edit` inside `RequireUser` |
| `src/BudgetsPage.tsx` | `BudgetsPage` and the props-only `BudgetsView`. Reads the budgets, the categories and the six months' spending; the spending rows carry their currency, so the accounts are not read. The heading, month arrows and New budget; the summary; a card with Day-to-day and Fixed costs; the selected budget; Set aside. The page's loading line and `LoadError` inside the page, as the other tabs. Without an id it selects the first day-to-day budget, else the first fixed one, else the first set aside. An id that is not among the budgets, as after a delete in another tab, replaces the address with `/budgets` and the same `month`, as `AccountsPage.tsx:46` does for accounts; so does `/budgets/:id/edit` |
| `src/BudgetBar.tsx` | One bar as SVG (D11, D14): the track to the limit, the parts in their categories' colors (each part's `category-orange` class sets `fill: var(--category)`), the hatch beyond, and for day-to-day the line for today. `aria-hidden`: the row's text says the same. The hatch is one `<pattern id="budget-hatch">`, drawn once by each page that shows bars and used through a class (`fill: url(#budget-hatch)` in `app.css`), so no id is made per bar |
| `src/BudgetHistory.tsx` | The six-month chart as SVG with `role="img"` and a short label, bars in `--prev` and the shown month in `--now`, the limit line, and the table of months below it, which carries the figures |
| `src/BudgetForm.tsx` | The drawer: Name; Categories, a group of checkboxes, one per active top-level expense category, with its swatch and name, sorted by name. A category in another budget is shown disabled with "In Fun money". This budget's own archived categories stay, checked and labelled "(archived)". Until the name is typed, it follows the first category chosen. "Monthly limit, EUR", read with `parseAmount` in the budget's currency; Type, Day-to-day or Fixed cost, as two radios with a hint each; Save. Edit adds "Delete budget" (`btn-danger`) with the usual confirmation. With no category to choose: "Every expense category is in a budget." or, with none at all, a link to Settings, Categories. After a save it waits for `['budgets']` to load again, then replaces the address with `/budgets/:id` and the same `month`, so the page finds a new budget (CLAUDE.md, the account drawer). After a delete it goes to `/budgets` with the same `month` |
| `src/DashboardBudgetsCard.tsx` | "Day-to-day budgets" with "All budgets", this month's day-to-day budgets with the line for today, and the design's sentence about the line. With none: "No day-to-day budgets yet." and New budget |
| `src/DashboardPage.tsx` | The new card first, before Accounts and Latest records: the design puts it in the top row, beside "Where it went", which a later phase adds |
| `src/CategoryForm.tsx` | Deleting and moving records invalidate `['budgets']`, because the cascade takes the category out of its budget |
| `src/styles/app.css` | `.pace` from the designs' `components.css`, the budget rows, the summary on `--hero`, the bar classes, the legend's `.hatch` swatch. Theme tokens only |

**The tab, top to bottom**, as `budgets.html` draws it:

- "Budgets", the month with Previous and Next, New budget.
- The summary on `--hero`: "Left for day-to-day spending" with "€35.00 a day for the 5 days until
  30 November" in the current month ("Last day of the month" on its last day, "Nothing left for the
  5 days until 30 November" when nothing is); "All budgets", "Spent", "Left with fixed costs". Each
  amount per currency, as `formatTotals` writes them ("€3,280.00 and $50.00").
- Day-to-day: the date above the line for today ("16 Dec", current month only), then one row per
  budget: its name, "€428.60 of €500.00", the bar, "€71.40 left" or "€37.90 over" (red), and "€12.40
  under today", "€3.10 ahead of today" or "Over the limit". A row is a link to `/budgets/:id`,
  `aria-current` when selected.
- Fixed costs: the same rows, without the line and the pace text.
- The legend: "Not spent yet", "Over the limit".
- The selected budget: its name, "€500.00 a month" and Edit budget; its categories, each with its
  swatch, name and this month's spending, which labels the bar's colors; the chart and table of six
  months; and "Also $50.00 in USD, not counted." when there is any.
- Set aside, a closed `<details>` when any budget is: "Fun money: its categories are all archived.
  It comes back when one is restored." or "Fun money has no categories left. Edit it to choose some,
  or delete it.", each with Edit.
- With no budgets: "No budgets yet. A budget is a monthly limit for one or more of your expense
  categories." and New budget.

At 375 px the `.pace` grid narrows as `components.css` does at 760 px, and the two cards stack.

## Steps

Each step is one commit and leaves `pnpm test`, `pnpm typecheck` and `pnpm build` passing.

1. **Tables and migration** (`feat(api): add the budgets tables`). `budgets-schema.ts`, its export,
   `pnpm db:generate`, and read `0007`: the unique constraint on `budgets` before the keys that
   need it. Apply it on Postgres 17 in a Compose project of its own, over phase 1.6 data. Table
   tests in `budgets-table.test.ts`.
2. **Budgets in the API** (`feat(api): add budgets`). `budgets.ts` in shared, `budgets.ts` and
   `budget-routes.ts` in the API, the rename of `categoriesForMerge`, and the tests below. Run a
   create, an update of the categories and a refused one on Postgres 17 over node-postgres, to see
   the base currency read by the `sql` value, `categoryIds` parsed, and the transaction roll back
   there too.
3. **Spending in the API** (`feat(api): sum spending by month and category`). The month schema and
   `spending.ts` in shared, `monthlySpending`, the route, the tests. Run it on Postgres 17 over
   node-postgres, where the sum comes back as text.
4. **The Budgets tab** (`feat(web): add the Budgets tab`). Everything in the table above except the
   dashboard card.
5. **The dashboard card** (`feat(web): show day-to-day budgets on the dashboard`).
6. **Docs** (`docs: describe budgets in the README and CLAUDE.md`).
   - **README.md:** the opening paragraph ("There are no budgets yet" goes), what a budget is, its
     categories and currency, day-to-day and fixed, and what archiving or deleting a category does
     to it.
   - **CLAUDE.md:** the first paragraph; a Budgets bullet (both tables in `budgets.ts`, the keys
     through `category_kind`, the insert-select, the transactions, the cascade, D3, D7); that
     `monthlySpending` is in `records.ts`; and that bars are SVG because of the CSP.
7. **End-to-end check** (below), then `docs: record the phase 1.7 end-to-end check`.

## Tests

No Postgres server and no jsdom, as before.

**Table** (`budgets-table.test.ts`): a limit of 0 and above `MAX_AMOUNT_MINOR` fails, and the
check's bound equals `MAX_AMOUNT_MINOR`; a lowercase currency fails; a `type` outside the list
fails, and the check's list equals `BUDGET_TYPES`; two names that differ only in case fail; a link
with `category_kind` other than `'expense'`, to an income category, to another user's category or
budget, or to a missing one fails its key; a category in two budgets fails `budget_categories_pkey`,
by that name; deleting a category deletes its link and keeps the budget; deleting a budget deletes
its links; deleting the user deletes both.

**API, budgets** (`budgets.test.ts`, `app.inject()`):

- Each route answers `401` signed out; the writes `403 INVALID_ORIGIN` without `Origin`.
- Create with one category and with three: `201` with the base currency and `categoryIds`. After
  changing the base currency, the first budget keeps its own and a new one takes the new one.
- Create refused, with no budget and no link written: an income category, a subcategory, another
  user's, a missing one (`404 CATEGORY_NOT_FOUND`); an archived category (`409 CATEGORY_ARCHIVED`);
  a category in another budget (`409 CATEGORY_IN_BUDGET`); a taken name in other case (`409
  BUDGET_NAME_TAKEN`); `currency`, `userId` or an unknown key in the body, no categories, a category
  twice, a limit of 0 (`400`). Each refused case with a valid category beside the refused one, so a
  half-written budget would show.
- Update: a new name, limit and `type`; a new set of categories, adding and removing; an archived
  category it already holds stays, a newly added archived one is `409` and nothing changes; a
  category of another budget is `409` and nothing changes; another user's budget is `404`.
- Delete: `204`, then `404`; another user's `404` and still there.
- The list has budgets with archived categories and with none. Deleting a category takes it out of
  its budget; a merge does too, and the target's budget is unchanged.

**API, spending** (`spending.test.ts`):

- Expenses add, refunds subtract, income and transfers are left out.
- Rows per month, per record category (a subcategory is its own row), per account currency.
- The range: both months included, the day before `from` and the day after `to`'s last day left
  out, a February in a leap year.
- Another user's records never appear. Records on an archived account and in an archived category
  count.
- `400` for a malformed month, `to` before `from`, 13 months, month `0000-01`.
- With the text parser for `int8` (`createTestDatabase(undefined, { parsers: { 20: … } })`), the
  amounts are numbers.

**Shared:** the input schemas are strict; categories at least one, at most `MAX_BUDGET_CATEGORIES`
and each once, also through `updateBudgetInputSchema`, which accepts `{}`; `type` only from
`BUDGET_TYPES`; the month schema; the 12-month limit; the response schemas convert with
`z.toJSONSchema`.

**Web** (Node, `renderToStaticMarkup` inside `MemoryRouter`):

- `spentByCategory`: subcategories added to the parent; currencies apart.
- `budgetMonth`: a budget of several categories adds them; spent, left, over; the bar's parts at 0,
  below, at and above the limit, and capped; a category with more refunds than expenses; pace ahead,
  under and over; today's day, the last day of the month, a month that is not today's; per day over
  the days after today, rounded down, "Last day of the month" on the last one, and "Nothing left"
  when what is left is not above zero; sums per currency; budgets set aside for each reason; "not
  counted" amounts.
- `selectedBudget`: the id's budget; without an id, the first day-to-day, fixed or set-aside one;
  none for an id that is not among the budgets, which the page turns into a redirect.
- `budgetBreakdown` and `budgetHistory`: order, archived labels, six months across a year's end.
- Fetchers: each method and path, `PATCH` and `POST` with bodies, `DELETE` without `content-type`,
  the spending key under `['records']`.
- Error messages: each new code.
- `BudgetsView`: the summary, both groups, a red "over" row and no other red text, the selected
  budget with its categories and table, "not counted", Set aside, the empty state, loading and
  error.
- The drawer: the checkboxes (active, top-level, expense), another budget's category disabled with
  its name, this budget's archived category kept, the name following the first category, the limit
  label with the currency, the two types, Delete only when editing, the two empty states.
- `DashboardBudgetsCardView`: rows, the line only for the current month, the empty state.
- No `style=` in any of them.

## End-to-end check

Run in Docker (`docker compose up --build`) in a Compose project of its own, signed in as a user
with accounts in EUR and USD, the suggested categories and records over the last seven months.

1. `migrate` exits 0 with eight migrations recorded. `\d budgets` and `\d budget_categories` show
   the keys and checks.
2. New budget with Food alone, day-to-day: the name becomes "Food". €500.00. Saving closes the
   drawer onto the new budget, selected. The tab shows the spent amount the Records tab gives for
   Food this month, expenses less refunds, its subcategories included.
3. New budget "Fun money" with Leisure and Shopping, €300.00: the bar has two colors, and the
   selected budget lists both with their spending, which add up to the row's.
4. Food is shown disabled in the drawer as "In Food". With curl, adding it to Fun money answers
   `409 CATEGORY_IN_BUDGET`, and Fun money is unchanged.
5. A Leisure expense on the USD account: the budget does not change, and the selected budget says
   "Also $… in USD, not counted."
6. Housing, €1,200.00, fixed: listed under Fixed costs, without the line. The summary adds all three.
7. Add an expense that takes Food over: the bar is hatched past the limit, the text is red and says
   "over", and nothing else on the page is red.
8. The line for today sits at today's share of the month; "ahead of" and "under today" match a
   calculation by hand. The per-day amount shares what is left over the days after today.
9. Previous month: no line, no per-day amount; the six months move with it.
10. Edit Fun money: take out Shopping, rename it. Edit Food's limit: the bars and the six months use
    the new limit. Delete Housing's budget: the page goes to the budgets of the same month. Open
    Housing's old address, and its `/edit`: both go back to `/budgets`, keeping the month.
11. A subcategory or an income category is not offered, and with curl answers `404
    CATEGORY_NOT_FOUND`.
12. Archive Leisure in Settings: Fun money stays, with "Leisure (archived)". Archive Food: the Food
    budget moves to Set aside. Restore both.
13. Delete a category in a budget by moving its records: it leaves the budget, and a budget left
    with none shows under Set aside.
14. The dashboard's Day-to-day budgets card matches the tab, and All budgets opens it.
15. With a second user's cookie and `Origin`: `PATCH` and `DELETE` on the first user's budget answer
    `404`; a budget with the first user's category answers `404 CATEGORY_NOT_FOUND`; the spending
    has none of the first user's records. Without `Origin`, the writes answer `403`.
16. No Content-Security-Policy violations in light and dark. At 375 px, no horizontal scroll on the
    Budgets tab and the dashboard.
17. `docker compose logs api` has no names, descriptions or amounts.

In development, repeat 2, 3, 10 and 12 on port 5173, where `StrictMode` runs effects twice.

### Result of the check

Run on 2026-12-16, after steps 1 to 6, in a Compose project of its own (`-p e2e17`, its own env
file, port 18087, sign-up open), so the `extracker` volume and `.env` were not used. The database
was started first and migrations `0000` to `0006` were applied to it. Two users were then given
three accounts (EUR and USD), the suggested categories and 69 records over June to December 2026
through the API of this branch, which ran from source over node-postgres on Postgres 17. The
project was then built with `docker compose up --build`, so `migrate` met that data. The browser
was headless Chrome, driven over the DevTools protocol by scripts that are not in the repository.

| Item | Result |
| --- | --- |
| 1 | `migrate` exited 0 and eight migrations are recorded (seven before). `\d budgets` and `\d budget_categories` show the primary keys, `budgets_user_id_key`, `budgets_user_name_key`, the limit, currency and `type` checks, the `category_kind` check, and both keys on `ON DELETE CASCADE`. Users, accounts, categories and records read the same before and after, with their checksums. Step 1 had also applied `0007` on a scratch Postgres 17 |
| 2 | Passed. The name became "Food"; saving closed the drawer onto the budget, selected. €219.00 of €500.00 equals the records, expenses less refunds, with the subcategories |
| 3 | Passed. The bar was olive (Leisure) then green (Shopping), and the two lines in the breakdown add up to the row's |
| 4 | Passed. Food showed as "In Food" and Leisure and Shopping as "In Fun money", disabled. With curl, adding Food to Fun money answered `409 CATEGORY_IN_BUDGET` and Fun money was as before |
| 5 | Passed. A Leisure expense of US$35.00 on the USD account left the row as it was and added "Also US$35.00 in USD, not counted." (en-IE writes `US$`, not `$`) |
| 6 | Passed. Housing is under Fixed costs with no line and no pace text. The summary read €2,000.00 of limits, €1,570.49 spent and €429.51 left, which adds the three |
| 7 | Passed. Food at €519.00 of €500.00, after a €300.00 shop: hatched past the limit, "€19.00 over", and "Over the limit" as its pace. The only red texts were the ones that say over, and the only red fill was the hatch stripe |
| 8 | Passed, by hand from the records on 16 December. The line stands at 16/31 of the track (39.7%) with "16 Dec" above it. Food's pace is €258.06, spent €219.00: "€39.06 under today". The per-day amount is €28.63 for the 15 days until 31 December (€429.51 shared). After a €40.00 concert, Fun money had spent €191.49 against a pace of €154.84: "€36.65 ahead of today". The line ends with the last day-to-day row |
| 9 | Passed. November has no line and no per-day amount, and the six months read June to November from the records |
| 10 | Passed. The drawer started with the budget's own values and categories ticked. Fun money became Treats with Leisure only, and its six months were Leisure's alone. Food at €600.00 changed its row, bar and six months (September: over before, under now). Deleting Housing's budget went to `/budgets?month=2026-11`; its old address and its `/edit` went there too. The Housing category and its records were untouched |
| 11 | Passed. The drawer offered top-level expense categories only. With curl a subcategory, Income and Salary answered `404 CATEGORY_NOT_FOUND`, and nothing was written |
| 12 | Passed. Archiving Leisure, with Shopping in Treats too, kept the budget with "Leisure · archived", and its spending still included Leisure. Archiving Leisure when it was Treats' only category set the budget aside, closed, with the reason, and out of the bars. Archiving Food moved the Food budget to Set aside. Both were restored |
| 13 | Passed. Leisure merged into Health left Treats, which kept Shopping. Shopping merged too: Treats had no category (`categoryIds: []`) and showed under Set aside. The moved records counted under Health |
| 14 | Passed. The dashboard card has the same day-to-day rows, colors, "left" texts and line as the tab, is the first card, and All budgets opens the tab. Its line ends with the row, above the sentence under it |
| 15 | Passed. The second user's `PATCH` and `DELETE` answered `404` and nothing changed; a budget with the first user's category answered `404 CATEGORY_NOT_FOUND` and none was written; the spending had only the second user's €777.00. Without `Origin`, the writes answered `403` |
| 16 | No Content-Security-Policy violation, page exception or console error in light and dark. At 1280 and 375 px, no horizontal scroll on `/` and `/budgets` in either theme. The console's only errors were the two `409`s the script asked for (deleting a category that has records, before the move panel) |
| 17 | 1,664 lines in `docker compose logs api`, 831 of them requests, 176 of those on `/api/budgets`, and none of the budget names, record descriptions or email addresses that were typed. The URLs carry months only |

On the dev server (Vite on port 5173 with `StrictMode`, the API from source on the same Postgres 17),
the whole browser script ran for a newly seeded user and every check passed except the last one,
which also counts console errors: it saw a `404` for `/favicon.ico`. The app has no favicon, and
nginx answers that address with `index.html`, so Compose does not show it. Nothing on this branch
touches it.

The first run in Compose passed 48 of 53 checks. Five were wrong in the script: `US$35.00` written
as `$35.00`, two reads of a closed `<details>` with `innerText`, which leaves out what is inside
(use `textContent`), and a console check that did not expect the two `409`s. The screenshots showed
one real defect: the line for today ran past the last row, and on the dashboard over the sentence
below the card's bars. The overlay SVG fell back to 150 px because its grid row was not definite.
`9ec00f2` gives the row `minmax(0, 1fr)`, and the script now measures the line against the last
row on both screens. The run above is the second one, on a newly seeded pair, since the first
pair's categories had been merged away.

Items 12 and 13 depend on order: after item 10 took Shopping out of Treats, Treats holds Leisure
alone, so archiving Leisure sets the budget aside. Shopping was added back first to check that a
budget with a second category stays. The plan's item 12 is read that way.

### Deviations from the plan

- `BUDGET_TYPES` was added to shared in step 1, with the table, not in step 2, because the table's
  `CHECK` test keeps the list equal to it.
- `categoriesForMerge` became `categoriesById` and `MergeCategory` became `CategoryFacts`, as the
  plan said.
- `monthlySpending` sorts its rows in JavaScript, because Postgres and PGlite sort text
  differently (CLAUDE.md).
- `MONTH_PATTERN` is re-exported from the web app's `dates.ts`, and the month switch of the
  Records tab was moved to `MonthNav.tsx` so both tabs use one.
- The six-month chart draws the shown month in category colors, not in `--now`, so the colors keep
  their meaning in every chart (the designs' own rule).
- The hatch is `fill="url(#budget-hatch)"` as an SVG attribute, not a CSS class: `url(#id)` in an
  external stylesheet is not reliable across browsers.
- A budget row is a link to the budget.

**Not verified:** any browser other than Chrome, a real phone (375 px was an emulated viewport), a
screen reader, and the person's own `.env` and data. The invalidation of `['budgets']` after a
category is deleted or merged (`CategoryForm.tsx`) has no unit test, since there is no jsdom: items
12 and 13 are its only check. The web build warns that `index` is 556 kB; the warning was not
compared with the build before this phase.

## Risks

- **The limit rewrites the past** (D4). Raising Food's limit in December makes October look under
  budget. If people want past months kept, a `budget_limits (budget_id, from_month, limit_minor)`
  table can come later without changing the routes' shape.
- **Changing a budget's categories rewrites the past too.** Taking Shopping out of Fun money takes
  Shopping's past spending out of Fun money's six months. It follows from D4, and the same later
  table could hold it.
- **Spending in another currency is not counted** (D3). A person who spends from several currencies
  sees only part of a budget against its limit; the selected budget says how much is left out.
  Exchange rates would let it count.
- **A changed base currency leaves old budgets in the old one** (D3). The summary then lists two
  currencies. Deleting and making the budget again moves it.
- **Moving a category's records does not move its budget** (D7). After merging Food into Shopping,
  Food's past spending counts in Shopping's budget, if Shopping has one, and Food's budget loses
  Food. Set aside shows a budget left with no categories.
- **"Today" is the browser's date** (D12). Two devices in different time zones can draw the line a
  day apart around midnight, as the dashboard's 30 days already do.
- **A budget shows in months before it was made** (D4). The six months of a new budget compare old
  spending with today's limit, which is what the design's chart shows.
- **Two more transactions** (D10). Inside them only `tx` is used, and nothing is caught there;
  PGlite hangs on a query on `db` and throws on a caught error. Adding the same category to two
  budgets at once, from two tabs: the second insert fails `budget_categories_pkey`, and that
  budget's request rolls back with `409 CATEGORY_IN_BUDGET`.
- **The spending sum reads every expense of the range** (D8). Twelve months is the most one request
  asks, over `records_user_date_idx`. If it grows slow, a sum per month can be kept in a table.
- **For later phases.**
  - **Analytics** reads `GET /api/spending` and adds subcategory breakdowns from its rows.
  - **Splits:** spending sums the split lines instead of the record's category.
  - **Exchange rates:** spending in other currencies can be converted and counted, and the "not
    counted" line goes.
