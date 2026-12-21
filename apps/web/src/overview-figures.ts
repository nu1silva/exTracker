import { currencyMinorUnits, type Account, type BalanceAt, type DailyTotal } from '@extracker/shared';
import { axisPercent, axisSteps, balanceSeries, type Axis } from './analytics-figures.ts';
import type { BudgetMonth, OtherCurrency } from './budget-figures.ts';
import { MONTH_PATTERN, daysInMonth, formatDayMonth, formatMonthName, monthOf, monthRange, shiftMonth } from './dates.ts';
import { formatMoney, formatTotals } from './money.ts';

// The dashboard's overview and "Spending against" card (phase 1.9): the figures the views draw, as
// pure functions of the API's rows, so the views only draw them and the tests read them. Amounts are
// integers in minor units and stay so; only a chart's coordinates are fractions.

const two = (n: number) => String(n).padStart(2, '0');
const round2 = (n: number) => Math.round(n * 100) / 100;

// ---- The month and the day, from the address (D1, D2, D3) ----

/** What the dashboard keeps in its address: the month shown and the day picked. Nothing is read as valid yet. */
export interface DashboardAddress {
  /** `2026-10`. */
  month: string | undefined;
  /** The day of the month, 1 to 31. */
  day: number | undefined;
}

/** Reads the address. Anything that is not valid is left out, so the page falls back to its defaults. */
export function readDashboardAddress(params: URLSearchParams): DashboardAddress {
  const month = params.get('month');
  const day = params.get('day');
  return {
    month: month !== null && MONTH_PATTERN.test(month) ? month : undefined,
    day: day !== null && /^[1-9]\d?$/.test(day) ? Number(day) : undefined,
  };
}

/** The address with the month or the day changed: `null` removes one, and anything else stays, the record drawer's parameters included. */
export function changeDashboardAddress(params: URLSearchParams, changes: { month?: string | null; day?: number | null }): URLSearchParams {
  const next = new URLSearchParams(params);
  if (changes.month === null) next.delete('month');
  else if (changes.month !== undefined) next.set('month', changes.month);
  if (changes.day === null) next.delete('day');
  else if (changes.day !== undefined) next.set('day', String(changes.day));
  return next;
}

/** The first month an account was opened in, `2026-03`. None without accounts. */
export function earliestMonth(accounts: Account[]): string | undefined {
  return accounts.map((account) => monthOf(account.openingDate)).sort()[0];
}

export interface DashboardMonth {
  /** The month shown, `2026-10`. */
  month: string;
  /** Today, which the current month ends at (D3). */
  today: string;
  isCurrent: boolean;
  /** The days that count: all of a past month, up to today in the current one. */
  countedDays: number;
  /** The last counted day, as a date. */
  lastDate: string;
  /** The day picked, from 1 to `countedDays`. */
  day: number;
  /** The month before, which the figures are compared with. */
  previousMonth: string;
  hasPrevious: boolean;
  hasNext: boolean;
}

/**
 * The month and the day to show (D1, D2, D3). A month that is not valid, after the current month or
 * before `earliest` is the current month, and a day that does not count is the last one that does.
 * `earliest` is the first month an account was opened in; with none, only the current month shows.
 */
export function dashboardMonth(address: DashboardAddress, earliest: string | undefined, today: string): DashboardMonth {
  const current = monthOf(today);
  const lowest = earliest !== undefined && earliest < current ? earliest : current;
  const month = address.month !== undefined && address.month >= lowest && address.month <= current ? address.month : current;
  const isCurrent = month === current;
  const countedDays = isCurrent ? Number(today.slice(8, 10)) : daysInMonth(month);
  const day = address.day !== undefined && address.day <= countedDays ? address.day : countedDays;
  return {
    month,
    today,
    isCurrent,
    countedDays,
    lastDate: `${month}-${two(countedDays)}`,
    day,
    previousMonth: shiftMonth(month, -1),
    hasPrevious: month > lowest,
    hasNext: month < current,
  };
}

/** The date of a day of the month shown. */
export function dateOfDay(shown: Pick<DashboardMonth, 'month'>, day: number): string {
  return `${shown.month}-${two(day)}`;
}

/**
 * The dates `GET /api/balances` is asked for (D6): the end of the month before, which the change
 * is measured from, and then each counted day. At most 32.
 */
export function overviewDates(shown: DashboardMonth): string[] {
  return [monthRange(shown.previousMonth).to, ...Array.from({ length: shown.countedDays }, (_, index) => dateOfDay(shown, index + 1))];
}

/** The dates `GET /api/daily-totals` is asked for (D5): the month before, whole, to the last counted day. At most 61 days apart. */
export function dailyRange(shown: DashboardMonth): { from: string; to: string } {
  return { from: monthRange(shown.previousMonth).from, to: shown.lastDate };
}

// ---- The overview (D7) ----

export interface OverviewDay {
  day: number;
  date: string;
  /** The total at the end of the day. None before any account was opened. */
  balanceMinor: number | undefined;
  inMinor: number;
  outMinor: number;
}

export interface Overview {
  currency: string;
  /** The counted days, in order. */
  days: OverviewDay[];
  /** The total at the end of the month before. */
  openingMinor: number | undefined;
  /** The total at the last counted day. */
  totalMinor: number | undefined;
  /** How much the total moved since the end of the month before. None when no account was open then. */
  changeMinor: number | undefined;
  /** Income, and expenses less refunds, of the counted days. Transfers are in neither (D7). */
  inMinor: number;
  outMinor: number;
  keptMinor: number;
  /** What accounts in other currencies hold on the last counted day, which does not count here (D4). */
  elsewhere: OtherCurrency[];
}

/**
 * The month's figures in one currency. The rows are of every account: the currency picks which
 * count. Archived accounts are in, as they keep their records. A total is the sum of the accounts
 * that were open on that day.
 */
export function overviewMonth(input: {
  shown: DashboardMonth;
  currency: string;
  accounts: Account[];
  balances: BalanceAt[];
  dailyTotals: DailyTotal[];
}): Overview {
  const { shown, currency, accounts, balances, dailyTotals } = input;
  const inCurrency = new Set(accounts.filter((account) => account.currency === currency).map((account) => account.id));
  const series = balanceSeries(balances, inCurrency, overviewDates(shown));
  const flows = new Map<string, { inMinor: number; outMinor: number }>();
  for (const row of dailyTotals) {
    if (row.currency !== currency || monthOf(row.date) !== shown.month) continue;
    const flow = flows.get(row.date) ?? { inMinor: 0, outMinor: 0 };
    flows.set(row.date, { inMinor: flow.inMinor + row.incomeMinor, outMinor: flow.outMinor + row.expenseMinor });
  }
  const days = Array.from({ length: shown.countedDays }, (_, index): OverviewDay => {
    const date = dateOfDay(shown, index + 1);
    const flow = flows.get(date);
    return { day: index + 1, date, balanceMinor: series[index + 1], inMinor: flow?.inMinor ?? 0, outMinor: flow?.outMinor ?? 0 };
  });
  const openingMinor = series[0];
  const totalMinor = series[shown.countedDays];
  const inMinor = days.reduce((sum, day) => sum + day.inMinor, 0);
  const outMinor = days.reduce((sum, day) => sum + day.outMinor, 0);

  const currencyOf = new Map(accounts.map((account) => [account.id, account.currency]));
  const others = new Map<string, number>();
  for (const row of balances) {
    const code = currencyOf.get(row.accountId);
    if (row.date !== shown.lastDate || code === undefined || code === currency) continue;
    others.set(code, (others.get(code) ?? 0) + row.balanceMinor);
  }
  return {
    currency,
    days,
    openingMinor,
    totalMinor,
    changeMinor: openingMinor !== undefined && totalMinor !== undefined ? totalMinor - openingMinor : undefined,
    inMinor,
    outMinor,
    keptMinor: inMinor - outMinor,
    elsewhere: [...others]
      .filter(([, amountMinor]) => amountMinor !== 0)
      .map(([code, amountMinor]) => ({ currency: code, amountMinor }))
      .sort((a, b) => (a.currency < b.currency ? -1 : 1)),
  };
}

/** "€1,198.98 more than at the end of October". Nothing when no account was open at the end of the month before. */
export function changeSentence(overview: Overview, previousMonth: string, locale: string): string {
  const { changeMinor } = overview;
  if (changeMinor === undefined) return '';
  const name = formatMonthName(previousMonth, locale);
  if (changeMinor === 0) return `The same as at the end of ${name}`;
  return `${formatMoney(Math.abs(changeMinor), overview.currency, locale)} ${changeMinor > 0 ? 'more' : 'less'} than at the end of ${name}`;
}

/** "Kept so far" for the month that is not over, "Kept" for a past one; "Short" when below zero, with the amount without its sign. */
export function keptFact(overview: Overview, isCurrent: boolean, locale: string): { label: string; amount: string } {
  const short = overview.keptMinor < 0;
  const word = short ? 'Short' : 'Kept';
  return {
    label: isCurrent ? `${word} so far` : word,
    amount: formatMoney(Math.abs(overview.keptMinor), overview.currency, locale),
  };
}

/**
 * The fourth fact (D8): what is left over the day-to-day budgets in this currency, with what that
 * is a day until the end of the month. Only in the current month, and only when there is a
 * day-to-day budget in the currency.
 */
export function leftForDayToDay(budgets: BudgetMonth, currency: string, locale: string): { label: string; amountMinor: number } | undefined {
  const { pace } = budgets;
  const summary = budgets.summary.find((sum) => sum.currency === currency);
  if (!pace || !summary || !budgets.dayToDay.some((line) => line.budget.currency === currency)) return undefined;
  const amountMinor = summary.leftDayToDayMinor;
  if (pace.daysLeft === 0) return { label: 'Left for day-to-day, last day of the month', amountMinor };
  if (amountMinor <= 0) return { label: 'Left for day-to-day', amountMinor };
  const perDay = formatMoney(Math.floor(amountMinor / pace.daysLeft), currency, locale);
  return { label: `Left for day-to-day, ${perDay} a day until ${formatDayMonth(pace.lastDay, locale)}`, amountMinor };
}

/** "Also $842.40 in USD, not counted." */
export function balanceElsewhereText(elsewhere: OtherCurrency[], locale: string): string {
  if (elsewhere.length === 0) return '';
  const amounts = formatTotals(
    elsewhere.map((other) => ({ currency: other.currency, balanceMinor: other.amountMinor })),
    locale,
  );
  const codes = new Intl.ListFormat(locale, { style: 'long', type: 'conjunction' }).format(elsewhere.map((other) => other.currency));
  return `Also ${amounts} in ${codes}, not counted.`;
}

// ---- The balance line (D8) ----

/** Where the plot starts and ends, in percent, so a line at the top or the bottom of the axis is not cut. */
const PLOT_PADDING = 6;
/** At most this many steps between the bottom and the top of the balance axis. */
const MAX_BALANCE_STEPS = 4;

/**
 * Steps of 1, 2 or 5 × 10ⁿ whole major units, the smallest with which at most four steps cover the
 * values. Unlike Analytics' axis it does not start at zero: a month moves a balance by a little, and
 * from zero the line would look flat (D8). The bottom is the lowest value rounded down to a step,
 * and the top the highest rounded up, and at least one step above the bottom.
 */
export function balanceAxis(values: (number | undefined)[], currency: string): Axis {
  const known = values.filter((value) => value !== undefined);
  if (known.length === 0) return axisSteps(0, 0, currency);
  const unit = 10 ** currencyMinorUnits(currency);
  const minMajor = Math.floor(Math.min(...known) / unit);
  const maxMajor = Math.ceil(Math.max(...known) / unit);
  for (let magnitude = 1; ; magnitude *= 10) {
    for (const multiple of [1, 2, 5]) {
      const step = multiple * magnitude;
      const bottom = Math.floor(minMajor / step) * step || 0;
      const top = Math.max(Math.ceil(maxMajor / step) * step, bottom + step) || 0;
      if ((top - bottom) / step > MAX_BALANCE_STEPS) continue;
      const ticks: number[] = [];
      for (let value = bottom; value <= top; value += step) ticks.push(value * unit);
      return { stepMinor: step * unit, topMinor: top * unit, bottomMinor: bottom * unit, ticks };
    }
  }
}

/** A value's height on the plot, in percent from the top, with the padding. */
function plotY(valueMinor: number, axis: Axis): number {
  return round2(100 - (PLOT_PADDING + ((100 - 2 * PLOT_PADDING) * axisPercent(valueMinor, axis)) / 100));
}

export interface StepChart {
  axis: Axis;
  /** The columns of the plot, one for each day of the month, counted or not. */
  columns: number;
  /** The line, in a box that is `columns` wide and 100 high, stretched to fit. Empty without a balance. */
  path: string;
  gridlines: { valueMinor: number; y: number }[];
  /** The picked day's column: its left edge and width, in percent of the plot. */
  band: { x: number; width: number };
  /** The dot in the middle of the picked day's step, in percent. None when it has no balance. */
  dot: { x: number; y: number } | undefined;
}

/**
 * The balance line (D8): the total at the end of the month before, then one flat step for each
 * counted day over that day's column, as the design draws it. The days after today have none.
 */
export function stepChart(overview: Overview, shown: DashboardMonth): StepChart {
  const values = [overview.openingMinor, ...overview.days.map((day) => day.balanceMinor)];
  const axis = balanceAxis(values, overview.currency);
  const columns = daysInMonth(shown.month);
  let path = overview.openingMinor === undefined ? '' : `M0 ${plotY(overview.openingMinor, axis)}`;
  overview.days.forEach((day, index) => {
    if (day.balanceMinor === undefined) return;
    const y = plotY(day.balanceMinor, axis);
    path += path === '' ? `M${index} ${y} H${index + 1}` : ` V${y} H${index + 1}`;
  });
  const picked = overview.days[shown.day - 1]?.balanceMinor;
  return {
    axis,
    columns,
    path,
    gridlines: axis.ticks.map((valueMinor) => ({ valueMinor, y: plotY(valueMinor, axis) })),
    band: { x: round2(((shown.day - 1) / columns) * 100), width: round2(100 / columns) },
    dot: picked === undefined ? undefined : { x: round2(((shown.day - 0.5) / columns) * 100), y: plotY(picked, axis) },
  };
}

// ---- Spending against the month before (D9) ----

/** What was spent up to the end of each of the first `days` days of the month, in one currency. Refunds lower it. */
export function runningTotals(rows: DailyTotal[], currency: string, month: string, days: number): number[] {
  const byDay = new Array<number>(days).fill(0);
  for (const row of rows) {
    if (row.currency !== currency || monthOf(row.date) !== month) continue;
    const day = Number(row.date.slice(8, 10));
    if (day >= 1 && day <= days) byDay[day - 1] = (byDay[day - 1] ?? 0) + row.expenseMinor;
  }
  let total = 0;
  return byDay.map((spent) => (total += spent));
}

export interface SpendingAgainst {
  currency: string;
  month: string;
  previousMonth: string;
  /** The columns of the plot: the days of the longer of the two months. */
  columns: number;
  axis: Axis;
  /** Each line, in a box that is `columns - 1` wide and 100 high, stretched to fit. */
  nowPath: string;
  previousPath: string;
  gridlines: { valueMinor: number; y: number }[];
  /** The day picked, with what the month had spent by its end, and the month before by the same day. */
  day: number;
  nowMinor: number;
  previousMinor: number;
  /** Positive when this month has spent more. */
  differenceMinor: number;
  dot: { x: number; y: number };
  /** Nothing was spent in either month, so there is nothing to compare. */
  empty: boolean;
  /** The days named under the plot, 1, 8, 15, 22 and the last, with their place in percent. */
  dayLabels: { day: number; x: number }[];
}

/** The path of a line through the values, a point for each day, in a box `columns - 1` wide and 100 high. */
function runningPath(values: number[], axis: Axis): string {
  return values.map((value, index) => `${index === 0 ? 'M' : 'L'}${index} ${round2(100 - axisPercent(value, axis))}`).join(' ');
}

/**
 * Both running totals and the picked day's comparison (D9). The month before is whole; the month
 * shown stops at its last counted day. When the month before is shorter than the day picked, its
 * last day is the one to compare with.
 */
export function spendingAgainst(rows: DailyTotal[], currency: string, shown: DashboardMonth): SpendingAgainst {
  const previousDays = daysInMonth(shown.previousMonth);
  const now = runningTotals(rows, currency, shown.month, shown.countedDays);
  const previous = runningTotals(rows, currency, shown.previousMonth, previousDays);
  const columns = Math.max(daysInMonth(shown.month), previousDays);
  const axis = axisSteps(Math.max(0, ...now, ...previous), Math.min(0, ...now, ...previous), currency);
  const nowMinor = now[shown.day - 1] ?? 0;
  const previousMinor = previous[Math.min(shown.day, previousDays) - 1] ?? 0;
  const span = Math.max(columns - 1, 1);
  const days = [1, 8, 15, 22, columns];
  return {
    currency,
    month: shown.month,
    previousMonth: shown.previousMonth,
    columns,
    axis,
    nowPath: runningPath(now, axis),
    previousPath: runningPath(previous, axis),
    gridlines: axis.ticks.map((valueMinor) => ({ valueMinor, y: round2(100 - axisPercent(valueMinor, axis)) })),
    day: shown.day,
    nowMinor,
    previousMinor,
    differenceMinor: nowMinor - previousMinor,
    dot: { x: round2(((shown.day - 1) / span) * 100), y: round2(100 - axisPercent(nowMinor, axis)) },
    empty: [...now, ...previous].every((total) => total === 0),
    dayLabels: days.map((day) => ({ day, x: round2(((day - 1) / span) * 100) })),
  };
}

/** "€111.65 less", "€48.30 more" or "Same as October". */
export function spendingHeadline(figures: SpendingAgainst, locale: string): string {
  if (figures.differenceMinor === 0) return `Same as ${formatMonthName(figures.previousMonth, locale)}`;
  const amount = formatMoney(Math.abs(figures.differenceMinor), figures.currency, locale);
  return `${amount} ${figures.differenceMinor < 0 ? 'less' : 'more'}`;
}

/** "By 25 November: €2,249.35 now, €2,361.00 in October". */
export function spendingSentence(figures: SpendingAgainst, locale: string): string {
  const money = (minor: number) => formatMoney(minor, figures.currency, locale);
  const by = formatDayMonth(`${figures.month}-${two(figures.day)}`, locale);
  return `By ${by}: ${money(figures.nowMinor)} now, ${money(figures.previousMinor)} in ${formatMonthName(figures.previousMonth, locale)}`;
}
