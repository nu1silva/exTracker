import type { ReactNode } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { MemoryRouter } from 'react-router';
import { describe, expect, it } from 'vitest';
import type { Account, Category, MoneyRecord } from '@extracker/shared';
import { RecordsView, type RecordsViewProps } from '../src/RecordsPage.tsx';

const render = (node: ReactNode) =>
  renderToStaticMarkup(<MemoryRouter initialEntries={['/records?month=2026-11']}>{node}</MemoryRouter>);

const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
function account(n: number, name: string, currency: string): Account {
  return { id: id(n), name, institution: null, type: 'checking', currency, openingBalanceMinor: 0, openingDate: '2026-01-01', balanceMinor: 0, archived: false };
}
const ing = account(1, 'ING Checking', 'EUR');
const cash = account(2, 'Cash', 'EUR');
const wise = account(3, 'Wise USD', 'USD');
const accounts = [ing, cash, wise];

const food: Category = { id: id(101), parentId: null, name: 'Food', kind: 'expense', color: 'orange', archived: false };
const groceries: Category = { id: id(102), parentId: food.id, name: 'Groceries', kind: 'expense', color: null, archived: false };
const shopping: Category = { id: id(103), parentId: null, name: 'Shopping', kind: 'expense', color: 'green', archived: false };
const salary: Category = { id: id(104), parentId: null, name: 'Salary', kind: 'income', color: null, archived: false };
const categories = [food, groceries, shopping, salary];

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
const salaryRecord = record(1, { kind: 'income', categoryId: salary.id, amountMinor: 328000, description: 'Salary, Brinkhof BV', date: '2026-11-25' });
const albert = record(2, { description: 'Albert Heijn' });
const refund = record(3, { kind: 'refund', categoryId: shopping.id, amountMinor: 1995, date: '2026-11-24' });
const transfer = record(4, { kind: 'transfer', categoryId: null, toAccountId: wise.id, amountMinor: 50000, toAmountMinor: 53820, date: '2026-11-22' });
const records = [salaryRecord, albert, refund, transfer];

const base: RecordsViewProps = {
  locale: 'en-IE',
  status: 'ready',
  fetching: false,
  onRetry: () => {},
  data: { records, accounts, categories },
  month: '2026-11',
  accountId: undefined,
  categoryId: undefined,
  kind: undefined,
  search: '',
  selectedId: undefined,
  outside: { status: 'loading' },
  onRetryOutside: () => {},
  rowSearch: '?month=2026-11',
  editSearch: (recordId) => `?month=2026-11&record=${recordId}`,
  addSearch: '?month=2026-11&record=new',
  onMonth: () => {},
  onAccount: () => {},
  onCategory: () => {},
  onKind: () => {},
  onSearch: () => {},
  onClear: () => {},
};
const view = (overrides: Partial<RecordsViewProps> = {}) => render(<RecordsView {...base} {...overrides} />);
const aside = (html: string) => html.slice(html.indexOf('<aside'), html.indexOf('</aside>'));
const list = (html: string) => html.slice(html.indexOf('aria-label="Record list"'), html.indexOf('<aside'));

describe('RecordsView', () => {
  it('has the heading and the summary of the month: counts, in and out, and what is not counted', () => {
    const html = view();
    expect(html).toContain('>Records</h1>');
    expect(html).toContain('4 records. In €3,280.00, out €14.30. Transfers are not counted.');
    expect(html).toMatch(/<title>Records · exTracker<\/title>/);
  });

  it('puts the month between Previous and Next buttons', () => {
    const html = view();
    expect(html).toMatch(/role="group" aria-label="Month"/);
    expect(html).toMatch(/aria-label="Previous month"/);
    expect(html).toMatch(/aria-label="Next month"/);
    expect(html).toContain('>November 2026</span>');
    expect(view({ month: '2027-01' })).toContain('>January 2027</span>');
  });

  it('has the account, the search and the kind, with All first and pressed by default', () => {
    const html = view();
    expect(html).toMatch(/<label[^>]*>Account<select/);
    expect(html).toMatch(/<option value="" selected="">All accounts<\/option><option value="[^"]*">ING Checking/);
    expect(html).toMatch(/<label[^>]*>Search<input[^>]*type="search"/);
    expect(html).toMatch(/placeholder="Shop, category or note"/);
    expect(html).toMatch(/role="group" aria-label="Kind of record"/);
    expect(html).toMatch(/aria-pressed="true">All<\/button><button type="button" aria-pressed="false">Expense<\/button>/);
  });

  it('shows the filters that the address holds', () => {
    const html = view({ accountId: wise.id, kind: 'refund', search: 'bol' });
    expect(html).toContain(`<option value="${wise.id}" selected="">Wise USD</option>`);
    expect(html).toMatch(/aria-pressed="true">Refund<\/button>/);
    expect(html).toMatch(/aria-pressed="false">All<\/button>/);
    expect(html).toMatch(/type="search"[^>]*value="bol"|value="bol"[^>]*type="search"/);
  });

  it('lists archived accounts after the active ones, under Archived', () => {
    const old = { ...account(9, 'Old savings', 'EUR'), archived: true };
    const html = view({ data: { records, accounts: [...accounts, old], categories } });
    const select = html.slice(html.indexOf('<select'), html.indexOf('</select>'));
    expect(select).toMatch(new RegExp(`</option><optgroup label="Archived"><option value="${old.id}">Old savings</option></optgroup>$`));
    expect(select.indexOf('Wise USD')).toBeLessThan(select.indexOf('<optgroup'));
    expect(view()).not.toContain('<optgroup');
  });

  it('ignores an account in the address that is not in the list: it hides nothing', () => {
    const html = view({ accountId: id(999) });
    expect(html).toContain('<option value="" selected="">All accounts</option>');
    expect(html).toContain('4 records.');
    expect(html).not.toContain('No records match');
  });

  it('has a Category select after Account: All categories, then each category with its subcategories, expense then income', () => {
    const html = view();
    expect(html.indexOf('>Account<select')).toBeLessThan(html.indexOf('>Category<select'));
    const select = html.slice(html.indexOf('>Category<select'));
    const options = [...select.slice(0, select.indexOf('</select>')).matchAll(/<option value="([^"]*)"[^>]*>([^<]*)<\/option>/g)].map((m) => [m[1], m[2]]);
    expect(options).toEqual([
      ['', 'All categories'],
      [food.id, 'Food'],
      [groceries.id, 'Food › Groceries'],
      [shopping.id, 'Shopping'],
      [salary.id, 'Salary'],
    ]);
    expect(select).toContain('<option value="" selected="">All categories</option>');
  });

  it('shows the category that the address holds, and a category holds its subcategories’ records', () => {
    const html = view({ categoryId: food.id });
    expect(html).toContain(`<option value="${food.id}" selected="">Food</option>`);
    expect(html).toContain('1 record.');
    expect(list(html)).toContain('Albert Heijn');
    expect(list(html)).not.toContain('Brinkhof');
    expect(list(html)).not.toContain('Transfer to Wise USD');
  });

  it('filters by a subcategory alone, and combines the category with the other filters', () => {
    expect(view({ categoryId: groceries.id })).toContain('1 record.');
    expect(view({ categoryId: shopping.id, kind: 'refund' })).toContain('1 record.');
    expect(view({ categoryId: shopping.id, kind: 'expense' })).toContain('>No records</p>');
  });

  it('says so, with Clear filters, when the category matches nothing in the month', () => {
    const html = view({ categoryId: shopping.id, accountId: wise.id });
    expect(html).toContain('<strong>No records match these filters</strong>');
    expect(html).toContain('Clear filters');
  });

  it('ignores a category in the address that is not in the list: it hides nothing', () => {
    const html = view({ categoryId: id(999) });
    expect(html).toContain('<option value="" selected="">All categories</option>');
    expect(html).toContain('4 records.');
    expect(html).not.toContain('No records match');
  });

  it('lists archived categories after the active ones, under Archived, with no group when none is', () => {
    const old = { ...shopping, archived: true };
    const html = view({ data: { records, accounts, categories: [food, groceries, old, salary] } });
    const select = html.slice(html.indexOf('>Category<select'));
    const options = select.slice(0, select.indexOf('</select>'));
    expect(options).toMatch(new RegExp(`</option><optgroup label="Archived"><option value="${old.id}">Shopping</option></optgroup>$`));
    expect(options.indexOf('Salary')).toBeLessThan(options.indexOf('<optgroup'));
    // Nothing is archived in the default data, so there is no group.
    const plain = view();
    expect(plain.slice(plain.indexOf('>Category<select'), plain.indexOf('Search'))).not.toContain('<optgroup');
  });

  it('groups the records by day, the latest first, each day with its own in and out', () => {
    const html = list(view());
    const days = [...html.matchAll(/<h2 class="h2">([^<]*)<\/h2><span class="t2 tnum">([^<]*)<\/span>/g)].map((m) => [m[1], m[2]]);
    expect(days).toEqual([
      [expect.stringMatching(/^Wednesday,? 25 November$/), 'In €3,280.00'],
      [expect.stringMatching(/^Tuesday,? 24 November$/), 'Out €14.30'], // the expense less the refund
      [expect.stringMatching(/^Sunday,? 22 November$/), ''],
    ]);
  });

  it('shows Out with its minus sign for a day with only a refund', () => {
    const html = view({ data: { records: [refund], accounts, categories } });
    expect(html).toContain('Out −€19.95');
    expect(html).toContain('1 record. In €0.00, out −€19.95.');
  });

  it('draws each record as a link to its own address, keeping the month and filters', () => {
    const html = list(view({ rowSearch: '?month=2026-11&kind=expense' }));
    expect(html).toContain(`href="/records/${albert.id}?month=2026-11&amp;kind=expense"`);
    expect(html.match(/class="row record-row"/g)).toHaveLength(4);
  });

  it('shows a record’s title, category, account and signed amount', () => {
    const html = list(view());
    expect(html).toMatch(/class="clip record-title">Albert Heijn<\/span><span class="clip t2">Food › Groceries<\/span><span class="clip t2">ING Checking<\/span><span class="tnum right record-amount-text">−€34.25</);
    expect(html).toMatch(/Salary, Brinkhof BV<\/span><span class="clip t2">Salary<\/span>[^]*?\+€3,280.00</);
    // A refund with no description is titled by its category, and arrives as money in.
    expect(html).toMatch(/record-title">Shopping<\/span><span class="clip t2">Shopping<\/span>[^]*?\+€19.95</);
  });

  it('shows a transfer with both accounts, the word Transfer and no sign', () => {
    const html = list(view());
    expect(html).toMatch(/swatch category-swatch record-transfer"[^>]*><\/span><span class="clip record-title">Transfer to Wise USD<\/span><span class="clip t2">Transfer<\/span><span class="clip t2">ING Checking → Wise USD<\/span><span class="tnum right record-amount-text">€500.00</);
  });

  it('shows a transfer from the side of the account filtered on, in that account’s currency', () => {
    const into = list(view({ accountId: wise.id, locale: 'en-US' }));
    expect(into).toContain('Transfer from ING Checking');
    expect(into).toContain('+$538.20');
    expect(into.match(/class="row record-row"/g)).toHaveLength(1);
    const out = list(view({ accountId: ing.id }));
    expect(out).toContain('Transfer to Wise USD');
    expect(out).toContain('−€500.00');
  });

  it('puts a swatch beside a word on every row, and hides the swatch itself from a screen reader', () => {
    const html = list(view());
    const rows = html.split('class="row record-row"').slice(1);
    expect(rows).toHaveLength(4);
    for (const row of rows) {
      expect(row).toMatch(/<span class="swatch category-swatch category-(orange|income|green)|record-transfer" aria-hidden="true"/);
      expect(row).toMatch(/<span class="clip t2">(Food › Groceries|Salary|Shopping|Transfer)<\/span>/);
    }
    expect(html).toContain('category-orange');
    expect(html).toContain('category-income');
    expect(html).toContain('category-green');
  });

  it('marks the selected row, and by default the first one shown', () => {
    const byDefault = list(view());
    expect(byDefault.match(/aria-current="true"/g)).toHaveLength(1);
    expect(byDefault).toMatch(new RegExp(`aria-current="true"[^>]*href="/records/${salaryRecord.id}|href="/records/${salaryRecord.id}[^>]*aria-current="true"`));
    const chosen = list(view({ selectedId: albert.id }));
    expect(chosen.match(/aria-current="true"/g)).toHaveLength(1);
    expect(chosen).toMatch(new RegExp(`href="/records/${albert.id}[^>]*aria-current="true"|aria-current="true"[^>]*href="/records/${albert.id}`));
  });

  it('filters the list by kind, by account and by search, and the summary follows', () => {
    expect(list(view({ kind: 'income' })).match(/class="row record-row"/g)).toHaveLength(1);
    expect(view({ kind: 'income' })).toContain('1 record. In €3,280.00, out €0.00.');
    expect(list(view({ search: 'ALBERT' })).match(/class="row record-row"/g)).toHaveLength(1);
    expect(list(view({ search: 'wise' }))).toContain('Transfer to Wise USD');
  });

  it('says so, with Clear filters, when records exist and none match', () => {
    const html = view({ search: 'nothing like this' });
    expect(html).toContain('<strong>No records match these filters</strong>');
    expect(html).toMatch(/<button type="button" class="btn">Clear filters<\/button>/);
    // The summary has nothing to count.
    expect(html).toContain('>No records</p>');
  });

  it('says there are no records in the month, with an Add record link that opens the form', () => {
    const html = view({ data: { records: [], accounts, categories } });
    expect(html).toContain('No records in November 2026.');
    // A link that is only a query string stays on the page it is on.
    expect(html).toMatch(/href="\/records\?month=2026-11&amp;record=new"[^>]*>Add record<\/a>/);
    expect(html).not.toContain('Selected record');
    expect(html).not.toContain('Clear filters');
    // The month buttons stay, to move on to a month that has some.
    expect(html).toContain('aria-label="Next month"');
  });

  it('shows a loading line while the records, accounts or categories load, with the month buttons', () => {
    const html = view({ status: 'loading', data: undefined });
    expect(html).toContain('<p role="status" class="t2">Loading your records…</p>');
    expect(html).toContain('aria-label="Previous month"');
    expect(html).not.toContain('Record list');
    expect(html).not.toContain('<select');
  });

  it('shows the page’s load error with Retry, inside the page, after a failure', () => {
    const html = view({ status: 'error', data: undefined });
    expect(html).toContain('role="alert"');
    expect(html).toContain('Cannot load your records');
    expect(html).toMatch(/<button type="button" class="btn">Retry<\/button>/);
    expect(html).toContain('>Records</h1>');
    expect(view({ status: 'error', fetching: true, data: undefined })).toMatch(/disabled="">Trying again…/);
  });

  it('shows what it has when a refresh fails: loaded data wins', () => {
    expect(view({ status: 'ready' })).not.toContain('Cannot load');
  });
});

describe('RecordsView: the selected record', () => {
  it('shows its kind, title, amount and facts, and Edit opening its form', () => {
    const html = aside(view({ selectedId: albert.id }));
    expect(html).toContain('aria-label="Selected record"');
    expect(html).toContain('<span class="t3">Expense</span>');
    expect(html).toMatch(/<h2 class="h2 record-details-title" tabindex="-1">Albert Heijn<\/h2>/i);
    expect(html).toContain('record-details-amount tnum">−€34.25</span>');
    expect(html).toMatch(/<dt class="t2">Date<\/dt><dd[^>]*>Tuesday,? 24 November 2026<\/dd>/);
    expect(html).toMatch(/<dt class="t2">Account<\/dt><dd[^>]*>ING Checking<\/dd>/);
    expect(html).toMatch(/<dt class="t2">Category<\/dt><dd[^>]*><span class="swatch category-swatch category-orange" aria-hidden="true"><\/span>Food › Groceries<\/dd>/);
    expect(html).toContain(`href="/records?month=2026-11&amp;record=${albert.id}"`);
    expect(html).toMatch(/<a class="btn"[^>]*>Edit<\/a>/);
  });

  it('shows the first record when the address names none', () => {
    expect(aside(view())).toContain('Salary, Brinkhof BV');
  });

  it('shows a transfer between currencies with what arrived and the person’s rate', () => {
    const html = aside(view({ selectedId: transfer.id, locale: 'en-US' }));
    expect(html).toContain('<span class="t3">Transfer</span>');
    expect(html).toContain('Transfer to Wise USD');
    expect(html).toContain('record-details-amount tnum">€500.00</span>');
    for (const [label, value] of [['From', 'ING Checking'], ['To', 'Wise USD'], ['Received', '$538.20'], ['Your rate', '1 EUR = 1.0764 USD']]) {
      expect(html, label).toContain(`<dt class="t2">${label}</dt><dd class="tnum record-fact-value">${value}</dd>`);
    }
    expect(html).not.toContain('Category');
  });

  it('keeps a record selected when the filters or the search hide its row, so typing never changes the address', () => {
    const html = view({ selectedId: albert.id, search: 'salary' });
    expect(list(html)).not.toContain('Albert Heijn');
    expect(list(html)).not.toContain('aria-current');
    expect(aside(html)).toContain('Albert Heijn');
    expect(aside(view({ selectedId: albert.id, kind: 'income' }))).toContain('Albert Heijn');
  });

  it('shows a record from another month once it is read by itself', () => {
    const old = record(9, { date: '2026-09-03', description: 'Old record' });
    const html = aside(view({ selectedId: old.id, outside: { status: 'ready', record: old } }));
    expect(html).toContain('Old record');
  });

  it('says it is loading a record that is not among the month’s, and shows Retry when that fails', () => {
    const loading = aside(view({ selectedId: id(9999), outside: { status: 'loading' } }));
    expect(loading).toContain('Loading this record…');
    expect(loading).not.toContain('Edit');
    const failed = aside(view({ selectedId: id(9999), outside: { status: 'error' } }));
    expect(failed).toContain('Cannot load this record');
    expect(failed).toMatch(/>Retry<\/button>/);
  });

  it('has no inline style, which the Content-Security-Policy refuses', () => {
    for (const html of [
      view(),
      view({ selectedId: transfer.id }),
      view({ status: 'loading', data: undefined }),
      view({ status: 'error', data: undefined }),
      view({ data: { records: [], accounts, categories } }),
      view({ search: 'nothing like this' }),
    ]) {
      expect(html).not.toMatch(/style=/);
    }
  });
});
