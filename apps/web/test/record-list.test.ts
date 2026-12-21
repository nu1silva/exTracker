import { describe, expect, it } from 'vitest';
import type { Account, Category, MoneyRecord } from '@extracker/shared';
import {
  categoryFilterOptions,
  changeRecordsAddress,
  dayTotalText,
  filterRecords,
  formatRecordAmount,
  groupByDay,
  inAndOut,
  latestRecordsRange,
  readRecordsAddress,
  recordAccountText,
  recordAmount,
  recordCategoryText,
  recordFacts,
  recordLookups,
  recordSwatchClass,
  recordTitle,
  recordsListTarget,
  summaryText,
} from '../src/record-list.ts';

const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
function account(n: number, name: string, currency: string): Account {
  return { id: id(n), name, institution: null, type: 'checking', currency, openingBalanceMinor: 0, openingDate: '2026-01-01', balanceMinor: 0, archived: false };
}
const ing = account(1, 'ING Checking', 'EUR');
const cash = account(2, 'Cash', 'EUR');
const wise = account(3, 'Wise USD', 'USD');
const yen = account(4, 'Tokyo JPY', 'JPY');

const food: Category = { id: id(101), parentId: null, name: 'Food', kind: 'expense', color: 'orange', archived: false };
const groceries: Category = { id: id(102), parentId: food.id, name: 'Groceries', kind: 'expense', color: null, archived: false };
const bill: Category = { id: id(103), parentId: null, name: 'Credit card bill', kind: 'expense', color: 'slate', archived: false };
const salary: Category = { id: id(104), parentId: null, name: 'Salary', kind: 'income', color: null, archived: false };
const lookups = recordLookups([ing, cash, wise, yen], [food, groceries, bill, salary]);

let next = 0;
function rec(overrides: Partial<MoneyRecord>): MoneyRecord {
  next += 1;
  return {
    id: id(1000 + next),
    kind: 'expense',
    date: '2026-11-24',
    description: null,
    accountId: ing.id,
    amountMinor: 3425,
    categoryId: groceries.id,
    toAccountId: null,
    toAmountMinor: null,
    ...overrides,
  };
}
const expense = rec({ description: 'Albert Heijn' });
const income = rec({ kind: 'income', categoryId: salary.id, amountMinor: 328000, description: 'Salary, Brinkhof BV', date: '2026-11-25' });
const refund = rec({ kind: 'refund', categoryId: groceries.id, amountMinor: 1995, description: null });
const sameTransfer = rec({ kind: 'transfer', categoryId: null, accountId: ing.id, toAccountId: cash.id, amountMinor: 40000, toAmountMinor: 40000 });
const crossTransfer = rec({
  kind: 'transfer',
  categoryId: null,
  accountId: ing.id,
  toAccountId: wise.id,
  amountMinor: 50000,
  toAmountMinor: 53820,
  date: '2026-11-22',
});

describe('recordCategoryText and recordSwatchClass', () => {
  it('writes a subcategory with its parent, and a category alone', () => {
    expect(recordCategoryText(expense, lookups)).toBe('Food › Groceries');
    expect(recordCategoryText(rec({ categoryId: bill.id }), lookups)).toBe('Credit card bill');
    expect(recordCategoryText(income, lookups)).toBe('Salary');
  });

  it('says Transfer for a transfer, and Unknown category when the category is not in the list', () => {
    expect(recordCategoryText(sameTransfer, lookups)).toBe('Transfer');
    expect(recordCategoryText(rec({ categoryId: id(999) }), lookups)).toBe('Unknown category');
  });

  it('colors a subcategory as its parent, income as income, and a transfer as a transfer', () => {
    expect(recordSwatchClass(expense, lookups)).toBe('category-orange');
    expect(recordSwatchClass(rec({ categoryId: food.id }), lookups)).toBe('category-orange');
    expect(recordSwatchClass(rec({ categoryId: bill.id }), lookups)).toBe('category-slate');
    expect(recordSwatchClass(income, lookups)).toBe('category-income');
    expect(recordSwatchClass(sameTransfer, lookups)).toBe('record-transfer');
    expect(recordSwatchClass(rec({ categoryId: id(999) }), lookups)).toBe('record-transfer');
  });
});

describe('recordTitle', () => {
  it('is the description when there is one', () => {
    expect(recordTitle(expense, lookups)).toBe('Albert Heijn');
    expect(recordTitle({ ...sameTransfer, description: 'Pocket money' }, lookups)).toBe('Pocket money');
  });

  it('is the category when there is no description', () => {
    expect(recordTitle(rec({}), lookups)).toBe('Food › Groceries');
    expect(recordTitle(refund, lookups)).toBe('Food › Groceries');
  });

  it('names the other account for a transfer, from the side of the account looked at', () => {
    expect(recordTitle(crossTransfer, lookups)).toBe('Transfer to Wise USD');
    expect(recordTitle(crossTransfer, lookups, ing.id)).toBe('Transfer to Wise USD');
    expect(recordTitle(crossTransfer, lookups, wise.id)).toBe('Transfer from ING Checking');
  });

  it('does not fail for an account that is not in the list', () => {
    expect(recordTitle({ ...crossTransfer, toAccountId: id(999) }, lookups)).toBe('Transfer to Unknown account');
    expect(recordTitle({ ...crossTransfer, accountId: id(999) }, lookups, wise.id)).toBe('Transfer from Unknown account');
  });
});

describe('recordAccountText', () => {
  it('is the account, and for a transfer both with an arrow', () => {
    expect(recordAccountText(expense, lookups)).toBe('ING Checking');
    expect(recordAccountText(crossTransfer, lookups)).toBe('ING Checking → Wise USD');
    expect(recordAccountText({ ...expense, accountId: id(999) }, lookups)).toBe('Unknown account');
  });
});

describe('recordAmount and formatRecordAmount', () => {
  const text = (record: MoneyRecord, accountId?: string, locale = 'en-IE') =>
    formatRecordAmount(recordAmount(record, lookups, accountId), locale);

  it('signs an expense as out and an income and a refund as in (D5)', () => {
    expect(text(expense)).toBe('−€34.25');
    expect(text(income)).toBe('+€3,280.00');
    expect(text(refund)).toBe('+€19.95');
  });

  it('leaves a transfer between all accounts without a sign: it is neither in nor out', () => {
    expect(text(sameTransfer)).toBe('€400.00');
    expect(text(crossTransfer)).toBe('€500.00');
  });

  it('signs a transfer from the side of the account looked at, each in its own currency', () => {
    expect(text(crossTransfer, ing.id)).toBe('−€500.00');
    expect(text(crossTransfer, wise.id, 'en-US')).toBe('+$538.20');
    expect(text(sameTransfer, cash.id)).toBe('+€400.00');
    expect(text(sameTransfer, ing.id)).toBe('−€400.00');
  });

  it('is the amount in the currency’s own decimals', () => {
    expect(text(rec({ accountId: yen.id, amountMinor: 1500 }), undefined, 'en-US')).toBe('−¥1,500');
  });

  it('is a dash when the account is not known', () => {
    expect(text({ ...expense, accountId: id(999) })).toBe('—');
    expect(text({ ...crossTransfer, toAccountId: id(999) }, id(999))).toBe('—');
    expect(text({ ...crossTransfer, accountId: id(999) })).toBe('—');
  });
});

describe('filterRecords', () => {
  const all = [expense, income, refund, sameTransfer, crossTransfer];
  const run = (filters: Parameters<typeof filterRecords>[1]) => filterRecords(all, filters, lookups, 'en-IE');

  it('keeps everything without filters, in the order given', () => {
    expect(run({})).toEqual(all);
  });

  it('filters by kind', () => {
    expect(run({ kind: 'transfer' })).toEqual([sameTransfer, crossTransfer]);
    expect(run({ kind: 'refund' })).toEqual([refund]);
  });

  it('matches an account on both sides of a transfer', () => {
    expect(run({ accountId: wise.id })).toEqual([crossTransfer]);
    expect(run({ accountId: cash.id })).toEqual([sameTransfer]);
    expect(run({ accountId: ing.id })).toEqual(all);
    expect(run({ accountId: yen.id })).toEqual([]);
  });

  it('filters by category: a category holds its subcategories’ records, a subcategory only its own', () => {
    const direct = rec({ categoryId: food.id, description: 'Market' });
    const withDirect = [...all, direct];
    const runWith = (filters: Parameters<typeof filterRecords>[1]) => filterRecords(withDirect, filters, lookups, 'en-IE');
    expect(runWith({ categoryId: food.id })).toEqual([expense, refund, direct]);
    expect(runWith({ categoryId: groceries.id })).toEqual([expense, refund]);
    expect(runWith({ categoryId: salary.id })).toEqual([income]);
    expect(runWith({ categoryId: bill.id })).toEqual([]);
  });

  it('never matches a transfer, which has no category, or a category that is not in the list', () => {
    expect(run({ categoryId: food.id })).not.toContain(sameTransfer);
    expect(run({ categoryId: id(999) })).toEqual([]);
  });

  it('searches the title, the category and the account names, ignoring case', () => {
    expect(run({ search: 'ALBERT' })).toEqual([expense]);
    expect(run({ search: 'groceries' })).toEqual([expense, refund]);
    expect(run({ search: 'food ›' })).toEqual([expense, refund]);
    expect(run({ search: 'brinkhof' })).toEqual([income]);
    expect(run({ search: 'wise' })).toEqual([crossTransfer]);
    expect(run({ search: 'cash' })).toEqual([sameTransfer]);
    expect(run({ search: 'ing checking' })).toEqual(all);
    expect(run({ search: 'transfer' })).toEqual([sameTransfer, crossTransfer]);
  });

  it('ignores spaces around the search, and an empty one', () => {
    expect(run({ search: '  albert  ' })).toEqual([expense]);
    expect(run({ search: '   ' })).toEqual(all);
    expect(run({ search: 'nothing like this' })).toEqual([]);
  });

  it('combines the filters', () => {
    expect(run({ accountId: ing.id, kind: 'transfer', search: 'wise' })).toEqual([crossTransfer]);
    expect(run({ accountId: cash.id, kind: 'expense' })).toEqual([]);
    expect(run({ categoryId: food.id, kind: 'refund' })).toEqual([refund]);
    expect(run({ categoryId: food.id, accountId: wise.id })).toEqual([]);
    expect(run({ categoryId: food.id, search: 'albert' })).toEqual([expense]);
  });

  it('searches in the person’s language: an upper-case dotted İ is not a plain i in Turkish', () => {
    const turkish = rec({ description: 'İstanbul' });
    expect(filterRecords([turkish], { search: 'istanbul' }, lookups, 'tr-TR')).toEqual([turkish]);
  });

  it('does not change the list it was given', () => {
    const before = [...all];
    run({ kind: 'income' });
    expect(all).toEqual(before);
  });
});

describe('categoryFilterOptions', () => {
  it('lists every category followed by its subcategories, expense then income, by name', () => {
    expect(categoryFilterOptions([salary, groceries, food, bill], 'en-IE')).toEqual({
      active: [
        { id: bill.id, label: 'Credit card bill' },
        { id: food.id, label: 'Food' },
        { id: groceries.id, label: 'Food › Groceries' },
        { id: salary.id, label: 'Salary' },
      ],
      archived: [],
    });
  });

  it('writes a subcategory with its parent, so "Other" under two parents is two choices', () => {
    const other = (n: number, parent: Category): Category => ({ ...groceries, id: id(n), parentId: parent.id, name: 'Other' });
    const options = categoryFilterOptions([food, bill, other(201, food), other(202, bill)], 'en-IE').active;
    expect(options.map((option) => option.label)).toEqual(['Credit card bill', 'Credit card bill › Other', 'Food', 'Food › Other']);
  });

  it('puts what is archived in effect apart: an archived category with its subcategories, and an archived subcategory', () => {
    const oldFood = { ...food, archived: true };
    expect(categoryFilterOptions([oldFood, groceries, bill], 'en-IE')).toEqual({
      active: [{ id: bill.id, label: 'Credit card bill' }],
      archived: [
        { id: food.id, label: 'Food' },
        { id: groceries.id, label: 'Food › Groceries' },
      ],
    });
    const oldGroceries = { ...groceries, archived: true };
    expect(categoryFilterOptions([food, oldGroceries], 'en-IE')).toEqual({
      active: [{ id: food.id, label: 'Food' }],
      archived: [{ id: groceries.id, label: 'Food › Groceries' }],
    });
  });

  it('sorts in the person’s language, and has nothing for no categories', () => {
    const a = { ...bill, id: id(301), name: 'Ångström' };
    const z = { ...bill, id: id(302), name: 'Zebra' };
    expect(categoryFilterOptions([z, a], 'sv-SE').active.map((option) => option.label)).toEqual(['Zebra', 'Ångström']);
    expect(categoryFilterOptions([], 'en-IE')).toEqual({ active: [], archived: [] });
  });
});

describe('groupByDay', () => {
  it('makes one group per day, the latest first, keeping the order within a day', () => {
    const a = rec({ date: '2026-11-22' });
    const b = rec({ date: '2026-11-25' });
    const c = rec({ date: '2026-11-22' });
    const d = rec({ date: '2026-11-24' });
    expect(groupByDay([a, b, c, d])).toEqual([
      { date: '2026-11-25', records: [b] },
      { date: '2026-11-24', records: [d] },
      { date: '2026-11-22', records: [a, c] },
    ]);
  });

  it('is empty for no records', () => {
    expect(groupByDay([])).toEqual([]);
  });
});

describe('inAndOut', () => {
  it('adds in and out per currency, with refunds lowering out and transfers left out', () => {
    const records = [expense, income, refund, sameTransfer, crossTransfer, rec({ accountId: wise.id, amountMinor: 1200 })];
    expect(inAndOut(records, lookups)).toEqual([
      { currency: 'EUR', inMinor: 328000, outMinor: 3425 - 1995 },
      { currency: 'USD', inMinor: 0, outMinor: 1200 },
    ]);
  });

  it('is negative out for a day of only a refund', () => {
    expect(inAndOut([refund], lookups)).toEqual([{ currency: 'EUR', inMinor: 0, outMinor: -1995 }]);
  });

  it('has nothing for transfers alone, or for no records', () => {
    expect(inAndOut([sameTransfer, crossTransfer], lookups)).toEqual([]);
    expect(inAndOut([], lookups)).toEqual([]);
  });

  it('leaves out a record whose account is not known: there is no currency to add it to', () => {
    expect(inAndOut([{ ...expense, accountId: id(999) }], lookups)).toEqual([]);
  });

  it('lists the currencies by code', () => {
    const totals = inAndOut([rec({ accountId: yen.id }), rec({ accountId: wise.id }), rec({})], lookups);
    expect(totals.map((total) => total.currency)).toEqual(['EUR', 'JPY', 'USD']);
  });
});

describe('summaryText', () => {
  const totals = (records: MoneyRecord[]) => inAndOut(records, lookups);

  it('counts the records and gives in and out', () => {
    const records = [expense, income, sameTransfer];
    expect(summaryText(3, totals(records), 'en-IE')).toBe('3 records. In €3,280.00, out €34.25. Transfers are not counted.');
    expect(summaryText(1, totals([expense]), 'en-IE')).toBe('1 record. In €0.00, out €34.25. Transfers are not counted.');
  });

  it('joins several currencies, each total on its own', () => {
    const records = [income, rec({ kind: 'income', categoryId: salary.id, accountId: wise.id, amountMinor: 5000 }), expense, rec({ accountId: wise.id, amountMinor: 1200 })];
    expect(summaryText(4, totals(records), 'en-US')).toBe('4 records. In €3,280.00 and $50.00, out €34.25 and $12.00. Transfers are not counted.');
  });

  it('shows the currency that has an amount, not zeros for the others', () => {
    const records = [expense, rec({ kind: 'income', categoryId: salary.id, accountId: wise.id, amountMinor: 5000 })];
    expect(summaryText(2, totals(records), 'en-US')).toBe('2 records. In $50.00, out €34.25. Transfers are not counted.');
  });

  it('gives a negative out, with its minus sign, when refunds are larger', () => {
    expect(summaryText(1, totals([refund]), 'en-IE')).toBe('1 record. In €0.00, out −€19.95. Transfers are not counted.');
  });

  it('has no totals for transfers alone, and says so for none', () => {
    expect(summaryText(2, totals([sameTransfer, crossTransfer]), 'en-IE')).toBe('2 records. Transfers are not counted.');
    expect(summaryText(0, [], 'en-IE')).toBe('No records');
  });
});

describe('dayTotalText', () => {
  const totals = (records: MoneyRecord[]) => inAndOut(records, lookups);

  it('gives what is not zero', () => {
    expect(dayTotalText(totals([income, expense]), 'en-IE')).toBe('In €3,280.00, Out €34.25');
    expect(dayTotalText(totals([income]), 'en-IE')).toBe('In €3,280.00');
    expect(dayTotalText(totals([expense]), 'en-IE')).toBe('Out €34.25');
  });

  it('is Out with a minus sign for a day with only a refund', () => {
    expect(dayTotalText(totals([refund]), 'en-IE')).toBe('Out −€19.95');
  });

  it('is empty for a day of transfers', () => {
    expect(dayTotalText(totals([sameTransfer]), 'en-IE')).toBe('');
  });
});

describe('recordFacts', () => {
  it('gives the date, the account and the category of an expense, the category with its swatch', () => {
    expect(recordFacts(expense, lookups, 'en-US')).toEqual([
      { label: 'Date', value: 'Tuesday, November 24, 2026' },
      { label: 'Account', value: 'ING Checking' },
      { label: 'Category', value: 'Food › Groceries', swatchClass: 'category-orange' },
    ]);
  });

  it('gives From and To for a transfer in one currency, and nothing about a rate', () => {
    expect(recordFacts(sameTransfer, lookups, 'en-US').map((fact) => fact.label)).toEqual(['Date', 'From', 'To']);
  });

  it('adds what arrived and the person’s own rate between currencies', () => {
    const facts = recordFacts(crossTransfer, lookups, 'en-US');
    expect(facts.map((fact) => [fact.label, fact.value])).toEqual([
      ['Date', 'Sunday, November 22, 2026'],
      ['From', 'ING Checking'],
      ['To', 'Wise USD'],
      ['Received', '$538.20'],
      ['Your rate', '1 EUR = 1.0764 USD'],
    ]);
  });

  it('names an account that is not known rather than failing', () => {
    const facts = recordFacts({ ...crossTransfer, toAccountId: id(999) }, lookups, 'en-US');
    expect(facts.find((fact) => fact.label === 'To')?.value).toBe('Unknown account');
    expect(facts.some((fact) => fact.label === 'Received')).toBe(false);
  });
});

describe('the Records address', () => {
  const today = '2026-11-25';

  it('reads the month and the filters', () => {
    expect(readRecordsAddress(new URLSearchParams(`month=2026-10&account=${ing.id}&category=${food.id}&kind=refund`), today)).toEqual({
      month: '2026-10',
      accountId: ing.id,
      categoryId: food.id,
      kind: 'refund',
    });
  });

  it('is the current month, all accounts, all categories and all kinds without them', () => {
    expect(readRecordsAddress(new URLSearchParams(''), today)).toEqual({
      month: '2026-11',
      accountId: undefined,
      categoryId: undefined,
      kind: undefined,
    });
  });

  it('ignores a malformed month and an unknown kind, and an empty account', () => {
    for (const month of ['2026-13', 'november', '2026-1', '2026-10-05', '']) {
      expect(readRecordsAddress(new URLSearchParams({ month }), today).month, month).toBe('2026-11');
    }
    expect(readRecordsAddress(new URLSearchParams('kind=adjustment&account=&category='), today)).toMatchObject({
      kind: undefined,
      accountId: undefined,
      categoryId: undefined,
    });
  });

  it('changes what is named, removes what is null, and keeps the rest, the drawer’s parameters too', () => {
    const params = new URLSearchParams(`month=2026-10&account=${ing.id}&kind=refund&record=new&record-kind=transfer`);
    expect(changeRecordsAddress(params, { month: '2026-09' }).toString()).toBe(
      `month=2026-09&account=${ing.id}&kind=refund&record=new&record-kind=transfer`,
    );
    expect(changeRecordsAddress(params, { accountId: null, kind: null }).toString()).toBe(
      'month=2026-10&record=new&record-kind=transfer',
    );
    expect(changeRecordsAddress(params, { kind: 'income' }).get('kind')).toBe('income');
    expect(changeRecordsAddress(params, { categoryId: food.id }).get('category')).toBe(food.id);
    expect(changeRecordsAddress(new URLSearchParams(`month=2026-10&category=${food.id}`), { categoryId: null }).toString()).toBe(
      'month=2026-10',
    );
    expect(changeRecordsAddress(new URLSearchParams(''), { month: '2026-11' }).toString()).toBe('month=2026-11');
    // The address it was given is left as it was.
    expect(params.get('month')).toBe('2026-10');
  });
});

describe('recordsListTarget', () => {
  const open = new URLSearchParams(`month=2026-10&account=${ing.id}&kind=refund&record=${id(7)}&record-kind=income`);

  it('is the list: no record in the path, the filters kept and the drawer’s parameters dropped', () => {
    expect(recordsListTarget(open)).toEqual({ pathname: '/records', search: `?month=2026-10&account=${ing.id}&kind=refund` });
  });

  it('moves to another month with the filters kept: a record belongs to one month, so none stays selected', () => {
    expect(recordsListTarget(open, { month: '2026-09' })).toEqual({
      pathname: '/records',
      search: `?month=2026-09&account=${ing.id}&kind=refund`,
    });
  });

  it('is a bare path when nothing is left to keep', () => {
    expect(recordsListTarget(new URLSearchParams('record=new'))).toEqual({ pathname: '/records', search: '' });
    expect(recordsListTarget(new URLSearchParams(''))).toEqual({ pathname: '/records', search: '' });
  });

  it('does not change the address it was given', () => {
    recordsListTarget(open, { month: '2026-01', kind: null });
    expect(open.get('month')).toBe('2026-10');
    expect(open.get('record')).toBe(id(7));
  });
});

describe('latestRecordsRange', () => {
  it('is today and the 29 days before it: 30 days, none ahead of today', () => {
    expect(latestRecordsRange('2026-11-30')).toEqual({ from: '2026-11-01', to: '2026-11-30' });
    expect(latestRecordsRange('2026-12-15')).toEqual({ from: '2026-11-16', to: '2026-12-15' });
  });

  it('is not the month: the first of a month still looks back', () => {
    expect(latestRecordsRange('2026-12-01')).toEqual({ from: '2026-11-02', to: '2026-12-01' });
    expect(latestRecordsRange('2027-01-01')).toEqual({ from: '2026-12-03', to: '2027-01-01' });
    // February has 28 days in 2027 and 29 in 2028.
    expect(latestRecordsRange('2027-03-01')).toEqual({ from: '2027-01-31', to: '2027-03-01' });
    expect(latestRecordsRange('2028-03-01')).toEqual({ from: '2028-02-01', to: '2028-03-01' });
  });
});
