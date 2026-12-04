import type { ReactNode } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Link, Navigate, useParams } from 'react-router';
import type { Account, AccountsResponse } from '@extracker/shared';
import { accountsQuery } from './accounts.ts';
import { groupAccounts, shareOfTotal } from './account-groups.ts';
import { accountTypeLabel } from './account-types.ts';
import { AccountFormDrawer } from './AccountForm.tsx';
import { formatDate } from './dates.ts';
import { LoadError } from './LoadError.tsx';
import { formatMoney, formatTotals } from './money.ts';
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
  /** The drawer, when one is open. */
  children?: ReactNode;
}

export function AccountsView({ locale, status, fetching, data, selectedId, onRetry, children }: AccountsViewProps) {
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
      {ready && (hasAccounts ? <AccountsLayout data={ready} locale={locale} selectedId={selectedId} /> : <NoAccounts />)}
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

function AccountsLayout({ data, locale, selectedId }: { data: AccountsResponse; locale: string; selectedId: string | undefined }) {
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
      {selected && <AccountDetails account={selected} locale={locale} />}
    </div>
  );
}

function AccountDetails({ account, locale }: { account: Account; locale: string }) {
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
            {formatDate(account.openingDate, locale)}
          </p>
        </div>
        <Link to={`/accounts/${account.id}/edit`} className="btn">
          Edit account
        </Link>
      </div>
      <p className="t2">No records yet. Until records can be added, the balance is the opening balance.</p>
    </section>
  );
}
