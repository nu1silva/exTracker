# Phase 1.8: Analytics

- **Status:** Built on `feature/analytics` (steps 1 to 6), and checked end to end on 2026-12-17
  (below). Questions 1 to 5 were settled by the project owner on 2026-12-17 (4 and 5 came from the
  review). Reviewed with `/review-plan` once on 2026-12-17 and revised: no blockers; the nine
  findings were applied
- **Date:** 2026-12-17
- **Branch:** `feature/analytics`

## Goal

A signed-in person sees where their money went over a period: income against expenses month by
month, what each expense category took in a chosen month compared with the month before, and their
balance at the end of each month. This is the Analytics tab as `analytics.html` draws it. The
dashboard gets the design's "Where it went" card, which shows the same category figures for this
month.

Budgets (phase 1.7) added the first sum of records by month and category, `GET /api/spending`.
Analytics reads the same sum, extended with income and with the account of each row. Its one new
figure is the balance at the end of a given date. The API already sums an account's records for its
balance (`balanceMinor` in `accounts.ts`), with every record, future-dated ones included; the same
sums with a last date give the balance on any day. Analytics is the last tab in the designs that is
not built yet.

## Questions for the project owner

Asked one at a time.

1. **How does Analytics show money in several currencies?** There are no exchange rates, and a
   chart cannot put two currencies on one axis. **Settled:** one currency at a time. One menu
   chooses what the page shows: "All accounts in EUR", "All accounts in USD" (one entry per currency
   the person's accounts use, the base currency first), then each account. It shows the base
   currency by default (D2). The other answers were the base currency only, with other currencies
   listed as "not counted" (as budgets do), and every figure per currency side by side, which needs
   one chart per currency.
2. **Does this phase also build the rest of the dashboard?** The design's dashboard also has an
   overview: the total balance with a line for each day of the month, Money in, Money out, Kept so
   far and Left for day-to-day, and the card "Spending against October". **Settled:** Analytics and
   "Where it went" now. The overview and "Spending against October" come in phase 1.9, because they
   need sums by day, which nothing else here needs (D1). The other answers were Analytics alone, and
   Analytics with the whole dashboard.
3. **Is Export CSV in this phase?** The design has the button on Analytics. **Settled:** later, as
   its own feature: which records, which columns, how amounts and dates are written for
   spreadsheets in other locales, and whether Settings › Your data exports everything (D15). The
   other answer was this phase: the period's records, for the account or currency shown.
4. **Does the current month end today?** The design's period ends today ("to 25 November"), but the
   Records tab and the Budgets tab count the whole month, bills dated ahead included, so Analytics
   can differ from both until those records' days. **Settled:** it ends today (D3). The other
   answer was the whole month, as the other tabs count it.
5. **Does the Records tab get a Category filter?** `records.html` has none, and Analytics' "See these
   records" needs one (D9). **Settled:** yes, a Category select after Account. The other answer was
   to leave the link out, and the Records tab as designed.

## Scope

**In:**

- `GET /api/spending` becomes `GET /api/category-totals?from=&to=`: dates instead of months, and
  income as well as spending, with each row's account (D5). The Budgets tab and its dashboard card
  move to it.
- `GET /api/balances?at=`: each account's balance at the end of each date asked for (D6).
- An Analytics tab between Budgets and Settings. The period, the accounts shown, Income against
  expenses (chart and table), Spending by category with its subcategories, and Balance over time.
- A Category filter on the Records tab, which "See these records" opens (D9).
- The dashboard's "Where it went" card.

**Out, left for later phases:**

- The dashboard overview and "Spending against October" (question 2): phase 1.9, with sums by day.
- Export CSV (question 3).
- Exchange rates: converting other currencies, and the design's "after €1.67 exchange loss".
- Income by category. Comparing a period with the one before it, or with the same month a year
  earlier. Periods that are not whole months, apart from ending today (D3).
- Splits, refund links, Reconcile, recurring records: as in phase 1.7.

## Decisions

| # | Decision | Why |
| --- | --- | --- |
| D1 | Phase 1.8 is the Analytics tab and the dashboard's "Where it went" card. The dashboard overview (the total balance, its line by day, Money in, Money out, Kept so far, Left for day-to-day) and "Spending against October" wait for phase 1.9 (question 2) | Chosen by the project owner. "Where it went" is Spending by category for this month, so it is the same figures and functions. The overview's line has one point a day and its day buttons show In and Out for that day. "Spending against October" draws two running totals by day. Both need records summed by day, and nothing on the Analytics tab does. Building them now would make this phase about half as large again. |
| D2 | The page shows one currency at a time. One menu, "Accounts", offers "All accounts in EUR" for each currency the person's accounts use (the base currency first, then by code), then each active account, then the archived ones apart. With one currency the first entry is "All accounts". Choosing an account shows that account alone, in its currency. Without a choice it shows the base currency, or, when no account uses it, the first currency by code (question 1) | Chosen by the project owner. Currencies are never added together (CLAUDE.md). One menu cannot make a choice that contradicts itself, as separate Currency and Account menus could ("USD" with a EUR account). It extends what budgets do (D3 of phase 1.7) without hiding the other currencies: a person with a USD account can see it. The design's Account menu becomes this menu. |
| D3 | Periods: "Last 12 months" (the default: the current month and the 11 before it), "This month", "This year", and "Custom range" of whole months, From and To, at most 12, none after the current month. A period that reaches the current month ends today. The subtitle names it: "January 2026 to 17 December 2026, in EUR" (question 4) | Chosen by the project owner. As the design lists them, and as its subtitle "December 2025 to 25 November 2026" ends today. A record dated after today (D11 of phase 1.5) waits for its day, as it does on the dashboard's Latest records. Twelve months fits the chart's twelve columns and the API's limit of a year. From and To are two lists of months, from the month of the earliest opening date to this month, because `<input type="month">` is a text box in Firefox and Safari on the desktop. |
| D4 | One month is selected at a time, and it sets three things: the figures above the income chart, Spending by category, and the point on the balance line. A month is chosen with its column in the chart (a `<button aria-pressed>`) or its row in the table. The last month of the period is selected by default | The design selects a month in the income chart and shows that month's categories. Letting the same month choose the balance point replaces the design's pointer-only hover, which the keyboard and the tests cannot reach, with buttons that both can. |
| D5 | `GET /api/spending?from=2026-06&to=2026-11` becomes `GET /api/category-totals?from=2026-06-01&to=2026-11-30`. It returns `{ categoryTotals }`, one row per month, account and category: `{ month, accountId, currency, categoryKind, categoryId, amountMinor }`. An expense category's amount is its expenses less its refunds, and an income category's is its income. Transfers are not included. `from` and `to` are dates, both included, at most 366 days apart. The Budgets tab asks for the first day of its first month to the last day of its last | One sum serves the budgets, both Analytics cards and "Where it went". The account on each row lets the menu (D2) switch with no request. Dates let a period end today (D3) and let the current month be compared with the month before up to the same day (D8). The route is renamed because it no longer returns only spending. The rows keep `currency`, so the Budgets tab still needs no accounts. The field is `categoryKind`, not `kind`, because `kind` is a record's kind everywhere else, and a refund's row says `expense`. The list is not called `totals`, which is the balance per currency on `GET /api/accounts`. |
| D6 | `GET /api/balances?at=2025-11-30,2025-12-31,…,2026-12-17` returns each account's balance at the end of each date: `{ date, accountId, balanceMinor }`. An account appears from its opening date on, archived accounts included. At most 13 dates | Balance over time needs the balance at the end of 13 dates: the end of the month before the period, the end of each month, and today. Computing it from the current balance minus later records would need every later record, transfers included. The API already sums an account's records for its balance, so the same sums with an upper date give any day's. Before its opening date the app knows nothing about an account, so it has no balance then; a total can rise on the day an account was added. |
| D7 | Income is income records. Expenses are expense records less refunds. Kept is income less expenses, and "short" when it is below zero. Transfers count in neither, as on the Records tab. The fourth figure is the period's total: "Last 12 months: €7,302.58 kept". It is left out for "This month", where it would repeat the first | The same sums as `inAndOut` in `record-list.ts`, so the Records tab and Analytics agree. In one currency there is no exchange loss to show. A transfer from a EUR account to a USD one lowers the EUR balance but is not an expense: Balance over time shows it, and the income chart does not. |
| D8 | Spending by category lists the selected month's top-level expense categories with a total that is not zero, subcategories included, largest first. A marker on each bar shows the month before: up to the same day when the selected month is the current month ("1 to 17 Nov"), and the whole month otherwise ("November"). On 31 March the month before ends on its last day ("1 to 28 Feb"). The bars are scaled to the largest amount or marker. Each category also shows the month before's amount in text under its name ("€476.90 in 1 to 25 Oct"). Opening a category lists its subcategories, largest first, then "Not in a subcategory" for records on the category itself, then "See these records". Archived categories have "(archived)". A total below zero (more refunds than expenses) has no bar and a minus sign | As the design draws it, with the marker it labels "1 to 25 Oct". Comparing a part of a month with a whole month would make every category look lower until the month ends. The design gives the marker no number; without one in text, the comparison would be only a 2-pixel line. A subcategory never shows without its parent (CLAUDE.md): it is listed under it. Archived categories keep their past spending (phase 1.6's D9). |
| D9 | The Records tab gets a Category filter after Account: "All categories", then each top-level category followed by its subcategories ("Food › Groceries"), expense then income, archived ones apart. It is in the address as `category`. A top-level category matches its subcategories' records too. An id that is not among the categories filters nothing, as with accounts (question 5) | Chosen by the project owner. "See these records" needs somewhere to go. `records.html` has no category filter, but the Records tab already filters by account and kind from the address, and one more parameter follows the same path (`readRecordsAddress`, `filterRecords`). |
| D10 | Charts are SVG, colored with classes, as in budgets (phase 1.7's D11). Bars, markers and axis labels are sized and placed with percentage attributes: a month's column in the income chart is a `<button>` holding a small SVG with two bars, and axis labels are SVG `<text>` with percentage `y`. A line cannot: `path` takes no percentages. So the balance line and its area are a `path` in a `viewBox` stretched with `preserveAspectRatio="none"`, the line with `vector-effect="non-scaling-stroke"`, as the design draws it, and the dot is a `<circle>` with percentage `cx` and `cy` in a second SVG over it, without a `viewBox`. Income is `--in`, expenses `--out`, the balance line `--now`, and categories their own colors. Every figure is also in text: the table view, the figures above the chart, each category's amount and the month before's (D8), and the balance figure | The Content-Security-Policy refuses `style="…"`, which the design uses for every height, width and position. SVG attributes are not styles. A stretched `viewBox` would turn the dot into an ellipse, as it would have skewed the budgets' hatch. Color is never the only way to read a figure (the designs' rules). |
| D11 | Balance over time has a point at the end of the month before the period, at the end of each month, and today for the current month ("On 17 December 2026"). The figure above the line is the selected month's point (D4), and a dot marks it. The axis covers zero and every point. Months before any account was opened have no point, and the line starts at the first one | As the design draws it, ending today. A balance can be below zero (an overdrawn checking account), so the axis is not fixed at zero at the bottom. |
| D12 | Axis steps are whole amounts: the smallest of 1, 2 or 5 × 10ⁿ major units with which at most five steps cover the range. The top is the largest value rounded up to a step, and at least one step. The bottom is zero, or the lowest value rounded down to a step when it is below zero (D11). On the design's data €6,240 takes €2,000 steps up to €8,000, so the tallest bar fills 78% of the chart. Labels are whole amounts in the locale ("€6,000"), from a new `formatWholeMoney` in `money.ts`, because `formatMoney` always prints the currency's decimals. Computed in integer minor units | The design's €2,000 steps. Three fixed steps would put €6,240 under a top of €15,000, with every bar below half the height. Integers keep money off floating point. A step is never under one major unit, so a label never needs decimals, for a currency with no minor unit as well. |
| D13 | "Where it went" on the dashboard: this month up to today, compared with the month before up to the same day (as D8), in the currency D2 shows by default. It has a bar of shares, then each category with its swatch, name, share ("19%"), amount and change ("€48.30 more", "€12.00 less", "No change"), and opens to its subcategories. Spending in other currencies is listed under it: "Also $50.00 in USD, not counted." A link, "Analytics", opens the tab | As the design draws it, with the "not counted" line budgets use (phase 1.7's D3). The dashboard has no menu, so it shows the default currency. Shares are whole percentages of the categories above zero; a category below zero has no share and no segment. |
| D14 | The address holds the period and the selection: `/analytics?period=year&month=2026-10&account=…` (or `currency=USD`). `period` is `12m`, `month`, `year` or `custom`, with `from` and `to` for `custom`. Chart or Table, and the opened category, are page state. A value that is not valid falls back to the default, and a `month` outside the period to its last month | Back and a shared link then keep what was shown, as on the Records and Budgets tabs. The view and the opened category are how something is looked at, like the Records tab's search text. |
| D15 | No Export CSV in this phase (question 3) | Chosen by the project owner. An export has decisions of its own: which records (the period's, or all), its columns, and how to write amounts and dates so that a spreadsheet in another locale reads them as numbers. It is drawn on Analytics, but it exports records, not charts. |

## Design

### Data model

No new table and no migration. Both new figures are sums over `records`, read through the existing
indexes: `records_user_date_idx (user_id, date)` for the totals, and `records_account_date_idx` and
`records_to_account_date_idx` for each account's balance up to a date.

### Shared package

**`packages/shared/src/records.ts`**: `daysBetween` and the 366-day refinement become an exported
helper, `withinAYear`, so `recordsQuerySchema` and `categoryTotalsQuerySchema` share them.

**`packages/shared/src/category-totals.ts`**, new, replaces `spending.ts`:

- `categoryTotalsQuerySchema`: `{ from, to }`, both `isoDateInputSchema`, `to` not before `from`, at
  most `MAX_RECORDS_SPAN_DAYS` apart, as `recordsQuerySchema`.
- `categoryTotalSchema`: `{ month: z.string(), accountId: z.uuid(), currency: currencyCodeSchema,
  categoryKind: categoryKindSchema, categoryId: z.uuid(), amountMinor: z.int() }`. From plain pieces, as
  before. The amount is negative when an expense category's refunds are larger, and it is not
  bounded by `MAX_AMOUNT_MINOR`, since it is a sum.
- `categoryTotalsResponseSchema`: `{ categoryTotals }`, and the types `CategoryTotalsQuery`,
  `CategoryTotal`, `CategoryTotalsResponse`.
- `MAX_SPENDING_MONTHS` goes. Its 12 months become `MAX_RECORDS_SPAN_DAYS`.

**`packages/shared/src/balances.ts`**, new:

- `MAX_BALANCE_DATES = 13`.
- `balancesQuerySchema`: `{ at }`, a comma-separated list of `isoDateInputSchema` dates, 1 to
  `MAX_BALANCE_DATES` of them, with repeats removed, so each date is answered once. It splits with a
  transform, which is fine in a request schema: only
  response schemas go through `z.toJSONSchema`.
- `balanceAtSchema`: `{ date: z.iso.date(), accountId: z.uuid(), balanceMinor: z.int() }`, and
  `balancesResponseSchema`: `{ balances }`, and the types.

### API

As before, a statement's query lives in the file of its table, a subquery goes with its statement,
and every statement has `user_id = $user`.

**`apps/api/src/records.ts`**: `monthlySpending` becomes `categoryTotals(db, userId, { from, to })`:

```sql
select to_char(r.date, 'YYYY-MM') as month, r.account_id, a.currency, r.category_kind, r.category_id,
       sum(case when r.kind = 'refund' then -r.amount_minor else r.amount_minor end) as amount_minor
from records r
join accounts a on a.user_id = r.user_id and a.id = r.account_id
where r.user_id = $user and r.category_kind is not null
  and r.date >= $from and r.date <= $to
group by 1, 2, 3, 4, 5
```

- `category_kind is not null` leaves out transfers and nothing else. `category_kind` is `expense`
  for expenses and refunds and `income` for income (`records_shape_check`), so it is the row's
  `categoryKind`.
- Records on archived accounts and in archived categories count, as before: they are past spending.
- `.mapWith(Number)` on the sum, and a test with the text parser, as before. The rows are sorted in
  JavaScript, as `monthlySpending` sorts them.

**`apps/api/src/accounts.ts`**: `sentSum`, `receivedSum` and `balanceMinor` become functions of an
optional last date, `balanceThrough(date?)`: without one they are what they are today, and with one
each sum adds `records.date <= $date`. A new `balancesAt(db, userId, dates)`:

```sql
select d.at, a.id, <balanceThrough(d.at)>
from accounts a
cross join (values ($1::date), ($2::date), …) as d(at)
where a.user_id = $user and a.opening_date <= d.at
```

- Drizzle 0.45.4's `crossJoin` takes an `sql` source and writes it as `cross join <sql>`
  (`buildJoins` in `pg-core/dialect.js`). The dates are bound parameters, joined with `sql.join`.
  Step 2 still reads the SQL it sends to Postgres 17, as phase 1.7 checked `json_agg`.
- The correlated sums keep their own `sql`, for the table-name reason CLAUDE.md gives.
- `d.at` comes back as a `YYYY-MM-DD` string on both drivers: Drizzle's node-postgres and PGlite
  sessions leave `date` unparsed (`node-postgres/session.js`, `pglite/session.js`), as they do for
  `records.date`. Step 2 sees it on node-postgres.

**Routes.** Both have `{ preHandler: app.requireSession }`, and their query is parsed with
`parseBody` on `request.query`, as `GET /api/records` does.

| Route | File | Success | Errors |
| --- | --- | --- | --- |
| `GET /api/category-totals?from=&to=` | `record-routes.ts`, replacing `/api/spending` | `200` `categoryTotalsResponseSchema` | `400`, `401` |
| `GET /api/balances?at=` | `account-routes.ts` | `200` `balancesResponseSchema` | `400`, `401` |

### Web app

**Figures.** `analytics-figures.ts`, new, pure functions that the views and the tests call. Amounts
stay integers in minor units; only a bar's height or width is a fraction.

- `scopeOptions(accounts, baseCurrency, locale)`: the menu's entries (D2), and `scopeOf(address,
  options)`, the one shown: `{ currency, accountId, label }`, `accountId` only when one account is shown.
- `analyticsPeriod(address, today, earliestMonth)`: the period's months, its `from` and `to` dates
  (today for a period that reaches this month), the subtitle, and the balance dates (D11).
- `inScope(totals, scope)`: the rows of the scope's currency, or of its account.
- `monthlyFlows(totals, months)`: income, expenses and kept for each month (D7), and the period's
  kept.
- `categorySpending(totals, previousTotals, categories, month, locale)`: the selected month's
  categories with their subcategories, amounts, markers and bar widths (D8).
- `comparisonRange(month, today)`: the month before, up to the same day when `month` is this month
  (D8). The dates and its label, "1 to 17 Nov" or "November".
- `balanceSeries(balances, scope, dates)`: the total of the scope's accounts at each date, and no
  point where no account had opened (D11).
- `axisSteps(maxMinor, minMinor, currency)`: the step and the chart's bounds (D12).
- `whereItWent(totals, previousTotals, categories, currency, locale)`: the card's shares, changes and
  "not counted" (D13).
- `budget-figures.ts` reads `CategoryTotal` rows, keeps only `categoryKind: 'expense'`, and adds up the rows
  of one month, category and currency that now come one per account. `spendingRange` returns dates.

**Files:**

| File | Change |
| --- | --- |
| `src/totals.ts` | New. `categoryTotalsQuery({ from, to })`, key `['records', 'category-totals', from, to]`, so a record change reloads it (phase 1.7's D8). `balancesQuery(dates)`, key `['accounts', 'balances', ...dates]`: a record change and an account change both invalidate `['accounts']` already (`refreshAfterRecordChange`, `AccountForm.tsx`). Each with `fetchImpl` and the retry of `accountsQuery`. `spendingQuery` and `fetchSpending` move here from `budgets.ts` as these |
| `src/analytics-address.ts` | `readAnalyticsAddress(params, today)` and `changeAnalyticsAddress(params, changes)` (D14), the way `record-list.ts` reads and changes the Records tab's |
| `src/AnalyticsPage.tsx` | `AnalyticsPage` and the props-only `AnalyticsView`. Reads the accounts, the categories, the period's totals, the previous month's totals for the selected month, and the balances. The heading and subtitle; Period (with From and To for a custom range); Accounts; then the three cards. The loading line and `LoadError` inside the page, as the other tabs. With no accounts: "Add an account to see where your money goes." with a link to `/accounts/new` |
| `src/FlowChart.tsx` | Income against expenses: the legend, the Chart and Table switch (`.seg`), the four figures (`aria-live="polite"`), the chart with one column button per month (D4, D10), the axis (D12), and the table with one row button per month |
| `src/CategorySpending.tsx` | Spending by category (D8): one button per category with `aria-expanded`, its bar in its color with the marker, its amount, and the month before's amount in text under its name; the subcategories; "See these records", a link to `/records?month=…&category=…` with `account` when one account is shown. The marker's label is in the card's heading |
| `src/BalanceChart.tsx` | Balance over time (D11): the figure and its date, the line and its area in `--now` in a stretched `viewBox`, the dot as a `<circle>` in a second SVG over it (D10), the axis, the month labels. `role="img"` with a label that gives the first and last points |
| `src/WhereItWentCard.tsx` | `WhereItWentCard` and the props-only `WhereItWentCardView` (D13). The bar of shares is SVG; opening a category dims the other segments with a class |
| `src/DashboardPage.tsx` | "Where it went" first, before Day-to-day budgets, as the design's top row puts them |
| `src/record-list.ts` | `categoryId` in `RecordFilters`, `RecordsAddress`, `readRecordsAddress` and `changeRecordsAddress`. `filterRecords` matches a record whose category or whose category's parent is the one chosen, so it takes the categories in `lookups` (D9) |
| `src/RecordsPage.tsx` | The Category select after Account, and "No records match these filters" counts it |
| `src/money.ts` | `formatWholeMoney(minor, currency, locale)`: a whole amount with no decimals, for axis labels (D12) |
| `src/AppShell.tsx` | The Analytics tab, after Budgets |
| `src/App.tsx` | `analytics` inside `RequireUser` |
| `src/budgets.ts`, `BudgetsPage.tsx`, `DashboardBudgetsCard.tsx`, `budget-figures.ts` | Read `categoryTotalsQuery` instead of `spendingQuery`. No change on screen |
| `src/styles/app.css` | The analytics layout; `.catbar`, `.catrow` and `.subrow` from the designs' `components.css`, with their 760 px rules (copied unchanged); the dashboard's top row of two cards, "Where it went" and Day-to-day budgets, above the others; the column buttons, the selected month (`--raised`), the bars' and line's classes, and the dimmed segment. Theme tokens only |

**The tab, top to bottom**, as `analytics.html` draws it:

- "Analytics" and the subtitle: "December 2025 to 17 December 2026, in EUR", with the account's name
  when one is shown ("… ING Checking, in EUR").
- Period, Accounts. No Export CSV (D15).
- Income against expenses: the legend (Income, Expenses) and Chart or Table. The figures: "November
  2026: €1,200.65 kept" ("to the 17th" for the current month, "short" below zero), Income, Expenses,
  and "Last 12 months: €7,302.58 kept". The chart: one column a month, two bars, the month's short
  name, the selected one raised. The table: Month, Income, Expenses, Kept.
- Spending by category, with the marker's label ("1 to 17 Nov"), beside Balance over time. With no
  spending in the month: "No spending in November 2026."
- Balance over time: "End of each month", the figure, its date ("End of October 2026", "On 17
  December 2026"), the line.

At 375 px the two lower cards stack, and the income chart scrolls sideways inside its card, as the
design's `overflow-x: auto` does.

## Steps

Each step is one commit and leaves `pnpm test`, `pnpm typecheck` and `pnpm build` passing.

1. **Category totals** (`feat(api): total income and spending by category and account`).
   `category-totals.ts` in shared, `withinAYear`, `categoryTotals` and its route in place of
   `/api/spending`, the web app's budgets moved to it, and the tests below. The budgets tests move
   with it unchanged in what they check. Run it on Postgres 17 over node-postgres, where the sum
   comes back as text.
2. **Balances** (`feat(api): give account balances at chosen dates`). `balances.ts` in shared,
   `balanceThrough` and `balancesAt` in `accounts.ts`, the route, the tests. Run it on Postgres 17
   over node-postgres, to see the dates come back as strings and the `crossJoin` SQL.
3. **The Records tab's Category filter** (`feat(web): filter records by category`).
4. **The Analytics tab** (`feat(web): add the Analytics tab`). Everything in the table above except
   the dashboard card.
5. **Where it went** (`feat(web): show where the money went on the dashboard`).
6. **Docs** (`docs: describe analytics in the README and CLAUDE.md`).
   - **README.md:** the opening paragraph, what Analytics shows and that it shows one currency at a
     time, and the Records tab's Category filter.
   - **CLAUDE.md:** the first paragraph; the Spending bullet under Budgets becomes Category totals
     (`categoryTotals` in `records.ts`, rows per account, with `categoryKind`); `balancesAt` in `accounts.ts`
     beside the balance expression; and the Analytics tab in the list of pages with a props-only
     view.
7. **End-to-end check** (below), then `docs: record the phase 1.8 end-to-end check`.

## Tests

No Postgres server and no jsdom, as before.

**API, category totals** (`category-totals.test.ts`, from `spending.test.ts`):

- Expenses add, refunds subtract, income adds under its income category, transfers are left out.
- One row per month, account and category, with its `categoryKind`: two accounts in one currency
  give two rows; a subcategory is its own row.
- The range by date: both ends included, the day before `from` and after `to` left out, a range that
  ends in the middle of a month, a February in a leap year.
- Another user's records never appear. Records on an archived account and in an archived category
  count.
- `400` for a malformed date, `to` before `from`, more than 366 days, `0000-01-01`.
- With the text parser for `int8`, the amounts are numbers.

**API, balances** (`balances.test.ts`):

- An account's balance at a date: the opening balance plus its records up to and including that
  date, an expense, an income, a refund and both sides of a transfer included.
- A date before the opening date has no row; the opening date itself gives the opening balance.
- A record dated after the date is left out, a future-dated one too, while `GET /api/accounts`
  counts it.
- Archived accounts are included. Another user's accounts never appear.
- `400` for no date, 14 dates, a malformed one. A date given twice is answered once.
- With the text parser for `int8`, the balances are numbers.

**Shared:** the query schemas (dates, order, the span, the date list's length and split); the
response schemas convert with `z.toJSONSchema`.

**Web** (Node, `renderToStaticMarkup` inside `MemoryRouter`):

- `scopeOptions` and `scopeOf`: one currency, two currencies with the base first, no account in the
  base currency, an account chosen, an unknown account or currency falling back, archived accounts
  apart.
- `analyticsPeriod`: each period on a day in the middle of a year, on 1 January, on 31 December;
  custom ranges of one and twelve months, one that ends this month (ends today), one past twelve
  months or after this month falling back; the balance dates.
- `monthlyFlows`: kept and short, refunds lowering expenses, transfers absent, the period's total.
- `categorySpending`: subcategories added and listed, "Not in a subcategory", order, the marker to
  the same day and whole, a total below zero, archived labels, a category that spent only in the
  month before.
- `comparisonRange`: the 31st of a month after a 30-day one, 29 February, 1 January.
- `balanceSeries`: the scope's accounts summed, months before an opening with no point, one account.
- `axisSteps`: 1, 2 and 5 steps, €6,240 (€2,000 steps to €8,000), a value on a step, a negative
  balance, zero (one step), a currency without decimals. `formatWholeMoney`: no decimals, the minus
  sign, a currency without decimals.
- `whereItWent`: shares rounding, "more", "less", "No change", "not counted".
- `budget-figures`: the rows now come one per account, and income rows are left out.
- Record filters: a top-level category matches its subcategories, a subcategory only itself, an
  unknown id nothing; the address round-trips `category`.
- Fetchers: the paths and query strings, both keys under the right prefixes.
- `AnalyticsView`: the subtitle, the menus, each card, the selected month in every card, Table view,
  each category's amount for the month before in text, the empty states, loading and error.
  `WhereItWentCardView`: rows, the bar, the empty state.
- `pages.test.tsx`: the header with the Analytics tab, and the dashboard's cards in their new order.
- No `style=` in any of them.

## End-to-end check

Run in Docker (`docker compose up --build`) in a Compose project of its own, signed in as a user
with accounts in EUR and USD, the suggested categories and records over the last thirteen months,
and as the demo user (`pnpm demo:seed`).

1. `migrate` exits 0 and records no new migration.
2. The Budgets tab and its dashboard card show what they showed before step 1, for the same data.
3. Analytics opens on the last 12 months in EUR. For each past month, Income and Expenses equal the
   EUR part of what the Records tab says for that month ("In €… and $…"). For the current month they
   equal it less any record dated after today, which the Records tab counts.
4. Choose "All accounts in USD", then one EUR account: every figure changes to that currency or
   account, and the subtitle says which.
5. Select a month by its column, and by its row in Table: the figures, the categories and the balance
   point all move to it.
6. Spending by category for the current month: the markers equal the month before up to today's day,
   by hand from the records. For a past month they equal the whole month before. Open Food: its
   subcategories and "Not in a subcategory" add up to Food's amount. "See these records" opens the
   Records tab on that month, filtered to Food, and the EUR part of its Out equals Food's amount
   (for the current month, less any record dated after today).
7. Balance over time: each point equals the sum, by hand, of the EUR accounts' opening balances and
   records up to that date. A record dated after today is not in today's point. An account opened
   in the middle of the period makes the line rise on its month.
8. Add a EUR expense dated tomorrow: it is not in Analytics, today's balance point or "Where it
   went", while the Budgets tab and the Accounts tab count it. Change its date to today: it appears
   in all three.
9. A transfer from EUR to USD lowers the EUR balance line and changes neither Income nor Expenses.
10. Each period: This month (no period total), This year, and a custom range in the past of twelve
    months. Back returns to the period and month before.
11. The Records tab's Category filter on its own: a top-level category includes its subcategories,
    and the filter stays in the address.
12. The dashboard's "Where it went" matches Spending by category for this month in EUR, and lists
    the USD spending as not counted.
13. With a second user's cookie: the totals and balances have none of the first user's records or
    accounts.
14. No Content-Security-Policy violations in light and dark. At 375 px, no horizontal scroll on the
    page itself on Analytics and the dashboard (the income chart scrolls inside its card). The
    balance dot is round at every width.
15. `docker compose logs api` has no names, descriptions or amounts. The URLs carry dates only.

In development, repeat 3, 5 and 6 on port 5173, where `StrictMode` runs effects twice.

### Result of the check

Run on 2026-12-17, after steps 1 to 6, in a Compose project of its own (`-p extracker-e2e18`, an env
file outside the repository, port 18080, sign-up open, the database also published on
`127.0.0.1:55419` by a second Compose file outside the repository), so the `extracker` volume and
`.env` were not used. It was built with `docker compose up --build`. Two users were then made
through the API: the first with four accounts (ING Checking and Savings in EUR, Savings opened on
15 June with €5,000.00; Wise USD; an archived EUR card), the 24 suggested categories, one budget
(Eating, €600.00 over Food) and 102 records from December 2025 to 18 December 2026; the second with
one account and one expense of €777.77. The browser was Chromium driven by Playwright, by scripts
that are not in the repository. Every expected figure was summed by hand in the script from the
records it had created, with no code from the app, and compared with what the API and the screen
showed.

| Item | Result |
| --- | --- |
| 1 | `migrate` exited 0 ("Migrations applied") and this branch adds no migration file (`git diff main -- apps/api/drizzle` is empty). I did not count the rows of the migrations table before and after |
| 2 | Passed, by hand sums. Food in EUR: October €473.00 (€127.00 left of €600.00), November €483.00 with "Also US$50.00 in USD, not counted.", December €592.00 with the record dated ahead (€8.00 left, also on the dashboard card). I did not run `main` to compare with what the tab showed before step 1 |
| 3 | Passed. It opens on "January 2026 to 17 Dec 2026, in EUR". For the 11 past months, Income and Expenses in the table equal the EUR part of the Records tab's "In …, out …" and the hand sums. December, to the 17th, shows €1,435.99 of expenses where the Records tab says €1,534.99, which is the €99.00 record dated 18 December |
| 4 | Passed. "All accounts in USD" changed the subtitle to "…, in USD", put `currency=USD` in the address and showed US$80.00 of expenses (US$50.00 and US$30.00). Choosing Savings gave "…, Savings, in EUR" with `account=<id>` and no `currency`, and zero income and expenses. One of the three EUR accounts was then chosen back |
| 5 | Passed. Clicking March's column moved the figures to "March 2026", its kept amount to income less expenses, the balance to the hand sum with "End of March 2026", and the comparison to February. Choosing May by its row in Table did the same, marked the row and set `month=2026-05` |
| 6 | Passed. For December, the four categories (Housing, Food, Transport, Leisure) equal the hand sums, and each previous amount is the hand sum of 1 to 17 November under "1 to 17 Nov". For October the comparison is the whole of September. Food opened into Groceries, Restaurants and "Not in a subcategory", which add up to €493.00. "See these records" went to `/records?month=2026-12&category=<Food>`, whose EUR "out" is €592.00, which is €493.00 and the €99.00 dated ahead |
| 7 | Passed. The balance at the end of January, May, June, July and November, and today, equals the hand sum of the three EUR accounts. June rises by more than €4,000, which is Savings opening. The dot sits on the selected month |
| 8 | Passed. With the record dated 18 December, today's point (€28,042.13) and "Where it went" (Food €493.00) left it out, the Accounts tab's ING balance counted it and the Budgets card said "€8.00 left". After changing its date to today, Analytics' December expenses rose by €99.00, the balance point fell to €27,943.13 and Food was €592.00 on the dashboard |
| 9 | Passed. December's Income and Expenses equal the hand sums without the €200.00 transfer to Wise USD, and the EUR balance falls by at least that on the 12th |
| 10 | Passed. This year shows "This year" as its total, This month has three figures and one column ("1 to 17 Dec 2026"), and Back twice went to This year and then to the last 12 months. A custom range, December 2025 to November 2026, has 12 columns, "12 months", and the balance of 30 November |
| 11 | Passed. The Category filter alone, Food, lists Food, Food › Groceries and Food › Restaurants records, shows Food in its menu and keeps `category` in the address after a reload |
| 12 | Passed. With This month, the rows of Where it went and of Spending by category have the same names and amounts, and the card says "Also US$80.00 in USD, not counted." |
| 13 | Passed. With the second user's cookie the API returned one row of totals (€777.77) and one balance, and the screen showed none of ING, Savings, Wise, Housing or €3,000.00. Without a session both routes answered `401`. 14 dates and a range over a year answered `400`, and `/api/spending` `404` |
| 14 | Passed. No Content-Security-Policy violation, page exception or console error in light and dark, with a category open, the table shown and on the dashboard. At 375, 768, 1280 and 1920 px there is no horizontal scroll on `/` or `/analytics`, and the balance dot's box is square at each. At 375 px the income chart scrolls inside its card |
| 15 | Passed. 2,044 lines in `docker compose logs api`, 331 of them on `/api/category-totals` or `/api/balances`, and none of the names, email addresses, descriptions or amounts that were typed. The URLs carry dates only |

On the dev server (Vite on port 5173, proxying to the same stack) all the checks above passed
again, with `StrictMode`. Vite sends no Content-Security-Policy header, so that run says nothing
about the policy.

The screenshots showed five defects that the checks above could not, all in layout, and
`71391f0` fixes them: the Period and Accounts menus stacked in a column on desktop; the card that
scrolls the income chart clipped the top label of its axis; at 375 px the balance chart's month
labels overlapped, the Accounts menu was cut off, and the month before's amount under a category
name was clipped. The first run of the script had seven failures that were its own: two read the
figures before the address had changed, and five used a record that the earlier run's item 8 had
moved to today. It now waits, and puts the record back first.

### Deviations from the plan

- `isoMonthInputSchema` was removed from shared's `dates.ts`, since no query takes a month any more
  (`MONTH_PATTERN` stays). `withinAYear` is exported from `records.ts`.
- `budget-figures.ts` has a `CategorySpent` type for what `spentByCategory` returns.
- The fetchers' tests are in `fetchers.test.ts` with the others, not in files of their own.
- `analyticsPeriod(address, today, locale)` has no `earliestMonth`: `customMonthChoices(accounts,
  today, locale)` gives the months a custom range may use, from the oldest opening date and at most
  20 years back, and an end of a range in the address that the list does not offer stays choosable.
- The balances' dates are `d.on_date` in the SQL, not `d.at`.
- `.catbar`, `.catrow` and `.subrow` are in `styles/components.css` beside `.row`, not in `app.css`,
  with their 760 px rules unchanged. `.catbar` came with step 4 and the other two with step 5, which
  is where they are first used.
- Added, and not in the plan: `formatShortMonthYear` (the ends of the balance chart's labels),
  `monthToDateLabel` (the dashboard card's "1 to 17 Dec"), a dashed guide at the selected month on
  the balance chart, and a `.right` class.
- The bar of shares is SVG with a 2 px stroke in the card's color between the segments, since SVG
  has no gap between siblings.
- A phone shows the first, middle and last month under the balance line (`month-label-extra` hides
  the others), because five labels overlap at 375 px.
- The subcategories under an opened category do not repeat its name ("Groceries", not "Food ›
  Groceries"), as the designs draw them, because they are listed under their parent's own row. The
  Records tab's Category filter does name the parent.

**Not verified:** any browser other than Chromium, a real phone (375 px was an emulated viewport),
a screen reader, contrast measured in both themes, and the person's own `.env` and data. The page
was not driven with the keyboard by hand: the column, row and category buttons are `<button>`s with
`aria-pressed` or `aria-expanded`, and that is what the unit tests read. The balance dot's
roundness was measured by its box, not by eye at each width. The web build still warns about the
size of its `index` chunk, which was not compared with the build before this phase.

## Risks

- **Analytics ends today, budgets count the whole month** (D3). A record dated later this month
  counts in its budget and not yet in Analytics or "Where it went", so the dashboard's two cards can
  differ until its day. The Budgets tab measures a month against its limit, which a bill paid in
  advance belongs to.
- **Today's balance leaves out records dated after today** (D6, D11), while the Accounts tab's
  balance counts them (phase 1.5's D11). The two differ by those records until their day.
- **The page shows one currency** (D2). A person with money in several currencies never sees one
  total, and a transfer between currencies looks like money leaving one of them. Exchange rates
  would change both.
- **Renaming the route** (D5) changes the Budgets tab's request in the same commit. Its tests run
  against the new rows to show nothing on screen changed, and item 2 of the check compares by eye.
- **More rows per request** (D5): one per account, where there was one per currency. For a year that
  is at most months × categories × accounts used, a few hundred rows for one person.
- **Balances cost two sums per account and date** (D6): 13 dates and ten accounts are 260 index range
  sums. If it grows slow, month-end balances can be kept in a table.
- **Moving a category's records moves its past spending** (phase 1.6's D10). After merging Food
  into Shopping, Analytics shows Food's past months under Shopping.
- **"Today" is the browser's date**, as on the Budgets tab: two devices in different time zones can
  end a period a day apart around midnight.
- **For later phases.**
  - **The dashboard overview** (phase 1.9): records summed by day, and `GET /api/balances` with up
    to 32 dates for a month's line, by raising `MAX_BALANCE_DATES`.
  - **Exchange rates:** converted totals across currencies, and the design's "exchange loss".
  - **Splits:** the totals sum the split lines instead of the record's category.
