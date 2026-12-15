import type { ReactNode } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter } from 'react-router';
import { describe, expect, it } from 'vitest';
import type { Account, Category, MoneyRecord } from '@extracker/shared';
import { accountsQueryKey } from '../src/accounts.ts';
import { categoriesQueryKey } from '../src/categories.ts';
import { addDays, todayIsoDate } from '../src/dates.ts';
import {
  LATEST_RECORDS_COUNT,
  LatestRecordsCard,
  LatestRecordsCardView,
  type LatestRecordsCardViewProps,
} from '../src/LatestRecordsCard.tsx';
import { recordsQuery } from '../src/records.ts';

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
const salary: Category = { id: id(104), parentId: null, name: 'Salary', kind: 'income', color: null, archived: false };
const categories = [food, groceries, salary];

const record = (n: number, overrides: Partial<MoneyRecord>): MoneyRecord => ({
  id: id(1000 + n),
  kind: 'expense',
  date: '2026-11-24',
  description: null,
  accountId: ing.id,
  amountMinor: 3425,
  categoryId: groceries.id,
  toAccountId: null,
  toAmountMinor: null,
  ...overrides,
});
const albert = record(1, { description: 'Albert Heijn' });
const paid = record(2, { kind: 'income', categoryId: salary.id, amountMinor: 328000, date: '2026-11-25' });
const move = record(3, { kind: 'transfer', categoryId: null, toAccountId: wise.id, amountMinor: 50000, toAmountMinor: 53820, date: '2026-11-22' });

const base: LatestRecordsCardViewProps = {
  locale: 'en-IE',
  status: 'ready',
  fetching: false,
  onRetry: () => {},
  data: { records: [paid, albert, move], accounts, categories },
};
const view = (overrides: Partial<LatestRecordsCardViewProps> = {}) => render(<LatestRecordsCardView {...base} {...overrides} />);

describe('LatestRecordsCardView', () => {
  it('has a heading and a link to all records', () => {
    const html = view();

    expect(html).toContain('<h2 id="latest-records-title" class="h2">Latest records</h2>');
    expect(html).toMatch(/<a class="card-link" href="\/records"[^>]*>All records<\/a>/);
  });

  it('lists each record with its swatch, title, category and account, and its signed amount', () => {
    const html = view();

    expect(html).toContain('<span class="clip row-name">Albert Heijn</span>');
    expect(html).toContain('<span class="t3 clip">Food › Groceries · ING Checking</span>');
    expect(html).toContain('<span class="tnum row-amount">−€34.25</span>');
    expect(html).toContain('<span class="tnum row-amount">+€3,280.00</span>');
    expect(html).toMatch(/<span class="swatch category-swatch category-orange" aria-hidden="true">/);
    // A transfer has no category: its word, both accounts and the amount that left, in that currency.
    expect(html).toContain('<span class="clip row-name">Transfer to Wise USD</span>');
    expect(html).toContain('<span class="t3 clip">Transfer · ING Checking → Wise USD</span>');
    expect(html).toContain('<span class="tnum row-amount">€500.00</span>');
    expect(html).toContain('record-transfer');
  });

  it('keeps the order it is given: the API lists the newest first', () => {
    const names = [...view().matchAll(/<span class="clip row-name">([^<]*)<\/span>/g)].map((match) => match[1]);

    expect(names).toEqual(['Salary', 'Albert Heijn', 'Transfer to Wise USD']);
  });

  it('links each record to the Records tab, in the month of its date', () => {
    const html = view({ data: { records: [albert, record(9, { date: '2026-10-31' })], accounts, categories } });

    expect(html).toMatch(new RegExp(`<a class="row latest-row" href="/records/${albert.id}\\?month=2026-11"`));
    expect(html).toMatch(/href="\/records\/[0-9a-f-]+\?month=2026-10"/);
  });

  it(`shows at most ${LATEST_RECORDS_COUNT} records`, () => {
    const many = Array.from({ length: 8 }, (_, n) => record(20 + n, { description: `Record ${n}` }));
    const html = view({ data: { records: many, accounts, categories } });

    expect(html.match(/class="row latest-row"/g)).toHaveLength(5);
    expect(html).toContain('Record 0');
    expect(html).toContain('Record 4');
    expect(html).not.toContain('Record 5');
  });

  it('says there are none, and links to adding one over the dashboard', () => {
    const html = view({ data: { records: [], accounts, categories } });

    expect(html).toContain('No records in the last 30 days.');
    expect(html).toMatch(/<a class="text-link" href="\/\?record=new"[^>]*>Add record<\/a>/);
    expect(html).not.toContain('latest-row');
    expect(html).toContain('All records');
  });

  it('shows the loading line, and keeps the heading and link', () => {
    const html = view({ status: 'loading', data: undefined });

    expect(html).toContain('<p role="status" class="t2">Loading your records…</p>');
    expect(html).toContain('Latest records');
    expect(html).toContain('All records');
    expect(html).not.toContain('No records in the last 30 days');
  });

  it('shows the error with Retry inside the card', () => {
    const html = view({ status: 'error', data: undefined });

    expect(html).toContain('Cannot load your records');
    expect(html).toMatch(/<button type="button" class="btn">Retry<\/button>/);
    expect(html).not.toContain('No records in the last 30 days');
  });

  it('disables Retry while a request runs', () => {
    expect(view({ status: 'error', fetching: true, data: undefined })).toContain('disabled=""');
  });
});

describe('LatestRecordsCard', () => {
  // Server rendering fetches nothing, so the card shows what the query cache holds: it is ready only
  // when the records of the 30 days up to today, and the accounts and the categories, are there.
  const today = todayIsoDate();
  const range = { from: addDays(today, -29), to: today };

  const seeded = (seed: { records?: { from: string; to: string }; accounts?: boolean; categories?: boolean }) => {
    const client = new QueryClient();
    if (seed.records) {
      client.setQueryData(recordsQuery(seed.records).queryKey, { records: [albert] });
    }
    if (seed.accounts) client.setQueryData(accountsQueryKey, { accounts, totals: [] });
    if (seed.categories) client.setQueryData(categoriesQueryKey, { categories });
    return render(<LatestRecordsCard locale="en-IE" />, client);
  };

  it('reads the 30 days up to today, with the accounts and the categories', () => {
    const html = seeded({ records: range, accounts: true, categories: true });

    expect(html).toContain('Albert Heijn');
    expect(html).not.toContain('Loading your records');
  });

  it('is not a month: records cached for another range do not count', () => {
    const thisMonth = { from: `${today.slice(0, 7)}-01`, to: today };
    expect(seeded({ records: thisMonth, accounts: true, categories: true })).toContain('Loading your records…');
    expect(seeded({ records: { from: range.from, to: addDays(today, 30) }, accounts: true, categories: true })).toContain(
      'Loading your records…',
    );
  });

  it.each(['records', 'accounts', 'categories'])('shows the error with Retry when the %s fail', (failing) => {
    // A query that failed once is asked again when it mounts; this one failed after it did.
    const client = new QueryClient({ defaultOptions: { queries: { retryOnMount: false } } });
    const fail = (queryKey: readonly unknown[]) =>
      client.getQueryCache().build(client, { queryKey }).setState({ status: 'error', error: new Error('down'), fetchStatus: 'idle' });
    if (failing === 'records') fail(recordsQuery(range).queryKey);
    else client.setQueryData(recordsQuery(range).queryKey, { records: [albert] });
    if (failing === 'accounts') fail(accountsQueryKey);
    else client.setQueryData(accountsQueryKey, { accounts, totals: [] });
    if (failing === 'categories') fail(categoriesQueryKey);
    else client.setQueryData(categoriesQueryKey, { categories });

    const html = render(<LatestRecordsCard locale="en-IE" />, client);

    expect(html).toContain('Cannot load your records');
    expect(html).not.toContain('Loading your records');
  });

  it.each([
    ['the accounts', { records: range, categories: true }],
    ['the categories', { records: range, accounts: true }],
    ['the records', { accounts: true, categories: true }],
  ])('waits for %s too, which label the rows', (_name, seed) => {
    expect(seeded(seed)).toContain('Loading your records…');
  });
});
