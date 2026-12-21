import type { Budget, Category, CategoryTotal } from '@extracker/shared';
import { daysInMonth, formatDayMonth, formatMonthName, formatShortMonth, monthOf, monthRange, shiftMonth } from './dates.ts';
import { formatMoney, formatTotals } from './money.ts';

// Everything the Budgets tab and the dashboard card show, worked out from the budgets, the
// categories and the API's category totals, of which only the expense categories' count. Pure, so the views only draw it and the tests read it.
// Amounts are integers in minor units and stay so; only a bar's width is a fraction.

/** The months one request asks for: the one shown and the five before it, for the history. */
export const HISTORY_MONTHS = 6;

/**
 * The dates for `GET /api/category-totals` when `month` is shown: the first day of the first month to
 * the last day of `month`, whole months, so it serves the month, the summary and the history.
 */
export function spendingRange(month: string): { from: string; to: string } {
  return { from: monthRange(shiftMonth(month, 1 - HISTORY_MONTHS)).from, to: monthRange(month).to };
}

/**
 * Where the limit is on a bar, in percent of its track: 1 ÷ 1.3. The rest of the track is room for
 * spending over the limit, which is hatched (D14).
 */
export const LIMIT_PERCENT = 76.92;
/** The most that the hatch past the limit may take: the rest of the track. */
const MAX_OVER_PERCENT = 23;

const round2 = (n: number) => Math.round(n * 100) / 100;
const clamp = (n: number, low: number, high: number) => Math.min(Math.max(n, low), high);

/** n ÷ d rounded to the nearest whole number, halves up, in integers: both stay far below 2^53 here. */
function roundDiv(n: number, d: number): number {
  const rest = n % d;
  const whole = (n - rest) / d;
  return 2 * rest >= d ? whole + 1 : whole;
}

/** What one top-level expense category spent in one month in one currency, its subcategories included. */
export interface CategorySpent {
  month: string;
  categoryId: string;
  currency: string;
  amountMinor: number;
}

/**
 * What each top-level expense category spent, by month and currency (D8): each subcategory added to
 * its parent, and the rows of one category on several accounts added together. Income is left out.
 */
export function spentByCategory(rows: CategoryTotal[], categories: Category[]): CategorySpent[] {
  const parentOf = new Map(categories.map((category) => [category.id, category.parentId ?? category.id]));
  const sums = new Map<string, CategorySpent>();
  for (const row of rows) {
    if (row.categoryKind !== 'expense') continue;
    const categoryId = parentOf.get(row.categoryId) ?? row.categoryId;
    const key = `${row.month}|${categoryId}|${row.currency}`;
    const sum = sums.get(key);
    if (sum) sum.amountMinor += row.amountMinor;
    else sums.set(key, { month: row.month, categoryId, currency: row.currency, amountMinor: row.amountMinor });
  }
  return [...sums.values()];
}

/** What these categories spent in a month, in one currency. */
export function spentIn(spent: CategorySpent[], month: string, categoryIds: string[], currency: string): number {
  return spent
    .filter((row) => row.month === month && row.currency === currency && categoryIds.includes(row.categoryId))
    .reduce((total, row) => total + row.amountMinor, 0);
}

export interface OtherCurrency {
  currency: string;
  amountMinor: number;
}

/** What these categories spent in a month in the other currencies, which do not count against the limit (D3). */
export function spentElsewhere(spent: CategorySpent[], month: string, categoryIds: string[], currency: string): OtherCurrency[] {
  const sums = new Map<string, number>();
  for (const row of spent) {
    if (row.month !== month || row.currency === currency || !categoryIds.includes(row.categoryId)) continue;
    sums.set(row.currency, (sums.get(row.currency) ?? 0) + row.amountMinor);
  }
  return [...sums]
    .filter(([, amountMinor]) => amountMinor !== 0)
    .map(([code, amountMinor]) => ({ currency: code, amountMinor }))
    .sort((a, b) => (a.currency < b.currency ? -1 : 1));
}

/** Today's place in the month shown, when it is the current month. */
export interface MonthPace {
  today: string;
  /** The day of the month, today counting as passed (D12). */
  day: number;
  daysInMonth: number;
  /** The days after today. Zero on the last day. */
  daysLeft: number;
  /** The last day of the month, as a date. */
  lastDay: string;
  /** Where today's line stands on a bar, in percent of the track. */
  linePercent: number;
}

/** The pace of the current month; none for any other month, which has no line for today. */
export function paceOf(month: string, today: string): MonthPace | undefined {
  if (monthOf(today) !== month) return undefined;
  const days = daysInMonth(month);
  const day = Number(today.slice(8, 10));
  return {
    today,
    day,
    daysInMonth: days,
    daysLeft: days - day,
    lastDay: monthRange(month).to,
    linePercent: round2((day / days) * LIMIT_PERCENT),
  };
}

/** One slice of a bar: a category's share of what is spent, in its color. */
export interface BudgetPart {
  categoryId: string;
  className: string;
  offsetPercent: number;
  widthPercent: number;
}

/** One category of a budget, with what it spent in the month shown. */
export interface BudgetCategory {
  id: string;
  name: string;
  className: string;
  archived: boolean;
  spentMinor: number;
}

export type BudgetPlace = 'day-to-day' | 'fixed' | 'set-aside';

export interface BudgetLine {
  budget: Budget;
  place: BudgetPlace;
  /** Why it is set aside: it holds no categories, or every one is archived (D7). */
  setAsideReason: 'none' | 'archived' | undefined;
  /** Expenses less refunds of its categories in its currency. Negative when refunds are larger. */
  spentMinor: number;
  /** The limit less what is spent. Negative when it is over. */
  leftMinor: number;
  over: boolean;
  /** The colored part of the bar, and the hatch past the limit, in percent of the track. */
  fillPercent: number;
  overPercent: number;
  parts: BudgetPart[];
  categories: BudgetCategory[];
  /** What should be spent by the end of today, for a day-to-day budget in the current month. */
  paceMinor: number | undefined;
  /** Spent less `paceMinor`: above zero it is ahead of the month. */
  aheadMinor: number | undefined;
  /** Spending of its categories in other currencies this month, not counted. */
  elsewhere: OtherCurrency[];
}

export interface BudgetSummary {
  currency: string;
  limitMinor: number;
  spentMinor: number;
  /** Left over all the budgets shown, fixed costs included. */
  leftAllMinor: number;
  /** Left over the day-to-day budgets. */
  leftDayToDayMinor: number;
}

export interface BudgetMonth {
  month: string;
  pace: MonthPace | undefined;
  /** Every budget, in name order, set aside ones too: the selected one may be any of them. */
  lines: BudgetLine[];
  dayToDay: BudgetLine[];
  fixed: BudgetLine[];
  setAside: BudgetLine[];
  /** Per currency, over the budgets that are not set aside. */
  summary: BudgetSummary[];
}

function categoryClassName(category: Category): string {
  return `category-${category.color ?? 'slate'}`;
}

/** The bar's colored part and its hatch past the limit, as the design draws them (D14). */
function barWidths(spentMinor: number, limitMinor: number) {
  return {
    fillPercent: round2(clamp((Math.min(spentMinor, limitMinor) / limitMinor / 1.3) * 100, 0, LIMIT_PERCENT)),
    overPercent: round2(clamp((Math.max(0, spentMinor - limitMinor) / limitMinor / 1.3) * 100, 0, MAX_OVER_PERCENT)),
  };
}

/**
 * The colored part split by category, each in its own color. Refunds can make a category's spending
 * negative: it has no slice, and the rest share the colored part.
 */
function barParts(categories: BudgetCategory[], fillPercent: number): BudgetPart[] {
  const total = categories.reduce((sum, category) => sum + Math.max(0, category.spentMinor), 0);
  if (total === 0 || fillPercent === 0) return [];
  let offset = 0;
  const parts: BudgetPart[] = [];
  for (const category of categories) {
    if (category.spentMinor <= 0) continue;
    const width = round2((fillPercent * category.spentMinor) / total);
    parts.push({ categoryId: category.id, className: category.className, offsetPercent: round2(offset), widthPercent: width });
    offset += width;
  }
  return parts;
}

/** A budget's categories, by name, with what each spent in the month. Archived ones count, as they did. */
export function budgetCategories(
  budget: Budget,
  categories: Category[],
  spent: CategorySpent[],
  month: string,
  locale: string,
): BudgetCategory[] {
  const collator = new Intl.Collator(locale);
  return budget.categoryIds
    .map((id) => categories.find((category) => category.id === id))
    .filter((category): category is Category => category !== undefined)
    .map((category) => ({
      id: category.id,
      name: category.name,
      className: categoryClassName(category),
      archived: category.archived,
      spentMinor: spentIn(spent, month, [category.id], budget.currency),
    }))
    .sort((a, b) => collator.compare(a.name, b.name) || (a.id < b.id ? -1 : 1));
}

function lineOf(
  budget: Budget,
  categories: Category[],
  spent: CategorySpent[],
  month: string,
  pace: MonthPace | undefined,
  locale: string,
): BudgetLine {
  const held = budgetCategories(budget, categories, spent, month, locale);
  const setAsideReason = held.length === 0 ? 'none' : held.every((category) => category.archived) ? 'archived' : undefined;
  const spentMinor = spentIn(spent, month, budget.categoryIds, budget.currency);
  const { fillPercent, overPercent } = barWidths(spentMinor, budget.limitMinor);
  // A day-to-day budget is measured against today; it has no pace in another month than this one.
  const paceMinor =
    budget.type === 'day_to_day' && pace ? roundDiv(budget.limitMinor * pace.day, pace.daysInMonth) : undefined;
  return {
    budget,
    place: setAsideReason !== undefined ? 'set-aside' : budget.type === 'fixed' ? 'fixed' : 'day-to-day',
    setAsideReason,
    spentMinor,
    leftMinor: budget.limitMinor - spentMinor,
    over: spentMinor > budget.limitMinor,
    fillPercent,
    overPercent,
    parts: barParts(held, fillPercent),
    categories: held,
    paceMinor,
    aheadMinor: paceMinor === undefined ? undefined : spentMinor - paceMinor,
    elsewhere: spentElsewhere(spent, month, budget.categoryIds, budget.currency),
  };
}

function summaryOf(lines: BudgetLine[]): BudgetSummary[] {
  const sums = new Map<string, BudgetSummary>();
  for (const line of lines) {
    const { currency } = line.budget;
    const sum = sums.get(currency) ?? { currency, limitMinor: 0, spentMinor: 0, leftAllMinor: 0, leftDayToDayMinor: 0 };
    sum.limitMinor += line.budget.limitMinor;
    sum.spentMinor += line.spentMinor;
    sum.leftAllMinor += line.leftMinor;
    if (line.place === 'day-to-day') sum.leftDayToDayMinor += line.leftMinor;
    sums.set(currency, sum);
  }
  return [...sums.values()].sort((a, b) => (a.currency < b.currency ? -1 : 1));
}

/**
 * What the Budgets tab shows for one month. `spending` is the API's rows as they come, with
 * subcategories apart: they are added to their category here. Budgets are in name order.
 */
export function budgetMonth(
  budgets: Budget[],
  categories: Category[],
  spending: CategoryTotal[],
  month: string,
  today: string,
  locale: string,
): BudgetMonth {
  const collator = new Intl.Collator(locale);
  const spent = spentByCategory(spending, categories);
  const pace = paceOf(month, today);
  const lines = [...budgets]
    .sort((a, b) => collator.compare(a.name, b.name) || (a.id < b.id ? -1 : 1))
    .map((budget) => lineOf(budget, categories, spent, month, pace, locale));
  const shown = lines.filter((line) => line.place !== 'set-aside');
  return {
    month,
    pace,
    lines,
    dayToDay: lines.filter((line) => line.place === 'day-to-day'),
    fixed: lines.filter((line) => line.place === 'fixed'),
    setAside: lines.filter((line) => line.place === 'set-aside'),
    summary: summaryOf(shown),
  };
}

/**
 * The budget the page shows for the address: the one named, else the first day-to-day budget, the
 * first fixed one, the first set aside. None for an id that is not among the budgets, which the page
 * turns into a redirect, and none when there are no budgets.
 */
export function selectedBudget(month: BudgetMonth, id: string | undefined): BudgetLine | undefined {
  if (id !== undefined) return month.lines.find((line) => line.budget.id === id);
  return month.dayToDay[0] ?? month.fixed[0] ?? month.setAside[0];
}

/** "€428.60 of €500.00". */
export function spentOfText(line: BudgetLine, locale: string): string {
  const { currency, limitMinor } = line.budget;
  return `${formatMoney(line.spentMinor, currency, locale)} of ${formatMoney(limitMinor, currency, locale)}`;
}

/** "€71.40 left", or "€37.90 over" when it is over the limit. */
export function leftText(line: BudgetLine, locale: string): string {
  const { currency } = line.budget;
  return line.over
    ? `${formatMoney(line.spentMinor - line.budget.limitMinor, currency, locale)} over`
    : `${formatMoney(line.leftMinor, currency, locale)} left`;
}

/**
 * How a day-to-day budget stands against today: "€12.40 under today", "€3.10 ahead of today", or
 * "Over the limit". Nothing for a fixed cost and for a month that is not the current one.
 */
export function paceText(line: BudgetLine, locale: string): string {
  if (line.aheadMinor === undefined) return '';
  if (line.over) return 'Over the limit';
  const { currency } = line.budget;
  if (line.aheadMinor > 0) return `${formatMoney(line.aheadMinor, currency, locale)} ahead of today`;
  if (line.aheadMinor === 0) return 'On pace for today';
  return `${formatMoney(-line.aheadMinor, currency, locale)} under today`;
}

/** The amounts, one for each currency, as `formatTotals` writes them: "€3,280.00 and $50.00". */
export function amountsText(summary: BudgetSummary[], pick: (sum: BudgetSummary) => number, locale: string): string {
  return formatTotals(
    summary.map((sum) => ({ currency: sum.currency, balanceMinor: pick(sum) })),
    locale,
  );
}

/**
 * The line under "Left for day-to-day spending" (D12): what is left shared over the days after today,
 * rounded down. Only in the current month.
 */
export function perDayText(month: BudgetMonth, locale: string): string {
  const { pace } = month;
  if (!pace) return '';
  if (pace.daysLeft === 0) return 'Last day of the month';
  const days = `${pace.daysLeft} ${pace.daysLeft === 1 ? 'day' : 'days'}`;
  const until = formatDayMonth(pace.lastDay, locale);
  const left = month.summary.filter((sum) => sum.leftDayToDayMinor > 0);
  if (left.length === 0) return `Nothing left for the ${days} until ${until}`;
  const perDay = left.map((sum) => ({ currency: sum.currency, balanceMinor: Math.floor(sum.leftDayToDayMinor / pace.daysLeft) }));
  return `${formatTotals(perDay, locale)} a day for the ${days} until ${until}`;
}

/** One slice of a month's bar in the chart: a category's share of it, from the bottom, in its color. */
export interface HistoryPart {
  categoryId: string;
  className: string;
  bottomPercent: number;
  heightPercent: number;
}

export interface HistoryMonth {
  month: string;
  /** "Nov", under the bar. */
  shortLabel: string;
  /** "November", or "November so far" for the current month. */
  longLabel: string;
  spentMinor: number;
  /** The bar's height, in percent of the chart. */
  heightPercent: number;
  /** The bar split by category, which the chart draws for the month shown; the others are one color. */
  parts: HistoryPart[];
  current: boolean;
  over: boolean;
  /** "€28.60 over" or "€71.40 under" the limit. */
  diffText: string;
}

export interface BudgetHistory {
  /** Oldest first, ending with the month shown. */
  months: HistoryMonth[];
  /** Where the limit line is, in percent of the chart's height. */
  limitPercent: number;
}

/** A month's bar split by category, stacked from the bottom. Refunds beyond a category's spending give it no slice. */
function historyParts(held: BudgetCategory[], heightPercent: number): HistoryPart[] {
  const total = held.reduce((sum, category) => sum + Math.max(0, category.spentMinor), 0);
  if (total === 0 || heightPercent === 0) return [];
  let bottom = 0;
  const parts: HistoryPart[] = [];
  for (const category of held) {
    if (category.spentMinor <= 0) continue;
    const height = round2((heightPercent * category.spentMinor) / total);
    parts.push({ categoryId: category.id, className: category.className, bottomPercent: round2(bottom), heightPercent: height });
    bottom += height;
  }
  return parts;
}

/** The six months ending at `month`: what the budget spent in each, against its limit (D4: one limit for all). */
export function budgetHistory(budget: Budget, spending: CategoryTotal[], categories: Category[], month: string, today: string, locale: string): BudgetHistory {
  const spent = spentByCategory(spending, categories);
  const { limitMinor, currency } = budget;
  const list = Array.from({ length: HISTORY_MONTHS }, (_, i) => shiftMonth(month, i + 1 - HISTORY_MONTHS));
  const amounts = list.map((m) => spentIn(spent, m, budget.categoryIds, currency));
  // A little room above the tallest bar or the limit, as the design leaves.
  const top = Math.max(limitMinor, ...amounts) * 1.08;
  const currentMonth = monthOf(today);
  return {
    limitPercent: round2((limitMinor / top) * 100),
    months: list.map((m, i) => {
      const spentMinor = amounts[i] ?? 0;
      const over = spentMinor > limitMinor;
      const name = formatMonthName(m, locale);
      const heightPercent = round2(clamp((spentMinor / top) * 100, 0, 100));
      return {
        month: m,
        shortLabel: formatShortMonth(m, locale),
        longLabel: m === month && m === currentMonth ? `${name} so far` : name,
        spentMinor,
        heightPercent,
        parts: historyParts(budgetCategories(budget, categories, spent, m, locale), heightPercent),
        current: m === month,
        over,
        diffText: over
          ? `${formatMoney(spentMinor - limitMinor, currency, locale)} over`
          : `${formatMoney(limitMinor - spentMinor, currency, locale)} under`,
      };
    }),
  };
}

/** "Also $50.00 in USD, not counted.": spending of the budget's categories in other currencies (D3). */
export function elsewhereText(elsewhere: OtherCurrency[], locale: string): string {
  if (elsewhere.length === 0) return '';
  const amounts = formatTotals(
    elsewhere.map((other) => ({ currency: other.currency, balanceMinor: other.amountMinor })),
    locale,
  );
  const codes = new Intl.ListFormat(locale, { style: 'long', type: 'conjunction' }).format(elsewhere.map((other) => other.currency));
  return `Also ${amounts} in ${codes}, not counted.`;
}
