import { useState, type ReactNode } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Link, Navigate, useParams, useSearchParams } from 'react-router';
import type { Budget, Category, CategoryTotal } from '@extracker/shared';
import { BudgetBar, BudgetHatchDefs, BudgetLegend, PaceMarker } from './BudgetBar.tsx';
import { BudgetFormDrawer } from './BudgetForm.tsx';
import { BudgetHistoryChart } from './BudgetHistory.tsx';
import { budgetsSearch, budgetsSearchFor, budgetTarget, readBudgetsMonth } from './budget-address.ts';
import {
  amountsText,
  budgetHistory,
  budgetMonth,
  elsewhereText,
  leftText,
  paceText,
  perDayText,
  selectedBudget,
  spendingRange,
  spentOfText,
  type BudgetLine,
  type BudgetMonth,
} from './budget-figures.ts';
import { budgetsQuery } from './budgets.ts';
import { categoriesQuery } from './categories.ts';
import { shiftMonth, todayIsoDate } from './dates.ts';
import { LoadError } from './LoadError.tsx';
import { formatMoney } from './money.ts';
import { MonthNav } from './MonthNav.tsx';
import { useCurrentUser } from './RequireUser.tsx';
import { categoryTotalsQuery } from './totals.ts';

/**
 * The Budgets tab, at /budgets and /budgets/:id. The New and Edit budget forms are drawers over it,
 * at /budgets/new and /budgets/:id/edit, so each has an address and the Back button closes it. The
 * month is in the address as `?month=` (D13), and the forms keep it.
 */
export function BudgetsPage({ drawer }: { drawer?: 'add' | 'edit' }) {
  const user = useCurrentUser();
  const { id } = useParams();
  const [params, setParams] = useSearchParams();
  // Read once, so a page left open past midnight does not change its queries under the person's hands.
  const [today] = useState(() => todayIsoDate());
  const month = readBudgetsMonth(params, today);
  const search = budgetsSearch(params);

  const budgets = useQuery(budgetsQuery);
  const categories = useQuery(categoriesQuery);
  const spending = useQuery(categoryTotalsQuery(spendingRange(month)));
  const queries = [budgets, categories, spending];
  const ready = budgets.data !== undefined && categories.data !== undefined && spending.data !== undefined;

  // A budget that is gone, deleted in another tab for example, has no page, and no form either.
  if (budgets.data && id !== undefined && !budgets.data.budgets.some((budget) => budget.id === id)) {
    return <Navigate to={budgetTarget(search)} replace />;
  }
  const budget = id !== undefined ? budgets.data?.budgets.find((candidate) => candidate.id === id) : undefined;

  return (
    <BudgetsView
      locale={user.locale}
      status={ready ? 'ready' : queries.some((query) => query.error) ? 'error' : 'loading'}
      fetching={queries.some((query) => query.isFetching)}
      onRetry={() => {
        for (const query of queries) if (query.error) void query.refetch();
      }}
      month={month}
      today={today}
      search={search}
      data={
        budgets.data && categories.data && spending.data
          ? { budgets: budgets.data.budgets, categories: categories.data.categories, spending: spending.data.categoryTotals }
          : undefined
      }
      selectedId={id}
      onMonth={(delta) => setParams(new URLSearchParams(budgetsSearchFor(shiftMonth(month, delta))))}
    >
      {budgets.data && categories.data && drawer === 'add' && (
        <BudgetFormDrawer
          key="add"
          mode="add"
          user={user}
          budgets={budgets.data.budgets}
          categories={categories.data.categories}
          search={search}
        />
      )}
      {budgets.data && categories.data && drawer === 'edit' && budget && (
        <BudgetFormDrawer
          key={budget.id}
          mode="edit"
          user={user}
          budgets={budgets.data.budgets}
          categories={categories.data.categories}
          budget={budget}
          search={search}
        />
      )}
    </BudgetsView>
  );
}

export interface BudgetsViewProps {
  locale: string;
  /** Loaded data wins over a failed refresh, as on the other pages. */
  status: 'loading' | 'error' | 'ready';
  /** A request is running, so Retry waits. */
  fetching: boolean;
  onRetry: () => void;
  /** The month shown, `2026-11`. */
  month: string;
  /** Today, read when the page opened. */
  today: string;
  /** What the address keeps for links: `?month=2026-10`, or nothing. */
  search: string;
  data: { budgets: Budget[]; categories: Category[]; spending: CategoryTotal[] } | undefined;
  /** From the address. Without one, the first budget is shown. */
  selectedId: string | undefined;
  onMonth: (delta: -1 | 1) => void;
  /** The drawer, when one is open. */
  children?: ReactNode;
}

export function BudgetsView({ locale, status, fetching, onRetry, month, today, search, data, selectedId, onMonth, children }: BudgetsViewProps) {
  const ready = status === 'ready' && data ? data : undefined;
  const shown = ready ? budgetMonth(ready.budgets, ready.categories, ready.spending, month, today, locale) : undefined;
  const hasBudgets = shown !== undefined && shown.lines.length > 0;

  return (
    <main className="page">
      <title>Budgets · exTracker</title>
      <div className="page-head">
        <h1 className="h1">Budgets</h1>
        <div className="budgets-actions">
          <MonthNav month={month} locale={locale} onMonth={onMonth} />
          {ready && (
            <Link to={budgetTarget(search, { drawer: 'new' })} className="btn">
              New budget
            </Link>
          )}
        </div>
      </div>
      {status === 'loading' && (
        <p role="status" className="t2">
          Loading your budgets…
        </p>
      )}
      {status === 'error' && !ready && <LoadError title="Cannot load your budgets" fetching={fetching} onRetry={onRetry} />}
      {ready && shown && (hasBudgets ? <BudgetsLayout shown={shown} data={ready} month={month} today={today} locale={locale} search={search} selectedId={selectedId} /> : <NoBudgets search={search} />)}
      {children}
    </main>
  );
}

function NoBudgets({ search }: { search: string }) {
  return (
    <section className="card empty-card" aria-labelledby="no-budgets">
      <h2 id="no-budgets" className="h2">
        No budgets yet
      </h2>
      <p className="t2">
        A budget is a monthly limit for one or more of your expense categories, such as Food, or Transport and
        Shopping together. It shows what is left this month, and how last month went.
      </p>
      <Link to={budgetTarget(search, { drawer: 'new' })} className="btn btn-primary">
        New budget
      </Link>
    </section>
  );
}

function BudgetsLayout({
  shown,
  data,
  month,
  today,
  locale,
  search,
  selectedId,
}: {
  shown: BudgetMonth;
  data: { budgets: Budget[]; categories: Category[]; spending: CategoryTotal[] };
  month: string;
  today: string;
  locale: string;
  search: string;
  selectedId: string | undefined;
}) {
  const selected = selectedBudget(shown, selectedId) ?? selectedBudget(shown, undefined);
  return (
    <>
      <BudgetHatchDefs />
      <Summary shown={shown} locale={locale} />
      <div className="budgets-layout">
        <section className="card budget-list" aria-label="Budgets this month">
          {shown.dayToDay.length > 0 && (
            <div className="budget-group">
              <div className="budget-group-head">
                <h2 className="h2">Day-to-day</h2>
                <span className="t3">
                  {shown.pace ? 'The line marks today. Bars should not be ahead of it.' : 'Spent against each limit this month.'}
                </span>
              </div>
              <div className="budget-rows">
                {shown.pace && <PaceMarker pace={shown.pace} locale={locale} />}
                {shown.dayToDay.map((line) => (
                  <BudgetRow line={line} selected={line.budget.id === selected?.budget.id} locale={locale} search={search} key={line.budget.id} />
                ))}
              </div>
            </div>
          )}
          {shown.fixed.length > 0 && (
            <div className="budget-group">
              <div className="budget-group-head">
                <h2 className="h2">Fixed costs</h2>
                <span className="t3">Paid once a month, so they are not measured against the day.</span>
              </div>
              <div className="budget-rows">
                {shown.fixed.map((line) => (
                  <BudgetRow line={line} selected={line.budget.id === selected?.budget.id} locale={locale} search={search} key={line.budget.id} />
                ))}
              </div>
            </div>
          )}
          {shown.setAside.length > 0 && (
            <SetAside lines={shown.setAside} selectedId={selected?.budget.id} search={search} />
          )}
          {shown.dayToDay.length + shown.fixed.length > 0 && <BudgetLegend />}
        </section>
        {selected && (
          <BudgetDetails line={selected} data={data} month={month} today={today} locale={locale} search={search} />
        )}
      </div>
    </>
  );
}

/**
 * The page's figures: what is left for day-to-day spending, with what that is a day for the rest of
 * the month (D12), and what all the budgets add up to. One amount for each currency: they are not added.
 */
function Summary({ shown, locale }: { shown: BudgetMonth; locale: string }) {
  if (shown.summary.length === 0) return null;
  const daily = shown.dayToDay.length > 0;
  const perDay = daily ? perDayText(shown, locale) : '';
  return (
    <section className="budget-summary" aria-label="Budget summary">
      <div className="summary-main">
        <span className="summary-label">{daily ? 'Left for day-to-day spending' : 'Left in your budgets'}</span>
        <span className="figure summary-figure tnum">
          {amountsText(shown.summary, (sum) => (daily ? sum.leftDayToDayMinor : sum.leftAllMinor), locale)}
        </span>
        {perDay && <span className="summary-note">{perDay}</span>}
      </div>
      <dl className="summary-facts">
        <div className="summary-fact">
          <dt>All budgets</dt>
          <dd className="figure tnum">{amountsText(shown.summary, (sum) => sum.limitMinor, locale)}</dd>
        </div>
        <div className="summary-fact">
          <dt>Spent</dt>
          <dd className="figure tnum">{amountsText(shown.summary, (sum) => sum.spentMinor, locale)}</dd>
        </div>
        {daily && shown.fixed.length > 0 && (
          <div className="summary-fact">
            <dt>Left with fixed costs</dt>
            <dd className="figure tnum">{amountsText(shown.summary, (sum) => sum.leftAllMinor, locale)}</dd>
          </div>
        )}
      </dl>
    </section>
  );
}

/** One budget in the list: its name and what is spent, the bar, and what is left. A link, so the address names it. */
function BudgetRow({ line, selected, locale, search }: { line: BudgetLine; selected: boolean; locale: string; search: string }) {
  const pace = paceText(line, locale);
  return (
    <Link
      to={budgetTarget(search, { id: line.budget.id })}
      className="row pace budget-row"
      aria-current={selected ? 'true' : undefined}
    >
      <span className="row-main">
        <span className="clip row-name">{line.budget.name}</span>
        <span className="t3 tnum">{spentOfText(line, locale)}</span>
      </span>
      <BudgetBar line={line} />
      <span className="row-side">
        <span className={`tnum row-amount${line.over ? ' over-text' : ''}`}>{leftText(line, locale)}</span>
        {pace && <span className="t3 tnum">{pace}</span>}
      </span>
    </Link>
  );
}

/**
 * Budgets with no category to measure, closed until opened, below the others (D7): all their
 * categories are archived, or none is left. They are out of the totals, and each says what to do.
 */
function SetAside({ lines, selectedId, search }: { lines: BudgetLine[]; selectedId: string | undefined; search: string }) {
  return (
    <details className="budget-group set-aside">
      <summary className="archived-summary">
        <h2 className="h2 set-aside-title">Set aside</h2>
        <span className="t3 tnum">{lines.length === 1 ? '1 budget' : `${lines.length} budgets`}</span>
      </summary>
      <ul className="set-aside-list">
        {lines.map((line) => {
          const { budget } = line;
          const name = (
            <Link
              to={budgetTarget(search, { id: budget.id })}
              className="text-link"
              aria-current={budget.id === selectedId ? 'true' : undefined}
            >
              {budget.name}
            </Link>
          );
          return (
            <li className="set-aside-item" key={budget.id}>
              <span className="set-aside-text">
                {line.setAsideReason === 'archived' ? (
                  <>
                    {name}: its categories are all archived. It comes back when one is restored.
                  </>
                ) : (
                  <>
                    {name} has no categories left. Edit it to choose some, or delete it.
                  </>
                )}
              </span>
              <Link to={budgetTarget(search, { id: budget.id, drawer: 'edit' })} className="btn">
                Edit
              </Link>
            </li>
          );
        })}
      </ul>
    </details>
  );
}

const typeLabel = { day_to_day: 'Day-to-day', fixed: 'Fixed cost' } as const;

/** The selected budget: its limit, where the spending went by category, and the last six months. */
function BudgetDetails({
  line,
  data,
  month,
  today,
  locale,
  search,
}: {
  line: BudgetLine;
  data: { budgets: Budget[]; categories: Category[]; spending: CategoryTotal[] };
  month: string;
  today: string;
  locale: string;
  search: string;
}) {
  const { budget } = line;
  const elsewhere = elsewhereText(line.elsewhere, locale);
  return (
    <section className="card budget-details" aria-labelledby="budget-details-title">
      <div className="detail-head">
        <div className="detail-title">
          <h2 id="budget-details-title" className="h2 budget-details-title">
            {budget.name}
          </h2>
          <p className="t2 tnum">
            {formatMoney(budget.limitMinor, budget.currency, locale)} a month · {typeLabel[budget.type]}
          </p>
        </div>
        <Link to={budgetTarget(search, { id: budget.id, drawer: 'edit' })} className="btn">
          Edit budget
        </Link>
      </div>

      {line.setAsideReason === 'none' && (
        <p className="budget-note">
          This budget holds no category, so it is left out of the totals. Edit it to choose some. A category you
          delete or merge leaves its budget.
        </p>
      )}
      {line.setAsideReason === 'archived' && (
        <p className="budget-note">
          All the categories of this budget are archived, so it is left out of the totals. Restore one in Settings,
          or edit the budget to choose others.
        </p>
      )}

      <div className="budget-breakdown">
        <h3 className="h2 budget-subtitle">Where it goes</h3>
        <ul className="budget-categories">
          {line.categories.map((category) => (
            <li className="budget-category" key={category.id}>
              <span className={`swatch category-swatch ${category.className}`} aria-hidden="true" />
              <span className="clip">
                {category.name}
                {category.archived && <span className="t3"> · archived</span>}
              </span>
              <span className="tnum budget-category-amount">{formatMoney(category.spentMinor, budget.currency, locale)}</span>
            </li>
          ))}
        </ul>
        {elsewhere && <p className="t3 budget-elsewhere">{elsewhere}</p>}
      </div>

      {line.setAsideReason !== 'none' && (
        <BudgetHistoryChart
          history={budgetHistory(budget, data.spending, data.categories, month, today, locale)}
          currency={budget.currency}
          limitMinor={budget.limitMinor}
          locale={locale}
        />
      )}
    </section>
  );
}
