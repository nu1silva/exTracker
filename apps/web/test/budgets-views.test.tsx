import type { ReactNode } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter, Outlet, Route, Routes } from 'react-router';
import { describe, expect, it } from 'vitest';
import type { Budget, Category, CategoryTotal } from '@extracker/shared';
import { BudgetBar, BudgetHatchDefs, BudgetLegend, PaceMarker } from '../src/BudgetBar.tsx';
import { BudgetFormView, type BudgetFormViewProps } from '../src/BudgetForm.tsx';
import { BudgetHistoryChart } from '../src/BudgetHistory.tsx';
import { BudgetsPage, BudgetsView, type BudgetsViewProps } from '../src/BudgetsPage.tsx';
import { budgetHistory, budgetMonth, paceOf, spendingRange } from '../src/budget-figures.ts';
import { categoryChoices } from '../src/budget-form.ts';
import { budgetsQuery } from '../src/budgets.ts';
import { categoriesQueryKey } from '../src/categories.ts';
import { monthOf, todayIsoDate } from '../src/dates.ts';
import { MonthNav } from '../src/MonthNav.tsx';
import { categoryTotalsQuery } from '../src/totals.ts';

const LOCALE = 'en-IE';
const TODAY = '2026-11-25';
const MONTH = '2026-11';

function render(node: ReactNode, client = new QueryClient()) {
  return renderToStaticMarkup(
    <QueryClientProvider client={client}>
      <MemoryRouter>{node}</MemoryRouter>
    </QueryClientProvider>,
  );
}

const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
function category(n: number, name: string, color: Category['color'], extra: Partial<Category> = {}): Category {
  return { id: id(n), parentId: null, name, kind: 'expense', color, archived: false, ...extra };
}
const food = category(1, 'Food', 'orange');
const groceries = category(2, 'Groceries', null, { parentId: food.id });
const transport = category(3, 'Transport', 'amber');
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
const budgets = [eating, moving, housing, hobby, empty];

// One account a currency, as the API sends them.
const accountOf = (currency: string) => (currency === 'EUR' ? id(200) : id(201));
const row = (month: string, c: Category, amountMinor: number, currency = 'EUR'): CategoryTotal => ({
  month,
  accountId: accountOf(currency),
  currency,
  categoryKind: c.kind,
  categoryId: c.id,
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

const viewProps: BudgetsViewProps = {
  locale: LOCALE,
  status: 'ready',
  fetching: false,
  onRetry: () => {},
  month: MONTH,
  today: TODAY,
  search: '',
  data: { budgets, categories, spending },
  selectedId: undefined,
  onMonth: () => {},
};

/** The part of the page between two opening tags, so a check names its card. */
const part = (html: string, label: string) => {
  const start = html.indexOf(`aria-label="${label}"`);
  if (start < 0) throw new Error(`no section ${label}`);
  return html.slice(start, html.indexOf('</section>', start));
};
const details = (html: string) => html.slice(html.indexOf('aria-labelledby="budget-details-title"'));
/** The opening tag of the link or the input that has this href or name, whatever order its attributes are written in. */
const linkTo = (html: string, href: string) => html.match(new RegExp(`<a [^>]*href="${href.replace(/[?.]/g, '\\$&')}"[^>]*>`))?.[0] ?? '';
const inputNamed = (html: string, name: string) => html.match(new RegExp(`<input [^>]*name="${name}"[^>]*>`))?.[0] ?? '';

describe('BudgetsView', () => {
  it('shows the heading, the month, and New budget', () => {
    const html = render(<BudgetsView {...viewProps} />);
    expect(html).toContain('<title>Budgets · exTracker</title>');
    expect(html).toContain('>Budgets</h1>');
    expect(html).toContain('November 2026');
    expect(html).toMatch(/href="\/budgets\/new"[^>]*>New budget<\/a>/);
  });

  it('says it is loading, and has no New budget yet', () => {
    const html = render(<BudgetsView {...viewProps} status="loading" data={undefined} />);
    expect(html).toContain('Loading your budgets…');
    expect(html).not.toContain('New budget');
  });

  it('shows its own error with Retry that waits while it retries, and keeps the header', () => {
    const html = render(<BudgetsView {...viewProps} status="error" data={undefined} />);
    expect(html).toContain('Cannot load your budgets');
    expect(html).toMatch(/<button type="button" class="btn">Retry<\/button>/);
    expect(html).toContain('>Budgets</h1>');
    expect(render(<BudgetsView {...viewProps} status="error" fetching data={undefined} />)).toContain('disabled=""');
  });

  it('explains what a budget is when there are none, with a button to make one', () => {
    const html = render(<BudgetsView {...viewProps} data={{ budgets: [], categories, spending: [] }} />);
    expect(html).toContain('No budgets yet');
    expect(html).toMatch(/href="\/budgets\/new"[^>]*>New budget<\/a>/);
    expect(html).not.toContain('Budget summary');
  });

  it('lists day-to-day budgets with what is spent, what is left and the pace against today', () => {
    const list = part(render(<BudgetsView {...viewProps} />), 'Budgets this month');
    expect(list).toContain('>Day-to-day</h2>');
    expect(list).toContain('€428.60 of €500.00');
    expect(list).toContain('€71.40 left');
    expect(list).toContain('€11.93 ahead of today');
    expect(list).toContain('€250.00 of €200.00');
    expect(list).toContain('€50.00 over');
    expect(list).toContain('Over the limit');
  });

  it('puts fixed costs apart, with no pace', () => {
    const list = part(render(<BudgetsView {...viewProps} />), 'Budgets this month');
    expect(list).toContain('>Fixed costs</h2>');
    expect(list).toContain('Paid once a month, so they are not measured against the day.');
    expect(list).toContain('€800.00 of €900.00');
    expect(list.slice(list.indexOf('Housing'))).not.toMatch(/ahead of today|under today/);
  });

  it('draws the line for today over the day-to-day bars in the current month only', () => {
    const now = render(<BudgetsView {...viewProps} />);
    expect(now).toContain('The line marks today.');
    expect(now).toMatch(/<line class="pace-line" x1="64.1%" x2="64.1%"/);
    expect(now).toMatch(/<text class="pace-label tnum"[^>]*>25 Nov<\/text>/);
    const other = render(<BudgetsView {...viewProps} month="2026-10" />);
    expect(other).not.toContain('pace-line');
    expect(other).not.toMatch(/ahead of today|under today/);
    expect(other).toContain('Spent against each limit this month.');
    expect(other).toContain('October 2026');
    expect(other).toContain('€100.00 of €500.00');
  });

  it('shows the summary: what is left for day-to-day, what that is a day, and the totals', () => {
    const summary = part(render(<BudgetsView {...viewProps} />), 'Budget summary');
    expect(summary).toContain('Left for day-to-day spending');
    expect(summary).toContain('€21.40');
    expect(summary).toContain('€4.28 a day for the 5 days until 30 November');
    expect(summary).toMatch(/All budgets<\/dt><dd class="figure tnum">€1,600.00/);
    expect(summary).toMatch(/Spent<\/dt><dd class="figure tnum">€1,478.60/);
    expect(summary).toMatch(/Left with fixed costs<\/dt><dd class="figure tnum">€121.40/);
  });

  it('says it is the last day on the last day of the month, and has no per-day figure in another month', () => {
    expect(render(<BudgetsView {...viewProps} today="2026-11-30" />)).toContain('Last day of the month');
    const other = part(render(<BudgetsView {...viewProps} month="2026-10" />), 'Budget summary');
    expect(other).not.toContain('a day for');
    expect(other).not.toContain('Last day');
  });

  it('writes one amount for each currency in the summary', () => {
    const dollars = budget(7, 'Dollars', [rent.id], 10000, 'day_to_day', 'USD');
    const data = { budgets: [eating, dollars], categories, spending: [row(MONTH, food, 40000)] };
    const summary = part(render(<BudgetsView {...viewProps} locale="en-US" data={data} />), 'Budget summary');
    // Left, what that is a day, all the limits, and what is spent: an amount for each currency.
    expect(summary).toContain('€100.00 and $100.00');
    expect(summary).toContain('€20.00 and $20.00 a day for the 5 days until November 30');
    expect(summary).toContain('€500.00 and $100.00');
    expect(summary).toContain('€400.00 and $0.00');
  });

  it('does not offer the fixed-cost figure when there are no fixed costs, nor the day-to-day one when there are none', () => {
    const onlyDaily = part(render(<BudgetsView {...viewProps} data={{ budgets: [eating], categories, spending }} />), 'Budget summary');
    expect(onlyDaily).not.toContain('Left with fixed costs');
    const onlyFixed = part(render(<BudgetsView {...viewProps} data={{ budgets: [housing], categories, spending }} />), 'Budget summary');
    expect(onlyFixed).toContain('Left in your budgets');
    expect(onlyFixed).not.toContain('Left for day-to-day spending');
    expect(onlyFixed).not.toContain('a day for');
  });

  it('shows no summary when every budget is set aside', () => {
    expect(render(<BudgetsView {...viewProps} data={{ budgets: [hobby, empty], categories, spending }} />)).not.toContain('Budget summary');
  });

  it('marks the selected budget, the first day-to-day one without an address', () => {
    const html = render(<BudgetsView {...viewProps} />);
    expect(html.match(/aria-current="true"/g)).toHaveLength(1);
    expect(linkTo(html, `/budgets/${eating.id}`)).toContain('aria-current="true"');
    const housingSelected = render(<BudgetsView {...viewProps} selectedId={housing.id} />);
    expect(linkTo(housingSelected, `/budgets/${housing.id}`)).toContain('aria-current="true"');
    expect(linkTo(housingSelected, `/budgets/${eating.id}`)).not.toContain('aria-current');
    expect(housingSelected.match(/aria-current="true"/g)).toHaveLength(1);
    expect(details(housingSelected)).toContain('>Housing</h2>');
  });

  it('shows the first budget for an id that is not one, as the Accounts tab does', () => {
    expect(details(render(<BudgetsView {...viewProps} selectedId={id(999)} />))).toContain('>Eating</h2>');
  });

  it('keeps the month in every link', () => {
    const html = render(<BudgetsView {...viewProps} month="2026-10" search="?month=2026-10" />);
    expect(html).toContain(`href="/budgets/${eating.id}?month=2026-10"`);
    expect(html).toContain(`href="/budgets/${eating.id}/edit?month=2026-10"`);
    expect(html).toContain('href="/budgets/new?month=2026-10"');
  });

  it('shows the selected budget’s limit, kind and Edit budget', () => {
    const html = details(render(<BudgetsView {...viewProps} selectedId={housing.id} />));
    expect(html).toContain('€900.00 a month · Fixed cost');
    expect(html).toMatch(new RegExp(`href="/budgets/${housing.id}/edit"[^>]*>Edit budget</a>`));
    expect(details(render(<BudgetsView {...viewProps} />))).toContain('€500.00 a month · Day-to-day');
  });

  it('lists where it goes by category, each with its color beside its name, and an archived one marked', () => {
    const mixed = budget(8, 'Mixed', [food.id, old.id], 60000, 'day_to_day');
    const html = details(render(<BudgetsView {...viewProps} data={{ budgets: [mixed], categories, spending }} />));
    expect(html).toMatch(/<span class="swatch category-swatch category-orange" aria-hidden="true"><\/span><span class="clip">Food<\/span><span class="tnum budget-category-amount">€428.60/);
    expect(html).toMatch(/category-pink"[^>]*><\/span><span class="clip">Old hobby<span class="t3"> · archived<\/span><\/span><span class="tnum budget-category-amount">€10.00/);
  });

  it('says what is spent in other currencies and not counted (D3)', () => {
    const html = details(render(<BudgetsView {...viewProps} locale="en-US" />));
    expect(html).toContain('Also $50.00 in USD, not counted.');
    expect(details(render(<BudgetsView {...viewProps} selectedId={housing.id} />))).not.toContain('not counted');
  });

  it('sets aside a budget with no active category, closed below the others, with what to do (D7)', () => {
    const html = render(<BudgetsView {...viewProps} />);
    const list = part(html, 'Budgets this month');
    expect(list).toMatch(/<details class="budget-group set-aside"><summary class="archived-summary"><h2 class="h2 set-aside-title">Set aside<\/h2><span class="t3 tnum">2 budgets<\/span><\/summary>/);
    // Closed until opened: no `open` attribute.
    expect(list).not.toMatch(/<details[^>]*\sopen/);
    expect(list).toContain('Old things</a>: its categories are all archived. It comes back when one is restored.');
    expect(list).toContain('Nothing yet</a> has no categories left. Edit it to choose some, or delete it.');
    expect(list).toContain(`href="/budgets/${hobby.id}/edit"`);
    expect(list).toContain(`href="/budgets/${empty.id}/edit"`);
    // Not among the bars, nor in the totals.
    expect(list.slice(0, list.indexOf('<details'))).not.toContain('Old things');
    expect(part(html, 'Budget summary')).toContain('€1,600.00');
    expect(render(<BudgetsView {...viewProps} data={{ budgets: [empty], categories, spending }} />)).toContain('1 budget</span>');
  });

  it('shows a budget that is set aside when it is selected, with what to do and no chart for one with no category', () => {
    const asideNone = details(render(<BudgetsView {...viewProps} selectedId={empty.id} />));
    expect(asideNone).toContain('This budget holds no category');
    expect(asideNone).not.toContain('Last six months');
    const asideArchived = details(render(<BudgetsView {...viewProps} selectedId={hobby.id} />));
    expect(asideArchived).toContain('All the categories of this budget are archived');
    expect(asideArchived).toContain('Restore one in Settings');
    expect(asideArchived).toContain('Last six months');
    // The one selected is marked in the closed list too.
    const list = part(render(<BudgetsView {...viewProps} selectedId={hobby.id} />), 'Budgets this month');
    expect(linkTo(list, `/budgets/${hobby.id}`)).toContain('aria-current="true"');
  });

  it('goes without a list of day-to-day budgets when there are only fixed costs', () => {
    const list = part(render(<BudgetsView {...viewProps} data={{ budgets: [housing], categories, spending }} />), 'Budgets this month');
    expect(list).not.toContain('>Day-to-day</h2>');
    expect(list).not.toContain('pace-line');
    expect(list).toContain('>Fixed costs</h2>');
  });

  it('writes over in words and in the over color, and nothing else is in it', () => {
    const html = part(render(<BudgetsView {...viewProps} />), 'Budgets this month');
    expect(html.match(/over-text/g)).toHaveLength(1);
    expect(html).toMatch(/class="tnum row-amount over-text">€50.00 over</);
    expect(html).toMatch(/class="tnum row-amount">€71.40 left</);
  });

  it('draws the hatch once, however many bars are over', () => {
    const twoOver = [row(MONTH, food, 90000), row(MONTH, transport, 25000), row(MONTH, rent, 99999)];
    const html = render(<BudgetsView {...viewProps} data={{ budgets, categories, spending: twoOver }} />);
    expect(html.match(/id="budget-hatch"/g)).toHaveLength(1);
    expect(html.match(/class="bar-over"/g)?.length).toBeGreaterThanOrEqual(3);
    expect(html).toContain('fill="url(#budget-hatch)"');
  });

  it('never writes an inline style, which the Content-Security-Policy refuses', () => {
    const states = [
      render(<BudgetsView {...viewProps} />),
      render(<BudgetsView {...viewProps} month="2026-10" selectedId={housing.id} />),
      render(<BudgetsView {...viewProps} selectedId={empty.id} />),
      render(<BudgetsView {...viewProps} selectedId={hobby.id} />),
      render(<BudgetsView {...viewProps} data={{ budgets: [], categories, spending: [] }} />),
      render(<BudgetsView {...viewProps} status="loading" data={undefined} />),
      render(<BudgetsView {...viewProps} status="error" data={undefined} />),
    ];
    for (const html of states) expect(html).not.toMatch(/\sstyle=/);
  });

  it('has a month switch that names the month', () => {
    const html = render(<BudgetsView {...viewProps} />);
    expect(html).toMatch(/aria-label="Previous month"/);
    expect(html).toMatch(/aria-label="Next month"/);
    expect(html).toContain('<span class="month-label" aria-live="polite">November 2026</span>');
  });

  it('shows the drawer it is given', () => {
    expect(render(<BudgetsView {...viewProps}><dialog id="drawer" /></BudgetsView>)).toContain('<dialog id="drawer">');
  });

  it('names a budget by its name only, with nothing a person typed written as markup', () => {
    const sneaky = budget(9, '<img src=x onerror=alert(1)>', [food.id], 1000, 'day_to_day');
    const html = render(<BudgetsView {...viewProps} data={{ budgets: [sneaky], categories, spending }} />);
    expect(html).not.toContain('<img');
    expect(html).toContain('&lt;img src=x onerror=alert(1)&gt;');
  });
});

describe('BudgetBar and its parts', () => {
  const lineOf = (name: string, month = MONTH) => {
    const line = budgetMonth(budgets, categories, spending, month, TODAY, LOCALE).lines.find((l) => l.budget.name === name);
    if (!line) throw new Error(name);
    return line;
  };

  it('draws the track up to the limit and the spending in the category’s color, in percentages', () => {
    const html = render(<BudgetBar line={lineOf('Eating')} />);
    expect(html).toMatch(/<svg class="budget-bar" width="100%" height="18" aria-hidden="true"/);
    expect(html).toMatch(/<rect class="bar-track" x="0" y="0" width="76.92%" height="18" rx="4"/);
    expect(html).toMatch(/<rect class="bar-part category-orange" x="0%" y="0" width="65.94%" height="18" rx="3"/);
    expect(html).not.toContain('bar-over');
    expect(html).not.toMatch(/\sstyle=/);
  });

  it('hatches what is over the limit, from the limit on', () => {
    const html = render(<BudgetBar line={lineOf('Getting around')} />);
    expect(html).toMatch(/<rect class="bar-part category-amber" x="0%" y="0" width="76.92%"/);
    expect(html).toMatch(/<rect class="bar-over" x="76.92%" y="0" width="19.23%" height="18" rx="3" fill="url\(#budget-hatch\)"/);
  });

  it('stacks the parts of a budget with several categories side by side', () => {
    const daily = budget(8, 'Daily', [transport.id, food.id], 100000, 'day_to_day');
    const line = budgetMonth([daily], categories, spending, MONTH, TODAY, LOCALE).lines[0]!;
    const html = render(<BudgetBar line={line} />);
    const parts = [...html.matchAll(/<rect class="bar-part (category-\w+)" x="([\d.]+)%"/g)];
    expect(parts.map((p) => p[1])).toEqual(['category-orange', 'category-amber']);
    expect(Number(parts[1]?.[2])).toBeGreaterThan(0);
  });

  it('draws only the track for a budget with nothing spent', () => {
    const line = budgetMonth([eating], categories, [], MONTH, TODAY, LOCALE).lines[0]!;
    const html = render(<BudgetBar line={line} />);
    expect(html).toContain('bar-track');
    expect(html).not.toContain('bar-part');
    expect(html).not.toContain('bar-over');
  });

  it('hides itself from a screen reader: the row says the same in words', () => {
    expect(render(<BudgetBar line={lineOf('Eating')} />)).toContain('aria-hidden="true"');
  });

  it('defines the hatch once, in a box that is not display: none', () => {
    const html = render(<BudgetHatchDefs />);
    expect(html.match(/<pattern id="budget-hatch"/g)).toHaveLength(1);
    expect(html).toContain('class="svg-defs"');
    expect(html).toContain('width="0" height="0"');
    expect(html).not.toMatch(/\sstyle=/);
  });

  it('draws the legend with the words beside each key', () => {
    const html = render(<BudgetLegend />);
    expect(html).toContain('Not spent yet');
    expect(html).toContain('Over the limit');
    expect(html).toContain('fill="url(#budget-hatch)"');
  });

  it('places the line for today at its share of the track, with the date above it', () => {
    const pace = paceOf(MONTH, TODAY)!;
    const html = render(<PaceMarker pace={pace} locale={LOCALE} />);
    expect(html).toContain('aria-hidden="true"');
    expect(html).toContain('x1="64.1%"');
    expect(html).toContain('>25 Nov</text>');
    expect(render(<PaceMarker pace={paceOf(MONTH, '2026-11-01')!} locale={LOCALE} />)).toContain('x1="2.56%"');
    expect(render(<PaceMarker pace={paceOf(MONTH, '2026-11-30')!} locale={LOCALE} />)).toContain('x1="76.92%"');
  });
});

describe('BudgetHistoryChart', () => {
  const chart = (b: Budget, today = TODAY, month = MONTH) =>
    render(
      <BudgetHistoryChart
        history={budgetHistory(b, spending, categories, month, today, LOCALE)}
        currency={b.currency}
        limitMinor={b.limitMinor}
        locale={LOCALE}
      />,
    );

  it('has an image of six months with a text that says what it shows, and the limit', () => {
    const html = chart(eating);
    expect(html).toContain('>Last six months</h3>');
    expect(html).toContain('Limit €500.00');
    expect(html).toMatch(/role="img" aria-label="Spending in each of the last six months against the limit of €500.00\. The amounts are listed below\."/);
    expect(html.match(/<svg x="/g)).toHaveLength(6);
  });

  it('draws the month shown in its category’s colors and the earlier ones in one quiet color', () => {
    const html = chart(eating);
    expect(html.match(/class="bar-part category-orange"/g)).toHaveLength(1);
    expect(html.match(/class="bar-prev"/g)).toHaveLength(1);
    expect(html).toMatch(/class="bar-part category-orange" x="50%" transform="translate\(-12 0\)" y="20.63%" width="24" height="79.37%"/);
  });

  it('draws the limit as a line across, at its height', () => {
    expect(chart(eating)).toMatch(/<line class="chart-limit" x1="0" x2="100%" y1="7.41%" y2="7.41%"/);
  });

  it('lists the months newest first with the amount and over or under in words', () => {
    const html = chart(moving);
    const rows = [...html.matchAll(/<li class="history-row"><span>([^<]+)<\/span><span class="tnum history-amount">([^<]+)<\/span><span class="tnum right ([^"]+)">([^<]+)<\/span>/g)];
    expect(rows[0]?.slice(1)).toEqual(['November so far', '€250.00', 'over-text', '€50.00 over']);
    expect(rows[1]?.slice(1)).toEqual(['October', '€0.00', 't3', '€200.00 under']);
    expect(rows).toHaveLength(6);
  });

  it('says "so far" only for the current month', () => {
    expect(chart(eating)).toContain('November so far');
    expect(chart(eating, '2026-12-05')).not.toContain('so far');
  });

  it('labels the bars with the short month names, hidden from a screen reader', () => {
    const html = chart(eating);
    expect(html).toMatch(/<div class="history-labels t3" aria-hidden="true"><span>Jun<\/span><span>Jul<\/span><span>Aug<\/span><span>Sept?<\/span><span>Oct<\/span><span>Nov<\/span><\/div>/);
    expect(html).not.toMatch(/\sstyle=/);
  });

  it('draws no bar for a month of nothing', () => {
    const empty0 = render(
      <BudgetHistoryChart
        history={budgetHistory(eating, [], categories, MONTH, TODAY, LOCALE)}
        currency="EUR"
        limitMinor={50000}
        locale={LOCALE}
      />,
    );
    expect(empty0).not.toContain('bar-part');
    expect(empty0).not.toContain('bar-prev');
  });
});

describe('MonthNav', () => {
  it('names the month in the language and asks for a step of one month either way', () => {
    const html = render(<MonthNav month="2026-11" locale="nl-NL" onMonth={() => {}} />);
    expect(html).toContain('november 2026');
    expect(html).toContain('aria-label="Month"');
  });
});

const formProps: BudgetFormViewProps = {
  mode: 'add',
  locale: LOCALE,
  currency: 'EUR',
  values: { name: '', limit: '', type: 'day_to_day', categoryIds: [] },
  errors: {},
  serverError: null,
  pending: false,
  choices: categoryChoices(categories, [eating, housing], undefined, LOCALE),
  confirmingDelete: false,
  onChange: () => {},
  onType: () => {},
  onToggleCategory: () => {},
  onSubmit: () => {},
  onClose: () => {},
  onDeleteRequest: () => {},
  onDeleteConfirm: () => {},
  onDeleteCancel: () => {},
};

describe('BudgetFormView', () => {
  it('is a New budget form with the fields, and no delete', () => {
    const html = render(<BudgetFormView {...formProps} />);
    expect(html).toContain('>New budget</h2>');
    expect(html).toMatch(/name="name"/);
    expect(inputNamed(html, 'limit')).toContain('inputMode="decimal"');
    expect(html).toContain('<span class="amount-code t2">EUR</span>');
    expect(html).toContain('>Add budget</button>');
    expect(html).not.toContain('Delete budget');
    expect(html).toContain('noValidate');
  });

  it('is an Edit budget form with Save changes and Delete budget', () => {
    const html = render(<BudgetFormView {...formProps} mode="edit" budgetName="Eating" />);
    expect(html).toContain('>Edit budget</h2>');
    expect(html).toContain('>Save changes</button>');
    expect(html).toMatch(/class="btn btn-danger"[^>]*>Delete budget<\/button>/);
  });

  it('asks before deleting, and says that nothing but the budget goes', () => {
    const html = render(<BudgetFormView {...formProps} mode="edit" budgetName="Eating" confirmingDelete />);
    expect(html).toContain('<strong>Eating</strong>');
    expect(html).toContain('Its categories and records are not touched.');
    expect(html).toContain('Keep budget');
    expect(html).toContain('role="group" aria-label="Delete this budget"');
  });

  it('shows the kind as two radios, each with a line that says what it means', () => {
    const html = render(<BudgetFormView {...formProps} values={{ ...formProps.values, type: 'fixed' }} />);
    const radios = [...html.matchAll(/<input type="radio"[^>]*>/g)].map((m) => m[0]);
    expect(radios).toHaveLength(2);
    expect(radios[0]).toContain('value="day_to_day"');
    expect(radios[0]).not.toContain('checked');
    expect(radios[1]).toContain('value="fixed"');
    expect(radios[1]).toContain('checked=""');
    expect(html).toContain('<span class="type-name">Day-to-day</span><span class="t3">Measured against today');
    expect(html).toContain('<span class="type-name">Fixed cost</span><span class="t3">Paid once a month');
    expect(html).toContain('<legend class="label">Kind</legend>');
  });

  it('lists the categories with a checkbox, its color and name, and the checked ones checked', () => {
    const html = render(<BudgetFormView {...formProps} values={{ ...formProps.values, categoryIds: [transport.id] }} />);
    expect(html).toMatch(/<input type="checkbox" name="categories" checked=""[^>]*\/><span class="swatch category-swatch category-amber" aria-hidden="true"><\/span><span class="choice-name">Transport<\/span>/);
    expect(html.match(/type="checkbox"/g)).toHaveLength(3);
  });

  it('dims a category that another budget holds, and says which', () => {
    const html = render(<BudgetFormView {...formProps} />);
    expect(html.match(/class="choice-row choice-taken"><input type="checkbox"[^>]*disabled=""/g)).toHaveLength(2);
    expect(html).toContain('<span class="t3 choice-note">In Eating</span>');
    expect(html).toContain('<span class="t3 choice-note">In Housing</span>');
  });

  it('marks an archived category the budget still has', () => {
    const withOld = categoryChoices(categories, [{ ...hobby }], hobby.id, LOCALE);
    const html = render(<BudgetFormView {...formProps} mode="edit" choices={withOld} values={{ ...formProps.values, categoryIds: [old.id] }} />);
    expect(html).toContain('Old hobby<span class="t3"> · archived</span>');
  });

  it('says when every expense category is in a budget, and not when one is free or this budget has them', () => {
    const taken = categoryChoices([food, rent], [eating, housing], undefined, LOCALE);
    expect(render(<BudgetFormView {...formProps} choices={taken} />)).toContain('Every expense category is in a budget.');
    expect(render(<BudgetFormView {...formProps} />)).not.toContain('Every expense category is in a budget.');
    const own = categoryChoices([food, rent], [eating, housing], housing.id, LOCALE);
    expect(render(<BudgetFormView {...formProps} mode="edit" choices={own} />)).not.toContain('Every expense category is in a budget.');
  });

  it('points to Settings when there is no expense category', () => {
    const html = render(<BudgetFormView {...formProps} choices={[]} />);
    expect(html).toContain('You have no expense categories to add.');
    expect(html).toMatch(/href="\/settings\/categories"[^>]*>Settings<\/a>/);
    expect(html).not.toContain('type="checkbox"');
  });

  it('shows what the limit will be saved as while it is typed, and says the currency is kept', () => {
    const html = render(<BudgetFormView {...formProps} values={{ ...formProps.values, limit: '1.250,50' }} locale="nl-NL" />);
    expect(html).toMatch(/Saved as €\s1\.250,50 a month/);
    expect(html).toContain('your base currency when it was made');
    expect(render(<BudgetFormView {...formProps} values={{ ...formProps.values, limit: 'abc' }} />)).not.toContain('Saved as');
  });

  it('shows each error beside its field, and marks the field invalid', () => {
    const html = render(
      <BudgetFormView {...formProps} errors={{ name: 'Enter a name', limit: 'Enter an amount', categories: 'Choose at least one category' }} />,
    );
    expect(html).toContain('<p class="form-error" id="budget-name-error">Enter a name</p>');
    expect(html).toContain('id="budget-limit-error"');
    expect(html).toContain('id="budget-categories-error"');
    expect(inputNamed(html, 'name')).toContain('aria-invalid="true"');
    expect(inputNamed(html, 'name')).toContain('aria-describedby="budget-name-error"');
    expect(inputNamed(html, 'limit')).toContain('aria-invalid="true"');
    expect(inputNamed(html, 'limit')).toContain('aria-describedby="budget-limit-hint budget-limit-error"');
  });

  it('shows an error that belongs to no field, in the alert', () => {
    expect(render(<BudgetFormView {...formProps} serverError="Cannot reach exTracker." />)).toMatch(/role="alert">Cannot reach exTracker\./);
  });

  it('disables the buttons while it saves', () => {
    const html = render(<BudgetFormView {...formProps} pending />);
    expect(html).toContain('Saving…');
    expect(html.match(/disabled=""/g)?.length).toBeGreaterThanOrEqual(2);
  });

  it('never writes an inline style', () => {
    for (const html of [
      render(<BudgetFormView {...formProps} />),
      render(<BudgetFormView {...formProps} mode="edit" budgetName="Eating" confirmingDelete />),
      render(<BudgetFormView {...formProps} choices={[]} errors={{ name: 'x' }} serverError="y" />),
    ]) {
      expect(html).not.toMatch(/\sstyle=/);
    }
  });
});

describe('BudgetsPage', () => {
  // Server rendering fetches nothing, so the page shows what the query cache holds.
  const user = { id: '0b6e9f1c-3f3a-4f43-9d2c-6a1f6b2f9e10', name: 'Sam', email: 'sam@example.com', baseCurrency: 'EUR', locale: 'en-IE' };
  const thisMonth = monthOf(todayIsoDate());

  const page = (
    seed: { budgets?: boolean; categories?: boolean; spendingMonth?: string },
    path = '/budgets',
    client = new QueryClient(),
    drawer?: 'add' | 'edit',
  ) => {
    if (seed.budgets) client.setQueryData(budgetsQuery.queryKey, { budgets });
    if (seed.categories) client.setQueryData(categoriesQueryKey, { categories });
    if (seed.spendingMonth) client.setQueryData(categoryTotalsQuery(spendingRange(seed.spendingMonth)).queryKey, { categoryTotals: spending });
    return renderToStaticMarkup(
      <QueryClientProvider client={client}>
        <MemoryRouter initialEntries={[path]}>
          <Routes>
            <Route element={<Outlet context={user} />}>
              <Route path="budgets" element={<BudgetsPage />} />
              <Route path="budgets/new" element={<BudgetsPage drawer="add" />} />
              <Route path="budgets/:id" element={<BudgetsPage />} />
              <Route path="budgets/:id/edit" element={<BudgetsPage drawer="edit" />} />
            </Route>
          </Routes>
        </MemoryRouter>
      </QueryClientProvider>,
    );
  };
  const all = { budgets: true, categories: true, spendingMonth: thisMonth };

  it('shows the budgets once the budgets, the categories and the spending are there', () => {
    const html = page(all);
    expect(html).toContain('Eating');
    expect(html).toContain('Budget summary');
    expect(html).not.toContain('Loading your budgets…');
  });

  it.each([
    ['budgets', { categories: true, spendingMonth: thisMonth }],
    ['categories', { budgets: true, spendingMonth: thisMonth }],
    ['spending', { budgets: true, categories: true }],
  ])('waits for the %s', (_name, seed) => {
    expect(page(seed)).toContain('Loading your budgets…');
  });

  it('asks for the spending of the month in the address, and not for another month’s', () => {
    expect(page({ budgets: true, categories: true, spendingMonth: '2026-10' }, '/budgets?month=2026-10')).toContain('October 2026');
    expect(page({ budgets: true, categories: true, spendingMonth: '2026-10' }, '/budgets?month=2026-10')).toContain('Budget summary');
    expect(page({ budgets: true, categories: true, spendingMonth: '2026-09' }, '/budgets?month=2026-10')).toContain('Loading your budgets…');
  });

  it('takes a month it cannot read for this month', () => {
    expect(page(all, '/budgets?month=soon')).toContain('Budget summary');
  });

  it.each(['budgets', 'categories', 'spending'])('shows the error with Retry when the %s fail', (failing) => {
    // A query that failed once is asked again when it mounts; this one failed after it did.
    const client = new QueryClient({ defaultOptions: { queries: { retryOnMount: false } } });
    const range = spendingRange(thisMonth);
    const keys = {
      budgets: budgetsQuery.queryKey,
      categories: categoriesQueryKey,
      spending: categoryTotalsQuery(range).queryKey,
    };
    client.setQueryData(keys.budgets, { budgets });
    client.setQueryData(keys.categories, { categories });
    client.setQueryData(keys.spending, { categoryTotals: spending });
    client.removeQueries({ queryKey: keys[failing as keyof typeof keys], exact: true });
    client.getQueryCache().build(client, { queryKey: keys[failing as keyof typeof keys] }).setState({ status: 'error', error: new Error('down'), fetchStatus: 'idle' });
    const html = page({}, '/budgets', client);

    expect(html).toContain('Cannot load your budgets');
    expect(html).not.toContain('Loading your budgets…');
  });

  it('selects the budget in the address', () => {
    const html = page(all, `/budgets/${housing.id}`);
    expect(linkTo(html, `/budgets/${housing.id}`)).toContain('aria-current="true"');
    expect(html).toContain('€900.00 a month · Fixed cost');
  });

  it('leaves the address of a budget that is not there, with the month kept: it renders nothing here', () => {
    const html = page(all, `/budgets/${id(999)}?month=${thisMonth}`);
    expect(html).not.toContain('Budget summary');
    expect(html).not.toContain('Eating');
  });

  it('also leaves the Edit address of a budget that is not there', () => {
    expect(page(all, `/budgets/${id(999)}/edit`)).not.toContain('Edit budget');
  });

  it('opens the New budget form over the page, with the page behind it', () => {
    const html = page(all, '/budgets/new', undefined, 'add');
    expect(html).toContain('<dialog class="drawer" aria-labelledby="budget-form-title"');
    expect(html).toContain('>New budget</h2>');
    expect(html).toContain('Eating');
  });

  it('opens the Edit budget form with the budget’s values', () => {
    const html = page(all, `/budgets/${housing.id}/edit`);
    expect(html).toContain('>Edit budget</h2>');
    expect(html).toContain('value="Housing"');
    expect(html).toContain('value="900.00"');
    expect(html).toMatch(/<input type="radio"[^>]*value="fixed"[^>]*checked=""|<input type="radio"[^>]*checked=""[^>]*value="fixed"/);
    // Its own category is ticked, and the others that a budget holds are dimmed.
    expect(html).toMatch(/name="categories" checked=""/);
  });

  it('does not open a form before the data is there', () => {
    expect(page({ budgets: true }, '/budgets/new')).not.toContain('budget-form-title');
  });

  it('never writes an inline style', () => {
    expect(page(all)).not.toMatch(/\sstyle=/);
    expect(page(all, `/budgets/${housing.id}/edit`)).not.toMatch(/\sstyle=/);
  });
});
