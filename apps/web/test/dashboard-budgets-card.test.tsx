import type { ReactNode } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter } from 'react-router';
import { describe, expect, it } from 'vitest';
import type { Budget, Category, CategoryTotal } from '@extracker/shared';
import {
  DashboardBudgetsCard,
  DashboardBudgetsCardView,
  type DashboardBudgetsCardViewProps,
} from '../src/DashboardBudgetsCard.tsx';
import { spendingRange } from '../src/budget-figures.ts';
import { budgetsQuery } from '../src/budgets.ts';
import { categoriesQueryKey } from '../src/categories.ts';
import { monthOf, todayIsoDate } from '../src/dates.ts';
import { dashboardMonth } from '../src/overview-figures.ts';
import { categoryTotalsQuery } from '../src/totals.ts';

const LOCALE = 'en-IE';
const TODAY = '2026-11-25';
const MONTH = '2026-11';

const render = (node: ReactNode, client = new QueryClient()) =>
  renderToStaticMarkup(
    <QueryClientProvider client={client}>
      <MemoryRouter>{node}</MemoryRouter>
    </QueryClientProvider>,
  );

const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const food: Category = { id: id(1), parentId: null, name: 'Food', kind: 'expense', color: 'orange', archived: false };
const groceries: Category = { id: id(2), parentId: food.id, name: 'Groceries', kind: 'expense', color: null, archived: false };
const transport: Category = { id: id(3), parentId: null, name: 'Transport', kind: 'expense', color: 'amber', archived: false };
const rent: Category = { id: id(4), parentId: null, name: 'Rent', kind: 'expense', color: 'purple', archived: false };
const old: Category = { id: id(5), parentId: null, name: 'Old hobby', kind: 'expense', color: 'pink', archived: true };
const categories = [food, groceries, transport, rent, old];

const budget = (n: number, name: string, categoryIds: string[], limitMinor: number, type: Budget['type']): Budget => ({
  id: id(100 + n),
  name,
  categoryIds,
  limitMinor,
  currency: 'EUR',
  type,
});
const eating = budget(1, 'Eating', [food.id], 50000, 'day_to_day');
const moving = budget(2, 'Getting around', [transport.id], 20000, 'day_to_day');
const housing = budget(3, 'Housing', [rent.id], 90000, 'fixed');
const hobby = budget(4, 'Old things', [old.id], 10000, 'day_to_day');
const budgets = [eating, moving, housing, hobby];

const row = (month: string, c: Category, amountMinor: number): CategoryTotal => ({
  month,
  accountId: id(200),
  currency: 'EUR',
  categoryKind: c.kind,
  categoryId: c.id,
  amountMinor,
});
const spending = [row(MONTH, groceries, 30000), row(MONTH, food, 12860), row(MONTH, transport, 25000), row(MONTH, rent, 80000)];

const viewProps: DashboardBudgetsCardViewProps = {
  locale: LOCALE,
  month: MONTH,
  today: TODAY,
  status: 'ready',
  fetching: false,
  data: { budgets, categories, spending },
  onRetry: () => {},
};

describe('DashboardBudgetsCardView', () => {
  it('has the heading and a link to the Budgets tab', () => {
    const html = render(<DashboardBudgetsCardView {...viewProps} />);
    expect(html).toContain('<h2 id="dashboard-budgets-title" class="h2">Day-to-day budgets</h2>');
    expect(html).toMatch(/href="\/budgets"[^>]*>All budgets<\/a>/);
  });

  it('lists this month’s day-to-day budgets with their limit and what is left', () => {
    const html = render(<DashboardBudgetsCardView {...viewProps} />);
    expect(html).toContain('Eating');
    expect(html).toContain('of €500.00');
    expect(html).toContain('€71.40 left');
    expect(html).toContain('Getting around');
    expect(html).toContain('€50.00 over');
  });

  it('leaves out fixed costs and budgets that are set aside', () => {
    const html = render(<DashboardBudgetsCardView {...viewProps} />);
    expect(html).not.toContain('Housing');
    expect(html).not.toContain('Old things');
  });

  it('writes over in the over color and in words, and nothing else in it', () => {
    const html = render(<DashboardBudgetsCardView {...viewProps} />);
    expect(html.match(/over-text/g)).toHaveLength(1);
    expect(html).toMatch(/class="tnum row-amount budget-left over-text">€50.00 over</);
  });

  it('draws the line for today with its date, and the sentence about it', () => {
    const html = render(<DashboardBudgetsCardView {...viewProps} />);
    expect(html).toContain('x1="64.1%"');
    expect(html).toContain('>25 Nov</text>');
    expect(html).toContain('The line marks today. A bar that has passed it is being spent faster than the month is passing.');
  });

  it('draws the bars as SVG, the spending in the category’s color and the hatch once', () => {
    const html = render(<DashboardBudgetsCardView {...viewProps} />);
    expect(html).toMatch(/class="bar-part category-orange"/);
    expect(html).toMatch(/class="bar-part category-amber"/);
    expect(html.match(/id="budget-hatch"/g)).toHaveLength(1);
    expect(html).toContain('class="bar-over"');
  });

  it('links each budget to its page on the Budgets tab', () => {
    const html = render(<DashboardBudgetsCardView {...viewProps} />);
    expect(html).toContain(`href="/budgets/${eating.id}"`);
    expect(html).toContain(`href="/budgets/${moving.id}"`);
  });

  it('shows the same figures as the Budgets tab for the same data', () => {
    // "Eating" has 428.60 of 500.00, which the tab writes the same way.
    expect(render(<DashboardBudgetsCardView {...viewProps} />)).toContain('€71.40 left');
  });

  it('says there are no day-to-day budgets, and offers New budget, when only fixed or set-aside ones exist', () => {
    for (const list of [[], [housing], [hobby], [housing, hobby]]) {
      const html = render(<DashboardBudgetsCardView {...viewProps} data={{ budgets: list, categories, spending }} />);
      expect(html).toContain('No day-to-day budgets yet.');
      expect(html).toMatch(/href="\/budgets\/new"[^>]*>New budget<\/a>/);
      expect(html).not.toContain('The line marks today');
      expect(html).not.toContain('pace-line');
      expect(html).toContain('All budgets');
    }
  });

  it('says it is loading, and shows its own error with Retry that waits while it retries', () => {
    expect(render(<DashboardBudgetsCardView {...viewProps} status="loading" data={undefined} />)).toContain('Loading your budgets…');
    const failed = render(<DashboardBudgetsCardView {...viewProps} status="error" data={undefined} />);
    expect(failed).toContain('Cannot load your budgets');
    expect(failed).toMatch(/<button type="button" class="btn">Retry<\/button>/);
    expect(render(<DashboardBudgetsCardView {...viewProps} status="error" fetching data={undefined} />)).toContain('disabled=""');
    expect(failed).toContain('Day-to-day budgets');
  });

  it('never writes an inline style', () => {
    for (const html of [
      render(<DashboardBudgetsCardView {...viewProps} />),
      render(<DashboardBudgetsCardView {...viewProps} data={{ budgets: [], categories, spending }} />),
      render(<DashboardBudgetsCardView {...viewProps} status="loading" data={undefined} />),
      render(<DashboardBudgetsCardView {...viewProps} status="error" data={undefined} />),
    ]) {
      expect(html).not.toMatch(/\sstyle=/);
    }
  });
});

describe('DashboardBudgetsCard', () => {
  // Server rendering fetches nothing, so the card shows what the query cache holds. It asks for the
  // six months ending this month, the range the Budgets tab asks for.
  const today = todayIsoDate();
  const thisMonth = monthOf(today);
  const shown = dashboardMonth({ month: undefined, day: undefined }, '2020-01', today);

  it('shows the budgets when the budgets, the categories and the spending of this month are in the cache', () => {
    const client = new QueryClient();
    client.setQueryData(budgetsQuery.queryKey, { budgets });
    client.setQueryData(categoriesQueryKey, { categories });
    client.setQueryData(categoryTotalsQuery(spendingRange(thisMonth)).queryKey, { categoryTotals: [] });
    const html = render(<DashboardBudgetsCard locale={LOCALE} shown={shown} />, client);
    expect(html).toContain('Eating');
    expect(html).toContain('€500.00 left');
    expect(html).not.toContain('Loading your budgets…');
  });

  it.each([
    ['budgets', () => ({ categories: true, spending: true })],
    ['categories', () => ({ budgets: true, spending: true })],
    ['spending', () => ({ budgets: true, categories: true })],
  ])('waits for the %s', (_name, seed) => {
    const client = new QueryClient();
    const have = seed() as { budgets?: boolean; categories?: boolean; spending?: boolean };
    if (have.budgets) client.setQueryData(budgetsQuery.queryKey, { budgets });
    if (have.categories) client.setQueryData(categoriesQueryKey, { categories });
    if (have.spending) client.setQueryData(categoryTotalsQuery(spendingRange(thisMonth)).queryKey, { categoryTotals: [] });
    expect(render(<DashboardBudgetsCard locale={LOCALE} shown={shown} />, client)).toContain('Loading your budgets…');
  });

  it('does not use the spending of another range', () => {
    const client = new QueryClient();
    client.setQueryData(budgetsQuery.queryKey, { budgets });
    client.setQueryData(categoriesQueryKey, { categories });
    client.setQueryData(categoryTotalsQuery(spendingRange('2020-01')).queryKey, { categoryTotals: [] });
    expect(render(<DashboardBudgetsCard locale={LOCALE} shown={shown} />, client)).toContain('Loading your budgets…');
  });

  it('shows a past month, which has no line for today and no sentence about it', () => {
    const past = dashboardMonth({ month: '2026-10', day: undefined }, '2020-01', today);
    const client = new QueryClient();
    client.setQueryData(budgetsQuery.queryKey, { budgets });
    client.setQueryData(categoriesQueryKey, { categories });
    client.setQueryData(categoryTotalsQuery(spendingRange('2026-10')).queryKey, { categoryTotals: [] });
    const html = render(<DashboardBudgetsCard locale={LOCALE} shown={past} />, client);
    expect(html).toContain('Eating');
    expect(html).not.toContain('The line marks today');
    expect(html).not.toContain('pace-line');
  });

  it('shows the error with Retry when a query failed, and no loading line', () => {
    // A query that failed once is asked again when it mounts; this one failed after it did.
    const client = new QueryClient({ defaultOptions: { queries: { retryOnMount: false } } });
    client.setQueryData(categoriesQueryKey, { categories });
    client.setQueryData(categoryTotalsQuery(spendingRange(thisMonth)).queryKey, { categoryTotals: [] });
    client.getQueryCache().build(client, { queryKey: budgetsQuery.queryKey }).setState({ status: 'error', error: new Error('down'), fetchStatus: 'idle' });
    const html = render(<DashboardBudgetsCard locale={LOCALE} shown={shown} />, client);
    expect(html).toContain('Cannot load your budgets');
    expect(html).not.toContain('Loading your budgets…');
  });
});
