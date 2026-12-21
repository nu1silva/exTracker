# Phase 1.9: Dashboard overview

- **Status:** Built on `feature/dashboard-overview` (steps 1 to 6), and checked end to end on
  2026-12-21 (below). The five questions were settled by the project owner on 2026-12-21. Not
  reviewed with `/review-plan`
- **Date:** 2026-12-21
- **Branch:** `feature/dashboard-overview`

## Goal

A signed-in person opens the dashboard and sees their month at a glance, as `dashboard.html` draws
it: the blue overview with the total balance and how it moved since the month before, a balance line
with one step a day, a row of day buttons that show that day's balance, money in and money out, and
four facts (Money in, Money out, Kept so far, Left for day-to-day). A card, "Spending against
October", draws what was spent so far this month against the month before, day by day. The month
arrows in the overview move the whole dashboard, so Where it went and Day-to-day budgets show the
same month.

Phase 1.8 built "Where it went" and left these two because they need records summed by day, which
nothing else did (its D1). The API already gives the balance at the end of any date
(`GET /api/balances`, 1.8's D6) and the budgets' figures; the one new sum is income and spending by
day. Accounts and Latest records are about now, so they do not change.

## Questions for the project owner

Asked one at a time, on 2026-12-21. All five were answered as the draft recommended.

1. **Do the month arrows move the whole dashboard or only the overview?** **Settled:** the whole
   dashboard: the overview, Where it went, Day-to-day budgets and Spending against. Accounts and
   Latest records stay "now" (D1). The other answers were the overview and Spending against only,
   and no arrows yet.
2. **Does the overview end today for the current month?** **Settled:** yes, as Analytics does (D3).
   It can differ from the Accounts tab, which counts records dated ahead, until their day. The other
   answer was to count them, as the Accounts tab does.
3. **Which currency?** **Settled:** the base currency, with other currencies listed as "not
   counted" and no menu, as Where it went does (D4). The other answer was Analytics' menu.
4. **Does the Spending against card follow the day picked in the overview?** **Settled:** yes
   (D9). The design moves it with the pointer only. The other answer was the design's own hover.
5. **Are the Status lines of plans 1.1, 1.4 and 1.5 fixed on this branch?** **Settled:** yes, as a
   commit of its own, done before this plan.

## Scope

**In:**

- `GET /api/daily-totals?from=&to=`: each day's income and spending, per account (D5).
- `MAX_BALANCE_DATES` from 13 to 32, so one request gives a month's every day (D6).
- The overview at the top of the dashboard in place of the welcome line (D7, D8), with its month in
  the address (D2).
- "Spending against October" (D9).
- `WhereItWentCard` and `DashboardBudgetsCard` take the month they show (D1).

**Out, left for later phases:**

- Export CSV, exchange rates (so the design's "exchange loss" and Wise USD shown in euros), splits,
  recurring records, Reconcile: as in phase 1.8.
- A currency menu on the dashboard (question 3).
- Notes under each account on the dashboard's Accounts card ("Reconciled 31 Oct"): Reconcile is not
  built.

## Decisions

| # | Decision | Why |
| --- | --- | --- |
| D1 | The month arrows move the overview, Where it went, Day-to-day budgets and Spending against. Previous is off at the earliest month in which an account was opened, next at the current month. Accounts and Latest records do not change | Chosen by the project owner. Each card already takes a month in its figures (`whereItWent`, `budgetMonth`, `comparisonRange`), so only their containers read today's month. Showing October in the overview and November below it would be wrong. A month before any account has nothing to show |
| D2 | The address holds the month and the day: `/?month=2026-10&day=12`. A `month` that is not valid, after the current month or before the earliest one falls back to the current month; a `day` that is not a counted day falls back to the last counted day. Choosing a day replaces the address, and the arrows push one | As the other tabs keep what they show (1.7's `?month=`, 1.8's D14). The day is not worth a Back step each. Every parameter of the record drawer starts with `record`, so these do not meet it |
| D3 | The counted days of a month: every day for a past month, and up to today for the current one. The day buttons after today are off, as the design draws them, and the line stops at today. A record dated after today is in no figure of the overview | Chosen by the project owner (question 2), as 1.8's D3. It keeps "kept so far" honest. The Accounts tab's total counts records dated ahead, so it can differ until their day |
| D4 | One currency: the base currency, or the first one the accounts use (`defaultCurrency`). Its accounts count, archived ones too. Balances and flows in other currencies are listed under the overview: "Also $842.40 in USD, not counted." | Chosen by the project owner (question 3). There are no exchange rates (1.8's D13 does the same). Archived accounts keep their records, so they are part of the total, as in Analytics |
| D5 | `GET /api/daily-totals?from=2026-10-01&to=2026-11-25` returns `{ dailyTotals }`, one row per day, account and currency that has income or spending: `{ date, accountId, currency, incomeMinor, expenseMinor }`. Expense is expenses less refunds, as in 1.8's D7. Transfers are left out. A day with none has no row. `from` and `to` are dates, both included, at most 62 days apart (`MAX_DAILY_TOTALS_SPAN_DAYS`) | One request gives the overview's In and Out for each day and both lines of Spending against: a month and the month before are 61 days apart at most. The account on each row is kept as in `category-totals`, so a later menu needs no new request. A year would serve nothing yet; raising the limit is one constant |
| D6 | `MAX_BALANCE_DATES` is 32: the end of the month before and each day of a 31-day month. The overview asks for those dates in one `GET /api/balances` | The balance on each day is what the line draws. 32 dates times a few accounts is a few dozen range sums, which the indexes on `records` cover (1.8's risk) |
| D7 | Total balance is the scope's balance at the last counted day. Under it: "€1,198.98 more than at the end of October", "less than", or "the same as"; nothing when no account was open at the end of the month before. Money in is the income of the counted days, Money out the expenses less refunds, Kept so far the difference, shown as "Short so far" with the amount when it is below zero. Transfers are in none of them, so a transfer to a USD account lowers the total and is not "money out" | The design's figures, with 1.8's D7 for what is in and out. A transfer is not spending: it is the same money. The balance still moves, because it counts only the currency shown |
| D8 | "Left for day-to-day" is the sum left over the day-to-day budgets in the currency, with "€19.33 a day for the 5 days until 30 Nov" as its label (`perDayText`). Only for the current month; a past month shows the other three. It is left out when there are no day-to-day budgets in the currency. The line is a step line, one flat step for each day over that day's column, as the design draws it, with the day's column shaded and a dot in its middle. The axis steps by 1, 2 or 5 × 10ⁿ whole major units and does not start at zero, so a month's movement is visible (`balanceAxis`) | The same figures as the Budgets tab, so they agree. A line that starts at zero would be almost flat for a balance of €9,000 that moves by €1,000. The dot is a `<circle>` in a second SVG, as in `BalanceChart` |
| D9 | "Spending against October" draws the running total of expenses by day for the month and for the month before, with the headline "€111.65 less" ("more", or "Same as October") and under it "By the 25th: €2,249.35 now, €2,361.00 in October". It shows the day picked in the overview (question 4), with a dot and a guide on this month's line. When the month before is shorter, its last day is used for the days after it. The title names the month before | Chosen by the project owner. One control for the day, and day buttons work with a keyboard and touch, where the design's hover does not. It compares the same day of the two months, as 1.8's D8 does |
| D10 | Charts are SVG with percentage attributes and classes, as 1.7 and 1.8. Lines are a `path` in a stretched `viewBox` with `vectorEffect="non-scaling-stroke"`, and the dots, bands and labels are SVG with percentages over it. The number of day columns is a class (`days-28` to `days-31`), not a style. The overview uses `--hero` and the tokens beside it, which `theme.css` has | The Content-Security-Policy refuses `style="…"`, which the design uses for every position |
| D11 | The dashboard's order: the overview; Where it went beside Day-to-day budgets; then Accounts, Spending against and Latest records. The welcome line goes | As `dashboard.html`. Its job, a greeting, is the overview's heading now |

## Design

### Data model

No new table and no migration. The daily sum reads `records` through `records_user_date_idx
(user_id, date)`.

### Shared package

**`packages/shared/src/daily-totals.ts`**, new:

- `MAX_DAILY_TOTALS_SPAN_DAYS = 62`.
- `dailyTotalsQuerySchema`: `{ from, to }`, both `isoDateInputSchema`, `to` not before `from`, at
  most `MAX_DAILY_TOTALS_SPAN_DAYS` apart.
- `dailyTotalSchema`: `{ date: z.iso.date(), accountId: z.uuid(), currency: currencyCodeSchema,
  incomeMinor: z.int(), expenseMinor: z.int() }`, from plain pieces. `expenseMinor` is negative
  when refunds are larger. A sum, so not bounded by `MAX_AMOUNT_MINOR`.
- `dailyTotalsResponseSchema`: `{ dailyTotals }`, and the types.

**`packages/shared/src/records.ts`**: `withinDays(from, to, days)` is what `withinAYear` does with
`MAX_RECORDS_SPAN_DAYS`; `withinAYear` calls it. **`balances.ts`**: `MAX_BALANCE_DATES = 32` and its
comment.

### API

`dailyTotals(db, userId, { from, to })` in `records.ts`, beside `categoryTotals`: a select from
`records` joined to `accounts` on the owner and the id, `category_kind is not null` to leave out
transfers, `user_id = $user`, grouped by date, account and currency, with two `sum(case …)` columns,
both `.mapWith(Number)`. Sorted in the code, as the others are. `GET /api/daily-totals` in
`record-routes.ts`, with the response schema from `toResponseSchema`.

### Web app

- **`totals.ts`**: `fetchDailyTotals` and `dailyTotalsQuery(range)`, its key under `['records']`, so a
  record change reloads it.
- **`overview-figures.ts`**, new, pure: `overviewDates` (the end of the month before and each
  counted day), `overviewMonth` (the days with balance, in and out; the facts; the change; what
  other currencies hold), `balanceAxis`, `stepLine` (the path and the dot of a step line),
  `runningTotals` and `spendingAgainst` (both lines, the headline and the sentence for a day),
  `dashboardMonth` (the address: month, day, and the bounds), `earliestMonth`.
- **`DashboardPage.tsx`** reads the address and passes `month` to the cards. **`Overview.tsx`**
  combines the queries and **`OverviewView`** draws them, with **`DayButtons.tsx`**,
  **`StepChart.tsx`** and **`SpendingAgainstCard.tsx`** (and its view). `WhereItWentCard` and
  `DashboardBudgetsCard` take `month` and `today`.
- **`styles/app.css`**: `.overview` and its parts, the day columns, the step chart and the running
  totals chart.

## Steps

Each step is one commit and leaves `pnpm test`, `pnpm typecheck` and `pnpm build` passing.

1. **Plan** (`docs: add the phase 1.9 dashboard overview plan`).
2. **Daily totals** (`feat(api): total income and spending by day`). `daily-totals.ts` in shared,
   `withinDays`, `MAX_BALANCE_DATES`, `dailyTotals` and its route, and the tests below. Run it on
   Postgres 17 over node-postgres in the end-to-end check, where the sums come back as text.
3. **The overview's figures** (`feat(web): add the figures for the dashboard overview`).
   `totals.ts` and `overview-figures.ts` with their tests.
4. **The overview** (`feat(web): show the month's overview on the dashboard`). The address, the
   overview and its day buttons, the month for the two cards, the layout without the welcome line.
5. **Spending against** (`feat(web): compare a month's spending with the month before`).
6. **Docs** (`docs: describe the dashboard overview in the README and CLAUDE.md`).
7. **End-to-end check** (below), then `docs: record the phase 1.9 end-to-end check`.

## Tests

No Postgres server and no jsdom, as before.

**API, daily totals** (`daily-totals.test.ts`):

- Expenses add, refunds subtract, income adds, transfers are left out. One row per day, account and
  currency, in date order.
- Both ends are included, the day before `from` and after `to` are left out, a leap day.
- Another user's records never appear. Archived accounts and categories count.
- `400` for a malformed date, `to` before `from`, 63 days apart; `200` for 62.
- `401` without a session. With the text parser for `int8`, the sums are numbers.

**API, balances:** 32 dates are accepted and 33 answer `400`.

**Shared:** the query schema (dates, order, the span of 62 and 63), the response schema converts
with `z.toJSONSchema`, `withinDays`.

**Web** (Node, `renderToStaticMarkup` inside `MemoryRouter`):

- `overviewDates`: a past month, the current month on the 1st and mid-month, February in a leap year.
- `overviewMonth`: the balance of each day, in and out, the facts, kept and short, a transfer in
  neither, "more", "less" and "the same", no balance at the end of the month before, other currencies
  listed, an account opened mid-month.
- `balanceAxis`, `stepLine`: a tight range, one value, a balance below zero, the dot at the day.
- `runningTotals` and `spendingAgainst`: running totals, a shorter month before, the headline,
  today's sentence, a refund day.
- `dashboardMonth`: each fallback, the bounds, a day that is not counted.
- Fetchers: the path and query string, the key under `['records']`.
- `OverviewView`: the month, each figure, the day pressed, future days off, the arrows' ends, the
  empty state, loading and error; no `style=`. `SpendingAgainstCardView`: the title, the headline,
  the sentence for the picked day.
- `WhereItWentCardView` and `DashboardBudgetsCardView` for a past month: its subtitle and no line for
  today.
- `pages.test.tsx`: the dashboard's cards in their new order.

## End-to-end check

Run in Docker (`docker compose up --build`) in a Compose project of its own, signed in as the demo
user (`pnpm demo:seed`) and as a user with EUR and USD accounts. Expected figures are summed by hand
from the records. Items: the overview for this month and for last month against hand sums; a day's
balance, in and out; a transfer between currencies; an expense dated tomorrow, which is in no
figure; a month before any account (the arrows stop); the address keeps month and day; Spending
against for the picked day, a shorter month before; Where it went and Day-to-day budgets for a past
month; a keyboard walk through the day buttons; dark theme; 390 px width.

### Result of the check

Run on 2026-12-21, after steps 1 to 6, in a Compose project of its own (`-p extracker-e2e19`, an env
file outside the repository, port 19080, sign-up open, the database also published on
`127.0.0.1:55420` by a second Compose file outside the repository), so the `extracker` volume and
`.env` were not used. It was built with `docker compose up --build`, so the API ran on Postgres 17
over node-postgres. Three users were made through the API: the first with four accounts (ING
Checking and Savings in EUR, Savings opened on 10 November; Wise USD; an archived EUR card), the 24
suggested categories, one day-to-day budget (Eating, €600.00 over Food) and 17 records from October
to the day after today, among them an EUR-to-USD transfer and a record dated tomorrow; the second
with one account and one expense of €777.77; the third with no account. The browser was Chromium
driven by Playwright, by a script that is not in the repository; it signed in with the cookie the
API gave at sign-up, because signing in through the form many times in a few seconds meets the
sign-in rate limit, which is on in production. Every expected figure was summed by hand in the
script from the records it had created, with no code from the app, and compared with what the API
and the screen showed.

| Item | Result |
| --- | --- |
| API | `GET /api/daily-totals` over 2026-11-01 to 2026-12-21 gave 9 rows whose integers (so `mapWith(Number)` works on node-postgres) sum to the hand figures for each month and each currency. `GET /api/balances` with the end of the month before and each day of the month, 32 dates, equals the hand sums of the EUR accounts on every date. 62 days apart answered `200` and 63 `400`; 33 dates `400`; no session `401` |
| Overview, this month | Passed. Total balance €12,630.00, "€285.00 less than at the end of November", "Also US$1,050.40 in USD, not counted.", Money in €50.00, Money out €135.00 and "Short so far" €85.00, all equal to the hand sums to today. The €99.00 expense dated tomorrow is in none of them, and "Where it went" says Food €95.00 |
| Left for day-to-day | Passed: "€40.60 a day until 31 December", €406.00, which is €600.00 less Food's €194.00 for the whole month, the record dated tomorrow included, as the Budgets tab counts it |
| Day buttons and picked day | 31 buttons, 21 enabled, the 21st pressed. Picking the 1st, 5th, 12th, 14th and 21st showed that day's balance, In and Out as the hand sums. The 12th, with the EUR-to-USD transfer of €200.00, fell by that much and has €0.00 In and Out. On the 14th, which has only a refund, Out is "−€15.00" |
| Spending against | Passed for the 1st, 5th, 14th and 21st: "€20.00 less", "€5.00 less", "€20.00 less" and "€10.00 more", with the sentences "By 21 December: €135.00 now, €125.00 in November" equal to the hand sums of the month and of the same days of the month before |
| Previous month | Passed. November: total €12,915.00, Money in €3,280.00, Money out €125.00 (the USD expense is not in it), "Kept", no Left for day-to-day, "November, compared with October", "Spending against October", the 30th picked, and Next on. Savings opening on 10 November makes the total rise by €2,000.00 on that day, from €7,635.00 to €9,635.00 |
| Address | `?day=5` survives a reload, and the month arrows set `?month=`. `?month=2026-01` shows January with Previous off, its total equal to the hand sum and no change sentence; `?month=2025-12` and `?month=2099-01&day=40` show the current month |
| Keyboard | Focusing the first day and pressing Tab, Enter picked the 2nd; Tab, Space picked the 3rd. Focus stayed on a day button, and Spending against followed |
| Other users | With the second user's cookie the API returned one daily row and one balance, and the screen showed a total of −€654.32 and none of ING, Wise, Savings or Eating. The third user's dashboard says "Add an account to see your balance and where it goes.", with both arrows off and a link to `/accounts/new` |
| Browser | In light and dark at 1280 px, and light and dark at 375 px, and light at 768 px: no console error, warning or Content-Security-Policy violation (nginx sent the policy), no horizontal scroll on the page, and both dots square. At 375 px the balance chart scrolls inside the hero |
| Logs | 2,211 lines in `docker compose logs api`, 218 of them on `/api/daily-totals` or `/api/balances`, and none of the names, email addresses, budget name or typed amounts. The URLs carry dates only. `migrate` applied the existing migrations and this branch adds no migration file |

Not done: a run on the Vite dev server (port 5173, `StrictMode`), and a comparison of Where it went
and Day-to-day budgets for the current month with `main`'s, which I did not run; the checks above
compare them with hand sums.

The screenshots showed three layout defects that the checks could not, and `5084e7c` fixes them: the
total balance wrapped onto two lines beside the chart at 1280 px; the top label of the balance axis
was cut off by the box that scrolls the chart; and at 375 px the picked day was off the edge of the
scrolled chart. The first run of the script also had failures that were its own: it expected "Kept so
far" where the figure was negative, wrote money out without its sign, read the picked day before the
page had changed, and signed in so often that it met the sign-in rate limit.

### Deviations from the plan

- **`DayButtons`, the step chart and the picked day's line are in `OverviewChart.tsx`**, not in files
  of their own.
- **The total balance's size follows its column** (`14cqw`, a container query unit), not the screen's
  width (`12vw`) as the design has it, because at 1280 px the column is 330 px wide and "€12,630.00"
  at 60 px did not fit.
- **The balance axis labels sit under their lines**, as the design draws them, except the lowest,
  which sits above its own so it is not drawn into the day buttons.
- **The chart scrolls to the picked day** when it changes, which the plan and the design do not have:
  on a phone the 760 px chart showed only the first days, and the picked day, 21 December, was off the
  edge.
- **"Out" on a day with only a refund is negative** ("−€15.00"). Money out is expenses less refunds
  (D7), as on the Records and Analytics tabs; it is not clamped at zero.
- **Spending against has an empty state** ("Nothing spent in December or November yet.") instead of
  two flat lines, and the overview has one for a person without an account.
- **A test of phase 1.8's was fixed on the way** (`00c5c37`): the archived-account test of category
  totals failed in about a third of the runs, because its expected lines put a random account id
  before "ING".

## Risks

- **The overview and the Accounts tab can differ** around records dated ahead (D3).
- **Many range sums per load**: 32 dates for each account. If it grows slow, month-end balances can
  be kept in a table (as 1.8 said).
- **"Today" is the browser's date**, as in 1.7 and 1.8.
- **The step line is one path with up to 62 segments**; small, but the day columns must line up with
  the buttons below at every width, which is the thing to check by eye.
