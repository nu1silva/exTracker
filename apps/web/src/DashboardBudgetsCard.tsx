import { useQuery } from '@tanstack/react-query';
import { Link } from 'react-router';
import type { Budget, Category, CategoryTotal } from '@extracker/shared';
import { BudgetBar, BudgetHatchDefs, PaceMarker } from './BudgetBar.tsx';
import { budgetTarget } from './budget-address.ts';
import { budgetMonth, leftText, spendingRange } from './budget-figures.ts';
import { budgetsQuery } from './budgets.ts';
import { categoriesQuery } from './categories.ts';
import { LoadError } from './LoadError.tsx';
import { formatMoney } from './money.ts';
import type { DashboardMonth } from './overview-figures.ts';
import { categoryTotalsQuery } from './totals.ts';

/**
 * The dashboard's Day-to-day budgets card: the day-to-day budgets of the month shown, with the line
 * for today in the current month. It reads the same six months as the Budgets tab (D13), so the tab
 * opens from the cache, and the same figures, so the two agree. Fixed costs and set-aside budgets are
 * not on it. `shown` has the month, and today, which the page read once (phase 1.9's D1).
 */
export function DashboardBudgetsCard({ locale, shown }: { locale: string; shown: DashboardMonth }) {
  const { today, month } = shown;
  const budgets = useQuery(budgetsQuery);
  const categories = useQuery(categoriesQuery);
  const spending = useQuery(categoryTotalsQuery(spendingRange(month)));
  const queries = [budgets, categories, spending];
  const ready = budgets.data !== undefined && categories.data !== undefined && spending.data !== undefined;

  return (
    <DashboardBudgetsCardView
      locale={locale}
      month={month}
      today={today}
      status={ready ? 'ready' : queries.some((query) => query.error) ? 'error' : 'loading'}
      fetching={queries.some((query) => query.isFetching)}
      data={
        budgets.data && categories.data && spending.data
          ? { budgets: budgets.data.budgets, categories: categories.data.categories, spending: spending.data.categoryTotals }
          : undefined
      }
      onRetry={() => {
        for (const query of queries) if (query.error) void query.refetch();
      }}
    />
  );
}

export interface DashboardBudgetsCardViewProps {
  locale: string;
  /** The month shown, `2026-11`. */
  month: string;
  /** Today, which the line marks in the current month. */
  today: string;
  status: 'loading' | 'error' | 'ready';
  /** A request is running, so Retry waits. */
  fetching: boolean;
  data: { budgets: Budget[]; categories: Category[]; spending: CategoryTotal[] } | undefined;
  onRetry: () => void;
}

export function DashboardBudgetsCardView({ locale, month, today, status, fetching, data, onRetry }: DashboardBudgetsCardViewProps) {
  const ready = status === 'ready' && data ? data : undefined;
  const shown = ready ? budgetMonth(ready.budgets, ready.categories, ready.spending, month, today, locale) : undefined;
  const lines = shown?.dayToDay ?? [];

  return (
    <section className="card budgets-card" aria-labelledby="dashboard-budgets-title">
      <div className="card-head">
        <h2 id="dashboard-budgets-title" className="h2">
          Day-to-day budgets
        </h2>
        <Link to="/budgets" className="card-link">
          All budgets
        </Link>
      </div>
      {status === 'loading' && (
        <p role="status" className="t2">
          Loading your budgets…
        </p>
      )}
      {status === 'error' && !ready && <LoadError title="Cannot load your budgets" fetching={fetching} onRetry={onRetry} />}
      {ready && lines.length === 0 && (
        <>
          <p className="t2">No day-to-day budgets yet.</p>
          <Link to={budgetTarget('', { drawer: 'new' })} className="btn budgets-card-new">
            New budget
          </Link>
        </>
      )}
      {ready && shown && lines.length > 0 && (
        <>
          <BudgetHatchDefs />
          <div className="budget-rows">
            {shown.pace && <PaceMarker pace={shown.pace} locale={locale} />}
            {lines.map((line) => (
              <Link to={budgetTarget('', { id: line.budget.id })} className="row pace budget-row" key={line.budget.id}>
                <span className="row-main">
                  <span className="clip row-name">{line.budget.name}</span>
                  <span className="t3 tnum">of {formatMoney(line.budget.limitMinor, line.budget.currency, locale)}</span>
                </span>
                <BudgetBar line={line} />
                <span className={`tnum row-amount budget-left${line.over ? ' over-text' : ''}`}>{leftText(line, locale)}</span>
              </Link>
            ))}
          </div>
          {shown.pace && (
            <p className="t2 budgets-card-note">
              The line marks today. A bar that has passed it is being spent faster than the month is passing.
            </p>
          )}
        </>
      )}
    </section>
  );
}
