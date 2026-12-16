import type { ReactNode } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter, Outlet, Route, Routes } from 'react-router';
import { describe, expect, it } from 'vitest';
import type { Account, AccountsResponse, Category, MoneyRecord } from '@extracker/shared';
import { currencyOptions, type AccountFormValues } from '../src/account-form.ts';
import { AccountFormView, type AccountFormViewProps } from '../src/AccountForm.tsx';
import { AccountsCardView, type AccountsCardViewProps } from '../src/AccountsCard.tsx';
import type { AccountRecordsState } from '../src/AccountRecords.tsx';
import { AccountsPage, AccountsView, type AccountsViewProps } from '../src/AccountsPage.tsx';
import { accountsQueryKey } from '../src/accounts.ts';
import { categoriesQueryKey } from '../src/categories.ts';
import { monthOf, monthRange, todayIsoDate } from '../src/dates.ts';
import { recordsQuery } from '../src/records.ts';
import { LoadError } from '../src/LoadError.tsx';

function render(node: ReactNode) {
  return renderToStaticMarkup(
    <QueryClientProvider client={new QueryClient()}>
      <MemoryRouter>{node}</MemoryRouter>
    </QueryClientProvider>,
  );
}

let nextId = 0;
function account(overrides: Partial<Account>): Account {
  nextId += 1;
  const balanceMinor = overrides.balanceMinor ?? overrides.openingBalanceMinor ?? 0;
  return {
    id: `00000000-0000-4000-8000-${String(nextId).padStart(12, '0')}`,
    name: 'Account',
    institution: null,
    type: 'checking',
    currency: 'EUR',
    openingBalanceMinor: balanceMinor,
    openingDate: '2026-11-01',
    balanceMinor,
    archived: false,
    ...overrides,
  };
}

const ing = account({ name: 'ING Checking', institution: 'ING', balanceMinor: 214000 });
const savings = account({ name: 'bunq Savings', institution: 'bunq', type: 'savings', balanceMinor: 420000 });
const travel = account({ name: 'bunq Travel', institution: 'Bunq', type: 'savings', balanceMinor: 61000 });
const wise = account({ name: 'Wise USD', institution: 'Wise', type: 'wallet', currency: 'USD', balanceMinor: 31000 });
const cash = account({ name: 'Cash', type: 'cash', balanceMinor: 9500 });

const mixed: AccountsResponse = {
  accounts: [ing, savings, travel, wise, cash],
  totals: [
    { currency: 'EUR', balanceMinor: 704500 },
    { currency: 'USD', balanceMinor: 31000 },
  ],
};
const euroOnly: AccountsResponse = {
  accounts: [ing, savings],
  totals: [{ currency: 'EUR', balanceMinor: 634000 }],
};

const food: Category = { id: '00000000-0000-4000-8000-000000000101', parentId: null, name: 'Food', kind: 'expense', color: 'orange', archived: false };
const groceries: Category = { id: '00000000-0000-4000-8000-000000000102', parentId: food.id, name: 'Groceries', kind: 'expense', color: null, archived: false };
const salary: Category = { id: '00000000-0000-4000-8000-000000000103', parentId: null, name: 'Salary', kind: 'income', color: null, archived: false };

const record = (n: number, overrides: Partial<MoneyRecord>): MoneyRecord => ({
  id: `00000000-0000-4000-8000-${String(1000 + n).padStart(12, '0')}`,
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
const toSavings = record(3, { kind: 'transfer', categoryId: null, toAccountId: savings.id, amountMinor: 50000, toAmountMinor: 50000, date: '2026-11-22' });
const toWise = record(4, { kind: 'transfer', categoryId: null, accountId: savings.id, toAccountId: wise.id, amountMinor: 10000, toAmountMinor: 10760, date: '2026-11-20' });
const onCash = record(5, { accountId: cash.id, description: 'Bakery', amountMinor: 450, date: '2026-11-23' });

const recordsState: AccountRecordsState = {
  month: '2026-11',
  status: 'ready',
  fetching: false,
  onRetry: () => {},
  data: { records: [paid, albert, toSavings, toWise, onCash], categories: [food, groceries, salary] },
};

const viewProps: AccountsViewProps = {
  locale: 'en-IE',
  status: 'ready',
  fetching: false,
  data: mixed,
  selectedId: undefined,
  onRetry: () => {},
  records: recordsState,
  restore: { pending: false, error: undefined, onRestore: () => {} },
};
const details = (html: string) => html.slice(html.indexOf('aria-label="Account details"'));

describe('AccountsView', () => {
  it('shows a loading line, under the heading', () => {
    const html = render(<AccountsView {...viewProps} status="loading" data={undefined} />);

    expect(html).toContain('<h1 class="h1">Accounts</h1>');
    expect(html).toContain('<p role="status" class="t2">Loading your accounts…</p>');
    expect(html).not.toContain('Add account');
  });

  it('shows the error with Retry, inside the page', () => {
    const html = render(<AccountsView {...viewProps} status="error" data={undefined} />);

    expect(html).toContain('<h1 class="h1">Accounts</h1>');
    expect(html).toContain('role="alert"');
    expect(html).toContain('Cannot load your accounts');
    expect(html).toMatch(/<button type="button" class="btn">Retry<\/button>/);
  });

  it('disables Retry while it tries again', () => {
    const html = render(<AccountsView {...viewProps} status="error" data={undefined} fetching />);

    expect(html).toMatch(/<button type="button" class="btn" disabled="">Trying again…<\/button>/);
  });

  it('says there are no accounts, and offers to add one', () => {
    const html = render(<AccountsView {...viewProps} data={{ accounts: [], totals: [] }} />);

    expect(html).toContain('No accounts yet');
    expect(html).toContain('href="/accounts/new"');
    expect(html).not.toContain('Account details');
    expect(html).not.toContain('All accounts');
  });

  it('gives the totals of each currency and the count', () => {
    expect(render(<AccountsView {...viewProps} />)).toContain('€7,045.00 and US$310.00 across 5 accounts');
    expect(render(<AccountsView {...viewProps} data={euroOnly} />)).toContain('€6,340.00 across 2 accounts');
    const one = { accounts: [ing], totals: [{ currency: 'EUR', balanceMinor: 214000 }] };
    expect(render(<AccountsView {...viewProps} data={one} />)).toContain('€2,140.00 in 1 account');
  });

  it('links to adding an account from the heading', () => {
    const html = render(<AccountsView {...viewProps} />);

    expect(html).toMatch(/<a class="btn" href="\/accounts\/new"[^>]*>Add account<\/a>/);
  });

  it('groups the accounts by institution, with bunq and Bunq as one, and "Other" last', () => {
    const html = render(<AccountsView {...viewProps} />);

    const headings = [...html.matchAll(/<h2 class="t3 group-name">([^<]*)<\/h2>/g)].map((m) => m[1]);
    expect(headings).toEqual(['bunq', 'ING', 'Wise', 'Other']);
  });

  it('shows a group’s total only when it has several accounts in one currency', () => {
    const html = render(<AccountsView {...viewProps} />);

    // bunq: €4,200.00 + €610.00. ING, Wise and Other have one account each.
    expect(html).toContain('<span class="t3 tnum">€4,810.00</span>');
    expect(html.match(/<span class="t3 tnum">€/g)).toHaveLength(1);
  });

  it('shows each account as a link with its name, type and balance', () => {
    const html = render(<AccountsView {...viewProps} />);

    expect(html).toMatch(new RegExp(`<a class="row account-row"[^>]*href="/accounts/${ing.id}"[^>]*>`));
    expect(html).toContain('<span class="clip row-name">ING Checking</span><span class="t3">Checking</span>');
    expect(html).toContain('<span class="tnum row-amount">€2,140.00</span>');
    expect(html).toContain('<span class="tnum row-amount">US$310.00</span>');
    expect(html).toContain('<span class="t3">Wallet</span>');
  });

  it('shows the share of the total when every account has one currency, and not otherwise', () => {
    expect(render(<AccountsView {...viewProps} data={euroOnly} />)).toContain('34% of total');
    expect(render(<AccountsView {...viewProps} data={euroOnly} />)).toContain('66% of total');
    expect(render(<AccountsView {...viewProps} />)).not.toContain('% of total');
  });

  it('selects the first account in the list, and marks only it', () => {
    const html = render(<AccountsView {...viewProps} />);

    // bunq Savings comes first: the "bunq" group sorts before ING.
    expect(html.match(/aria-current="true"/g)).toHaveLength(1);
    expect(html).toMatch(new RegExp(`aria-current="true"[^>]*href="/accounts/${savings.id}"|href="/accounts/${savings.id}"[^>]*aria-current="true"`));
    expect(html).toMatch(/<section class="card account-detail" aria-label="Account details">[\s\S]*<h2 class="h2">bunq Savings<\/h2>/);
  });

  it('shows the account the address names', () => {
    const html = render(<AccountsView {...viewProps} selectedId={wise.id} />);

    expect(html).toMatch(/aria-label="Account details">[\s\S]*<h2 class="h2">Wise USD<\/h2>/);
    expect(html).toMatch(new RegExp(`aria-current="true"[^>]*href="/accounts/${wise.id}"|href="/accounts/${wise.id}"[^>]*aria-current="true"`));
  });

  it('shows the selected account’s balance, opening balance, date and Edit link', () => {
    const html = render(<AccountsView {...viewProps} selectedId={ing.id} />);

    expect(html).toContain('<span class="figure detail-figure tnum">€2,140.00</span>');
    expect(html).toContain('Opening balance €2,140.00 on 1 Nov 2026. Records start the day after.');
    expect(html).toContain('Checking · ING · EUR');
    expect(html).toMatch(new RegExp(`<a class="btn" href="/accounts/${ing.id}/edit"[^>]*>Edit account</a>`));
  });

  it('shows an overdrawn balance with the true minus sign', () => {
    const overdrawn = account({ name: 'Overdraft', balanceMinor: -1230 });
    const data = { accounts: [overdrawn], totals: [{ currency: 'EUR', balanceMinor: -1230 }] };

    expect(render(<AccountsView {...viewProps} data={data} />)).toContain('−€12.30');
  });

  it('has a Transfer button that opens the form from this account, and no Reconcile button', () => {
    const html = render(<AccountsView {...viewProps} selectedId={ing.id} />);

    expect(html).toMatch(
      new RegExp(`<a class="btn" href="/\\?record=new&amp;record-kind=transfer&amp;record-account=${ing.id}"[^>]*>Transfer</a>`),
    );
    expect(html).not.toContain('Reconcile');
    expect(html).not.toContain('No records yet');
  });

  it('hides Transfer when there is no second account to move money to', () => {
    const one = { accounts: [ing], totals: [{ currency: 'EUR', balanceMinor: 214000 }] };

    const html = render(<AccountsView {...viewProps} data={one} />);

    expect(html).not.toMatch(/class="btn"[^>]*>Transfer</);
    expect(html).not.toContain('record-kind=transfer');
    // The Edit button is still there.
    expect(html).toContain('Edit account');
  });
});

describe('archived accounts', () => {
  const closed = account({ name: 'Old ING', institution: 'ING', balanceMinor: 0, archived: true });
  const alsoClosed = account({ name: 'Cash box', type: 'cash', balanceMinor: 0, archived: true });
  const withArchived: AccountsResponse = { ...mixed, accounts: [...mixed.accounts, closed, alsoClosed] };
  const archivedCard = (html: string) => {
    const start = html.indexOf('<details');
    return start === -1 ? '' : html.slice(start, html.indexOf('</details>', start));
  };

  it('leaves them out of the groups, and lists them in a closed card below, by name, with their balances', () => {
    const html = render(<AccountsView {...viewProps} data={withArchived} />);
    const card = archivedCard(html);

    expect(card).toMatch(/^<details class="card group-card archived-card">/);
    expect(card).not.toContain(' open');
    expect(card).toContain('<h2 class="t3 group-name">Archived accounts</h2>');
    expect(card).toContain('<span class="t3 tnum">2 accounts</span>');
    expect(card.indexOf('Cash box')).toBeLessThan(card.indexOf('Old ING'));
    expect(card).toMatch(new RegExp(`<a class="row account-row archived-row" href="/accounts/${closed.id}"`));
    expect(card).toContain('<span class="tnum row-amount">€0.00</span>');
    // The ING group still has only ING Checking, so it has no group total.
    const groups = html.slice(0, html.indexOf('<details'));
    expect(groups).not.toContain('Old ING');
    expect(groups).not.toContain('Cash box');
  });

  it('has no archived card without archived accounts, and counts one as one', () => {
    expect(render(<AccountsView {...viewProps} />)).not.toContain('Archived accounts');
    const one = { ...mixed, accounts: [...mixed.accounts, closed] };
    expect(archivedCard(render(<AccountsView {...viewProps} data={one} />))).toContain('>1 account</span>');
  });

  it('counts only active accounts in the summary, and keeps the totals', () => {
    expect(render(<AccountsView {...viewProps} data={withArchived} />)).toContain('€7,045.00 and US$310.00 across 5 accounts');
  });

  it('still selects the first active account first', () => {
    const html = render(<AccountsView {...viewProps} data={withArchived} />);

    expect(details(html)).toContain('<h2 class="h2">bunq Savings</h2>');
  });

  it('shows an archived account’s details with Restore in place of Transfer, and Edit account', () => {
    const html = details(render(<AccountsView {...viewProps} data={withArchived} selectedId={closed.id} />));

    expect(html).toContain('<h2 class="h2">Old ING</h2>');
    expect(html).toContain('Archived. Its records are kept, and it is left out of the record form.');
    expect(html).toContain('<button type="button" class="btn">Restore account</button>');
    expect(html).not.toContain('Transfer');
    expect(html).toMatch(new RegExp(`href="/accounts/${closed.id}/edit"[^>]*>Edit account</a>`));
    expect(archivedCard(render(<AccountsView {...viewProps} data={withArchived} selectedId={closed.id} />))).toMatch(
      new RegExp(`aria-current="true"[^>]*href="/accounts/${closed.id}"|href="/accounts/${closed.id}"[^>]*aria-current="true"`),
    );
  });

  it('waits while it restores, and shows why a restore failed on that account only', () => {
    const failed = { pending: false, error: { accountId: closed.id, message: 'This account no longer exists.' }, onRestore: () => {} };

    const pending = render(<AccountsView {...viewProps} data={withArchived} selectedId={closed.id} restore={{ ...failed, error: undefined, pending: true }} />);
    expect(pending).toContain('<button type="button" class="btn" disabled="">Restoring…</button>');

    const shown = render(<AccountsView {...viewProps} data={withArchived} selectedId={closed.id} restore={failed} />);
    expect(details(shown)).toContain('<p class="form-error" role="alert">This account no longer exists.</p>');
    const other = render(<AccountsView {...viewProps} data={withArchived} selectedId={alsoClosed.id} restore={failed} />);
    expect(other).not.toContain('This account no longer exists.');
  });

  it('offers Transfer only between active accounts', () => {
    const pair = { accounts: [ing, closed], totals: [{ currency: 'EUR', balanceMinor: 214000 }] };

    const html = render(<AccountsView {...viewProps} data={pair} selectedId={ing.id} />);

    expect(html).not.toContain('record-kind=transfer');
  });

  it('says there are no active accounts when all are archived, offers to add one, and shows the first archived one', () => {
    const allArchived = { accounts: [closed, alsoClosed], totals: [{ currency: 'EUR', balanceMinor: 0 }] };

    const html = render(<AccountsView {...viewProps} data={allArchived} />);

    expect(html).toContain('<h2 id="no-active-accounts" class="h2">No active accounts</h2>');
    expect(html).toMatch(/<a class="btn btn-primary" href="\/accounts\/new"[^>]*>Add account<\/a>/);
    expect(html).toContain('<p class="t2 tnum" aria-live="polite">No active accounts</p>');
    // One Add account button only: the heading has none.
    expect(html.match(/>Add account<\/a>/g)).toHaveLength(1);
    expect(details(html)).toContain('<h2 class="h2">Cash box</h2>');
    expect(html).not.toContain('No accounts yet');
  });

  it('draws nothing with an inline style', () => {
    expect(render(<AccountsView {...viewProps} data={withArchived} selectedId={closed.id} />)).not.toMatch(/\sstyle=/);
  });
});

describe('the records of an account', () => {
  it('lists the selected account’s records of the month, signed from its side, newest first', () => {
    const html = details(render(<AccountsView {...viewProps} selectedId={ing.id} />));

    expect(html).toContain('<h3 id="account-records-title" class="h2">Records in November</h3>');
    // The API's order is kept: newest first.
    const names = [...html.matchAll(/<span class="clip row-name">([^<]*)<\/span>/g)].map((match) => match[1]);
    expect(names).toEqual(['Salary', 'Albert Heijn', 'Transfer to bunq Savings']);
    expect(html).toContain('<span class="tnum row-amount">+€3,280.00</span>');
    expect(html).toContain('<span class="tnum row-amount">−€34.25</span>');
    expect(html).toContain('<span class="tnum row-amount">−€500.00</span>');
    expect(html).toContain('<span class="t3 tnum">25 Nov</span>');
    expect(html).toContain('<span class="t3 clip">Food › Groceries</span>');
    expect(html).toContain('<span class="t3 clip">Transfer</span>');
  });

  it('leaves out the records of other accounts', () => {
    const html = details(render(<AccountsView {...viewProps} selectedId={ing.id} />));

    expect(html).not.toContain('Bakery');
    expect(html).not.toContain('Transfer to Wise USD');
  });

  it('shows a transfer into the account as money that arrived, as much as arrived', () => {
    const html = details(render(<AccountsView {...viewProps} selectedId={savings.id} />));

    expect(html).toContain('Transfer from ING Checking');
    expect(html).toContain('<span class="tnum row-amount">+€500.00</span>');
    // Out of the account in its own currency.
    expect(html).toContain('Transfer to Wise USD');
    expect(html).toContain('<span class="tnum row-amount">−€100.00</span>');
  });

  it('links each record to the Records tab, in its month and with this account', () => {
    const html = details(render(<AccountsView {...viewProps} selectedId={ing.id} />));

    expect(html).toMatch(new RegExp(`<a class="row account-record-row" href="/records/${albert.id}\\?month=2026-11&amp;account=${ing.id}"`));
  });

  it('links to the account’s records in the Records tab, also when there are none', () => {
    const empty = { ...recordsState, data: { records: [], categories: [food, groceries, salary] } };
    const html = details(render(<AccountsView {...viewProps} selectedId={ing.id} records={empty} />));

    expect(html).toMatch(new RegExp(`<a class="card-link" href="/records\\?account=${ing.id}"[^>]*>Open in Records</a>`));
    expect(html).toContain('No records in November.');
    expect(html).not.toContain('account-record-row');
  });

  it('names the month in the locale, not a fixed language', () => {
    const html = details(render(<AccountsView {...viewProps} locale="nl-NL" selectedId={ing.id} />));

    expect(html).toContain('Records in november');
  });

  it('has no Balance column', () => {
    expect(details(render(<AccountsView {...viewProps} selectedId={ing.id} />))).not.toMatch(/Balance<|class="[^"]*balance/i);
  });

  it('shows its own loading line and keeps the rest of the details', () => {
    const html = details(render(<AccountsView {...viewProps} selectedId={ing.id} records={{ ...recordsState, status: 'loading', data: undefined }} />));

    expect(html).toContain('<p role="status" class="t2">Loading records…</p>');
    expect(html).toContain('Edit account');
    expect(html).toContain('€2,140.00');
  });

  it('shows its own error with Retry, inside the details, and not the page’s', () => {
    const html = render(<AccountsView {...viewProps} selectedId={ing.id} records={{ ...recordsState, status: 'error', data: undefined }} />);

    expect(details(html)).toContain('Cannot load the records');
    expect(details(html)).toMatch(/<button type="button" class="btn">Retry<\/button>/);
    expect(html).not.toContain('Cannot load your accounts');
    expect(html).toContain('ING Checking');
  });
});

describe('AccountsPage', () => {
  // Server rendering fetches nothing, so the page shows what the query cache holds. The records
  // are the ones of the month that today is in, and the section waits for them and the categories.
  const user = { id: '0b6e9f1c-3f3a-4f43-9d2c-6a1f6b2f9e10', name: 'Sam', email: 'sam@example.com', baseCurrency: 'EUR', locale: 'en-IE' };
  const today = todayIsoDate();
  const thisMonth = monthOf(today);

  const page = (seed: { records?: { from: string; to: string }; categories?: boolean }) => {
    const client = new QueryClient();
    client.setQueryData(accountsQueryKey, euroOnly);
    if (seed.records) client.setQueryData(recordsQuery(seed.records).queryKey, { records: [record(7, { date: today, description: 'Lunch' })] });
    if (seed.categories) client.setQueryData(categoriesQueryKey, { categories: [food, groceries, salary] });
    return renderToStaticMarkup(
      <QueryClientProvider client={client}>
        <MemoryRouter initialEntries={[`/accounts/${ing.id}`]}>
          <Routes>
            <Route element={<Outlet context={user} />}>
              <Route path="accounts/:id" element={<AccountsPage />} />
            </Route>
          </Routes>
        </MemoryRouter>
      </QueryClientProvider>,
    );
  };

  it('shows the records of the month today is in, once the records and the categories are there', () => {
    const html = page({ records: monthRange(thisMonth), categories: true });

    expect(html).toContain('Lunch');
    expect(html).not.toContain('Loading records…');
  });

  it('waits for the categories, which label the rows', () => {
    expect(page({ records: monthRange(thisMonth) })).toContain('Loading records…');
  });

  it('waits for the records, and not for another month’s', () => {
    expect(page({ categories: true })).toContain('Loading records…');
    expect(page({ records: monthRange('2020-01'), categories: true })).toContain('Loading records…');
  });

  it.each([['records'], ['categories']])('shows the error with Retry when the %s fail, and keeps the accounts', (failing) => {
    // A query that failed once is asked again when it mounts; this one failed after it did.
    const client = new QueryClient({ defaultOptions: { queries: { retryOnMount: false } } });
    client.setQueryData(accountsQueryKey, euroOnly);
    const range = monthRange(thisMonth);
    if (failing === 'records') {
      client.getQueryCache().build(client, { queryKey: recordsQuery(range).queryKey }).setState({ status: 'error', error: new Error('down'), fetchStatus: 'idle' });
      client.setQueryData(categoriesQueryKey, { categories: [food, groceries, salary] });
    } else {
      client.setQueryData(recordsQuery(range).queryKey, { records: [] });
      client.getQueryCache().build(client, { queryKey: categoriesQueryKey }).setState({ status: 'error', error: new Error('down'), fetchStatus: 'idle' });
    }
    const html = renderToStaticMarkup(
      <QueryClientProvider client={client}>
        <MemoryRouter initialEntries={[`/accounts/${ing.id}`]}>
          <Routes>
            <Route element={<Outlet context={user} />}>
              <Route path="accounts/:id" element={<AccountsPage />} />
            </Route>
          </Routes>
        </MemoryRouter>
      </QueryClientProvider>,
    );

    expect(html).toContain('Cannot load the records');
    expect(html).not.toContain('Loading records…');
    expect(html).toContain('ING Checking');
  });

  it('shows the accounts while the records load', () => {
    const html = page({});

    expect(html).toContain('ING Checking');
    expect(html).toContain('Edit account');
  });
});

describe('AccountsView drawer', () => {
  it('shows the drawer it is given', () => {
    expect(render(<AccountsView {...viewProps}><dialog id="drawer" /></AccountsView>)).toContain('<dialog id="drawer">');
  });

  it('keeps showing the accounts when a refresh failed, as the other pages do', () => {
    // The container passes "ready" whenever it has data.
    expect(render(<AccountsView {...viewProps} data={euroOnly} />)).toContain('ING Checking');
  });
});

describe('LoadError', () => {
  it('is an alert with a Retry button that waits while it retries', () => {
    expect(render(<LoadError title="Cannot load x" fetching={false} onRetry={() => {}} />)).toMatch(
      /role="alert"[\s\S]*<button type="button" class="btn">Retry<\/button>/,
    );
    expect(render(<LoadError title="Cannot load x" fetching onRetry={() => {}} />)).toContain('disabled=""');
  });
});

const formValues: AccountFormValues = {
  name: 'ING Checking',
  institution: 'ING',
  type: 'checking',
  currency: 'EUR',
  amount: '2.140,00',
  date: '2026-11-01',
};

const formProps: AccountFormViewProps = {
  mode: 'add',
  locale: 'en-IE',
  values: formValues,
  errors: {},
  serverError: null,
  pending: false,
  currencies: currencyOptions('EUR', 'en-IE'),
  institutions: ['bunq', 'ING'],
  confirmingDelete: false,
  onChange: () => {},
  onSubmit: () => {},
  onClose: () => {},
  onDeleteRequest: () => {},
  onDeleteConfirm: () => {},
  onDeleteCancel: () => {},
};

describe('AccountFormView', () => {
  it('labels every field', () => {
    const html = render(<AccountFormView {...formProps} />);

    expect(html).toMatch(/<label class="label">Name<input [^>]*name="name"/);
    expect(html).toMatch(/<label class="label">Institution<input [^>]*name="institution"/);
    expect(html).toMatch(/<label class="label">Type<select [^>]*name="type"/);
    expect(html).toMatch(/<label class="label">Currency<select [^>]*name="currency"/);
    expect(html).toMatch(/<label class="label">Opening balance<span class="amount-row"><input [^>]*name="amount"/);
    expect(html).toMatch(/<label class="label">Balance on<input [^>]*type="date"[^>]*name="date"/);
  });

  it('is titled Add account, or Edit account', () => {
    expect(render(<AccountFormView {...formProps} />)).toContain('>Add account</h2>');
    expect(render(<AccountFormView {...formProps} mode="edit" />)).toContain('>Edit account</h2>');
  });

  it('has a Close button with a name', () => {
    expect(render(<AccountFormView {...formProps} />)).toMatch(/<button type="button" class="icon-btn" aria-label="Close">/);
  });

  it('takes the amount with a decimal keypad, and shows the currency beside it', () => {
    const html = render(<AccountFormView {...formProps} />);

    expect(html).toMatch(/<input [^>]*inputMode="decimal"[^>]*name="amount"|<input [^>]*name="amount"[^>]*inputMode="decimal"/);
    expect(html).toContain('<span class="amount-code t2">EUR</span>');
  });

  it('shows the amount as it will be saved, and nothing for text it cannot read', () => {
    expect(render(<AccountFormView {...formProps} />)).toContain('Saved as €2,140.00');
    expect(render(<AccountFormView {...formProps} values={{ ...formValues, amount: '12,5' }} />)).toContain('Saved as €12.50');
    expect(render(<AccountFormView {...formProps} values={{ ...formValues, amount: 'abc' }} />)).not.toContain('Saved as');
  });

  it('shows how a three-digit amount is read in the user’s locale, before saving', () => {
    const nl = { ...formProps, locale: 'nl-NL', values: { ...formValues, amount: '12.345' } };

    expect(render(<AccountFormView {...nl} />)).toMatch(/Saved as €\s12\.345,00/);
    expect(render(<AccountFormView {...formProps} values={{ ...formValues, amount: '12.345' }} />)).not.toContain('Saved as');
  });

  it('says that records start the day after the balance date (D19)', () => {
    expect(render(<AccountFormView {...formProps} />)).toContain(
      'The balance at the end of this day, as your bank shows it. Records start the day after.',
    );
  });

  describe('moving the opening date earlier', () => {
    const edit = { ...formProps, mode: 'edit' as const, accountName: 'ING Checking', savedDate: '2026-11-01' };
    const note = 'Also change the opening balance to your balance at the end of this day. Otherwise records you add before 1 Nov 2026 count twice.';

    it('says to change the opening balance too, when editing and the date is earlier than the saved one', () => {
      const html = render(<AccountFormView {...edit} values={{ ...formValues, date: '2026-10-15' }} />);

      expect(html).toContain(note);
      expect(html).toMatch(/aria-describedby="account-date-hint account-date-earlier"/);
    });

    it('says nothing for the saved date, a later date, an empty date, or an account being added', () => {
      for (const date of ['2026-11-01', '2026-11-20', '']) {
        expect(render(<AccountFormView {...edit} values={{ ...formValues, date }} />)).not.toContain('count twice');
      }
      expect(render(<AccountFormView {...formProps} values={{ ...formValues, date: '2026-10-15' }} />)).not.toContain('count twice');
      expect(render(<AccountFormView {...edit} savedDate={undefined} values={{ ...formValues, date: '2026-10-15' }} />)).not.toContain('count twice');
    });

    it('links the note and the refused-date error to the field', () => {
      const html = render(
        <AccountFormView {...edit} values={{ ...formValues, date: '2026-10-15' }} errors={{ date: 'This account has records on or before that date. Choose an earlier date.' }} />,
      );

      expect(html).toMatch(/aria-describedby="account-date-hint account-date-earlier account-date-error"/);
      expect(html).toContain('<p class="form-error" id="account-date-error">This account has records on or before that date. Choose an earlier date.</p>');
    });
  });

  it('says the balance is the one at the end of the day, and shows the date as written', () => {
    const html = render(<AccountFormView {...formProps} />);

    expect(html).toContain('The balance at the end of this day, as your bank shows it');
    expect(html).toContain('>1 Nov 2026</p>');
    expect(render(<AccountFormView {...formProps} values={{ ...formValues, date: '0026-11-27' }} />)).toContain('27 Nov 0026');
    expect(render(<AccountFormView {...formProps} values={{ ...formValues, date: '' }} />)).not.toContain('Nov');
  });

  it('suggests the institutions already in use', () => {
    const html = render(<AccountFormView {...formProps} />);

    expect(html).toMatch(/<input [^>]*name="institution"[^>]*list="account-institutions"|<input [^>]*list="account-institutions"[^>]*name="institution"/);
    expect(html).toContain('<datalist id="account-institutions"><option value="bunq"></option><option value="ING"></option></datalist>');
  });

  it('offers every account type', () => {
    const html = render(<AccountFormView {...formProps} />);

    for (const label of ['Checking', 'Savings', 'Wallet', 'Cash', 'Other']) expect(html).toContain(`>${label}</option>`);
  });

  it('lists the currencies with the base currency first and selected', () => {
    const html = render(<AccountFormView {...formProps} />);

    expect(html).toMatch(/<select [^>]*name="currency"[^>]*><option value="EUR" selected="">EUR · Euro<\/option>/);
    expect(html).toContain('<option value="JPY">JPY · Japanese Yen</option>');
  });

  it('lets the currency be chosen when adding', () => {
    expect(render(<AccountFormView {...formProps} />)).not.toMatch(/<select [^>]*name="currency"[^>]*disabled/);
  });

  it('disables the currency when editing, and says why', () => {
    const html = render(<AccountFormView {...formProps} mode="edit" accountName="ING Checking" />);

    expect(html).toMatch(/<select [^>]*name="currency"[^>]*disabled=""/);
    expect(html).toContain('The currency can&#x27;t be changed. Delete this account and add it again instead.');
    expect(html).toMatch(/<select [^>]*aria-describedby="account-currency-hint"[^>]*name="currency"|<select [^>]*name="currency"[^>]*aria-describedby="account-currency-hint"/);
  });

  it('has no Delete button when adding', () => {
    expect(render(<AccountFormView {...formProps} />)).not.toContain('Delete account');
  });

  it('has a Delete button in the danger style when editing, which asks before it deletes', () => {
    const html = render(<AccountFormView {...formProps} mode="edit" accountName="ING Checking" />);

    expect(html).toContain('<button type="button" class="btn btn-danger">Delete account</button>');
    expect(html).not.toContain('This cannot be undone');
  });

  it('asks again inside the drawer, naming the account', () => {
    const html = render(<AccountFormView {...formProps} mode="edit" accountName="ING Checking" confirmingDelete />);

    expect(html).toContain('role="group" aria-label="Delete this account"');
    expect(html).toContain('Delete <strong>ING Checking</strong>? This cannot be undone.');
    expect(html).toContain('<button type="button" class="btn btn-danger">Delete account</button>');
    expect(html).toContain('>Keep account</button>');
  });

  it('says why the account cannot be deleted, in the place of the delete question and the Delete button', () => {
    const blocked = 'This account has records, so it cannot be deleted. Delete those records, or move them to another account, first.';
    const html = render(<AccountFormView {...formProps} mode="edit" accountName="ING Checking" deleteBlocked={blocked} />);

    expect(html).toContain(`<p class="form-error" role="alert">${blocked}</p>`);
    expect(html).not.toContain('Delete account</button>');
    expect(html).not.toContain('This cannot be undone');
    // Still asking, and blocked: the message wins, so no Delete button is left to press again.
    expect(render(<AccountFormView {...formProps} mode="edit" confirmingDelete deleteBlocked={blocked} />)).not.toContain('Keep account');
  });

  describe('archiving', () => {
    const editing = { ...formProps, mode: 'edit' as const, accountName: 'ING Checking' };

    it('offers Archive for an active account at zero, above Delete, and not in red', () => {
      const html = render(<AccountFormView {...editing} canArchive />);

      expect(html).toContain('<div class="archive-zone">');
      expect(html).toMatch(/<button type="button" class="btn" aria-describedby="account-archive-hint">Archive account<\/button>/);
      expect(html).toContain('<p class="t3 field-note" id="account-archive-hint">Leaves the record form and the lists. Its records are kept.</p>');
      expect(html.indexOf('Archive account')).toBeLessThan(html.indexOf('Delete account'));
      expect(html).not.toMatch(/btn-danger[^>]*>Archive/);
    });

    it('explains how to archive an account that still holds money, in place of the button', () => {
      const html = render(<AccountFormView {...editing} canArchive={false} />);

      expect(html).toContain('To archive this account, bring its balance to zero first: transfer what is left, or record how it was spent.');
      expect(html).not.toContain('Archive account</button>');
    });

    it('offers no Archive when adding, or for an account that is archived already', () => {
      expect(render(<AccountFormView {...formProps} canArchive />)).not.toContain('Archive account');
      expect(render(<AccountFormView {...editing} canArchive archived />)).not.toContain('archive-zone');
    });

    it('offers Archive below the message after a refused delete, and only there', () => {
      const blocked = 'This account has records, so it cannot be deleted. Archive it instead: it keeps its records and leaves the record form.';
      const html = render(<AccountFormView {...editing} canArchive deleteBlocked={blocked} />);

      expect(html).not.toContain('archive-zone');
      expect(html).toContain(`<p class="form-error" role="alert">${blocked}</p>`);
      expect(html.match(/Archive account<\/button>/g)).toHaveLength(1);
      expect(html.indexOf(blocked)).toBeLessThan(html.indexOf('Archive account</button>'));
      expect(render(<AccountFormView {...editing} canArchive={false} deleteBlocked={blocked} />)).toContain('bring its balance to zero first');
    });

    it('disables Archive while a request runs', () => {
      expect(render(<AccountFormView {...editing} canArchive pending />)).toMatch(/<button type="button" class="btn" disabled=""[^>]*>Archive account</);
    });

    it('makes the opening balance and date read-only for an archived account, and says why', () => {
      const html = render(<AccountFormView {...editing} archived />);
      // React orders attributes its own way, so each input is found by its name, then read.
      const input = (name: string) => html.match(new RegExp(`<input [^>]*name="${name}"[^>]*>`))?.[0] ?? '';

      for (const name of ['amount', 'date']) {
        expect(input(name)).toContain('readOnly=""');
        expect(input(name)).toContain('aria-describedby="account-opening-archived"');
      }
      expect(html).toContain('<p class="t3 field-note" id="account-opening-archived">Restore the account to change these.</p>');
      expect(html).not.toContain('Use a minus sign');
      // The name, the institution and the type can still change.
      expect(input('name')).not.toContain('readOnly');
      expect(render(<AccountFormView {...editing} />)).not.toContain('readOnly');
    });
  });

  it('links a field’s error to the field with aria-describedby, and marks the field invalid', () => {
    const html = render(<AccountFormView {...formProps} errors={{ name: 'Enter a name' }} />);

    expect(html).toMatch(/<input [^>]*name="name"[^>]*aria-invalid="true"[^>]*aria-describedby="account-name-error"|<input [^>]*aria-invalid="true"[^>]*aria-describedby="account-name-error"[^>]*name="name"/);
    expect(html).toContain('<p class="form-error" id="account-name-error">Enter a name</p>');
  });

  it('describes the amount with its hint and its error', () => {
    const html = render(<AccountFormView {...formProps} errors={{ amount: 'Enter an amount, such as 2140.50' }} />);

    expect(html).toContain('aria-describedby="account-amount-hint account-amount-error"');
    expect(html).toContain('<p class="form-error" id="account-amount-error">Enter an amount, such as 2140.50</p>');
  });

  it('has no error text and no invalid marks when all is well', () => {
    const html = render(<AccountFormView {...formProps} />);

    expect(html).not.toContain('aria-invalid');
    // No field error paragraph: only the empty alert region for errors that belong to no field.
    expect(html).not.toMatch(/id="account-\w+-error"/);
    expect(html).not.toMatch(/aria-describedby="[^"]*-error/);
  });

  it('shows an error that belongs to no field in the alert region', () => {
    const html = render(<AccountFormView {...formProps} serverError="This account no longer exists." />);

    expect(html).toContain('<p class="form-error" role="alert">This account no longer exists.</p>');
    expect(render(<AccountFormView {...formProps} />)).toContain('<p class="form-error" role="alert"></p>');
  });

  it('disables Save while it saves', () => {
    expect(render(<AccountFormView {...formProps} />)).toContain('<button type="submit" class="btn btn-primary">Add account</button>');
    expect(render(<AccountFormView {...formProps} pending />)).toContain('<button type="submit" class="btn btn-primary" disabled="">Saving…</button>');
    expect(render(<AccountFormView {...formProps} mode="edit" />)).toContain('>Save changes</button>');
  });

  it('limits the name and the institution to the length the API accepts', () => {
    const html = render(<AccountFormView {...formProps} />);

    expect(html.match(/maxLength="100"/g)).toHaveLength(2);
  });

  it('leaves checking to the shared schema', () => {
    expect(render(<AccountFormView {...formProps} />)).toContain('<form class="drawer-body" noValidate="">');
  });
});

const cardProps: AccountsCardViewProps = {
  locale: 'en-IE',
  status: 'ready',
  fetching: false,
  data: mixed,
  onRetry: () => {},
};

describe('AccountsCardView', () => {
  it('lists the accounts with their balances, each linking to its page', () => {
    const html = render(<AccountsCardView {...cardProps} />);

    expect(html).toContain('<h2 id="accounts-card-title" class="h2">Accounts</h2>');
    expect(html).toMatch(new RegExp(`<a class="row account-row" href="/accounts/${ing.id}"[^>]*>`));
    expect(html).toContain('<span class="clip row-name">ING Checking</span>');
    expect(html).toContain('<span class="tnum row-amount">€2,140.00</span>');
    expect(html).toContain('<span class="tnum row-amount">US$310.00</span>');
    expect(html).toContain('<span class="t3 clip">Savings</span>');
  });

  it('links to the Accounts tab', () => {
    expect(render(<AccountsCardView {...cardProps} />)).toMatch(/<a class="card-link" href="\/accounts"[^>]*>All accounts<\/a>/);
  });

  it('links to adding the first account when there are none', () => {
    const html = render(<AccountsCardView {...cardProps} data={{ accounts: [], totals: [] }} />);

    expect(html).toContain('No accounts yet.');
    expect(html).toMatch(/<a class="text-link" href="\/accounts\/new"[^>]*>Add your first account<\/a>/);
    expect(html).not.toContain('row account-row');
  });

  it('leaves archived accounts out', () => {
    const closed = account({ name: 'Old ING', archived: true });

    const html = render(<AccountsCardView {...cardProps} data={{ ...mixed, accounts: [...mixed.accounts, closed] }} />);

    expect(html).not.toContain('Old ING');
    expect(html).toContain('ING Checking');
  });

  it('says there are no active accounts when all are archived, and keeps All accounts', () => {
    const closed = account({ name: 'Old ING', archived: true });

    const html = render(<AccountsCardView {...cardProps} data={{ accounts: [closed], totals: [] }} />);

    expect(html).toContain('<p class="t2">No active accounts.</p>');
    expect(html).not.toContain('No accounts yet');
    expect(html).not.toContain('row account-row');
    expect(html).toContain('All accounts');
  });

  it('shows the loading line, and keeps the heading and link', () => {
    const html = render(<AccountsCardView {...cardProps} status="loading" data={undefined} />);

    expect(html).toContain('<p role="status" class="t2">Loading your accounts…</p>');
    expect(html).toContain('All accounts');
  });

  it('shows the error with Retry inside the card', () => {
    const html = render(<AccountsCardView {...cardProps} status="error" data={undefined} />);

    expect(html).toContain('Cannot load your accounts');
    expect(html).toMatch(/<button type="button" class="btn">Retry<\/button>/);
  });
});
