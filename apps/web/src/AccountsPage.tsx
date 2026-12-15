import type { ReactNode } from 'react';
import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { Link, Navigate, useParams } from 'react-router';
import type { Account, AccountsResponse } from '@extracker/shared';
import { accountsQuery } from './accounts.ts';
import { groupAccounts, shareOfTotal } from './account-groups.ts';
import { accountTypeLabel } from './account-types.ts';
import { AccountFormDrawer } from './AccountForm.tsx';
import { AccountRecordsView, type AccountRecordsState } from './AccountRecords.tsx';
import { categoriesQuery } from './categories.ts';
import { formatDate, monthOf, monthRange, todayIsoDate } from './dates.ts';
import { LoadError } from './LoadError.tsx';
import { formatMoney, formatTotals } from './money.ts';
import { drawerSearch } from './record-form.ts';
import { recordsQuery } from './records.ts';
import { useCurrentUser } from './RequireUser.tsx';

/**
 * The Accounts tab, at /accounts and /accounts/:id. The add and edit forms are drawers over it,
 * at /accounts/new and /accounts/:id/edit, so each has an address and the Back button closes it.
 */
export function AccountsPage({ drawer }: { drawer?: 'add' | 'edit' }) {
  const user = useCurrentUser();
  const { id } = useParams();
  const accounts = useQuery(accountsQuery);
  const data = accounts.data;

  // This month's records, for the details card. The month is read once, so a page left open past
  // midnight does not change its query under the person's hands.
  const [month] = useState(() => monthOf(todayIsoDate()));
  const records = useQuery(recordsQuery(monthRange(month)));
  const categories = useQuery(categoriesQuery);
  const recordsReady = records.data !== undefined && categories.data !== undefined;

  // An account that is gone, deleted in another tab for example, has no page.
  if (data && id && !data.accounts.some((account) => account.id === id)) return <Navigate to="/accounts" replace />;

  const account = id ? data?.accounts.find((candidate) => candidate.id === id) : undefined;
  return (
    <AccountsView
      locale={user.locale}
      status={data ? 'ready' : accounts.error ? 'error' : 'loading'}
      fetching={accounts.isFetching}
      data={data}
      selectedId={id}
      onRetry={() => void accounts.refetch()}
      records={{
        month,
        status: recordsReady ? 'ready' : records.error || categories.error ? 'error' : 'loading',
        fetching: records.isFetching || categories.isFetching,
        data:
          records.data && categories.data
            ? { records: records.data.records, categories: categories.data.categories }
            : undefined,
        onRetry: () => {
          if (records.error) void records.refetch();
          if (categories.error) void categories.refetch();
        },
      }}
    >
      {data && drawer === 'add' && <AccountFormDrawer key="add" mode="add" user={user} accounts={data.accounts} />}
      {data && drawer === 'edit' && account && (
        <AccountFormDrawer key={account.id} mode="edit" user={user} accounts={data.accounts} account={account} />
      )}
    </AccountsView>
  );
}

export interface AccountsViewProps {
  locale: string;
  /** Loaded data wins over a failed refresh, as on the other pages. */
  status: 'loading' | 'error' | 'ready';
  /** A request is running, so Retry waits. */
  fetching: boolean;
  data: AccountsResponse | undefined;
  /** From the address. Without one, or one that is not in the list, the first account is shown. */
  selectedId: string | undefined;
  onRetry: () => void;
  /** The selected account's records this month, for its details. */
  records: AccountRecordsState;
  /** The drawer, when one is open. */
  children?: ReactNode;
}

export function AccountsView({ locale, status, fetching, data, selectedId, onRetry, records, children }: AccountsViewProps) {
  const ready = status === 'ready' && data ? data : undefined;
  const hasAccounts = ready !== undefined && ready.accounts.length > 0;

  return (
    <main className="page">
      <title>Accounts · exTracker</title>
      <div className="page-head">
        <div className="page-head-text">
          <h1 className="h1">Accounts</h1>
          <p className="t2 tnum" aria-live="polite">
            {summary(ready, locale)}
          </p>
        </div>
        {hasAccounts && (
          <Link to="/accounts/new" className="btn">
            Add account
          </Link>
        )}
      </div>
      {status === 'loading' && (
        <p role="status" className="t2">
          Loading your accounts…
        </p>
      )}
      {status === 'error' && !ready && (
        <LoadError title="Cannot load your accounts" fetching={fetching} onRetry={onRetry} />
      )}
      {ready &&
        (hasAccounts ? (
          <AccountsLayout data={ready} locale={locale} selectedId={selectedId} records={records} />
        ) : (
          <NoAccounts />
        ))}
      {children}
    </main>
  );
}

function summary(data: AccountsResponse | undefined, locale: string): string {
  if (!data) return '';
  const count = data.accounts.length;
  if (count === 0) return 'No accounts yet';
  return `${formatTotals(data.totals, locale)} ${count === 1 ? 'in 1 account' : `across ${count} accounts`}`;
}

function NoAccounts() {
  return (
    <section className="card empty-card" aria-labelledby="no-accounts">
      <h2 id="no-accounts" className="h2">
        No accounts yet
      </h2>
      <p className="t2">
        Add the places your money is kept: bank accounts, savings, wallets such as Wise or Revolut, and cash. Each has
        its own currency and an opening balance.
      </p>
      <Link to="/accounts/new" className="btn btn-primary">
        Add account
      </Link>
    </section>
  );
}

function AccountsLayout({
  data,
  locale,
  selectedId,
  records,
}: {
  data: AccountsResponse;
  locale: string;
  selectedId: string | undefined;
  records: AccountRecordsState;
}) {
  const groups = groupAccounts(data.accounts, locale);
  const first = groups[0]?.accounts[0];
  const selected = data.accounts.find((account) => account.id === selectedId) ?? first;

  return (
    <div className="accounts-layout">
      <section aria-label="All accounts" className="accounts-list">
        {groups.map((group) => (
          <div className="card group-card" key={group.institution ?? 'other'}>
            <div className="group-head">
              <h2 className="t3 group-name">{group.name}</h2>
              {group.total && (
                <span className="t3 tnum">{formatMoney(group.total.balanceMinor, group.total.currency, locale)}</span>
              )}
            </div>
            {group.accounts.map((account) => {
              const share = shareOfTotal(account, data.totals);
              return (
                <Link
                  to={`/accounts/${account.id}`}
                  className="row account-row"
                  aria-current={account.id === selected?.id ? 'true' : undefined}
                  key={account.id}
                >
                  <span className="row-main">
                    <span className="clip row-name">{account.name}</span>
                    <span className="t3">{accountTypeLabel(account.type)}</span>
                  </span>
                  <span className="row-side">
                    <span className="tnum row-amount">{formatMoney(account.balanceMinor, account.currency, locale)}</span>
                    <span className="t3 tnum">{share === undefined ? '' : `${share}% of total`}</span>
                  </span>
                </Link>
              );
            })}
          </div>
        ))}
      </section>
      {selected && <AccountDetails account={selected} accounts={data.accounts} locale={locale} records={records} />}
    </div>
  );
}

function AccountDetails({
  account,
  accounts,
  locale,
  records,
}: {
  account: Account;
  accounts: Account[];
  locale: string;
  records: AccountRecordsState;
}) {
  return (
    <section className="card account-detail" aria-label="Account details">
      <div className="detail-head">
        <div className="detail-title">
          <h2 className="h2">{account.name}</h2>
          <p className="t3">
            {accountTypeLabel(account.type)}
            {account.institution ? ` · ${account.institution}` : ''} · {account.currency}
          </p>
          <span className="figure detail-figure tnum">{formatMoney(account.balanceMinor, account.currency, locale)}</span>
          <p className="t2 tnum">
            Opening balance {formatMoney(account.openingBalanceMinor, account.currency, locale)} on{' '}
            {formatDate(account.openingDate, locale)}. Records start the day after.
          </p>
        </div>
        <div className="detail-actions">
          {/* A transfer needs a second account to move the money to. */}
          {accounts.length > 1 && (
            <Link
              to={drawerSearch(new URLSearchParams(), { mode: 'new', kind: 'transfer', accountId: account.id })}
              className="btn"
            >
              Transfer
            </Link>
          )}
          <Link to={`/accounts/${account.id}/edit`} className="btn">
            Edit account
          </Link>
        </div>
      </div>
      <AccountRecordsView account={account} accounts={accounts} locale={locale} {...records} />
    </section>
  );
}
