import { describe, expect, it } from 'vitest';
import type { Budget, Category, CategoryTotal } from '@extracker/shared';
import {
  HISTORY_MONTHS,
  LIMIT_PERCENT,
  amountsText,
  budgetCategories,
  budgetHistory,
  budgetMonth,
  elsewhereText,
  leftText,
  paceOf,
  paceText,
  perDayText,
  selectedBudget,
  spendingRange,
  spentByCategory,
  spentElsewhere,
  spentIn,
  spentOfText,
} from '../src/budget-figures.ts';

const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const LOCALE = 'en-IE';
const TODAY = '2026-11-25';
const MONTH = '2026-11';

function category(n: number, name: string, color: Category['color'], extra: Partial<Category> = {}): Category {
  return { id: id(n), parentId: null, name, kind: 'expense', color, archived: false, ...extra };
}
const food = category(1, 'Food', 'orange');
const groceries = category(2, 'Groceries', null, { parentId: food.id });
const transport = category(3, 'Transport', 'green');
const rent = category(4, 'Rent', 'purple');
const old = category(5, 'Old hobby', 'pink', { archived: true });
const categories = [food, groceries, transport, rent, old];

function budget(n: number, name: string, categoryIds: string[], limitMinor: number, type: Budget['type'], currency = 'EUR'): Budget {
  return { id: id(100 + n), name, categoryIds, limitMinor, currency, type };
}
const eating = budget(1, 'Eating', [food.id], 50000, 'day_to_day');
const moving = budget(2, 'Getting around', [transport.id], 20000, 'day_to_day');
const housing = budget(3, 'Housing', [rent.id], 90000, 'fixed');
const hobby = budget(4, 'Old things', [old.id], 10000, 'day_to_day');
const empty = budget(5, 'Nothing yet', [], 5000, 'day_to_day');
const budgets = [housing, empty, moving, hobby, eating];

// The API's rows come one per account. Most tests need one account a currency.
const ING = id(200);
const WISE = id(201);
const row = (month: string, category: Category, amountMinor: number, currency = 'EUR', accountId = currency === 'EUR' ? ING : WISE): CategoryTotal => ({
  month,
  accountId,
  currency,
  categoryKind: category.kind,
  categoryId: category.id,
  amountMinor,
});
const spending: CategoryTotal[] = [
  row(MONTH, groceries, 30000),
  row(MONTH, food, 12860),
  row(MONTH, food, 5000, 'USD'),
  row(MONTH, transport, 25000),
  row(MONTH, rent, 80000),
  row(MONTH, old, 1000),
  row('2026-10', food, 10000),
];

const november = () => budgetMonth(budgets, categories, spending, MONTH, TODAY, LOCALE);
const lineOf = (name: string) => {
  const line = november().lines.find((l) => l.budget.name === name);
  if (!line) throw new Error(`no budget ${name}`);
  return line;
};

describe('spendingRange', () => {
  it('asks for the month shown and the five before it, whole, from the first day to the last', () => {
    expect(HISTORY_MONTHS).toBe(6);
    expect(spendingRange('2026-11')).toEqual({ from: '2026-06-01', to: '2026-11-30' });
    expect(spendingRange('2026-03')).toEqual({ from: '2025-10-01', to: '2026-03-31' });
    expect(spendingRange('2026-12')).toEqual({ from: '2026-07-01', to: '2026-12-31' });
    expect(spendingRange('2024-02')).toEqual({ from: '2023-09-01', to: '2024-02-29' });
  });
});

describe('spentByCategory', () => {
  it('adds a subcategory to its category, in the same month and currency', () => {
    const sums = spentByCategory(spending, categories);
    expect(spentIn(sums, MONTH, [food.id], 'EUR')).toBe(42860);
    expect(spentIn(sums, MONTH, [food.id], 'USD')).toBe(5000);
    expect(spentIn(sums, '2026-10', [food.id], 'EUR')).toBe(10000);
    expect(sums.some((r) => r.categoryId === groceries.id)).toBe(false);
  });

  it('adds the rows of one category on several accounts in one currency, and keeps currencies apart', () => {
    const other = id(202);
    const sums = spentByCategory([row(MONTH, food, 100), row(MONTH, food, 20, 'EUR', other), row(MONTH, groceries, 3, 'EUR', other), row(MONTH, food, 7, 'USD')], categories);
    expect(sums).toEqual([
      { month: MONTH, categoryId: food.id, currency: 'EUR', amountMinor: 123 },
      { month: MONTH, categoryId: food.id, currency: 'USD', amountMinor: 7 },
    ]);
  });

  it('leaves income out, which no budget counts', () => {
    const salary = category(6, 'Salary', null, { kind: 'income' });
    const sums = spentByCategory([row(MONTH, salary, 500000), row(MONTH, food, 100)], [...categories, salary]);
    expect(sums).toEqual([{ month: MONTH, categoryId: food.id, currency: 'EUR', amountMinor: 100 }]);
  });

  it('leaves the rows it was given as they were', () => {
    const rows = [row(MONTH, groceries, 100), row(MONTH, food, 200)];
    spentByCategory(rows, categories);
    expect(rows).toEqual([row(MONTH, groceries, 100), row(MONTH, food, 200)]);
  });

  it('keeps a row of a category it does not know', () => {
    const unknown = row(MONTH, category(99, 'Gone', 'slate'), 7);
    expect(spentByCategory([unknown], categories)).toEqual([{ month: MONTH, categoryId: id(99), currency: 'EUR', amountMinor: 7 }]);
  });
});

describe('spentIn and spentElsewhere', () => {
  const sums = spentByCategory(spending, categories);

  it('counts only the categories, month and currency asked for', () => {
    expect(spentIn(sums, MONTH, [food.id, transport.id], 'EUR')).toBe(67860);
    expect(spentIn(sums, MONTH, [], 'EUR')).toBe(0);
    expect(spentIn(sums, '2026-09', [food.id], 'EUR')).toBe(0);
  });

  it('lists the other currencies apart, by code', () => {
    expect(spentElsewhere(sums, MONTH, [food.id], 'EUR')).toEqual([{ currency: 'USD', amountMinor: 5000 }]);
    expect(spentElsewhere(sums, MONTH, [transport.id], 'EUR')).toEqual([]);
    const more = [...sums, { month: MONTH, categoryId: food.id, currency: 'CAD', amountMinor: 100 }, { month: MONTH, categoryId: transport.id, currency: 'USD', amountMinor: 50 }];
    expect(spentElsewhere(more, MONTH, [food.id, transport.id], 'EUR')).toEqual([
      { currency: 'CAD', amountMinor: 100 },
      { currency: 'USD', amountMinor: 5050 },
    ]);
  });

  it('leaves out a currency that adds up to nothing', () => {
    const net = [
      { month: MONTH, categoryId: food.id, currency: 'USD', amountMinor: 500 },
      { month: MONTH, categoryId: food.id, currency: 'USD', amountMinor: -500 },
    ];
    expect(spentElsewhere(net, MONTH, [food.id], 'EUR')).toEqual([]);
  });
});

describe('paceOf', () => {
  it('knows today in the current month only', () => {
    expect(paceOf('2026-11', '2026-11-25')).toEqual({ today: '2026-11-25', day: 25, daysInMonth: 30, daysLeft: 5, lastDay: '2026-11-30', linePercent: 64.1 });
    expect(paceOf('2026-10', '2026-11-25')).toBeUndefined();
    expect(paceOf('2026-12', '2026-11-25')).toBeUndefined();
    expect(paceOf('2025-11', '2026-11-25')).toBeUndefined();
  });

  it('counts today as passed, and has no days left on the last day', () => {
    expect(paceOf('2026-11', '2026-11-30')).toMatchObject({ day: 30, daysLeft: 0, linePercent: LIMIT_PERCENT });
    expect(paceOf('2026-11', '2026-11-01')).toMatchObject({ day: 1, daysLeft: 29 });
    expect(paceOf('2026-02', '2026-02-28')).toMatchObject({ daysInMonth: 28, daysLeft: 0 });
    expect(paceOf('2028-02', '2028-02-28')).toMatchObject({ daysInMonth: 29, daysLeft: 1 });
  });
});

describe('budgetMonth', () => {
  it('puts each budget in its place, in name order', () => {
    const shown = november();
    expect(shown.lines.map((l) => l.budget.name)).toEqual(['Eating', 'Getting around', 'Housing', 'Nothing yet', 'Old things']);
    expect(shown.dayToDay.map((l) => l.budget.name)).toEqual(['Eating', 'Getting around']);
    expect(shown.fixed.map((l) => l.budget.name)).toEqual(['Housing']);
    expect(shown.setAside.map((l) => l.budget.name)).toEqual(['Nothing yet', 'Old things']);
  });

  it('sets aside a budget with no category, or with only archived ones (D7)', () => {
    expect(lineOf('Nothing yet')).toMatchObject({ place: 'set-aside', setAsideReason: 'none' });
    expect(lineOf('Old things')).toMatchObject({ place: 'set-aside', setAsideReason: 'archived' });
    expect(lineOf('Eating').setAsideReason).toBeUndefined();
  });

  it('keeps counting an archived category in a budget that has an active one too', () => {
    const mixed = budget(6, 'Mixed', [food.id, old.id], 50000, 'day_to_day');
    const shown = budgetMonth([mixed], categories, spending, MONTH, TODAY, LOCALE);
    expect(shown.lines[0]).toMatchObject({ place: 'day-to-day', spentMinor: 43860 });
    expect(shown.lines[0]?.categories.map((c) => [c.name, c.archived])).toEqual([['Food', false], ['Old hobby', true]]);
  });

  it('counts what the categories and their subcategories spent, in the budget currency', () => {
    expect(lineOf('Eating')).toMatchObject({ spentMinor: 42860, leftMinor: 7140, over: false });
    expect(lineOf('Getting around')).toMatchObject({ spentMinor: 25000, leftMinor: -5000, over: true });
    expect(lineOf('Housing')).toMatchObject({ spentMinor: 80000, leftMinor: 10000, over: false });
    expect(lineOf('Old things')).toMatchObject({ spentMinor: 1000 });
  });

  it('counts only the month asked for', () => {
    const october = budgetMonth(budgets, categories, spending, '2026-10', TODAY, LOCALE);
    expect(october.lines.find((l) => l.budget.name === 'Eating')).toMatchObject({ spentMinor: 10000, leftMinor: 40000 });
    expect(october.lines.find((l) => l.budget.name === 'Housing')).toMatchObject({ spentMinor: 0 });
  });

  it('is not over at exactly the limit', () => {
    const at = budgetMonth([housing], categories, [row(MONTH, rent, 90000)], MONTH, TODAY, LOCALE).lines[0];
    expect(at).toMatchObject({ over: false, leftMinor: 0, fillPercent: LIMIT_PERCENT, overPercent: 0 });
    const past = budgetMonth([housing], categories, [row(MONTH, rent, 90001)], MONTH, TODAY, LOCALE).lines[0];
    expect(past).toMatchObject({ over: true, leftMinor: -1 });
  });

  it('keeps spending in another currency out of the limit and lists it (D3)', () => {
    expect(lineOf('Eating').elsewhere).toEqual([{ currency: 'USD', amountMinor: 5000 }]);
    expect(lineOf('Eating').spentMinor).toBe(42860);
    expect(lineOf('Housing').elsewhere).toEqual([]);
  });

  it('sums the budgets that are not set aside, for each currency', () => {
    const shown = november();
    expect(shown.summary).toEqual([
      { currency: 'EUR', limitMinor: 160000, spentMinor: 147860, leftAllMinor: 12140, leftDayToDayMinor: 2140 },
    ]);
  });

  it('keeps a currency of its own in the summary', () => {
    const dollars = budget(7, 'Dollars', [transport.id], 10000, 'day_to_day', 'USD');
    const shown = budgetMonth([eating, dollars], categories, [row(MONTH, food, 100), row(MONTH, transport, 400, 'USD')], MONTH, TODAY, LOCALE);
    expect(shown.summary.map((s) => [s.currency, s.limitMinor, s.spentMinor, s.leftAllMinor])).toEqual([
      ['EUR', 50000, 100, 49900],
      ['USD', 10000, 400, 9600],
    ]);
  });

  it('has no summary and no lines without budgets', () => {
    const none = budgetMonth([], categories, spending, MONTH, TODAY, LOCALE);
    expect(none).toMatchObject({ lines: [], dayToDay: [], fixed: [], setAside: [], summary: [] });
  });

  it('does not change the budgets it was given', () => {
    const copy = structuredClone(budgets);
    budgetMonth(budgets, categories, spending, MONTH, TODAY, LOCALE);
    expect(budgets).toEqual(copy);
  });
});

describe('the bar of a budget', () => {
  it('fills the part of the track before the limit by what is spent', () => {
    expect(lineOf('Eating')).toMatchObject({ fillPercent: 65.94, overPercent: 0 });
    expect(lineOf('Housing')).toMatchObject({ fillPercent: 68.38, overPercent: 0 });
  });

  it('stops the fill at the limit and hatches what is over it', () => {
    expect(lineOf('Getting around')).toMatchObject({ fillPercent: LIMIT_PERCENT, overPercent: 19.23 });
  });

  it('hatches no more than the room the track has', () => {
    const wild = budgetMonth([moving], categories, [row(MONTH, transport, 2_000_000)], MONTH, TODAY, LOCALE).lines[0];
    expect(wild).toMatchObject({ fillPercent: LIMIT_PERCENT, overPercent: 23 });
  });

  it('draws nothing for nothing spent, or for refunds that exceed the spending', () => {
    const none = budgetMonth([eating], categories, [], MONTH, TODAY, LOCALE).lines[0];
    expect(none).toMatchObject({ fillPercent: 0, overPercent: 0, parts: [], spentMinor: 0, leftMinor: 50000 });
    const refunded = budgetMonth([eating], categories, [row(MONTH, food, -500)], MONTH, TODAY, LOCALE).lines[0];
    expect(refunded).toMatchObject({ fillPercent: 0, overPercent: 0, parts: [], spentMinor: -500, leftMinor: 50500, over: false });
  });

  it('splits the fill by category, each in its own color, side by side', () => {
    const daily = budget(8, 'Daily', [transport.id, food.id], 100000, 'day_to_day');
    const line = budgetMonth([daily], categories, spending, MONTH, TODAY, LOCALE).lines[0];
    expect(line?.fillPercent).toBe(52.2);
    expect(line?.parts.map((p) => p.className)).toEqual(['category-orange', 'category-green']);
    const [first, second] = line?.parts ?? [];
    expect(first?.offsetPercent).toBe(0);
    expect(second?.offsetPercent).toBe(first?.widthPercent);
    expect((first?.widthPercent ?? 0) + (second?.widthPercent ?? 0)).toBeCloseTo(52.2, 1);
    expect(first?.widthPercent).toBeGreaterThan(second?.widthPercent ?? 0);
  });

  it('gives a category with refunds beyond its spending no slice', () => {
    const daily = budget(8, 'Daily', [transport.id, food.id], 100000, 'day_to_day');
    const rows = [row(MONTH, food, -300), row(MONTH, transport, 1000)];
    const line = budgetMonth([daily], categories, rows, MONTH, TODAY, LOCALE).lines[0];
    expect(line?.parts.map((p) => p.categoryId)).toEqual([transport.id]);
    expect(line?.spentMinor).toBe(700);
  });

  it('lists the categories by name with what each spent, subcategories added', () => {
    const daily = budget(8, 'Daily', [transport.id, food.id, old.id], 100000, 'day_to_day');
    expect(budgetCategories(daily, categories, spentByCategory(spending, categories), MONTH, LOCALE)).toEqual([
      { id: food.id, name: 'Food', className: 'category-orange', archived: false, spentMinor: 42860 },
      { id: old.id, name: 'Old hobby', className: 'category-pink', archived: true, spentMinor: 1000 },
      { id: transport.id, name: 'Transport', className: 'category-green', archived: false, spentMinor: 25000 },
    ]);
  });

  it('skips a category that is not in the list, as one deleted a moment ago', () => {
    const stale = budget(9, 'Stale', [food.id, id(98)], 1000, 'day_to_day');
    expect(budgetCategories(stale, categories, [], MONTH, LOCALE).map((c) => c.name)).toEqual(['Food']);
  });
});

describe('pace', () => {
  it('measures a day-to-day budget against today in the current month', () => {
    expect(lineOf('Eating')).toMatchObject({ paceMinor: 41667, aheadMinor: 1193 });
    expect(lineOf('Getting around')).toMatchObject({ paceMinor: 16667, aheadMinor: 8333 });
  });

  it('has none for a fixed cost, nor in another month', () => {
    expect(lineOf('Housing')).toMatchObject({ paceMinor: undefined, aheadMinor: undefined });
    const october = budgetMonth(budgets, categories, spending, '2026-10', TODAY, LOCALE);
    for (const line of october.lines) expect(line.paceMinor, line.budget.name).toBeUndefined();
    expect(october.pace).toBeUndefined();
  });

  it('rounds to the nearest minor unit, halves up, in integers', () => {
    const at = (limitMinor: number, today: string, month = monthOfDay(today)) =>
      budgetMonth([{ ...eating, limitMinor }], categories, [], month, today, LOCALE).lines[0]?.paceMinor;
    expect(at(10000, '2026-11-01')).toBe(333); // 333.33
    expect(at(10000, '2026-11-02')).toBe(667); // 666.67
    expect(at(3, '2026-11-10')).toBe(1); // 1.0
    expect(at(3, '2026-02-14')).toBe(2); // 1.5, halves up
    expect(at(1, '2026-11-15')).toBe(1); // 0.5, halves up
    expect(at(1, '2026-11-14')).toBe(0); // 0.467
    expect(at(10 ** 13 - 1, '2026-11-30')).toBe(10 ** 13 - 1); // the whole limit on the last day, no float drift
    expect(at(10 ** 13 - 1, '2026-12-31')).toBe(10 ** 13 - 1);
  });
});

function monthOfDay(day: string) {
  return day.slice(0, 7);
}

describe('selectedBudget', () => {
  it('takes the budget named in the address', () => {
    expect(selectedBudget(november(), housing.id)?.budget.name).toBe('Housing');
    expect(selectedBudget(november(), empty.id)?.budget.name).toBe('Nothing yet');
  });

  it('takes the first day-to-day budget when none is named, else the first fixed, else the first set aside', () => {
    expect(selectedBudget(november(), undefined)?.budget.name).toBe('Eating');
    const onlyFixed = budgetMonth([housing, empty], categories, spending, MONTH, TODAY, LOCALE);
    expect(selectedBudget(onlyFixed, undefined)?.budget.name).toBe('Housing');
    const onlyAside = budgetMonth([empty, hobby], categories, spending, MONTH, TODAY, LOCALE);
    expect(selectedBudget(onlyAside, undefined)?.budget.name).toBe('Nothing yet');
  });

  it('finds none for an id that is not a budget, and for no budgets', () => {
    expect(selectedBudget(november(), id(999))).toBeUndefined();
    expect(selectedBudget(budgetMonth([], categories, [], MONTH, TODAY, LOCALE), undefined)).toBeUndefined();
  });
});

describe('the texts', () => {
  it('writes what is spent of the limit, and what is left or over', () => {
    expect(spentOfText(lineOf('Eating'), LOCALE)).toBe('€428.60 of €500.00');
    expect(leftText(lineOf('Eating'), LOCALE)).toBe('€71.40 left');
    expect(leftText(lineOf('Getting around'), LOCALE)).toBe('€50.00 over');
    expect(leftText(budgetMonth([housing], categories, [row(MONTH, rent, 90000)], MONTH, TODAY, LOCALE).lines[0]!, LOCALE)).toBe('€0.00 left');
  });

  it('writes the pace against today, ahead or under', () => {
    expect(paceText(lineOf('Eating'), LOCALE)).toBe('€11.93 ahead of today');
    expect(paceText(lineOf('Getting around'), LOCALE)).toBe('Over the limit');
    const under = budgetMonth([eating], categories, [row(MONTH, food, 40000)], MONTH, TODAY, LOCALE).lines[0]!;
    expect(paceText(under, LOCALE)).toBe('€16.67 under today');
    const level = budgetMonth([eating], categories, [row(MONTH, food, 41667)], MONTH, TODAY, LOCALE).lines[0]!;
    expect(paceText(level, LOCALE)).toBe('On pace for today');
  });

  it('writes no pace for a fixed cost, nor in another month', () => {
    expect(paceText(lineOf('Housing'), LOCALE)).toBe('');
    const october = budgetMonth([eating], categories, spending, '2026-10', TODAY, LOCALE).lines[0]!;
    expect(paceText(october, LOCALE)).toBe('');
  });

  it('writes the amounts of each currency', () => {
    expect(amountsText(november().summary, (s) => s.leftAllMinor, LOCALE)).toBe('€121.40');
    const two = budgetMonth([eating, { ...moving, currency: 'USD' }], categories, [], MONTH, TODAY, 'en-US');
    expect(amountsText(two.summary, (s) => s.limitMinor, 'en-US')).toBe('€500.00 and $200.00');
  });

  it('writes what is spent elsewhere, in the currencies it was spent', () => {
    expect(elsewhereText([{ currency: 'USD', amountMinor: 5000 }], 'en-US')).toBe('Also $50.00 in USD, not counted.');
    expect(
      elsewhereText(
        [
          { currency: 'CAD', amountMinor: 100 },
          { currency: 'USD', amountMinor: 5050 },
        ],
        'en-US',
      ),
    ).toBe('Also CA$1.00 and $50.50 in CAD and USD, not counted.');
    expect(elsewhereText([], 'en-US')).toBe('');
  });
});

describe('perDayText', () => {
  const on = (today: string, rows: CategoryTotal[] = spending) =>
    perDayText(budgetMonth(budgets, categories, rows, MONTH, today, LOCALE), LOCALE);

  it('shares what is left of the day-to-day budgets over the days after today, rounded down', () => {
    expect(on('2026-11-25')).toBe('€4.28 a day for the 5 days until 30 November');
    // 2140 ÷ 3 = 713.33
    expect(on('2026-11-27')).toBe('€7.13 a day for the 3 days until 30 November');
  });

  it('says "1 day" for one day', () => {
    expect(on('2026-11-29')).toBe('€21.40 a day for the 1 day until 30 November');
  });

  it('says it is the last day on the last day, without a division by zero', () => {
    expect(on('2026-11-30')).toBe('Last day of the month');
  });

  it('says nothing is left when the day-to-day budgets are used up or over', () => {
    const over = [row(MONTH, food, 50000), row(MONTH, transport, 30000)];
    expect(on('2026-11-25', over)).toBe('Nothing left for the 5 days until 30 November');
    expect(on('2026-11-25', [row(MONTH, food, 50000), row(MONTH, transport, 20000)])).toBe('Nothing left for the 5 days until 30 November');
  });

  it('says nothing for a month that is not the current one', () => {
    expect(perDayText(budgetMonth(budgets, categories, spending, '2026-10', TODAY, LOCALE), LOCALE)).toBe('');
    expect(perDayText(budgetMonth(budgets, categories, spending, '2026-12', TODAY, LOCALE), LOCALE)).toBe('');
  });

  it('gives each currency its own amount', () => {
    const dollars = budget(7, 'Dollars', [rent.id], 10000, 'day_to_day', 'USD');
    const shown = budgetMonth([eating, dollars], categories, [row(MONTH, food, 40000)], MONTH, TODAY, 'en-US');
    expect(perDayText(shown, 'en-US')).toBe('€20.00 and $20.00 a day for the 5 days until November 30');
  });

  it('counts only a day-to-day budget, not a fixed cost', () => {
    const shown = budgetMonth([housing], categories, [], MONTH, TODAY, LOCALE);
    expect(perDayText(shown, LOCALE)).toBe('Nothing left for the 5 days until 30 November');
  });
});

describe('budgetHistory', () => {
  const history = (b: Budget, month = MONTH, today = TODAY) => budgetHistory(b, spending, categories, month, today, LOCALE);

  it('has the six months ending at the month shown, oldest first', () => {
    const { months } = history(eating);
    expect(months.map((m) => m.month)).toEqual(['2026-06', '2026-07', '2026-08', '2026-09', '2026-10', '2026-11']);
    // ICU writes September "Sep" or "Sept" by its version, so that one is matched.
    expect(months.map((m) => m.shortLabel).filter((_, i) => i !== 3)).toEqual(['Jun', 'Jul', 'Aug', 'Oct', 'Nov']);
    expect(months[3]?.shortLabel).toMatch(/^Sept?$/);
    expect(months.map((m) => m.current)).toEqual([false, false, false, false, false, true]);
  });

  it('crosses a year', () => {
    const { months } = history(eating, '2027-02', '2027-02-10');
    expect(months.map((m) => m.month)).toEqual(['2026-09', '2026-10', '2026-11', '2026-12', '2027-01', '2027-02']);
  });

  it('says "so far" for the current month only', () => {
    expect(history(eating).months.map((m) => m.longLabel)).toEqual(['June', 'July', 'August', 'September', 'October', 'November so far']);
    expect(history(eating, MONTH, '2026-12-05').months.at(-1)?.longLabel).toBe('November');
    expect(history(eating, '2026-10', TODAY).months.at(-1)?.longLabel).toBe('October');
  });

  it('measures each month against the one limit, with room above', () => {
    const { months, limitPercent } = history(eating);
    // The tallest is the limit, 50000, and the top has 8% over it.
    expect(limitPercent).toBe(92.59);
    expect(months.map((m) => m.spentMinor)).toEqual([0, 0, 0, 0, 10000, 42860]);
    expect(months.map((m) => m.heightPercent)).toEqual([0, 0, 0, 0, 18.52, 79.37]);
    expect(months.map((m) => m.over)).toEqual([false, false, false, false, false, false]);
    expect(months.at(-1)?.diffText).toBe('€71.40 under');
  });

  it('grows the chart for a month over the limit, and says by how much', () => {
    const { months, limitPercent } = history(moving);
    expect(months.at(-1)).toMatchObject({ over: true, diffText: '€50.00 over', heightPercent: 92.59 });
    expect(limitPercent).toBe(74.07);
  });

  it('draws no bar below zero when refunds exceed the spending', () => {
    const rows = [row(MONTH, food, -500)];
    const { months } = budgetHistory(eating, rows, categories, MONTH, TODAY, LOCALE);
    expect(months.at(-1)).toMatchObject({ spentMinor: -500, heightPercent: 0, over: false, diffText: '€505.00 under' });
  });

  it('counts the subcategories and leaves the other currencies out', () => {
    expect(history(eating).months.at(-1)?.spentMinor).toBe(42860);
  });
});
