import type { ReactNode } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter, Outlet, Route, Routes } from 'react-router';
import { describe, expect, it } from 'vitest';
import type { Account, BalanceAt, Category, CategoryTotal } from '@extracker/shared';
import { accountsQuery } from '../src/accounts.ts';
import { AnalyticsPage, AnalyticsView, type AnalyticsViewProps } from '../src/AnalyticsPage.tsx';
import { BalanceChart } from '../src/BalanceChart.tsx';
import { CategorySpending } from '../src/CategorySpending.tsx';
import { FlowChart, keptText } from '../src/FlowChart.tsx';
import type { AnalyticsAddress } from '../src/analytics-address.ts';
import { analyticsPeriod, categorySpending, comparisonRange, monthlyFlows } from '../src/analytics-figures.ts';
import { categoriesQueryKey } from '../src/categories.ts';
import { monthOf, todayIsoDate } from '../src/dates.ts';
import { balancesQuery, categoryTotalsQuery } from '../src/totals.ts';

const LOCALE = 'en-IE';
const TODAY = '2026-12-17';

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
const ing = account(1, 'ING Checking', 'EUR');
const wise = account(3, 'Wise USD', 'USD');
const closed = account(4, 'Closed card', 'EUR', { archived: true });
const accounts = [ing, wise, closed];

function category(n: number, name: string, extra: Partial<Category> = {}): Category {
  return { id: id(100 + n), parentId: null, name, kind: 'expense', color: null, archived: false, ...extra };
}
const food = category(1, 'Food', { color: 'orange' });
const groceries = category(2, 'Groceries', { parentId: food.id });
const transport = category(3, 'Transport', { color: 'amber' });
const old = category(4, 'Old hobby', { color: 'pink', archived: true });
const salary = category(5, 'Salary', { kind: 'income' });
const categories = [food, groceries, transport, old, salary];

const row = (month: string, c: Category, amountMinor: number, accountId = ing.id, currency = 'EUR'): CategoryTotal => ({
  month,
  accountId,
  currency,
  categoryKind: c.kind,
  categoryId: c.id,
  amountMinor,
});
const totals = [
  row('2026-11', salary, 300000),
  row('2026-11', groceries, 20000),
  row('2026-11', transport, 5000),
  row('2026-12', salary, 310000),
  row('2026-12', groceries, 30000),
  row('2026-12', food, 5000),
  row('2026-12', transport, 12000),
  row('2026-12', old, 700),
  row('2026-12', food, 4000, wise.id, 'USD'),
];
const previousTotals = [row('2026-11', groceries, 15000), row('2026-11', transport, 9000)];
const period = analyticsPeriod({ period: '12m', from: undefined, to: undefined, month: undefined, accountId: undefined, currency: undefined }, TODAY, LOCALE);
const balances: BalanceAt[] = period.balanceDates.flatMap((date, index) => [{ date, accountId: ing.id, balanceMinor: 100000 + index * 25000 }]);

const address = (overrides: Partial<AnalyticsAddress> = {}): AnalyticsAddress => ({
  period: '12m',
  from: undefined,
  to: undefined,
  month: undefined,
  accountId: undefined,
  currency: undefined,
  ...overrides,
});

const viewProps: AnalyticsViewProps = {
  locale: LOCALE,
  baseCurrency: 'EUR',
  status: 'ready',
  fetching: false,
  onRetry: () => {},
  today: TODAY,
  address: address(),
  data: { accounts, categories, totals, previousTotals, balances },
  view: 'chart',
  openId: undefined,
  onView: () => {},
  onToggle: () => {},
  onPeriod: () => {},
  onRange: () => {},
  onScope: () => {},
  onMonth: () => {},
};

const noStyleAttribute = (html: string) => expect(html).not.toMatch(/\sstyle=/);

describe('AnalyticsView', () => {
  it('has the heading, what is shown, and the three cards', () => {
    const html = render(<AnalyticsView {...viewProps} />);
    expect(html).toContain('<h1 class="h1">Analytics</h1>');
    expect(html).toContain('January 2026 to 17 Dec 2026, in EUR');
    expect(html).toContain('Income against expenses');
    expect(html).toContain('Spending by category');
    expect(html).toContain('Balance over time');
    expect(html).toContain('<title>Analytics · exTracker</title>');
  });

  it('names the account when one is shown', () => {
    const html = render(<AnalyticsView {...viewProps} address={address({ accountId: wise.id })} />);
    expect(html).toContain('January 2026 to 17 Dec 2026, Wise USD, in USD');
  });

  it('has a Period menu and an Accounts menu with a currency, the accounts, and the archived ones apart', () => {
    const html = render(<AnalyticsView {...viewProps} />);
    expect(html).toMatch(/<select[^>]*name="period"[^>]*>/);
    for (const label of ['Last 12 months', 'This month', 'This year', 'Custom range']) expect(html).toContain(`>${label}</option>`);
    expect(html).toContain('<option value="currency:EUR" selected="">All accounts in EUR</option>');
    expect(html).toContain('<option value="currency:USD">All accounts in USD</option>');
    expect(html).toContain(`<option value="account:${ing.id}">ING Checking</option>`);
    expect(html).toMatch(/<optgroup label="Archived"><option value="account:[^"]+">Closed card<\/option><\/optgroup>/);
  });

  it('selects the account the address names', () => {
    const html = render(<AnalyticsView {...viewProps} address={address({ accountId: wise.id })} />);
    expect(html).toContain(`<option value="account:${wise.id}" selected="">Wise USD</option>`);
  });

  it('has From and To menus only for a custom range', () => {
    expect(render(<AnalyticsView {...viewProps} />)).not.toMatch(/name="from"/);
    const html = render(<AnalyticsView {...viewProps} address={address({ period: 'custom', from: '2026-02', to: '2026-04' })} />);
    expect(html).toMatch(/<select[^>]*name="from"[^>]*>/);
    expect(html).toMatch(/<select[^>]*name="to"[^>]*>/);
    expect(html).toContain('<option value="2026-02" selected="">February 2026</option>');
    expect(html).toContain('<option value="2026-04" selected="">April 2026</option>');
    expect(html).toContain('February 2026 to April 2026, in EUR');
  });

  it('keeps an end of a custom range that the list does not offer choosable, named as a month', () => {
    const html = render(<AnalyticsView {...viewProps} address={address({ period: 'custom', from: '2000-01', to: '2000-03' })} />);
    expect(html).toContain('<option value="2000-01" selected="">January 2000</option>');
    expect(html).toContain('<option value="2000-03" selected="">March 2000</option>');
    expect(html).toContain('January 2000 to March 2000, in EUR');
  });

  it('shows the loading line before the data is there, and no cards', () => {
    const html = render(<AnalyticsView {...viewProps} status="loading" data={undefined} />);
    expect(html).toContain('Loading your analytics…');
    expect(html).not.toContain('Income against expenses');
  });

  it('shows the error with Retry inside the page, and keeps the heading', () => {
    const html = render(<AnalyticsView {...viewProps} status="error" data={undefined} />);
    expect(html).toContain('Cannot load your analytics');
    expect(html).toContain('Retry');
    expect(html).toContain('<h1 class="h1">Analytics</h1>');
  });

  it('asks for an account when there is none', () => {
    const html = render(<AnalyticsView {...viewProps} data={{ ...viewProps.data!, accounts: [] }} />);
    expect(html).toContain('No accounts yet');
    expect(html).toMatch(/href="\/accounts\/new"[^>]*>Add account<\/a>/);
    expect(html).not.toContain('Income against expenses');
  });

  it('puts nothing in a style attribute, which the Content-Security-Policy refuses', () => {
    noStyleAttribute(render(<AnalyticsView {...viewProps} openId={food.id} />));
    noStyleAttribute(render(<AnalyticsView {...viewProps} view="table" />));
  });
});

describe('FlowChart', () => {
  const flows = monthlyFlows(
    totals.filter((total) => total.currency === 'EUR'),
    ['2026-11', '2026-12'],
  );
  const props = {
    flows,
    period: analyticsPeriod(address({ period: 'custom', from: '2026-11', to: '2026-12' }), TODAY, LOCALE),
    selected: '2026-12',
    today: TODAY,
    currency: 'EUR',
    locale: LOCALE,
    view: 'chart' as const,
    onView: () => {},
    onSelect: () => {},
  };

  it('says what the selected month kept, with its income and expenses, and the total of the period', () => {
    const html = render(<FlowChart {...props} />);
    expect(html).toContain('December 2026, to 17 Dec');
    expect(html).toContain('€2,623.00 kept');
    expect(html).toContain('€3,100.00');
    expect(html).toContain('€477.00');
    expect(html).toContain('2 months');
    expect(html).toContain('€5,373.00 kept');
  });

  it('has one button for each month, pressed for the one selected, which says its figures', () => {
    const html = render(<FlowChart {...props} />);
    expect(html.match(/class="flow-column"/g)).toHaveLength(2);
    expect(html).toMatch(/aria-pressed="true"[^>]*aria-label="December 2026: income €3,100\.00, expenses €477\.00"/);
    expect(html).toMatch(/aria-pressed="false"[^>]*aria-label="November 2026: income €3,000\.00, expenses €250\.00"/);
  });

  it('draws two bars a month and an axis, as SVG with classes', () => {
    const html = render(<FlowChart {...props} />);
    expect(html.match(/class="flow-in"/g)).toHaveLength(2);
    expect(html.match(/class="flow-out"/g)).toHaveLength(2);
    expect(html).toContain('€4,000');
    noStyleAttribute(html);
  });

  it('has a Chart and a Table button, with the view pressed', () => {
    const html = render(<FlowChart {...props} />);
    expect(html).toMatch(/<button type="button" aria-pressed="true">Chart<\/button><button type="button" aria-pressed="false">Table<\/button>/);
  });

  it('shows the same numbers as a table, with a total row, and buttons that select a month', () => {
    const html = render(<FlowChart {...props} view="table" />);
    expect(html).toContain('<table class="flow-table">');
    expect(html).toMatch(/<th scope="col">Month<\/th>/);
    expect(html).toMatch(/<tr class="is-selected tnum"><th scope="row"><button[^>]*aria-pressed="true"[^>]*>December 2026<\/button>/);
    expect(html).toContain('<tfoot>');
    expect(html).not.toContain('flow-column');
  });

  it('has no total for one month', () => {
    const one = monthlyFlows(totals, ['2026-12']);
    const html = render(
      <FlowChart {...props} flows={one} period={analyticsPeriod(address({ period: 'month' }), TODAY, LOCALE)} view="table" />,
    );
    expect(html).not.toContain('<tfoot>');
  });

  it('writes "short" when more went out than came in', () => {
    expect(keptText(125065, 'EUR', LOCALE)).toBe('€1,250.65 kept');
    expect(keptText(-12000, 'EUR', LOCALE)).toBe('€120.00 short');
    expect(keptText(0, 'EUR', LOCALE)).toBe('€0.00 kept');
  });
});

describe('CategorySpending', () => {
  const rowsInScope = totals.filter((total) => total.currency === 'EUR');
  const spending = categorySpending(rowsInScope, previousTotals, categories, '2026-12', LOCALE);
  const comparison = comparisonRange('2026-12', TODAY, LOCALE);
  const props = {
    spending,
    comparison,
    month: '2026-12',
    accountId: undefined,
    currency: 'EUR',
    locale: LOCALE,
    openId: undefined,
    onToggle: () => {},
  };

  it('has a row for each category, largest first, with the month before in words under its name', () => {
    const html = render(<CategorySpending {...props} />);
    expect(html.indexOf('Food')).toBeLessThan(html.indexOf('Transport'));
    expect(html).toContain('€350.00');
    expect(html).toContain('€150.00 in 1 to 17 Nov');
    expect(html).toContain('€90.00 in 1 to 17 Nov');
    expect(html).toContain('1 to 17 Nov</span>');
  });

  it('says so when the month before had nothing', () => {
    const html = render(<CategorySpending {...props} spending={categorySpending(rowsInScope, [], categories, '2026-12', LOCALE)} />);
    expect(html).toContain('Nothing in 1 to 17 Nov');
  });

  it('marks an archived category, which still counts', () => {
    expect(render(<CategorySpending {...props} />)).toContain('Old hobby (archived)');
  });

  it('draws each bar and the marker for the month before as SVG, with the category’s color class', () => {
    const html = render(<CategorySpending {...props} />);
    expect(html).toMatch(/<rect class="bar-part category-orange"[^>]*width="100%"/);
    expect(html).toMatch(/<line class="marker-line" x1="[\d.]+%"/);
    noStyleAttribute(html);
  });

  it('has the rows closed, each saying so, until one is open', () => {
    const html = render(<CategorySpending {...props} />);
    expect(html).toContain('aria-expanded="false"');
    expect(html).not.toContain('aria-expanded="true"');
    expect(html).not.toContain('See these records');
  });

  it('opens a category into its subcategories, with its own records last, and a link to the records', () => {
    const html = render(<CategorySpending {...props} openId={food.id} />);
    expect(html).toContain('aria-expanded="true"');
    expect(html).toContain('Groceries');
    expect(html.indexOf('Groceries')).toBeLessThan(html.indexOf('Not in a subcategory'));
    expect(html).toContain('€300.00');
    expect(html).toContain('€50.00');
    expect(html).toContain(`href="/records?month=2026-12&amp;category=${food.id}"`);
    expect(html.match(/See these records/g)).toHaveLength(1);
  });

  it('keeps the account in the link when one is shown', () => {
    const html = render(<CategorySpending {...props} accountId={ing.id} openId={food.id} />);
    expect(html).toContain(`href="/records?month=2026-12&amp;category=${food.id}&amp;account=${ing.id}"`);
  });

  it('says when there was no spending', () => {
    const html = render(<CategorySpending {...props} spending={[]} />);
    expect(html).toContain('No spending in December 2026.');
    expect(html).not.toContain('class="spending-list"');
  });
});

describe('BalanceChart', () => {
  const props = { values: [100000, 125000, 150000, 175000, 200000, 225000, 250000, 275000, 300000, 325000, 350000, 375000, 400000], period, selected: '2026-12', today: TODAY, currency: 'EUR', locale: LOCALE };

  it('says the balance at the selected month, and when', () => {
    const html = render(<BalanceChart {...props} />);
    expect(html).toContain('€4,000.00');
    expect(html).toContain('On 17 Dec 2026');
  });

  it('describes the line for people who cannot see it', () => {
    const html = render(<BalanceChart {...props} />);
    expect(html).toMatch(/role="img" aria-label="Total balance at the end of each month, from €1,000\.00 \(End of December 2025\) to €4,000\.00 \(On 17 Dec 2026\)\."/);
  });

  it('draws the line and its fill as a path in a stretched box, and the dot as a circle', () => {
    const html = render(<BalanceChart {...props} />);
    expect(html).toContain('viewBox="0 0 600 300" preserveAspectRatio="none"');
    expect(html).toMatch(/<path class="balance-line" d="M0\.0 [\d.]+ L/);
    expect(html).toContain('vector-effect="non-scaling-stroke"');
    expect(html).toContain('class="balance-area"');
    expect(html).toMatch(/<circle class="balance-dot" cx="100%" cy="[\d.]+%" r="6"/);
    noStyleAttribute(html);
  });

  it('labels the axis in whole money and five points under the line', () => {
    const html = render(<BalanceChart {...props} />);
    expect(html).toContain('€0');
    expect(html).toContain('€4,000');
    expect(html.match(/class="month-label-text/g)).toHaveLength(5);
    // On a phone only the first, the middle and the last are shown, so the others are marked.
    expect(html.match(/month-label-extra/g)).toHaveLength(2);
  });

  it('moves the dot to the month selected', () => {
    const html = render(<BalanceChart {...props} selected="2026-06" />);
    expect(html).toContain('€2,500.00');
    expect(html).toContain('End of June 2026');
    expect(html).toContain('cx="50%"');
  });

  it('says no account was open when there is no value, and draws no line', () => {
    const html = render(<BalanceChart {...props} values={props.values.map(() => undefined)} />);
    expect(html).toContain('No account was open in this period.');
    expect(html).toContain('No account was open yet');
    expect(html).not.toContain('class="balance-line"');
    expect(html).not.toContain('<circle');
  });

  it('draws a dot and no line for one value', () => {
    const html = render(<BalanceChart {...props} values={[...props.values.slice(0, 12).map(() => undefined), 400000]} />);
    expect(html).not.toContain('class="balance-line"');
    expect(html).toContain('<circle');
  });
});

describe('AnalyticsPage', () => {
  // Server rendering fetches nothing, so the page shows what the query cache holds.
  const user = { id: '0b6e9f1c-3f3a-4f43-9d2c-6a1f6b2f9e10', name: 'Sam', email: 'sam@example.com', baseCurrency: 'EUR', locale: 'en-IE' };
  const today = todayIsoDate();
  const thisPeriod = analyticsPeriod(address(), today, LOCALE);
  const comparison = comparisonRange(monthOf(today), today, LOCALE);

  const page = (seed: { accounts?: boolean; categories?: boolean; totals?: boolean; previous?: boolean; balances?: boolean }, path = '/analytics') => {
    const client = new QueryClient();
    if (seed.accounts) client.setQueryData(accountsQuery.queryKey, { accounts, totals: [] });
    if (seed.categories) client.setQueryData(categoriesQueryKey, { categories });
    if (seed.totals) client.setQueryData(categoryTotalsQuery({ from: thisPeriod.from, to: thisPeriod.to }).queryKey, { categoryTotals: [] });
    if (seed.previous) client.setQueryData(categoryTotalsQuery({ from: comparison.from, to: comparison.to }).queryKey, { categoryTotals: [] });
    if (seed.balances) client.setQueryData(balancesQuery(thisPeriod.balanceDates).queryKey, { balances: [] });
    return renderToStaticMarkup(
      <QueryClientProvider client={client}>
        <MemoryRouter initialEntries={[path]}>
          <Routes>
            <Route element={<Outlet context={user} />}>
              <Route path="analytics" element={<AnalyticsPage />} />
            </Route>
          </Routes>
        </MemoryRouter>
      </QueryClientProvider>,
    );
  };
  const all = { accounts: true, categories: true, totals: true, previous: true, balances: true };

  it('shows the cards once everything is there', () => {
    const html = page(all);
    expect(html).toContain('Income against expenses');
    expect(html).not.toContain('Loading your analytics…');
  });

  it.each([
    ['accounts', { ...all, accounts: false }],
    ['categories', { ...all, categories: false }],
    ['totals', { ...all, totals: false }],
    ['totals of the month before', { ...all, previous: false }],
    ['balances', { ...all, balances: false }],
  ])('waits for the %s', (_name, seed) => {
    expect(page(seed)).toContain('Loading your analytics…');
  });

  it('asks for the period in the address, and not for another', () => {
    expect(page(all, '/analytics?period=month')).toContain('Loading your analytics…');
  });

  it('shows an account in the address', () => {
    expect(page(all, `/analytics?account=${wise.id}`)).toContain(', Wise USD, in USD');
  });
});
