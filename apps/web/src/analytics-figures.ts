import { currencyMinorUnits, type Account, type BalanceAt, type Category, type CategoryTotal } from '@extracker/shared';
import { archivedAccounts, activeAccounts } from './account-groups.ts';
import type { AnalyticsAddress, PeriodKind } from './analytics-address.ts';
import type { OtherCurrency } from './budget-figures.ts';
import { colorClass } from './category-tree.ts';
import { daysInMonth, formatDate, formatMonth, formatMonthName, formatShortDay, monthOf, monthRange, shiftMonth } from './dates.ts';
import { formatMoney } from './money.ts';

// Everything the Analytics tab and the dashboard's "Where it went" card show, worked out from the
// accounts, the categories, the API's category totals and its balances. Pure, so the views only
// draw it and the tests read it. Amounts are integers in minor units and stay so; only the size of
// a bar or the place of a point is a fraction.

const round2 = (n: number) => Math.round(n * 100) / 100;
const two = (n: number) => String(n).padStart(2, '0');

// ---- What is shown: one currency, or one account (D2) ----

/** What the page shows: all the accounts in one currency, or one account. Never two currencies. */
export interface Scope {
  currency: string;
  /** Set when one account is shown. */
  accountId: string | undefined;
  accountName: string | undefined;
  /** The menu's value for it: `currency:EUR` or `account:<id>`. */
  value: string;
}

export interface ScopeChoice {
  value: string;
  label: string;
}

export interface ScopeChoices {
  /** "All accounts in EUR", the base currency first, then by code. "All accounts" when there is one currency. */
  currencies: ScopeChoice[];
  accounts: ScopeChoice[];
  archived: ScopeChoice[];
}

/** The currencies the accounts use, the base currency first and the others by code. Archived accounts count: they keep their records. */
export function currenciesOf(accounts: Account[], baseCurrency: string): string[] {
  const rank = (code: string) => (code === baseCurrency ? 0 : 1);
  return [...new Set(accounts.map((account) => account.currency))].sort((a, b) => rank(a) - rank(b) || (a < b ? -1 : 1));
}

/** The menu's entries (D2): each currency, then each active account by name, then the archived ones. */
export function scopeChoices(accounts: Account[], baseCurrency: string, locale: string): ScopeChoices {
  const codes = currenciesOf(accounts, baseCurrency);
  const collator = new Intl.Collator(locale);
  const choice = (account: Account) => ({ value: `account:${account.id}`, label: account.name });
  return {
    currencies: codes.map((code) => ({
      value: `currency:${code}`,
      label: codes.length === 1 ? 'All accounts' : `All accounts in ${code}`,
    })),
    accounts: activeAccounts(accounts)
      .sort((a, b) => collator.compare(a.name, b.name) || (a.id < b.id ? -1 : 1))
      .map(choice),
    archived: archivedAccounts(accounts, locale).map(choice),
  };
}

/**
 * What the address asks to show: an account, else a currency, else the base currency, else the first
 * one by code. An account or a currency that is not there, deleted elsewhere for example, falls back.
 * None for a person with no accounts.
 */
export function scopeOf(address: Pick<AnalyticsAddress, 'accountId' | 'currency'>, accounts: Account[], baseCurrency: string): Scope | undefined {
  const account = accounts.find((candidate) => candidate.id === address.accountId);
  if (account) {
    return { currency: account.currency, accountId: account.id, accountName: account.name, value: `account:${account.id}` };
  }
  const codes = currenciesOf(accounts, baseCurrency);
  const currency = codes.find((code) => code === address.currency) ?? codes[0];
  return currency === undefined ? undefined : { currency, accountId: undefined, accountName: undefined, value: `currency:${currency}` };
}

/** The accounts the scope covers: the one, or every account in the currency, archived ones too. */
export function scopeAccountIds(accounts: Account[], scope: Scope): Set<string> {
  if (scope.accountId !== undefined) return new Set([scope.accountId]);
  return new Set(accounts.filter((account) => account.currency === scope.currency).map((account) => account.id));
}

/** The rows on those accounts. */
export function totalsInScope(rows: CategoryTotal[], accountIds: Set<string>): CategoryTotal[] {
  return rows.filter((row) => accountIds.has(row.accountId));
}

// ---- The period (D3) ----

/** The most months a period may have: the API's limit of a year, and the chart's columns. */
export const MAX_PERIOD_MONTHS = 12;

/** Counts months from year 0, so two months can be subtracted. */
const monthNumber = (month: string) => Number(month.slice(0, 4)) * 12 + Number(month.slice(5, 7)) - 1;

/** The months from `first` to `last`, both included. */
function monthsFrom(first: string, last: string): string[] {
  return Array.from({ length: monthNumber(last) - monthNumber(first) + 1 }, (_, index) => shiftMonth(first, index));
}

export interface AnalyticsPeriod {
  /** The period in effect: an address that does not make one is the last 12 months. */
  kind: PeriodKind;
  /** Oldest first. */
  months: string[];
  /** The first day of the first month. */
  from: string;
  /** The last day of the last month, or today when that is this month: a period ends today. */
  to: string;
  /** The end of the month before the first, of each month, and today for this month (D11). */
  balanceDates: string[];
  /** "December 2025 to 17 Dec 2026". */
  label: string;
  /** "Last 12 months", for the total of the period. None for one month, which has nothing to add. */
  totalLabel: string | undefined;
}

function periodMonths(address: AnalyticsAddress, current: string): { kind: PeriodKind; months: string[] } {
  if (address.period === 'month') return { kind: 'month', months: [current] };
  if (address.period === 'year') return { kind: 'year', months: monthsFrom(`${current.slice(0, 4)}-01`, current) };
  const { from, to } = address;
  if (
    address.period === 'custom' &&
    from !== undefined &&
    to !== undefined &&
    from <= to &&
    to <= current &&
    monthNumber(to) - monthNumber(from) < MAX_PERIOD_MONTHS
  ) {
    return { kind: 'custom', months: monthsFrom(from, to) };
  }
  return { kind: '12m', months: monthsFrom(shiftMonth(current, 1 - MAX_PERIOD_MONTHS), current) };
}

/** The period the address asks for on `today`, or the last 12 months when it asks for none that is valid. */
export function analyticsPeriod(address: AnalyticsAddress, today: string, locale: string): AnalyticsPeriod {
  const current = monthOf(today);
  const { kind, months } = periodMonths(address, current);
  const first = months[0] ?? current;
  const last = months[months.length - 1] ?? current;
  const endOf = (month: string) => (month === current ? today : monthRange(month).to);
  const label =
    first === last
      ? first === current
        ? `1 to ${formatDate(today, locale)}`
        : formatMonth(first, locale)
      : `${formatMonth(first, locale)} to ${last === current ? formatDate(today, locale) : formatMonth(last, locale)}`;
  const totalLabel =
    months.length === 1 ? undefined : kind === '12m' ? 'Last 12 months' : kind === 'year' ? 'This year' : `${months.length} months`;
  return {
    kind,
    months,
    from: monthRange(first).from,
    to: endOf(last),
    balanceDates: [monthRange(shiftMonth(first, -1)).to, ...months.map(endOf)],
    label,
    totalLabel,
  };
}

/** The month the page selects: the one in the address when it is in the period, else the last. */
export function selectedMonth(period: AnalyticsPeriod, address: Pick<AnalyticsAddress, 'month'>): string {
  const last = period.months[period.months.length - 1] ?? '';
  return address.month !== undefined && period.months.includes(address.month) ? address.month : last;
}

/** The months a custom range may start or end on: from the oldest opening date to this month, at most 20 years back. */
export function customMonthChoices(accounts: Account[], today: string, locale: string): { value: string; label: string }[] {
  const current = monthOf(today);
  const oldest = accounts.map((account) => monthOf(account.openingDate)).reduce((a, b) => (a < b ? a : b), current);
  const earliest = shiftMonth(current, -239);
  return monthsFrom(oldest < earliest ? earliest : oldest, current).map((month) => ({ value: month, label: formatMonth(month, locale) }));
}

/**
 * A custom range after one end was changed: neither end is after this month, the first is not after
 * the last, and there are at most twelve months. The end that was not changed moves to make it so.
 */
export function changeCustomRange(
  range: { from: string; to: string },
  change: { from: string } | { to: string },
  today: string,
): { from: string; to: string } {
  const current = monthOf(today);
  const clamp = (month: string) => (month > current ? current : month);
  if ('from' in change) {
    const from = clamp(change.from);
    const to = from > range.to ? from : monthNumber(range.to) - monthNumber(from) >= MAX_PERIOD_MONTHS ? shiftMonth(from, MAX_PERIOD_MONTHS - 1) : range.to;
    return { from, to: clamp(to) };
  }
  const to = clamp(change.to);
  const from = to < range.from ? to : monthNumber(to) - monthNumber(range.from) >= MAX_PERIOD_MONTHS ? shiftMonth(to, 1 - MAX_PERIOD_MONTHS) : range.from;
  return { from, to };
}

// ---- Income against expenses (D7) ----

export interface MonthFlow {
  month: string;
  incomeMinor: number;
  expensesMinor: number;
  /** Income less expenses: below zero when more went out than came in. */
  keptMinor: number;
}

export interface Flows {
  months: MonthFlow[];
  incomeMinor: number;
  expensesMinor: number;
  keptMinor: number;
}

/**
 * Income, expenses and what was kept in each month, and in all of them (D7). Expenses are expenses
 * less refunds, as on the Records tab. Transfers are not in the rows.
 */
export function monthlyFlows(rows: CategoryTotal[], months: string[]): Flows {
  const flows = months.map((month) => {
    let incomeMinor = 0;
    let expensesMinor = 0;
    for (const row of rows) {
      if (row.month !== month) continue;
      if (row.categoryKind === 'income') incomeMinor += row.amountMinor;
      else expensesMinor += row.amountMinor;
    }
    return { month, incomeMinor, expensesMinor, keptMinor: incomeMinor - expensesMinor };
  });
  const incomeMinor = flows.reduce((sum, flow) => sum + flow.incomeMinor, 0);
  const expensesMinor = flows.reduce((sum, flow) => sum + flow.expensesMinor, 0);
  return { months: flows, incomeMinor, expensesMinor, keptMinor: incomeMinor - expensesMinor };
}

// ---- Spending by category (D8) ----

export interface Comparison {
  /** The dates to ask the API for. */
  from: string;
  to: string;
  /** "1 to 17 Nov", or "November" for a whole month. */
  label: string;
}

/** "1 to 17 Nov", or "1 Nov" for the first day. */
function dayRangeLabel(month: string, lastDay: number, locale: string): string {
  const last = formatShortDay(`${month}-${two(lastDay)}`, locale);
  return lastDay === 1 ? last : `1 to ${last}`;
}

/** "1 to 17 Dec" for today, the 17th: the days of this month so far, as the dashboard's card says them. */
export function monthToDateLabel(today: string, locale: string): string {
  return dayRangeLabel(monthOf(today), Number(today.slice(8, 10)), locale);
}

/**
 * The month that `month` is compared with (D8): the month before. For the month that is not over, up
 * to the same day, so the first 17 days are compared with the first 17 days, and not with a whole
 * month. The 31st of March is compared with all of February.
 */
export function comparisonRange(month: string, today: string, locale: string): Comparison {
  const before = shiftMonth(month, -1);
  const { from, to: lastOfBefore } = monthRange(before);
  if (month !== monthOf(today)) return { from, to: lastOfBefore, label: formatMonthName(before, locale) };
  const day = Math.min(Number(today.slice(8, 10)), daysInMonth(before));
  return { from, to: `${before}-${two(day)}`, label: dayRangeLabel(before, day, locale) };
}

/** One line of the list: a category, a subcategory, or the records on a category itself. */
export interface SpendingLine {
  id: string;
  name: string;
  archived: boolean;
  amountMinor: number;
  /** The bar's width in percent of the track. Nothing for an amount that is not above zero. */
  barPercent: number;
}

export interface SpendingCategory extends SpendingLine {
  /** `category-orange`, which sets `--category` for the bar. */
  className: string;
  /** What the same category spent in the month it is compared with. */
  previousMinor: number;
  /** Where the line for it stands on the track, in percent. */
  markerPercent: number;
  /** Largest first, then "Not in a subcategory" when the category has records of its own beside them. */
  subcategories: SpendingLine[];
}

/** The line for the records that are on a category and not on one of its subcategories. */
export const OWN_RECORDS_NAME = 'Not in a subcategory';

/**
 * The top-level expense categories that spent something in `month`, largest first, with their
 * subcategories added in (D8), and what each spent in the month before. A category that spent
 * nothing is left out, whatever it spent before; one whose refunds are larger has a minus sign and
 * no bar. All bars and markers share a scale, the largest amount or marker. `rows` and
 * `previousRows` are the rows of the scope shown.
 */
export function categorySpending(
  rows: CategoryTotal[],
  previousRows: CategoryTotal[],
  categories: Category[],
  month: string,
  locale: string,
): SpendingCategory[] {
  const sums = (list: CategoryTotal[]) => {
    const sum = new Map<string, number>();
    for (const row of list) if (row.categoryKind === 'expense') sum.set(row.categoryId, (sum.get(row.categoryId) ?? 0) + row.amountMinor);
    return sum;
  };
  const current = sums(rows.filter((row) => row.month === month));
  const previous = sums(previousRows);
  const collator = new Intl.Collator(locale);
  const largest = (a: { amountMinor: number; name: string; id: string }, b: { amountMinor: number; name: string; id: string }) =>
    b.amountMinor - a.amountMinor || collator.compare(a.name, b.name) || (a.id < b.id ? -1 : 1);

  const entries = categories
    .filter((category) => category.parentId === null && category.kind === 'expense')
    .map((category) => {
      const children = categories.filter((candidate) => candidate.parentId === category.id);
      const ids = [category.id, ...children.map((child) => child.id)];
      const total = (sum: Map<string, number>) => ids.reduce((all, id) => all + (sum.get(id) ?? 0), 0);
      return { category, children, amountMinor: total(current), previousMinor: total(previous) };
    })
    .filter((entry) => entry.amountMinor !== 0);

  const scale = Math.max(0, ...entries.flatMap((entry) => [entry.amountMinor, entry.previousMinor]));
  const percent = (minor: number) => (scale > 0 && minor > 0 ? round2((minor / scale) * 100) : 0);
  const line = (category: Category, amountMinor: number): SpendingLine => ({
    id: category.id,
    name: category.name,
    archived: category.archived,
    amountMinor,
    barPercent: percent(amountMinor),
  });

  return entries
    .map(({ category, children, amountMinor, previousMinor }) => {
      const subcategories = children
        .map((child) => line(child, current.get(child.id) ?? 0))
        .filter((child) => child.amountMinor !== 0)
        .sort(largest);
      const own = current.get(category.id) ?? 0;
      if (own !== 0 && subcategories.length > 0) {
        subcategories.push({ id: `${category.id}:own`, name: OWN_RECORDS_NAME, archived: false, amountMinor: own, barPercent: percent(own) });
      }
      return {
        ...line(category, amountMinor),
        className: colorClass(category),
        previousMinor,
        markerPercent: percent(previousMinor),
        subcategories,
      };
    })
    .sort(largest);
}

// ---- Where it went, on the dashboard (D13) ----

export interface WhereCategory extends SpendingCategory {
  /** A whole percent of what was spent. None for a category that is not above zero. */
  sharePercent: number | undefined;
  /** "€48.30 more", "€12.00 less" or "No change", against the month before. */
  changeText: string;
}

export interface WhereItWent {
  currency: string;
  categories: WhereCategory[];
  /** What was spent in other currencies this month, which does not count here. */
  elsewhere: OtherCurrency[];
}

/** The currency the dashboard shows when it has no menu: the base currency, or the first one the accounts use. */
export function defaultCurrency(accounts: Account[], baseCurrency: string): string | undefined {
  return currenciesOf(accounts, baseCurrency)[0];
}

/** "€48.30 more", "€12.00 less" or "No change". */
export function changeText(amountMinor: number, previousMinor: number, currency: string, locale: string): string {
  const difference = amountMinor - previousMinor;
  if (difference === 0) return 'No change';
  return `${formatMoney(Math.abs(difference), currency, locale)} ${difference > 0 ? 'more' : 'less'}`;
}

/**
 * The card's figures: this month's categories in one currency, each with its share and its change
 * against the month before (D13). The rows are of every account; the currency picks which count, and
 * what the other currencies spent is listed apart, as "not counted".
 */
export function whereItWent(
  rows: CategoryTotal[],
  previousRows: CategoryTotal[],
  categories: Category[],
  currency: string,
  month: string,
  locale: string,
): WhereItWent {
  const inCurrency = (list: CategoryTotal[]) => list.filter((row) => row.currency === currency);
  const spending = categorySpending(inCurrency(rows), inCurrency(previousRows), categories, month, locale);
  const positive = spending.reduce((sum, category) => sum + Math.max(0, category.amountMinor), 0);
  const others = new Map<string, number>();
  for (const row of rows) {
    if (row.month !== month || row.currency === currency || row.categoryKind !== 'expense') continue;
    others.set(row.currency, (others.get(row.currency) ?? 0) + row.amountMinor);
  }
  return {
    currency,
    categories: spending.map((category) => ({
      ...category,
      sharePercent: category.amountMinor > 0 && positive > 0 ? Math.round((category.amountMinor / positive) * 100) : undefined,
      changeText: changeText(category.amountMinor, category.previousMinor, currency, locale),
    })),
    elsewhere: [...others]
      .filter(([, amountMinor]) => amountMinor !== 0)
      .map(([code, amountMinor]) => ({ currency: code, amountMinor }))
      .sort((a, b) => (a.currency < b.currency ? -1 : 1)),
  };
}

// ---- Balance over time (D11) ----

/**
 * The total of the scope's accounts at the end of each date. No value for a date when none of them
 * had been opened yet: there is nothing to total, and the line starts at the first one that has.
 */
export function balanceSeries(balances: BalanceAt[], accountIds: Set<string>, dates: string[]): (number | undefined)[] {
  return dates.map((date) => {
    let total: number | undefined;
    for (const row of balances) {
      if (row.date === date && accountIds.has(row.accountId)) total = (total ?? 0) + row.balanceMinor;
    }
    return total;
  });
}

/** What the point `index` of the balance line says it is: the end of a month, or today. */
export function balancePointLabel(index: number, period: AnalyticsPeriod, today: string, locale: string): string {
  const month = index === 0 ? shiftMonth(period.months[0] ?? monthOf(today), -1) : period.months[index - 1];
  if (month === undefined) return '';
  return month === monthOf(today) ? `On ${formatDate(today, locale)}` : `End of ${formatMonth(month, locale)}`;
}

// ---- The axes (D12) ----

export interface Axis {
  /** One step between two labels, in minor units. */
  stepMinor: number;
  topMinor: number;
  /** Zero, or below it when a value is. */
  bottomMinor: number;
  /** From the bottom to the top, one for each step. */
  ticks: number[];
}

/** At most this many steps between the bottom and the top of an axis. */
const MAX_STEPS = 5;

/**
 * Steps of 1, 2 or 5 × 10ⁿ whole major units, the smallest with which at most five steps cover the
 * values (D12). The top is the largest value rounded up to a step, and at least one step; the bottom
 * is zero, or the lowest value rounded down to a step when it is below zero. Whole major units
 * only, so a label never needs decimals; integers only, so no amount passes through a float.
 */
export function axisSteps(maxMinor: number, minMinor: number, currency: string): Axis {
  const unit = 10 ** currencyMinorUnits(currency);
  const maxMajor = Math.max(0, Math.ceil(maxMinor / unit));
  const minMajor = Math.min(0, Math.floor(minMinor / unit));
  for (let magnitude = 1; ; magnitude *= 10) {
    for (const multiple of [1, 2, 5]) {
      const step = multiple * magnitude;
      const bottom = Math.floor(minMajor / step) * step || 0;
      const top = Math.max(Math.ceil(maxMajor / step) * step, bottom + step) || 0;
      if ((top - bottom) / step > MAX_STEPS) continue;
      const ticks: number[] = [];
      for (let value = bottom; value <= top; value += step) ticks.push(value * unit);
      return { stepMinor: step * unit, topMinor: top * unit, bottomMinor: bottom * unit, ticks };
    }
  }
}

/** Where a value stands on the axis, in percent from its bottom. */
export function axisPercent(valueMinor: number, axis: Axis): number {
  const span = axis.topMinor - axis.bottomMinor;
  return span === 0 ? 0 : round2(((Math.min(Math.max(valueMinor, axis.bottomMinor), axis.topMinor) - axis.bottomMinor) / span) * 100);
}

export interface LineGeometry {
  /** The line, in a 600 × 300 box, for a path that is stretched to fit. Empty with fewer than two points. */
  line: string;
  /** The same, closed down to the bottom, for the fill under it. */
  area: string;
  /** Each point's place in percent of the plot, from the left and from the top. None where there is no value. */
  points: ({ x: number; y: number } | undefined)[];
}

const BOX_WIDTH = 600;
const BOX_HEIGHT = 300;

/** The balance line for the values, which are spread evenly from left to right (D11). */
export function lineGeometry(values: (number | undefined)[], axis: Axis): LineGeometry {
  const last = Math.max(values.length - 1, 1);
  const points = values.map((value, index) =>
    value === undefined ? undefined : { x: round2((index / last) * 100), y: round2(100 - axisPercent(value, axis)) },
  );
  const placed = points.filter((point) => point !== undefined);
  const at = (point: { x: number; y: number }) => `${((point.x / 100) * BOX_WIDTH).toFixed(1)} ${((point.y / 100) * BOX_HEIGHT).toFixed(1)}`;
  const line = placed.length < 2 ? '' : placed.map((point, index) => `${index === 0 ? 'M' : 'L'}${at(point)}`).join(' ');
  const first = placed[0];
  const end = placed[placed.length - 1];
  const area =
    line === '' || !first || !end
      ? ''
      : `${line} L${((end.x / 100) * BOX_WIDTH).toFixed(1)} ${BOX_HEIGHT} L${((first.x / 100) * BOX_WIDTH).toFixed(1)} ${BOX_HEIGHT} Z`;
  return { line, area, points };
}
