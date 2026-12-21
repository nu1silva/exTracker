# CLAUDE.md

exTracker is an open-source, multi-user personal expense tracker (AGPL-3.0-only). So far people
can sign up, sign in and out (Better Auth, sessions in Postgres), keep a list of money accounts
(name, institution, type, currency, opening balance), keep categories and subcategories in Settings
(new users start with a suggested set), record expenses, income, refunds and transfers between
their accounts (the Records tab, and Add record in the header), and change their profile, theme and
password or delete their user in Settings. An account's balance is its opening balance plus its
records. An account at a zero balance, or a category, can be archived: it leaves the record form and
keeps its records. A category with records is deleted by moving them to another one. Budgets (the
Budgets tab and a dashboard card) give one or more expense categories a monthly limit and show what
is left each month. Analytics (the Analytics tab, and Where it went on the dashboard) shows income
against expenses, spending by category and the balance over time, in one currency at a time. The
dashboard's overview gives a month's total balance by day, its money in and out, and its spending
against the month before.
[README.md](README.md) covers running the stack, every environment variable and
the migration steps. This file covers what you need to change the code.

## Commands

You need Node 26 (`.nvmrc`) and pnpm 12.23.0. `engineStrict` is on, so pnpm refuses to run on
an older Node. Run `nvm use` first.

```sh
pnpm install
pnpm test                                             # Vitest, every package. No database server needed
pnpm typecheck                                        # tsc -b, every package
pnpm build
pnpm --filter @extracker/api test test/health.test.ts # one test file
pnpm --filter @extracker/web test -t "rejects other"  # tests whose name matches
pnpm dev:api                                          # needs Postgres 17, and DATABASE_URL, AUTH_SECRET, APP_URL in .env
pnpm dev:web                                          # http://localhost:5173, proxies /api to the API
pnpm db:generate                                      # after changing a table in apps/api/src/db
pnpm auth:generate                                    # after changing Better Auth's options; then db:generate
pnpm auth:check                                       # after upgrading Better Auth
pnpm user:reset-password <email>                      # set a user's password, end their sessions
pnpm demo:seed [reset|remove]                         # demo user with 3 months of data (README: Demo data)
docker compose up --build                             # full stack on http://localhost:8080
```

## Layout

| Path | Contents |
| --- | --- |
| `apps/api` | Fastify 5 API, Better Auth 1.7, Drizzle ORM schema and SQL migrations (`drizzle/`) |
| `apps/web` | React 19 app with Vite 8, React Router 8 and TanStack Query 5. nginx serves it in Docker |
| `packages/shared` | Zod 4 schemas and the types inferred from them, used by both apps |
| `docs/designs/v1` | Clickable HTML screen designs. Not built or shipped |

## How the pieces fit

- **One contract, in `packages/shared`.** Request and response shapes are Zod schemas in
  `packages/shared/src`, exported from `index.ts`. The API turns them into Fastify response
  schemas with `toResponseSchema()` (`z.toJSONSchema` with `target: 'draft-7'`, dropping
  `$schema`; `apps/api/src/response-schema.ts`). The web app parses responses with the same
  schema. Put new shapes here, not in one app.
  - Build response schemas from plain pieces. `z.toJSONSchema` throws on a transform, so a
    response schema that reused a trimming input piece would stop `buildApp` (`accountSchema` has
    `institution: z.string().nullable()`, not `institutionSchema`).
  - Request bodies are the other way round: parse them in the handler with `parseBody(schema,
    body)` (`http-error.ts`), not as Fastify JSON Schema. `z.toJSONSchema` drops refinements, so
    Fastify would accept what the schema refuses. Use strict objects, so a body cannot set
    `userId`, or `currency` on an edit.
- **Shared loads from source in dev and tests.** `packages/shared` exports a custom
  `@extracker/source` condition that points at `src/index.ts`. The API's dev scripts
  (`node --conditions=@extracker/source`), both Vitest configs and Vite all use it, so nothing
  needs building first. `pnpm build` and Docker use `dist/`. Any new tool or entry point that
  imports shared needs the same condition.
- **Node runs the TypeScript directly** in dev (`node --watch src/server.ts`). That is why
  `tsconfig.base.json` sets `erasableSyntaxOnly` and `verbatimModuleSyntax`:
  - no `enum`, `namespace` or constructor parameter properties;
  - use `import type` for imports that are only types;
  - write relative imports with the `.ts` extension. The build rewrites them to `.js`.
- **The API gets its outside services as arguments.** `buildApp(dependencies, options)` in
  `apps/api/src/app.ts` takes them (`checkDatabase`, `auth` and the `config` it needs), and
  `server.ts` passes the real ones. Tests pass what the routes need (a PGlite database for Better
  Auth, a stub `checkDatabase`) and call `app.inject()`, so no test needs a Postgres server.
  Follow this for new routes and services. `db` is the Drizzle client, a `DrizzleDb`.
- **A user's data is queried by its owner in the same statement.** A query lives in the file of
  its statement's table (`accounts.ts` for statements on `accounts`, `records.ts` for `records`), and
  a subquery goes with its statement: the balance sums read `records` inside the statement on
  `accounts`, so they are in `accounts.ts`. Each has `user_id = $user` beside the other conditions,
  never a load followed by an owner check. Someone else's row then looks like a missing one: `404`, not `403`.
  Take the user from `signedInUser(request)`, never from the body. Do the same for new tables.
  Our own queries on `users` are in `apps/api/src/users.ts` (`updateUserSettings`, behind
  `PATCH /api/me` in `me-routes.ts`); Better Auth makes the rest. `/api/me` has no id in its path,
  so no request can name another user.
- **Categories** are two levels in one table, `categories`: a category, and subcategories whose
  `parent_id` points at it. Every query on it is in `apps/api/src/categories.ts`, owner-scoped like
  the accounts. A subcategory never moves.
  - A composite foreign key `(user_id, kind, parent_id)` keeps a subcategory with its parent's
    owner and kind. The table would accept a third level: what keeps two is the insert-select in
    `createCategory`, which only finds a top-level parent of the same user.
  - Names are unique within a parent, ignoring case, through two partial unique indexes
    (`categories_top_name_key`, `categories_sub_name_key`). Both map to `409 CATEGORY_NAME_TAKEN`.
    "Other" can be under Food and under Shopping, so every screen that names a subcategory must show
    its parent ("Food › Other"), never the name alone.
  - A color is a key (`orange`, never a hex value) and only top-level expense categories have one
    (`categories_color_rule_check`). `app.css` maps each key to a theme token with a class
    (`category-orange` sets `--category`); income uses `--in`, and a subcategory takes its parent's
    class. A color always has its name beside it. The `CHECK` lists for kinds and colors are
    written out in the table file, with a test that keeps them equal to `CATEGORY_KINDS` and
    `CATEGORY_COLORS`.
  - The sign-up hook (`databaseHooks.user.create.after` in `createAuth`, given `onUserCreated`)
    adds the suggested set after sign-up commits. It must catch its own errors: the user, the
    password and the session are committed by then, and a throw would answer sign-up with an error
    and no cookie. `POST /api/categories/defaults` adds the set for an empty list. Every test that
    signs up starts with 24 categories; `signUpEmpty` in `categories.test.ts` clears them.
  - Records refer to categories with `ON DELETE NO ACTION`, not `RESTRICT`: PGlite (Postgres 18)
    reports `23001` for `RESTRICT` where Postgres 17 reports `23503`. A category or subcategory
    with records answers `409 CATEGORY_HAS_RECORDS`, and is deleted with the merge (below).
- **Records** are one row each in `records` (`records-schema.ts`), a transfer included, so every rule
  but the date one is a `CHECK` or a key on that row and no write needs a transaction. Every
  statement on it is in `apps/api/src/records.ts`, owner-scoped like the others. In the code the type
  is `MoneyRecord`, never `Record`, which TypeScript already has.
  - **Keys tie a record to its owner's rows.** `(user_id, account_id)` and `(user_id,
    to_account_id)` reference a unique `(user_id, id)` on `accounts`, and `(user_id, category_kind,
    category_id)` references the one on `categories`, so another user's account or category, and an
    income category on an expense, fail in the table too. All three are `ON DELETE NO ACTION`, for
    the reason above: an account or a category with records answers `409 ACCOUNT_HAS_RECORDS` or
    `CATEGORY_HAS_RECORDS`. Deleting a user still works, because `records.user_id` cascades.
  - **`category_kind` copies the category's kind** (`expense` for an expense and a refund, `income`
    for income, null for a transfer) so a key can check it. `records_shape_check` keeps it true and
    holds the shape of each kind. It tests `category_kind` for null before comparing it: a null
    comparison lets a `CHECK` through and a key is not checked while a column is null.
  - **Amounts are positive** (`records_amount_check`, 1 to `MAX_AMOUNT_MINOR`) and the kind gives the
    direction: an expense and a transfer out lower a balance, an income, a refund and a transfer in
    raise it. A transfer's `amountMinor` is what left and `toAmountMinor` what arrived; one currency
    means the same amount, and the API fills it in.
  - **A record's date is after both accounts' opening dates**, which a `CHECK` cannot see, so the API
    keeps it: `accountsForRecord` reads the accounts for the write (`409 BEFORE_OPENING_DATE`), and
    `updateAccount` refuses an opening date on or after a record in the same statement as the update
    (`409 RECORDS_BEFORE_OPENING_DATE`). A date is at most a year after today (`latestRecordDate` in
    shared; the form and the API both use it).
  - **The balance is an expression**, `balanceMinor` in `accounts.ts`: the opening balance plus two
    correlated sums over `records`, one per account column, each over `date > opening_date`. In a
    select from one table Drizzle drops the table name from columns written directly in a selected
    `sql`, so each sum is its own nested `sql` (`sentSum`, `receivedSum`): inline,
    `"account_id" = "id"` would compare two columns of `records`. `sum()` over `bigint` returns
    `numeric`, which both drivers return as text, so the expression needs `.mapWith(Number)`.
  - **`balancesAt`** (`GET /api/balances?at=2026-10-31,2026-11-30`) is in `accounts.ts` beside it:
    `balanceThrough(upTo)` is the same expression with each sum also stopping at a date, and the
    dates are joined in as one `values` list (`d.on_date`), so one statement answers every date. The
    Accounts tab's balance has no date, so it still counts records dated ahead. An account has a
    row only from its opening date, and at most 32 dates are asked (`MAX_BALANCE_DATES`: a month's days and the end of the month before).
  - The `CHECK` lists for kinds and amounts are written out in the table file, with tests that keep
    them equal to `RECORD_KINDS` and `MAX_AMOUNT_MINOR`.
- **Archiving.** `accounts` and `categories` have `archived_at`, null while active. Responses carry
  `archived: boolean`, never the time, and the API returns every row: the web app chooses what to
  show (`activeAccounts`, `categoryTree`'s `archived` list, `categoryOptions`). `POST …/:id/archive`
  and `…/restore` are idempotent: archiving sets `coalesce(archived_at, now())`.
  - **An account is archived only at a zero balance**, checked in the update's own `where`
    (`409 ACCOUNT_NOT_EMPTY`). Its records are frozen (D5): `touchesArchivedAccount` in `records.ts`
    is an `exists` on either account of the row, in the `where` of every update and delete, and
    `checkInput` refuses an archived account for a new record. Freezing keeps the balance at zero. A
    rename still works, but `updateAccount` refuses a new opening balance or date (both
    `409 ACCOUNT_ARCHIVED`). The totals keep archived accounts.
  - **A category is archived in effect when it or its parent is** (D9): archiving a category leaves
    its subcategories' rows alone, so restoring it brings them back as they were.
    `categoryForRecord` joins the parent (`alias(categories, 'parent')`). A new record cannot use a
    category archived in effect (`409 CATEGORY_ARCHIVED`), but a changed record may keep the one it
    has: `replaceRecord` adds `category_id = $same` to its `where` instead of refusing. An archived
    category takes no new subcategory: `createCategory` finds only an active parent.
  - **Names stay taken while archived** (D3), because the unique indexes do not look at
    `archived_at`. The name-taken messages say so.
  - **The merge** (`POST /api/categories/:id/merge`, `{ intoId }`) moves the records of a category
    and its subcategories to an active category of the same kind, then deletes them. It is in
    `apps/api/src/category-merge.ts`, the first `db.transaction` in the API, so a failure leaves
    every record where it was. It is a file of its own because it needs statements on `records`
    (`moveCategoryRecords`) and on `categories`, which each stay in their table's file. A missing
    or another user's target answers `404 CATEGORY_NOT_FOUND`, an archived one
    `409 CATEGORY_ARCHIVED`, and one of the other kind, the category itself or one of its own
    subcategories `400 INVALID_INPUT` on `intoId`.
- **Budgets** are two tables, `budgets` and `budget_categories` (`budgets-schema.ts`), and every
  statement on both is in `apps/api/src/budgets.ts`, an exception to one file for each table: the
  link rows only ever change with their budget, in its transactions. Owner-scoped like the others,
  so another user's budget is `404`.
  - **A budget holds top-level expense categories**, each with its subcategories, and a category is in
    one budget at most (the link table's primary key is `(user_id, category_id)`: `409
    CATEGORY_IN_BUDGET`). Names are unique per user, ignoring case (`budgets_user_name_key`: `409
    BUDGET_NAME_TAKEN`). `type` is `day_to_day` or `fixed`, a `CHECK` written out in the table file
    with a test that keeps it equal to `BUDGET_TYPES`.
  - **Keys tie a link row to its owner's rows**, as records do: `(user_id, budget_id)` references a
    unique `(user_id, id)` on `budgets`, and `(user_id, category_kind, category_id)` references
    `categories_user_kind_id_key`, with `category_kind` always `'expense'` (a `CHECK`), so an income
    category or another user's category fails in the table. Both keys are `ON DELETE CASCADE`.
    The table cannot see `parent_id`, so the insert-select in `addCategories` keeps the level: it
    finds only this user's active top-level expense categories, and fewer rows than ids means one was
    refused (`404 CATEGORY_NOT_FOUND`, or `409 CATEGORY_ARCHIVED`), found out by `refusal`.
  - **A budget is written in one transaction** (`createBudget` and `updateBudget`, the second and
    third `db.transaction`): the budget row and its category rows, so a refused category leaves
    nothing behind. Inside it use only `tx`, and catch nothing; the `try` is around the transaction.
  - **The currency is the base currency when the budget is made, and stays** (D3). It is read by a
    subquery in the insert's `values`, and the request has no `currency` (the schema is strict).
    Spending in other currencies is not added to the budget; the web app lists it ("not counted").
  - **Archived categories stay in their budget and still count** (D7), because their records can be
    edited. A budget whose categories are all archived, or that has none, is set aside by the web app
    (`budgetMonth`'s `setAside`): the API returns every budget. Deleting a category, also by merging
    it, takes it out of its budget by the cascade and the budget stays, so `CategoryForm.tsx`
    invalidates `['budgets']` after both.
  - **Category totals** are `GET /api/category-totals?from=2026-06-01&to=2026-11-30`,
    `categoryTotals` in `records.ts`: one row per month, account, currency, `categoryKind` and
    category. An expense category's amount is its expenses less its refunds, an income category's is
    its income, and transfers are left out. `from` and `to` are dates, at most a year apart
    (`withinAYear` in shared). Subcategories are rows of their own; the web app adds them to their
    parent (`spentByCategory` in `budget-figures.ts` for the budgets, `categorySpending` in
    `analytics-figures.ts` for Analytics), and adds the accounts of one currency. It sums `bigint`,
    so it needs `.mapWith(Number)`. Its query key is under `['records']`, so every record change
    reloads it.
  - **Bars and the six-month chart are SVG** with percentage attributes and classes (`BudgetBar.tsx`,
    `BudgetHistory.tsx`), because the Content-Security-Policy refuses `style="…"` and the design sets
    every width with one. The hatch is one `<pattern id="budget-hatch">` (`BudgetHatchDefs`), drawn
    once per page, so a page that shows bars must render it. The line for today is SVG too
    (`PaceMarker`). Pace is rounded in integers (`roundDiv`), and money is never a float there.
  - The forms are drawers at `/budgets/new` and `/budgets/:id/edit` and keep `?month=`
    (`budget-address.ts`). An id that is not among the budgets, also under `/edit`, is replaced by
    `/budgets`.
- **Analytics** is the tab at `/analytics` and the dashboard's Where it went card. Both read
  `categoryTotalsQuery` (`totals.ts`) and `analytics-figures.ts`, which holds every figure as a pure
  function; `balancesQuery(dates)` has its key under `['accounts']`, so a record or an account change
  reloads it.
  - **One currency at a time** (`scopeOf`): the menu is "All accounts in EUR" for each currency, then
    the accounts, and the rows the API sends per account are filtered in the web app, so changing it
    needs no request. Archived accounts count in "All accounts". The dashboard has no menu and shows
    `defaultCurrency`, and lists what other currencies spent as not counted, as the budgets do.
  - **A period is at most 12 months and ends today** when it includes this month (`analyticsPeriod`).
    The address holds the period, the month selected and the account or currency
    (`analytics-address.ts`); a value that is not valid falls back. Chart or table, and the open
    category, are page state. The month before is counted to the same day for this month
    (`comparisonRange`).
  - **Charts are SVG with percentage attributes and classes**, as the budgets' are. The axes step by
    1, 2 or 5 × 10ⁿ whole major units, at most five (`axisSteps`). The balance line is one `<path>`
    in a stretched `viewBox` with `vectorEffect="non-scaling-stroke"`, which has no percentages, so
    its dot is a `<circle>` in a second SVG over it: in the stretched one it would be an ellipse.
  - **Records has a Category filter** (`category` in the address, `categoryFilterOptions`): a
    category matches its subcategories' records. "See these records" links to it.
- **The dashboard's overview** (`Overview.tsx`, `SpendingAgainstCard.tsx`) reads `GET /api/balances` for
  each day of the month and `GET /api/daily-totals?from=&to=` (`dailyTotals` in `records.ts`, beside
  `categoryTotals`): one row per day, account and currency with `incomeMinor` and `expenseMinor`
  (expenses less refunds, transfers left out), at most 62 days apart (`MAX_DAILY_TOTALS_SPAN_DAYS`,
  `withinDays` in shared). Both sums need `.mapWith(Number)`. The figures are pure functions in
  `overview-figures.ts`.
  - **The month and the day are in the address** (`?month=2026-10&day=12`, `readDashboardAddress`); a
    value that is not valid, a month after this one or before the first account's, or a day that
    does not count, falls back (`dashboardMonth`). `DashboardPage` reads today once and passes the
    result (`shown`) to the cards. Where it went, Day-to-day budgets, the overview and Spending
    against take it; Accounts and Latest records do not.
  - **A month counts to today** when it is the current one, and the whole month otherwise (`countedDays`).
    The balance line, the facts and the running totals stop there, so they can differ from the
    Accounts tab, which counts records dated ahead.
  - **One currency** (`defaultCurrency`, no menu): other currencies' balances are listed as "not
    counted". The overview does not wait for the budgets: its fourth fact (`leftForDayToDay`) is only
    there when they loaded.
  - **The balance line is a step line** (`stepChart`): `M0 y V… H1 V… H2…` in a `viewBox` that is a
    month's columns wide, so each day's step lies over its day button (`days-28` to `days-31` are
    classes, since a style would be refused). Its axis (`balanceAxis`) does not start at zero. The dot,
    band and labels are SVG with percentages, as in `BalanceChart`.
  - **Spending against follows the overview's day** (`shown.day`), so there is one control. It shares
    the overview's daily totals request, and the month before is whole.
- **Money is `bigint` minor units**, sent as JSON integers whose names end in `Minor`
  (`openingBalanceMinor`, `balanceMinor`). One amount is at most `MAX_AMOUNT_MINOR` (10^13 − 1).
  A currency's decimals come from the ISO 4217 table in `packages/shared` (`currencyMinorUnits`),
  not from `Intl`, which disagrees (HUF has none there, two in ISO). Never use floating point:
  `apps/web/src/money.ts` builds a decimal string from the integer and gives that to `Intl`, and
  `parseAmount` reads typed text back to an integer.
  - An `sql` expression over a `bigint` column needs `.mapWith(Number)`: node-postgres returns
    `bigint` as text, so without it the totals concatenate and the route answers 500 on a real
    server, while PGlite passes. `createTestDatabase(undefined, { parsers: { 20: … } })` gives
    PGlite the text behaviour; `accounts.test.ts` uses it.
- **Better Auth is built by `createAuth({ database, config, onUserCreated })`** in `apps/api/src/auth.ts`. The
  server and the reset command use `createDatabaseAuth()` (Drizzle on Postgres). Both it and the
  tests get the adapter from `drizzleAuthAdapter()`, so they use the same options.
  Better Auth turns its own origin check off when it detects a test run; `createAuth` sets
  `disableOriginCheck: false` so the tests check what production does. Keep it.
  - **Better Auth's `/update-user` is off** (`disabledPaths`). It checks nothing about the name, so
    it would be a second, unchecked way to change it. `PATCH /api/me` replaces it. `baseCurrency`
    and `locale` stay `input: false`, so sign-up cannot set them and `update-user` could not.
  - **The `hooks.before` in `createAuth` must stay.** Better Auth's `/delete-user` deletes without
    a password when the session is less than a day old (`freshAge`), so anyone at an unlocked
    device could erase a user. The hook refuses it unless the body has a password
    (`400 PASSWORD_REQUIRED`). A rate-limit rule allows 3 tries per 10 s, as `/change-password`
    has by default. Both run only when `NODE_ENV` is `production`, so tests cannot reach the `429`.
    Deleting a user also deletes their money accounts, categories and records, because
    `accounts.user_id`, `categories.user_id` and `records.user_id` cascade.
- **API tests run on PGlite**, Postgres compiled to WebAssembly, so they need no server.
  `await buildTestApp()` in `apps/api/test/support.ts` gives each test its own copy of a database
  that has every migration applied, and closes it with the app. Remember:
  - PGlite is Postgres 18 and production runs 17, so do not use SQL that is new in 18 (for
    example `uuidv7()`). Migrations meet Postgres 17 only when you run them on a real server
    (`docker compose up --build`, or `pnpm db:migrate`), so do that after adding one. Without
    `--build`, Compose keeps the old `migrate` image, which does not have the new migration.
  - PGlite has one connection. Inside `db.transaction()`, use only `tx`. A query on `db` waits for
    the transaction to end, so it hangs in the tests (a test timeout after 5 s, then a hook timeout
    after 10 s) and runs outside the transaction in production.
  - The tests silence Better Auth's logger. Most database errors still print, but the ones Better
    Auth catches itself, such as a failing insert of the user row, are hidden. Run
    `TEST_LOG_LEVEL=error pnpm test` to see them.
  - Text sorts by code point on PGlite and by `en_US.utf8` in production, so `ORDER BY` on text
    differs. `lower()`, equality and `ILIKE` agree.
  - PGlite runs one statement at a time, so a test cannot reproduce two requests racing in the
    database. An error caught inside `db.transaction` makes the commit throw on PGlite, while
    Postgres rolls back silently: rethrow inside transactions.
  - One `db.execute` on PGlite takes one SQL command (`42601` otherwise): a test that creates a
    function and its trigger needs two calls.
  - Raw `db.execute` returns `int8` as a number on PGlite and as a string on node-postgres; typed
    Drizzle selects agree. Read database errors from `cause.code` and `cause.constraint`, not with
    `instanceof`: the class differs.
  - Call `buildTestApp()` inside a test or `beforeEach`, never `beforeAll` or in concurrent tests
    (`describe.concurrent`, `it.concurrent`): it closes its database with the global
    `onTestFinished`. The suite also needs Vitest's default `isolate: true`.
- **Protected routes use `{ preHandler: app.requireSession }`** (`apps/api/src/session.ts`), then
  `signedInUser(request)` for the user. It answers 401 without a session, passes on the cookie
  Better Auth sends when it extends a session, and refuses any write (not `GET`, `HEAD` or
  `OPTIONS`) whose `Origin` is not `APP_URL` with `403 INVALID_ORIGIN`. Scripts such as `curl`
  must send `Origin` on writes.
- **Errors are `{ code, message }`** (`apiErrorSchema` in shared), the shape Better Auth uses, so
  the web app reads every error one way. The error and not-found handlers in `app.ts` keep
  Fastify's own errors in that shape too. A route throws `httpError(status, code, message)`.
- **Log errors as `{ err }`**, as in `request.log.error({ err })`. The logger's `err` serializer is
  `cleanError` (`apps/api/src/log.ts`), which drops the SQL parameters and Postgres `detail` that
  hold what people typed: names, amounts, and on sign-up the email and the password hash. Better
  Auth's own logger goes through `writeAuthLog` for the same reason. An error logged as text or
  under another key skips the serializer. Postgres's `message` is kept, so never let raw text reach
  a typed column.
- **Configuration.** The Zod schema in `apps/api/src/config.ts` parses every API environment
  variable. Nothing else in the API reads `process.env`. A new variable goes in four places:
  `config.ts`, `.env.example` (with a comment), `docker-compose.yml` and the table in README.md.
- **Migrations.** Change a table file in `apps/api/src/db/` (a new file must be exported from
  `schema.ts`, which drizzle-kit reads), run `pnpm db:generate`, and commit the new SQL file
  together with `drizzle/meta/`. Never edit a migration that has already been
  applied. In Compose, the one-shot `migrate` service applies them before `api` starts.
  - A change that drops one table and adds another needs two runs: drop and generate, then add
    and generate. In one run drizzle-kit asks whether the table was renamed; without a terminal
    that question fails and drizzle-kit still exits 0. Check that the SQL file exists.
  - drizzle-kit writes a new unique constraint after the keys that need it, and the migration then
    fails with `42830`. When a change adds a unique constraint and a key to it, read the SQL and
    move the constraint above the key, if no database has applied the file yet (`0005` did this for
    `accounts`).
  - The auth tables (`users`, `sessions`, `auth_accounts`, `verifications`) live in
    `src/db/auth-schema.ts`, which `pnpm auth:generate` writes from the options in
    `src/auth.ts` (read through `apps/api/auth.cli.ts`). Never edit it by hand. Both auth scripts
    build shared first, because the CLI ignores the `@extracker/source` condition.
  - Money accounts are the `accounts` table (`accounts-schema.ts`); Better Auth's sign-in methods
    are `auth_accounts`. In code and docs, "account" means a money account: say "user" or
    "sign-in" for the other. (The sign-up screens still say "Create an account".)
  - Categories are the `categories` table (`categories-schema.ts`), records the `records` table
    (`records-schema.ts`), and budgets the `budgets` and `budget_categories` tables
    (`budgets-schema.ts`).
  - The account types in the table's `CHECK` are written out, not imported from `ACCOUNT_TYPES`,
    because drizzle-kit does not load `@extracker/shared` from source. A test keeps the two lists
    equal; change both.
- **Web tests run in Node, without jsdom.** Components are checked with
  `renderToStaticMarkup`, and functions that call the network take a `fetchImpl` argument.
  Keep fetching out of components (`health.ts` fetches, `HealthStatus.tsx` only renders) so
  both stay testable this way. Pages with hooks export a props-only view for the tests
  (`LoginPage` and `LoginView`, `AccountsPage` and `AccountsView`, `CategorySettings` and
  `CategorySettingsView`, `RecordsPage` and `RecordsView`, `BudgetsPage` and `BudgetsView`, `AnalyticsPage` and
  `AnalyticsView`, `WhereItWentCard` and `WhereItWentCardView`, `Overview` and `OverviewView`,
  `SpendingAgainstCard` and `SpendingAgainstCardView`), and `AuthGate` has no hooks so
  tests can call it directly. A container that only combines queries is tested by rendering it with a
  seeded `QueryClient`, since server rendering fetches nothing (`LatestRecordsCard`,
  `DashboardBudgetsCard`, the account page's records); give the client `retryOnMount: false` to show a failed query, or it shows loading. `renderToStaticMarkup` writes `noValidate` and orders attributes its
  own way, so match patterns, not whole tags.
- **Signed-in pages go inside the `RequireUser` route** in `apps/web/src/App.tsx`, and read the
  user with `useCurrentUser()`. `RequireUser` asks `GET /api/me`: a 401 sends people to
  `/login?next=<path>`, and any other failure shows a Retry screen without signing them out.
- **A page that loads data does not handle 401 itself.** Only the `me` query sends people to sign
  in, so `onSessionEnded` (`session-ended.ts`, wired in `main.tsx` to the `QueryCache` and the
  `MutationCache`) invalidates `me` when any other request answers 401, and `RequireUser` takes it
  from there. It ignores the `me` query's own 401: asking again would fail again, without end. Give
  a query `retry` that skips a 401 (`accountsQuery`). The page shows its own loading line and, on a
  failure, `LoadError` with Retry, inside the page, so the header and tabs stay. Writes use
  `sendJson` (`api.ts`), which sets `content-type` only when there is a body, because Fastify
  refuses an empty body labelled JSON.
- **The account form is a `<dialog>` drawer with its own address** (`/accounts/new`,
  `/accounts/:id/edit`), so the Back button closes it. The category forms follow the same pattern, at
  `/settings/categories/new`, `…/:id/new` and `…/:id/edit`. It calls `showModal()` only when the dialog
  is not already open and never `close()` in an effect's cleanup: `StrictMode` runs effects twice in
  development, and a `close()` would fire the close event and navigate away at once. After a save,
  await the list's invalidation before navigating to the new account, or the page does not find it
  and redirects.
  - **The record form is a drawer on any page.** `RecordDrawerHost` in `SignedIn`
    (`RequireUser.tsx`) opens it from the search parameters `record` (`new` or an id),
    `record-kind` and `record-account`, so it opens over the page that is showing and keeps that
    page's own parameters (`month`, `account`, `kind`). Every parameter of the drawer starts with
    `record`, and `drawerSearch` and `withoutDrawer` in `record-form.ts` are the only code that adds
    or removes them. Closing replaces the address. React Router updates the location after the
    click that asked, so a `close()` that runs late must use the latest address (`latestClose` in
    `RecordFormState`), not the one its closure saw, or it puts back what a page had just redirected
    away from. Search text on the Records tab is page state, never an address parameter.
- **The browser enforces a strict Content-Security-Policy** (`apps/web/nginx/security-headers.conf`):
  only same-origin scripts, styles and fonts, and no inline `<style>`, `style="…"` in HTML, or
  `eval`. Put styles in `apps/web/src/styles/`. The designs draw some layouts with inline
  styles: turn those into classes in `app.css`. `src/zod-config.ts` must stay the first import of
  `main.tsx`, or Zod's `new Function` check logs a CSP error.
  - **The theme is chosen per device**, in `localStorage` under `extracker-theme`. `public/theme.js`
    applies it before the first paint, which only a classic script in `<head>` can do (a module
    runs after the page is parsed). It must stay a classic, same-origin script, and its key must
    equal `THEME_STORAGE_KEY` in `src/theme.ts`; a test runs the file to check. The app has a dark
    theme, so new styles use the tokens from `theme.css` and no fixed colors.
- **Every API route lives under `/api`.** nginx (Docker) and the Vite dev server pass `/api/*`
  through unchanged, so the browser's `/api/health` is the API's `GET /api/health`. Never strip
  the prefix in a proxy: Better Auth builds its links from `APP_URL` and `/api/auth`. Only the
  web app is published on the host.

## Conventions

- Every dependency version is pinned once, in the `catalog` of `pnpm-workspace.yaml`. Each
  `package.json` refers to it with `"catalog:"`. Add new dependencies to the catalog with an
  exact version.
- `@electric-sql/pglite` (tests only) is a dev dependency of the API. An override in
  `pnpm-workspace.yaml` removes drizzle-orm's peer link to it; without the override, `pnpm deploy
  --prod` would ship it in the API image. Never move it to the API's `dependencies`. A test in
  `apps/api/test/test-database.test.ts` checks both.
- Every `package.json` has `"private": true`, `"type": "module"` and
  `"license": "AGPL-3.0-only"`.
- Docker images are built from the repository root (`docker build -f apps/api/Dockerfile .`).
  The Dockerfiles copy each package's files by name, so a new workspace package or dependency
  between packages means updating their `COPY` lines.
- Never commit `.env`. `POSTGRES_PASSWORD` must be letters and digits only, because Compose
  puts it into `DATABASE_URL`.
- Currency codes (ISO 4217) and locales (BCP 47) are validated by `currencyCodeSchema` and
  `localeSchema` in `packages/shared/src/settings.ts`. Reuse them. The currency table is
  `packages/shared/src/currencies.ts`: add new codes when ISO adds them, never remove one, because
  accounts may use it.
- Comments and docs are short and in plain English, and say why rather than what.

## Designs

`docs/designs/v1` has clickable designs, in the Harbor theme, for the six tabs (Dashboard,
Accounts, Records, Budgets, Analytics, Settings) and the Add record form. Open
`dashboard.html` in a browser. Build the app's colors from the tokens in `theme.css`, and
follow the color rules in that folder's README.md: each category keeps its color in every
chart, red is only for over the limit and for deleting, and category colors are always labelled.
The app has copies of `theme.css` and the parts of `components.css` it uses, in
`apps/web/src/styles/`. Copy more from the designs unchanged as screens need them.

An earlier design draft is in git history (`git show fbbd1c3:design_draft.md`). Parts of it no
longer match the code (it planned hosting on Supabase), so check with the user before
following it.
