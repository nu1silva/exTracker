import type { ReactNode } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter } from 'react-router';
import { describe, expect, it } from 'vitest';
import type { Account, DailyTotal } from '@extracker/shared';
import { accountsQueryKey } from '../src/accounts.ts';
import { dailyRange, dashboardMonth } from '../src/overview-figures.ts';
import { SpendingAgainstCard, SpendingAgainstCardView, type SpendingAgainstCardViewProps } from '../src/SpendingAgainstCard.tsx';
import { dailyTotalsQuery } from '../src/totals.ts';

const LOCALE = 'en-IE';
const TODAY = '2026-11-03';

const render = (node: ReactNode, client = new QueryClient()) =>
  renderToStaticMarkup(
    <QueryClientProvider client={client}>
      <MemoryRouter>{node}</MemoryRouter>
    </QueryClientProvider>,
  );

const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const account = (n: number, name: string, currency: string): Account => ({
  id: id(n),
  name,
  institution: null,
  type: 'checking',
  currency,
  openingBalanceMinor: 0,
  openingDate: '2026-01-01',
  balanceMinor: 0,
  archived: false,
});
const ing = account(1, 'ING', 'EUR');
const wise = account(3, 'Wise', 'USD');
const accounts = [ing, wise];

const shown = dashboardMonth({ month: undefined, day: undefined }, '2026-01', TODAY);
const day = (date: string, expenseMinor: number, a = ing): DailyTotal => ({ date, accountId: a.id, currency: a.currency, incomeMinor: 0, expenseMinor });
const dailyTotals = [day('2026-11-01', 10000), day('2026-11-03', 2500), day('2026-11-03', 700, wise), day('2026-10-01', 5000), day('2026-10-02', -1000), day('2026-10-31', 20000)];

const viewProps: SpendingAgainstCardViewProps = {
  locale: LOCALE,
  baseCurrency: 'EUR',
  shown,
  status: 'ready',
  fetching: false,
  data: { accounts, dailyTotals },
  onRetry: () => {},
};

describe('SpendingAgainstCardView', () => {
  it('is named for the month before', () => {
    expect(render(<SpendingAgainstCardView {...viewProps} />)).toContain('<h2 id="spending-against-title" class="h2">Spending against October</h2>');
  });

  it('says how much more or less the month has spent, and what each had spent by the picked day', () => {
    const html = render(<SpendingAgainstCardView {...viewProps} />);
    expect(html).toContain('<span class="figure spending-headline">€85.00 more</span>');
    expect(html).toContain('By 3 November: €125.00 now, €40.00 in October');
  });

  it('follows the day picked in the overview', () => {
    const html = render(<SpendingAgainstCardView {...viewProps} shown={{ ...shown, day: 1 }} />);
    expect(html).toContain('€50.00 more');
    expect(html).toContain('By 1 November: €100.00 now, €50.00 in October');
  });

  it('names the two lines in a legend, never by color alone', () => {
    const html = render(<SpendingAgainstCardView {...viewProps} />);
    expect(html).toMatch(/<span class="legend-line legend-now" aria-hidden="true"><\/span>November<\/span>/);
    expect(html).toMatch(/<span class="legend-line legend-prev" aria-hidden="true"><\/span>October<\/span>/);
  });

  it('draws both lines as SVG, the month before whole and this month to the last counted day, with a dot on the picked day', () => {
    const html = render(<SpendingAgainstCardView {...viewProps} />);
    expect(html).toContain('viewBox="0 0 30 100"');
    expect(html).toMatch(/<path class="running-prev" d="M0 80 L1 84 L2 84[^"]*L30 4" vector-effect="non-scaling-stroke"/);
    expect(html).toMatch(/<path class="running-now" d="M0 60 L1 60 L2 50" vector-effect="non-scaling-stroke"/);
    expect(html).toMatch(/<circle class="balance-dot" cx="6.67%" cy="50%" r="6"/);
    expect(html).toMatch(/aria-label="Spending so far: By 3 November: €125\.00 now, €40\.00 in October"/);
    expect(html).not.toMatch(/\sstyle=/);
  });

  it('labels the axes with whole amounts and the days under the plot', () => {
    const html = render(<SpendingAgainstCardView {...viewProps} />);
    expect(html).toMatch(/class="axis-label tnum"[^>]*>€250<\/text>/);
    expect(html).toMatch(/class="month-label-text" x="0%" y="16" text-anchor="start">1<\/text>/);
    expect(html).toMatch(/class="month-label-text" x="100%" y="16" text-anchor="end">31<\/text>/);
  });

  it('counts only the base currency', () => {
    const html = render(<SpendingAgainstCardView {...viewProps} data={{ accounts, dailyTotals: [day('2026-11-01', 999999, wise), ...dailyTotals] }} />);
    expect(html).toContain('€125.00 now');
  });

  it('says less, and the same', () => {
    const lower = render(<SpendingAgainstCardView {...viewProps} data={{ accounts, dailyTotals: [day('2026-11-01', 100), day('2026-10-01', 350)] }} />);
    expect(lower).toContain('€2.50 less');
    const same = render(<SpendingAgainstCardView {...viewProps} data={{ accounts, dailyTotals: [day('2026-11-01', 100), day('2026-10-01', 100)] }} />);
    expect(same).toContain('Same as October');
  });

  it('compares a past month with the whole month before it', () => {
    const october = dashboardMonth({ month: '2026-10', day: 2 }, '2026-01', TODAY);
    const html = render(<SpendingAgainstCardView {...viewProps} shown={october} data={{ accounts, dailyTotals: [day('2026-10-01', 5000), day('2026-09-01', 1000)] }} />);
    expect(html).toContain('Spending against September');
    expect(html).toContain('By 2 October: €50.00 now, €10.00 in September');
  });

  it('says there is nothing to compare, with no chart, when neither month has spent anything', () => {
    const html = render(<SpendingAgainstCardView {...viewProps} data={{ accounts, dailyTotals: [] }} />);
    expect(html).toContain('Nothing spent in November or October yet.');
    expect(html).not.toContain('balance-chart');
  });

  it('asks for an account when there is none', () => {
    const html = render(<SpendingAgainstCardView {...viewProps} data={{ accounts: [], dailyTotals: [] }} />);
    expect(html).toContain('Add an account to compare your spending with October.');
  });

  it('says it is loading, and shows its own error with Retry that waits while it retries', () => {
    expect(render(<SpendingAgainstCardView {...viewProps} status="loading" data={undefined} />)).toContain('Loading your spending…');
    const failed = render(<SpendingAgainstCardView {...viewProps} status="error" data={undefined} />);
    expect(failed).toContain('Cannot load your spending');
    expect(failed).toMatch(/<button type="button" class="btn">Retry<\/button>/);
    expect(render(<SpendingAgainstCardView {...viewProps} status="error" fetching data={undefined} />)).toContain('disabled=""');
  });
});

describe('SpendingAgainstCard', () => {
  // Server rendering fetches nothing, so the card shows what the query cache holds. It asks for the
  // days the overview asks for.
  const card = (seed: { accounts?: boolean; daily?: boolean }, client = new QueryClient()) => {
    if (seed.accounts) client.setQueryData(accountsQueryKey, { accounts, totals: [] });
    if (seed.daily) client.setQueryData(dailyTotalsQuery(dailyRange(shown)).queryKey, { dailyTotals });
    return render(<SpendingAgainstCard locale={LOCALE} baseCurrency="EUR" shown={shown} />, client);
  };

  it('shows the card once the accounts and the daily totals are there', () => {
    const html = card({ accounts: true, daily: true });
    expect(html).toContain('€85.00 more');
    expect(html).not.toContain('Loading your spending…');
  });

  it.each([
    ['accounts', { daily: true }],
    ['daily totals', { accounts: true }],
  ])('waits for the %s', (_name, seed) => {
    expect(card(seed)).toContain('Loading your spending…');
  });

  it('does not use the daily totals of another range', () => {
    const client = new QueryClient();
    client.setQueryData(accountsQueryKey, { accounts, totals: [] });
    client.setQueryData(dailyTotalsQuery({ from: '2020-01-01', to: '2020-02-01' }).queryKey, { dailyTotals });
    expect(render(<SpendingAgainstCard locale={LOCALE} baseCurrency="EUR" shown={shown} />, client)).toContain('Loading your spending…');
  });

  it('shows the error with Retry when a query failed, and no loading line', () => {
    // A query that failed once is asked again when it mounts; this one failed after it did.
    const client = new QueryClient({ defaultOptions: { queries: { retryOnMount: false } } });
    client.setQueryData(accountsQueryKey, { accounts, totals: [] });
    client.getQueryCache().build(client, { queryKey: dailyTotalsQuery(dailyRange(shown)).queryKey }).setState({ status: 'error', error: new Error('down'), fetchStatus: 'idle' });
    const html = render(<SpendingAgainstCard locale={LOCALE} baseCurrency="EUR" shown={shown} />, client);
    expect(html).toContain('Cannot load your spending');
    expect(html).not.toContain('Loading your spending…');
  });
});
