import { describe, expect, it } from 'vitest';
import type { Account, BalanceAt, Category, CategoryTotal } from '@extracker/shared';
import type { AnalyticsAddress } from '../src/analytics-address.ts';
import {
  OWN_RECORDS_NAME,
  analyticsPeriod,
  axisPercent,
  axisSteps,
  balancePointLabel,
  balanceSeries,
  categorySpending,
  changeCustomRange,
  changeText,
  comparisonRange,
  currenciesOf,
  customMonthChoices,
  defaultCurrency,
  lineGeometry,
  monthlyFlows,
  scopeAccountIds,
  scopeChoices,
  scopeOf,
  selectedMonth,
  totalsInScope,
  whereItWent,
} from '../src/analytics-figures.ts';

const LOCALE = 'en-IE';
const TODAY = '2026-12-17';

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
const savings = account(2, 'Savings', 'EUR', { openingDate: '2025-06-15' });
const wise = account(3, 'Wise USD', 'USD');
const closed = account(4, 'Closed card', 'EUR', { archived: true });
const accounts = [ing, savings, wise, closed];

const address = (overrides: Partial<AnalyticsAddress> = {}): AnalyticsAddress => ({
  period: '12m',
  from: undefined,
  to: undefined,
  month: undefined,
  accountId: undefined,
  currency: undefined,
  ...overrides,
});

function category(n: number, name: string, extra: Partial<Category> = {}): Category {
  return { id: id(100 + n), parentId: null, name, kind: 'expense', color: null, archived: false, ...extra };
}
const food = category(1, 'Food', { color: 'orange' });
const groceries = category(2, 'Groceries', { parentId: food.id });
const eatingOut = category(3, 'Eating out', { parentId: food.id });
const transport = category(4, 'Transport', { color: 'amber' });
const hobby = category(5, 'Old hobby', { color: 'pink', archived: true });
const salary = category(6, 'Salary', { kind: 'income' });
const categories = [food, groceries, eatingOut, transport, hobby, salary];

function total(month: string, c: Category, amountMinor: number, accountId = ing.id, currency = 'EUR'): CategoryTotal {
  return { month, accountId, currency, categoryKind: c.kind, categoryId: c.id, amountMinor };
}

describe('the scope: one currency or one account (D2)', () => {
  it('lists the currencies, the base one first, then the accounts by name, archived ones apart', () => {
    expect(scopeChoices(accounts, 'EUR', LOCALE)).toEqual({
      currencies: [
        { value: 'currency:EUR', label: 'All accounts in EUR' },
        { value: 'currency:USD', label: 'All accounts in USD' },
      ],
      accounts: [
        { value: `account:${ing.id}`, label: 'ING Checking' },
        { value: `account:${savings.id}`, label: 'Savings' },
        { value: `account:${wise.id}`, label: 'Wise USD' },
      ],
      archived: [{ value: `account:${closed.id}`, label: 'Closed card' }],
    });
  });

  it('puts a base currency that no account uses nowhere, and says "All accounts" for one currency', () => {
    expect(currenciesOf([wise, ing], 'GBP')).toEqual(['EUR', 'USD']);
    expect(currenciesOf([wise, ing], 'USD')).toEqual(['USD', 'EUR']);
    expect(scopeChoices([ing, savings], 'EUR', LOCALE).currencies).toEqual([{ value: 'currency:EUR', label: 'All accounts' }]);
  });

  it('shows an account when the address names one, with its currency', () => {
    expect(scopeOf(address({ accountId: wise.id }), accounts, 'EUR')).toEqual({
      currency: 'USD',
      accountId: wise.id,
      accountName: 'Wise USD',
      value: `account:${wise.id}`,
    });
  });

  it('shows a currency when it names one, else the base currency, else the first by code', () => {
    expect(scopeOf(address({ currency: 'USD' }), accounts, 'EUR')?.value).toBe('currency:USD');
    expect(scopeOf(address(), accounts, 'EUR')?.value).toBe('currency:EUR');
    expect(scopeOf(address(), [wise], 'EUR')?.value).toBe('currency:USD');
    expect(scopeOf(address({ currency: 'JPY' }), accounts, 'EUR')?.value).toBe('currency:EUR');
  });

  it('falls back when the account is not there, and has nothing to show with no accounts', () => {
    expect(scopeOf(address({ accountId: id(999) }), accounts, 'EUR')?.value).toBe('currency:EUR');
    expect(scopeOf(address(), [], 'EUR')).toBeUndefined();
  });

  it('covers every account in the currency, archived ones too, or the one', () => {
    const all = scopeOf(address(), accounts, 'EUR')!;
    expect(scopeAccountIds(accounts, all)).toEqual(new Set([ing.id, savings.id, closed.id]));
    const one = scopeOf(address({ accountId: wise.id }), accounts, 'EUR')!;
    expect(scopeAccountIds(accounts, one)).toEqual(new Set([wise.id]));
  });

  it('keeps the rows on those accounts', () => {
    const rows = [total('2026-12', food, 100), total('2026-12', food, 50, wise.id, 'USD')];
    expect(totalsInScope(rows, new Set([wise.id]))).toEqual([rows[1]]);
  });
});

describe('analyticsPeriod (D3)', () => {
  it('is the last 12 months, ending today, with a balance date for each month end and today', () => {
    const period = analyticsPeriod(address(), TODAY, LOCALE);
    expect(period.kind).toBe('12m');
    expect(period.months).toHaveLength(12);
    expect(period.months[0]).toBe('2026-01');
    expect(period.months[11]).toBe('2026-12');
    expect(period.from).toBe('2026-01-01');
    expect(period.to).toBe(TODAY);
    expect(period.balanceDates).toHaveLength(13);
    expect(period.balanceDates[0]).toBe('2025-12-31');
    expect(period.balanceDates[1]).toBe('2026-01-31');
    expect(period.balanceDates[2]).toBe('2026-02-28');
    expect(period.balanceDates[11]).toBe('2026-11-30');
    expect(period.balanceDates[12]).toBe(TODAY);
    expect(period.totalLabel).toBe('Last 12 months');
  });

  it('reaches into the year before for the last 12 months', () => {
    const period = analyticsPeriod(address(), '2026-03-10', LOCALE);
    expect(period.months[0]).toBe('2025-04');
    expect(period.from).toBe('2025-04-01');
    expect(period.to).toBe('2026-03-10');
  });

  it('is this month alone, to today, with nothing to add up', () => {
    const period = analyticsPeriod(address({ period: 'month' }), TODAY, LOCALE);
    expect(period.months).toEqual(['2026-12']);
    expect(period.from).toBe('2026-12-01');
    expect(period.to).toBe(TODAY);
    expect(period.balanceDates).toEqual(['2026-11-30', TODAY]);
    expect(period.label).toBe('1 to 17 Dec 2026');
    expect(period.totalLabel).toBeUndefined();
  });

  it('is this year from January', () => {
    const period = analyticsPeriod(address({ period: 'year' }), '2026-03-10', LOCALE);
    expect(period.months).toEqual(['2026-01', '2026-02', '2026-03']);
    expect(period.totalLabel).toBe('This year');
    expect(period.balanceDates).toEqual(['2025-12-31', '2026-01-31', '2026-02-28', '2026-03-10']);
  });

  it('takes a custom range whose last month is over, to the end of that month', () => {
    const period = analyticsPeriod(address({ period: 'custom', from: '2026-02', to: '2026-04' }), TODAY, LOCALE);
    expect(period.kind).toBe('custom');
    expect(period.months).toEqual(['2026-02', '2026-03', '2026-04']);
    expect(period.from).toBe('2026-02-01');
    expect(period.to).toBe('2026-04-30');
    expect(period.balanceDates).toEqual(['2026-01-31', '2026-02-28', '2026-03-31', '2026-04-30']);
    expect(period.label).toBe('February 2026 to April 2026');
    expect(period.totalLabel).toBe('3 months');
  });

  it('takes one past month alone', () => {
    const period = analyticsPeriod(address({ period: 'custom', from: '2026-05', to: '2026-05' }), TODAY, LOCALE);
    expect(period.months).toEqual(['2026-05']);
    expect(period.label).toBe('May 2026');
    expect(period.to).toBe('2026-05-31');
  });

  it.each([
    ['one end missing', { from: '2026-02' }],
    ['backwards', { from: '2026-05', to: '2026-02' }],
    ['after this month', { from: '2026-05', to: '2027-01' }],
    ['more than 12 months', { from: '2025-11', to: '2026-12' }],
  ])('falls back to the last 12 months for a custom range that is %s', (_name, range) => {
    expect(analyticsPeriod(address({ period: 'custom', ...range }), TODAY, LOCALE).kind).toBe('12m');
  });

  it('takes exactly 12 months as a custom range', () => {
    expect(analyticsPeriod(address({ period: 'custom', from: '2025-12', to: '2026-11' }), TODAY, LOCALE).months).toHaveLength(12);
  });

  it('selects the month the address names when it is in the period, else the last', () => {
    const period = analyticsPeriod(address(), TODAY, LOCALE);
    expect(selectedMonth(period, { month: '2026-05' })).toBe('2026-05');
    expect(selectedMonth(period, { month: '2025-05' })).toBe('2026-12');
    expect(selectedMonth(period, { month: undefined })).toBe('2026-12');
  });
});

describe('custom ranges', () => {
  it('offers the months from the oldest opening date to this month', () => {
    const choices = customMonthChoices([ing, savings], '2026-12-17', LOCALE);
    expect(choices[0]).toEqual({ value: '2025-06', label: 'June 2025' });
    expect(choices[choices.length - 1]).toEqual({ value: '2026-12', label: 'December 2026' });
    expect(choices).toHaveLength(19);
  });

  it('offers this month alone with no accounts, and no more than 20 years back', () => {
    expect(customMonthChoices([], TODAY, LOCALE)).toEqual([{ value: '2026-12', label: 'December 2026' }]);
    const old = account(9, 'Old', 'EUR', { openingDate: '1990-01-01' });
    expect(customMonthChoices([old], TODAY, LOCALE)).toHaveLength(240);
  });

  it('moves the other end when the first would pass the last, or the range would be over 12 months', () => {
    const range = { from: '2026-03', to: '2026-06' };
    expect(changeCustomRange(range, { from: '2026-04' }, TODAY)).toEqual({ from: '2026-04', to: '2026-06' });
    expect(changeCustomRange(range, { from: '2026-08' }, TODAY)).toEqual({ from: '2026-08', to: '2026-08' });
    expect(changeCustomRange(range, { from: '2025-01' }, TODAY)).toEqual({ from: '2025-01', to: '2025-12' });
  });

  it('moves the other end when the last would pass the first, or the range would be over 12 months', () => {
    const range = { from: '2026-03', to: '2026-06' };
    expect(changeCustomRange(range, { to: '2026-09' }, TODAY)).toEqual({ from: '2026-03', to: '2026-09' });
    expect(changeCustomRange(range, { to: '2026-01' }, TODAY)).toEqual({ from: '2026-01', to: '2026-01' });
    expect(changeCustomRange({ from: '2026-01', to: '2026-02' }, { to: '2026-12' }, TODAY)).toEqual({ from: '2026-01', to: '2026-12' });
    expect(changeCustomRange({ from: '2026-01', to: '2026-02' }, { to: '2027-06' }, TODAY)).toEqual({ from: '2026-01', to: '2026-12' });
  });

  it('keeps both ends within this month', () => {
    expect(changeCustomRange({ from: '2026-03', to: '2026-06' }, { from: '2027-02' }, TODAY)).toEqual({ from: '2026-12', to: '2026-12' });
  });
});

describe('monthlyFlows (D7)', () => {
  const months = ['2026-10', '2026-11'];
  it('adds income and expenses for each month and all of them, and what was kept', () => {
    const flows = monthlyFlows(
      [
        total('2026-10', salary, 300000),
        total('2026-10', food, 40000),
        total('2026-10', transport, 10000),
        total('2026-11', salary, 300000),
        total('2026-11', food, 80000),
        total('2026-11', food, 5000, wise.id, 'USD'),
      ],
      months,
    );
    expect(flows.months).toEqual([
      { month: '2026-10', incomeMinor: 300000, expensesMinor: 50000, keptMinor: 250000 },
      { month: '2026-11', incomeMinor: 300000, expensesMinor: 85000, keptMinor: 215000 },
    ]);
    expect(flows).toMatchObject({ incomeMinor: 600000, expensesMinor: 135000, keptMinor: 465000 });
  });

  it('subtracts refunds, which the API sends as negative expense amounts, and goes below zero when more went out', () => {
    const flows = monthlyFlows([total('2026-10', food, -2000), total('2026-11', food, 90000), total('2026-11', salary, 50000)], months);
    expect(flows.months[0]).toMatchObject({ expensesMinor: -2000, keptMinor: 2000 });
    expect(flows.months[1]).toMatchObject({ expensesMinor: 90000, keptMinor: -40000 });
  });

  it('has a row of zeros for a month with no records, and ignores rows outside the months', () => {
    const flows = monthlyFlows([total('2026-08', food, 999)], months);
    expect(flows.months).toEqual([
      { month: '2026-10', incomeMinor: 0, expensesMinor: 0, keptMinor: 0 },
      { month: '2026-11', incomeMinor: 0, expensesMinor: 0, keptMinor: 0 },
    ]);
  });
});

describe('comparisonRange (D8)', () => {
  it('compares a month that is over with the whole month before it', () => {
    expect(comparisonRange('2026-11', TODAY, LOCALE)).toEqual({ from: '2026-10-01', to: '2026-10-31', label: 'October' });
  });

  it('compares this month, so far, with the same days of the month before', () => {
    expect(comparisonRange('2026-12', TODAY, LOCALE)).toEqual({ from: '2026-11-01', to: '2026-11-17', label: '1 to 17 Nov' });
  });

  it('stops at the end of a shorter month before', () => {
    expect(comparisonRange('2026-03', '2026-03-31', LOCALE)).toEqual({ from: '2026-02-01', to: '2026-02-28', label: '1 to 28 Feb' });
  });

  it('names the first day alone', () => {
    expect(comparisonRange('2026-12', '2026-12-01', LOCALE)).toEqual({ from: '2026-11-01', to: '2026-11-01', label: '1 Nov' });
  });

  it('crosses the year', () => {
    expect(comparisonRange('2026-01', '2026-01-20', LOCALE)).toMatchObject({ from: '2025-12-01', to: '2025-12-20' });
  });
});

describe('categorySpending (D8)', () => {
  const rows = [
    total('2026-12', groceries, 30000),
    total('2026-12', eatingOut, 10000),
    total('2026-12', food, 5000),
    total('2026-12', transport, 20000),
    total('2026-12', salary, 999999),
    total('2026-11', food, 77777),
  ];
  const previous = [total('2026-11', food, 25000), total('2026-11', transport, 40000), total('2026-11', hobby, 1000)];

  it('adds subcategories to their category, largest first, with bars and markers on one scale', () => {
    const spending = categorySpending(rows, previous, categories, '2026-12', LOCALE);
    expect(spending.map((entry) => [entry.name, entry.amountMinor, entry.previousMinor])).toEqual([
      ['Food', 45000, 25000],
      ['Transport', 20000, 40000],
    ]);
    // The scale is the largest of the amounts and the markers: Food's 45000.
    expect(spending[0]).toMatchObject({ barPercent: 100, markerPercent: 55.56, className: 'category-orange' });
    expect(spending[1]).toMatchObject({ barPercent: 44.44, markerPercent: 88.89, className: 'category-amber' });
  });

  it('lists the subcategories under their category, with the records on the category itself last', () => {
    const food = categorySpending(rows, previous, categories, '2026-12', LOCALE)[0]!;
    expect(food.subcategories.map((line) => [line.name, line.amountMinor])).toEqual([
      ['Groceries', 30000],
      ['Eating out', 10000],
      [OWN_RECORDS_NAME, 5000],
    ]);
    expect(food.subcategories[0]).toMatchObject({ barPercent: 66.67 });
  });

  it('has no "not in a subcategory" line for a category without subcategories that spent', () => {
    const transport = categorySpending(rows, previous, categories, '2026-12', LOCALE)[1]!;
    expect(transport.subcategories).toEqual([]);
  });

  it('leaves out a category that spent nothing in the month, and income, whatever they did before', () => {
    const names = categorySpending([total('2026-12', transport, 100), total('2026-12', salary, 5)], previous, categories, '2026-12', LOCALE).map((entry) => entry.name);
    expect(names).toEqual(['Transport']);
  });

  it('keeps an archived category, marked, because its records can still be edited', () => {
    const spending = categorySpending([total('2026-12', hobby, 500)], [], categories, '2026-12', LOCALE);
    expect(spending).toHaveLength(1);
    expect(spending[0]).toMatchObject({ name: 'Old hobby', archived: true });
  });

  it('shows a category whose refunds are larger with its minus amount and no bar', () => {
    const spending = categorySpending([total('2026-12', transport, -1500), total('2026-12', food, 3000)], [], categories, '2026-12', LOCALE);
    expect(spending.map((entry) => [entry.name, entry.amountMinor, entry.barPercent])).toEqual([
      ['Food', 3000, 100],
      ['Transport', -1500, 0],
    ]);
  });

  it('adds the accounts of the rows together, and says nothing for a month with no spending', () => {
    const both = categorySpending([total('2026-12', transport, 100), total('2026-12', transport, 250, savings.id)], [], categories, '2026-12', LOCALE);
    expect(both[0]!.amountMinor).toBe(350);
    expect(categorySpending([], previous, categories, '2026-12', LOCALE)).toEqual([]);
  });

  it('has no marker for a category that spent nothing the month before', () => {
    const spending = categorySpending([total('2026-12', transport, 100)], [], categories, '2026-12', LOCALE);
    expect(spending[0]).toMatchObject({ previousMinor: 0, markerPercent: 0, barPercent: 100 });
  });
});

describe('whereItWent (D13)', () => {
  const rows = [
    total('2026-12', groceries, 30000),
    total('2026-12', transport, 10000),
    total('2026-12', food, 5000, wise.id, 'USD'),
    total('2026-12', transport, 700, wise.id, 'USD'),
    total('2026-12', salary, 100000),
  ];
  const previous = [total('2026-11', transport, 10000), total('2026-11', food, 20000)];

  it('counts one currency, with each share of what was spent and the change on the month before', () => {
    const result = whereItWent(rows, previous, categories, 'EUR', '2026-12', LOCALE);
    expect(result.currency).toBe('EUR');
    expect(result.categories.map((entry) => [entry.name, entry.sharePercent, entry.changeText])).toEqual([
      ['Food', 75, '€100.00 more'],
      ['Transport', 25, 'No change'],
    ]);
  });

  it('lists what the other currencies spent apart, as not counted', () => {
    const result = whereItWent(rows, previous, categories, 'EUR', '2026-12', LOCALE);
    expect(result.elsewhere).toEqual([{ currency: 'USD', amountMinor: 5700 }]);
    expect(whereItWent(rows, [], categories, 'USD', '2026-12', LOCALE).elsewhere).toEqual([{ currency: 'EUR', amountMinor: 40000 }]);
  });

  it('gives no share to a category whose refunds are larger', () => {
    const result = whereItWent([total('2026-12', transport, -500), total('2026-12', food, 1000)], [], categories, 'EUR', '2026-12', LOCALE);
    expect(result.categories.map((entry) => [entry.name, entry.sharePercent])).toEqual([
      ['Food', 100],
      ['Transport', undefined],
    ]);
  });

  it('names the change with the money and a word', () => {
    expect(changeText(5000, 2000, 'EUR', LOCALE)).toBe('€30.00 more');
    expect(changeText(2000, 5000, 'EUR', LOCALE)).toBe('€30.00 less');
    expect(changeText(2000, 2000, 'EUR', LOCALE)).toBe('No change');
  });

  it('shows the base currency, else the first the accounts use, and none without accounts', () => {
    expect(defaultCurrency(accounts, 'USD')).toBe('USD');
    expect(defaultCurrency([wise], 'EUR')).toBe('USD');
    expect(defaultCurrency([], 'EUR')).toBeUndefined();
  });
});

describe('the balance line (D11)', () => {
  const dates = ['2026-10-31', '2026-11-30', '2026-12-17'];
  const balances: BalanceAt[] = [
    { date: '2026-10-31', accountId: ing.id, balanceMinor: 1000 },
    { date: '2026-11-30', accountId: ing.id, balanceMinor: 1500 },
    { date: '2026-11-30', accountId: savings.id, balanceMinor: 7000 },
    { date: '2026-12-17', accountId: ing.id, balanceMinor: 1200 },
    { date: '2026-12-17', accountId: wise.id, balanceMinor: 99999 },
  ];

  it('totals the scope’s accounts at each date, and nothing where none was open', () => {
    expect(balanceSeries(balances, new Set([ing.id, savings.id]), dates)).toEqual([1000, 8500, 1200]);
    expect(balanceSeries(balances, new Set([savings.id]), dates)).toEqual([undefined, 7000, undefined]);
  });

  it('names a point as the end of a month, or today', () => {
    const period = analyticsPeriod(address({ period: 'custom', from: '2026-10', to: '2026-12' }), TODAY, LOCALE);
    expect(balancePointLabel(0, period, TODAY, LOCALE)).toBe('End of September 2026');
    expect(balancePointLabel(1, period, TODAY, LOCALE)).toBe('End of October 2026');
    expect(balancePointLabel(3, period, TODAY, LOCALE)).toBe('On 17 Dec 2026');
    expect(balancePointLabel(9, period, TODAY, LOCALE)).toBe('');
  });
});

describe('axisSteps (D12)', () => {
  const euros = (axis: { ticks: number[] }) => axis.ticks.map((tick) => tick / 100);

  it('steps by 2,000 to 8,000 for 6,240', () => {
    const axis = axisSteps(624000, 0, 'EUR');
    expect(euros(axis)).toEqual([0, 2000, 4000, 6000, 8000]);
    expect(axis).toMatchObject({ stepMinor: 200000, topMinor: 800000, bottomMinor: 0 });
  });

  it.each([
    [100, [0, 1]],
    [100000, [0, 200, 400, 600, 800, 1000]],
    [500000, [0, 1000, 2000, 3000, 4000, 5000]],
    [500001, [0, 2000, 4000, 6000]],
    [120000, [0, 500, 1000, 1500]],
  ])('covers %d minor units with %j', (largest, expected) => {
    expect(euros(axisSteps(largest, 0, 'EUR'))).toEqual(expected);
  });

  it('has at most five steps', () => {
    for (const largest of [1, 99, 100, 101, 999, 12345, 987654, 5000000000, 10 ** 12]) {
      expect(axisSteps(largest, 0, 'EUR').ticks.length - 1).toBeLessThanOrEqual(5);
    }
  });

  it('has one step above zero when there is nothing', () => {
    expect(euros(axisSteps(0, 0, 'EUR'))).toEqual([0, 1]);
  });

  it('goes below zero for a negative value, to a step', () => {
    const axis = axisSteps(100000, -50000, 'EUR');
    expect(euros(axis)).toEqual([-500, 0, 500, 1000]);
    expect(axis.bottomMinor).toBe(-50000);
  });

  it('rounds a value that is not on a step outward, so it is inside the axis', () => {
    expect(euros(axisSteps(100000, -50100, 'EUR'))).toEqual([-1000, -500, 0, 500, 1000]);
  });

  it('counts whole major units in a currency with no decimals, and three decimals', () => {
    expect(axisSteps(7500, 0, 'JPY').ticks).toEqual([0, 2000, 4000, 6000, 8000]);
    expect(axisSteps(1500, 0, 'KWD').ticks).toEqual([0, 1000, 2000]);
  });

  it('keeps large amounts whole, with no float in the labels', () => {
    const axis = axisSteps(999_999_999_999, 0, 'EUR');
    expect(axis.ticks.every((tick) => Number.isSafeInteger(tick))).toBe(true);
    expect(axis.topMinor).toBeGreaterThanOrEqual(999_999_999_999);
  });

  it('places a value on the axis in percent, and clamps outside it', () => {
    const axis = axisSteps(624000, 0, 'EUR');
    expect(axisPercent(0, axis)).toBe(0);
    expect(axisPercent(400000, axis)).toBe(50);
    expect(axisPercent(624000, axis)).toBe(78);
    expect(axisPercent(900000, axis)).toBe(100);
    expect(axisPercent(-5, axis)).toBe(0);
  });
});

describe('lineGeometry', () => {
  const axis = axisSteps(1000, 0, 'EUR');

  it('draws a path through the points, spread evenly, with the fill closed to the bottom', () => {
    const geometry = lineGeometry([0, 500, 1000], axis);
    expect(geometry.points).toEqual([
      { x: 0, y: 100 },
      { x: 50, y: 50 },
      { x: 100, y: 0 },
    ]);
    expect(geometry.line).toBe('M0.0 300.0 L300.0 150.0 L600.0 0.0');
    expect(geometry.area).toBe('M0.0 300.0 L300.0 150.0 L600.0 0.0 L600.0 300 L0.0 300 Z');
  });

  it('starts the line at the first point that has a value', () => {
    const geometry = lineGeometry([undefined, 500, 1000], axis);
    expect(geometry.points[0]).toBeUndefined();
    expect(geometry.line).toBe('M300.0 150.0 L600.0 0.0');
    expect(geometry.area).toBe('M300.0 150.0 L600.0 0.0 L600.0 300 L300.0 300 Z');
  });

  it('has a dot and no line for one value', () => {
    const geometry = lineGeometry([undefined, 500], axis);
    expect(geometry.line).toBe('');
    expect(geometry.area).toBe('');
    expect(geometry.points[1]).toEqual({ x: 100, y: 50 });
  });

  it('has nothing for no values', () => {
    expect(lineGeometry([undefined, undefined], axis)).toEqual({ line: '', area: '', points: [undefined, undefined] });
  });
});
