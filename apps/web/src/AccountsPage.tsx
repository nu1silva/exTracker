import type { ReactNode } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { Link, Navigate, useParams } from 'react-router';
import type { Account, AccountsResponse } from '@extracker/shared';
import { accountsQuery, accountsQueryKey, restoreAccount } from './accounts.ts';
import { messageForAccountError } from './account-errors.ts';
import { activeAccounts, archivedAccounts, groupAccounts, shareOfTotal } from './account-groups.ts';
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

  // Restoring is one click on the archived account's details. The list is fetched again after a
  // failure too: a 404 means the account is gone, and the page then leaves its address.
  const queryClient = useQueryClient();
  const restore = useMutation({
    mutationFn: (accountId: string) => restoreAccount(accountId),
    onSettled: () => queryClient.invalidateQueries({ queryKey: accountsQueryKey }),
  });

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
      restore={{
        pending: restore.isPending,
        error:
          restore.error && restore.variables !== undefined
            ? { accountId: restore.variables, message: messageForAccountError(restore.error) }
            : undefined,
        onRestore: (accountId) => restore.mutate(accountId),
      }}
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
  /** Restoring an archived account, from its details. */
  restore: AccountRestore;
  /** The drawer, when one is open. */
  children?: ReactNode;
}

export interface AccountRestore {
  pending: boolean;
  /** Why the last restore failed, for the account it was for. */
  error: { accountId: string; message: string } | undefined;
  onRestore: (accountId: string) => void;
}

export function AccountsView({ locale, status, fetching, data, selectedId, onRetry, records, restore, children }: AccountsViewProps) {
  const ready = status === 'ready' && data ? data : undefined;
  const hasAccounts = ready !== undefined && ready.accounts.length > 0;
  // With every account archived, the "No active accounts" card has the button instead.
  const hasActive = ready !== undefined && activeAccounts(ready.accounts).length > 0;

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
        {hasActive && (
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
          <AccountsLayout data={ready} locale={locale} selectedId={selectedId} records={records} restore={restore} />
        ) : (
          <NoAccounts />
        ))}
      {children}
    </main>
  );
}

/** The totals, which keep archived accounts (D2), and how many accounts are active. */
function summary(data: AccountsResponse | undefined, locale: string): string {
  if (!data) return '';
  if (data.accounts.length === 0) return 'No accounts yet';
  const count = activeAccounts(data.accounts).length;
  if (count === 0) return 'No active accounts';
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

/** Every account is archived: the groups have nothing to show. */
function NoActiveAccounts() {
  return (
    <section className="card empty-card" aria-labelledby="no-active-accounts">
      <h2 id="no-active-accounts" className="h2">
        No active accounts
      </h2>
      <p className="t2">Your accounts are all archived. Restore one from its details, or add an account.</p>
      <Link to="/accounts/new" className="btn btn-primary">
        Add account
      </Link>
    </section>
  );
}

/** The archived accounts, closed until opened, below the groups. */
function ArchivedAccounts({ accounts, selectedId, locale }: { accounts: Account[]; selectedId: string | undefined; locale: string }) {
  return (
    <details className="card group-card archived-card">
      <summary className="group-head archived-summary">
        <h2 className="t3 group-name">Archived accounts</h2>
        <span className="t3 tnum">{accounts.length === 1 ? '1 account' : `${accounts.length} accounts`}</span>
      </summary>
      {accounts.map((account) => (
        <Link
          to={`/accounts/${account.id}`}
          className="row account-row archived-row"
          aria-current={account.id === selectedId ? 'true' : undefined}
          key={account.id}
        >
          <span className="row-main">
            <span className="clip row-name">{account.name}</span>
            <span className="t3">{accountTypeLabel(account.type)}</span>
          </span>
          <span className="row-side">
            <span className="tnum row-amount">{formatMoney(account.balanceMinor, account.currency, locale)}</span>
          </span>
        </Link>
      ))}
    </details>
  );
}

function AccountsLayout({
  data,
  locale,
  selectedId,
  records,
  restore,
}: {
  data: AccountsResponse;
  locale: string;
  selectedId: string | undefined;
  records: AccountRecordsState;
  restore: AccountRestore;
}) {
  const groups = groupAccounts(activeAccounts(data.accounts), locale);
  const archived = archivedAccounts(data.accounts, locale);
  const first = groups[0]?.accounts[0] ?? archived[0];
  const selected = data.accounts.find((account) => account.id === selectedId) ?? first;

  return (
    <div className="accounts-layout">
      <section aria-label="All accounts" className="accounts-list">
        {groups.length === 0 && <NoActiveAccounts />}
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
        {archived.length > 0 && <ArchivedAccounts accounts={archived} selectedId={selected?.id} locale={locale} />}
      </section>
      {selected && (
        <AccountDetails account={selected} accounts={data.accounts} locale={locale} records={records} restore={restore} />
      )}
    </div>
  );
}

function AccountDetails({
  account,
  accounts,
  locale,
  records,
  restore,
}: {
  account: Account;
  accounts: Account[];
  locale: string;
  records: AccountRecordsState;
  restore: AccountRestore;
}) {
  // A transfer needs this account active, and a second active account to move the money to.
  const canTransfer = !account.archived && activeAccounts(accounts).length > 1;
  const restoreError = restore.error?.accountId === account.id ? restore.error.message : null;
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
          {account.archived && <p className="t2">Archived. Its records are kept, and it is left out of the record form.</p>}
        </div>
        <div className="detail-actions">
          {account.archived && (
            <button type="button" className="btn" onClick={() => restore.onRestore(account.id)} disabled={restore.pending}>
              {restore.pending ? 'Restoring…' : 'Restore account'}
            </button>
          )}
          {canTransfer && (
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
      {restoreError && (
        <p className="form-error" role="alert">
          {restoreError}
        </p>
      )}
      <AccountRecordsView account={account} accounts={accounts} locale={locale} {...records} />
    </section>
  );
}
