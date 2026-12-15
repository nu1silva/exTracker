import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Link } from 'react-router';
import type { Account, Category, MoneyRecord } from '@extracker/shared';
import { accountsQuery } from './accounts.ts';
import { categoriesQuery } from './categories.ts';
import { monthOf, todayIsoDate } from './dates.ts';
import { LoadError } from './LoadError.tsx';
import { drawerSearch } from './record-form.ts';
import {
  formatRecordAmount,
  latestRecordsRange,
  recordAccountText,
  recordAmount,
  recordCategoryText,
  recordLookups,
  recordSwatchClass,
  recordTitle,
} from './record-list.ts';
import { recordsQuery } from './records.ts';

/** How many records the card shows. */
export const LATEST_RECORDS_COUNT = 5;

/**
 * The dashboard's Latest records card: the newest records of the last 30 days. It reads the 30 days
 * and not the month, so it is not empty on the first of a month. It waits for the accounts and the
 * categories too, which label the rows, and shares their queries with the other pages.
 */
export function LatestRecordsCard({ locale }: { locale: string }) {
  const [today] = useState(() => todayIsoDate());
  const records = useQuery(recordsQuery(latestRecordsRange(today)));
  const accounts = useQuery(accountsQuery);
  const categories = useQuery(categoriesQuery);
  const queries = [records, accounts, categories];
  const ready = records.data !== undefined && accounts.data !== undefined && categories.data !== undefined;

  return (
    <LatestRecordsCardView
      locale={locale}
      status={ready ? 'ready' : queries.some((query) => query.error) ? 'error' : 'loading'}
      fetching={queries.some((query) => query.isFetching)}
      data={
        records.data && accounts.data && categories.data
          ? { records: records.data.records, accounts: accounts.data.accounts, categories: categories.data.categories }
          : undefined
      }
      onRetry={() => {
        for (const query of queries) if (query.error) void query.refetch();
      }}
    />
  );
}

export interface LatestRecordsCardViewProps {
  locale: string;
  status: 'loading' | 'error' | 'ready';
  /** A request is running, so Retry waits. */
  fetching: boolean;
  data: { records: MoneyRecord[]; accounts: Account[]; categories: Category[] } | undefined;
  onRetry: () => void;
}

export function LatestRecordsCardView({ locale, status, fetching, data, onRetry }: LatestRecordsCardViewProps) {
  const ready = status === 'ready' && data ? data : undefined;
  const lookups = ready ? recordLookups(ready.accounts, ready.categories) : undefined;
  // The API lists the newest first, so the first few are the newest.
  const latest = ready ? ready.records.slice(0, LATEST_RECORDS_COUNT) : [];

  return (
    <section className="card accounts-card" aria-labelledby="latest-records-title">
      <div className="card-head">
        <h2 id="latest-records-title" className="h2">
          Latest records
        </h2>
        <Link to="/records" className="card-link">
          All records
        </Link>
      </div>
      {status === 'loading' && (
        <p role="status" className="t2">
          Loading your records…
        </p>
      )}
      {status === 'error' && !ready && <LoadError title="Cannot load your records" fetching={fetching} onRetry={onRetry} />}
      {ready && latest.length === 0 && (
        <p className="t2">
          No records in the last 30 days.{' '}
          <Link
            to={drawerSearch(new URLSearchParams(), { mode: 'new', kind: 'expense', accountId: null })}
            className="text-link"
          >
            Add record
          </Link>
        </p>
      )}
      {ready && lookups && latest.length > 0 && (
        <div className="card-rows">
          {latest.map((record) => (
            <Link
              to={{ pathname: `/records/${record.id}`, search: `?month=${monthOf(record.date)}` }}
              className="row latest-row"
              key={record.id}
            >
              <span className={`swatch category-swatch ${recordSwatchClass(record, lookups)}`} aria-hidden="true" />
              <span className="row-main">
                <span className="clip row-name">{recordTitle(record, lookups)}</span>
                <span className="t3 clip">
                  {recordCategoryText(record, lookups)} · {recordAccountText(record, lookups)}
                </span>
              </span>
              <span className="tnum row-amount">{formatRecordAmount(recordAmount(record, lookups), locale)}</span>
            </Link>
          ))}
        </div>
      )}
    </section>
  );
}
