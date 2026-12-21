import { useQuery } from '@tanstack/react-query';
import { Link } from 'react-router';
import type { Account, BalanceAt, DailyTotal } from '@extracker/shared';
import { accountsQuery } from './accounts.ts';
import { defaultCurrency } from './analytics-figures.ts';
import { budgetMonth, spendingRange, type BudgetMonth } from './budget-figures.ts';
import { budgetsQuery } from './budgets.ts';
import { categoriesQuery } from './categories.ts';
import { formatMonth, shiftMonth } from './dates.ts';
import { LoadError } from './LoadError.tsx';
import { formatMoney } from './money.ts';
import { Chevron } from './MonthNav.tsx';
import { DayButtons, PickedDay, StepChartView } from './OverviewChart.tsx';
import {
  balanceElsewhereText,
  changeSentence,
  dailyRange,
  keptFact,
  leftForDayToDay,
  overviewDates,
  overviewMonth,
  stepChart,
  type DashboardMonth,
} from './overview-figures.ts';
import { balancesQuery, categoryTotalsQuery, dailyTotalsQuery } from './totals.ts';

/**
 * The dashboard's overview (phase 1.9): the total balance of the month shown, its line by day, the
 * day picked, and four facts. It combines the queries; `OverviewView` draws them. The facts that
 * come from the budgets do not hold it up: if they fail to load, the fourth one is left out.
 */
export function Overview({
  locale,
  baseCurrency,
  shown,
  onMonth,
  onDay,
}: {
  locale: string;
  baseCurrency: string;
  shown: DashboardMonth;
  onMonth: (month: string) => void;
  onDay: (day: number) => void;
}) {
  const accounts = useQuery(accountsQuery);
  const balances = useQuery(balancesQuery(overviewDates(shown)));
  const daily = useQuery(dailyTotalsQuery(dailyRange(shown)));
  const budgets = useQuery(budgetsQuery);
  const categories = useQuery(categoriesQuery);
  // The same range as the Budgets tab and its dashboard card, so the three share one request.
  const spending = useQuery(categoryTotalsQuery(spendingRange(shown.month)));
  const queries = [accounts, balances, daily];
  const ready = accounts.data !== undefined && balances.data !== undefined && daily.data !== undefined;

  return (
    <OverviewView
      locale={locale}
      baseCurrency={baseCurrency}
      shown={shown}
      status={ready ? 'ready' : queries.some((query) => query.error) ? 'error' : 'loading'}
      fetching={queries.some((query) => query.isFetching)}
      data={
        accounts.data && balances.data && daily.data
          ? {
              accounts: accounts.data.accounts,
              balances: balances.data.balances,
              dailyTotals: daily.data.dailyTotals,
              budgets:
                budgets.data && categories.data && spending.data
                  ? budgetMonth(budgets.data.budgets, categories.data.categories, spending.data.categoryTotals, shown.month, shown.today, locale)
                  : undefined,
            }
          : undefined
      }
      onMonth={onMonth}
      onDay={onDay}
      onRetry={() => {
        for (const query of queries) if (query.error) void query.refetch();
      }}
    />
  );
}

export interface OverviewViewProps {
  locale: string;
  baseCurrency: string;
  shown: DashboardMonth;
  status: 'loading' | 'error' | 'ready';
  /** A request is running, so Retry waits. */
  fetching: boolean;
  data: { accounts: Account[]; balances: BalanceAt[]; dailyTotals: DailyTotal[]; budgets: BudgetMonth | undefined } | undefined;
  onMonth: (month: string) => void;
  onDay: (day: number) => void;
  onRetry: () => void;
}

export function OverviewView({ locale, baseCurrency, shown, status, fetching, data, onMonth, onDay, onRetry }: OverviewViewProps) {
  const ready = status === 'ready' && data ? data : undefined;
  const currency = ready ? defaultCurrency(ready.accounts, baseCurrency) : undefined;
  const overview =
    ready && currency
      ? overviewMonth({ shown, currency, accounts: ready.accounts, balances: ready.balances, dailyTotals: ready.dailyTotals })
      : undefined;
  const chart = overview ? stepChart(overview, shown) : undefined;
  const left = overview && ready?.budgets ? leftForDayToDay(ready.budgets, overview.currency, locale) : undefined;
  const kept = overview ? keptFact(overview, shown.isCurrent, locale) : undefined;
  const money = (minor: number) => formatMoney(minor, overview?.currency ?? baseCurrency, locale);
  const change = overview ? changeSentence(overview, shown.previousMonth, locale) : '';
  const name = formatMonth(shown.month, locale);

  return (
    <section className="overview" aria-label={`${name} overview`}>
      <div className="overview-top">
        <div className="overview-main">
          <div className="overview-nav">
            <button
              type="button"
              className="icon-btn overview-arrow"
              aria-label="Previous month"
              disabled={!shown.hasPrevious}
              onClick={() => onMonth(shiftMonth(shown.month, -1))}
            >
              <Chevron direction="left" />
            </button>
            <h1 className="overview-month">{name}</h1>
            <button
              type="button"
              className="icon-btn overview-arrow"
              aria-label="Next month"
              disabled={!shown.hasNext}
              onClick={() => onMonth(shiftMonth(shown.month, 1))}
            >
              <Chevron direction="right" />
            </button>
          </div>
          {status === 'loading' && (
            <p role="status" className="overview-note">
              Loading your overview…
            </p>
          )}
          {status === 'error' && !ready && <LoadError title="Cannot load your overview" fetching={fetching} onRetry={onRetry} />}
          {ready && !overview && (
            <>
              <p className="overview-note">Add an account to see your balance and where it goes.</p>
              <Link to="/accounts/new" className="btn overview-add">
                Add an account
              </Link>
            </>
          )}
          {overview && (
            <>
              <div className="overview-label">Total balance</div>
              <div className="figure overview-total tnum">{overview.totalMinor === undefined ? '—' : money(overview.totalMinor)}</div>
              {change !== '' && <div className="overview-note">{change}</div>}
              {overview.elsewhere.length > 0 && <div className="overview-note">{balanceElsewhereText(overview.elsewhere, locale)}</div>}
            </>
          )}
        </div>
        {overview && chart && (
          <div className="overview-side">
            <PickedDay overview={overview} shown={shown} locale={locale} />
            <div className="overview-scroll">
              <div className="overview-chart">
                <StepChartView chart={chart} overview={overview} shown={shown} locale={locale} />
                <DayButtons shown={shown} columns={chart.columns} locale={locale} onDay={onDay} />
              </div>
            </div>
          </div>
        )}
      </div>
      {overview && kept && (
        <dl className="overview-facts">
          <div className="overview-fact">
            <dt>Money in</dt>
            <dd className="figure tnum">{money(overview.inMinor)}</dd>
          </div>
          <div className="overview-fact">
            <dt>Money out</dt>
            <dd className="figure tnum">{money(overview.outMinor)}</dd>
          </div>
          <div className="overview-fact">
            <dt>{kept.label}</dt>
            <dd className="figure tnum">{kept.amount}</dd>
          </div>
          {left && (
            <div className="overview-fact">
              <dt>{left.label}</dt>
              <dd className="figure tnum">{money(left.amountMinor)}</dd>
            </div>
          )}
        </dl>
      )}
    </section>
  );
}
