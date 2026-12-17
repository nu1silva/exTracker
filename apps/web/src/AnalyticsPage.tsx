import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Link, useSearchParams } from 'react-router';
import type { Account, BalanceAt, Category, CategoryTotal } from '@extracker/shared';
import { accountsQuery } from './accounts.ts';
import {
  PERIOD_KINDS,
  PERIOD_LABELS,
  changeAnalyticsAddress,
  readAnalyticsAddress,
  type AnalyticsAddress,
  type PeriodKind,
} from './analytics-address.ts';
import {
  analyticsPeriod,
  balanceSeries,
  categorySpending,
  changeCustomRange,
  comparisonRange,
  customMonthChoices,
  monthlyFlows,
  scopeAccountIds,
  scopeChoices,
  scopeOf,
  selectedMonth,
  totalsInScope,
} from './analytics-figures.ts';
import { BalanceChart } from './BalanceChart.tsx';
import { categoriesQuery } from './categories.ts';
import { CategorySpending } from './CategorySpending.tsx';
import { formatMonth, todayIsoDate } from './dates.ts';
import { FlowChart, type FlowView } from './FlowChart.tsx';
import { LoadError } from './LoadError.tsx';
import { useCurrentUser } from './RequireUser.tsx';
import { balancesQuery, categoryTotalsQuery } from './totals.ts';

/**
 * The Analytics tab, at /analytics (phase 1.8). The period, the month selected and what is shown, one
 * account or all the accounts in one currency, are in the address (D14). Chart or Table, and the
 * category that is open, are only in the page: they are how something is looked at.
 */
export function AnalyticsPage() {
  const user = useCurrentUser();
  const [params, setParams] = useSearchParams();
  const [today] = useState(() => todayIsoDate());
  const [view, setView] = useState<FlowView>('chart');
  const [openId, setOpenId] = useState<string | undefined>(undefined);
  const address = readAnalyticsAddress(params);
  const period = analyticsPeriod(address, today, user.locale);
  const comparison = comparisonRange(selectedMonth(period, address), today, user.locale);

  const accounts = useQuery(accountsQuery);
  const categories = useQuery(categoriesQuery);
  const totals = useQuery(categoryTotalsQuery({ from: period.from, to: period.to }));
  const previous = useQuery(categoryTotalsQuery({ from: comparison.from, to: comparison.to }));
  const balances = useQuery(balancesQuery(period.balanceDates));

  const queries = [accounts, categories, totals, previous, balances];
  const ready =
    accounts.data !== undefined &&
    categories.data !== undefined &&
    totals.data !== undefined &&
    previous.data !== undefined &&
    balances.data !== undefined;
  const status = ready ? 'ready' : queries.some((query) => query.error) ? 'error' : 'loading';

  return (
    <AnalyticsView
      locale={user.locale}
      baseCurrency={user.baseCurrency}
      status={status}
      fetching={queries.some((query) => query.isFetching)}
      onRetry={() => {
        for (const query of queries) if (query.error) void query.refetch();
      }}
      today={today}
      address={address}
      data={
        accounts.data && categories.data && totals.data && previous.data && balances.data
          ? {
              accounts: accounts.data.accounts,
              categories: categories.data.categories,
              totals: totals.data.categoryTotals,
              previousTotals: previous.data.categoryTotals,
              balances: balances.data.balances,
            }
          : undefined
      }
      view={view}
      openId={openId}
      onView={setView}
      onToggle={(categoryId) => setOpenId((current) => (current === categoryId ? undefined : categoryId))}
      // A new period starts on its own last month.
      onPeriod={(kind) =>
        setParams((current) => {
          const shown = analyticsPeriod(readAnalyticsAddress(current), today, user.locale);
          const first = shown.months[0] ?? null;
          const last = shown.months[shown.months.length - 1] ?? null;
          return changeAnalyticsAddress(current, {
            period: kind,
            from: kind === 'custom' ? first : null,
            to: kind === 'custom' ? last : null,
            month: null,
          });
        })
      }
      onRange={(change) =>
        setParams((current) => {
          const shown = analyticsPeriod(readAnalyticsAddress(current), today, user.locale);
          const range = { from: shown.months[0] ?? '', to: shown.months[shown.months.length - 1] ?? '' };
          return changeAnalyticsAddress(current, { period: 'custom', ...changeCustomRange(range, change, today), month: null });
        })
      }
      onScope={(value) =>
        setParams((current) => {
          const [kind, ...rest] = value.split(':');
          const chosen = rest.join(':');
          return changeAnalyticsAddress(current, kind === 'account' ? { accountId: chosen } : { currency: chosen });
        })
      }
      // Choosing a month is not a step to go Back through.
      onMonth={(month) => setParams((current) => changeAnalyticsAddress(current, { month }), { replace: true })}
    />
  );
}

export interface AnalyticsData {
  accounts: Account[];
  categories: Category[];
  /** The rows of the period, and of the month the selected one is compared with. */
  totals: CategoryTotal[];
  previousTotals: CategoryTotal[];
  balances: BalanceAt[];
}

export interface AnalyticsViewProps {
  locale: string;
  baseCurrency: string;
  /** `ready` once all the data is there, whatever a later refresh did: the page keeps what it has. */
  status: 'loading' | 'error' | 'ready';
  /** A request is running, so Retry waits. */
  fetching: boolean;
  onRetry: () => void;
  /** Today, read when the page opened. */
  today: string;
  address: AnalyticsAddress;
  data: AnalyticsData | undefined;
  view: FlowView;
  /** The category that is open in Spending by category. */
  openId: string | undefined;
  onView: (view: FlowView) => void;
  onToggle: (categoryId: string) => void;
  onPeriod: (kind: PeriodKind) => void;
  /** One end of a custom range changed. */
  onRange: (change: { from: string } | { to: string }) => void;
  /** The menu's value: `currency:EUR` or `account:<id>`. */
  onScope: (value: string) => void;
  onMonth: (month: string) => void;
}

export function AnalyticsView(props: AnalyticsViewProps) {
  const { locale, baseCurrency, status, fetching, today, address, data } = props;
  const ready = status === 'ready' && data ? data : undefined;
  const period = analyticsPeriod(address, today, locale);
  const month = selectedMonth(period, address);
  const scope = ready ? scopeOf(address, ready.accounts, baseCurrency) : undefined;

  return (
    <main className="page">
      <title>Analytics · exTracker</title>
      <div className="page-head">
        <div className="page-head-text">
          <h1 className="h1">Analytics</h1>
          {ready && scope && (
            <p className="t2 tnum">
              {period.label}
              {scope.accountName === undefined ? '' : `, ${scope.accountName}`}, in {scope.currency}
            </p>
          )}
        </div>
        {ready && scope && <Filters {...props} data={ready} periodKind={period.kind} first={period.months[0]} last={period.months[period.months.length - 1]} scopeValue={scope.value} />}
      </div>

      {status === 'loading' && (
        <p role="status" className="t2">
          Loading your analytics…
        </p>
      )}
      {status === 'error' && !ready && <LoadError title="Cannot load your analytics" fetching={fetching} onRetry={props.onRetry} />}
      {ready && !scope && (
        <section className="card empty-card" aria-labelledby="no-accounts">
          <h2 id="no-accounts" className="h2">
            No accounts yet
          </h2>
          <p className="t2">Add an account to see where your money goes.</p>
          <Link to="/accounts/new" className="btn btn-primary">
            Add account
          </Link>
        </section>
      )}
      {ready && scope && <Cards {...props} data={ready} scope={scope} period={period} month={month} />}
    </main>
  );
}

function Filters({
  locale,
  baseCurrency,
  today,
  data,
  periodKind,
  first,
  last,
  scopeValue,
  onPeriod,
  onRange,
  onScope,
}: AnalyticsViewProps & { data: AnalyticsData; periodKind: PeriodKind; first: string | undefined; last: string | undefined; scopeValue: string }) {
  const choices = scopeChoices(data.accounts, baseCurrency, locale);
  const months = customMonthChoices(data.accounts, today, locale);
  // A range from the address may be older than the list goes: its ends stay choosable.
  const monthOptions = (current: string | undefined) =>
    current === undefined || months.some((choice) => choice.value === current)
      ? months
      : [{ value: current, label: formatMonth(current, locale) }, ...months];
  return (
    <div className="analytics-filters">
      <label className="label analytics-filter">
        Period
        <select className="field" name="period" value={periodKind} onChange={(event) => onPeriod(event.target.value as PeriodKind)}>
          {PERIOD_KINDS.map((kind) => (
            <option value={kind} key={kind}>
              {PERIOD_LABELS[kind]}
            </option>
          ))}
        </select>
      </label>
      {periodKind === 'custom' && (
        <>
          <label className="label analytics-filter">
            From
            <select className="field" name="from" value={first} onChange={(event) => onRange({ from: event.target.value })}>
              {monthOptions(first).map((choice) => (
                <option value={choice.value} key={choice.value}>
                  {choice.label}
                </option>
              ))}
            </select>
          </label>
          <label className="label analytics-filter">
            To
            <select className="field" name="to" value={last} onChange={(event) => onRange({ to: event.target.value })}>
              {monthOptions(last).map((choice) => (
                <option value={choice.value} key={choice.value}>
                  {choice.label}
                </option>
              ))}
            </select>
          </label>
        </>
      )}
      <label className="label analytics-filter">
        Accounts
        <select className="field" name="accounts" value={scopeValue} onChange={(event) => onScope(event.target.value)}>
          {choices.currencies.map((choice) => (
            <option value={choice.value} key={choice.value}>
              {choice.label}
            </option>
          ))}
          {choices.accounts.map((choice) => (
            <option value={choice.value} key={choice.value}>
              {choice.label}
            </option>
          ))}
          {choices.archived.length > 0 && (
            <optgroup label="Archived">
              {choices.archived.map((choice) => (
                <option value={choice.value} key={choice.value}>
                  {choice.label}
                </option>
              ))}
            </optgroup>
          )}
        </select>
      </label>
    </div>
  );
}

function Cards({
  locale,
  today,
  data,
  scope,
  period,
  month,
  view,
  openId,
  onView,
  onToggle,
  onMonth,
}: AnalyticsViewProps & {
  data: AnalyticsData;
  scope: NonNullable<ReturnType<typeof scopeOf>>;
  period: ReturnType<typeof analyticsPeriod>;
  month: string;
}) {
  const ids = scopeAccountIds(data.accounts, scope);
  const rows = totalsInScope(data.totals, ids);
  const previousRows = totalsInScope(data.previousTotals, ids);
  const flows = monthlyFlows(rows, period.months);
  const comparison = comparisonRange(month, today, locale);
  const spending = categorySpending(rows, previousRows, data.categories, month, locale);
  const series = balanceSeries(data.balances, ids, period.balanceDates);

  return (
    <>
      <FlowChart
        flows={flows}
        period={period}
        selected={month}
        today={today}
        currency={scope.currency}
        locale={locale}
        view={view}
        onView={onView}
        onSelect={onMonth}
      />
      <div className="analytics-pair">
        <CategorySpending
          spending={spending}
          comparison={comparison}
          month={month}
          accountId={scope.accountId}
          currency={scope.currency}
          locale={locale}
          openId={openId}
          onToggle={onToggle}
        />
        <BalanceChart values={series} period={period} selected={month} today={today} currency={scope.currency} locale={locale} />
      </div>
    </>
  );
}
