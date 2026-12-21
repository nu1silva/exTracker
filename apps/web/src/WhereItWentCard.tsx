import { Fragment, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Link } from 'react-router';
import type { Account, Category, CategoryTotal } from '@extracker/shared';
import { accountsQuery } from './accounts.ts';
import { comparisonRange, defaultCurrency, monthToDateLabel, whereItWent, type WhereCategory } from './analytics-figures.ts';
import { elsewhereText } from './budget-figures.ts';
import { categoriesQuery } from './categories.ts';
import { formatMonthName, monthOf, monthRange } from './dates.ts';
import { LoadError } from './LoadError.tsx';
import { formatMoney } from './money.ts';
import type { DashboardMonth } from './overview-figures.ts';
import { categoryTotalsQuery } from './totals.ts';

/**
 * The dashboard's Where it went card (D13): the month shown so far, by category, in the currency the
 * accounts mostly use, against the same days of the month before (the whole month before for a past
 * month, phase 1.9's D1). It is the Analytics tab's Spending by category for that month, from the
 * same figures. The dashboard has no menu, so what other currencies spent is listed under it, as the
 * budgets do, and not counted. `shown` has the month, and today, which the page read once.
 */
export function WhereItWentCard({ locale, baseCurrency, shown }: { locale: string; baseCurrency: string; shown: DashboardMonth }) {
  const { today, month } = shown;
  const [openId, setOpenId] = useState<string | undefined>(undefined);
  const comparison = comparisonRange(month, today, locale);
  const accounts = useQuery(accountsQuery);
  const categories = useQuery(categoriesQuery);
  // The same range as the Analytics tab's "This month" for the current month, so the tab opens from the cache.
  const totals = useQuery(categoryTotalsQuery({ from: monthRange(month).from, to: shown.lastDate }));
  const previous = useQuery(categoryTotalsQuery({ from: comparison.from, to: comparison.to }));
  const queries = [accounts, categories, totals, previous];
  const ready = accounts.data !== undefined && categories.data !== undefined && totals.data !== undefined && previous.data !== undefined;

  return (
    <WhereItWentCardView
      locale={locale}
      baseCurrency={baseCurrency}
      month={month}
      today={today}
      status={ready ? 'ready' : queries.some((query) => query.error) ? 'error' : 'loading'}
      fetching={queries.some((query) => query.isFetching)}
      data={
        accounts.data && categories.data && totals.data && previous.data
          ? {
              accounts: accounts.data.accounts,
              categories: categories.data.categories,
              totals: totals.data.categoryTotals,
              previousTotals: previous.data.categoryTotals,
            }
          : undefined
      }
      openId={openId}
      onToggle={(categoryId) => setOpenId((current) => (current === categoryId ? undefined : categoryId))}
      onRetry={() => {
        for (const query of queries) if (query.error) void query.refetch();
      }}
    />
  );
}

export interface WhereItWentCardViewProps {
  locale: string;
  baseCurrency: string;
  /** The month shown, `2026-12`. */
  month: string;
  /** Today, which a month that is not over is counted to. */
  today: string;
  status: 'loading' | 'error' | 'ready';
  /** A request is running, so Retry waits. */
  fetching: boolean;
  data: { accounts: Account[]; categories: Category[]; totals: CategoryTotal[]; previousTotals: CategoryTotal[] } | undefined;
  /** The category that is open. */
  openId: string | undefined;
  onToggle: (categoryId: string) => void;
  onRetry: () => void;
}

const BAR_HEIGHT = 14;

/** A segment's place and width on the bar, in percent. Only categories above zero have one. */
function segments(categories: WhereCategory[]): { category: WhereCategory; x: number; width: number }[] {
  const positive = categories.filter((category) => category.amountMinor > 0);
  const total = positive.reduce((sum, category) => sum + category.amountMinor, 0);
  let before = 0;
  return positive.map((category) => {
    const x = (before / total) * 100;
    before += category.amountMinor;
    return { category, x: Math.round(x * 100) / 100, width: Math.round((category.amountMinor / total) * 10000) / 100 };
  });
}

export function WhereItWentCardView({ locale, baseCurrency, month, today, status, fetching, data, openId, onToggle, onRetry }: WhereItWentCardViewProps) {
  const ready = status === 'ready' && data ? data : undefined;
  const isCurrent = month === monthOf(today);
  const currency = ready ? defaultCurrency(ready.accounts, baseCurrency) : undefined;
  const shown = ready && currency ? whereItWent(ready.totals, ready.previousTotals, ready.categories, currency, month, locale) : undefined;
  const comparison = comparisonRange(month, today, locale);
  const money = (minor: number) => formatMoney(minor, shown?.currency ?? baseCurrency, locale);
  const bar = shown ? segments(shown.categories) : [];

  return (
    <section className="card where-card" aria-labelledby="where-it-went-title">
      <div className="card-head">
        <h2 id="where-it-went-title" className="h2">
          Where it went
        </h2>
        <Link to="/analytics" className="card-link">
          Analytics
        </Link>
      </div>
      <p className="t3 tnum">
        {isCurrent ? monthToDateLabel(today, locale) : formatMonthName(month, locale)}, compared with {comparison.label}
      </p>
      {status === 'loading' && (
        <p role="status" className="t2">
          Loading where your money went…
        </p>
      )}
      {status === 'error' && !ready && <LoadError title="Cannot load where your money went" fetching={fetching} onRetry={onRetry} />}
      {ready && !shown && <p className="t2">Add an account to see where your money goes.</p>}
      {shown && shown.categories.length === 0 && <p className="t2">{isCurrent ? 'No spending yet this month.' : 'No spending this month.'}</p>}
      {shown && shown.categories.length > 0 && (
        <>
          {bar.length > 0 && (
            <svg
              className="share-bar"
              width="100%"
              height={BAR_HEIGHT}
              role="img"
              aria-label={`Share of spending: ${bar.map(({ category }) => `${category.name} ${category.sharePercent}%`).join(', ')}`}
              focusable="false"
            >
              {bar.map(({ category, x, width }) => (
                <rect
                  className={`share-segment ${category.className}${openId !== undefined && openId !== category.id ? ' is-dim' : ''}`}
                  x={`${x}%`}
                  y="0"
                  width={`${width}%`}
                  height={BAR_HEIGHT}
                  rx="4"
                  key={category.id}
                />
              ))}
            </svg>
          )}
          <div className="where-rows">
            {shown.categories.map((category) => {
              const open = openId === category.id;
              return (
                <Fragment key={category.id}>
                  <button
                    type="button"
                    className="row catrow where-row"
                    aria-expanded={open}
                    aria-controls={`where-${category.id}`}
                    onClick={() => onToggle(category.id)}
                  >
                    <span className={`swatch category-swatch ${category.className}`} aria-hidden="true" />
                    <span className="clip where-name">{category.archived ? `${category.name} (archived)` : category.name}</span>
                    <span className="tnum right t3">{category.sharePercent === undefined ? '' : `${category.sharePercent}%`}</span>
                    <span className="tnum right where-amount">{money(category.amountMinor)}</span>
                    <span className="tnum right t3 clip">{category.changeText}</span>
                  </button>
                  {open && (
                    <ul className="where-subs" id={`where-${category.id}`}>
                      {category.subcategories.map((sub) => (
                        <li className="subrow t2" key={sub.id}>
                          <span className="clip">{sub.archived ? `${sub.name} (archived)` : sub.name}</span>
                          <span className="tnum">{money(sub.amountMinor)}</span>
                        </li>
                      ))}
                    </ul>
                  )}
                </Fragment>
              );
            })}
          </div>
        </>
      )}
      {shown && shown.elsewhere.length > 0 && <p className="t2 where-elsewhere">{elsewhereText(shown.elsewhere, locale)}</p>}
    </section>
  );
}
