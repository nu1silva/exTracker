import { describe, expect, it } from 'vitest';
import type { Account, BalanceAt, Budget, Category, CategoryTotal, DailyTotal } from '@extracker/shared';
import { budgetMonth } from '../src/budget-figures.ts';
import {
  balanceAxis,
  balanceElsewhereText,
  changeDashboardAddress,
  changeSentence,
  dailyRange,
  dashboardMonth,
  dateOfDay,
  earliestMonth,
  keptFact,
  leftForDayToDay,
  overviewDates,
  overviewMonth,
  readDashboardAddress,
  runningTotals,
  spendingAgainst,
  spendingHeadline,
  spendingSentence,
  stepChart,
  type DashboardAddress,
} from '../src/overview-figures.ts';

const LOCALE = 'en-IE';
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
const ing = account(1, 'ING', 'EUR');
const savings = account(2, 'Savings', 'EUR', { openingDate: '2026-03-15' });
const wise = account(3, 'Wise', 'USD');
const accounts = [ing, savings, wise];

const noAddress: DashboardAddress = { month: undefined, day: undefined };
// `null` is no account at all: an `undefined` argument would take the default.
const shownOn = (today: string, address: DashboardAddress = noAddress, earliest: string | null = '2026-01') =>
  dashboardMonth(address, earliest ?? undefined, today);

describe('readDashboardAddress and changeDashboardAddress', () => {
  it('reads a month and a day, and leaves out what is not valid', () => {
    expect(readDashboardAddress(new URLSearchParams('month=2026-10&day=12'))).toEqual({ month: '2026-10', day: 12 });
    expect(readDashboardAddress(new URLSearchParams(''))).toEqual({ month: undefined, day: undefined });
    for (const bad of ['2026-13', '2026-1', 'october', '0000-05', '2026-10-01', '']) {
      expect(readDashboardAddress(new URLSearchParams({ month: bad })).month).toBeUndefined();
    }
    for (const bad of ['0', '-1', '1.5', 'x', '100', '']) {
      expect(readDashboardAddress(new URLSearchParams({ day: bad })).day).toBeUndefined();
    }
  });

  it('changes one part and keeps the rest, the record drawer’s parameters included', () => {
    const params = new URLSearchParams('month=2026-10&day=12&record=new&record-kind=income');

    expect(changeDashboardAddress(params, { day: 20 }).toString()).toBe('month=2026-10&day=20&record=new&record-kind=income');
    expect(changeDashboardAddress(params, { month: '2026-09', day: null }).toString()).toBe('month=2026-09&record=new&record-kind=income');
    expect(changeDashboardAddress(params, { month: null, day: null }).toString()).toBe('record=new&record-kind=income');
    expect(params.get('day')).toBe('12');
  });
});

describe('earliestMonth', () => {
  it('is the month of the earliest opening date, an archived account counted', () => {
    expect(earliestMonth(accounts)).toBe('2026-01');
    expect(earliestMonth([savings, account(4, 'Old', 'EUR', { openingDate: '2025-11-30', archived: true })])).toBe('2025-11');
  });

  it('is none without accounts', () => {
    expect(earliestMonth([])).toBeUndefined();
  });
});

describe('dashboardMonth', () => {
  it('shows the current month up to today, with its last counted day picked', () => {
    expect(shownOn('2026-11-25')).toEqual({
      month: '2026-11',
      today: '2026-11-25',
      isCurrent: true,
      countedDays: 25,
      lastDate: '2026-11-25',
      day: 25,
      previousMonth: '2026-10',
      hasPrevious: true,
      hasNext: false,
    });
  });

  it('shows a past month whole, in a leap February and from January', () => {
    expect(shownOn('2026-11-25', { month: '2026-10', day: undefined })).toMatchObject({ month: '2026-10', isCurrent: false, countedDays: 31, day: 31, hasNext: true });
    expect(shownOn('2024-03-10', { month: '2024-02', day: undefined }, '2023-01')).toMatchObject({ countedDays: 29, lastDate: '2024-02-29' });
    expect(shownOn('2026-11-25', { month: '2026-01', day: undefined })).toMatchObject({ previousMonth: '2025-12', hasPrevious: false });
  });

  it('keeps a day that counts and falls back to the last one when it does not', () => {
    expect(shownOn('2026-11-25', { month: undefined, day: 12 }).day).toBe(12);
    expect(shownOn('2026-11-25', { month: undefined, day: 26 }).day).toBe(25);
    expect(shownOn('2026-11-25', { month: '2026-09', day: 31 }).day).toBe(30);
    expect(shownOn('2026-11-01').day).toBe(1);
  });

  it('falls back to the current month for one after it or before the first account', () => {
    expect(shownOn('2026-11-25', { month: '2026-12', day: undefined }).month).toBe('2026-11');
    expect(shownOn('2026-11-25', { month: '2025-12', day: undefined }).month).toBe('2026-11');
    expect(shownOn('2026-11-25', { month: '2026-01', day: undefined }).month).toBe('2026-01');
  });

  it('has only the current month without accounts, or when the first one opens after today', () => {
    expect(shownOn('2026-11-25', { month: '2026-10', day: undefined }, null)).toMatchObject({ month: '2026-11', hasPrevious: false, hasNext: false });
    expect(shownOn('2026-11-25', { month: '2026-10', day: undefined }, '2027-02')).toMatchObject({ month: '2026-11', hasPrevious: false });
  });

  it('turns the month back only as far as the first account', () => {
    expect(shownOn('2026-11-25', { month: '2026-03', day: undefined }, '2026-03')).toMatchObject({ month: '2026-03', hasPrevious: false, hasNext: true });
    expect(shownOn('2026-11-25', { month: '2026-04', day: undefined }, '2026-03').hasPrevious).toBe(true);
  });
});

describe('overviewDates and dailyRange', () => {
  it('asks for the end of the month before and each counted day', () => {
    const dates = overviewDates(shownOn('2026-11-03'));
    expect(dates).toEqual(['2026-10-31', '2026-11-01', '2026-11-02', '2026-11-03']);
  });

  it('gives 32 dates for a whole month of 31 days, which is the most a request takes', () => {
    const dates = overviewDates(shownOn('2026-11-25', { month: '2026-10', day: undefined }));
    expect(dates).toHaveLength(32);
    expect(dates[0]).toBe('2026-09-30');
    expect(dates[31]).toBe('2026-10-31');
  });

  it('counts the end of a leap February and of December', () => {
    expect(overviewDates(shownOn('2024-03-10', { month: '2024-03', day: undefined }, '2023-01'))[0]).toBe('2024-02-29');
    expect(overviewDates(shownOn('2026-01-02', { month: undefined, day: undefined }))[0]).toBe('2025-12-31');
  });

  it('asks for the month before whole and this month to its last counted day, at most 62 days', () => {
    expect(dailyRange(shownOn('2026-11-25'))).toEqual({ from: '2026-10-01', to: '2026-11-25' });
    const longest = dailyRange(shownOn('2026-11-25', { month: '2026-08', day: undefined }));
    expect(longest).toEqual({ from: '2026-07-01', to: '2026-08-31' });
    expect((Date.parse(longest.to) - Date.parse(longest.from)) / 86_400_000).toBeLessThanOrEqual(62);
  });

  it('names a day of the month', () => {
    expect(dateOfDay({ month: '2026-11' }, 5)).toBe('2026-11-05');
  });
});

describe('overviewMonth', () => {
  const shown = shownOn('2026-11-03');
  const balance = (date: string, account: Account, balanceMinor: number): BalanceAt => ({ date, accountId: account.id, balanceMinor });
  const daily = (date: string, account: Account, incomeMinor: number, expenseMinor: number): DailyTotal => ({
    date,
    accountId: account.id,
    currency: account.currency,
    incomeMinor,
    expenseMinor,
  });
  const balances: BalanceAt[] = [
    balance('2026-10-31', ing, 100000),
    balance('2026-11-01', ing, 90000),
    balance('2026-11-02', ing, 90000),
    balance('2026-11-03', ing, 130000),
    balance('2026-10-31', savings, 50000),
    balance('2026-11-01', savings, 50000),
    balance('2026-11-02', savings, 40000),
    balance('2026-11-03', savings, 40000),
    balance('2026-10-31', wise, 84240),
    balance('2026-11-01', wise, 84240),
    balance('2026-11-02', wise, 84240),
    balance('2026-11-03', wise, 83740),
  ];
  const rows: DailyTotal[] = [
    daily('2026-11-01', ing, 0, 10000),
    daily('2026-11-03', ing, 40000, 0),
    daily('2026-11-03', wise, 0, 500),
    daily('2026-10-20', ing, 999999, 999999),
  ];
  const overview = overviewMonth({ shown, currency: 'EUR', accounts, balances, dailyTotals: rows });

  it('totals the accounts in the currency for each day, with that day’s money in and out', () => {
    expect(overview.days).toEqual([
      { day: 1, date: '2026-11-01', balanceMinor: 140000, inMinor: 0, outMinor: 10000 },
      { day: 2, date: '2026-11-02', balanceMinor: 130000, inMinor: 0, outMinor: 0 },
      { day: 3, date: '2026-11-03', balanceMinor: 170000, inMinor: 40000, outMinor: 0 },
    ]);
  });

  it('moves the balance by a transfer without counting it as money in or out', () => {
    // Day 2: 10000 left Savings for another currency, and no record of money in or out is for it.
    expect(overview.days[1]?.balanceMinor).toBe(130000);
    expect(overview.days[1]).toMatchObject({ inMinor: 0, outMinor: 0 });
  });

  it('has the total, the change since the end of the month before, and what was kept', () => {
    expect(overview).toMatchObject({
      currency: 'EUR',
      openingMinor: 150000,
      totalMinor: 170000,
      changeMinor: 20000,
      inMinor: 40000,
      outMinor: 10000,
      keptMinor: 30000,
    });
  });

  it('leaves other currencies out and lists what they hold on the last day', () => {
    expect(overview.elsewhere).toEqual([{ currency: 'USD', amountMinor: 83740 }]);
    expect(balanceElsewhereText(overview.elsewhere, LOCALE)).toBe('Also US$837.40 in USD, not counted.');
    expect(balanceElsewhereText([], LOCALE)).toBe('');
  });

  it('shows the other currency when it is the one asked for', () => {
    const usd = overviewMonth({ shown, currency: 'USD', accounts, balances, dailyTotals: rows });
    expect(usd).toMatchObject({ totalMinor: 83740, openingMinor: 84240, changeMinor: -500, inMinor: 0, outMinor: 500, keptMinor: -500 });
    expect(usd.elsewhere).toEqual([{ currency: 'EUR', amountMinor: 170000 }]);
  });

  it('has no total before an account was opened, and starts the change when one was', () => {
    const early = overviewMonth({
      shown,
      currency: 'EUR',
      accounts,
      balances: [balance('2026-11-02', ing, 5000), balance('2026-11-03', ing, 7000)],
      dailyTotals: [],
    });
    expect(early.openingMinor).toBeUndefined();
    expect(early.changeMinor).toBeUndefined();
    expect(early.days.map((day) => day.balanceMinor)).toEqual([undefined, 5000, 7000]);
    expect(early.totalMinor).toBe(7000);
  });

  it('is empty without balances', () => {
    const none = overviewMonth({ shown, currency: 'EUR', accounts: [], balances: [], dailyTotals: [] });
    expect(none).toMatchObject({ totalMinor: undefined, changeMinor: undefined, inMinor: 0, outMinor: 0, keptMinor: 0, elsewhere: [] });
    expect(none.days).toHaveLength(3);
  });

  it('takes a month’s refunds off its money out, which can leave it below zero', () => {
    const refunded = overviewMonth({ shown, currency: 'EUR', accounts, balances, dailyTotals: [daily('2026-11-02', ing, 0, -700)] });
    expect(refunded).toMatchObject({ outMinor: -700, keptMinor: 700 });
  });
});

describe('the sentences', () => {
  const base = { currency: 'EUR', days: [], openingMinor: 0, totalMinor: 0, changeMinor: 0, inMinor: 0, outMinor: 0, keptMinor: 0, elsewhere: [] };

  it('says how far the total moved since the end of the month before', () => {
    expect(changeSentence({ ...base, changeMinor: 119898 }, '2026-10', LOCALE)).toBe('€1,198.98 more than at the end of October');
    expect(changeSentence({ ...base, changeMinor: -250 }, '2026-10', LOCALE)).toBe('€2.50 less than at the end of October');
    expect(changeSentence({ ...base, changeMinor: 0 }, '2026-10', LOCALE)).toBe('The same as at the end of October');
    expect(changeSentence({ ...base, changeMinor: undefined }, '2026-10', LOCALE)).toBe('');
  });

  it('says kept or short, so far for the month that is not over', () => {
    expect(keptFact({ ...base, keptMinor: 120065 }, true, LOCALE)).toEqual({ label: 'Kept so far', amount: '€1,200.65' });
    expect(keptFact({ ...base, keptMinor: -4000 }, true, LOCALE)).toEqual({ label: 'Short so far', amount: '€40.00' });
    expect(keptFact({ ...base, keptMinor: 100 }, false, LOCALE)).toEqual({ label: 'Kept', amount: '€1.00' });
    expect(keptFact({ ...base, keptMinor: -100 }, false, LOCALE)).toEqual({ label: 'Short', amount: '€1.00' });
    expect(keptFact({ ...base, keptMinor: 0 }, true, LOCALE).label).toBe('Kept so far');
  });
});

describe('leftForDayToDay', () => {
  const category = (n: number, name: string): Category => ({ id: id(n), parentId: null, name, kind: 'expense', color: 'orange', archived: false });
  const food = category(1, 'Food');
  const rent = category(2, 'Rent');
  const budget = (n: number, name: string, categoryIds: string[], type: Budget['type'], currency = 'EUR'): Budget => ({
    id: id(100 + n),
    name,
    categoryIds,
    limitMinor: 50000,
    currency,
    type,
  });
  const spend = (category: Category, amountMinor: number, month = '2026-11'): CategoryTotal => ({
    month,
    accountId: ing.id,
    currency: 'EUR',
    categoryKind: 'expense',
    categoryId: category.id,
    amountMinor,
  });
  const month = (budgets: Budget[], spending: CategoryTotal[], today: string, shownMonth = '2026-11') =>
    budgetMonth(budgets, [food, rent], spending, shownMonth, today, LOCALE);

  it('shares what is left over the days after today', () => {
    const left = leftForDayToDay(month([budget(1, 'Eating', [food.id], 'day_to_day')], [spend(food, 20000)], '2026-11-25'), 'EUR', LOCALE);
    expect(left).toEqual({ label: 'Left for day-to-day, €60.00 a day until 30 November', amountMinor: 30000 });
  });

  it('leaves out fixed budgets and counts an overspent one below zero, with no a-day figure', () => {
    const budgets = [budget(1, 'Eating', [food.id], 'day_to_day'), budget(2, 'Housing', [rent.id], 'fixed')];
    const left = leftForDayToDay(month(budgets, [spend(food, 60000), spend(rent, 1)], '2026-11-25'), 'EUR', LOCALE);
    expect(left).toEqual({ label: 'Left for day-to-day', amountMinor: -10000 });
  });

  it('says it is the last day on the last day', () => {
    const left = leftForDayToDay(month([budget(1, 'Eating', [food.id], 'day_to_day')], [spend(food, 20000)], '2026-11-30'), 'EUR', LOCALE);
    expect(left?.label).toBe('Left for day-to-day, last day of the month');
  });

  it('has nothing for a past month, for a currency without a day-to-day budget, or for no budgets', () => {
    const eating = [budget(1, 'Eating', [food.id], 'day_to_day')];
    expect(leftForDayToDay(month(eating, [], '2026-11-25', '2026-10'), 'EUR', LOCALE)).toBeUndefined();
    expect(leftForDayToDay(month(eating, [], '2026-11-25'), 'USD', LOCALE)).toBeUndefined();
    expect(leftForDayToDay(month([budget(2, 'Housing', [rent.id], 'fixed')], [], '2026-11-25'), 'EUR', LOCALE)).toBeUndefined();
    expect(leftForDayToDay(month([], [], '2026-11-25'), 'EUR', LOCALE)).toBeUndefined();
  });
});

describe('balanceAxis', () => {
  const ticks = (values: (number | undefined)[], currency = 'EUR') => balanceAxis(values, currency).ticks.map((tick) => tick / 100);

  it('does not start at zero, so a small move in a large balance shows', () => {
    expect(ticks([100000, 90000, 130000])).toEqual([900, 1000, 1100, 1200, 1300]);
  });

  it('steps by 2 × 10ⁿ when it takes fewer steps than 1 × 10ⁿ, as the design draws €4,000 to €10,000', () => {
    expect(ticks([540000, 990000])).toEqual([4000, 6000, 8000, 10000]);
  });

  it('is one step for a flat balance, and for one that is on a step', () => {
    expect(ticks([100000, 100000])).toEqual([1000, 1001]);
    expect(ticks([100000, 200000])).toEqual([1000, 1500, 2000]);
  });

  it('goes below zero for a negative balance, and ignores days with no balance', () => {
    const axis = balanceAxis([undefined, -30000, 20000], 'EUR');
    // Steps of 1 would take five, so steps of 2: from -€400 to €200.
    expect(axis.bottomMinor).toBe(-40000);
    expect(axis.topMinor).toBe(20000);
  });

  it('falls back to a one-step axis without any value', () => {
    expect(balanceAxis([undefined], 'EUR').ticks.length).toBeGreaterThanOrEqual(2);
  });

  it('counts whole major units of a currency without decimals', () => {
    expect(balanceAxis([100000, 130000], 'JPY').ticks).toEqual([100000, 110000, 120000, 130000]);
  });
});

describe('stepChart', () => {
  const shown = shownOn('2026-11-03');
  const overview = {
    currency: 'EUR',
    openingMinor: 100000,
    totalMinor: 130000,
    changeMinor: 30000,
    inMinor: 0,
    outMinor: 0,
    keptMinor: 0,
    elsewhere: [],
    days: [
      { day: 1, date: '2026-11-01', balanceMinor: 90000, inMinor: 0, outMinor: 0 },
      { day: 2, date: '2026-11-02', balanceMinor: 90000, inMinor: 0, outMinor: 0 },
      { day: 3, date: '2026-11-03', balanceMinor: 130000, inMinor: 0, outMinor: 0 },
    ],
  };

  it('draws one flat step for each day over its column, from the balance at the end of the month before', () => {
    const chart = stepChart(overview, shown);

    expect(chart.columns).toBe(30);
    expect(chart.path).toBe('M0 72 V94 H1 V94 H2 V6 H3');
    expect(chart.gridlines.map((line) => [line.valueMinor, line.y])).toEqual([
      [90000, 94],
      [100000, 72],
      [110000, 50],
      [120000, 28],
      [130000, 6],
    ]);
  });

  it('shades the picked day’s column and puts a dot in the middle of its step', () => {
    expect(stepChart(overview, shown)).toMatchObject({ band: { x: 6.67, width: 3.33 }, dot: { x: 8.33, y: 6 } });
    expect(stepChart(overview, { ...shown, day: 1 })).toMatchObject({ band: { x: 0, width: 3.33 }, dot: { x: 1.67, y: 94 } });
  });

  it('starts the line at the first day with a balance, and has no dot for a day without one', () => {
    const opened = {
      ...overview,
      openingMinor: undefined,
      days: [{ ...overview.days[0]!, balanceMinor: undefined }, overview.days[1]!, overview.days[2]!],
    };

    const chart = stepChart(opened, { ...shown, day: 1 });

    expect(chart.path).toBe('M1 94 H2 V6 H3');
    expect(chart.dot).toBeUndefined();
  });

  it('has no line at all without a balance', () => {
    const none = { ...overview, openingMinor: undefined, days: overview.days.map((day) => ({ ...day, balanceMinor: undefined })) };
    expect(stepChart(none, shown).path).toBe('');
  });

  it('has a column for each day of a month, counted or not', () => {
    expect(stepChart(overview, shownOn('2026-11-25', { month: '2026-02', day: undefined })).columns).toBe(28);
  });
});

describe('runningTotals, spendingAgainst and the sentences', () => {
  const day = (date: string, expenseMinor: number, currency = 'EUR', incomeMinor = 0): DailyTotal => ({
    date,
    accountId: currency === 'EUR' ? ing.id : wise.id,
    currency,
    incomeMinor,
    expenseMinor,
  });
  const rows: DailyTotal[] = [
    day('2026-11-01', 10000),
    day('2026-11-03', 2500),
    day('2026-11-03', 700, 'USD'),
    day('2026-10-01', 5000),
    day('2026-10-02', -1000),
    day('2026-10-31', 20000),
    day('2026-09-30', 99999),
  ];

  it('adds up a currency’s spending day by day, refunds taking it down', () => {
    expect(runningTotals(rows, 'EUR', '2026-11', 4)).toEqual([10000, 10000, 12500, 12500]);
    expect(runningTotals(rows, 'EUR', '2026-10', 3)).toEqual([5000, 4000, 4000]);
    expect(runningTotals(rows, 'USD', '2026-11', 3)).toEqual([0, 0, 700]);
    expect(runningTotals([], 'EUR', '2026-11', 2)).toEqual([0, 0]);
  });

  it('draws both months, this one to the last counted day and the month before whole', () => {
    const figures = spendingAgainst(rows, 'EUR', shownOn('2026-11-03'));

    expect(figures.columns).toBe(31);
    expect(figures.axis.ticks).toEqual([0, 5000, 10000, 15000, 20000, 25000]);
    expect(figures.nowPath).toBe('M0 60 L1 60 L2 50');
    expect(figures.previousPath.startsWith('M0 80 L1 84 L2 84')).toBe(true);
    expect(figures.previousPath.endsWith('L30 4')).toBe(true);
    expect(figures.dayLabels).toEqual([
      { day: 1, x: 0 },
      { day: 8, x: 23.33 },
      { day: 15, x: 46.67 },
      { day: 22, x: 70 },
      { day: 31, x: 100 },
    ]);
  });

  it('compares the picked day with the same day of the month before', () => {
    const figures = spendingAgainst(rows, 'EUR', shownOn('2026-11-03'));

    expect(figures).toMatchObject({ day: 3, nowMinor: 12500, previousMinor: 4000, differenceMinor: 8500, dot: { x: 6.67, y: 50 } });
    expect(spendingHeadline(figures, LOCALE)).toBe('€85.00 more');
    expect(spendingSentence(figures, LOCALE)).toBe('By 3 November: €125.00 now, €40.00 in October');
  });

  it('says less, and the same', () => {
    const less = spendingAgainst(rows, 'EUR', shownOn('2026-11-03', { month: undefined, day: 1 }));
    expect(less).toMatchObject({ nowMinor: 10000, previousMinor: 5000 });
    const lower = spendingAgainst([day('2026-11-01', 100), day('2026-10-01', 350)], 'EUR', shownOn('2026-11-03', { month: undefined, day: 1 }));
    expect(spendingHeadline(lower, LOCALE)).toBe('€2.50 less');
    const same = spendingAgainst([day('2026-11-01', 100), day('2026-10-01', 100)], 'EUR', shownOn('2026-11-03', { month: undefined, day: 1 }));
    expect(spendingHeadline(same, LOCALE)).toBe('Same as October');
  });

  it('uses the last day of a shorter month before for the days after it', () => {
    const march = shownOn('2026-11-25', { month: '2026-03', day: 31 });
    const figures = spendingAgainst([day('2026-02-28', 1000), day('2026-03-31', 4000)], 'EUR', march);

    expect(figures).toMatchObject({ columns: 31, nowMinor: 4000, previousMinor: 1000, previousMonth: '2026-02' });
    expect(spendingSentence(figures, LOCALE)).toBe('By 31 March: €40.00 now, €10.00 in February');
  });

  it('has an axis from zero for spending that is all refunds, and for no spending', () => {
    const refunds = spendingAgainst([day('2026-11-01', -3000)], 'EUR', shownOn('2026-11-03'));
    expect(refunds.axis.bottomMinor).toBeLessThan(0);
    expect(refunds.empty).toBe(false);
    const none = spendingAgainst([], 'EUR', shownOn('2026-11-03'));
    expect(none).toMatchObject({ nowMinor: 0, previousMinor: 0, differenceMinor: 0, empty: true });
    expect(spendingAgainst([day('2026-10-05', 100)], 'EUR', shownOn('2026-11-03')).empty).toBe(false);
    expect(none.nowPath).toBe('M0 100 L1 100 L2 100');
  });
});
