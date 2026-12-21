import { useQuery } from '@tanstack/react-query';
import type { Account, DailyTotal } from '@extracker/shared';
import { accountsQuery } from './accounts.ts';
import { defaultCurrency } from './analytics-figures.ts';
import { formatMonthName } from './dates.ts';
import { LoadError } from './LoadError.tsx';
import { formatWholeMoney } from './money.ts';
import { dailyRange, spendingAgainst, spendingHeadline, spendingSentence, type DashboardMonth } from './overview-figures.ts';
import { dailyTotalsQuery } from './totals.ts';

/**
 * The dashboard's Spending against card (phase 1.9's D9): what the month shown has spent so far,
 * day by day, against the month before. It shows the day picked in the overview, so one control
 * serves both and a keyboard reaches it. It asks for the same days as the overview, so the two share
 * one request.
 */
export function SpendingAgainstCard({ locale, baseCurrency, shown }: { locale: string; baseCurrency: string; shown: DashboardMonth }) {
  const accounts = useQuery(accountsQuery);
  const daily = useQuery(dailyTotalsQuery(dailyRange(shown)));
  const queries = [accounts, daily];
  const ready = accounts.data !== undefined && daily.data !== undefined;

  return (
    <SpendingAgainstCardView
      locale={locale}
      baseCurrency={baseCurrency}
      shown={shown}
      status={ready ? 'ready' : queries.some((query) => query.error) ? 'error' : 'loading'}
      fetching={queries.some((query) => query.isFetching)}
      data={accounts.data && daily.data ? { accounts: accounts.data.accounts, dailyTotals: daily.data.dailyTotals } : undefined}
      onRetry={() => {
        for (const query of queries) if (query.error) void query.refetch();
      }}
    />
  );
}

export interface SpendingAgainstCardViewProps {
  locale: string;
  baseCurrency: string;
  shown: DashboardMonth;
  status: 'loading' | 'error' | 'ready';
  /** A request is running, so Retry waits. */
  fetching: boolean;
  data: { accounts: Account[]; dailyTotals: DailyTotal[] } | undefined;
  onRetry: () => void;
}

export function SpendingAgainstCardView({ locale, baseCurrency, shown, status, fetching, data, onRetry }: SpendingAgainstCardViewProps) {
  const ready = status === 'ready' && data ? data : undefined;
  const currency = ready ? defaultCurrency(ready.accounts, baseCurrency) : undefined;
  const figures = ready && currency ? spendingAgainst(ready.dailyTotals, currency, shown) : undefined;
  const monthName = formatMonthName(shown.month, locale);
  const previousName = formatMonthName(shown.previousMonth, locale);
  const label = (x: number) => (x === 0 ? 'start' : x === 100 ? 'end' : 'middle');

  return (
    <section className="card spending-card" aria-labelledby="spending-against-title">
      <div className="card-head">
        <h2 id="spending-against-title" className="h2">
          Spending against {previousName}
        </h2>
      </div>
      {status === 'loading' && (
        <p role="status" className="t2">
          Loading your spending…
        </p>
      )}
      {status === 'error' && !ready && <LoadError title="Cannot load your spending" fetching={fetching} onRetry={onRetry} />}
      {ready && !figures && <p className="t2">Add an account to compare your spending with {previousName}.</p>}
      {figures && figures.empty && <p className="t2">Nothing spent in {monthName} or {previousName} yet.</p>}
      {figures && !figures.empty && (
        <>
          <div className="spending-figure" aria-live="polite">
            <span className="figure spending-headline">{spendingHeadline(figures, locale)}</span>
            <span className="t2 tnum">{spendingSentence(figures, locale)}</span>
          </div>
          <div className="spending-legend t2">
            <span className="spending-key">
              <span className="legend-line legend-now" aria-hidden="true" />
              {monthName}
            </span>
            <span className="spending-key">
              <span className="legend-line legend-prev" aria-hidden="true" />
              {previousName}
            </span>
          </div>
          <div className="balance-chart">
            <svg className="balance-axis" width="100%" height="100%" aria-hidden="true" focusable="false">
              {figures.gridlines.map((line) => (
                <text className="axis-label tnum" x="100%" y={`${line.y}%`} textAnchor="end" dominantBaseline="middle" key={line.valueMinor}>
                  {formatWholeMoney(line.valueMinor, figures.currency, locale)}
                </text>
              ))}
            </svg>
            <div className="balance-plot">
              <svg
                className="balance-fill"
                viewBox={`0 0 ${Math.max(figures.columns - 1, 1)} 100`}
                preserveAspectRatio="none"
                role="img"
                aria-label={`Spending so far: ${spendingSentence(figures, locale)}`}
              >
                <path className="running-prev" d={figures.previousPath} vectorEffect="non-scaling-stroke" />
                <path className="running-now" d={figures.nowPath} vectorEffect="non-scaling-stroke" />
              </svg>
              <svg className="balance-overlay" width="100%" height="100%" aria-hidden="true" focusable="false">
                {figures.gridlines.map((line) => (
                  <line className={line.valueMinor === 0 ? 'chart-base' : 'chart-grid'} x1="0" x2="100%" y1={`${line.y}%`} y2={`${line.y}%`} key={line.valueMinor} />
                ))}
                <line className="chart-guide" x1={`${figures.dot.x}%`} x2={`${figures.dot.x}%`} y1="0" y2="100%" />
                <circle className="balance-dot" cx={`${figures.dot.x}%`} cy={`${figures.dot.y}%`} r="6" />
              </svg>
            </div>
            <span />
            <svg className="balance-months t3" width="100%" height="24" aria-hidden="true" focusable="false">
              {figures.dayLabels.map((day) => (
                <text className="month-label-text" x={`${day.x}%`} y="16" textAnchor={label(day.x)} key={day.day}>
                  {day.day}
                </text>
              ))}
            </svg>
          </div>
        </>
      )}
    </section>
  );
}
