# Phase 1.2: Accounts

- **Status:** Built and merged (PR #16, 2026-12-04). Steps 1 (tests on PGlite), 2 (currency table), 3 (account schemas), 4 (table and migration), 5 (logs), 6 (API), 7 (web), 8 (docs) and 9 (end-to-end check) are done; see "Notes from building it". Revised after review: archiving postponed, one owner per account confirmed
- **Date:** 2026-11-27
- **Branch:** `feature/accounts`

## Goal

A signed-in person can add the places their money is kept (bank accounts, savings, wallets such
as Wise or Revolut, and cash), each with its own currency and an opening balance. They see them on
a new Accounts tab, grouped by institution, with a total for each currency, and in an Accounts card
on the dashboard. They can edit and delete their accounts. Nobody can see or change another
person's accounts.

These are the first rows the API stores itself, so this phase also sets the rules that every later
table follows: how money is stored, how rows are tied to their owner, and how the tests reach a
database.

## Scope

**In:**

- An `accounts` table, owned by one user.
- `GET`, `POST`, `PATCH` and `DELETE` routes under `/api/accounts`.
- Shared Zod schemas for accounts, and a fixed ISO 4217 table of currencies and their minor units.
- An Accounts tab: accounts grouped by institution, a details card for the selected account, and a
  form to add or edit one.
- An Accounts card on the dashboard.
- API tests on PGlite (Postgres in WebAssembly) instead of Better Auth's memory adapter.
- Error logs cleaned of query values in one place, for our routes and for Better Auth.

**Out, left for later phases:**

- Transfer, Reconcile, the daily balance chart and the account's records list from
  `docs/designs/v1/accounts.html`. All four need records.
- Archiving accounts (D11).
- Exchange rates, and a total converted to the base currency.
- Sharing an account with another user.
- Credit card accounts, loans and other debts.
- Choosing the order of accounts, or giving them colors or icons.
- Changing the base currency. Settings will do that.
- The Add record button, and the Records, Budgets, Analytics and Settings tabs.

## Decisions

D1, D2, D3, D8 and D11 are the project owner's decisions. The others are proposals; change them here before building.

| # | Decision | Why |
| --- | --- | --- |
| D1 | Accounts only. Transfer, Reconcile, the balance chart and the records list wait for the Records phase | Chosen by the project owner. All four need records, which do not exist yet. |
| D2 | Totals are given per currency, for example "€2,225.50 and $310.00 across 3 accounts". No exchange rates yet | Chosen by the project owner. Converting needs a daily rate download, a rates table and a plan for when ECB cannot be reached. That gets its own phase. |
| D3 | The API tests run on PGlite. Better Auth uses its Drizzle adapter on PGlite in the tests too | Chosen by the project owner. The tests then apply the real migrations and run the real SQL, constraints and ownership filters, still with no Postgres server. Users and accounts live in the same database, so the foreign key from accounts to users holds in the tests. |
| D4 | The opening balance and its date are columns on `accounts`. The opening balance is the balance at the end of `opening_date`, as a bank statement shows it. The API returns a separate `balanceMinor`, which equals the opening balance in this phase | There is no records table yet (D1). Fixing the meaning of the date now means the Records phase can count records from the next day without reinterpreting what people typed in. The response keeps its shape when records are added to the sum. The earlier design draft planned the opening balance as a record of its own; if we still want that, moving it later is one insert per account. |
| D5 | Money is stored as `bigint` minor units (cents for EUR) and sent as JSON integers whose names end in `Minor` | Integers add up exactly, and the name says the unit. One amount may be at most 10^13 − 1 minor units (99,999,999,999.99 EUR), so sums of many accounts stay well inside JavaScript's safe integers. Zod 4's `z.int()` refuses unsafe integers, so a sum that grew too large fails loudly. |
| D6 | Minor units come from a fixed ISO 4217 table in `packages/shared`, not from `Intl`. `currencyCodeSchema` checks the same table | `Intl`'s default decimals differ from ISO: on Node 26 it gives HUF 0, IQD 0, COP 0 and IDR 0, where ISO 4217 says 2, 3, 2 and 2. They can also change with an ICU update, and browsers differ. A stored amount must never change its meaning. `Intl.supportedValuesOf('currency')` also still lists codes ISO has withdrawn (BGN, HRK, SLL, ZWL) and misses VED. Codes are only ever added to the table, never removed. |
| D7 | An account's currency cannot change once the account exists | Every later record on the account is in its currency, so changing it would change what each amount means. A wrong currency is fixed by deleting the account and adding it again, which is always possible in this phase (D12). |
| D8 | One owner per account, in `accounts.user_id`. No membership table | Chosen by the project owner. The earlier draft planned `account_members` for sharing, which has no screens planned yet. Every query that touches accounts lives in one module and filters by the user, so adding members later changes that module and adds one migration. |
| D9 | Types: `checking`, `savings`, `wallet`, `cash` and `other`. Stored as `text` with a `CHECK` constraint, not a Postgres enum | These cover the designs. Credit cards stay out because their balances run below zero (the draft's D8). A later migration can change a `CHECK` in one statement; Postgres cannot drop a value from an enum. |
| D10 | Account names are unique per user, ignoring case | The record form will pick accounts by name, so two accounts called "Savings" would be confusing. A unique index enforces it even when two requests arrive at once. |
| D11 | No archiving in this phase. It comes with the Records phase | Chosen by the project owner. Archiving is for closed accounts, and an account can only be emptied by a transfer, which needs records. Until then, deleting removes an account added by mistake. |
| D12 | An account can be deleted while no records use it, which is always true in this phase | The Records phase makes records refer to accounts with `ON DELETE RESTRICT`, so Postgres refuses to delete an account that has records. |
| D13 | Routes are `GET /api/accounts`, `POST /api/accounts`, `PATCH /api/accounts/:id` and `DELETE /api/accounts/:id`. Another user's account, a missing one and a malformed id all answer `404` | The Accounts tab always shows the whole list, so it needs no `GET /api/accounts/:id` yet. A `403` would tell a stranger that the id exists. No version in the path, as in phase 1.1's D8. |
| D14 | Request bodies are parsed with the shared Zod schemas inside the handler. They are not converted to Fastify JSON Schemas | `z.toJSONSchema` drops refinements (checked: `z.string().refine(…)` becomes `{"type":"string"}`), so Fastify would accept currency codes the schema refuses. Strict objects refuse unknown keys, so a body cannot set `userId`, or `currency` on an edit. |
| D15 | Amount fields accept `.` or `,` as the decimal mark. Only when exactly three digits follow a single separator does the user's locale decide whether it is a decimal mark or a thousands separator | A phone's decimal keypad follows the phone's region, not the app's locale, so a person using `en-IE` may only have `,` on their keypad. `2140,5` can only mean one thing, but `12.345` has decimals in `en-IE` (and so is refused for euros) and means twelve thousand in `nl-NL`. |
| D16 | The add and edit forms open in a side drawer, a native `<dialog>`, at `/accounts/new` and `/accounts/:id/edit` | The designs open the record form the same way. A `<dialog>` opened with `showModal()` keeps focus inside and closes on Escape with no extra code. With its own address, the browser's Back button closes it. |

## Design

### Data model

`apps/api/src/db/accounts-schema.ts`, re-exported from `schema.ts`:

| Column | Type | Notes |
| --- | --- | --- |
| `id` | `uuid`, primary key, `default gen_random_uuid()` | As the auth tables. Not `uuidv7()`, which only exists from Postgres 18 (see Risks) |
| `user_id` | `uuid`, not null, references `users(id)` `on delete cascade` | Deleting a user deletes their accounts, as GDPR erasure needs |
| `name` | `text`, not null | 1 to 100 characters, trimmed |
| `institution` | `text`, null | Bank or provider, up to 100 characters. Null when empty |
| `type` | `text`, not null, `CHECK (type in (…))` | D9 |
| `currency` | `text`, not null, `CHECK (currency ~ '^[A-Z]{3}$')` | The API checks the code against the shared table (D6). The `CHECK` only stops nonsense |
| `opening_balance_minor` | `bigint`, not null, default `0` | Drizzle `bigint(…, { mode: 'number' })`. Can be negative, for an overdrawn checking account |
| `opening_date` | `date`, not null | The balance is at the end of this day (D4). Drizzle `date(…, { mode: 'string' })`, so it stays `YYYY-MM-DD` and never passes through a time zone |
| `created_at`, `updated_at` | `timestamptz`, not null, default `now()` | `updated_at` is set by the update query |

Indexes: a unique index `accounts_user_name_key` on `(user_id, lower(name))` for D10. It also
serves every list query, because they all start with `user_id`.

Run `pnpm db:generate` to make migration `0003`. Nothing is dropped, so drizzle-kit asks no
questions. Check that the generated SQL has the expression index and both `CHECK`s.

### Shared package

**`packages/shared/src/currencies.ts`**: `CURRENCY_MINOR_UNITS`, a frozen object from code to
minor units, for every currency in ISO 4217 List One with numeric minor units, leaving out funds
(`IsFund="true"`, such as CLF and UYI). Metals and testing codes have no minor units (`N.A.`), so
they drop out on their own. Generate it once from the XML that SIX publishes and commit the
result. The list published on 2026-09-17 has 155 such codes. Most have 2 minor units:

- 0: BIF, CLP, DJF, GNF, ISK, JPY, KMF, KRW, PYG, RWF, UGX, VND, VUV, XAF, XOF, XPF
- 3: BHD, IQD, JOD, KWD, LYD, OMR, TND

A comment says where the table came from and that entries are added, never removed (D6).
`currencyMinorUnits(code)` reads it.

**`settings.ts`**: `currencyCodeSchema` checks `Object.hasOwn(CURRENCY_MINOR_UNITS, code)` instead of
`Intl.supportedValuesOf`. This also fixes a weakness phase 1.1 left: the browser parses `/api/me`
with its own `Intl` list, so a browser whose list lacks the user's base currency shows the
Retry screen instead of the app. The schema gets stricter: `DEFAULT_CURRENCY` is checked with it
(`apps/api/src/config.ts`), so a server set to a code that is not in the table, such as BGN or
HRK, refuses to start after this change. The default, `EUR`, is in the table.

**`packages/shared/src/accounts.ts`**:

- `ACCOUNT_TYPES` and `accountTypeSchema` (`z.enum`, since the project has no TypeScript `enum`).
- `MAX_AMOUNT_MINOR` (10^13 − 1) and `amountMinorSchema`: `z.int()` from −`MAX_AMOUNT_MINOR` to `MAX_AMOUNT_MINOR`.
- `accountNameSchema`: trimmed, 1 to 100 characters. `institutionSchema`: trimmed, at most 100
  characters, empty becomes `null`.
- `createAccountInputSchema`: `z.strictObject({ name, institution?, type, currency, openingBalanceMinor, openingDate })`.
  `openingDate` is `z.iso.date()`, which refuses dates that do not exist (checked: `2026-02-30`
  and `2025-02-29` fail, `2024-02-29` passes).
- `updateAccountInputSchema`: `z.strictObject` with `name`, `institution`, `type`,
  `openingBalanceMinor` and `openingDate`, all optional. No `currency` (D7).
- `accountSchema`: `id`, `name`, `institution` (nullable), `type`, `currency`, `openingBalanceMinor`,
  `openingDate` and `balanceMinor` (`z.int()`).
- `accountsResponseSchema`: `{ accounts: Account[], totals: { currency, balanceMinor }[] }`.

Response schemas are built from plain pieces, never from input pieces that transform.
`toResponseSchema()` calls `z.toJSONSchema`, which throws "Transforms cannot be represented in
JSON Schema" (checked with Zod 4.6.7), so an `accountSchema` that reused `institutionSchema` would
stop `buildApp`. `institution` in `accountSchema` is `z.string().nullable()`.

### API

**Dependencies.** `AppDependencies` gains `db`, the Drizzle database. `server.ts` passes
`database.db`. The tests pass Drizzle on PGlite. Its type is `DrizzleDb`, which step 1 added to
`apps/api/src/db/client.ts`: `PgDatabase<PgQueryResultHKT, typeof schema>`. Both drivers fit it
(checked by compiling with TypeScript 7 against drizzle-orm 0.45.4 and PGlite 0.5.16).

**`apps/api/src/accounts.ts`**: every query that touches `accounts`. Each function takes the user
id and puts `user_id = $user` in the same statement as the id, so no code path loads a row first
and checks the owner afterwards. This file is the one place D8 has to change if sharing arrives.

- `listAccounts(db, userId)`: ordered by `lower(name)` (see "Where PGlite differs" for the sort order). `balanceMinor` is computed in the select
  (in this phase, the opening balance), so the Records phase changes one expression.
- `createAccount(db, userId, input)`.
- `updateAccount(db, userId, id, input)`: one `update … where id = $id and user_id = $user
  returning …`. No row means the account is not the user's, or does not exist.
- `deleteAccount(db, userId, id)`: returns whether a row was deleted.
- A unique violation on `accounts_user_name_key` becomes a `409 ACCOUNT_NAME_TAKEN` error. Drizzle
  wraps database errors in `DrizzleQueryError` and keeps the Postgres error on `cause`
  (drizzle-orm 0.45.4, `pg-core/session.js`), so check `cause.code === '23505'` and
  `cause.constraint` (checked on PGlite: the constraint is the index name). Relying on the index,
  not a lookup first, stays correct when two requests arrive together.

**`apps/api/src/account-routes.ts`**: a Fastify plugin, like `auth-routes.ts`. Every route uses
`{ preHandler: app.requireSession }`, so writes get the origin check from phase 1.1.

| Route | Success | Errors |
| --- | --- | --- |
| `GET /api/accounts` | `200` `accountsResponseSchema`. `totals` has one entry per currency, base currency first, then by code | `401` |
| `POST /api/accounts` | `201` `accountSchema` | `400 INVALID_INPUT`, `401`, `403 INVALID_ORIGIN`, `409 ACCOUNT_NAME_TAKEN` |
| `PATCH /api/accounts/:id` | `200` `accountSchema` | `400`, `401`, `403`, `404 NOT_FOUND`, `409 ACCOUNT_NAME_TAKEN` |
| `DELETE /api/accounts/:id` | `204`, no body | `401`, `403`, `404 NOT_FOUND` |

- The `:id` is parsed with `z.uuid()`. A malformed id answers `404` before any query runs, because
  Postgres would answer a bad UUID with an error and so a `500`.
- `parseBody(schema, body)` runs `safeParse` and throws an error with `statusCode: 400` and
  `code: 'INVALID_INPUT'`. The error handler in `app.ts` already turns that into `{ code, message }`.
  The message names the first field that failed, for example `name: Use at most 100 characters`.
- Responses keep using `toResponseSchema()`. A `toAccountResponse(row)` function maps rows to the
  response's fields, so columns such as `user_id` never reach the client.

**Logs stay free of money data.** A `DrizzleQueryError`'s message contains the query parameters:
account names and amounts, and on sign-up the email and password hash. The Postgres error's
`detail` repeats values too (checked on PGlite: `Key (user_id, lower(name))=(…, ing checking)
already exists.`), and PGlite's own errors also carry `query` and `params`. Clean errors in one
place:

- `apps/api/src/log.ts` exports `cleanError(error)`. For a `DrizzleQueryError` it keeps the query
  text (it has placeholders, not values) and the Postgres `code`, `message`, `table` and
  `constraint` from `cause`. It drops `params` and `detail`. Other errors pass through pino's
  usual error serializer.
- `buildApp` sets `serializers: { err: cleanError }` on the logger options it is given. Every
  `log.*({ err })` call is then covered: the error handler in `app.ts`, the one in
  `auth-routes.ts`, and every later one.
- Better Auth's errors reach the console in two ways that bypass pino. This dates from phase 1.1;
  it is fixed here because the cause is the same. Which write fails decides what happens (checked
  in step 1 on the phase 1.1 code, with a constraint that rejects every row of one table):
  - **The password row (`auth_accounts`) or the session row cannot be written.** The error is not
    an API error, and Better Auth's `onError` gives the router no response, so the router of
    better-call (1.4.6, `router.mjs:94`) runs `console.error('# SERVER_ERROR: ', error)` with the raw
    error, whatever `LOG_LEVEL` says, even with Better Auth's logger disabled. The route answers
    `500` with the JSON body `null`, not `{ code, message }`. The SQL parameters in the output
    include the password hash, or for the session row the session token. The `onAPIError.onError`
    hook does not help: Better Auth ignores what the hook returns and still gives the router no
    response. `createAuth` sets `onAPIError: { throw: true }` instead. Checked: API errors still
    become responses, the console stays quiet, and other errors reach `auth-routes.ts`, which
    answers `500 { code: 'INTERNAL_SERVER_ERROR', … }`. But its `request.log.error({ err })` prints
    the query parameters, hash included, until `cleanError` exists. So `throw: true` must not ship
    before the serializer above.
  - **The user row cannot be written.** Better Auth catches it, logs it with its own
    `logger.error`, and answers `422 FAILED_TO_CREATE_USER`. With the log level at `error`, the
    output has the SQL parameters: the email, and no hash. `createAuth` passes `logger.log`, which
    1.7.28 has (`@better-auth/core`, `dist/env/logger.d.mts:38`), and applies `cleanError` to the
    arguments before it writes them.

### Test database

`apps/api/test/support.ts`:

- `createTestDatabase()` starts PGlite, wraps it with `drizzle-orm/pglite`, and applies the
  migrations in `apps/api/drizzle` with `drizzle-orm/pglite/migrator`. Each test file does this
  once, in a `beforeAll` hook, which has its own timeout, so the first test does not pay for it.
- `buildTestApp(env, overrides)` becomes `async`. It clones that migrated database with PGlite's
  `clone()`, so each test starts empty, and gives the clone to `createAuth` through
  `drizzleAuthAdapter()`. That is `drizzleAdapter` with `transaction: true`, shared with
  `createDatabaseAuth`, so the tests and production use the same options. Step 6 also passes the
  clone to `buildApp` as `db`. Like `server.ts`, `buildTestApp` waits for `auth.$context`, so a bad
  option fails there. Closing the app closes the clone, and `onTestFinished` closes the app if the
  test did not. If set-up fails, the clone is closed at once: otherwise one typo in `buildApp`
  leaves a database open per test, about 150 MB each. Every existing API test changes to
  `await buildTestApp()`. `env` sets environment variables, as before. `overrides` replaces
  dependencies: `health.test.ts` built its own app with the memory adapter and its own
  `checkDatabase`, and now uses `buildTestApp({}, { checkDatabase })`.
- The tests silence Better Auth's logger. Most database errors still print (`# SERVER_ERROR`), but
  the ones Better Auth catches itself, such as a failing insert of the user row
  (`422 FAILED_TO_CREATE_USER`), are hidden. `TEST_LOG_LEVEL=error pnpm test` shows them.
- Measured on this machine with PGlite 0.5.16: starting takes about 640 ms, and a clone of a small
  database 75 to 110 ms.
- **PGlite has one connection.** Inside `db.transaction()`, a query on `db` instead of `tx` waits
  for the transaction to end, and so waits forever (checked: it timed out after 3 s). On Postgres
  the same mistake runs on another pooled connection, outside the transaction. Inside a
  transaction, use only `tx`. In the tests, a mistake shows up as a 5-second test timeout, and then
  a 10-second hook timeout, because the hook that closes the app waits too.
- The session-refresh test fakes only `Date` (`vi.useFakeTimers({ toFake: ['Date'] })`). Better
  Auth's password hashing waits on `setImmediate`, so sign-up hangs when every timer is faked, which
  is the default. PGlite itself works with faked timers (checked).
- Add `@electric-sql/pglite` to the catalog at exactly `0.5.16`, released 2026-11-09, the version
  measured here. 0.5.17 (2026-11-19) and later releases exist and can be tried with the same suite.
  It is a dev dependency of the API, with an override in `pnpm-workspace.yaml` that removes
  drizzle-orm's optional peer link to it. Without the override, pnpm resolves PGlite as a peer of
  drizzle-orm, and `pnpm deploy --prod` installs the resolved peers of a production dependency, so
  PGlite would be in the API image: 26 MB more, never loaded (checked: `node_modules` in the
  deploy output is 130 MB with it and 104 MB without). `@types/pg`, also a dev dependency, reaches
  the image this way already. Two layouts keep PGlite out of the image (checked on pnpm 12.23): the
  override with PGlite as an API dev dependency, which is what we use because the lockfile then has
  no PGlite-suffixed variants of drizzle-orm and better-auth, and PGlite as a root dev dependency
  with no override, which has those variants and installs PGlite in the web image's build stage too.
  The pnpm setting `resolvePeersFromWorkspaceRoot: false` has no effect. `drizzle-orm/pglite` finds
  PGlite through pnpm's default hoisting; if hoisting is ever turned off, the import fails with
  `Cannot find package '@electric-sql/pglite' imported from drizzle-orm/pglite/driver.js`. A test
  reads `pnpm-lock.yaml` and the `package.json` of every workspace project, and fails if the peer
  link comes back or PGlite becomes a runtime dependency of any of them.
- **Where PGlite differs from Postgres 17 through node-postgres.** Checked side by side, and the
  whole suite also passes on Postgres 17 over node-postgres.
  - Text sorts by code point (collation `C`) on PGlite and by `en_US.utf8` in production.
    `lower()`, equality and `ILIKE` agree; `ORDER BY` on text does not. So step 6's
    `ORDER BY lower(name)` orders differently in the tests: sort in JavaScript with the same
    `Intl.Collator` as the web app, or write `ORDER BY lower(name) COLLATE "und-x-icu"`, which sorts
    the same on both (checked on 8 strings). Tests assert an order only for names that sort the
    same under both.
  - PGlite runs one statement at a time, so a test cannot reproduce two requests racing in the
    database; check that on the Docker stack (step 9).
  - An error caught inside `db.transaction` makes the commit throw on PGlite (`25P02`), while
    Postgres rolls back silently. Rethrow inside transactions.
  - Raw `db.execute` returns `int8` as a number on PGlite and as a string on node-postgres. Typed
    Drizzle selects agree (checked for the planned `accounts` columns), so use them, or cast.
  - The class of a database error differs. Read `cause.code` and `cause.constraint`, which are the
    same on both for the planned unique index (checked), and never use `instanceof`.
- `buildTestApp` closes its database with the global `onTestFinished`, so it is for sequential
  tests: under `describe.concurrent` the hook attaches to the wrong test, and from `beforeAll` it
  throws (the clone is closed first, so nothing leaks).

### Web app

**Fetching** (`src/api.ts`): add `sendJson(method, path, body, schema, fetchImpl)` next to
`fetchJson`. It sends `content-type: application/json` only when there is a body, because Fastify
refuses an empty body labelled JSON. `DELETE` sends no body. Same-origin `POST`, `PATCH` and
`DELETE` requests carry `Origin` on their own, so `requireSession`'s check passes.

**When a session ends.** Accounts are the first data the app loads besides `/api/me`, and only the
`me` query sends people to sign in (`RequireUser`). `src/session-ended.ts` exports
`onSessionEnded(queryClient)`, an error handler that, for an `UnauthorizedError`, invalidates
`meQueryKey`. `main.tsx` passes it to the `QueryClient`'s `QueryCache` and `MutationCache`. The
`me` query then answers 401, and `RequireUser` sends the person to `/login?next=…` as for any other
ended session. Other errors are left to the page.

**Files:**

| File | Contents |
| --- | --- |
| `src/money.ts` | `parseAmount(text, currency, locale)` returns minor units or an error message. It ignores spaces (French groups with U+202F), accepts a leading `-` or `−`, treats the last `.` or `,` as the decimal mark when one to the currency's minor units of digits follow it (D15 for the three-digit case), and refuses anything else, including more decimals than the currency has. `formatMoney(minor, currency, locale)` builds the decimal string from the integer (`214000` and EUR give `"2140.00"`) and passes that string to `Intl.NumberFormat` with exactly the currency's minor units, so no amount is divided as a float. Negative amounts use the minus sign `−`, as the designs do. `formatTotals(totals, locale)` joins totals with `Intl.ListFormat` ("€2,225.50 and $310.00") |
| `src/dates.ts` | `todayIsoDate()` from the browser's local date, not `toISOString()`, which gives the UTC date and is a day off near midnight. `formatDate(iso, locale)` formats with `timeZone: 'UTC'`, because `new Date('2026-11-01')` is UTC midnight and would show 31 October west of Greenwich |
| `src/session-ended.ts` | `onSessionEnded(queryClient)`, above |
| `src/accounts.ts` | `accountsQuery` (key `['accounts']`), `createAccount`, `updateAccount`, `deleteAccount`, each taking `fetchImpl`. Each change invalidates `['accounts']` |
| `src/account-groups.ts` | `groupAccounts(accounts, locale)`: accounts grouped by institution, compared trimmed and ignoring case (`Intl.Collator` with `sensitivity: 'base'`), each group named with its first account's spelling. Groups and accounts are sorted by name with the same collator, and accounts with no institution come last under "Other" |
| `src/account-errors.ts` | `messageForAccountError(error)`: plain sentences for `ACCOUNT_NAME_TAKEN`, `NOT_FOUND` ("This account no longer exists"), `INVALID_INPUT`, and the phase 1.1 messages for `INVALID_ORIGIN` and unknown errors |
| `src/AccountsPage.tsx` | Runs the query and renders `AccountsView`, a props-only view for the tests |
| `src/AccountForm.tsx` | The drawer. `AccountFormView` is props-only. `AccountFormDrawer` opens the `<dialog>` and goes back to the account when it closes (below) |
| `src/AccountsCard.tsx` | The dashboard card |

**Accounts tab** (`/accounts` and `/accounts/:id`), from `docs/designs/v1/accounts.html`:

- Heading "Accounts", and below it the totals and count, for example "€2,225.50 and $310.00 across
  3 accounts". With no accounts: "No accounts yet".
- An "Add account" button, linking to `/accounts/new`. No Transfer button (D1).
- On the left, one card per institution group, with the group's total when it has more than one
  account and they all share a currency. Each account is a link with its name, type, balance and,
  when every account shares one currency and the total is above zero, its share "37% of total".
  The selected link has `aria-current="true"`.
- On the right, the selected account (`/accounts` selects the first one): name, balance as the
  large figure, "Opening balance €2,140.00 on 1 Nov 2026", and an "Edit account" link. No
  Reconcile button and no chart (D1). Where the records will go: "No records yet. Until records can
  be added, the balance is the opening balance."
- While the list loads, a loading line. If it fails, "Cannot load your accounts" with a Retry
  button, inside the page, so the header and tabs stay.
- An unknown `:id`, for example one deleted in another tab, redirects to `/accounts`.
- With no accounts at all: a short explanation and the Add account button, in place of both columns.
- On phones the details card wraps below the list, as in the designs.

**Add and edit form** (D16):

- Fields: Name; Institution (an `<input list>` that suggests the institutions already used, so
  "bunq" stays one group); Type; Currency (a `<select>` of the shared table, each option labelled
  with `Intl.DisplayNames`, the base currency first and selected); Opening balance
  (`inputmode="decimal"`, the currency code shown beside it, and below it the amount as it will be
  saved, for example "€2,140.00", so a misread separator shows before saving); Balance on
  (`type="date"`, today by default, with the hint "The balance at the end of this day, as your bank
  shows it", D4).
- When editing, Currency is shown but disabled, with the hint "The currency can't be changed.
  Delete this account and add it again instead." (D7).
- The form checks its values with the shared schemas before sending. A field's error appears
  under it, linked with `aria-describedby`. A server error appears in the form's `aria-live`
  region, as on the sign-in page.
- When editing, the form also offers "Delete account". It uses `btn-danger`, red under the color
  rules because it deletes, and asks again inside the drawer before it deletes.
- After a save the drawer closes onto the saved account. After a delete it closes onto `/accounts`.
- `AccountFormDrawer` calls `showModal()` only when the dialog is not already open, and does not
  close it in the effect's cleanup. `main.tsx` renders inside `StrictMode`, which runs effects
  twice in development, and a `close()` there would fire the close event and navigate away at once.

**Dashboard.** Below the welcome line, an Accounts card as in `dashboard.html`: each account with
its name, type and balance, and an "All accounts" link. With no accounts, a link to add the first
one. While loading and on failure, the card shows the same loading line and Retry as the Accounts
tab, and the rest of the dashboard stays. The System status card stays.

**Navigation.** The header gains the Accounts tab after Dashboard, as phase 1.1's D9 planned.

**Styles.** Copy from `docs/designs/v1/components.css`, unchanged: `.figure`, `.tnum`, `.right`,
`.row` and `.btn-danger`. The designs draw the Accounts layout and the record drawer with inline
styles, which the Content-Security-Policy refuses, so they become classes in `app.css`. Add
`.row[aria-current="true"]` next to the design's `aria-pressed` rule, because the rows are links here.

## Steps

Each step leaves `pnpm test` and `pnpm typecheck` passing.

1. **Tests on PGlite (D3).** Add the dependency, `createTestDatabase()` and the async
   `buildTestApp(env, overrides)`, and move every existing API test to it, `health.test.ts` included.
   Nothing else changes yet. This step comes first because it carries the most uncertainty: if
   PGlite turns out too slow or awkward, we can change course before any accounts code depends on
   it. Done when the suite passes with no memory adapter, and its run time is noted in the pull
   request.
2. **Currency table.** Add `currencies.ts`, switch `currencyCodeSchema` to it, with tests.
3. **Account schemas.** Add `packages/shared/src/accounts.ts` and export it from `index.ts`, with tests.
4. **Table and migration.** Add `accounts-schema.ts`, run `pnpm db:generate`, and read the `0003`
   SQL. Done when `docker compose up --build` applies it on Postgres 17 and `\d accounts` in `psql`
   shows the columns, both `CHECK`s and the unique index.
5. **Logs.** Add `log.ts`, the serializer in `buildApp`, and in `createAuth` `onAPIError: { throw: true }`
   and a `logger.log` that cleans errors, with the log tests below. Before the accounts routes, so
   their errors are clean from the start. `buildTestApp` gets a third parameter for Fastify options,
   because the log tests need a pino stream.
6. **API.** Add `db` to `AppDependencies`, `accounts.ts`, `account-routes.ts` and the error mapping,
   with the API tests below.
7. **Web.** Add `sendJson`, `onSessionEnded`, the money and date helpers, the fetchers, the tab, the
   page, the drawer and the dashboard card, with the web tests below.
8. **Docs.**
   - **README.md** (the "tests need no database" sentence was already corrected in step 1):
     - the opening lines mention the Accounts tab;
     - the `DEFAULT_CURRENCY` row says it must be a current ISO 4217 code, and that withdrawn
       codes such as BGN and HRK stop the API from starting;
     - the README says "account" for a sign-in ("create an account", "Accounts and sign-in");
       reword those to "sign-in" or "user" so the word means money accounts only.
   - **CLAUDE.md** (step 1 already added the PGlite test database, the rule to use only `tx` inside
     a transaction, the dependency layout, and corrected the memory adapter sentences):
     - `db` in `AppDependencies`, and the rule that queries filter by user in the same statement;
     - money: `bigint` minor units, `…Minor` names, the currency table, formatting from strings;
     - request bodies parsed with Zod in the handler (D14), and response schemas without transforms;
     - errors are logged as `{ err }`, so `cleanError` keeps query values out of the logs;
     - a page that loads data relies on `onSessionEnded` for 401s, and shows its own loading and
       Retry states;
     - remove "Money accounts will need the name `accounts`", which is now done.
9. **End-to-end check** (below), in Docker and in development.

## Tests

The new tests keep to the project's rules: no Postgres server and no jsdom.

**API** (`app.inject()` on PGlite):

- **Signed out and cross-site:** each route answers `401` without a session. `POST`, `PATCH` and
  `DELETE` answer `403 INVALID_ORIGIN` without `Origin` and with `Origin: https://evil.example`.
- **Create:** answers `201` and matches `accountSchema`, with a UUID `id`, a trimmed `name`,
  `institution: null` for an empty one, and `balanceMinor` equal to `openingBalanceMinor`.
  `MAX_AMOUNT_MINOR` and its negative come back exactly. The response has no `userId`.
- **Refused input, each `400 INVALID_INPUT`:** an unknown currency (`XAU`, `BGN`, `eur`); a type
  that is not in the list; an empty name and one of 101 characters; an amount of `1.5`, above the
  limit, or sent as a string; `openingDate` `2026-02-30`; a body with `userId`.
- **Names:** a second "ING checking" for the same user answers `409 ACCOUNT_NAME_TAKEN`, and so
  does renaming another account to it. A different user can use the same name.
- **List:** only the signed-in user's accounts, ordered by name. `totals` has one entry per
  currency, the base currency first.
- **Edit:** changes the fields it is given and leaves the rest. A body with `currency` answers
  `400`. `{}` changes nothing and answers `200`.
- **Delete:** answers `204`, and the account is gone from the list. Deleting it again answers `404`.
- **Other users' accounts:** with B's cookie, `PATCH` and `DELETE` on A's account answer `404`, and
  A's account is unchanged afterwards. B's list does not include it.
- **Malformed id:** `PATCH /api/accounts/not-a-uuid` answers `404`, not `500`.
- **Deleting a user** deletes their accounts (the foreign key's `on delete cascade`).
- **Logs**, captured through a pino stream:
  - a database failure during `POST /api/accounts` answers `500`, and the log lines contain neither
    the account name nor the amount, but do contain the Postgres error code;
  - when the password row cannot be written, sign-up answers `500` with
    `{ code: 'INTERNAL_SERVER_ERROR', … }`, and when the user row cannot be written, `422
    FAILED_TO_CREATE_USER`. In both, neither pino's lines nor anything written to the console
    contain the email or the password hash, with Better Auth's log level at `silent` and at `error`;
  - the phase 1.1 answers are unchanged: wrong password `401`, closed sign-up `400`, another origin `403`;
  - `cleanError` on a `DrizzleQueryError` keeps the query text and `constraint`, and drops `params`
    and `detail`.
- **The test database** (step 1, `test-database.test.ts`): every migration is applied; each test gets
  an empty database of its own; the database is closed with the app, and also when set-up fails;
  PGlite stays out of the production install.
- **Sign-up is atomic** (step 1, `auth.test.ts`): when the password row cannot be written, no user
  row is left behind. It checks `transaction: true`, which no test covered before.
- **The phase 1.1 tests** still pass, now with Better Auth on PGlite. The closed sign-up test now
  checks its reason (`400 EMAIL_PASSWORD_SIGN_UP_DISABLED`), because a broken database would also
  have satisfied "4xx or 5xx".

**Shared:**

- The currency table has 155 codes. EUR has 2 minor units, JPY 0, BHD 3 and HUF 2. It has no
  funds and no metals (CLF, XAU).
- `currencyCodeSchema` accepts EUR and USD, and refuses `eur`, `BGN` and `XAU`.
- The account schemas: trimming, length limits, the amount limit, and strict objects refusing
  unknown keys.
- `accountsResponseSchema` converts with `z.toJSONSchema` without throwing.

**Web** (Node, `renderToStaticMarkup` inside `MemoryRouter`):

- `parseAmount`, with EUR and locale `en-IE` unless noted:
  - `2140`, `2140.00`, `2,140.00`, `2.140,00`, `2 140,00` and `2140,5` give 214000, 214000, 214000,
    214000, 214000 and 214050;
  - `-12.30` and `−12.30` give −1230;
  - `2,14` gives 214, because a thousands separator needs three digits after it;
  - `12.345` is refused (too many decimals), but in `nl-NL` it gives 1234500;
  - with JPY, `1,234` gives 1234 and `1.5` is refused;
  - with BHD, `1.234` gives 1234 (three minor units);
  - `abc`, an empty field and an amount above the limit are refused.
- `formatMoney`: `€2,140.00`; `−€12.30` with the true minus sign; JPY with no decimals; HUF with two
  decimals, although `Intl` would show none; 9,999,999,999,999 minor units shown exactly.
- `formatTotals`: one currency, two, and three joined with "and".
- `formatDate` gives 1 Nov 2026 for `2026-11-01` in any time zone. `todayIsoDate` uses local date parts.
- `groupAccounts`: "bunq" and "Bunq" form one group named after the first account; sorting; "Other" last.
- `onSessionEnded`, with a fake `QueryClient`: an `UnauthorizedError` invalidates `['me']`; any
  other error does nothing.
- Fetchers, with a fake `fetch`:
  - `createAccount` sends a JSON `POST` to `/api/accounts` and parses the `201`;
  - `updateAccount` sends `PATCH` to the account's path;
  - `deleteAccount` sends `DELETE` with no body and no `content-type`;
  - an error body comes back as an `ApiRequestError` with the API's code;
  - a 401 throws `UnauthorizedError`.
- `messageForAccountError`: each code above, and an unknown one.
- `AccountsView`:
  - the loading line, and the error with Retry;
  - the empty state;
  - groups with their totals and balances;
  - the selected account's details;
  - no Transfer or Reconcile button.
- `AccountFormView`:
  - every field is labelled;
  - Currency is disabled when editing;
  - the Balance on hint says the end of the day;
  - Delete has `btn-danger`;
  - a field error is linked with `aria-describedby`.
- `AppShell` has an Accounts tab. The dashboard's Accounts card lists accounts, links to adding
  one when there are none, and shows the loading line and Retry.

## End-to-end check

Run in Docker (`docker compose up --build`), signed in as the first user from phase 1.1.

1. The `migrate` service exits with code 0, so Postgres 17 accepted migration `0003`.
2. The header has an Accounts tab. It shows "No accounts yet" and an Add account button.
3. Add "ING Checking" (ING, Checking, EUR, `2.140,00` on 1 Nov 2026), "Wise USD" (Wise, Wallet,
   USD, `310`) and "Revolut EUR" (revolut, Wallet, EUR, `85.50`). The heading reads "€2,225.50 and
   US$310.00 across 3 accounts" (`en-IE` writes the dollar as `US$`), and the accounts are grouped by institution. Add a fourth account
   with institution "Revolut": it joins the same group.
4. Adding a second "ing checking" shows that the name is taken.
5. Edit ING Checking: rename it, change the opening balance. Currency cannot be changed.
6. Delete Wise USD after confirming. The heading shows euros only.
7. The dashboard's Accounts card lists the accounts and links to the tab.
8. Sign out in a second tab. Back in the first tab, open Add account and save: the app sends you
   to the sign-in page, and after signing in you are back where you were: the Add account drawer at
   `/accounts/new`, with an empty form.
9. Load the Accounts tab, and stop the `api` container before its accounts request is answered
   (hold that one request in the browser's dev tools, or script it, as the run below did): it
   shows "Cannot load your accounts" with Retry, under the header. Start `api` again and press
   Retry. If instead the whole page is down when it loads, `/api/me` fails first and phase 1.1's
   "Cannot reach exTracker" screen shows, with its own Retry and without signing anyone out.
10. Open sign-up, create a second user in a private window, then close sign-up again. The second
    user sees no accounts. With the second user's cookie, `curl -X PATCH` on one of the first
    user's account ids, with `Origin` set to `APP_URL`, answers `404`. The same request without
    `Origin` answers `403`.
11. At 375 px wide the page has no horizontal scroll, and the details card sits below the list.
12. In `psql`: `accounts` has the rows, with `opening_balance_minor` in cents and `user_id` set,
    and `drizzle.__drizzle_migrations` lists four migrations.
13. `docker compose logs api` shows no account names, amounts or email addresses, including from
    step 9.

In development, run Postgres, `pnpm db:migrate`, `pnpm dev:api` and `pnpm dev:web`, then repeat
steps 2 to 6 on port 5173.

## Risks

- **PGlite runs Postgres 18; production runs 17.** PGlite 0.5.16 reports PostgreSQL 18.6, and it
  accepts `uuidv7()`, which Postgres 17 does not have. A migration or query using something new in
  18 passes the tests and fails in production. Step 4 and end-to-end check 1 apply the migration
  on Postgres 17, and CLAUDE.md gets the rule. `lower()`, equality and `ILIKE` give the same
  results on both, so the case-insensitive name check behaves the same, but text sort order does
  not (see "Test database").
- **PGlite has one connection.** Code that queries `db` inside a transaction hangs in the tests
  and quietly runs outside the transaction in production. The CLAUDE.md rule and the test and
  hook timeouts catch it. Better Auth routes its own calls inside a transaction to the transaction
  (`@better-auth/core`, `context/transaction.mjs`). The sign-up tests confirm it: they run with
  `transaction: true`.
- **PGlite is young.** It is at 0.x and releases often. Pin an exact version and run the whole
  suite on each upgrade. If it gets in the way, the fallback is the "Memory fake" option the owner
  turned down: an interface with an in-memory version for tests.
- **Test run time and memory.** Measured on a 10-core, 16 GB machine with little else running, the
  API suite went from 1.2 to 1.4 s (34 tests, 3 s of CPU time) to 5.0 to 5.8 s (40 tests, 20 s of
  CPU time). The test processes peak at about 2.9 GB together, and the largest at 1.4 to 1.8 GB
  (sampled every 40 ms). A started PGlite takes 0.6 to 0.8 GB, and a clone 80 to 180 MB more. A
  small CI runner starts fewer test processes at once, so it needs less in total. If it grows too
  slow or too big, there are two ways out. Share one database per file and `TRUNCATE` between
  tests: a few ms instead of about 100 ms, and one instance instead of two. Or build the migrated
  database once in a Vitest `globalSetup` and load it in each file: 140 ms instead of 600 ms to
  start and 250 MB less per file, but in watch mode a new migration is ignored until the watcher
  restarts.
- **Timeouts have little room under heavy load, and a slow query cannot be interrupted.** The
  slowest single test took 1.0 s on a quiet machine, 1.2 s under 10 busy loops, 3.0 s under 40 and
  4.4 s under 80 (a load average near 100), against the 5 s test timeout, which stays at its
  default. The template hook peaked at 8.8 s of its 30 s. Raise `testTimeout` if a CI runner
  flakes. PGlite runs a query on the main thread, so a slow or endless one blocks the whole
  process: Vitest's timeouts only fire once it returns, and `statement_timeout` is ignored. Give
  CI a job-level timeout when it is added.
- **The dependency layout is easy to undo.** Adding PGlite to the API's `dependencies` ships it
  (checked: 26 MB more), and deleting the override brings the peer link back. A test checks both.
  The override relies on pnpm honouring `-` for a peer edge, which pnpm 12.23 does; that test fails
  if a pnpm upgrade stops it.
- **A stricter currency check can stop a running server.** A server whose `DEFAULT_CURRENCY` is a
  withdrawn code (Node 26 accepted ANG, BGN, CUC, HRK, SLL, XDR, XSU and ZWL) refuses to start
  after the upgrade, with the schema's message. The README says so.
- **Amount input can be ambiguous.** When exactly three digits follow one separator, the locale
  decides (D15), and a person whose keypad does not match their locale can get the other reading.
  The form shows the amount as it will be saved while the person types, so a misreading is visible
  before saving.
- **Better Auth's error paths are unfamiliar.** Two of them print the raw error (see Logs).
  `onAPIError: { throw: true }` changes how errors reach `auth-routes.ts`. The existing sign-in
  tests and the log tests check that the 4xx answers stay the same, and that the 500 is
  `{ code, message }`.
- **Currency table upkeep.** A new ISO currency needs a code change. Removing an entry would break
  accounts that use it, so entries stay forever.
- **The "share of total" note only appears with one currency.** Until exchange rates arrive
  (D2), a person with accounts in two currencies sees no percentages. This goes away with exchange
  rates.
- **For later phases.**
  - **Records:**
    - refer to accounts with `ON DELETE RESTRICT` (D12);
    - add records dated after `opening_date` to `balanceMinor` (D4);
    - bring archiving (D11). Archive only at a zero balance, and decide whether names stay unique
      among archived accounts (D10), so that a closed "ING Checking" need not block a new one.
  - **Sharing:** changes `accounts.ts` and adds a membership table (D8).

## Notes from building it

**Step 1 (tests on PGlite)**, built with PGlite 0.5.16, drizzle-orm 0.45.4 and Better Auth 1.7.28.
Where the code differs from the plan, or the plan was wrong:

- **Run time, for the pull request.** The API suite went from 34 tests in 1.2 to 1.4 s (3 s of CPU
  time) to 40 tests in 5.0 to 5.8 s (20 s of CPU time). The whole repository's `pnpm test` takes
  about 7 s. Memory is in "Risks". The first test of a file takes 0.15 to 0.5 s on a quiet machine,
  because the template database is built in a `beforeAll` hook with a 30 s timeout. The hook takes
  0.6 s alone and 1.1 to 1.6 s when the files run in parallel under load. Built inside the first
  test it took 0.8 to 1.0 s alone and 1.5 to 2.9 s in a parallel run, against the 5 s test timeout.
- **PGlite stays out of the production image only with the override, given PGlite as an API dev
  dependency.** The plan said dev dependencies stay out of the Docker image, which is wrong for this
  package. See "Test database" for the mechanism. A root dev dependency also works without the
  override, but then the lockfile carries PGlite-suffixed variants of drizzle-orm and better-auth,
  and the web image's build stage installs PGlite too (checked). I first put PGlite in the
  workspace root with the override and credited the root placement; a review showed that the
  override does the work there.
- **`buildTestApp(env, overrides)`**, not `buildTestApp(overrides)`, because `env` was already the
  first parameter in the existing tests.
- **Added to `src/`:** `drizzleAuthAdapter()` in `auth.ts`, so the server and the tests share the
  adapter settings, and `DrizzleDb` in `db/client.ts`. Both the node-postgres and the PGlite
  database satisfy `DrizzleDb`. PGlite types `clone()` as `PGliteInterface`, which drizzle does not
  accept, so `support.ts` casts the result to `PGlite`; it is one.
- **Added to the tests:** `test-database.test.ts`, a sign-up atomicity test, a pinned reason for the
  closed sign-up test, and `TEST_LOG_LEVEL`. See "Tests".
- **Mutation check.** Of 17 deliberate breaks of production and helper code, the suite caught 15.
  It catches the same 13 production breaks as before the move, and also a column name that drifts
  from the migration. The atomicity test then caught `transaction: true`, which had survived, so
  16 of 17 are caught. The one that survives is the `await auth.$context` line, which has no
  effect on Better Auth 1.7.28 because it does no database work at start-up. The line stays,
  because `server.ts` waits for it too.
- **Limits of the helper.** Every file that imports `support.ts` starts a PGlite (about 1 s and
  1 GB), so import it only to build apps. It needs Vitest's default `isolate: true`: with
  `--no-isolate --maxWorkers=1` the template is shared across files and closed by the first. It is
  for sequential tests (see "Test database"). `health.test.ts` builds a database it never uses
  (about 1.2 s alone, 14% of a single-worker run); that is accepted, for one way of building apps.
- **Found on the way, and not caused by this step.** On the phase 1.1 code, when the password row
  cannot be written, sign-up prints the SQL parameters, which include the password hash, through
  `console.error('# SERVER_ERROR: ')`, and answers `500` with the JSON body `null`. When the user
  row cannot be written, Better Auth answers `422` and, at log level `error`, prints the
  parameters, with the email and no hash. `onAPIError: { throw: true }` fixes the body and the
  console, but the error then reaches `auth-routes.ts`, whose `request.log.error({ err })` prints
  the parameters, hash included (checked), until step 5 adds `cleanError`. So it is not a one-line
  fix: apply it together with the serializer. See "Logs stay free of money data".

**Step 2 (currency table)**, from the SIX list published on 2026-09-17:

- **Regenerating.** The XML marks a fund on the `CcyNm` element (`<CcyNm IsFund="true">`), not on
  `Ccy`. Reading it from `Ccy` keeps the funds and gives 165 codes. A country with no universal
  currency has no `Ccy` element, and a currency listed for several countries (EUR, USD) repeats
  with the same minor units. The result matches the plan: 155 codes, 16 with 0 minor units and 7
  with 3. The funds left out are XAD, BOV, CLF, COU, MXV, CHE, CHW, USN, UYI and UYW.
- **`currencyMinorUnits(code)` throws a `RangeError`** for a code that is not in the table, and
  does not fall back to 2: a wrong guess would show an amount a hundred times too large or too
  small. Codes reach it from the API, which only stores codes from the table, and entries stay
  forever, so it should not throw in practice. It uses `Object.hasOwn`, so `constructor` is not
  found on the prototype.
- **Tests:** `packages/shared/test/currencies.test.ts`, and a config test that `DEFAULT_CURRENCY`
  `BGN` and `HRK` are refused.

**Step 3 (account schemas)**, in `packages/shared/src/accounts.ts`. Where the code differs from the plan:

- **The year 0 is refused.** `z.iso.date()` accepts `0000-01-01`, but Postgres has no year 0: PGlite
  answers `22008 date/time field value out of range`, so a typed date would have been a `500`.
  `openingDate` in the input schemas therefore also needs a date from `0001-01-01` on. The response
  schema keeps the plain `z.iso.date()`. Other odd years pass (`0026-11-27`, which a date field
  produces while someone types the year), and the form shows the date before it saves.
- **`institution` also accepts `null`**, so a response can be sent back as a body, and `null` is
  the natural way for a client to clear it. Empty, blank and `null` all become `null`. A missing
  `institution` stays missing: on create it means none, on edit it means unchanged.
- **`updateAccountInputSchema`** is `createAccountInputSchema.omit({ currency: true }).partial()`
  and not a second list of fields, so the two cannot drift. Both stay strict (tested).
- **Added:** `accountTotalSchema` (one entry of `totals`), the length constants
  `ACCOUNT_NAME_MAX_LENGTH` and `INSTITUTION_MAX_LENGTH`, for the form's `maxlength`, and the
  inferred types. `balanceMinor` and the totals use `z.int()` without the single-amount limit,
  because a sum may exceed it.
- **Error messages** are short plain sentences (`Enter a name`, `Use at most 100 characters`,
  `That amount is too large`, `Enter a valid date`). The API prefixes the field name (D14).
- **Mutation check.** Four deliberate breaks (no year-0 check, a non-strict create schema, no
  `.int()`, no `.trim()` on the name) each failed at least two tests.

**Step 5 (logs)**, built before step 4, because it does not need the table. Where the code differs from the plan:

- **`pino-std-serializers` is a new dependency of the API** (catalog, 7.1.0, the version Fastify's pino
  already uses, so the lockfile only gains the link). The plan said other errors "pass through
  pino's usual error serializer", but pino is not importable from the API under pnpm, and Fastify
  does not re-export the serializer.
- **`cleanError` also cleans a query error inside a `cause` chain.** pino's serializer appends the
  message and stack of every cause to the error's own, so a `DrizzleQueryError` wrapped in another
  error would have put its parameters back into the log. The wrapper is serialized without its
  cause, and the cause is cleaned on its own. `cleanError` also drops the values from the stack: it
  starts with the message, so only the frames after it are kept.
- **A query error is found by its shape** (`query` is a string, `params` an array), not with
  `instanceof`, because pnpm can install drizzle-orm twice and then the class differs.
- **The Postgres `message` is kept, as planned, but it can hold a value** for a few errors
  (`invalid input syntax for type uuid: "…"`). Our routes validate ids, dates and amounts with Zod
  before they reach the database, so it should not happen. If a later route lets raw text reach a
  typed column, drop `message` there.
- **`buildApp` builds its options as a `FastifyServerOptions` value** before calling `Fastify()`.
  Spreading `options` straight into the call made TypeScript pick the HTTP/2 overload.
- **`writeAuthLog` (in `log.ts`) writes to the console** as `[Better Auth] message …`, without the
  timestamp and colors of Better Auth's own format, because `createAuth` has no access to the
  Fastify logger. It only cleans arguments that are errors.
- **The sign-up atomicity test no longer needs its `console.error` spy**: with `throw: true`
  nothing is printed.
- **Tests:** `test/logs.test.ts` (9 tests): `cleanError` on a real failed query from PGlite, wrapped
  in another error, and on other errors; the app's logger through a failing route and a direct
  `log.error`; and sign-up with the password row and with the user row refused, each at Better
  Auth's level `silent` and `error`. Those check pino's lines and every console call for the email,
  the exact hash (taken from `context.password.hash`) and the shape of a hash, and that `silent`
  prints nothing. The API suite went from 42 to 51 tests, in about 6 s. The accounts failure test
  waits for step 6.
- **Mutation check.** Six deliberate breaks (no cleaning at all, no `err` serializer in `buildApp`,
  no `onAPIError: { throw: true }`, no `logger.log`, no cause-chain branch, a stack that keeps its
  message) were each caught by at least one test.

**Step 4 (table and migration)**, built after step 5. Where the code differs from the plan:

- **Migration `0003_thin_nighthawk.sql`** has what the plan asked for: the ten columns, both `CHECK`s
  (`accounts_type_check`, `accounts_currency_check`), the foreign key with `ON DELETE cascade`, and
  the unique index `accounts_user_name_key` on `("user_id",lower("name"))`. drizzle-kit asked no
  questions. `id` defaults to `pg_catalog.gen_random_uuid()`, as the auth tables do.
- **`updated_at` also has `$onUpdate(() => new Date())`**, which the plan did not have: it left
  `updated_at` to the update query. With it, an update through Drizzle sets the column even if a
  route forgets. It changes no SQL, and the update query in step 6 can still set it too.
- **The type list in the `CHECK` is written out in `accounts-schema.ts`**, not built from
  `ACCOUNT_TYPES`. drizzle-kit does not load `@extracker/shared` from source, so importing it there
  would need shared built before every `pnpm db:generate`. A test inserts each value of
  `ACCOUNT_TYPES`, so the two lists cannot drift.
- **Checked on Postgres 17.12**, in an isolated Compose project (own project name, volume and env
  file, so the stopped `extracker` project and its volume were not touched): the `migrate` service
  exited 0 with four migrations recorded, and `\d accounts` shows the columns, both `CHECK`s, the
  unique index and the foreign key. The same rules the tests check also hold there, run in a
  transaction that was rolled back: both `CHECK`s refuse bad values (`credit`, `eur`, `EURO` and
  `EUR` plus a newline), a name that differs only in case is refused for the same user and accepted
  for another, the largest amount and `2024-02-29` are stored exactly, and deleting a user deletes
  their accounts. Postgres 17's `DETAIL` for these errors repeats the row and the key values, which
  is why `cleanError` drops `detail`.
- **Tests:** `test/accounts-table.test.ts` (20 tests) runs against the real migration on PGlite:
  the defaults, exact amounts and dates, every account type, the type and currency `CHECK`s,
  names per user and ignoring case, the foreign key and the cascade, and `updated_at`. The API suite
  is now 71 tests. The routes' own tests (step 6) still cover the cascade through a signed-in user.
- **Mutation check.** Six deliberate breaks of the SQL (no cascade, a case-sensitive index, an
  unanchored currency pattern, `other` missing from the type list, no default balance, `integer`
  instead of `bigint`) were each caught by at least one test.

**Step 6 (API)**. Where the code differs from the plan, and what the tests found:

- **Files.** `accounts.ts` (queries), `account-routes.ts` (the plugin), `http-error.ts` (`httpError` and
  `parseBody`) and `response-schema.ts`, which now holds `toResponseSchema` and `errorJsonSchema`, moved
  out of `app.ts` because both files use them. `AppDependencies` has `db`; `server.ts` and
  `buildTestApp` pass it.
- **No `toAccountResponse`.** The queries select exactly the response's columns, so `user_id` cannot
  reach a client, and `toAccount` only narrows `type` to the shared union (the `CHECK` keeps it
  there). Fastify's serializer would also drop an unknown key.
- **The list is sorted in JavaScript**, with `Intl.Collator('und')` and the id for ties, not with
  `ORDER BY`. Of the plan's two options this one does not depend on the database's collation or on
  whether a Postgres build has ICU (`COLLATE "und-x-icu"` does). A test puts `Émile` between `bravo`
  and `Zed`, which sorts differently by code point.
- **`balanceMinor` needs `.mapWith(Number)`, and PGlite cannot show it.** node-postgres returns
  `bigint` as text, so without it the totals become string concatenation (`"0214000-9999…"`) and
  `GET /api/accounts` answers 500 on a real server, while all 65 route tests passed on PGlite. Found
  with a smoke test on Postgres 17. A test now runs the list on a PGlite whose parser for type 20
  returns text, as node-postgres does (`createTestDatabase(folder, options)`), and fails without
  `mapWith`. Typed columns (`bigint(…, { mode: 'number' })`) were never affected.
- **A NUL character in a name or institution was a 500.** Postgres text cannot hold it, and Zod let it
  through. `accountNameSchema` and `institutionSchema` (step 3) now refuse it with `Remove the null
  character`, in the shared package, so the form can say so too. Other control characters are fine.
- **Body parsing runs before `requireSession`**, because Fastify parses the body before the
  pre-handler. A request that is not JSON gets `400` even when signed out. Not a problem, but a test
  of `401` must send a valid body.
- **A bodiless `DELETE` must not send `Content-Type: application/json`.** Fastify answers `400
  FST_ERR_CTP_EMPTY_JSON_BODY` before the origin check. Step 7's `sendJson` sets the header only
  when it has a body, and curl users should do the same. I kept Fastify's JSON parser: a hand-made
  one that accepts an empty body would lose its protection against `__proto__` keys.
- **Checked on Postgres 17 over node-postgres** with a script that drives the real stack
  (`createDatabase`, Better Auth on Postgres, `buildApp`): 20 checks, all passing. That includes the
  amounts and dates as numbers and `YYYY-MM-DD`, `409 ACCOUNT_NAME_TAKEN` from a real Postgres error,
  six `POST`s of one name at once (one `201`, five `409`: the race PGlite cannot run), another user's
  `PATCH` and `DELETE` answering `404`, and a failed insert answering `500` with the code and
  constraint in the log and no name or amount. The script was not committed. The Docker run in step 9
  still covers the stack as a whole.
- **Tests:** `test/accounts.test.ts` (68 tests) and one more in `packages/shared`. They cover `401`
  and `403` on every route, create, 19 refused inputs and two bad bodies, names (including two at once),
  the list's ownership, order and totals, `PATCH` (`{}`, clearing the institution, `409`, an
  account changing its own case), `DELETE`, other users' accounts answering exactly like missing
  ones, malformed ids, `totalsByCurrency`, and the log test for a failed insert. `captureOutput`
  moved to `support.ts` for it. "Deleting a user deletes their accounts" stays in
  `accounts-table.test.ts`. The API suite is 139 tests and takes about 17 s (6 s before), because
  every route test signs up, which hashes a password, and clones a database.
- **Mutation check.** Ten deliberate breaks (list, update and delete without the owner filter; a name
  conflict never detected; the id not validated; totals not ordered; the list not sorted; no
  `requireSession` on `POST`; no body validation; no `mapWith`) were each caught by at least one
  test.

**Step 7 (Web)**. Where the code differs from the plan, and what the checks found:

- **Files added to the plan's list:** `account-types.ts` (labels), `account-form.ts` (the form's
  values, `validateAccountForm`, `formFromAccount` and `currencyOptions`, all pure, so the Node tests
  reach them) and `LoadError.tsx` (the "Cannot load … / Retry" block that the Accounts tab and the
  dashboard card share). `AccountsPage.tsx` is the container and `AccountsView` its props-only view;
  `AccountFormDrawer` holds the state and `AccountFormView` renders it.
- **`onSessionEnded` takes `(error, query?)` and ignores the `me` query's own 401.** As the plan
  wrote it, a 401 from `me` would invalidate `me`, which fetches again, fails again, and calls the
  handler again. A test fakes the client and checks that the loop cannot start. The browser run
  below ends a session with a drawer open and lands on `/login?next=/accounts/new`.
- **The amount field in the edit form uses `formatPlainAmount`**, which writes the locale's decimal
  mark with no grouping (`2140.00` in `en-IE`, `2140,00` in `nl-NL`). `formatMoney` would give
  `€2,140.00`, and saving that unchanged would read the comma the wrong way. A test saves each
  account unchanged in four locales and gets the same input back.
- **A field with two problems shows the first message the schema gives** (a 101-character name with a
  NUL character shows "Use at most 100 characters"). The mutation check found that no test pinned it.
- **The save waits for the list before it navigates.** `AccountFormDrawer` awaits
  `invalidateQueries(['accounts'])` and then navigates to `/accounts/:id`. Without the wait the page
  would still hold the old list, not find the new id, and redirect to `/accounts`. The page redirects
  on an id that is not in the list, and the browser run checked both addresses
  (`/accounts/<unknown>` and `…/edit`).
- **`NOT_FOUND` on a save** (the account was deleted in another tab) shows "This account no longer
  exists." in the form and reloads the list, so the page then leaves the dead address. Not run in the
  browser: it is covered by the message test and by reading the code.
- **A duplicate name** (`ACCOUNT_NAME_TAKEN`) is shown under the Name field, with focus moved there, and
  the drawer stays open. Other server errors go in the form's alert region.
- **Styles.** `.figure`, `.tnum`, `.row`, `.btn-danger` and `.icon-btn` are copied from the designs
  unchanged (checked line by line against `docs/designs/v1/components.css`). `.right` is not copied
  because nothing uses it yet. `.row[aria-current="true"]` is in `app.css`, not in the copy of
  `components.css`, so that file stays an unchanged copy. The drawer, the layout and the dashboard
  grid are classes in `app.css`, with no inline styles.
- **Tests:** web 52 to 239 (shared 58 and API 139 are as before). New files: `money.test.ts`,
  `dates.test.ts` (it pins `TZ=Pacific/Kiritimati`, because `toISOString()` is only a day off in a
  zone ahead of UTC), `session-ended.test.ts`, `account-logic.test.ts` and `accounts-views.test.tsx`;
  `fetchers.test.ts` and `pages.test.tsx` grew. The views are checked with `renderToStaticMarkup`,
  which writes `noValidate` and orders attributes its own way, so those tests match patterns.
- **Mutation check.** 34 deliberate breaks: 5 in `money.ts` and `dates.ts`, and 29 in the grouping,
  share, session, fetch, form, error-message and view code. 33 were caught at once. The one that
  survived (the last message for a field winning over the first) got the test above, and is now caught.
- **Checked in a real browser.** Playwright's Chromium drove the dev servers (Vite and the API on
  Node) over Postgres 17, in an isolated container that was removed afterwards, with `StrictMode` on.
  23 steps passed: signed-out redirect with `?next=`; sign-up; the empty dashboard card and tab; the
  drawer opening with Name focused; empty-submit errors with focus on the first; adding three
  accounts (two spellings of one institution become one group, with its total); a duplicate name;
  Escape closing the drawer; edit with the currency locked; an unchanged save keeping the balance;
  Back after a save not reopening the drawer; delete with the in-drawer question; unknown ids; deep
  links; the dashboard card; no `style=` attributes; no sideways overflow at 390 px; and a `401` on
  save sending the person to sign in. The console showed only the expected `401` and `409`
  responses. I looked at the screenshots: they match the designs' layout, and errors are not red. The
  Vite server sends no Content-Security-Policy, so the policy itself is left to step 9 in Docker.
  The script was not committed.

**Step 8 (Docs)**. Where the docs differ from the plan's list:

- **README.md:** the opening lines describe the Accounts tab and the per-currency totals;
  `DEFAULT_CURRENCY` says a withdrawn code such as `BGN` or `HRK` stops the API from starting
  (`loadConfig()` throws at start-up, tested in `config.test.ts`); and "account" now means only a
  money account: the section is "Users and sign-in", and the text says "sign up" or "user". The bold
  **Create an account** stays, because it is the label of the link on the sign-in page.
- **`schema.ts` is no longer the file to change.** It only exports `auth-schema.ts` and
  `accounts-schema.ts`, so the README's migration steps and CLAUDE.md's `Migrations` and `Commands`
  lines now say "change a table file in `apps/api/src/db/`", and that a new file must be exported
  from `schema.ts`, which drizzle-kit reads.
- **CLAUDE.md:** `db` in `AppDependencies` and the owner-in-the-same-statement rule; money as `bigint`
  minor units (the `Minor` names, the currency table, `.mapWith(Number)`, formatting from a decimal
  string); request bodies parsed in the handler and response schemas without transforms; `{ err }`
  and `cleanError`; `onSessionEnded` and the page's own loading and Retry states, with `sendJson`;
  the drawer's `showModal()` and `StrictMode` rule; inline styles in the designs become classes.
- **The line "Money accounts will need the name `accounts`" is replaced, not only removed.** It now
  says `accounts` is the money table and `auth_accounts` the sign-in one, with the rule for the word
  "account", and that the `CHECK`'s type list is written out and a test keeps it equal to
  `ACCOUNT_TYPES`.
- **Left alone:** the sign-up screens still say "Create an account", and Better Auth's message
  "An account with this email already exists" is in `auth-errors.ts`. The plan asked only for the
  README wording, so changing what people read on screen is a separate decision.

**Step 9 (End-to-end check)**, run on 2026-12-04 in Chromium (Playwright), against a Compose project
of its own (project name, volume, port 18080 and env file), so the stopped `extracker` project and its
volume were not touched. Everything the run created was removed afterwards.

- **Docker: all 13 steps pass**, on a fresh database. They included the `migrate` service exiting 0 with
  four migrations recorded; the grouped list and the headings (`€2,225.50 and US$310.00 across 3
  accounts`, then `€2,235.50 …` after the fourth account, which joined the `revolut` group with a
  `€95.50` total); the taken name; the locked currency; the delete; the dashboard card; the
  second user seeing no accounts; the `curl` checks (below); 375 px; the rows in `psql`; and the logs.
  The first run had one failure, in my script: it expected an account address after Escape on
  `/accounts/new`, which goes back to `/accounts`. I fixed the script and ran the whole list again
  on a fresh database.
- **The Content-Security-Policy gets no violations.** nginx sends `default-src 'self'; frame-ancestors
  'none'; base-uri 'self'; form-action 'self'`. The run listened for `securitypolicyviolation` events
  and read the console on sign-up, the dashboard, the Accounts tab, the drawer, the outage and
  sign-in: none. The only console errors were the expected `401`s, one `409` and two `504`s. Vite's
  dev server sends no policy, so this is the first run that checks it.
- **Step 8 ends on the drawer.** The stale save sends to `/login?next=/accounts/new`, and after signing
  in the address is `/accounts/new`: the Add account drawer, empty, not the list. It is where the
  person was, so I left it. If it is not wanted, the drawer routes could be left out of `next`.
- **Step 9, and what nginx answers.** With `api` stopped, nginx answers `504` after its 3 s
  `proxy_connect_timeout`, not `502`. The Accounts page showed "Cannot load your accounts", with the
  header and tabs, after the one automatic retry. After `docker compose start api`, nginx reached the
  container again and Retry loaded the list. After `docker compose up -d api` recreated the container
  (to close sign-up), nginx reached it too, so the README's way of switching sign-up works. With the
  API down for the whole page load (checked on the dev servers) the person sees "Cannot reach
  exTracker" and stays signed in.
- **Step 10.** `PATCH` on the first user's account with the second user's cookie answers `404`
  `{"code":"NOT_FOUND","message":"Account not found"}` with `Origin` set, and `403`
  `{"code":"INVALID_ORIGIN",…}` without it. `DELETE` also answers `404`, the second user's list is
  `{"accounts":[],"totals":[]}`, and the first user's account is unchanged in the database. With
  sign-up closed, `/signup` shows "Sign-up is closed on this server".
- **Steps 12 and 13.** `psql` shows three rows, with `200000`, `8550` and `1000` in cents, the dates
  as written and an owner on each, and four migrations. The 30 `api` log lines hold no account name,
  institution, amount, email address or password, and they do show the
  `/api/accounts` requests, so the check was not looking at nothing.
- **Development: steps 2 to 6 pass on port 5173**, with Postgres 17, `pnpm db:migrate`, `pnpm dev:api`
  and `pnpm dev:web`, using the README's settings. The only console errors were a `401` and a `409`.
- **Noticed, and left alone.** Shares are whole percents of the total, so they need not add up to
  100 (95%, 4% and 0% for an account with 0.48%).
- **The scripts were not committed.** They are in the session's scratchpad.
