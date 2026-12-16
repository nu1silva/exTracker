import { useQuery } from '@tanstack/react-query';
import { Link } from 'react-router';
import type { AccountsResponse } from '@extracker/shared';
import { accountsQuery } from './accounts.ts';
import { activeAccounts } from './account-groups.ts';
import { accountTypeLabel } from './account-types.ts';
import { LoadError } from './LoadError.tsx';
import { formatMoney } from './money.ts';

/** The dashboard's Accounts card. It shares the Accounts tab's query, so one request serves both. */
export function AccountsCard({ locale }: { locale: string }) {
  const accounts = useQuery(accountsQuery);
  return (
    <AccountsCardView
      locale={locale}
      status={accounts.data ? 'ready' : accounts.error ? 'error' : 'loading'}
      fetching={accounts.isFetching}
      data={accounts.data}
      onRetry={() => void accounts.refetch()}
    />
  );
}

export interface AccountsCardViewProps {
  locale: string;
  status: 'loading' | 'error' | 'ready';
  fetching: boolean;
  data: AccountsResponse | undefined;
  onRetry: () => void;
}

export function AccountsCardView({ locale, status, fetching, data, onRetry }: AccountsCardViewProps) {
  const all = status === 'ready' && data ? data.accounts : undefined;
  // Archived accounts are on the Accounts tab only.
  const accounts = all && activeAccounts(all);

  return (
    <section className="card accounts-card" aria-labelledby="accounts-card-title">
      <div className="card-head">
        <h2 id="accounts-card-title" className="h2">
          Accounts
        </h2>
        <Link to="/accounts" className="card-link">
          All accounts
        </Link>
      </div>
      {status === 'loading' && (
        <p role="status" className="t2">
          Loading your accounts…
        </p>
      )}
      {status === 'error' && !accounts && (
        <LoadError title="Cannot load your accounts" fetching={fetching} onRetry={onRetry} />
      )}
      {all && all.length === 0 && (
        <p className="t2">
          No accounts yet.{' '}
          <Link to="/accounts/new" className="text-link">
            Add your first account
          </Link>
        </p>
      )}
      {all && all.length > 0 && accounts?.length === 0 && <p className="t2">No active accounts.</p>}
      {accounts && accounts.length > 0 && (
        <div className="card-rows">
          {accounts.map((account) => (
            <Link to={`/accounts/${account.id}`} className="row account-row" key={account.id}>
              <span className="row-main">
                <span className="clip row-name">{account.name}</span>
                <span className="t3 clip">{accountTypeLabel(account.type)}</span>
              </span>
              <span className="row-side">
                <span className="tnum row-amount">{formatMoney(account.balanceMinor, account.currency, locale)}</span>
              </span>
            </Link>
          ))}
        </div>
      )}
    </section>
  );
}
