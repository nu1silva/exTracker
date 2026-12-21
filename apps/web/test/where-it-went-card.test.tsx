import type { ReactNode } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter } from 'react-router';
import { describe, expect, it } from 'vitest';
import type { Account, Category, CategoryTotal } from '@extracker/shared';
import { accountsQueryKey } from '../src/accounts.ts';
import { comparisonRange, monthToDateLabel } from '../src/analytics-figures.ts';
import { categoriesQueryKey } from '../src/categories.ts';
import { monthOf, monthRange, todayIsoDate } from '../src/dates.ts';
import { dashboardMonth } from '../src/overview-figures.ts';
import { categoryTotalsQuery } from '../src/totals.ts';
import { WhereItWentCard, WhereItWentCardView, type WhereItWentCardViewProps } from '../src/WhereItWentCard.tsx';

const LOCALE = 'en-IE';
const TODAY = '2026-12-17';

const render = (node: ReactNode, client = new QueryClient()) =>
  renderToStaticMarkup(
    <QueryClientProvider client={client}>
      <MemoryRouter>{node}</MemoryRouter>
    </QueryClientProvider>,
  );

const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
function account(n: number, name: string, currency: string): Account {
  return { id: id(n), name, institution: null, type: 'checking', currency, openingBalanceMinor: 0, openingDate: '2026-01-01', balanceMinor: 0, archived: false };
}
const ing = account(1, 'ING Checking', 'EUR');
const wise = account(3, 'Wise USD', 'USD');
const accounts = [ing, wise];

const food: Category = { id: id(101), parentId: null, name: 'Food', kind: 'expense', color: 'orange', archived: false };
const groceries: Category = { id: id(102), parentId: food.id, name: 'Groceries', kind: 'expense', color: null, archived: false };
const transport: Category = { id: id(103), parentId: null, name: 'Transport', kind: 'expense', color: 'amber', archived: false };
const old: Category = { id: id(104), parentId: null, name: 'Old hobby', kind: 'expense', color: 'pink', archived: true };
const salary: Category = { id: id(105), parentId: null, name: 'Salary', kind: 'income', color: null, archived: false };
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
  row('2026-12', groceries, 30000),
  row('2026-12', food, 5000),
  row('2026-12', transport, 15000),
  row('2026-12', salary, 300000),
  row('2026-12', food, 5000, wise.id, 'USD'),
];
const previousTotals = [row('2026-11', food, 25000), row('2026-11', transport, 15000)];

const viewProps: WhereItWentCardViewProps = {
  locale: LOCALE,
  baseCurrency: 'EUR',
  month: '2026-12',
  today: TODAY,
  status: 'ready',
  fetching: false,
  data: { accounts, categories, totals, previousTotals },
  openId: undefined,
  onToggle: () => {},
  onRetry: () => {},
};

describe('WhereItWentCardView', () => {
  it('has the heading, a link to the Analytics tab, and the days it counts, against the month before', () => {
    const html = render(<WhereItWentCardView {...viewProps} />);
    expect(html).toContain('<h2 id="where-it-went-title" class="h2">Where it went</h2>');
    expect(html).toMatch(/href="\/analytics"[^>]*>Analytics<\/a>/);
    expect(html).toContain('1 to 17 Dec, compared with 1 to 17 Nov');
  });

  it('names a past month whole, and compares it with the whole month before', () => {
    const html = render(
      <WhereItWentCardView
        {...viewProps}
        month="2026-11"
        data={{ accounts, categories, totals: [row('2026-11', food, 25000)], previousTotals: [row('2026-10', food, 20000)] }}
      />,
    );
    expect(html).toContain('November, compared with October');
    expect(html).not.toContain('1 to 17');
    expect(html).toContain('€250.00');
    expect(html).toContain('€50.00 more');
  });

  it('says a past month had no spending, not that none has come yet', () => {
    const html = render(<WhereItWentCardView {...viewProps} month="2026-11" data={{ accounts, categories, totals: [], previousTotals: [] }} />);
    expect(html).toContain('No spending this month.');
    expect(html).not.toContain('No spending yet');
  });

  it('lists each category, largest first, with its share, amount and change on the month before', () => {
    const html = render(<WhereItWentCardView {...viewProps} />);
    expect(html.indexOf('>Food<')).toBeLessThan(html.indexOf('>Transport<'));
    expect(html).toContain('€350.00');
    expect(html).toContain('70%');
    expect(html).toContain('€100.00 more');
    expect(html).toContain('€150.00');
    expect(html).toContain('30%');
    expect(html).toContain('No change');
  });

  it('draws a bar of shares as SVG, with a segment for each category in its color, and says them in words', () => {
    const html = render(<WhereItWentCardView {...viewProps} />);
    expect(html).toMatch(/<svg class="share-bar"[^>]*role="img" aria-label="Share of spending: Food 70%, Transport 30%"/);
    expect(html).toMatch(/<rect class="share-segment category-orange" x="0%" y="0" width="70%"/);
    expect(html).toMatch(/<rect class="share-segment category-amber" x="70%" y="0" width="30%"/);
    expect(html).not.toMatch(/\sstyle=/);
  });

  it('has a swatch in the category’s color beside each name', () => {
    const html = render(<WhereItWentCardView {...viewProps} />);
    expect(html).toContain('<span class="swatch category-swatch category-orange" aria-hidden="true">');
  });

  it('has its rows closed until one is open, and opens a category into its subcategories', () => {
    expect(render(<WhereItWentCardView {...viewProps} />)).not.toContain('aria-expanded="true"');
    const html = render(<WhereItWentCardView {...viewProps} openId={food.id} />);
    expect(html).toContain('aria-expanded="true"');
    expect(html).toMatch(/<ul class="where-subs" id="where-[^"]+"><li class="subrow t2"><span class="clip">Groceries<\/span><span class="tnum">€300\.00<\/span><\/li>/);
    expect(html).toContain('Not in a subcategory');
  });

  it('dims the segments of the categories that are not open', () => {
    const html = render(<WhereItWentCardView {...viewProps} openId={food.id} />);
    expect(html).toContain('class="share-segment category-orange"');
    expect(html).toContain('class="share-segment category-amber is-dim"');
  });

  it('lists what other currencies spent apart, as not counted', () => {
    expect(render(<WhereItWentCardView {...viewProps} />)).toContain('Also US$50.00 in USD, not counted.');
  });

  it('shows the first currency by code when the base currency has no account', () => {
    const html = render(<WhereItWentCardView {...viewProps} baseCurrency="GBP" />);
    expect(html).toContain('€350.00');
  });

  it('gives no share, and no segment, to a category whose refunds are larger', () => {
    const html = render(
      <WhereItWentCardView
        {...viewProps}
        data={{ accounts, categories, totals: [row('2026-12', food, 4000), row('2026-12', transport, -500)], previousTotals: [] }}
      />,
    );
    expect(html).toContain('aria-label="Share of spending: Food 100%"');
    expect(html).toContain('−€5.00');
    expect(html.match(/class="share-segment/g)).toHaveLength(1);
  });

  it('marks an archived category, which still counts', () => {
    const html = render(
      <WhereItWentCardView {...viewProps} data={{ accounts, categories, totals: [row('2026-12', old, 700)], previousTotals: [] }} />,
    );
    expect(html).toContain('Old hobby (archived)');
  });

  it('says there is no spending yet, and still lists the other currencies', () => {
    const html = render(<WhereItWentCardView {...viewProps} data={{ accounts, categories, totals: [row('2026-12', food, 5000, wise.id, 'USD')], previousTotals: [] }} />);
    expect(html).toContain('No spending yet this month.');
    expect(html).toContain('not counted');
    expect(html).not.toContain('share-bar');
  });

  it('asks for an account when there is none', () => {
    const html = render(<WhereItWentCardView {...viewProps} data={{ accounts: [], categories, totals: [], previousTotals: [] }} />);
    expect(html).toContain('Add an account to see where your money goes.');
  });

  it('shows the loading line inside the card, with the heading and link', () => {
    const html = render(<WhereItWentCardView {...viewProps} status="loading" data={undefined} />);
    expect(html).toContain('Loading where your money went…');
    expect(html).toContain('Where it went</h2>');
    expect(html).toMatch(/href="\/analytics"/);
  });

  it('shows the error with Retry, and disables Retry while it tries again', () => {
    const html = render(<WhereItWentCardView {...viewProps} status="error" data={undefined} />);
    expect(html).toContain('Cannot load where your money went');
    expect(html).toContain('>Retry</button>');
    expect(render(<WhereItWentCardView {...viewProps} status="error" fetching data={undefined} />)).toMatch(/disabled=""[^>]*>Trying again…/);
  });
});

describe('monthToDateLabel', () => {
  it('names the days of the month so far', () => {
    expect(monthToDateLabel('2026-12-17', LOCALE)).toBe('1 to 17 Dec');
    expect(monthToDateLabel('2026-12-01', LOCALE)).toBe('1 Dec');
  });
});

describe('WhereItWentCard', () => {
  // Server rendering fetches nothing, so the card shows what the query cache holds.
  const today = todayIsoDate();
  const month = monthOf(today);
  const comparison = comparisonRange(month, today, LOCALE);

  const card = (seed: { accounts?: boolean; categories?: boolean; totals?: boolean; previous?: boolean }, client = new QueryClient()) => {
    if (seed.accounts) client.setQueryData(accountsQueryKey, { accounts, totals: [] });
    if (seed.categories) client.setQueryData(categoriesQueryKey, { categories });
    if (seed.totals) client.setQueryData(categoryTotalsQuery({ from: monthRange(month).from, to: today }).queryKey, { categoryTotals: [] });
    if (seed.previous) client.setQueryData(categoryTotalsQuery({ from: comparison.from, to: comparison.to }).queryKey, { categoryTotals: [] });
    return render(<WhereItWentCard locale={LOCALE} baseCurrency="EUR" shown={dashboardMonth({ month: undefined, day: undefined }, '2020-01', today)} />, client);
  };
  const all = { accounts: true, categories: true, totals: true, previous: true };

  it('shows the card once the accounts, the categories and both months are there', () => {
    const html = card(all);
    expect(html).toContain('No spending yet this month.');
    expect(html).not.toContain('Loading where your money went…');
  });

  it('asks for the whole of a past month, and the whole month before it', () => {
    const client = new QueryClient();
    const past = dashboardMonth({ month: '2026-10', day: undefined }, '2020-01', '2026-12-17');
    client.setQueryData(accountsQueryKey, { accounts, totals: [] });
    client.setQueryData(categoriesQueryKey, { categories });
    client.setQueryData(categoryTotalsQuery({ from: '2026-10-01', to: '2026-10-31' }).queryKey, { categoryTotals: [row('2026-10', food, 1000)] });
    client.setQueryData(categoryTotalsQuery({ from: '2026-09-01', to: '2026-09-30' }).queryKey, { categoryTotals: [] });
    const html = render(<WhereItWentCard locale={LOCALE} baseCurrency="EUR" shown={past} />, client);
    expect(html).toContain('October, compared with September');
    expect(html).toContain('€10.00');
  });

  it.each([
    ['accounts', { ...all, accounts: false }],
    ['categories', { ...all, categories: false }],
    ['totals', { ...all, totals: false }],
    ['totals of the month before', { ...all, previous: false }],
  ])('waits for the %s', (_name, seed) => {
    expect(card(seed)).toContain('Loading where your money went…');
  });

  it('shows the error with Retry when a query failed, and no loading line', () => {
    // A query that failed once is asked again when it mounts; this one failed after it did.
    const client = new QueryClient({ defaultOptions: { queries: { retryOnMount: false } } });
    client.getQueryCache().build(client, { queryKey: categoriesQueryKey }).setState({ status: 'error', error: new Error('down'), fetchStatus: 'idle' });
    const html = card({ accounts: true, totals: true, previous: true }, client);
    expect(html).toContain('Cannot load where your money went');
    expect(html).not.toContain('Loading where your money went…');
  });
});
