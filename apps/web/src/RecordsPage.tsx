import { useEffect, useRef, useState, type Ref } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Link, useLocation, useNavigate, useParams, useSearchParams } from 'react-router';
import type { Account, Category, MoneyRecord, RecordKind } from '@extracker/shared';
import { accountsQuery } from './accounts.ts';
import { activeAccounts, archivedAccounts } from './account-groups.ts';
import { ApiRequestError } from './api.ts';
import { categoriesQuery } from './categories.ts';
import { formatDay, formatMonth, monthOf, monthRange, shiftMonth, todayIsoDate } from './dates.ts';
import { LoadError } from './LoadError.tsx';
import { MonthNav } from './MonthNav.tsx';
import { RecordFactList } from './RecordFacts.tsx';
import { useCurrentUser } from './RequireUser.tsx';
import { KIND_OPTIONS, drawerSearch } from './record-form.ts';
import {
  categoryFilterOptions,
  changeRecordsAddress,
  dayTotalText,
  filterRecords,
  formatRecordAmount,
  groupByDay,
  inAndOut,
  kindLabel,
  readRecordsAddress,
  recordAccountText,
  recordAmount,
  recordCategoryText,
  recordLookups,
  recordSwatchClass,
  recordTitle,
  recordsListTarget,
  summaryText,
} from './record-list.ts';
import { recordQuery, recordsQuery } from './records.ts';

/**
 * The Records tab, at /records and /records/:id: one calendar month at a time (D18). The month and
 * the three filters (account, category and kind) are in the address, so Back and a link from the
 * Accounts tab or from Analytics keep them; the search text is only in the page, so what people type
 * about their spending is never in a URL or a log.
 */
export function RecordsPage() {
  const user = useCurrentUser();
  const { id } = useParams();
  const [params, setParams] = useSearchParams();
  const navigate = useNavigate();
  const [today] = useState(() => todayIsoDate());
  const [search, setSearch] = useState('');
  const address = readRecordsAddress(params, today);

  const records = useQuery(recordsQuery(monthRange(address.month)));
  const accounts = useQuery(accountsQuery);
  const categories = useQuery(categoriesQuery);

  // A record in the address that is not among this month's is another month's, or gone.
  const inMonth = id !== undefined && records.data?.records.some((record) => record.id === id) === true;
  const outside = useQuery({
    ...recordQuery(id ?? ''),
    enabled: id !== undefined && records.data !== undefined && !inMonth,
  });

  // It exists: go to its month, keeping the filters, and it is selected there.
  const outsideDate = outside.data?.date;
  useEffect(() => {
    if (outsideDate === undefined) return;
    setParams((current) => changeRecordsAddress(current, { month: monthOf(outsideDate) }), { replace: true });
  }, [outsideDate, setParams]);

  // It does not: the page without a record, with the same month and filters.
  const outsideGone = outside.error instanceof ApiRequestError && outside.error.status === 404;
  const locationKey = useLocation().key;
  // The location is a dependency so this runs again when another navigation puts the dead address
  // back. The record form closing after a delete does that: it closes to the address it was opened on.
  useEffect(() => {
    if (outsideGone) void navigate(recordsListTarget(params), { replace: true });
    // `params` is a new object on every render, and the location key says when the address changed.
  }, [outsideGone, locationKey, navigate]);

  // Choosing a record moves focus to its heading: below the list on a phone, that scrolls it into view.
  const headingRef = useRef<HTMLHeadingElement>(null);
  const shownId = useRef(id);
  useEffect(() => {
    if (shownId.current === id) return;
    shownId.current = id;
    headingRef.current?.focus();
  }, [id]);

  const ready = records.data !== undefined && accounts.data !== undefined && categories.data !== undefined;
  const queries = [records, accounts, categories];
  const status = ready ? 'ready' : queries.some((query) => query.error) ? 'error' : 'loading';

  return (
    <RecordsView
      locale={user.locale}
      status={status}
      fetching={queries.some((query) => query.isFetching)}
      onRetry={() => {
        for (const query of queries) if (query.error) void query.refetch();
      }}
      data={
        records.data && accounts.data && categories.data
          ? { records: records.data.records, accounts: accounts.data.accounts, categories: categories.data.categories }
          : undefined
      }
      month={address.month}
      accountId={address.accountId}
      categoryId={address.categoryId}
      kind={address.kind}
      search={search}
      selectedId={id}
      outside={{
        status: outside.data ? 'ready' : outsideGone ? 'loading' : outside.error ? 'error' : 'loading',
        record: outside.data,
      }}
      onRetryOutside={() => void outside.refetch()}
      rowSearch={recordsListTarget(params).search}
      editSearch={(recordId) => drawerSearch(params, { mode: 'edit', id: recordId })}
      addSearch={drawerSearch(params, { mode: 'new', kind: 'expense', accountId: address.accountId ?? null })}
      headingRef={headingRef}
      // A record belongs to one month, so moving to another leaves the selection behind.
      onMonth={(delta) => void navigate(recordsListTarget(params, { month: shiftMonth(address.month, delta) }))}
      onAccount={(accountId) => setParams((current) => changeRecordsAddress(current, { accountId: accountId ?? null }))}
      onCategory={(categoryId) => setParams((current) => changeRecordsAddress(current, { categoryId: categoryId ?? null }))}
      onKind={(nextKind) => setParams((current) => changeRecordsAddress(current, { kind: nextKind ?? null }))}
      onSearch={setSearch}
      onClear={() => {
        setSearch('');
        setParams((current) => changeRecordsAddress(current, { accountId: null, categoryId: null, kind: null }));
      }}
    />
  );
}

export interface RecordsViewProps {
  locale: string;
  /** Loaded data wins over a failed refresh, as on the other pages. */
  status: 'loading' | 'error' | 'ready';
  /** A request is running, so Retry waits. */
  fetching: boolean;
  onRetry: () => void;
  /** The month's records, and the accounts and categories that label them. */
  data: { records: MoneyRecord[]; accounts: Account[]; categories: Category[] } | undefined;
  /** "2026-11", from the address. */
  month: string;
  accountId: string | undefined;
  /** From the address: a category, which includes its subcategories, or a subcategory. */
  categoryId: string | undefined;
  kind: RecordKind | undefined;
  /** The typed text. Held in the page, not the address. */
  search: string;
  /** From the address. Without one, the first record shown is the selected one. */
  selectedId: string | undefined;
  /** The record in the address when it is not among the month's: read by itself. */
  outside: { status: 'loading' | 'error' | 'ready'; record?: MoneyRecord | undefined };
  onRetryOutside: () => void;
  /** The query string the row links carry: the month and the filters. */
  rowSearch: string;
  /** The query string that opens a record's form over this page. */
  editSearch: (recordId: string) => string;
  /** The same for a new record. */
  addSearch: string;
  headingRef?: Ref<HTMLHeadingElement>;
  onMonth: (delta: number) => void;
  onAccount: (accountId: string | undefined) => void;
  onCategory: (categoryId: string | undefined) => void;
  onKind: (kind: RecordKind | undefined) => void;
  onSearch: (text: string) => void;
  onClear: () => void;
}

export function RecordsView(props: RecordsViewProps) {
  const { locale, status, fetching, data, month } = props;
  const ready = status === 'ready' && data ? data : undefined;
  const lookups = ready ? recordLookups(ready.accounts, ready.categories) : undefined;

  // An account or a category that is not in the list, deleted elsewhere for example, filters nothing.
  const accountId = ready?.accounts.some((account) => account.id === props.accountId) ? props.accountId : undefined;
  const categoryId = ready?.categories.some((category) => category.id === props.categoryId) ? props.categoryId : undefined;
  const shown =
    ready && lookups
      ? filterRecords(ready.records, { accountId, categoryId, kind: props.kind, search: props.search }, lookups, locale)
      : [];
  const summary = ready && lookups ? summaryText(shown.length, inAndOut(shown, lookups), locale) : '';
  const selected = selectedOf(props, shown);
  const filtered = accountId !== undefined || categoryId !== undefined || props.kind !== undefined || props.search.trim() !== '';
  // Archived accounts and categories keep their records, so the filters still offer them, apart.
  const archived = ready ? archivedAccounts(ready.accounts, locale) : [];
  const categoryOptions = ready ? categoryFilterOptions(ready.categories, locale) : undefined;

  return (
    <main className="page">
      <title>Records · exTracker</title>
      <div className="page-head">
        <div className="page-head-text">
          <h1 className="h1">Records</h1>
          <p className="t2 tnum" aria-live="polite">
            {summary}
          </p>
        </div>
      </div>

      <div className="records-filters">
        <MonthNav month={month} locale={locale} onMonth={props.onMonth} />
        {ready && (
          <>
            <label className="label records-account">
              Account
              <select
                className="field"
                name="account"
                value={accountId ?? ''}
                onChange={(event) => props.onAccount(event.target.value || undefined)}
              >
                <option value="">All accounts</option>
                {activeAccounts(ready.accounts).map((account) => (
                  <option value={account.id} key={account.id}>
                    {account.name}
                  </option>
                ))}
                {archived.length > 0 && (
                  <optgroup label="Archived">
                    {archived.map((account) => (
                      <option value={account.id} key={account.id}>
                        {account.name}
                      </option>
                    ))}
                  </optgroup>
                )}
              </select>
            </label>
            <label className="label records-category">
              Category
              <select
                className="field"
                name="category"
                value={categoryId ?? ''}
                onChange={(event) => props.onCategory(event.target.value || undefined)}
              >
                <option value="">All categories</option>
                {categoryOptions?.active.map((option) => (
                  <option value={option.id} key={option.id}>
                    {option.label}
                  </option>
                ))}
                {categoryOptions && categoryOptions.archived.length > 0 && (
                  <optgroup label="Archived">
                    {categoryOptions.archived.map((option) => (
                      <option value={option.id} key={option.id}>
                        {option.label}
                      </option>
                    ))}
                  </optgroup>
                )}
              </select>
            </label>
            <label className="label records-search">
              Search
              <input
                className="field"
                type="search"
                name="search"
                placeholder="Shop, category or note"
                value={props.search}
                autoComplete="off"
                onChange={(event) => props.onSearch(event.target.value)}
              />
            </label>
            <div className="seg" role="group" aria-label="Kind of record">
              <button type="button" aria-pressed={props.kind === undefined} onClick={() => props.onKind(undefined)}>
                All
              </button>
              {KIND_OPTIONS.map((option) => (
                <button
                  type="button"
                  key={option.kind}
                  aria-pressed={props.kind === option.kind}
                  onClick={() => props.onKind(option.kind)}
                >
                  {option.label}
                </button>
              ))}
            </div>
          </>
        )}
      </div>

      {status === 'loading' && (
        <p role="status" className="t2">
          Loading your records…
        </p>
      )}
      {status === 'error' && !ready && (
        <LoadError title="Cannot load your records" fetching={fetching} onRetry={props.onRetry} />
      )}
      {ready && lookups && ready.records.length === 0 && (
        <section className="card empty-card" aria-labelledby="no-records">
          <h2 id="no-records" className="h2">
            No records in {formatMonth(month, locale)}.
          </h2>
          <Link to={props.addSearch} className="btn btn-primary">
            Add record
          </Link>
        </section>
      )}
      {ready && lookups && ready.records.length > 0 && (
        <div className="records-layout">
          <section className="card records-list" aria-label="Record list">
            {groupByDay(shown).map((day) => (
              <div key={day.date}>
                <div className="record-day">
                  <h2 className="h2">{formatDay(day.date, locale)}</h2>
                  <span className="t2 tnum">{dayTotalText(inAndOut(day.records, lookups), locale)}</span>
                </div>
                {day.records.map((record) => (
                  <Link
                    to={{ pathname: `/records/${record.id}`, search: props.rowSearch }}
                    className="row record-row"
                    aria-current={record.id === selected?.id ? 'true' : undefined}
                    key={record.id}
                  >
                    <span className={`swatch category-swatch ${recordSwatchClass(record, lookups)}`} aria-hidden="true" />
                    <span className="clip record-title">{recordTitle(record, lookups, accountId)}</span>
                    <span className="clip t2">{recordCategoryText(record, lookups)}</span>
                    <span className="clip t2">{recordAccountText(record, lookups)}</span>
                    <span className="tnum right record-amount-text">
                      {formatRecordAmount(recordAmount(record, lookups, accountId), locale)}
                    </span>
                  </Link>
                ))}
              </div>
            ))}
            {shown.length === 0 && filtered && (
              <div className="records-none">
                <strong>No records match these filters</strong>
                <button type="button" className="btn" onClick={props.onClear}>
                  Clear filters
                </button>
              </div>
            )}
          </section>
          <RecordDetails {...props} lookups={lookups} selected={selected} />
        </div>
      )}
    </main>
  );
}

/**
 * The selected record: the one in the address, even when the filters or the search hide its row,
 * else the first one shown. A record in the address that is not among the month's is read by itself.
 */
function selectedOf(props: RecordsViewProps, shown: MoneyRecord[]): MoneyRecord | undefined {
  if (props.selectedId === undefined) return shown[0];
  return (
    props.data?.records.find((record) => record.id === props.selectedId) ??
    (props.outside.status === 'ready' ? props.outside.record : undefined)
  );
}

function RecordDetails(
  props: RecordsViewProps & { lookups: ReturnType<typeof recordLookups>; selected: MoneyRecord | undefined },
) {
  const { lookups, selected, locale } = props;
  // The record is in the address but not in the month: still being read, or it could not be.
  const waiting = props.selectedId !== undefined && selected === undefined;

  return (
    <aside className="card record-details" aria-label="Selected record">
      {waiting && props.outside.status === 'error' && (
        <LoadError title="Cannot load this record" fetching={false} onRetry={props.onRetryOutside} />
      )}
      {waiting && props.outside.status !== 'error' && (
        <p role="status" className="t2">
          Loading this record…
        </p>
      )}
      {selected && (
        <>
          <div className="record-details-head">
            <span className="t3">{kindLabel(selected.kind)}</span>
            <h2 className="h2 record-details-title" tabIndex={-1} ref={props.headingRef}>
              {recordTitle(selected, lookups)}
            </h2>
            <span className="figure record-details-amount tnum">
              {formatRecordAmount(recordAmount(selected, lookups), locale)}
            </span>
          </div>
          <RecordFactList record={selected} lookups={lookups} locale={locale} />
          <div className="drawer-actions">
            <Link to={props.editSearch(selected.id)} className="btn">
              Edit
            </Link>
          </div>
        </>
      )}
    </aside>
  );
}
