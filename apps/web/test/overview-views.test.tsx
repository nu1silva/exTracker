import type { ReactNode } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter } from 'react-router';
import { describe, expect, it } from 'vitest';
import type { Account, BalanceAt, Budget, Category, DailyTotal } from '@extracker/shared';
import { accountsQueryKey } from '../src/accounts.ts';
import { budgetMonth } from '../src/budget-figures.ts';
import { Overview, OverviewView, type OverviewViewProps } from '../src/Overview.tsx';
import { dailyRange, dashboardMonth, overviewDates } from '../src/overview-figures.ts';
import { balancesQuery, dailyTotalsQuery } from '../src/totals.ts';

const LOCALE = 'en-IE';
const TODAY = '2026-11-03';

const render = (node: ReactNode, client = new QueryClient()) =>
  renderToStaticMarkup(
    <QueryClientProvider client={client}>
      <MemoryRouter>{node}</MemoryRouter>
    </QueryClientProvider>,
  );

const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
function account(n: number, name: string, currency: string, overrides: Partial<Account> = {}): Account {
  return {
    id: id(n),
    name,
    institution: null,
    type: 'checking',
    currency,
    openingBalanceMinor: 0,
    openingDate: '2026-01-01',
    balanceMinor: 0,
    archived: false,
    ...overrides,
  };
}
const ing = account(1, 'ING', 'EUR');
const savings = account(2, 'Savings', 'EUR');
const wise = account(3, 'Wise', 'USD');
const accounts = [ing, savings, wise];

const shown = dashboardMonth({ month: undefined, day: undefined }, '2026-01', TODAY);
const balance = (date: string, a: Account, balanceMinor: number): BalanceAt => ({ date, accountId: a.id, balanceMinor });
const balances: BalanceAt[] = [
  balance('2026-10-31', ing, 100000),
  balance('2026-11-01', ing, 90000),
  balance('2026-11-02', ing, 90000),
  balance('2026-11-03', ing, 130000),
  balance('2026-10-31', savings, 50000),
  balance('2026-11-01', savings, 50000),
  balance('2026-11-02', savings, 40000),
  balance('2026-11-03', savings, 40000),
  balance('2026-10-31', wise, 84240),
  balance('2026-11-01', wise, 84240),
  balance('2026-11-02', wise, 84240),
  balance('2026-11-03', wise, 83740),
];
const daily = (date: string, a: Account, incomeMinor: number, expenseMinor: number): DailyTotal => ({
  date,
  accountId: a.id,
  currency: a.currency,
  incomeMinor,
  expenseMinor,
});
const dailyTotals = [daily('2026-11-01', ing, 0, 10000), daily('2026-11-03', ing, 40000, 0), daily('2026-11-03', wise, 0, 500)];

const food: Category = { id: id(101), parentId: null, name: 'Food', kind: 'expense', color: 'orange', archived: false };
const eating: Budget = { id: id(201), name: 'Eating', categoryIds: [food.id], limitMinor: 50000, currency: 'EUR', type: 'day_to_day' };
const budgets = budgetMonth([eating], [food], [], '2026-11', TODAY, LOCALE);

const viewProps: OverviewViewProps = {
  locale: LOCALE,
  baseCurrency: 'EUR',
  shown,
  status: 'ready',
  fetching: false,
  data: { accounts, balances, dailyTotals, budgets },
  onMonth: () => {},
  onDay: () => {},
  onRetry: () => {},
};

describe('OverviewView', () => {
  it('is named for the month, which is its heading', () => {
    const html = render(<OverviewView {...viewProps} />);
    expect(html).toContain('<section class="overview" aria-label="November 2026 overview">');
    expect(html).toContain('<h1 class="overview-month">November 2026</h1>');
  });

  it('shows the total balance, and how it moved since the end of the month before', () => {
    const html = render(<OverviewView {...viewProps} />);
    expect(html).toContain('Total balance');
    expect(html).toContain('<div class="figure overview-total tnum">€1,700.00</div>');
    expect(html).toContain('€200.00 more than at the end of October');
  });

  it('lists what other currencies hold, as not counted', () => {
    expect(render(<OverviewView {...viewProps} />)).toContain('Also US$837.40 in USD, not counted.');
  });

  it('has the four facts, with the month’s money in and out and what is left for day-to-day', () => {
    const html = render(<OverviewView {...viewProps} />);
    expect(html).toContain('<dt>Money in</dt><dd class="figure tnum">€400.00</dd>');
    expect(html).toContain('<dt>Money out</dt><dd class="figure tnum">€100.00</dd>');
    expect(html).toContain('<dt>Kept so far</dt><dd class="figure tnum">€300.00</dd>');
    expect(html).toContain('<dt>Left for day-to-day, €18.51 a day until 30 November</dt><dd class="figure tnum">€500.00</dd>');
  });

  it('leaves out the fourth fact when the budgets are not there, or for a past month', () => {
    const without = render(<OverviewView {...viewProps} data={{ accounts, balances, dailyTotals, budgets: undefined }} />);
    expect(without).toContain('<dt>Kept so far</dt>');
    expect(without).not.toContain('Left for day-to-day');
    const pastShown = dashboardMonth({ month: '2026-10', day: undefined }, '2026-01', TODAY);
    const past = render(
      <OverviewView
        {...viewProps}
        shown={pastShown}
        data={{ accounts, balances: [], dailyTotals: [], budgets: budgetMonth([eating], [food], [], '2026-10', TODAY, LOCALE) }}
      />,
    );
    expect(past).toContain('<dt>Kept</dt>');
    expect(past).not.toContain('Left for day-to-day');
  });

  it('says short, with the amount, when more went out than came in', () => {
    const html = render(<OverviewView {...viewProps} data={{ accounts, balances, dailyTotals: [daily('2026-11-02', ing, 0, 5000)], budgets: undefined }} />);
    expect(html).toContain('<dt>Short so far</dt><dd class="figure tnum">€50.00</dd>');
  });

  it('shows the picked day’s balance, money in and money out', () => {
    const html = render(<OverviewView {...viewProps} />);
    expect(html).toContain('<div class="overview-picked tnum" aria-live="polite"><strong>Tue, 3 Nov</strong>');
    expect(html).toContain('Balance <strong>€1,700.00</strong>');
    expect(html).toContain('In <strong>€400.00</strong>');
    expect(html).toContain('Out <strong>€0.00</strong>');
    const first = render(<OverviewView {...viewProps} shown={{ ...shown, day: 1 }} />);
    expect(first).toContain('<strong>Sun, 1 Nov</strong>');
    expect(first).toContain('Out <strong>€100.00</strong>');
  });

  it('has a button for each day of the month, the picked one pressed and the days after today off', () => {
    const html = render(<OverviewView {...viewProps} />);
    expect(html).toContain('class="day-buttons days-30"');
    expect(html.match(/class="day-button tnum"/g)).toHaveLength(30);
    expect(html.match(/aria-pressed="true"/g)).toHaveLength(1);
    expect(html).toMatch(/aria-label="Tuesday, 3 November" aria-pressed="true"[^>]*>3<\/button>/);
    expect(html.match(/disabled=""/g)).toHaveLength(27 + 1);
    expect(html).toMatch(/aria-label="Wednesday, 4 November" aria-pressed="false" disabled=""/);
  });

  it('has a column for each day of a month of 31 days, and of February', () => {
    const october = dashboardMonth({ month: '2026-10', day: undefined }, '2026-01', TODAY);
    expect(render(<OverviewView {...viewProps} shown={october} />)).toContain('days-31');
    const february = dashboardMonth({ month: '2026-02', day: undefined }, '2026-01', TODAY);
    expect(render(<OverviewView {...viewProps} shown={february} />)).toContain('days-28');
  });

  it('draws the line as SVG with percentages, the dot beside it and no style attribute', () => {
    const html = render(<OverviewView {...viewProps} />);
    expect(html).toMatch(/<svg class="step-line-box" viewBox="0 0 30 100" preserveAspectRatio="none" role="img" aria-label="Total balance per day, from €1,500\.00 at the end of October to €1,700\.00 on Tuesday, 3 November\."/);
    expect(html).toMatch(/<path class="step-line" d="M0 50 V72 H1 V94 H2 V6 H3" vector-effect="non-scaling-stroke"/);
    expect(html).toMatch(/<circle class="step-dot" cx="8.33%" cy="[\d.]+%" r="7"/);
    expect(html).toMatch(/<rect class="step-band" x="6.67%" y="0" width="3.33%" height="100%"/);
    expect(html).not.toMatch(/\sstyle=/);
  });

  it('labels the grid with whole amounts', () => {
    const html = render(<OverviewView {...viewProps} />);
    expect(html).toMatch(/class="step-axis tnum"[^>]*>€1,600<\/text>/);
  });

  it('writes each axis label under its line, but the lowest above its own, so none is cut off', () => {
    const html = render(<OverviewView {...viewProps} />);
    expect(html.match(/class="step-axis tnum"[^>]*dy="-4"/g)).toHaveLength(1);
    expect(html.match(/class="step-axis tnum"[^>]*dy="14"/g)).toHaveLength(4);
  });

  it('turns the month back and forward, with the next arrow off at the current month', () => {
    const html = render(<OverviewView {...viewProps} />);
    expect(html).toMatch(/<button type="button" class="icon-btn overview-arrow" aria-label="Previous month"><svg/);
    expect(html).toMatch(/aria-label="Next month" disabled=""/);
    const first = dashboardMonth({ month: '2026-01', day: undefined }, '2026-01', TODAY);
    const early = render(<OverviewView {...viewProps} shown={first} />);
    expect(early).toMatch(/aria-label="Previous month" disabled=""/);
    expect(early).toMatch(/aria-label="Next month"><svg/);
  });

  it('says it is loading, and shows its own error with Retry that waits while it retries', () => {
    expect(render(<OverviewView {...viewProps} status="loading" data={undefined} />)).toContain('Loading your overview…');
    const failed = render(<OverviewView {...viewProps} status="error" data={undefined} />);
    expect(failed).toContain('Cannot load your overview');
    expect(failed).toMatch(/<button type="button" class="btn">Retry<\/button>/);
    expect(render(<OverviewView {...viewProps} status="error" fetching data={undefined} />)).toContain('disabled=""');
    expect(failed).not.toContain('Total balance');
  });

  it('asks for an account when there is none, and keeps the month’s heading', () => {
    const html = render(<OverviewView {...viewProps} data={{ accounts: [], balances: [], dailyTotals: [], budgets: undefined }} />);
    expect(html).toContain('Add an account to see your balance and where it goes.');
    expect(html).toMatch(/href="\/accounts\/new"[^>]*>Add an account<\/a>/);
    expect(html).toContain('<h1 class="overview-month">November 2026</h1>');
    expect(html).not.toContain('Total balance');
  });

  it('shows a dash for a total before any account was open, with no change sentence', () => {
    const html = render(<OverviewView {...viewProps} data={{ accounts, balances: [], dailyTotals: [], budgets: undefined }} />);
    expect(html).toContain('<div class="figure overview-total tnum">—</div>');
    expect(html).not.toContain('than at the end of');
    expect(html).toContain('Balance <strong>—</strong>');
  });

  it('shows the other currency when it is the only one', () => {
    const html = render(<OverviewView {...viewProps} data={{ accounts: [wise], balances, dailyTotals, budgets: undefined }} />);
    expect(html).toContain('US$837.40');
    expect(html).toContain('US$5.00 less than at the end of October');
  });
});

describe('Overview', () => {
  // Server rendering fetches nothing, so the overview shows what the query cache holds.
  const seeded = (seed: { accounts?: boolean; balances?: boolean; daily?: boolean }) => {
    const client = new QueryClient();
    if (seed.accounts) client.setQueryData(accountsQueryKey, { accounts, totals: [] });
    if (seed.balances) client.setQueryData(balancesQuery(overviewDates(shown)).queryKey, { balances });
    if (seed.daily) client.setQueryData(dailyTotalsQuery(dailyRange(shown)).queryKey, { dailyTotals });
    return render(<Overview locale={LOCALE} baseCurrency="EUR" shown={shown} onMonth={() => {}} onDay={() => {}} />, client);
  };

  it('shows the overview once the accounts, the balances and the daily totals are there, without waiting for the budgets', () => {
    const html = seeded({ accounts: true, balances: true, daily: true });
    expect(html).toContain('€1,700.00');
    expect(html).not.toContain('Loading your overview…');
    expect(html).not.toContain('Left for day-to-day');
  });

  it.each([
    ['accounts', { balances: true, daily: true }],
    ['balances', { accounts: true, daily: true }],
    ['daily totals', { accounts: true, balances: true }],
  ])('waits for the %s', (_name, seed) => {
    expect(seeded(seed)).toContain('Loading your overview…');
  });

  it('shows the error with Retry when a query failed, and no loading line', () => {
    // A query that failed once is asked again when it mounts; this one failed after it did.
    const client = new QueryClient({ defaultOptions: { queries: { retryOnMount: false } } });
    client.setQueryData(accountsQueryKey, { accounts, totals: [] });
    client.setQueryData(dailyTotalsQuery(dailyRange(shown)).queryKey, { dailyTotals });
    client.getQueryCache().build(client, { queryKey: balancesQuery(overviewDates(shown)).queryKey }).setState({ status: 'error', error: new Error('down'), fetchStatus: 'idle' });
    const html = render(<Overview locale={LOCALE} baseCurrency="EUR" shown={shown} onMonth={() => {}} onDay={() => {}} />, client);
    expect(html).toContain('Cannot load your overview');
    expect(html).not.toContain('Loading your overview…');
  });
});
