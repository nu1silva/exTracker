import { renderToStaticMarkup } from 'react-dom/server';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter } from 'react-router';
import { describe, expect, it } from 'vitest';
import type { Account, Category, MeResponse, MoneyRecord } from '@extracker/shared';
import { accountsQueryKey } from '../src/accounts.ts';
import { categoriesQueryKey } from '../src/categories.ts';
import { todayIsoDate } from '../src/dates.ts';
import { RecordDrawerHost } from '../src/RecordForm.tsx';
import { recordQuery } from '../src/records.ts';

// Server rendering runs no effects and fetches nothing, so what shows is what the host chose from
// the address and from what is already in the query cache: the first values of the form, and
// which of the loading line and the form it draws.

const user: MeResponse = {
  id: '0b6e9f1c-3f3a-4f43-9d2c-6a1f6b2f9e10',
  name: 'Sam de Vries',
  email: 'sam@example.com',
  baseCurrency: 'EUR',
  locale: 'en-IE',
};

const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const account = (n: number, name: string, currency: string, balanceMinor: number): Account => ({
  id: id(n),
  name,
  institution: null,
  type: 'checking',
  currency,
  openingBalanceMinor: balanceMinor,
  openingDate: '2026-01-01',
  balanceMinor,
  archived: false,
});
const ing = account(1, 'ING Checking', 'EUR', 348615);
const cash = account(2, 'Cash', 'EUR', 9500);
const wise = account(3, 'Wise USD', 'USD', 84240);
const accountsResponse = {
  accounts: [ing, cash, wise],
  totals: [
    { currency: 'EUR', balanceMinor: 358115 },
    { currency: 'USD', balanceMinor: 84240 },
  ],
};

const food: Category = { id: id(101), parentId: null, name: 'Food', kind: 'expense', color: 'orange', archived: false };
const groceries: Category = { id: id(102), parentId: food.id, name: 'Groceries', kind: 'expense', color: null, archived: false };

const record: MoneyRecord = {
  id: id(500),
  kind: 'expense',
  date: '2026-11-24',
  description: 'Albert Heijn',
  accountId: ing.id,
  amountMinor: 6150,
  categoryId: groceries.id,
  toAccountId: null,
  toAmountMinor: null,
};

function renderHost(url: string, seed: (client: QueryClient) => void = () => {}) {
  const client = new QueryClient();
  seed(client);
  return renderToStaticMarkup(
    <QueryClientProvider client={client}>
      <MemoryRouter initialEntries={[url]}>
        <RecordDrawerHost user={user} />
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

const loaded = (client: QueryClient) => {
  client.setQueryData(accountsQueryKey, accountsResponse);
  client.setQueryData(categoriesQueryKey, { categories: [food, groceries] });
};
const withRecord = (client: QueryClient) => {
  loaded(client);
  client.setQueryData(recordQuery(record.id).queryKey, record);
};

const selected = (html: string, name: string) => {
  const select = html.slice(html.indexOf(`name="${name}"`), html.indexOf('</select>', html.indexOf(`name="${name}"`)));
  return /<option value="([^"]*)" selected="">/.exec(select)?.[1];
};

describe('RecordDrawerHost', () => {
  it('draws nothing without a record parameter, whatever else the address holds', () => {
    expect(renderHost('/accounts', loaded)).toBe('');
    expect(renderHost('/records?month=2026-10&account=abc&kind=refund', loaded)).toBe('');
    expect(renderHost('/accounts?record=', loaded)).toBe('');
  });

  it('is a dialog labelled by its title, open to a loading line until the accounts and categories are in', () => {
    const html = renderHost('/accounts?record=new');
    expect(html).toMatch(/^<dialog class="drawer" aria-labelledby="record-form-title">/);
    expect(html).toContain('Loading…');
    expect(html).not.toContain('<form');
  });

  it('keeps loading while only one of the two lists is in', () => {
    expect(renderHost('/accounts?record=new', (c) => c.setQueryData(accountsQueryKey, accountsResponse))).not.toContain('<form');
    expect(
      renderHost('/accounts?record=new', (c) => c.setQueryData(categoriesQueryKey, { categories: [food] })),
    ).not.toContain('<form');
  });

  it('starts a new record as an expense dated today, on the first account by name (D20)', () => {
    const html = renderHost('/accounts?record=new', loaded);
    expect(html).toContain('>Add record</h2>');
    expect(html).toMatch(/aria-pressed="true">Expense<\/button>/);
    expect(selected(html, 'accountId')).toBe(cash.id);
    expect(html).toContain(`value="${todayIsoDate()}"`);
    expect(html).not.toContain('Delete record');
  });

  it('takes the kind and the account from the address, over any page, and keeps the page’s own parameters out of it', () => {
    const html = renderHost(`/records?month=2026-10&kind=refund&record=new&record-kind=transfer&record-account=${wise.id}`, loaded);
    expect(html).toMatch(/aria-pressed="true">Transfer<\/button>/);
    expect(html).toContain('Amount sent');
    expect(selected(html, 'accountId')).toBe(wise.id);
    expect(html).toContain('<span class="record-currency">USD</span>');
  });

  it('falls back to the first account for one the address names that is not in the list', () => {
    expect(selected(renderHost(`/accounts?record=new&record-account=${id(999)}`, loaded), 'accountId')).toBe(cash.id);
  });

  it('edits a record, with its values filled in and Delete offered', () => {
    const html = renderHost(`/records/${record.id}?record=${record.id}`, withRecord);
    expect(html).toContain('>Edit record</h2>');
    expect(html).toMatch(/name="amount"[^>]*value="61.50"/);
    expect(html).toMatch(/name="description"[^>]*value="Albert Heijn"/);
    expect(selected(html, 'categoryId')).toBe(groceries.id);
    expect(selected(html, 'accountId')).toBe(ing.id);
    expect(html).toContain('2026-11-24');
    expect(html).toContain('>Delete record</button>');
  });

  it('waits for the record too when editing, and says Edit record while it waits', () => {
    const html = renderHost(`/accounts?record=${record.id}`, loaded);
    expect(html).toContain('>Edit record</h2>');
    expect(html).toContain('Loading…');
    expect(html).not.toContain('<form');
  });

  it('has no inline style', () => {
    expect(renderHost('/accounts?record=new', loaded)).not.toMatch(/style=/);
    expect(renderHost('/accounts?record=new')).not.toMatch(/style=/);
  });
});
