import { Link } from 'react-router';
import type { Account, Category, MoneyRecord } from '@extracker/shared';
import { formatMonthName, formatShortDay } from './dates.ts';
import { LoadError } from './LoadError.tsx';
import {
  filterRecords,
  formatRecordAmount,
  recordAmount,
  recordCategoryText,
  recordLookups,
  recordTitle,
} from './record-list.ts';

/** What the page knows about this month's records; the selected account is added by the details. */
export interface AccountRecordsState {
  status: 'loading' | 'error' | 'ready';
  /** A request is running, so Retry waits. */
  fetching: boolean;
  onRetry: () => void;
  /** This month's records of every account, and the categories that label them. */
  data: { records: MoneyRecord[]; categories: Category[] } | undefined;
  /** "2026-11": the month the records are from. */
  month: string;
}

export interface AccountRecordsViewProps extends AccountRecordsState {
  account: Account;
  /** Every account, so a transfer can name the other one. */
  accounts: Account[];
  locale: string;
}

/**
 * The records of one account this month, in its details card. Each is a link to the Records tab,
 * with the amount signed from this account's side. No balance column: that needs a running total
 * that records on both sides of a month would make wrong.
 */
export function AccountRecordsView({ account, accounts, locale, status, fetching, onRetry, data, month }: AccountRecordsViewProps) {
  const name = formatMonthName(month, locale);
  const ready = status === 'ready' && data ? data : undefined;
  const lookups = ready ? recordLookups(accounts, ready.categories) : undefined;
  const records = ready && lookups ? filterRecords(ready.records, { accountId: account.id }, lookups, locale) : [];

  return (
    <section className="account-records" aria-labelledby="account-records-title">
      <div className="account-records-head">
        <h3 id="account-records-title" className="h2">
          Records in {name}
        </h3>
        <Link to={{ pathname: '/records', search: `?account=${account.id}` }} className="card-link">
          Open in Records
        </Link>
      </div>
      {status === 'loading' && (
        <p role="status" className="t2">
          Loading records…
        </p>
      )}
      {status === 'error' && !ready && <LoadError title="Cannot load the records" fetching={fetching} onRetry={onRetry} />}
      {ready && records.length === 0 && <p className="t2">No records in {name}.</p>}
      {ready && lookups && records.length > 0 && (
        <div className="card-rows">
          {records.map((record) => (
            <Link
              to={{ pathname: `/records/${record.id}`, search: `?month=${month}&account=${account.id}` }}
              className="row account-record-row"
              key={record.id}
            >
              <span className="t3 tnum">{formatShortDay(record.date, locale)}</span>
              <span className="row-main">
                <span className="clip row-name">{recordTitle(record, lookups, account.id)}</span>
                <span className="t3 clip">{recordCategoryText(record, lookups)}</span>
              </span>
              <span className="tnum row-amount">{formatRecordAmount(recordAmount(record, lookups, account.id), locale)}</span>
            </Link>
          ))}
        </div>
      )}
    </section>
  );
}
