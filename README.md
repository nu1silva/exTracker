# exTracker

An open-source personal expense tracker, built to be multi-user.

So far you can sign up, sign in and out, and keep a list of your money accounts (bank accounts,
savings, wallets and cash, each with its own currency and an opening balance) on the Accounts tab
and the dashboard. Totals are given for each currency. You can record what happens to your money:
expenses, income, refunds and transfers between your accounts. The Records tab lists one month at a
time, and an account's balance is its opening balance plus its records. The Budgets tab sets a
monthly limit for one or more of your expense categories and shows, month by month, what is left
(see below). The Analytics tab shows income against expenses, spending by category and your balance
over time, in one currency at a time (see below). The dashboard shows a month at a glance: your
total balance with a line for each day, what came in and went out, and how the month's spending
compares with the month before (see below). The Settings tab changes your name, base currency, number and date format, light or
dark theme and password, and keeps your categories and their subcategories, which records use. An
account or a category you no longer use can be archived, keeping its records, and a category with
records can be deleted by moving them to another one. Screen designs for the planned app are in
[docs/designs/v1](docs/designs/v1/README.md).

## Budgets

A budget has a name, a monthly limit and one or more of your expense categories, each with its
subcategories. A category is in one budget at most. What a budget has spent in a month is its
categories' expenses dated in that month, less their refunds. Income and transfers never count.

- **Currency.** A budget is in your base currency when you make it and keeps that currency, even if
  you change your base currency later. Spending in other currencies is shown beside the budget
  ("Also $50.00 in USD, not counted.") and is not added to it.
- **One limit for every month.** The tab shows any month (Previous and Next), against the same limit
  and the same categories.
- **Day-to-day or fixed.** A day-to-day budget, such as Food, is measured against today: the line on
  its bar marks today's share of the month, and the row says whether you are ahead of it or under
  it. "Left for day-to-day spending" is shared over the days after today. A fixed cost, such as
  rent, is paid once a month, so it has no line and is left out of that figure.
- **Archiving and deleting a category.** An archived category stays in its budget and its spending
  still counts, because its records can still be edited. A budget whose categories are all
  archived, or that has none left, is set aside: it is listed under "Set aside" and left out of the
  totals until a category is restored or chosen. Deleting a category (by moving its records to
  another) takes it out of its budget, and the budget stays.

## Analytics

The Analytics tab shows where your money went and what you kept. It has three cards, which follow
the month you select:

- **Income against expenses**, a column for each month, as a chart or a table. Expenses are your
  expenses less your refunds. Transfers are in neither.
- **Spending by category** for the selected month, largest first, with each category's subcategories
  under it. A mark on each bar shows what the month before spent, and the amount is written under
  the name. For this month, the month before is counted up to the same day, so you compare 17 days
  with 17 days. **See these records** opens the Records tab on that month and category.
- **Balance over time**, your balance at the end of each month, and today for this month.

- **One currency at a time.** Amounts in two currencies are never added. The Accounts menu offers
  "All accounts in EUR" for each currency your accounts use, then each account. Archived accounts
  are listed apart and still count in "All accounts".
- **The period** is the last 12 months, this month, this year or a custom range of up to 12 months.
  A period that includes this month ends today. The period, the month you select and what is shown
  are in the address, so Back works and a link can be shared; chart or table, and the category you
  have open, stay in the browser.
- **The dashboard's Where it went** card is this month so far, in your base currency if you have an
  account in it, and otherwise in the first currency your accounts use by code. Spending in other
  currencies is listed under it ("Also $50.00 in USD, not counted.").

## Dashboard

The dashboard opens with an overview of one month, in your base currency if you have an account in
it, and otherwise in the first currency your accounts use by code. The arrows change the month, back
to the one your first account was opened in, and move the cards that are about a month with it:

- **The overview** has your total balance and how far it moved since the end of the month before, a
  line with one step for each day, and a button for each day. Pick a day to see its balance and what
  came in and went out that day. Below it are **Money in**, **Money out** and **Kept so far** (or
  **Short so far**). For this month, **Left for day-to-day** is what your day-to-day budgets have
  left, shared over the days after today.
- **Where it went**, **Day-to-day budgets** and **Spending against the month before** show the same
  month. Spending against draws what the month has spent, day by day, against the whole month
  before, and says how much more or less it is by the day you picked.
- **This month ends today.** A record dated later is in none of these figures until its day, so the
  total can differ from the Accounts tab, which counts it at once. A transfer moves your balance
  between accounts, and is in neither money in nor money out.
- **Other currencies** are listed under the total ("Also $842.40 in USD, not counted.") and never
  added: there are no exchange rates.
- The month and the day are in the address, so Back works and a link can be shared. **Accounts**
  and **Latest records** are about now and do not change with the month.

## Layout

| Path | Contents |
| --- | --- |
| `apps/api` | Fastify API, sign-in with Better Auth, Drizzle tables (`src/db/`) and SQL migrations (`drizzle/`) |
| `apps/web` | React single-page app built with Vite, served by nginx in Docker |
| `packages/shared` | Zod schemas and the TypeScript types inferred from them, used by both apps |
| `docker-compose.yml` | `db`, `migrate`, `api` and `web` services |

## Requirements

- Docker with Compose v2, to run the stack.
- Node.js 26 and pnpm 12.23.0, only to run tests or develop outside Docker.
  The repository has an `.nvmrc`: `nvm install` then `npm install --global pnpm@12.23.0`.

## Run the stack

```sh
cp .env.example .env
# In .env, set POSTGRES_PASSWORD to the output of: openssl rand -hex 24
# and AUTH_SECRET to the output of: openssl rand -base64 32
docker compose up --build
```

Open <http://localhost:8080>. It sends you to the sign-in page. Sign-up is closed until you open
it, so create the first user as described below.

Startup order: `db` becomes healthy, `migrate` applies pending migrations and exits with
code 0, then `api` starts, then `web`. nginx in `web` serves the app and proxies `/api/*` to
the API with the path unchanged: the API serves every route under `/api`.

```sh
curl http://localhost:8080/api/health    # {"status":"ok","database":"up"}, or HTTP 503 with "down"
docker compose ps -a                     # migrate shows "Exited (0)"
docker compose logs -f api
docker compose down                      # stop; add -v to also delete the database volume
```

## Users and sign-in

Users sign in with an email and a password of 12 to 128 characters. Users and sessions are kept
in the project's own Postgres. A session lasts 7 days and is extended while the app is in use.

### Create the first user

Sign-up is closed by default, so strangers cannot sign up on a server they can reach.

1. In `.env`, set `AUTH_SIGNUP_ENABLED=true`, then run `docker compose up -d api`.
   (`docker compose restart` does not reread `.env`.)
2. Open the app, choose **Create an account**, and sign up. You are signed in straight away.
3. Set `AUTH_SIGNUP_ENABLED=false` again and run `docker compose up -d api`.

Do the same whenever someone else needs to sign up.

### Settings, passwords and deleting a user

Each person changes their own name, base currency and number and date format on the Settings tab.
The email cannot be changed yet, because that needs outgoing email. The light or dark theme is kept
in the browser, so it applies on that device only.

- **Changing the password** signs out every other device. The device you changed it on stays
  signed in. **Sign out other devices** does the same without changing the password, for a lost
  phone.
- **Deleting a user** asks for the password. It removes the sign-in, every session, every money
  account, every category and every record of that user, and cannot be undone. Someone who wants
  back in signs up again, which needs sign-up open (see above). If the last user is deleted, the server has no users and sign-up is
  closed: follow "Create the first user" again.

### Categories

Categories are kept on the Settings tab: a category (Food) and its subcategories (Groceries,
Restaurants), each category an expense or an income. Expense categories have a color from a fixed
palette, and the color's name is always shown beside it. A subcategory is shown in its parent's
color. The kind of a category cannot change. Deleting a category deletes its subcategories, after a
question that says how many.

Every new user starts with a suggested set (8 categories and 16 subcategories), added when they sign
up. Someone who signed up before categories existed, or deleted them all, sees an empty list and
can add the same set with **Add suggested categories**. Names are unique among your categories, and
among the subcategories of one category, ignoring case: "Other" can be under Food and under
Shopping. Every expense, income and refund has a category. A category with records is archived, or
deleted by moving its records to another category: see Archiving below.

### Records

Add a record with **Add record** in the header, on any page, or with **Transfer** on an account. A
record is an expense, an income, a refund or a transfer. It has an account, an amount in that
account's currency, a date, a category (not for a transfer) and an optional description. A transfer
moves money between two of your accounts; between accounts in different currencies you also enter
the amount that arrived, and the app shows the rate you got.

- **A record's date is after its account's opening date.** The opening balance is the balance at the
  end of that day, so a record on or before it would count twice. A new account's "Balance on"
  starts as yesterday. To enter older records, first move the account's opening date back to an
  earlier day, and change its opening balance to your balance at the end of that day. An opening
  date cannot move to or past a record the account already has.
- **A record can be dated ahead**, up to a year after today, such as rent paid in advance. It counts
  in the balance at once. The dashboard's Latest records card shows the last 30 days up to today, so
  it waits for its day.
- **An account with records cannot be deleted**: archive it instead (see Archiving below). A
  transfer is a record of both of its accounts.
- **The Records tab** shows one month, chosen with Previous and Next. The month, the account, the
  category and the kind of record are in the address, so Back works and links to a filtered list can
  be shared; the text typed in the search box stays in the browser and is never sent or put in the
  address. Choosing a category also shows the records of its subcategories.

### Archiving

An account or a category you no longer use can be archived. It leaves the record form and the lists,
and its records stay as they are.

- **An account is archived at a zero balance**, with **Archive account** in its form. Transfer what is
  left to another account, or record how it was spent, first. Archived accounts are listed under
  **Archived accounts** on the Accounts tab, still count in the totals, and are restored from their
  details.
- **Records on an archived account cannot change.** They open read-only, transfers to or from it
  included, because changing one would move its balance off zero. Restore the account to change or
  delete them. An archived account can be renamed, but its opening balance and date cannot change.
- **Archiving a category archives its subcategories with it**, and restoring it brings them back as
  they were. A record keeps an archived category, also when it is changed, but a new record cannot
  use one. Archived categories are listed under **Archived categories** in Settings.
- **Names stay taken while archived.** To use a name again, rename the archived one, or restore it.
- **A category with records is deleted by moving its records.** Deleting it asks for the category
  that takes them, then **Move records and delete** moves the records of the category and of its
  subcategories and deletes them, all or nothing. It cannot be undone.

### Open the app at its configured address

`APP_URL` must be the address exactly as people type it in the browser: scheme, host and port.
Compose sets it to `http://localhost:${WEB_PORT}`. Any other address is refused, and the sign-in
page says to check `APP_URL`. `http://127.0.0.1:8080` and a LAN address such as
`http://192.168.1.20:8080` are different addresses from `http://localhost:8080`.

Session cookies are marked `Secure` only when `APP_URL` starts with `https://`, so the app also
works over plain HTTP inside your own network.

### Forgotten password

There is no outgoing email yet, so there is no reset link. Someone with shell access to the
server sets a new password instead. It also signs the user out everywhere.

```sh
docker compose exec api node dist/reset-password.js sam@example.com
```

The command asks for the new password twice and does not show it. It never takes the password
as an argument, because arguments end up in shell history. Outside Docker, run
`pnpm user:reset-password sam@example.com`.

### Behind another proxy

The API limits sign-in, change-password and delete-user attempts per address, using the `X-Real-IP`
header that nginx sets. If you put another proxy in front of nginx, every user then shares that
proxy's address and one limit. Configure nginx's `real_ip` settings to trust your proxy. Limits are
kept in memory, so they reset when the API restarts.

## Environment variables

All configuration comes from environment variables. `.env.example` lists every one with a
comment. Never commit `.env`.

| Variable | Default | Used by | Purpose |
| --- | --- | --- | --- |
| `POSTGRES_USER` | `extracker` | db, migrate, api | Database user |
| `POSTGRES_PASSWORD` | none, required | db, migrate, api | Database password. Letters and digits only, because it is also put into a URL |
| `POSTGRES_DB` | `extracker` | db, migrate, api | Database name |
| `DATABASE_URL` | built by Compose | migrate, api | Postgres connection URL. Set it yourself only outside Docker |
| `API_HOST` | `0.0.0.0` | api | Address the API listens on |
| `API_PORT` | `3000` | api, web | API port inside the Compose network |
| `LOG_LEVEL` | `info` | api | `fatal`, `error`, `warn`, `info`, `debug`, `trace` or `silent` |
| `APP_URL` | `http://localhost:${WEB_PORT}` in Compose. Required outside it | api | Public address of the web app, exactly as people type it in the browser. Scheme, host and port must all match, or every sign-in is refused. Use `http://localhost:5173` with `pnpm dev:web` |
| `AUTH_SECRET` | none, required | api | Signs session cookies. At least 32 characters: `openssl rand -base64 32` |
| `AUTH_SIGNUP_ENABLED` | `false` | api | `true` lets anyone who can open the app sign up |
| `DEFAULT_CURRENCY` | `EUR` | api | Base currency of every new user, who can change their own in Settings. A current ISO 4217 code: one that ISO has withdrawn, such as `BGN` or `HRK`, stops the API from starting |
| `DEFAULT_LOCALE` | `en-IE` | api | Locale of every new user (BCP 47), who can change their own in Settings |
| `WEB_PORT` | `8080` | web | Host port for the web app |
| `API_UPSTREAM` | built by Compose | web | Where nginx sends `/api` requests |
| `API_PROXY_TARGET` | `http://localhost:3000` | web dev server | Where `pnpm dev:web` sends `/api` requests |

## Tests and checks

```sh
pnpm install
pnpm test         # Vitest, every package
pnpm typecheck    # TypeScript strict mode, every package
pnpm build
```

The tests need no database server: the API tests run Postgres inside the test process, using
[PGlite](https://pglite.dev) (Postgres compiled to WebAssembly) with the real migrations applied.

## Database migrations

1. Change a table in `apps/api/src/db/`. `schema.ts` exports every table file, and drizzle-kit reads it.
2. Run `pnpm db:generate`. drizzle-kit writes a new SQL file to `apps/api/drizzle/`.
3. Commit the SQL file with `apps/api/drizzle/meta/`. The `migrate` service applies it on the
   next `docker compose up`.

If a change both drops a table and adds one, make it in two runs (drop, generate, then add,
generate). In one run drizzle-kit asks whether the table was renamed, and without a terminal that
question fails while drizzle-kit still exits with code 0. Check that the new SQL file exists.

Money accounts are the `accounts` table (`accounts-schema.ts`), categories are the `categories`
table (`categories-schema.ts`) and records are the `records` table (`records-schema.ts`). The sign-in tables (`users`,
`sessions`, `auth_accounts`, `verifications`) are generated from Better Auth's options in
`apps/api/src/auth.ts`:

```sh
pnpm auth:generate   # rewrites apps/api/src/db/auth-schema.ts; then run pnpm db:generate
pnpm auth:check      # after a Better Auth upgrade: fails if the tables are missing anything
```

## Develop without Docker

Run Postgres 17 yourself. In `.env`, set `DATABASE_URL`, `AUTH_SECRET`,
`APP_URL=http://localhost:5173`, and `AUTH_SIGNUP_ENABLED=true` if you need to sign up
(optionally also `API_HOST=127.0.0.1`). Then:

```sh
pnpm db:migrate
pnpm dev:api    # http://localhost:3000/api/health, restarts on changes
pnpm dev:web    # http://localhost:5173, proxies /api to the API
```

Both read `.env` from the repository root and load `packages/shared` from its TypeScript source.

## Demo data

To try the app with three months of made-up money (five accounts, about 120 records, four budgets),
add a demo user, `demo@example.com`:

```sh
pnpm demo:seed          # a new password is made up and shown once
pnpm demo:seed reset    # delete the demo user, then add them again, with dates up to today
pnpm demo:seed remove   # delete the demo user and everything they own
```

It touches no other user, and only runs against a database on this machine. It needs
`DATABASE_URL` and `APP_URL` like the API does. The Compose database is not published on the host: for
`docker compose`, add a `docker-compose.override.yml` (it is git-ignored) with
`services: { db: { ports: ["127.0.0.1:5432:5432"] } }`, run `docker compose up -d db`, and set
`DATABASE_URL=postgres://<POSTGRES_USER>:<POSTGRES_PASSWORD>@127.0.0.1:5432/<POSTGRES_DB>`.

## Versions

Node.js 26 LTS, PostgreSQL 17, Fastify 5.12, Better Auth 1.7, Drizzle ORM 0.45, Zod 4, React 19,
React Router 8, Vite 8, TanStack Query 5, Vitest 5, TypeScript 7. Exact versions are pinned
once, in the `catalog` of `pnpm-workspace.yaml`.

## License

[GNU Affero General Public License v3.0](LICENSE) (`AGPL-3.0-only`). If you run a modified
version as a network service, you must offer its users the source code of your version.
